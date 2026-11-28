-- Briefkasten (Wunsch von Nat, 28.11.2026): Briefe abfotografieren, die KI liest, benennt, ordnet und erinnert an Fristen.
-- Jede Person sieht nur ihre eigenen Briefe. Die Bilder liegen als PDF im privaten Bucket „briefe“ (Ordner = user_id).
-- Wer den Briefkasten bekommt: Admins, wer in mail_access steht, und wer schon Briefe hat (z. B. einen weitergegebenen).

create extension if not exists vector with schema extensions;

create table if not exists public.mail_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.mail_access enable row level security;
drop policy if exists "mail_access: own" on public.mail_access;
create policy "mail_access: own" on public.mail_access for select to authenticated using (user_id = (select auth.uid()) or public.news_is_admin());
drop policy if exists "mail_access: admin" on public.mail_access;
create policy "mail_access: admin" on public.mail_access for all to authenticated using (public.news_is_admin()) with check (public.news_is_admin());

create table if not exists public.mail_letters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scanned_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),          -- wann fotografiert
  letter_date date,                                        -- Datum auf dem Brief
  sender text, recipient text, kind text, title text not null default 'Brief', summary text,
  folder text not null default 'Sonstiges', labels text[] not null default '{}',
  amount numeric, currency text, due_date date, action text, reference text, iban text,
  task_done boolean not null default false, remind_stage int not null default 0,
  pages int not null default 1, file_path text, thumb text,
  body text, emb extensions.vector(768), emb_model text, ai jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists mail_letters_user on public.mail_letters (user_id, created_at desc);
create index if not exists mail_letters_due on public.mail_letters (due_date) where due_date is not null and not task_done;
alter table public.mail_letters enable row level security;
drop policy if exists "mail: own" on public.mail_letters;
drop policy if exists "mail: read" on public.mail_letters;
drop policy if exists "mail: add" on public.mail_letters;
drop policy if exists "mail: change" on public.mail_letters;
drop policy if exists "mail: remove" on public.mail_letters;
create policy "mail: read" on public.mail_letters for select to authenticated using (user_id = (select auth.uid()));
create policy "mail: add" on public.mail_letters for insert to authenticated
  with check (user_id = (select auth.uid()) and scanned_by = (select auth.uid()) and public.mail_allowed());
create policy "mail: change" on public.mail_letters for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "mail: remove" on public.mail_letters for delete to authenticated using (user_id = (select auth.uid()));

-- die Ordner: von der KI angelegt und gepflegt (Pfad mit „/“, z. B. „Versicherung/hkk“)
create table if not exists public.mail_folders (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  path text not null, emoji text, about text,
  created_at timestamptz not null default now(),
  primary key (user_id, path)
);
alter table public.mail_folders enable row level security;
drop policy if exists "mail_folders: own" on public.mail_folders;
create policy "mail_folders: own" on public.mail_folders for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.mail_allowed() returns boolean
language sql stable security definer set search_path to '' as $$
  select (select auth.uid()) is not null and (public.news_is_admin()
    or exists (select 1 from public.mail_access a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.mail_letters l where l.user_id = (select auth.uid())));
$$;
grant execute on function public.mail_allowed() to authenticated;

-- Suche nach Bedeutung: die nächsten Briefe zur Frage (nur die eigenen)
create or replace function public.mail_search(q text, n int default 8) returns table (id uuid, score real)
language sql stable security invoker set search_path to '' as $$
  select l.id, (1 - (l.emb operator(extensions.<=>) q::extensions.vector))::real
  from public.mail_letters l
  where l.user_id = (select auth.uid()) and l.emb is not null
  order by l.emb operator(extensions.<=>) q::extensions.vector limit least(greatest(n, 1), 30);
$$;
grant execute on function public.mail_search(text, int) to authenticated;

-- einen Brief an einen Freund geben (z. B. für den Sohn fotografiert): er gehört dann ihm, die Datei liegt weiter unter dem Fotografen
create or replace function public.mail_give(p_id uuid, p_to uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare me uuid := (select auth.uid()); l record;
begin
  select * into l from public.mail_letters where id = p_id and user_id = me;
  if l.id is null then return 'not_found'; end if;
  if p_to is null or p_to = me then return 'invalid'; end if;
  if not exists (select 1 from public.chess_friends f where f.status = 'accepted' and f.a = least(me, p_to) and f.b = greatest(me, p_to)) then return 'not_friends'; end if;
  update public.mail_letters set user_id = p_to, remind_stage = 0, updated_at = now() where id = p_id;
  insert into public.mail_folders (user_id, path, emoji) values (p_to, l.folder, '📁') on conflict do nothing;
  perform private.push(p_to, 'brief', '✉️ ' || private.pname(me) || ' hat einen Brief für dich fotografiert', coalesce(l.title, 'Brief') || coalesce(' · ' || l.sender, ''), '/#brief-' || p_id);
  return 'ok';
end $$;
grant execute on function public.mail_give(uuid, uuid) to authenticated;

-- Speicher: privater Bucket, jede Person schreibt nur in ihren Ordner; lesen darf, wem der Brief gehört
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('briefe', 'briefe', false, 26214400, array['application/pdf', 'image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "briefe: upload own" on storage.objects;
create policy "briefe: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'briefe' and (storage.foldername(name))[1] = (select auth.uid())::text and public.mail_allowed());
drop policy if exists "briefe: read" on storage.objects;
create policy "briefe: read" on storage.objects for select to authenticated
  using (bucket_id = 'briefe' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.mail_letters l where l.file_path = storage.objects.name and l.user_id = (select auth.uid()))));
drop policy if exists "briefe: delete own" on storage.objects;
create policy "briefe: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'briefe' and exists (select 1 from public.mail_letters l where l.file_path = storage.objects.name and l.user_id = (select auth.uid())));

-- Fristen: 7 Tage vorher, 2 Tage vorher und am Tag selbst um 9 Uhr (Berlin) ein Push, bis der Brief als erledigt markiert ist
create or replace function private.mail_tick() returns void
language plpgsql security definer set search_path to '' as $$
declare r record; today date := (now() at time zone 'Europe/Berlin')::date; h int := extract(hour from now() at time zone 'Europe/Berlin'); left_days int; st int;
begin
  if h < 9 or h > 20 then return; end if;
  for r in select * from public.mail_letters l where l.due_date is not null and not l.task_done and l.due_date >= today - 1 and l.due_date <= today + 7 loop
    left_days := r.due_date - today;
    st := case when left_days <= 0 then 3 when left_days <= 2 then 2 else 1 end;
    if st <= r.remind_stage then continue; end if;
    update public.mail_letters set remind_stage = st where id = r.id;
    perform private.push(r.user_id, 'brief',
      case when left_days < 0 then '⚠️ Frist verpasst: ' when left_days = 0 then '⏰ Heute fällig: ' when left_days = 1 then '⏰ Morgen fällig: ' else '📬 In ' || left_days || ' Tagen fällig: ' end || coalesce(r.title, 'Brief'),
      coalesce(r.action, '') || case when r.amount is not null then ' · ' || to_char(r.amount, 'FM999G999G990D00') || ' ' || coalesce(r.currency, '€') else '' end || coalesce(' · ' || r.sender, ''),
      '/#brief-' || r.id);
  end loop;
end $$;
select cron.unschedule('mail-tick') where exists (select 1 from cron.job where jobname = 'mail-tick');
select cron.schedule('mail-tick', '11,41 * * * *', 'select private.mail_tick()');

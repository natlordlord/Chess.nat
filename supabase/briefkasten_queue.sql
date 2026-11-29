-- Briefkasten, zweite Runde (Meldung von Nat, 28.11.2026):
-- * Nicht mehr warten: Das Handy lädt das PDF hoch und legt den Brief mit Status an, gelesen wird im Hintergrund
--   (api/brief.js, mode "read"). Ist er gelesen, kommt ein Push „Neuer Brief erfasst“ (ist die App offen, zeigt sie es selbst an).
-- * Mehrere Briefe auf einmal fotografiert: Der Server teilt sie an den Seitennummern auf, jeder Brief bekommt eine eigene Zeile,
--   ein eigenes PDF und einen eigenen Namen.
-- * Ordner bekommen ein eigenes Icon (Schlüssel wie „steuer“, „bank“) statt eines Emojis.
-- Neu: zwei Spalten, eine Prüfung, ein Index, eine Funktion. Dazu die Brief-Pushes ohne Emojis (Wunsch von Nat);
-- Fristen erinnern nur an fertig gelesene Briefe. Nichts wird gelöscht.

-- queued = soll (neu) gelesen werden, reading = wird gerade gelesen, done = gelesen, failed = Lesen ging nicht (PDF ist gespeichert)
alter table public.mail_letters add column if not exists state text not null default 'done';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mail_letters_state_check') then
    alter table public.mail_letters add constraint mail_letters_state_check check (state in ('queued', 'reading', 'done', 'failed'));
  end if;
end $$;
create index if not exists mail_letters_pending on public.mail_letters (user_id) where state <> 'done';
alter table public.mail_folders add column if not exists icon text;

-- gelesen (oder nicht lesbar): ein Push an die Person, der die Briefe gehören. Ist die App gerade offen, schluckt
-- private.push ihn (dann zeigt die App es selbst oben an).
create or replace function public.mail_read_done(p_ids uuid[], p_failed boolean default false) returns integer
language plpgsql security definer set search_path to '' as $$
declare me uuid := (select auth.uid()); n int; first uuid; t text; b text;
begin
  if me is null or p_ids is null then return 0; end if;
  select count(*), (array_agg(l.id order by l.created_at, l.pages desc))[1],
         string_agg(coalesce(l.title, 'Brief'), ' · ' order by l.created_at),
         (array_agg(coalesce(l.title, 'Brief') || coalesce(' · ' || l.sender, '')))[1]
    into n, first, t, b
    from public.mail_letters l where l.id = any(p_ids) and l.user_id = me;
  if n = 0 then return 0; end if;
  if p_failed then
    perform private.push(me, 'brief', 'Brief gespeichert, aber nicht gelesen', 'Tippen, um ihn nochmal lesen zu lassen.', '/#brief-' || first);
  elsif n = 1 then
    perform private.push(me, 'brief', 'Neuer Brief erfasst', b, '/#brief-' || first);
  else
    perform private.push(me, 'brief', n || ' neue Briefe erfasst', t, '/#brief');
  end if;
  return n;
end $$;
grant execute on function public.mail_read_done(uuid[], boolean) to authenticated;

-- Pushes ohne Emojis (Wunsch von Nat: keine Emojis). Fristen nur für fertig gelesene Briefe (state = 'done').
create or replace function public.mail_give(p_id uuid, p_to uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare me uuid := (select auth.uid()); l record;
begin
  select * into l from public.mail_letters where id = p_id and user_id = me;
  if l.id is null then return 'not_found'; end if;
  if p_to is null or p_to = me then return 'invalid'; end if;
  if not exists (select 1 from public.chess_friends f where f.status = 'accepted' and f.a = least(me, p_to) and f.b = greatest(me, p_to)) then return 'not_friends'; end if;
  update public.mail_letters set user_id = p_to, remind_stage = 0, updated_at = now() where id = p_id;
  insert into public.mail_folders (user_id, path, icon) values (p_to, l.folder, null) on conflict do nothing;
  perform private.push(p_to, 'brief', private.pname(me) || ' hat einen Brief für dich fotografiert', coalesce(l.title, 'Brief') || coalesce(' · ' || l.sender, ''), '/#brief-' || p_id);
  return 'ok';
end $$;

create or replace function private.mail_tick() returns void
language plpgsql security definer set search_path to '' as $$
declare r record; today date := (now() at time zone 'Europe/Berlin')::date; h int := extract(hour from now() at time zone 'Europe/Berlin'); left_days int; st int;
begin
  if h < 9 or h > 20 then return; end if;
  for r in select * from public.mail_letters l where l.due_date is not null and not l.task_done and l.state = 'done' and l.due_date >= today - 1 and l.due_date <= today + 7 loop
    left_days := r.due_date - today;
    st := case when left_days <= 0 then 3 when left_days <= 2 then 2 else 1 end;
    if st <= r.remind_stage then continue; end if;
    update public.mail_letters set remind_stage = st where id = r.id;
    perform private.push(r.user_id, 'brief',
      case when left_days < 0 then 'Frist verpasst: ' when left_days = 0 then 'Heute fällig: ' when left_days = 1 then 'Morgen fällig: ' else 'In ' || left_days || ' Tagen fällig: ' end || coalesce(r.title, 'Brief'),
      coalesce(r.action, '') || case when r.amount is not null then ' · ' || to_char(r.amount, 'FM999G999G990D00') || ' ' || coalesce(r.currency, '€') else '' end || coalesce(' · ' || r.sender, ''),
      '/#brief-' || r.id);
  end loop;
end $$;

-- Tagesplaner (Wunsch von Nat, 20.12.2026): der persönliche Tag – was heute dran ist, Erinnerungen auf die Minute,
-- Aufgaben einsprechen (die KI macht daraus Einträge, api/plan.js), eine Zeitleiste mit Zeiträumen (Urlaub), große Ziele mit
-- kleinen Schritten, Routinen für den Haushalt und sich selbst (Zimmer, Klo, Wäsche, Duschen, Friseur), die von selbst wieder
-- fällig werden („Hey Nathan, heute mal: Klo putzen“), und Flammen für jeden Tag, an dem man etwas geschafft hat.
-- Jeder sieht nur seine eigenen Einträge. Der Tab „Tag“ kommt, wenn plan_profile.enabled (Einstellungen → Tagesplaner).
--
-- plan_items.kind:
--   task   eine Aufgabe; day = an welchem Tag (leer = irgendwann), at = Uhrzeit, due = Frist, goal_id = Schritt eines Ziels
--   goal   ein großes Ziel (Job finden, Wohnung kaufen); due = bis wann, die Schritte sind tasks mit goal_id
--   habit  eine Routine; every_days = alle wie viele Tage, last_done = zuletzt erledigt, streak = wie oft in Folge rechtzeitig
--   event  ein Termin oder Zeitraum; start_day … end_day (Urlaub 20.12.–3.1.), at = Uhrzeit bei einem Termin
-- remind_at: Erinnerung als Push genau dann (private.plan_tick, jede Minute). source/src_ref: woher (app, voice, claude, mail,
-- brief); src_ref verhindert, dass dieselbe Mail zweimal eingetragen wird.
-- plan_log: was wann geschafft wurde (für Flammen, „Geschafft heute“ und die Zwischenerfolge eines Ziels).
-- Claude trägt von außen ein (tägliche Durchsicht von Mails und Claude-Gesprächen): select private.plan_add('<user>', '{…}'::jsonb).

create table if not exists public.plan_profile (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  name text check (name is null or char_length(name) <= 30),
  morning time not null default '09:00',
  morning_on boolean not null default true,
  evening_on boolean not null default true,
  last_morning date,
  last_evening date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.plan_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'task' check (kind in ('task', 'goal', 'habit', 'event')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  note text check (note is null or char_length(note) <= 2000),
  icon text not null default 'check' check (char_length(icon) <= 24),
  goal_id uuid references public.plan_items(id) on delete set null,
  day date,
  at time,
  due date,
  start_day date,
  end_day date,
  remind_at timestamptz,
  reminded_at timestamptz,
  every_days int check (every_days is null or every_days between 1 and 365),
  last_done date,
  prev_done date,
  streak int not null default 0,
  best int not null default 0,
  prio int not null default 0 check (prio between 0 and 2),
  done_at timestamptz,
  source text not null default 'app' check (source in ('app', 'voice', 'claude', 'mail', 'brief')),
  src_ref text check (src_ref is null or char_length(src_ref) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_day is null or start_day is null or end_day >= start_day)
);
create unique index if not exists plan_items_src on public.plan_items (user_id, src_ref) where src_ref is not null;
create index if not exists plan_items_user on public.plan_items (user_id, kind);
create index if not exists plan_items_remind on public.plan_items (remind_at) where remind_at is not null and reminded_at is null and done_at is null;

create table if not exists public.plan_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_id uuid references public.plan_items(id) on delete set null,
  goal_id uuid references public.plan_items(id) on delete set null,
  title text not null check (char_length(title) <= 120),
  kind text not null,
  day date not null default ((now() at time zone 'Europe/Berlin')::date),
  at timestamptz not null default now()
);
create index if not exists plan_log_user on public.plan_log (user_id, day);

alter table public.plan_profile enable row level security;
alter table public.plan_items enable row level security;
alter table public.plan_log enable row level security;
drop policy if exists "plan_profile: own" on public.plan_profile;
create policy "plan_profile: own" on public.plan_profile for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "plan_items: own" on public.plan_items;
create policy "plan_items: own" on public.plan_items for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "plan_log: own" on public.plan_log;
create policy "plan_log: own" on public.plan_log for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.plan_profile, public.plan_items, public.plan_log to authenticated;

-- Flamme: wie viele Tage in Folge etwas geschafft wurde (bis heute, oder bis gestern, wenn heute noch nichts)
create or replace function private.plan_flame(uid uuid) returns int
language sql stable security definer set search_path to '' as $$
  with t as (select (now() at time zone 'Europe/Berlin')::date as today),
  a as (select case when exists (select 1 from public.plan_log l, t where l.user_id = uid and l.day = t.today) then t.today else t.today - 1 end as anchor from t)
  select coalesce(min(g), 400)::int from a, generate_series(0, 400) g
   where not exists (select 1 from public.plan_log l where l.user_id = uid and l.day = a.anchor - g);
$$;

-- von außen eintragen (Claude, tägliche Durchsicht). p: kind, title, note, icon, day, at, due, start_day, end_day, remind_at,
-- every_days, prio, goal (Titel eines vorhandenen Ziels), source, src_ref. Gibt es src_ref schon, passiert nichts.
create or replace function private.plan_add(p_user uuid, p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare gid uuid; nid uuid;
begin
  if p_user is null or coalesce(btrim(p ->> 'title'), '') = '' then return null; end if;
  if p ->> 'src_ref' is not null and exists (select 1 from public.plan_items i where i.user_id = p_user and i.src_ref = p ->> 'src_ref') then return null; end if;
  if coalesce(p ->> 'goal', '') <> '' then
    select g.id into gid from public.plan_items g where g.user_id = p_user and g.kind = 'goal' and g.done_at is null and lower(g.title) = lower(p ->> 'goal') limit 1;
  end if;
  insert into public.plan_items (user_id, kind, title, note, icon, goal_id, day, at, due, start_day, end_day, remind_at, every_days, prio, source, src_ref)
  values (p_user, coalesce(p ->> 'kind', 'task'), left(btrim(p ->> 'title'), 120), left(p ->> 'note', 2000), coalesce(p ->> 'icon', 'check'), gid,
    (p ->> 'day')::date, (p ->> 'at')::time, (p ->> 'due')::date, (p ->> 'start_day')::date, (p ->> 'end_day')::date, (p ->> 'remind_at')::timestamptz,
    (p ->> 'every_days')::int, coalesce((p ->> 'prio')::int, 0), coalesce(p ->> 'source', 'claude'), p ->> 'src_ref')
  returning id into nid;
  return nid;
end $$;

-- jede Minute: Erinnerungen auf die Minute; morgens der Tagesplan („Hey Nathan, heute …“); abends, wenn die Flamme in Gefahr ist
create or replace function private.plan_tick() returns void
language plpgsql security definer set search_path to '' as $$
declare r record; today date := (now() at time zone 'Europe/Berlin')::date; lt time := (now() at time zone 'Europe/Berlin')::time;
  todo text; nudge text; fl int; nm text; n int;
begin
  for r in select i.* from public.plan_items i where i.remind_at is not null and i.reminded_at is null and i.done_at is null
            and i.remind_at <= now() and i.remind_at > now() - interval '3 hours' for update skip locked loop
    update public.plan_items set reminded_at = now() where id = r.id;
    perform private.push(r.user_id, 'plan', '⏰ ' || r.title, coalesce(nullif(left(r.note, 140), ''), 'Erinnerung aus deinem Tagesplaner'), '/#plan-' || r.id);
  end loop;

  for r in select p.* from public.plan_profile p where p.enabled and p.morning_on and (p.last_morning is null or p.last_morning < today)
            and lt >= p.morning and lt < least(p.morning + interval '3 hours', time '21:00') loop
    update public.plan_profile set last_morning = today where user_id = r.user_id;
    nm := coalesce(nullif(r.name, ''), private.pname(r.user_id), 'du');
    select string_agg(x.title, ', '), count(*) into todo, n from (select i.title from public.plan_items i where i.user_id = r.user_id and i.kind = 'task' and i.done_at is null
      and (i.day <= today or i.due <= today + 1) order by i.prio desc, i.at nulls last, i.created_at limit 3) x;
    select h.title into nudge from public.plan_items h where h.user_id = r.user_id and h.kind = 'habit' and h.every_days is not null
      and (h.last_done is null or h.last_done + h.every_days <= today) order by (today - coalesce(h.last_done, today - h.every_days * 2))::float / h.every_days desc, h.prio desc limit 1;
    fl := private.plan_flame(r.user_id);
    perform private.push(r.user_id, 'plan', '☀️ Hey ' || nm || ', dein Tag',
      concat_ws(' · ', case when todo is not null then 'Heute: ' || todo end, case when nudge is not null then 'Heute mal: ' || nudge end,
        case when fl > 0 then '🔥 ' || fl || (case when fl = 1 then ' Tag' else ' Tage' end) end, case when todo is null and nudge is null then 'Plan deinen Tag in 1 Minute' end),
      '/#plan');
  end loop;

  if lt >= time '19:30' and lt < time '21:00' then
    for r in select p.* from public.plan_profile p where p.enabled and p.evening_on and (p.last_evening is null or p.last_evening < today) loop
      update public.plan_profile set last_evening = today where user_id = r.user_id;
      if exists (select 1 from public.plan_log l where l.user_id = r.user_id and l.day = today) then continue; end if;
      fl := private.plan_flame(r.user_id); if fl = 0 then continue; end if;
      select h.title into nudge from public.plan_items h where h.user_id = r.user_id and h.kind = 'habit' and h.every_days is not null
        and (h.last_done is null or h.last_done + h.every_days <= today) order by h.every_days limit 1;
      perform private.push(r.user_id, 'plan', '🔥 Deine Flamme (' || fl || (case when fl = 1 then ' Tag' else ' Tage' end) || ') geht heute aus',
        coalesce('Eine Sache reicht: ' || nudge, 'Eine erledigte Sache reicht, damit sie weiterbrennt'), '/#plan');
    end loop;
  end if;
end $$;
revoke all on function private.plan_tick() from public, anon, authenticated;
revoke all on function private.plan_add(uuid, jsonb) from public, anon, authenticated;
revoke all on function private.plan_flame(uuid) from public, anon, authenticated;
select cron.unschedule('plan-tick') where exists (select 1 from cron.job where jobname = 'plan-tick');
select cron.schedule('plan-tick', '* * * * *', 'select private.plan_tick()');

-- Briefkasten für alle (Wunsch von Nat, 29.11.2026): jede angemeldete Person darf Briefe scannen
-- (im Kalorien-Tracker gibt es dafür die Kachel „Brief scannen“). Die Briefe bleiben privat (nur die eigenen, siehe briefkasten.sql).
-- Der Tab „Briefe“ (statt Tippspiel) kommt erst, wenn man den Briefkasten nutzt: public.mail_tab() ist die alte Regel
-- (Admins, mail_access, wer schon Briefe hat).
create or replace function public.mail_tab() returns boolean
language sql stable security definer set search_path to '' as $$
  select (select auth.uid()) is not null and (public.news_is_admin()
    or exists (select 1 from public.mail_access a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.mail_letters l where l.user_id = (select auth.uid())));
$$;
grant execute on function public.mail_tab() to authenticated;

create or replace function public.mail_allowed() returns boolean
language sql stable security definer set search_path to '' as $$
  select (select auth.uid()) is not null;
$$;

-- Briefkasten, zweite Runde (Meldung von Nat, 28.11.2026):
-- * Nicht mehr warten: Das Handy lädt das PDF hoch und legt den Brief mit Status an, gelesen wird im Hintergrund
--   (api/brief.js, mode "read"). Ist er gelesen, kommt ein Push „Neuer Brief erfasst“ (ist die App offen, zeigt sie es selbst an).
-- * Mehrere Briefe auf einmal fotografiert: Der Server teilt sie an den Seitennummern auf, jeder Brief bekommt eine eigene Zeile,
--   ein eigenes PDF und einen eigenen Namen.
-- * Ordner bekommen ein eigenes Icon (Schlüssel wie „steuer“, „bank“) statt eines Emojis.
-- Nur Neues: zwei Spalten, eine Prüfung, ein Index, eine Funktion. Nichts Bestehendes wird geändert oder gelöscht.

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

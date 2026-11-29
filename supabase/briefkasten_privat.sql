-- Briefkasten: jeder Brief bleibt bei seiner Person (Wunsch von Nat, 29.11.2026: „kein data leak von Person zu Person“).
-- Lücke vorher: Die Lese-/Lösch-Regel für Dateien in „briefe“ erlaubt jede Datei, auf die ein EIGENER Brief zeigt.
-- Weil man den eigenen Brief ändern darf, hätte man file_path auf die Datei einer anderen Person setzen
-- und sie dann lesen oder löschen können (der Pfad hätte allerdings erraten werden müssen).
-- Jetzt: Wer als angemeldete Person einen Brief anlegt oder dessen Datei ändert, darf nur auf Dateien
-- im EIGENEN Ordner (<eigene id>/…) zeigen; scanned_by lässt sich nicht nachträglich ändern.
-- Der Server (ohne Anmeldung, auth.uid() leer) und mail_give (ändert nur user_id) sind nicht betroffen.
-- Kann mehrfach ausgeführt werden.
create or replace function private.mail_letters_guard() returns trigger
language plpgsql security definer set search_path to '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.scanned_by is distinct from old.scanned_by then
      raise exception 'mail: scanned_by darf sich nicht ändern' using errcode = '42501';
    end if;
    if new.file_path is distinct from old.file_path and new.file_path is not null
       and split_part(new.file_path, '/', 1) <> me::text then
      raise exception 'mail: Datei liegt nicht im eigenen Ordner' using errcode = '42501';
    end if;
  elsif new.file_path is not null and split_part(new.file_path, '/', 1) <> me::text then
    raise exception 'mail: Datei liegt nicht im eigenen Ordner' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.mail_letters_guard() from public;

drop trigger if exists mail_letters_guard on public.mail_letters;
create trigger mail_letters_guard before insert or update on public.mail_letters
  for each row execute function private.mail_letters_guard();

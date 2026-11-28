/* Chess.nat Briefkasten (Wunsch von Nat, 28.11.2026): a photographed letter is read, named, sorted into a folder and
   searched by meaning. Only signed-in players who may use the mailbox (public.mail_allowed) can call it.
   mode "read": the phone has already put the PDF into the private bucket and made the row (state "reading"); this reads it
                in the background, as the person: all pages go to the AI, which also sees when one stack of photos holds
                several letters (page numbers „Seite 2 von 3“, a new letterhead). Each letter then gets its own row, its own
                PDF and its own name. At the end a push „Neuer Brief erfasst“ (public.mail_read_done). Answers 202 at once
                where Vercel can keep working after the answer (waitUntil), otherwise when it is done.
   mode "file": the older way (the pages are sent along, the phone waits); stays for phones with the old app version.
   mode "ask":  a question → the closest letters (mail_search, only the person's own) → a short answer naming them.
   AI via Vercel AI Gateway like api/kcal.js (env AI_KEY / AI_GATEWAY_API_KEY or the project's OIDC token). */
const crypto = require("crypto");
const SUPABASE_URL = "https://zpsfdpangmvqxbkvzibb.supabase.co";
const SUPABASE_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpwc2ZkcGFuZ212cXhia3Z6aWJiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM1NDcxMTUsImV4cCI6MjEwOTEyMzExNX0.XvVXgjOsOm0DQyrWCafc-y7LUYHYiX_H6R8g5ajLJpo";
const MODELS = (process.env.BRIEF_MODELS || process.env.GATEWAY_MODELS || "anthropic/claude-opus-5.5,google/gemini-2.5-flash").split(",").map(s => s.trim()).filter(Boolean);
const EMBED_MODELS = (process.env.EMBED_MODELS || "google/gemini-embedding-001,google/text-multilingual-embedding-002,alibaba/qwen3-embedding-0.6b,mistral/mistral-embed,openai/text-embedding-3-small").split(",").map(s => s.trim()).filter(Boolean);
const DIM = 768, NOPE = {}, MAX_PAGES = 20;
const soon = ms => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? {signal: AbortSignal.timeout(ms)} : {});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const KINDS = ["Rechnung", "Mahnung", "Zahlungserinnerung", "Steuerbescheid", "Bescheid", "Vertrag", "Kündigung", "Versicherung", "Krankenkasse", "Kontoauszug", "Bank", "Lohnabrechnung", "Arzt", "Behörde", "Information", "Werbung", "Privat", "Sonstiges"];
/* the folder icons the app draws itself (games/brief.js, FOLDER_IC); no emojis */
const ICONS = ["steuer", "bank", "versicherung", "gesundheit", "haus", "arbeit", "vertrag", "auto", "behoerde", "rechnung", "privat", "werbung", "telefon", "energie", "bildung", "familie", "rente", "reise", "eingang", "ordner"];
const FILE = {type: "object", additionalProperties: false,
  required: ["readable", "title", "sender", "recipient", "kind", "letter_date", "summary", "labels", "folder", "folder_new", "folder_emoji", "folder_about", "amount", "currency", "due_date", "action", "reference", "iban", "text", "confidence", "question", "options"],
  properties: {
    readable: {type: "boolean", description: "false, wenn auf den Bildern kein Brief/Dokument zu lesen ist"},
    title: {type: "string", description: "Kurzer, eindeutiger Titel, 3–7 Wörter, z. B. „hkk Beitragsbescheid 2027“ oder „Mahnung Telekom November“"},
    sender: {type: "string", description: "Absender (Firma/Behörde/Person), kurz, z. B. „hkk Krankenkasse“"},
    recipient: {type: "string", description: "An wen der Brief gerichtet ist (Name wie auf dem Brief), sonst leer"},
    kind: {type: "string", enum: KINDS},
    letter_date: {type: "string", description: "Datum des Briefs als JJJJ-MM-TT, sonst leer"},
    summary: {type: "string", description: "1–3 Sätze: worum es geht und was zu tun ist"},
    labels: {type: "array", items: {type: "string"}, description: "5–12 Schlagwörter für die Suche: Absender, Art, Thema, Jahr, Vertrags-/Kundennummer, Personen"},
    folder: {type: "string", description: "Ordnerpfad, höchstens zwei Ebenen mit „/“, z. B. „Krankenkasse & Gesundheit/hkk“"},
    folder_new: {type: "boolean", description: "true, wenn der Ordner neu angelegt werden soll"},
    folder_emoji: {type: "string", description: "Ein Emoji für den Ordner"},
    folder_about: {type: "string", description: "Was in diesen Ordner gehört, ein kurzer Satz"},
    amount: {type: "number", description: "Zu zahlender/erstattender Betrag, sonst -1"},
    currency: {type: "string", description: "z. B. €"},
    due_date: {type: "string", description: "Frist oder Zahlungsziel als JJJJ-MM-TT, sonst leer"},
    action: {type: "string", description: "Was zu tun ist, kurz, z. B. „84,50 € überweisen“ oder „Widerspruch möglich“, sonst leer"},
    reference: {type: "string", description: "Kunden-, Vertrags-, Steuer- oder Rechnungsnummer, sonst leer"},
    iban: {type: "string", description: "IBAN für eine Zahlung, sonst leer"},
    text: {type: "string", description: "Der vollständige Text des Briefs, Seite für Seite, ohne Kommentar"},
    confidence: {type: "number", description: "0–1: wie sicher der Ordner passt"},
    question: {type: "string", description: "Nur wenn der Ordner wirklich unklar ist: eine kurze Frage, sonst leer"},
    options: {type: "array", items: {type: "string"}, description: "Bei einer Frage 2–4 Ordnerpfade zur Wahl, sonst leer"}}};
const FOLDERS_RULE = `Ordner: höchstens zwei Ebenen, Hauptordner nach Lebensbereich (z. B. „Krankenkasse & Gesundheit“, „Steuern & Finanzamt“, „Bank & Finanzen“, „Versicherungen“, „Wohnen & Nebenkosten“, „Arbeit & Gehalt“, „Verträge & Abos“, „Auto & Verkehr“, „Behörden“, „Rechnungen & Einkäufe“, „Privat“, „Werbung“), darunter bei wiederkehrenden Absendern ein Unterordner mit dem Absender (z. B. „Krankenkasse & Gesundheit/hkk“).
Nimm einen der VORHANDENEN Ordner, wenn er passt (genau so geschrieben). Lege nur einen neuen an, wenn keiner passt oder ein Unterordner für einen Absender die Ordnung deutlich besser macht. Frage nur, wenn du wirklich nicht weißt, wohin.
Daten: Briefdatum und Fristen immer als JJJJ-MM-TT. „Zahlbar innerhalb von 14 Tagen“ ab Briefdatum → rechne das Datum aus. Erfinde nichts: Was nicht draufsteht, bleibt leer (Betrag -1).`;
const FILE_SYS = `Du bist der Briefkasten einer Person: Sie fotografiert jeden Brief, den sie bekommt, und wirft das Papier danach weg. Du liest die Seiten genau, schreibst den ganzen Text ab und ordnest den Brief so ein, dass sie ihn Jahre später sofort wiederfindet.
${FOLDERS_RULE}`;

/* mode "read": one stack of photos, maybe several letters */
const LETTER = {type: "object", additionalProperties: false,
  required: ["pages", "title", "sender", "recipient", "kind", "letter_date", "summary", "labels", "folder", "folder_new", "folder_icon", "folder_about", "amount", "currency", "due_date", "action", "reference", "iban", "confidence", "question", "options"],
  properties: {
    pages: {type: "array", items: {type: "integer"}, description: "Die Fotos, die zu diesem Brief gehören (Nummern wie oben, 1 = erstes Foto), in der richtigen Seitenreihenfolge"},
    title: {type: "string", description: "Kurzer, eindeutiger Titel, 3–7 Wörter, mit Absender oder Thema und Jahr/Monat, z. B. „hkk Beitragsbescheid 2027“, „Einkommensteuerbescheid 2025“"},
    sender: FILE.properties.sender, recipient: FILE.properties.recipient, kind: FILE.properties.kind, letter_date: FILE.properties.letter_date,
    summary: FILE.properties.summary, labels: FILE.properties.labels, folder: FILE.properties.folder, folder_new: FILE.properties.folder_new,
    folder_icon: {type: "string", enum: ICONS, description: "Icon für den Ordner: steuer, bank, versicherung, gesundheit, haus (Wohnen), arbeit (Gehalt), vertrag (Verträge/Abos), auto, behoerde, rechnung (Einkäufe), privat, werbung, telefon (Handy/Internet), energie (Strom/Gas), bildung (Schule/Uni), familie, rente, reise, eingang, ordner"},
    folder_about: FILE.properties.folder_about, amount: FILE.properties.amount, currency: FILE.properties.currency, due_date: FILE.properties.due_date,
    action: FILE.properties.action, reference: FILE.properties.reference, iban: FILE.properties.iban, confidence: FILE.properties.confidence,
    question: FILE.properties.question, options: FILE.properties.options}};
const READ = {type: "object", additionalProperties: false, required: ["readable", "seen", "letters", "texts"],
  properties: {
    readable: {type: "boolean", description: "false, wenn auf den Fotos kein Brief/Dokument zu lesen ist"},
    seen: {type: "array", description: "Zuerst jedes Foto für sich, in der Reihenfolge der Fotos",
      items: {type: "object", additionalProperties: false, required: ["photo", "sender", "date", "page_mark", "starts_letter"], properties: {
        photo: {type: "integer", description: "Nummer des Fotos (1 = erstes)"},
        sender: {type: "string", description: "Absender, wie oben auf dem Blatt, sonst leer"},
        date: {type: "string", description: "Datum auf dem Blatt als JJJJ-MM-TT, sonst leer"},
        page_mark: {type: "string", description: "Seitenangabe wie gedruckt, z. B. „Seite 2 von 3“, „2/3“, „- 2 -“, sonst leer"},
        starts_letter: {type: "boolean", description: "true, wenn auf diesem Foto ein neuer Brief beginnt (Briefkopf mit Anschrift und Datum, „Seite 1“)"}}}},
    letters: {type: "array", description: "Die Briefe, in der Reihenfolge, in der sie fotografiert wurden; jedes Foto gehört zu genau einem Brief", items: LETTER},
    texts: {type: "array", description: "Ganz zum Schluss: der vollständige Text je Brief", items: {type: "object", additionalProperties: false, required: ["letter", "text"], properties: {
      letter: {type: "integer", description: "1 = erster Brief in letters"},
      text: {type: "string", description: "Der vollständige Text dieses Briefs, Seite für Seite, ohne Kommentar"}}}}}};
const READ_SYS = `Du bist der Briefkasten einer Person: Sie fotografiert jeden Brief, den sie bekommt, und wirft das Papier danach weg. Du liest die Fotos genau, schreibst den ganzen Text ab und ordnest jeden Brief so ein, dass sie ihn Jahre später sofort wiederfindet.
Auf den Fotos können MEHRERE Briefe sein (sie hat einen Stapel am Stück fotografiert). Trenne sie sorgfältig:
- Ein neuer Brief beginnt mit einem neuen Briefkopf (Absender, Anschriftfeld, Datum) oder wenn die Seitenzählung neu anfängt („Seite 1 von …“, „1/3“).
- „Seite 2 von 3“ gehört zum Brief mit „Seite 1 von 3“ desselben Absenders und Datums. Gleicher Absender heißt nicht gleicher Brief: anderes Datum, anderes Aktenzeichen oder neue Seite 1 = neuer Brief.
- Beilagen ohne eigenen Briefkopf (Erläuterungen, Merkblätter, Rückseiten, Überweisungsträger) gehören zum Brief davor.
- Liegt eine Seite an der falschen Stelle, ordne sie trotzdem ihrem Brief in der richtigen Reihenfolge zu.
Jeder Brief bekommt einen eigenen, eindeutigen Titel (zwei Briefe vom selben Absender unterscheiden sich im Titel, z. B. durch Art oder Jahr).
${FOLDERS_RULE}`;
const ANSWER = {type: "object", additionalProperties: false, required: ["answer", "ids"], properties: {
  answer: {type: "string", description: "Kurze Antwort auf Deutsch, nur aus den Briefen; Daten und Beträge nennen. Wenn nichts passt, sag das."},
  ids: {type: "array", items: {type: "string"}, description: "Die ids der Briefe, auf die sich die Antwort stützt, die wichtigsten zuerst"}}};

function readBody(req){
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  if (typeof req.body === "string") { try { return Promise.resolve(JSON.parse(req.body)); } catch(e) { return Promise.resolve({}); } }
  return new Promise(ok => { let s = ""; req.on("data", c => { s += c; }); req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch(e) { ok({}); } }); req.on("error", () => ok({})); });
}
const head = req => ({apikey: SUPABASE_ANON, Authorization: String(req.headers.authorization || ""), "Content-Type": "application/json"});
async function userOf(req){
  if (!/^Bearer .{20,}/.test(String(req.headers.authorization || ""))) return null;
  const r = await fetch(SUPABASE_URL + "/auth/v1/user", {headers: head(req)}).catch(() => null);
  if (!r || !r.ok) return null; const u = await r.json().catch(() => null); return u && u.id ? u : null;
}
async function rpc(req, name, args){
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {method: "POST", headers: head(req), body: JSON.stringify(args || {})}).catch(() => null);
  if (!r || !r.ok) throw Object.assign(new Error(name + " " + (r ? r.status : "net")), {status: 502}); return r.json();
}
/* the tables, as the signed-in person (row level security decides) */
async function rest(req, method, pth, body, prefer){
  const r = await fetch(SUPABASE_URL + "/rest/v1/" + pth, {method, headers: Object.assign(head(req), prefer ? {Prefer: prefer} : {}), body: body == null ? undefined : JSON.stringify(body)}).catch(e => ({ok: false, status: 0, text: async () => String(e)}));
  if (!r.ok) throw Object.assign(new Error(method + " " + pth.split("?")[0] + " " + r.status + " " + (await r.text().catch(() => "")).slice(0, 200)), {status: 502});
  const t = await r.text().catch(() => ""); try { return t ? JSON.parse(t) : null; } catch(e) { return null; }
}
/* the private bucket "briefe", as the signed-in person */
const objUrl = p => SUPABASE_URL + "/storage/v1/object/briefe/" + String(p).split("/").map(encodeURIComponent).join("/");
async function fileGet(req, p){
  const r = await fetch(SUPABASE_URL + "/storage/v1/object/authenticated/briefe/" + String(p).split("/").map(encodeURIComponent).join("/"), {headers: {apikey: SUPABASE_ANON, Authorization: String(req.headers.authorization || "")}}).catch(() => null);
  if (!r || !r.ok) throw Object.assign(new Error("download " + (r ? r.status : "net")), {status: 502});
  return Buffer.from(await r.arrayBuffer());
}
async function filePut(req, p, buf){
  const r = await fetch(objUrl(p), {method: "POST", headers: {apikey: SUPABASE_ANON, Authorization: String(req.headers.authorization || ""), "Content-Type": "application/pdf", "x-upsert": "false", "cache-control": "3600"}, body: buf}).catch(e => ({ok: false, status: 0, text: async () => String(e)}));
  if (!r.ok) throw Object.assign(new Error("upload " + r.status + " " + (await r.text().catch(() => "")).slice(0, 160)), {status: 502});
}
async function fileDel(req, p){ await fetch(objUrl(p), {method: "DELETE", headers: {apikey: SUPABASE_ANON, Authorization: String(req.headers.authorization || "")}}).catch(() => null); }

/* the PDFs come from the phone (games/brief.js): one JPEG per page. Out: the JPEGs with their size, in page order */
function pdfPages(buf){
  const s = buf.toString("latin1"), out = [], re = /\/Subtype\s*\/Image\b([\s\S]{0,500}?)>>\s*stream\r?\n/g; let m;
  while ((m = re.exec(s))){ const d = m[1], len = +((/\/Length\s+(\d+)/.exec(d) || [])[1] || 0); if (!/DCTDecode/.test(d) || !len) continue;
    const at = m.index + m[0].length; out.push({w: +((/\/Width\s+(\d+)/.exec(d) || [])[1] || 0), h: +((/\/Height\s+(\d+)/.exec(d) || [])[1] || 0), jpg: buf.subarray(at, at + len)}); re.lastIndex = at + len; }
  return out;
}
/* and back: a PDF from JPEG pages (the same layout the phone writes: A4 wide, one picture per page) */
function pdfBuild(pages){
  const parts = [], offs = []; let len = 0; const add = x => { const b = Buffer.isBuffer(x) ? x : Buffer.from(x, "latin1"); parts.push(b); len += b.length; };
  const n = pages.length, obj = i => { offs[i] = len; add(i + " 0 obj\n"); };
  add("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1); add("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  obj(2); add(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ")}] >>\nendobj\n`);
  pages.forEach((p, i) => { const pw = 595.28, ph = Math.round(pw * (p.h || 1414) / (p.w || 1000) * 100) / 100, pg = 3 + i * 3, im = pg + 1, ct = pg + 2, cs = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(pg); add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>\nendobj\n`);
    obj(im); add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`); add(p.jpg); add("\nendstream\nendobj\n");
    obj(ct); add(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream\nendobj\n`); });
  const xr = len, cnt = 3 + n * 3; add(`xref\n0 ${cnt}\n0000000000 65535 f \n` + offs.slice(1, cnt).map(o => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${cnt} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`);
  return Buffer.concat(parts);
}

const tokenOf = req => String(process.env.AI_GATEWAY_API_KEY || process.env.AI_KEY || "").trim() || req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN;
/* a long answer that ran out (the whole text of many pages comes last): keep everything before the texts */
function salvage(s){
  try { return JSON.parse(s); } catch(e) {}
  const i = s.lastIndexOf('"texts"'); if (i > 0){ try { return Object.assign(JSON.parse(s.slice(0, i).replace(/,\s*$/, "") + "}"), {texts: [], cut: true}); } catch(e) {} }
  return null;
}
async function ask(req, cfg){
  const token = tokenOf(req); if (!token) throw Object.assign(new Error("no ai credentials"), {status: 500});
  let last; const tried = {};
  const list = MODELS.filter(m => !(NOPE[m] > Date.now()));
  for (let i = 0; i < list.length; i++){ const model = list[i], again = tried[model] = (tried[model] || 0) + 1;
    const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", Object.assign({method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token},
      body: JSON.stringify({model, max_tokens: cfg.max, temperature: again > 1 ? .3 : 0,
        ...(/^google\//.test(model) ? {providerOptions: {google: {thinkingConfig: {thinkingBudget: cfg.think || 0}}}} : {}),
        response_format: {type: "json_schema", json_schema: {name: cfg.name, strict: true, schema: cfg.schema}},
        messages: [{role: "system", content: cfg.system}, {role: "user", content: cfg.user}]})}, soon(cfg.wait || 50000))).catch(e => ({ok: false, status: 0, text: async () => String(e)}));
    if (r.ok){ const j = await r.json().catch(() => null), out = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").replace(/^```(json)?|```$/g, "").trim();
      const p = cfg.salvage ? salvage(out) : (() => { try { return JSON.parse(out); } catch(e) { return null; } })();
      if (p){ p.model = model; return p; }
      last = Object.assign(new Error("bad json from " + model), {status: 502});
      /* the same model once more, a little less rigid (a model that starts repeating itself at temperature 0 mostly does not twice) */
      if (cfg.retry && again < 2) i--;
      continue; }
    last = Object.assign(new Error((await r.text().catch(() => "")).slice(0, 300)), {status: r.status, model});
    if (r.status === 403 || r.status === 402) NOPE[model] = Date.now() + 30 * 60e3;
    if (![400, 401, 402, 403, 404, 429].includes(r.status) && r.status !== 0) break;
  }
  throw last || new Error("no model");
}
/* one vector per letter, always 768 numbers (cut or padded, then length 1), so letters and questions can be compared in the database */
const fit = v => { const a = Array.from({length: DIM}, (_, i) => Number(v[i]) || 0); let n = 0; for (const x of a) n += x * x; n = Math.sqrt(n) || 1; return a.map(x => Math.round(x / n * 1e6) / 1e6); };
async function embed(req, text){
  const token = tokenOf(req); if (!token) return null;
  for (const model of EMBED_MODELS.filter(m => !(NOPE[m] > Date.now()))){
    const r = await fetch("https://ai-gateway.vercel.sh/v1/embeddings", Object.assign({method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token},
      body: JSON.stringify(Object.assign({model, input: [text.slice(0, 8000)]}, /text-embedding-3/.test(model) ? {dimensions: DIM} : {}))}, soon(12000))).catch(() => null);
    if (r && r.ok){ const j = await r.json().catch(() => null), e = j && j.data && j.data[0] && j.data[0].embedding; if (Array.isArray(e)) return {v: fit(e), model}; }
    if (r && (r.status === 403 || r.status === 402)) NOPE[model] = Date.now() + 30 * 60e3;
  }
  return null;
}
const berlin = () => new Intl.DateTimeFormat("de-DE", {timeZone: "Europe/Berlin", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric"}).format(new Date());
const isoOk = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(Date.parse(s)) ? s : "";
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const folderList = F => F.slice(0, 120).map(f => "- " + clip(f.path, 80) + (f.about ? " — " + clip(f.about, 100) : "")).join("\n") || "(noch keine)";
/* what the AI said about one letter, cleaned up */
function tidy(out){
  return {title: clip(out.title, 90) || "Brief", sender: clip(out.sender, 80), recipient: clip(out.recipient, 80), kind: KINDS.includes(out.kind) ? out.kind : "Sonstiges",
    letter_date: isoOk(out.letter_date), summary: clip(out.summary, 600), labels: [...new Set((out.labels || []).map(l => clip(l, 40)).filter(Boolean))].slice(0, 14),
    folder: clip(out.folder, 90).split("/").map(s => s.trim()).filter(Boolean).slice(0, 2).join("/") || "Sonstiges", folder_new: !!out.folder_new, folder_about: clip(out.folder_about, 140),
    folder_icon: ICONS.includes(out.folder_icon) ? out.folder_icon : "ordner", folder_emoji: clip(out.folder_emoji, 8) || "📁",
    amount: Number(out.amount) >= 0 ? Math.round(Number(out.amount) * 100) / 100 : null, currency: clip(out.currency, 6) || "€", due_date: isoOk(out.due_date), action: clip(out.action, 140),
    reference: clip(out.reference, 80), iban: clip(out.iban, 40).replace(/\s+/g, " "), confidence: Math.max(0, Math.min(1, Number(out.confidence) || 0)),
    question: clip(out.question, 200), options: (out.options || []).map(o => clip(o, 90)).filter(Boolean).slice(0, 4)};
}
/* which photos make which letter. Every photo belongs to exactly one letter; a photo the AI left out goes to the letter before it */
function split(out, n){
  const used = new Set(), L = [];
  (Array.isArray(out.letters) ? out.letters : []).forEach((l, ord) => { const idx = [];
    (Array.isArray(l.pages) ? l.pages : []).forEach(x => { const i = Math.round(Number(x)) - 1; if (i >= 0 && i < n && !used.has(i)){ used.add(i); idx.push(i); } });
    if (idx.length) L.push(Object.assign(tidy(l), {idx, ord})); });
  if (!L.length) return null;
  for (let i = 0; i < n; i++) if (!used.has(i)){ let to = L[0]; for (const l of L) if (Math.min(...l.idx) <= i) to = l; to.idx.push(i); }
  const texts = Array.isArray(out.texts) ? out.texts : [];
  L.forEach(l => { const t = texts.find(x => Math.round(Number(x.letter)) - 1 === l.ord) || (L.length === 1 && texts[0]); l.text = t ? String(t.text || "").slice(0, 60000) : ""; });
  return L.sort((a, b) => Math.min(...a.idx) - Math.min(...b.idx));
}
const cols = (l, me) => ({title: l.title, sender: l.sender || null, recipient: l.recipient || null, kind: l.kind, letter_date: l.letter_date || null, summary: l.summary || null,
  folder: l.folder, labels: l.labels, amount: l.amount, currency: l.amount != null ? l.currency : null, due_date: l.due_date || null, action: l.action || null,
  reference: l.reference || null, iban: l.iban || null, body: l.text || null, emb: l.emb ? "[" + l.emb.join(",") + "]" : null, emb_model: l.emb_model || null});
/* Vercel keeps the function alive after the answer for work handed to waitUntil (what @vercel/functions does) */
function laterFn(){ try { const c = globalThis[Symbol.for("@vercel/request-context")], x = c && c.get && c.get(); return x && typeof x.waitUntil === "function" ? p => x.waitUntil(p) : null; } catch(e) { return null; } }

async function readLetter(req, user, id, b){
  const rows = await rest(req, "GET", `mail_letters?id=eq.${id}&select=id,user_id,scanned_by,created_at,pages,file_path,thumb,state,ai,updated_at`), row = rows && rows[0];
  if (!row || row.user_id !== user.id) return {error: "not_found"};
  const ai0 = row.ai && typeof row.ai === "object" ? row.ai : {};
  if (row.state === "done" && !b.force) return {ok: true, ids: [id], already: true};
  if (row.state === "reading" && ai0.lock && Date.now() - ai0.lock < 150e3 && !b.force) return {ok: true, busy: true};
  const tries = (ai0.tries || 0) + 1;
  await rest(req, "PATCH", `mail_letters?id=eq.${id}`, {state: "reading", ai: Object.assign({}, ai0, {tries, lock: Date.now(), error: null}), updated_at: new Date().toISOString()});
  try {
    if (!row.file_path) throw new Error("keine Datei");
    const pages = pdfPages(await fileGet(req, row.file_path)); if (!pages.length) throw new Error("keine Seiten im PDF");
    const F = (await rest(req, "GET", "mail_folders?select=path,about,icon&order=path").catch(() => [])) || [];
    const show = pages.slice(0, MAX_PAGES);
    const out = await ask(req, {name: "brief_read", schema: READ, system: READ_SYS, max: 32000, think: 1024, wait: 170000, salvage: true, retry: true,
      user: [{type: "text", text: `Heute ist ${berlin()}. Fotografiert von: ${clip(b.me, 40) || "?"}.\nVORHANDENE ORDNER:\n${folderList(F)}\n\n${show.length} Foto(s)${pages.length > show.length ? ` (dazu ${pages.length - show.length} weitere, nicht mitgeschickt; sie gehören zum letzten Brief)` : ""}, in der Reihenfolge, in der sie fotografiert wurden:`},
        ...show.flatMap((p, i) => [{type: "text", text: `Foto ${i + 1}:`}, {type: "image_url", image_url: {url: "data:image/jpeg;base64," + p.jpg.toString("base64")}}])]});
    if (out.readable === false && !(out.letters || []).length) throw new Error("nicht lesbar");
    const L = split(out, pages.length) || [Object.assign(tidy((out.letters || [])[0] || {}), {idx: pages.map((_, i) => i), text: ""})];
    for (const l of L){ const e = await embed(req, [l.title, l.sender, l.kind, l.summary, l.labels.join(", "), l.text].join("\n")).catch(() => null); if (e){ l.emb = e.v; l.emb_model = e.model; } }
    const aiOf = (l, k) => ({model: out.model, confidence: l.confidence, question: l.question, options: l.options, tries, v: 2, ...(out.cut ? {cut: true} : {}), ...(L.length > 1 ? {split: {of: id, part: k + 1, total: L.length}} : {})});
    const now = new Date().toISOString(), ids = [];
    const whole = L.length === 1 && L[0].idx.length === pages.length && L[0].idx.every((p, i) => p === i);
    if (whole){
      await rest(req, "PATCH", `mail_letters?id=eq.${id}`, Object.assign(cols(L[0]), {state: "done", ai: aiOf(L[0], 0), updated_at: now}));
      ids.push(id);
    } else {
      /* one PDF per letter; the new rows first, so no page is ever missing from the mailbox */
      const made = [];
      for (const [k, l] of L.entries()){ const path = user.id + "/" + crypto.randomUUID() + ".pdf"; await filePut(req, path, pdfBuild(l.idx.map(i => pages[i]))); made.push({id: k ? crypto.randomUUID() : id, path, l, k}); }
      for (const m of made.slice(1))
        await rest(req, "POST", "mail_letters", Object.assign(cols(m.l), {id: m.id, user_id: user.id, scanned_by: user.id, created_at: row.created_at, pages: m.l.idx.length, file_path: m.path,
          thumb: m.l.idx[0] === 0 ? row.thumb : null, state: "done", ai: aiOf(m.l, m.k), updated_at: now}), "return=minimal");
      /* the old PDF goes while the row still points at it (that is what lets the person delete it), then the row gets its own */
      await fileDel(req, row.file_path);
      const first = Object.assign(cols(made[0].l), {pages: made[0].l.idx.length, file_path: made[0].path, thumb: made[0].l.idx[0] === 0 ? row.thumb : null, state: "done", ai: aiOf(made[0].l, 0), updated_at: now});
      for (let t = 0; ; t++){ try { await rest(req, "PATCH", `mail_letters?id=eq.${id}`, first); break; } catch(e){ if (t >= 2) throw e; await new Promise(r => setTimeout(r, 800)); } }
      made.forEach(m => ids.push(m.id));
    }
    /* folders the AI made up: with their icon */
    const have = new Set(F.map(f => f.path)), seen = new Set();
    for (const l of L){ if (have.has(l.folder) || seen.has(l.folder)) continue; seen.add(l.folder);
      await rest(req, "POST", "mail_folders", {user_id: user.id, path: l.folder, icon: l.folder_icon, about: l.folder_about || null}, "resolution=ignore-duplicates,return=minimal").catch(() => null); }
    await rpc(req, "mail_read_done", {p_ids: ids, p_failed: false}).catch(() => null);
    return {ok: true, ids, letters: L.map((l, k) => ({id: ids[k], title: l.title, sender: l.sender, pages: l.idx.map(i => i + 1)}))};
  } catch(e){
    const msg = String(e && e.message || e).slice(0, 200);
    await rest(req, "PATCH", `mail_letters?id=eq.${id}`, {state: "failed", ai: Object.assign({}, ai0, {tries, lock: null, error: msg}), updated_at: new Date().toISOString()}).catch(() => null);
    await rpc(req, "mail_read_done", {p_ids: [id], p_failed: true}).catch(() => null);
    return {error: msg, status: e && e.status};
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({error: "POST only"});
  const user = await userOf(req); if (!user) return res.status(401).json({error: "signin"});
  try { if (!(await rpc(req, "mail_allowed"))) return res.status(403).json({error: "not_allowed"}); } catch(e) { return res.status(502).json({error: "db"}); }
  const b = await readBody(req);
  try {
    if (b.mode === "read"){
      const id = String(b.id || ""); if (!UUID.test(id)) return res.status(400).json({error: "id"});
      const later = laterFn(), work = readLetter(req, user, id, b).catch(e => ({error: String(e && e.message || e)}));
      if (later && !b.wait){ later(work); return res.status(202).json({ok: true, later: true}); }
      const r = await work; return res.status(r.error ? (r.error === "not_found" ? 404 : 502) : 200).json(r);
    }
    if (b.mode === "file"){
      const pages = (Array.isArray(b.pages) ? b.pages : []).filter(p => typeof p === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p) && p.length <= 1600000).slice(0, 4);
      if (!pages.length) return res.status(400).json({error: "pages"});
      const folders = folderList(Array.isArray(b.folders) ? b.folders : []);
      const more = Math.max(0, (+b.total || pages.length) - pages.length);
      const out = await ask(req, {name: "brief", schema: FILE, system: FILE_SYS, max: 8000, wait: 55000,
        user: [{type: "text", text: `Heute ist ${berlin()}. Fotografiert von: ${clip(b.me, 40) || "?"}.\nVORHANDENE ORDNER:\n${folders}\n\n${pages.length} Seite(n)${more ? ` (dazu ${more} weitere, nicht mitgeschickt)` : ""}, in dieser Reihenfolge:`},
          ...pages.map(url => ({type: "image_url", image_url: {url}}))]});
      const r = Object.assign(tidy(out), {readable: !!out.readable, text: String(out.text || "").slice(0, 60000), model: out.model});
      const e = await embed(req, [r.title, r.sender, r.kind, r.summary, r.labels.join(", "), r.text].join("\n")).catch(() => null);
      if (e){ r.emb = e.v; r.emb_model = e.model; }
      return res.status(200).json(r);
    }
    if (b.mode === "ask"){
      const q = clip(b.q, 400); if (q.length < 2) return res.status(400).json({error: "q"});
      const e = await embed(req, q).catch(() => null); let hits = [];
      if (e) hits = await rpc(req, "mail_search", {q: "[" + e.v.join(",") + "]", n: 8}).catch(() => []);
      /* the words typed count too (a customer number, a name): those letters come along */
      const ids = [...new Set((hits || []).map(h => h.id).concat((Array.isArray(b.also) ? b.also : []).map(String)))].filter(x => UUID.test(x)).slice(0, 10);
      if (!ids.length) return res.status(200).json({answer: "Dazu habe ich keinen Brief gefunden.", ids: [], hits: []});
      const r = await fetch(SUPABASE_URL + "/rest/v1/mail_letters?select=id,title,sender,kind,folder,letter_date,created_at,due_date,amount,currency,action,reference,summary,body,task_done&id=in.(" + ids.join(",") + ")", {headers: head(req)}).catch(() => null);
      const L = r && r.ok ? await r.json() : [];
      const ctx = L.map(l => `id ${l.id}\nTitel: ${l.title}\nAbsender: ${l.sender || "?"} · Art: ${l.kind || "?"} · Ordner: ${l.folder}\nBriefdatum: ${l.letter_date || "?"} · fotografiert: ${String(l.created_at).slice(0, 10)}${l.due_date ? " · Frist: " + l.due_date + (l.task_done ? " (erledigt)" : "") : ""}${l.amount != null ? " · Betrag: " + l.amount + " " + (l.currency || "€") : ""}${l.reference ? " · Nr.: " + l.reference : ""}\nKurz: ${l.summary || ""}\nText: ${clip(l.body, 1800)}`).join("\n\n---\n\n");
      const out = await ask(req, {name: "brief_answer", schema: ANSWER, max: 1200, wait: 30000, system: "Du beantwortest Fragen einer Person zu ihren eigenen, abfotografierten Briefen. Antworte kurz und konkret, nur mit dem, was in den Briefen steht.",
        user: `Heute ist ${berlin()}.\nFRAGE: ${q}\n\nBRIEFE:\n${ctx}`});
      return res.status(200).json({answer: clip(out.answer, 2000), ids: (out.ids || []).filter(x => ids.includes(x)), hits: hits || []});
    }
    return res.status(400).json({error: "mode"});
  } catch(e) { return res.status(e.status && e.status < 600 ? (e.status >= 500 ? e.status : 502) : 500).json({error: String(e.message || e).slice(0, 300)}); }
};
module.exports._t = {fit, FILE, READ, KINDS, ICONS, pdfPages, pdfBuild, split, salvage};

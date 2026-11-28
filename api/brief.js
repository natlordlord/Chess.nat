/* Chess.nat Briefkasten (Wunsch von Nat, 28.11.2026): a photographed letter is read, named, sorted into a folder and
   searched by meaning. Only signed-in players who may use the mailbox (public.mail_allowed) can call it.
   mode "file": the pages (JPEG data URLs, the phone straightened and cut them out) → what the letter is, the whole text,
                a folder (one of the person's folders, or a new one the AI thinks is better), labels, a deadline, a vector.
   mode "ask":  a question → the closest letters (mail_search, only the person's own) → a short answer naming them.
   AI via Vercel AI Gateway like api/kcal.js (env AI_KEY / AI_GATEWAY_API_KEY or the project's OIDC token). */
const SUPABASE_URL = "https://zpsfdpangmvqxbkvzibb.supabase.co";
const SUPABASE_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpwc2ZkcGFuZ212cXhia3Z6aWJiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM1NDcxMTUsImV4cCI6MjEwOTEyMzExNX0.XvVXgjOsOm0DQyrWCafc-y7LUYHYiX_H6R8g5ajLJpo";
const MODELS = (process.env.BRIEF_MODELS || process.env.GATEWAY_MODELS || "anthropic/claude-opus-5.5,google/gemini-2.5-flash").split(",").map(s => s.trim()).filter(Boolean);
const EMBED_MODELS = (process.env.EMBED_MODELS || "google/gemini-embedding-001,google/text-multilingual-embedding-002,alibaba/qwen3-embedding-0.6b,mistral/mistral-embed,openai/text-embedding-3-small").split(",").map(s => s.trim()).filter(Boolean);
const DIM = 768, NOPE = {};
const soon = ms => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? {signal: AbortSignal.timeout(ms)} : {});

const KINDS = ["Rechnung", "Mahnung", "Zahlungserinnerung", "Steuerbescheid", "Bescheid", "Vertrag", "Kündigung", "Versicherung", "Krankenkasse", "Kontoauszug", "Bank", "Lohnabrechnung", "Arzt", "Behörde", "Information", "Werbung", "Privat", "Sonstiges"];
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
const FILE_SYS = `Du bist der Briefkasten einer Person: Sie fotografiert jeden Brief, den sie bekommt, und wirft das Papier danach weg. Du liest die Seiten genau, schreibst den ganzen Text ab und ordnest den Brief so ein, dass sie ihn Jahre später sofort wiederfindet.
Ordner: höchstens zwei Ebenen, Hauptordner nach Lebensbereich (z. B. „Krankenkasse & Gesundheit“, „Steuern & Finanzamt“, „Bank & Finanzen“, „Versicherungen“, „Wohnen & Nebenkosten“, „Arbeit & Gehalt“, „Verträge & Abos“, „Auto & Verkehr“, „Behörden“, „Rechnungen & Einkäufe“, „Privat“, „Werbung“), darunter bei wiederkehrenden Absendern ein Unterordner mit dem Absender (z. B. „Krankenkasse & Gesundheit/hkk“).
Nimm einen der VORHANDENEN Ordner, wenn er passt (genau so geschrieben). Lege nur einen neuen an, wenn keiner passt oder ein Unterordner für einen Absender die Ordnung deutlich besser macht. Frage nur, wenn du wirklich nicht weißt, wohin.
Daten: Briefdatum und Fristen immer als JJJJ-MM-TT. „Zahlbar innerhalb von 14 Tagen“ ab Briefdatum → rechne das Datum aus. Erfinde nichts: Was nicht draufsteht, bleibt leer (Betrag -1).`;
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
const tokenOf = req => String(process.env.AI_GATEWAY_API_KEY || process.env.AI_KEY || "").trim() || req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN;
async function ask(req, cfg){
  const token = tokenOf(req); if (!token) throw Object.assign(new Error("no ai credentials"), {status: 500});
  let last;
  for (const model of MODELS.filter(m => !(NOPE[m] > Date.now()))){
    const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", Object.assign({method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token},
      body: JSON.stringify({model, max_tokens: cfg.max, temperature: 0,
        ...(/^google\//.test(model) ? {providerOptions: {google: {thinkingConfig: {thinkingBudget: 0}}}} : {}),
        response_format: {type: "json_schema", json_schema: {name: cfg.name, strict: true, schema: cfg.schema}},
        messages: [{role: "system", content: cfg.system}, {role: "user", content: cfg.user}]})}, soon(cfg.wait || 50000))).catch(e => ({ok: false, status: 0, text: async () => String(e)}));
    if (r.ok){ const j = await r.json(), out = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").replace(/^```(json)?|```$/g, "").trim();
      try { const p = JSON.parse(out); p.model = model; return p; } catch(e) { last = Object.assign(new Error("bad json from " + model), {status: 502}); continue; } }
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

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({error: "POST only"});
  const user = await userOf(req); if (!user) return res.status(401).json({error: "signin"});
  try { if (!(await rpc(req, "mail_allowed"))) return res.status(403).json({error: "not_allowed"}); } catch(e) { return res.status(502).json({error: "db"}); }
  const b = await readBody(req);
  try {
    if (b.mode === "file"){
      const pages = (Array.isArray(b.pages) ? b.pages : []).filter(p => typeof p === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p) && p.length <= 1600000).slice(0, 4);
      if (!pages.length) return res.status(400).json({error: "pages"});
      const folders = (Array.isArray(b.folders) ? b.folders : []).slice(0, 120).map(f => "- " + clip(f.path, 80) + (f.about ? " — " + clip(f.about, 100) : "")).join("\n") || "(noch keine)";
      const more = Math.max(0, (+b.total || pages.length) - pages.length);
      const out = await ask(req, {name: "brief", schema: FILE, system: FILE_SYS, max: 8000, wait: 55000,
        user: [{type: "text", text: `Heute ist ${berlin()}. Fotografiert von: ${clip(b.me, 40) || "?"}.\nVORHANDENE ORDNER:\n${folders}\n\n${pages.length} Seite(n)${more ? ` (dazu ${more} weitere, nicht mitgeschickt)` : ""}, in dieser Reihenfolge:`},
          ...pages.map(url => ({type: "image_url", image_url: {url}}))]});
      const r = {readable: !!out.readable, title: clip(out.title, 90) || "Brief", sender: clip(out.sender, 80), recipient: clip(out.recipient, 80), kind: KINDS.includes(out.kind) ? out.kind : "Sonstiges",
        letter_date: isoOk(out.letter_date), summary: clip(out.summary, 600), labels: [...new Set((out.labels || []).map(l => clip(l, 40)).filter(Boolean))].slice(0, 14),
        folder: clip(out.folder, 90).split("/").map(s => s.trim()).filter(Boolean).slice(0, 2).join("/") || "Sonstiges", folder_new: !!out.folder_new, folder_emoji: clip(out.folder_emoji, 8) || "📁", folder_about: clip(out.folder_about, 140),
        amount: Number(out.amount) >= 0 ? Math.round(Number(out.amount) * 100) / 100 : null, currency: clip(out.currency, 6) || "€", due_date: isoOk(out.due_date), action: clip(out.action, 140),
        reference: clip(out.reference, 80), iban: clip(out.iban, 40).replace(/\s+/g, " "), text: String(out.text || "").slice(0, 60000), confidence: Math.max(0, Math.min(1, Number(out.confidence) || 0)),
        question: clip(out.question, 200), options: (out.options || []).map(o => clip(o, 90)).filter(Boolean).slice(0, 4), model: out.model};
      const e = await embed(req, [r.title, r.sender, r.kind, r.summary, r.labels.join(", "), r.text].join("\n")).catch(() => null);
      if (e){ r.emb = e.v; r.emb_model = e.model; }
      return res.status(200).json(r);
    }
    if (b.mode === "ask"){
      const q = clip(b.q, 400); if (q.length < 2) return res.status(400).json({error: "q"});
      const e = await embed(req, q).catch(() => null); let hits = [];
      if (e) hits = await rpc(req, "mail_search", {q: "[" + e.v.join(",") + "]", n: 8}).catch(() => []);
      /* the words typed count too (a customer number, a name): those letters come along */
      const ids = [...new Set((hits || []).map(h => h.id).concat((Array.isArray(b.also) ? b.also : []).map(String)))].filter(x => /^[0-9a-f-]{36}$/.test(x)).slice(0, 10);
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
module.exports._t = {fit, FILE, KINDS};

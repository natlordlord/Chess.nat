/* Chess.nat Tagesplaner (Wunsch von Nat, 20.12.2026): die KI hinter dem Planer. Nur für Angemeldete, die den Planer an haben
   (plan_profile.enabled). Gespeichert wird hier nichts: das Handy trägt ein, was die KI vorschlägt.
   mode "parse": Gesprochenes oder Getipptes („morgen um 12:30 an den Zahnarzt erinnern“, „jeden Sonntag Klo putzen“,
                 „Urlaub bis 3. Januar“, „bis Freitag drei Bewerbungen schreiben“) → Einträge (Aufgabe, Ziel, Routine, Zeitraum)
                 mit Tag, Uhrzeit, Erinnerung, Frist, Wiederholung und dem passenden Ziel.
   mode "day":   „Plan meinen Tag“: aus offenen Aufgaben, fälligen Routinen, Zielen, Fristen und Zeiträumen ein machbarer Tag
                 (3–6 Dinge, je ein Satz warum), dazu ein kurzer, freundlicher Satz an die Person.
   mode "steps": ein großes Ziel in kleine, sofort machbare Schritte zerlegen (Zwischenerfolge).
   KI über das Vercel AI Gateway wie api/brief.js (env AI_KEY / AI_GATEWAY_API_KEY oder das OIDC-Token des Projekts). */
const SUPABASE_URL = "https://zpsfdpangmvqxbkvzibb.supabase.co";
const SUPABASE_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpwc2ZkcGFuZ212cXhia3Z6aWJiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM1NDcxMTUsImV4cCI6MjEwOTEyMzExNX0.XvVXgjOsOm0DQyrWCafc-y7LUYHYiX_H6R8g5ajLJpo";
const MODELS = (process.env.PLAN_MODELS || process.env.GATEWAY_MODELS || "anthropic/claude-opus-5.5,google/gemini-2.5-flash").split(",").map(s => s.trim()).filter(Boolean);
const NOPE = {};
const soon = ms => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? {signal: AbortSignal.timeout(ms)} : {});

/* the icons the app draws itself (games/plan.js, PI); no emojis */
const ICONS = ["check", "broom", "bath", "shirt", "scissors", "bed", "shower", "job", "house", "car", "money", "mail", "phone", "doc", "cart", "sport", "book", "heart", "star", "plane", "clock", "people", "food", "health"];
const D = "JJJJ-MM-TT oder leer";
const ITEM = {type: "object", additionalProperties: false,
  required: ["kind", "title", "note", "icon", "day", "at", "due", "start_day", "end_day", "remind", "every_days", "goal", "prio"],
  properties: {
    kind: {type: "string", enum: ["task", "goal", "habit", "event"], description: "task = einmalige Aufgabe; goal = großes Ziel, das länger dauert (Job finden, Wohnung kaufen); habit = Routine, die immer wieder fällig wird (Klo putzen, Wäsche, Duschen, Friseur); event = Termin oder Zeitraum (Urlaub, Reise, Arzttermin)"},
    title: {type: "string", description: "Kurz und klar, wie auf einem Zettel, 2–7 Wörter, ohne Datum, z. B. „Zahnarzt anrufen“, „Klo putzen“, „Urlaub“"},
    note: {type: "string", description: "Was sonst noch gesagt wurde und wichtig ist, sonst leer"},
    icon: {type: "string", enum: ICONS, description: "broom=aufräumen/putzen, bath=Klo/Bad, shirt=Wäsche, scissors=Friseur, bed=Bett/Schlaf, shower=duschen/pflegen, job=Arbeit/Bewerbung, house=Wohnung/Haus, car=Auto, money=Geld/Bank/Steuer, mail=Mail/Post, phone=anrufen, doc=Papierkram, cart=einkaufen, sport=Sport, book=lernen/lesen, heart=Familie/Freunde, plane=Reise/Urlaub, clock=Termin, health=Arzt/Gesundheit, food=Essen/Kochen, star=sonst Wichtiges, check=sonst"},
    day: {type: "string", description: "task: an welchem Tag (" + D + "); „heute“, „morgen“, „Freitag“ ausrechnen. Leer, wenn kein Tag genannt und es keine Erinnerung gibt"},
    at: {type: "string", description: "Uhrzeit HH:MM bei task oder event, sonst leer"},
    due: {type: "string", description: "Frist/„bis wann“ (" + D + "), bei goal das Zieldatum, sonst leer"},
    start_day: {type: "string", description: "event: erster Tag (" + D + "); ein Zeitraum „bis 3. Januar“ ohne Anfang beginnt heute"},
    end_day: {type: "string", description: "event: letzter Tag (" + D + "), bei einem einzelnen Termin = start_day"},
    remind: {type: "string", description: "Wann erinnert werden soll, als JJJJ-MM-TTTHH:MM Ortszeit, sonst leer. „Erinnere mich um 12:30“ → heute 12:30 (ist das schon vorbei: morgen). Ein Termin mit Uhrzeit ohne genannte Erinnerung: 30 Minuten vorher"},
    every_days: {type: "integer", description: "habit: alle wie viele Tage (täglich 1, jede Woche 7, alle zwei Wochen 14, monatlich 30, Friseur ohne Angabe 35), sonst 0"},
    goal: {type: "string", description: "Gehört die Aufgabe zu einem der VORHANDENEN ZIELE, genau dessen Titel, sonst leer"},
    prio: {type: "integer", description: "0 normal, 1 wichtig, 2 dringend/sehr wichtig"}}};
const PARSE = {type: "object", additionalProperties: false, required: ["items", "say"], properties: {
  items: {type: "array", items: ITEM, description: "Ein Eintrag je Sache, die gesagt wurde (auch mehrere)"},
  say: {type: "string", description: "Ein kurzer Satz zurück, locker und auf Deutsch, z. B. „Steht drin: morgen 12:30 erinnere ich dich.“"}}};
const DAY = {type: "object", additionalProperties: false, required: ["say", "picks", "add"], properties: {
  say: {type: "string", description: "1–2 Sätze an die Person mit Vornamen: motivierend, ehrlich, konkret, kein Kitsch"},
  picks: {type: "array", items: {type: "object", additionalProperties: false, required: ["id", "why"], properties: {
    id: {type: "string", description: "id eines vorhandenen Eintrags (Aufgabe oder Routine)"}, why: {type: "string", description: "warum heute, ein kurzer Satz"}}}, description: "Was heute dran ist, das Wichtigste zuerst"},
  add: {type: "array", items: ITEM, description: "Höchstens 3 neue kleine Schritte für heute zu den Zielen (kind task, day = heute, goal = Titel des Ziels), nur wenn ein Ziel gerade keinen offenen Schritt hat"}}};
const STEPS = {type: "object", additionalProperties: false, required: ["say", "steps"], properties: {
  say: {type: "string", description: "Ein Satz Mut, konkret zum Ziel"},
  steps: {type: "array", items: {type: "object", additionalProperties: false, required: ["title", "note", "day", "icon"], properties: {
    title: {type: "string", description: "kleiner, konkreter Schritt, in höchstens einer Stunde machbar, 2–8 Wörter"},
    note: {type: "string", description: "kurzer Hinweis, wie genau, sonst leer"},
    day: {type: "string", description: "Vorschlag, an welchem Tag (" + D + "), verteilt über die nächsten Tage"},
    icon: {type: "string", enum: ICONS}}}, description: "4–6 Schritte in sinnvoller Reihenfolge"}}};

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
/* the planner is on for this person (their own row, row level security decides) */
async function allowed(req){
  const r = await fetch(SUPABASE_URL + "/rest/v1/plan_profile?select=enabled", {headers: head(req)}).catch(() => null);
  if (!r || !r.ok) return false; const j = await r.json().catch(() => []); return !!(j && j[0] && j[0].enabled);
}
const tokenOf = req => String(process.env.AI_GATEWAY_API_KEY || process.env.AI_KEY || "").trim() || req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN;
async function ask(req, cfg){
  const token = tokenOf(req); if (!token) throw Object.assign(new Error("no ai credentials"), {status: 500});
  let last;
  for (const model of MODELS.filter(m => !(NOPE[m] > Date.now()))){
    const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", Object.assign({method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token},
      body: JSON.stringify({model, max_tokens: cfg.max || 2000, temperature: 0,
        ...(/^google\//.test(model) ? {providerOptions: {google: {thinkingConfig: {thinkingBudget: 0}}}} : {}),
        response_format: {type: "json_schema", json_schema: {name: cfg.name, strict: true, schema: cfg.schema}},
        messages: [{role: "system", content: cfg.system}, {role: "user", content: cfg.user}]})}, soon(cfg.wait || 30000))).catch(e => ({ok: false, status: 0, text: async () => String(e)}));
    if (r.ok){ const j = await r.json().catch(() => null), out = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").replace(/^```(json)?|```$/g, "").trim();
      try { const p = JSON.parse(out); p.model = model; return p; } catch(e) { last = Object.assign(new Error("bad json from " + model), {status: 502}); continue; } }
    last = Object.assign(new Error((await r.text().catch(() => "")).slice(0, 300)), {status: r.status, model});
    if (r.status === 403 || r.status === 402) NOPE[model] = Date.now() + 30 * 60e3;
    if (![400, 401, 402, 403, 404, 429].includes(r.status) && r.status !== 0) break;
  }
  throw last || new Error("no model");
}
const clip = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/, AT_RE = /^([01]\d|2[0-3]):[0-5]\d$/, REM_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const dd = s => DAY_RE.test(String(s || "")) && !isNaN(Date.parse(s + "T12:00:00Z")) ? String(s) : "";
/* what the AI said, cleaned: only known values, dates that exist, nothing longer than the table allows */
function tidy(it, goals){
  const kind = ["task", "goal", "habit", "event"].includes(it.kind) ? it.kind : "task", o = {kind, title: clip(it.title, 120), note: clip(it.note, 600),
    icon: ICONS.includes(it.icon) ? it.icon : "check", day: dd(it.day), at: AT_RE.test(String(it.at || "")) ? it.at : "", due: dd(it.due),
    start_day: dd(it.start_day), end_day: dd(it.end_day), remind: REM_RE.test(String(it.remind || "")) ? it.remind : "",
    every_days: kind === "habit" ? Math.max(1, Math.min(365, Math.round(+it.every_days || 7))) : 0,
    goal: goals.find(g => g.toLowerCase() === String(it.goal || "").toLowerCase()) || "", prio: Math.max(0, Math.min(2, Math.round(+it.prio || 0)))};
  if (kind === "event" && !o.start_day) o.start_day = o.day || o.end_day; if (kind === "event" && !o.end_day) o.end_day = o.start_day;
  if (kind === "event" && o.end_day && o.start_day && o.end_day < o.start_day) [o.start_day, o.end_day] = [o.end_day, o.start_day];
  if (kind !== "task") o.goal = ""; return o;
}
const WD = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
function nowLine(b){
  const n = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(b.now || "")) ? String(b.now).slice(0, 16) : new Date().toLocaleString("sv-SE", {timeZone: "Europe/Berlin"}).replace(" ", "T").slice(0, 16);
  const d = new Date(n.slice(0, 10) + "T12:00:00Z"); return `Jetzt ist ${WD[d.getUTCDay()]}, ${n.slice(0, 10)}, ${n.slice(11)} Uhr (Ortszeit).`;
}
const SYS = "Du bist der persönliche Tagesplaner einer Person in ihrer App. Du verstehst gesprochene, oft unordentliche Sätze und machst daraus saubere Einträge. Rechne relative Angaben (morgen, Freitag, in zwei Wochen, nächsten Monat) genau aus. Erfinde nichts dazu, was nicht gesagt wurde.";

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({error: "POST only"});
  const user = await userOf(req); if (!user) return res.status(401).json({error: "signin"});
  if (!(await allowed(req))) return res.status(403).json({error: "not_allowed"});
  const b = await readBody(req), goals = (Array.isArray(b.goals) ? b.goals : []).map(g => clip(g, 120)).filter(Boolean).slice(0, 30);
  try {
    if (b.mode === "parse"){
      const text = clip(b.text, 1500); if (text.length < 2) return res.status(400).json({error: "text"});
      const out = await ask(req, {name: "plan_parse", schema: PARSE, system: SYS, max: 2500,
        user: `${nowLine(b)}\nVORHANDENE ZIELE: ${goals.length ? goals.join("; ") : "keine"}\nGesagt: „${text}“`});
      const items = (Array.isArray(out.items) ? out.items : []).map(i => tidy(i, goals)).filter(i => i.title).slice(0, 12);
      return res.status(200).json({items, say: clip(out.say, 300), model: out.model});
    }
    if (b.mode === "day"){
      const c = b.ctx && typeof b.ctx === "object" ? b.ctx : {}, L = (k, n) => (Array.isArray(c[k]) ? c[k] : []).slice(0, n).map(x => clip(typeof x === "string" ? x : JSON.stringify(x), 260));
      const ids = new Set([].concat(c.tasks || [], c.habits || []).map(x => x && String(x.id)).filter(Boolean));
      const out = await ask(req, {name: "plan_day", schema: DAY, max: 2500, wait: 40000,
        system: SYS + " Jetzt planst du mit der Person ihren Tag: wenig, aber das Richtige. Höchstens 6 Dinge, Fristen und Überfälliges zuerst, eine fällige Routine gehört fast immer dazu, und mindestens ein kleiner Schritt zu einem großen Ziel. Ist Urlaub oder ein freier Tag, darf es etwas mehr für die Ziele sein.",
        user: `${nowLine(b)}\nName: ${clip(c.name, 30) || "?"}\nFlamme: ${+c.flame || 0} Tage in Folge etwas geschafft.\nZEITRÄUME: ${L("events", 12).join(" | ") || "keine"}\nZIELE: ${L("goals", 12).join(" | ") || "keine"}\nOFFENE AUFGABEN: ${L("tasks", 60).join(" | ") || "keine"}\nROUTINEN: ${L("habits", 30).join(" | ") || "keine"}\nFRISTEN AUS BRIEFEN: ${L("letters", 10).join(" | ") || "keine"}\nHEUTE SCHON GESCHAFFT: ${L("done", 20).join(" | ") || "nichts"}`});
      const seen = {}, picks = (Array.isArray(out.picks) ? out.picks : []).filter(p => p && ids.has(String(p.id)) && !seen[p.id] && (seen[p.id] = 1)).slice(0, 8).map(p => ({id: String(p.id), why: clip(p.why, 200)}));
      const gl = (Array.isArray(c.goals) ? c.goals : []).map(g => clip(g && g.title, 120)).filter(Boolean);
      const add = (Array.isArray(out.add) ? out.add : []).map(i => tidy(Object.assign({}, i, {kind: "task"}), gl)).filter(i => i.title).slice(0, 3);
      return res.status(200).json({say: clip(out.say, 400), picks, add, model: out.model});
    }
    if (b.mode === "steps"){
      const g = b.goal && typeof b.goal === "object" ? b.goal : {}; if (!clip(g.title, 120)) return res.status(400).json({error: "goal"});
      const out = await ask(req, {name: "plan_steps", schema: STEPS, max: 2000,
        system: SYS + " Jetzt zerlegst du ein großes Ziel in kleine, konkrete Schritte, die jeweils in höchstens einer Stunde machbar sind und ein kleines Erfolgserlebnis geben. Keine Wiederholung von Schritten, die schon da oder erledigt sind.",
        user: `${nowLine(b)}\nZIEL: ${clip(g.title, 120)}${g.note ? "\nNotiz: " + clip(g.note, 600) : ""}${g.due ? "\nBis: " + clip(g.due, 10) : ""}\nSCHON ERLEDIGT: ${(Array.isArray(g.done) ? g.done : []).map(x => clip(x, 120)).slice(0, 30).join("; ") || "nichts"}\nNOCH OFFEN: ${(Array.isArray(g.open) ? g.open : []).map(x => clip(x, 120)).slice(0, 30).join("; ") || "nichts"}`});
      const steps = (Array.isArray(out.steps) ? out.steps : []).map(s => ({title: clip(s.title, 120), note: clip(s.note, 400), day: dd(s.day), icon: ICONS.includes(s.icon) ? s.icon : "check"})).filter(s => s.title).slice(0, 8);
      return res.status(200).json({say: clip(out.say, 300), steps, model: out.model});
    }
    return res.status(400).json({error: "mode"});
  } catch(e) { return res.status(e.status && e.status >= 400 && e.status < 600 ? (e.status >= 500 ? e.status : 502) : 500).json({error: String(e.message || e).slice(0, 300)}); }
};
module.exports._t = {tidy, ICONS, PARSE, DAY, STEPS};

/* ===== Tagesplaner (Wunsch von Nat, 20.12.2026): der Tag in einer Seite, Tab „Tag“ unten statt „Briefe“.
   Heute: was heute dran ist, „Heute mal dran“ (fällige Routinen: „Hey Nathan, heute mal: Klo putzen“), Fristen, Haushalt.
   Zeitleiste: Zeiträume (Urlaub) mit „noch N Tage“ und die nächsten Wochen Tag für Tag, auch Fristen aus dem Briefkasten.
   Ziele: große Themen (Job, Wohnung) mit kleinen Schritten; jeder erledigte Schritt ist ein Zwischenerfolg; die KI schlägt Schritte vor.
   Routinen: Zimmer, Klo, Wäsche, Duschen, Friseur … kommen nach N Tagen von selbst wieder, mit Serie (rechtzeitig in Folge).
   Oben ein Feld zum Sprechen oder Tippen: „morgen um 12:30 an den Zahnarzt erinnern“ → die KI (api/plan.js) macht Einträge daraus.
   Erinnerungen kommen als Push auf die Minute (supabase/plan.sql, plan_tick), in der offenen App als Hinweis oben.
   Flamme: jeder Tag, an dem man etwas geschafft hat (plan_log). Morgens ein Push mit dem Tag, abends einer, wenn die Flamme ausgeht.
   Daten: plan_items, plan_log, plan_profile (nur die eigenen). Claude trägt außerdem Fristen aus Mails ein (private.plan_add). ===== */
(() => {
  const h = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const say = (t, ms) => { try { toast(t, ms); } catch(e) {} };
  const haptic = p => { try { if (typeof Haptic !== "undefined") Haptic.go(p || 10); } catch(e) {} };
  const ding = () => { try { Sound.play("GenericNotify", .6); } catch(e) {} };
  const sb = () => window.ChessSite && window.ChessSite.sb;
  const meId = () => { const s = window.ChessSite && ChessSite.getSession && ChessSite.getSession(); return s && s.user ? s.user.id : null; };
  const token = () => { const s = window.ChessSite && ChessSite.getSession && ChessSite.getSession(); return s ? s.access_token : ""; };
  const svg = (p, s = 22, w = 2) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  /* own icons, same line style as the tab bar; each on a softly tinted tile */
  const PI = {
    check: ['<path d="M5 12l5 5 9-10"/>', "#7FB24A"],
    broom: ['<path d="M15 3l-4 8"/><path d="M6.5 11h8l1.5 3-1.2 7H6.2L5 14z"/><path d="M8.5 21l.4-4M12 21v-4"/>', "#E9B64A"],
    bath: ['<path d="M6 3h5v8H6z"/><path d="M4 11h15c0 3.6-2.9 6-6.5 6H10l1 4H7l.5-4.5C5.4 15.4 4 13.4 4 11z"/>', "#5AA3E0"],
    shirt: ['<path d="M8 3L3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z"/>', "#B58BD6"],
    scissors: ['<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5L20 19M8.5 15.5L20 5"/>', "#E37BA5"],
    bed: ['<path d="M3 18V6M3 14h18v4M21 14v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="10.5" r="2"/>', "#5C8BD6"],
    shower: ['<path d="M4 21V8a4 4 0 0 1 8 0"/><path d="M8.5 8h7"/><path d="M10 12v1M13 12v1M16 12v1M11.5 15.5v1M14.5 15.5v1M13 19v1"/>', "#26C2A3"],
    job: ['<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M3 12.5h18M11 12.5v2h2v-2"/>', "#7FB24A"],
    house: ['<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', "#E9B64A"],
    car: ['<path d="M3.5 13.5l1.7-5A2 2 0 0 1 7.1 7h9.8a2 2 0 0 1 1.9 1.5l1.7 5V18h-17z"/><path d="M3.5 13.5h17M5.5 18v2M18.5 18v2"/>', "#9AA6B2"],
    money: ['<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>', "#7FB24A"],
    mail: ['<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>', "#5AA3E0"],
    phone: ['<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>', "#26C2A3"],
    doc: ['<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>', "#BAB5AC"],
    cart: ['<path d="M3 4h2l2.5 11h11L21 7H6.2"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>', "#E9B64A"],
    sport: ['<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>', "#E2523E"],
    book: ['<path d="M4 4.5h6a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4z"/><path d="M20 4.5h-6a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h6z"/>', "#5C8BD6"],
    heart: ['<path d="M12 20s-7-4.3-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.7-7 10-7 10z"/>', "#E37BA5"],
    star: ['<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', "#E9B64A"],
    plane: ['<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V4.5h6V7M9 11v5M15 11v5"/>', "#5AA3E0"],
    clock: ['<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 3h6"/>', "#E9B64A"],
    people: ['<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16 14.6c2.8.2 4.8 1.9 5.4 5.4"/>', "#E37BA5"],
    food: ['<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10"/><path d="M17 21V3c-2 1-3 3.5-3 7v3h3"/>', "#E9B64A"],
    health: ['<path d="M9.2 4h5.6v5.2H20v5.6h-5.2V20H9.2v-5.2H4V9.2h5.2z"/>', "#E2523E"]};
  const UI = {mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    flame: '<path d="M12 21c-3.9 0-7-2.7-7-6.6 0-3.3 2.3-5.4 3.6-7.6.4 1.6 1.2 2.6 2.2 3.1C11 6.5 12.6 4.2 15 3c-.4 2.5.6 4.3 2 6 1.3 1.6 2 3.2 2 5.3 0 3.9-3.1 6.7-7 6.7z"/>',
    tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', later: '<path d="M5 12h12M13 7l5 5-5 5"/>', chev: '<path d="M9 6l6 6-6 6"/>'};
  const tile = (k, s = 36) => { const b = PI[k] || PI.check; return `<span class="pl-ic" style="--c:${b[1]};--s:${s}px">${svg(b[0], Math.round(s * .58), 1.9)}</span>`; };

  /* ---------- days (the phone's own time zone; a day is YYYY-MM-DD) ---------- */
  const p2 = n => String(n).padStart(2, "0");
  const ymd = d => d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  const today = () => ymd(new Date());
  const dOf = s => new Date(s + "T12:00:00");
  const add = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return ymd(d); };
  const diff = (a, b) => Math.round((dOf(a) - dOf(b)) / 864e5);
  const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"], WDL = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  const dName = s => { const n = diff(s, today()); if (n === 0) return "heute"; if (n === 1) return "morgen"; if (n === -1) return "gestern"; const d = dOf(s); return WD[d.getDay()] + " " + p2(d.getDate()) + "." + p2(d.getMonth() + 1) + "."; };
  const dLong = s => { const d = dOf(s); return WDL[d.getDay()] + ", " + d.getDate() + ". " + ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"][d.getMonth()]; };
  const hm = t => t ? String(t).slice(0, 5) : "";
  const nowLocal = () => { const d = new Date(); return ymd(d) + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes()); };
  const remTxt = iso => { const d = new Date(iso); return dName(ymd(d)) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()); };
  const every = n => n === 1 ? "täglich" : n === 7 ? "jede Woche" : n === 14 ? "alle 2 Wochen" : n >= 28 && n <= 31 ? "jeden Monat" : "alle " + n + " Tage";

  /* ---------- data ---------- */
  const COLS = "id,kind,title,note,icon,goal_id,day,at,due,start_day,end_day,remind_at,reminded_at,every_days,last_done,prev_done,streak,best,prio,done_at,source,created_at";
  const P = {
    items: [], log: [], days: [], prof: null, loaded: false, allowed: null, view: "heute", plan: null,
    on(){ if (this.allowed == null) try { this.allowed = localStorage.getItem("chessnat-plan") === "1"; } catch(e) { this.allowed = false; } return !!this.allowed; },
    setOn(v){ const was = this.on(); this.allowed = !!v; try { localStorage.setItem("chessnat-plan", v ? "1" : "0"); } catch(e) {} if (was !== this.allowed && typeof renderTabs === "function"){ renderTabs(); try { renderRail(); } catch(e) {} } },
    async check(){ const c = sb(); if (!c || !meId()) return this.on();
      const r = await c.from("plan_profile").select("*").maybeSingle(); if (r.error) return this.on(); this.prof = r.data || null; this.setOn(!!(r.data && r.data.enabled));
      if (this.allowed) this.arm(); return this.allowed; },
    async load(){ const c = sb(); if (!c || !meId()) return; const since = add(today(), -400);
      const [a, l] = await Promise.all([c.from("plan_items").select(COLS).order("created_at").limit(3000), c.from("plan_log").select("id,item_id,goal_id,title,kind,day,at").gte("day", since).order("at", {ascending: false}).limit(3000)]);
      if (a.error) throw a.error; this.items = a.data || []; this.log = l.data || []; this.loaded = true; this.loadedAt = Date.now(); this.arm(); },
    get(id){ return this.items.find(i => i.id === id); },
    goals(){ return this.items.filter(i => i.kind === "goal"); },
    flame(){ const days = new Set(this.log.map(l => l.day)); let d = today(); if (!days.has(d)) d = add(d, -1); let n = 0; while (days.has(d)){ n++; d = add(d, -1); } return n; },
    doneToday(){ const t = today(); return this.log.filter(l => l.day === t); },
    /* a routine: when it is due again (a snoozed one waits for its day) */
    dueOf(x){ const t = today(), d = x.last_done ? add(x.last_done, x.every_days || 7) : t; return x.day && x.day > d ? x.day : d; },
    nudges(){ const t = today(); return this.items.filter(x => x.kind === "habit" && this.dueOf(x) <= t)
      .sort((a, b) => (diff(t, this.dueOf(b)) / (b.every_days || 7)) - (diff(t, this.dueOf(a)) / (a.every_days || 7)) || b.prio - a.prio); },
    async save(row, id){ const c = sb(); row = Object.assign({}, row);
      ["day", "at", "due", "start_day", "end_day", "remind_at", "goal_id", "note"].forEach(k => { if (k in row && !row[k]) row[k] = null; });
      if ("remind_at" in row){ const o = id && this.get(id); if (!o || o.remind_at !== row.remind_at) row.reminded_at = null; }
      row.updated_at = new Date().toISOString();
      const r = id ? await c.from("plan_items").update(row).eq("id", id).select(COLS).single() : await c.from("plan_items").insert(Object.assign({user_id: meId()}, row)).select(COLS).single();
      if (r.error) throw r.error; const i = this.items.findIndex(x => x.id === r.data.id); if (i >= 0) this.items[i] = r.data; else this.items.push(r.data); this.arm(); return r.data; },
    async del(id){ const r = await sb().from("plan_items").delete().eq("id", id); if (r.error) throw r.error; this.items = this.items.filter(x => x.id !== id); this.items.forEach(x => { if (x.goal_id === id) x.goal_id = null; }); },
    /* done: a task gets its tick, a routine starts over (and counts the series), a goal is reached. Each goes into the log: flame and Zwischenerfolge */
    async done(x){ const t = today(), f0 = this.flame(), first = !this.doneToday().length; let p;
      if (x.kind === "habit"){ const late = x.last_done ? diff(t, x.last_done) - (x.every_days || 7) : 0, onTime = !x.last_done || late <= Math.max(1, Math.round((x.every_days || 7) * .5));
        const streak = onTime ? (x.streak || 0) + 1 : 1; p = {prev_done: x.last_done, last_done: t, streak, best: Math.max(x.best || 0, streak), day: null}; }
      else p = {done_at: new Date().toISOString()};
      const it = await this.save(p, x.id);
      const r = await sb().from("plan_log").insert({user_id: meId(), item_id: x.id, goal_id: x.goal_id || (x.kind === "goal" ? x.id : null), title: x.title.slice(0, 120), kind: x.kind, day: t}).select("id,item_id,goal_id,title,kind,day,at").single();
      if (!r.error) this.log.unshift(r.data);
      haptic([12, 30, 18]); ding();
      const f = this.flame(), g = x.goal_id && this.get(x.goal_id);
      if (x.kind === "goal") cheer("Ziel erreicht", x.title);
      else if (first && f > f0) cheer(f === 1 ? "Die Flamme brennt" : f + " Tage in Folge", "Heute schon etwas geschafft");
      else if (x.kind === "habit") say(x.title + " erledigt" + (it.streak > 1 ? " · " + it.streak + "× in Folge" : ""), 2600);
      else if (g){ const st = this.steps(g); say("Zwischenerfolg: " + st.done.length + " von " + (st.done.length + st.open.length) + " Schritten für „" + g.title + "“", 3000); }
      else say("Erledigt", 1400);
      return it; },
    async undo(x){ const t = today(); let p;
      if (x.kind === "habit") p = {last_done: x.prev_done || null, prev_done: null, streak: Math.max(0, (x.streak || 0) - 1)}; else p = {done_at: null};
      await this.save(p, x.id); const mine = this.log.filter(l => l.item_id === x.id && l.day === t);
      if (mine.length){ await sb().from("plan_log").delete().in("id", mine.map(l => l.id)); this.log = this.log.filter(l => !mine.includes(l)); } },
    steps(g){ const s = this.items.filter(x => x.goal_id === g.id && x.kind === "task"); return {open: s.filter(x => !x.done_at), done: s.filter(x => x.done_at)}; },
    /* reminders while the app is open: a note at the top at the minute (the push then stays away) */
    arm(){ (this.timers || []).forEach(clearTimeout); this.timers = []; const now = Date.now();
      this.items.filter(x => x.remind_at && !x.reminded_at && !x.done_at).forEach(x => { const ms = Date.parse(x.remind_at) - now; if (ms < -60e3 || ms > 864e5) return;
        this.timers.push(setTimeout(() => remind(x), Math.max(0, ms))); }); }
  };
  window.Plan = P;

  async function api(body){
    const r = await fetch("/api/plan", {method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token()}, body: JSON.stringify(Object.assign({now: nowLocal(), goals: P.goals().filter(g => !g.done_at).map(g => g.title)}, body))});
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error === "not_allowed" ? "Der Tagesplaner ist aus (Einstellungen)" : "Die KI hat gerade nicht geantwortet"); return j; }
  /* what the AI made → rows (the reminder in the phone's time, the goal by its title) */
  function rowOf(it, source){
    const g = it.goal && P.goals().find(x => x.title.toLowerCase() === it.goal.toLowerCase());
    let day = it.day || null; const rem = it.remind ? new Date(it.remind).toISOString() : null;
    if (it.kind === "task" && !day && rem) day = ymd(new Date(rem));
    return {kind: it.kind, title: it.title, note: it.note || null, icon: it.icon || "check", day: it.kind === "task" ? day : null, at: it.at || null, due: it.due || null,
      start_day: it.kind === "event" ? it.start_day || day || today() : null, end_day: it.kind === "event" ? it.end_day || it.start_day || today() : null,
      remind_at: rem, every_days: it.kind === "habit" ? it.every_days || 7 : null, goal_id: g ? g.id : null, prio: it.prio || 0, source: source || "app"}; }

  /* ---------- the page ---------- */
  let root = null, mic = null;
  const V = {open: {}};
  function name(){ const n = (P.prof && P.prof.name) || ""; if (n) return n; try { const p = Social.P && Social.P(meId()); return (p && p.name) || ""; } catch(e) { return ""; } }
  function draw(){ if (!root) return; const f = P.flame(), nm = name(), hr = new Date().getHours(), hi = hr < 11 ? "Guten Morgen" : hr < 18 ? "Hey" : "Guten Abend";
    const tabs = [["heute", "Heute"], ["zeit", "Zeitleiste"], ["ziele", "Ziele"], ["routinen", "Routinen"]];
    const keep = root.querySelector("#plin"), typed = keep ? keep.value : "", focused = keep && document.activeElement === keep;
    root.innerHTML = `<div class="page pl-page">
      <div class="pl-head"><div><div class="pl-hi">${h(hi)}${nm ? ", " + h(nm) : ""}</div><h1 class="h-title">${h(dLong(today()))}</h1></div>
        <div class="pl-flame ${f ? "on" : ""} ${P.doneToday().length ? "lit" : ""}" title="Tage in Folge etwas geschafft">${svg(UI.flame, 22, 2)}<b data-flame>${f}</b></div></div>
      <form class="pl-say" id="plf" autocomplete="off"><input id="plin" type="text" enterkeyhint="send" maxlength="600" placeholder="Was steht an? Sprich oder tipp …" autocomplete="off">
        <button type="button" class="pl-mic" id="plmic" aria-label="Sprechen">${svg(UI.mic, 22)}</button><button type="submit" class="pl-go" id="plgo" aria-label="Eintragen">${svg(UI.send, 20)}</button></form>
      <div id="plmsg"></div>
      <div class="seg pl-seg">${tabs.map(([k, n]) => `<button type="button" class="${P.view === k ? "on" : ""}" data-pv="${k}">${n}</button>`).join("")}</div>
      <div id="plb">${!P.loaded ? `<p class="muted">Lädt …</p>` : P.view === "zeit" ? zeit() : P.view === "ziele" ? ziele() : P.view === "routinen" ? routinen() : heute()}</div></div>`;
    const inp = root.querySelector("#plin"); inp.value = typed; if (focused) inp.focus();
    root.querySelector("#plf").onsubmit = e => { e.preventDefault(); send(); };
    wireMic(root.querySelector("#plmic"), inp);
    root.querySelectorAll("[data-pv]").forEach(b => b.onclick = () => { P.view = b.dataset.pv; haptic(6); draw(); });
    wire(); msg(); }
  const row = (x, o = {}) => { const late = x.kind === "task" && !x.done_at && ((x.day && x.day < today()) || (x.due && x.due < today()));
    const bits = [x.at ? hm(x.at) : "", o.day && x.day && x.day !== today() ? dName(x.day) : "", x.due ? (x.due < today() ? "Frist war " : "Frist ") + dName(x.due) : "",
      x.remind_at && !x.done_at ? svg(UI.bell, 12, 2.4) + " " + remTxt(x.remind_at) : "", o.goal !== false && x.goal_id && P.get(x.goal_id) ? P.get(x.goal_id).title : "", x.source === "mail" ? "aus deinen Mails" : x.source === "claude" ? "von Claude" : ""].filter(Boolean);
    return `<div class="pl-row ${x.done_at ? "done" : ""} ${late ? "late" : ""} ${x.prio ? "prio" : ""}" data-it="${x.id}">
      <button type="button" class="pl-tick ${x.done_at ? "on" : ""}" data-tick="${x.id}" aria-label="Erledigt">${svg(UI.tick, 16, 3)}</button>
      ${tile(x.icon, 32)}<div class="grow"><div class="pl-t">${h(x.title)}</div>${bits.length ? `<div class="pl-m">${bits.map(b => b.startsWith("<svg") ? b : h(b)).join(" · ")}</div>` : ""}</div>${o.extra || ""}</div>`; };
  function heute(){ const t = today(), tasks = P.items.filter(x => x.kind === "task");
    const now = tasks.filter(x => !x.done_at && ((x.day && x.day <= t) || (x.due && x.due <= t) || (x.remind_at && ymd(new Date(x.remind_at)) <= t)))
      .sort((a, b) => ((b.day || t) < t) - ((a.day || t) < t) || b.prio - a.prio || String(a.at || "99").localeCompare(String(b.at || "99")));
    const doneT = tasks.filter(x => x.done_at && ymd(new Date(x.done_at)) === t), soon = tasks.filter(x => !x.done_at && !now.includes(x) && x.due && x.due <= add(t, 7)).sort((a, b) => a.due < b.due ? -1 : 1);
    const someday = tasks.filter(x => !x.done_at && !x.day && !x.due && !x.remind_at && !x.goal_id), nud = P.nudges().slice(0, 3), ev = P.items.filter(x => x.kind === "event" && x.start_day <= t && x.end_day >= t);
    const letters = window.Brief && Brief.on() && Brief.loaded ? Brief.open().filter(l => l.due_date <= add(t, 14)).slice(0, 4) : [];
    const me = meId(), haus = window.Haus && Haus.g ? Haus.tasks.filter(x => (x.state === "taken" && x.taken_by === me) || (x.state === "asked" && x.asked === me) || (x.kind === "plan" && x.due_at && ymd(new Date(x.due_at)) <= add(t, 1) && x.state !== "done" && (x.taken_by === me || x.asked === me))) : [];
    const hdone = P.doneToday().length, hab = P.items.filter(x => x.kind === "habit" && x.last_done === t);
    let s = ev.map(e => `<button type="button" class="pl-ev" data-it="${e.id}">${tile(e.icon, 28)}<span><b>${h(e.title)}</b> · ${e.end_day === t ? "letzter Tag" : "noch " + (diff(e.end_day, t) + 1) + " Tage"}</span></button>`).join("");
    const picked = P.plan && P.plan.day === t ? new Set(P.plan.picks.map(p => p.id)) : new Set(), list = now.filter(x => !picked.has(x.id));
    if (P.plan && P.plan.day === t) s += dayCard();
    else s += `<button type="button" class="pl-ai" id="plday">${svg(UI.spark, 22)}<span><b>Plan meinen Tag</b><small>Ich suche dir das Richtige für heute raus</small></span></button>`;
    if (nud.length) s += `<div class="pl-card nudge"><div class="pl-ch">${svg(UI.spark, 16)} Heute mal dran</div>${nud.map(x => `<div class="pl-nu" data-it="${x.id}">${tile(x.icon, 34)}<div class="grow"><div class="pl-t">${h(x.title)}</div><div class="pl-m">${x.last_done ? "zuletzt " + (diff(t, x.last_done) === 1 ? "gestern" : "vor " + diff(t, x.last_done) + " Tagen") : "noch nie abgehakt"} · ${every(x.every_days || 7)}</div></div>
      <button type="button" class="pl-later" data-later="${x.id}" aria-label="Morgen">Morgen</button><button type="button" class="pl-do" data-hab="${x.id}">${svg(UI.tick, 16, 3)} Erledigt</button></div>`).join("")}</div>`;
    s += `<div class="pl-sec"><h3>Heute</h3><span class="muted">${now.length ? now.length + " offen" : ""}${hdone ? (now.length ? " · " : "") + hdone + " geschafft" : ""}</span></div>`;
    s += list.length ? list.map(x => row(x, {day: true})).join("") : `<p class="muted pl-empty">${now.length ? "Der Rest steht oben in deinem Tag." : doneT.length ? "Alles für heute erledigt. Stark." : "Noch nichts für heute. Sprich einfach oben rein, was ansteht."}</p>`;
    if (haus.length) s += `<div class="pl-sec"><h3>Haushalt</h3></div>` + haus.map(x => `<button type="button" class="pl-row pl-ext" data-haus><span class="pl-tick"></span>${tile("broom", 32)}<div class="grow"><div class="pl-t">${h(x.title)}</div><div class="pl-m">${x.state === "asked" ? "Du bist dran – antworten" : x.kind === "plan" ? "Abholung " + dName(ymd(new Date(x.due_at))) : "Du hast es übernommen"}</div></div></button>`).join("");
    if (soon.length || letters.length) s += `<div class="pl-sec"><h3>Bald fällig</h3></div>` + soon.map(x => row(x, {day: true})).join("")
      + letters.map(l => `<button type="button" class="pl-row pl-ext" data-brief="${l.id}"><span class="pl-tick"></span>${tile("mail", 32)}<div class="grow"><div class="pl-t">${h(l.action || l.title)}</div><div class="pl-m">Brief · Frist ${h(dName(l.due_date))}${l.sender ? " · " + h(l.sender) : ""}</div></div></button>`).join("");
    if (doneT.length || hab.length) s += `<div class="pl-sec"><h3>Geschafft heute</h3></div>` + doneT.map(x => row(x)).join("") + hab.map(x => `<div class="pl-row done" data-it="${x.id}"><button type="button" class="pl-tick on" data-unhab="${x.id}" aria-label="Doch nicht">${svg(UI.tick, 16, 3)}</button>${tile(x.icon, 32)}<div class="grow"><div class="pl-t">${h(x.title)}</div><div class="pl-m">${x.streak > 1 ? x.streak + "× in Folge" : every(x.every_days || 7)}</div></div></div>`).join("");
    if (someday.length) s += `<button type="button" class="pl-sec pl-fold" data-fold="some"><h3>Irgendwann</h3><span class="muted">${someday.length} ${svg(UI.chev, 14)}</span></button>` + (V.open.some ? someday.map(x => row(x, {extra: `<button type="button" class="pl-today" data-today="${x.id}">Heute</button>`})).join("") : "");
    s += `<button type="button" class="pl-add" data-new="task">${svg(UI.plus, 18)} Aufgabe</button>`;
    return s; }
  function dayCard(){ const p = P.plan, picks = p.picks.map(k => ({k, x: P.get(k.id)})).filter(o => o.x && !o.x.done_at && !(o.x.kind === "habit" && o.x.last_done === today()));
    return `<div class="pl-card plan"><div class="pl-ch">${svg(UI.spark, 16)} Dein Tag <button type="button" class="pl-re" id="plday">neu planen</button></div><p class="pl-said">${h(p.say)}</p>
      ${picks.map(({k, x}) => `<div class="pl-pick" data-it="${x.id}"><button type="button" class="pl-tick" data-${x.kind === "habit" ? "hab" : "tick"}="${x.id}" aria-label="Erledigt">${svg(UI.tick, 16, 3)}</button>${tile(x.icon, 30)}<div class="grow"><div class="pl-t">${h(x.title)}</div><div class="pl-m">${h(k.why)}</div></div></div>`).join("")
      || `<p class="muted">Alles davon geschafft. Mehr geht immer, muss aber nicht.</p>`}</div>`; }
  function zeit(){ const t = today(), end = add(t, 45), ev = P.items.filter(x => x.kind === "event" && x.end_day >= t).sort((a, b) => a.start_day < b.start_day ? -1 : 1);
    const spans = ev.filter(e => e.start_day !== e.end_day);
    let s = spans.length ? `<div class="pl-sec"><h3>Zeiträume</h3></div>` + spans.map(e => { const tot = diff(e.end_day, e.start_day) + 1, gone = Math.max(0, Math.min(tot, diff(t, e.start_day) + (e.start_day <= t ? 1 : 0)));
      return `<button type="button" class="pl-span" data-it="${e.id}">${tile(e.icon, 32)}<div class="grow"><div class="pl-t">${h(e.title)}</div><div class="pl-m">${dName(e.start_day)} – ${dName(e.end_day)} · ${e.start_day > t ? "in " + diff(e.start_day, t) + " Tagen" : e.end_day === t ? "letzter Tag" : "noch " + (diff(e.end_day, t) + 1) + " Tage"}</div><div class="pl-bar"><i style="width:${Math.round(gone / tot * 100)}%"></i></div></div></button>`; }).join("") : "";
    const by = {}, put = (d, html, k) => { if (d < t || d > end) return; (by[d] = by[d] || []).push([k || "", html]); };
    P.items.forEach(x => {
      if (x.kind === "task" && !x.done_at){ const d = x.day || (x.remind_at && ymd(new Date(x.remind_at))) || x.due; if (d) put(d < t ? t : d, row(x), x.at || "98"); if (x.due && x.due !== d) put(x.due, mini(x.icon, "Frist: " + x.title, "", x.id), "00"); }
      if (x.kind === "event") for (let d = x.start_day; d <= x.end_day && d <= end; d = add(d, 1)) if (d >= t && (d === x.start_day || d === x.end_day || x.start_day === x.end_day)) put(d, mini(x.icon, x.title + (x.start_day === x.end_day ? "" : d === x.start_day ? " beginnt" : " endet"), x.at ? hm(x.at) : "", x.id), x.at || "01");
      if (x.kind === "habit"){ let d = P.dueOf(x); if (d < t) d = t; for (let i = 0; i < 6 && d <= end; i++, d = add(d, x.every_days || 7)) put(d, mini(x.icon, x.title, every(x.every_days || 7), x.id, "hab"), "97"); }
      if (x.kind === "goal" && x.due && !x.done_at) put(x.due, mini(x.icon, "Ziel: " + x.title, "", x.id), "00"); });
    if (window.Brief && Brief.loaded) Brief.open().forEach(l => put(l.due_date < t ? t : l.due_date, `<button type="button" class="pl-mini" data-brief="${l.id}">${tile("mail", 24)}<span>${h(l.action || l.title)}</span><small>Brief</small></button>`, "00"));
    const days = Object.keys(by).sort(); if (!days.includes(t)) days.unshift(t);
    s += days.map(d => `<div class="pl-day ${d === t ? "now" : ""}"><div class="pl-dh"><b>${d === t ? "Heute" : d === add(t, 1) ? "Morgen" : WDL[dOf(d).getDay()]}</b><span>${dOf(d).getDate()}.${dOf(d).getMonth() + 1}.</span></div>${(by[d] || []).sort((a, b) => a[0].localeCompare(b[0])).map(x => x[1]).join("") || `<p class="muted pl-empty">Frei</p>`}</div>`).join("");
    return s + `<div class="pl-row2"><button type="button" class="pl-add" data-new="event">${svg(UI.plus, 18)} Termin oder Zeitraum</button></div>`; }
  const mini = (ic, t, m, id, k) => `<button type="button" class="pl-mini ${k || ""}" data-it="${id}">${tile(ic, 24)}<span>${h(t)}</span>${m ? `<small>${h(m)}</small>` : ""}</button>`;
  function ziele(){ const t = today(), G = P.goals().sort((a, b) => !!a.done_at - !!b.done_at || b.prio - a.prio);
    const s = G.map(g => { const st = P.steps(g), n = st.done.length + st.open.length, wins = P.log.filter(l => l.goal_id === g.id && l.item_id !== g.id);
      return `<div class="pl-goal ${g.done_at ? "done" : ""}" data-goal="${g.id}"><div class="pl-gh" data-it="${g.id}">${tile(g.icon, 40)}<div class="grow"><div class="pl-gt">${h(g.title)}</div><div class="pl-m">${g.done_at ? "erreicht " + dName(ymd(new Date(g.done_at))) : [g.due ? "bis " + dName(g.due) + (g.due >= t ? " · noch " + diff(g.due, t) + " Tage" : "") : "", n ? st.done.length + " von " + n + " Schritten" : "noch keine Schritte"].filter(Boolean).join(" · ")}</div></div></div>
        ${n ? `<div class="pl-bar big"><i style="width:${Math.round(st.done.length / n * 100)}%"></i></div>` : ""}
        ${g.note ? `<p class="pl-note">${h(g.note)}</p>` : ""}
        ${st.open.sort((a, b) => String(a.day || "9").localeCompare(String(b.day || "9"))).map(x => row(x, {goal: false, day: true})).join("")}
        ${wins.length ? `<div class="pl-wins">${svg(UI.star, 14)} ${wins.length} ${wins.length === 1 ? "Zwischenerfolg" : "Zwischenerfolge"}: ${wins.slice(0, 3).map(w => h(w.title)).join(", ")}${wins.length > 3 ? " …" : ""}</div>` : ""}
        ${g.done_at ? "" : `<div class="pl-gb"><button type="button" class="btn sm" data-step="${g.id}">${svg(UI.plus, 14)} Schritt</button><button type="button" class="btn sm" data-steps="${g.id}">${svg(UI.spark, 14)} Schritte vorschlagen</button></div>`}</div>`; }).join("");
    return (s || `<p class="muted pl-empty">Große Ziele, die länger dauern: Job finden, Wohnung kaufen, fit werden. Ich zerlege sie dir in kleine Schritte.</p>`) + `<button type="button" class="pl-add" data-new="goal">${svg(UI.plus, 18)} Ziel</button>`; }
  const PRESET = [["Zimmer aufräumen", "broom", 3], ["Klo putzen", "bath", 7], ["Wäsche waschen", "shirt", 7], ["Duschen", "shower", 1], ["Friseur", "scissors", 35], ["Bettwäsche wechseln", "bed", 14], ["Staubsaugen", "broom", 7], ["Küche putzen", "food", 7], ["Sport", "sport", 2]];
  function routinen(){ const t = today(), H = P.items.filter(x => x.kind === "habit").sort((a, b) => P.dueOf(a) < P.dueOf(b) ? -1 : 1);
    const have = new Set(H.map(x => x.title.toLowerCase())), pre = PRESET.filter(p => !have.has(p[0].toLowerCase()));
    return H.map(x => { const due = P.dueOf(x), left = diff(due, t), n = x.every_days || 7, pc = x.last_done ? Math.max(0, Math.min(1, diff(t, x.last_done) / n)) : 1, now = x.last_done === t;
      return `<div class="pl-hab ${now ? "fresh" : left <= 0 ? "due" : ""}" data-it="${x.id}"><span class="pl-ring" style="--p:${Math.round((now ? 0 : pc) * 100)}">${tile(x.icon, 34)}</span><div class="grow"><div class="pl-t">${h(x.title)}</div>
        <div class="pl-m">${now ? "heute erledigt" : left < 0 ? "seit " + (-left) + (left === -1 ? " Tag" : " Tagen") + " fällig" : left === 0 ? "heute fällig" : "in " + left + (left === 1 ? " Tag" : " Tagen")} · ${every(n)}${x.streak > 1 ? ` · <span class="pl-st">${svg(UI.flame, 12, 2.4)} ${x.streak}</span>` : ""}</div></div>
        ${now ? `<button type="button" class="pl-tick on" data-unhab="${x.id}" aria-label="Doch nicht">${svg(UI.tick, 16, 3)}</button>` : `<button type="button" class="pl-do sm" data-hab="${x.id}">${svg(UI.tick, 15, 3)}</button>`}</div>`; }).join("")
      + (pre.length ? `<div class="pl-sec"><h3>Schnell dazu</h3></div><div class="pl-chips">${pre.map(p => `<button type="button" class="pl-chip" data-pre="${h(p[0])}">${tile(p[1], 22)} ${h(p[0])}</button>`).join("")}</div>` : "")
      + `<button type="button" class="pl-add" data-new="habit">${svg(UI.plus, 18)} Routine</button>`; }

  function wire(){ const q = s => root.querySelectorAll(s);
    q("[data-tick]").forEach(b => b.onclick = async e => { e.stopPropagation(); const x = P.get(b.dataset.tick); if (!x || b.disabled) return; b.disabled = true; b.classList.toggle("on");
      try { if (x.done_at) await P.undo(x); else await P.done(x); } catch(err) { say("Ging nicht: " + (err.message || err)); } setTimeout(draw, x.done_at ? 450 : 50); });
    q("[data-hab]").forEach(b => b.onclick = async e => { e.stopPropagation(); const x = P.get(b.dataset.hab); if (!x || b.disabled) return; b.disabled = true; b.classList.add("on");
      const r = b.closest(".pl-nu,.pl-hab,.pl-pick"); if (r) r.classList.add("gone"); try { await P.done(x); } catch(err) { say("Ging nicht: " + (err.message || err)); } setTimeout(draw, 420); });
    q("[data-unhab]").forEach(b => b.onclick = async e => { e.stopPropagation(); const x = P.get(b.dataset.unhab); if (!x) return; try { await P.undo(x); } catch(err) { say("Ging nicht"); } draw(); });
    q("[data-later]").forEach(b => b.onclick = async e => { e.stopPropagation(); const x = P.get(b.dataset.later); if (!x) return; try { await P.save({day: add(today(), 1)}, x.id); say("Morgen wieder", 1400); } catch(err) { say("Ging nicht"); } draw(); });
    q("[data-today]").forEach(b => b.onclick = async e => { e.stopPropagation(); try { await P.save({day: today()}, b.dataset.today); haptic(8); } catch(err) { say("Ging nicht"); } draw(); });
    q("[data-it]").forEach(b => { if (!b.onclick) b.onclick = () => edit(P.get(b.dataset.it)); });
    q("[data-new]").forEach(b => b.onclick = () => edit(null, {kind: b.dataset.new}));
    q("[data-step]").forEach(b => b.onclick = () => edit(null, {kind: "task", goal_id: b.dataset.step}));
    q("[data-steps]").forEach(b => b.onclick = () => steps(P.get(b.dataset.steps), b));
    q("[data-pre]").forEach(b => b.onclick = async () => { const p = PRESET.find(x => x[0] === b.dataset.pre); if (!p) return; b.disabled = true;
      try { await P.save({kind: "habit", title: p[0], icon: p[1], every_days: p[2]}); haptic(8); } catch(err) { say("Ging nicht: " + (err.message || err)); } draw(); });
    q("[data-fold]").forEach(b => b.onclick = () => { V.open[b.dataset.fold] = !V.open[b.dataset.fold]; draw(); });
    q("[data-haus]").forEach(b => b.onclick = () => { if (window.Haus) Haus.open(); });
    q("[data-brief]").forEach(b => b.onclick = () => App.go("brief", {id: b.dataset.brief}));
    q("#plday").forEach(b => b.onclick = () => planDay(b)); }

  /* ---------- speaking / typing → entries ---------- */
  let last = null;
  function msg(){ const el = root && root.querySelector("#plmsg"); if (!el) return; if (!last || Date.now() - last.at > 120e3){ el.innerHTML = ""; return; }
    el.innerHTML = `<div class="pl-card said">${last.busy ? `<div class="pl-wait"><i></i><i></i><i></i> ${h(last.text)}</div>` : `<p class="pl-said">${h(last.say)}</p>
      ${last.rows.map(x => `<div class="pl-got" data-it="${x.id}">${tile(x.icon, 26)}<b class="pl-gn">${h(x.title)}</b><small>${h(whenOf(x))}</small></div>`).join("")}
      ${last.rows.length ? `<button type="button" class="pl-undo" id="plundo">Rückgängig</button>` : ""}`}</div>`;
    el.querySelectorAll("[data-it]").forEach(b => b.onclick = () => edit(P.get(b.dataset.it)));
    const u = el.querySelector("#plundo"); if (u) u.onclick = async () => { const ids = last.rows.map(x => x.id); last = null; for (const id of ids) await P.del(id).catch(() => {}); say("Wieder raus", 1400); draw(); }; }
  const whenOf = x => x.kind === "habit" ? every(x.every_days || 7) : x.kind === "goal" ? "Ziel" + (x.due ? " bis " + dName(x.due) : "") : x.kind === "event" ? (x.start_day === x.end_day ? dName(x.start_day) + (x.at ? " " + hm(x.at) : "") : dName(x.start_day) + " – " + dName(x.end_day))
    : [x.day ? dName(x.day) : "irgendwann", x.at ? hm(x.at) : "", x.remind_at ? "Erinnerung " + remTxt(x.remind_at) : "", x.due ? "Frist " + dName(x.due) : ""].filter(Boolean).join(" · ");
  async function send(){ const inp = root && root.querySelector("#plin"); if (!inp) return; const said = (mic && mic.stop()) || inp.value.trim(); if (!said || (last && last.busy)) return;
    inp.value = ""; try { inp.blur(); } catch(e) {} last = {busy: true, text: said, at: Date.now(), rows: []}; msg();
    let items, s; try { const j = await api({mode: "parse", text: said}); items = j.items || []; s = j.say || ""; }
    catch(e) { items = [{kind: "task", title: said.slice(0, 120), day: today()}]; s = "Die KI ist gerade weg, ich hab es so für heute eingetragen."; }
    const rows = []; for (const it of items) try { rows.push(await P.save(rowOf(it, "voice"))); } catch(e) { say("Ging nicht: " + (e.message || e)); }
    last = {say: s || (rows.length ? "Steht drin." : "Das habe ich nicht verstanden."), rows, at: Date.now()}; haptic(10);
    if (rows.length === 1 && rows[0].kind !== "task") P.view = {goal: "ziele", habit: "routinen", event: "zeit"}[rows[0].kind]; draw(); }
  function wireMic(btn, inp){ const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let want = false, base = "", rec = null;
    const stop = () => { if (!want) return ""; want = false; try { if (rec) rec.stop(); } catch(e) {} btn.classList.remove("on"); return inp.value.trim(); };
    mic = {stop};
    btn.onclick = () => { if (want){ send(); return; } if (!SR){ inp.focus(); say("Tipp auf das Mikrofon der Tastatur und sprich"); return; }
      want = true; base = inp.value.trim(); btn.classList.add("on"); haptic(12);
      const listen = () => { const r = rec = new SR(); let cur = ""; r.lang = "de-DE"; r.interimResults = true; r.continuous = true;
        r.onresult = e => { cur = window.Kcal && Kcal.srText ? Kcal.srText(e.results, /Android/i.test(navigator.userAgent)) : Array.from(e.results, x => x[0].transcript).join(" "); inp.value = (base + " " + cur).trim(); };
        r.onerror = e => { if (/not-allowed|service-not-allowed|audio-capture/.test(e.error || "")){ want = false; btn.classList.remove("on"); say("Das Mikrofon ist nicht erlaubt. Nimm das Mikrofon der Tastatur."); } };
        r.onend = () => { base = (base + " " + cur).trim(); rec = null; if (want) setTimeout(() => { if (want) try { listen(); } catch(e) { stop(); } }, 220); };
        r.start(); };
      try { listen(); } catch(e) { stop(); say("Das Mikrofon ging nicht"); } }; }

  /* ---------- AI: the day, the steps of a goal ---------- */
  async function planDay(b){ if (b) { b.disabled = true; b.classList.add("busy"); b.innerHTML = `<div class="pl-wait"><i></i><i></i><i></i> Ich schaue mir deinen Tag an …</div>`; }
    const t = today(), open = P.items.filter(x => x.kind === "task" && !x.done_at), G = P.goals().filter(g => !g.done_at);
    const ctx = {name: name(), flame: P.flame(),
      events: P.items.filter(x => x.kind === "event" && x.end_day >= t && x.start_day <= add(t, 30)).map(e => `${e.title}: ${e.start_day} bis ${e.end_day}`),
      goals: G.map(g => ({title: g.title, due: g.due || "", note: (g.note || "").slice(0, 160), open_steps: P.steps(g).open.length})),
      tasks: open.map(x => ({id: x.id, title: x.title, day: x.day || "", due: x.due || "", at: hm(x.at), prio: x.prio, goal: x.goal_id && P.get(x.goal_id) ? P.get(x.goal_id).title : ""})),
      habits: P.items.filter(x => x.kind === "habit").map(x => ({id: x.id, title: x.title, every_days: x.every_days, last_done: x.last_done || "nie", due: P.dueOf(x)})),
      letters: window.Brief && Brief.loaded ? Brief.open().slice(0, 8).map(l => `${l.action || l.title}: Frist ${l.due_date}`) : [],
      done: P.doneToday().map(l => l.title)};
    try { const j = await api({mode: "day", ctx}), made = [];
      for (const it of j.add || []) try { made.push(await P.save(rowOf(Object.assign({}, it, {day: it.day || t}), "app"))); } catch(e) {}
      for (const p of j.picks || []){ const x = P.get(p.id); if (x && x.kind === "task" && (!x.day || x.day > t)) await P.save({day: t}, x.id).catch(() => {}); }
      P.plan = {day: t, say: j.say || "", picks: (j.picks || []).concat(made.map(x => ({id: x.id, why: "kleiner Schritt zu „" + ((P.get(x.goal_id) || {}).title || "deinem Ziel") + "“"})))};
      try { localStorage.setItem("chessnat-plan-day", JSON.stringify(P.plan)); } catch(e) {} haptic(10); }
    catch(e) { say(e.message || "Ging gerade nicht"); } draw(); }
  async function steps(g, b){ if (!g) return; b.disabled = true; const o = b.innerHTML; b.innerHTML = "Ich überlege …"; const st = P.steps(g);
    let j; try { j = await api({mode: "steps", goal: {title: g.title, note: g.note || "", due: g.due || "", done: st.done.map(x => x.title), open: st.open.map(x => x.title)}}); }
    catch(e) { say(e.message || "Ging gerade nicht"); b.disabled = false; b.innerHTML = o; return; }
    b.disabled = false; b.innerHTML = o; const pick = new Set((j.steps || []).map((_, i) => i));
    const sh = detailSheet(`<div class="pl-sh"><h3>${tile(g.icon, 30)} ${h(g.title)}</h3><p class="muted">${h(j.say || "")}</p>
      <div class="pl-sug">${(j.steps || []).map((s, i) => `<button type="button" class="pl-sg on" data-sg="${i}"><span class="pl-tick on">${svg(UI.tick, 14, 3)}</span>${tile(s.icon, 26)}<span class="grow"><b>${h(s.title)}</b>${s.note ? `<small>${h(s.note)}</small>` : ""}</span><small>${s.day ? h(dName(s.day)) : ""}</small></button>`).join("")}</div>
      <button type="button" class="btn go" id="plsgok" style="width:100%;margin-top:12px">Übernehmen</button></div>`);
    sh.el.querySelectorAll("[data-sg]").forEach(x => x.onclick = () => { const i = +x.dataset.sg; if (pick.has(i)) pick.delete(i); else pick.add(i); x.classList.toggle("on"); x.querySelector(".pl-tick").classList.toggle("on"); });
    sh.el.querySelector("#plsgok").onclick = async () => { for (const i of pick){ const s = j.steps[i]; try { await P.save({kind: "task", title: s.title, note: s.note || null, icon: s.icon, day: s.day || null, goal_id: g.id}); } catch(e) {} }
      sh.close(); haptic(10); say(pick.size + " Schritte drin", 1600); draw(); }; }

  /* ---------- one entry: see and change it ---------- */
  const KN = [["task", "Aufgabe"], ["goal", "Ziel"], ["habit", "Routine"], ["event", "Termin"]];
  function edit(x, preset){ if (!x && !preset) return; const n = !x, it = Object.assign({kind: "task", title: "", icon: "check", prio: 0}, x || {}, preset || {});
    if (n && it.kind === "habit" && !it.every_days) it.every_days = 7; if (n && it.kind === "event" && !it.start_day){ it.start_day = today(); it.end_day = today(); }
    const remLocal = it.remind_at ? (d => ymd(d) + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes()))(new Date(it.remind_at)) : "";
    const G = P.goals().filter(g => !g.done_at || g.id === it.goal_id);
    const fld = (k, lab, html) => `<label class="pl-f" data-k="${k}"><span>${lab}</span>${html}</label>`;
    const sh = detailSheet(`<form class="pl-sh pl-ed" id="pled" autocomplete="off">
      <div class="seg pl-kind">${KN.map(([k, t]) => `<button type="button" class="${it.kind === k ? "on" : ""}" data-kn="${k}">${t}</button>`).join("")}</div>
      <div class="pl-tt"><button type="button" class="pl-icb" id="plicb">${tile(it.icon, 40)}</button><input id="pltt" type="text" maxlength="120" value="${h(it.title)}" placeholder="Was?" enterkeyhint="done"></div>
      <div class="pl-icons" id="plics" hidden>${Object.keys(PI).map(k => `<button type="button" data-icn="${k}">${tile(k, 32)}</button>`).join("")}</div>
      ${fld("day", "Tag", `<input type="date" id="plday0" value="${h(it.day || "")}">`)}
      ${fld("at", "Uhrzeit", `<input type="time" id="plat" value="${h(hm(it.at))}">`)}
      ${fld("remind", "Erinnern", `<input type="datetime-local" id="plrem" value="${h(remLocal)}">`)}
      ${fld("due", "Frist", `<input type="date" id="pldue" value="${h(it.due || "")}">`)}
      ${fld("span", "Von – bis", `<span class="pl-two"><input type="date" id="plsd" value="${h(it.start_day || "")}"><input type="date" id="pled2" value="${h(it.end_day || "")}"></span>`)}
      ${fld("every", "Alle … Tage", `<input type="number" id="plev" min="1" max="365" inputmode="numeric" value="${h(it.every_days || 7)}">`)}
      ${G.length ? fld("goal", "Gehört zu", `<select id="plgoal"><option value="">kein Ziel</option>${G.map(g => `<option value="${g.id}" ${g.id === it.goal_id ? "selected" : ""}>${h(g.title)}</option>`).join("")}</select>`) : ""}
      <label class="chk pl-prio"><input type="checkbox" id="plprio" ${it.prio ? "checked" : ""}> Wichtig</label>
      <textarea id="plnote" rows="2" maxlength="2000" placeholder="Notiz">${h(it.note || "")}</textarea>
      <div class="pl-eb">${n ? "" : `<button type="button" class="btn" id="pldel">Löschen</button>`}<button type="submit" class="btn go grow">${n ? "Eintragen" : "Speichern"}</button></div></form>`);
    const el = sh.el, $e = s => el.querySelector(s); let kind = it.kind, icn = it.icon;
    const show = () => { const vis = {task: ["day", "at", "remind", "due", "goal"], goal: ["due"], habit: ["every", "remind"], event: ["span", "at", "remind"]}[kind];
      el.querySelectorAll(".pl-f").forEach(f => f.hidden = !vis.includes(f.dataset.k)); };
    show(); if (n) setTimeout(() => $e("#pltt").focus(), 60);
    el.querySelectorAll("[data-kn]").forEach(b => b.onclick = () => { kind = b.dataset.kn; el.querySelectorAll("[data-kn]").forEach(y => y.classList.toggle("on", y === b)); show(); });
    $e("#plicb").onclick = () => { $e("#plics").hidden = !$e("#plics").hidden; };
    el.querySelectorAll("[data-icn]").forEach(b => b.onclick = () => { icn = b.dataset.icn; $e("#plicb").innerHTML = tile(icn, 40); $e("#plics").hidden = true; });
    if ($e("#pldel")) $e("#pldel").onclick = async () => { const b = $e("#pldel"); if (!b.dataset.armed){ b.dataset.armed = "1"; b.textContent = "Wirklich löschen?"; return; }
      try { await P.del(x.id); sh.close(); say("Gelöscht", 1200); draw(); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    $e("#pled").onsubmit = async e => { e.preventDefault(); const title = $e("#pltt").value.trim(); if (!title){ $e("#pltt").focus(); return; }
      const v = id => { const f = $e(id); return f && !f.closest(".pl-f[hidden]") ? f.value : ""; }, rem = v("#plrem");
      const row = {kind, title: title.slice(0, 120), icon: icn, note: $e("#plnote").value.trim() || null, prio: $e("#plprio").checked ? 1 : 0,
        day: kind === "task" ? v("#plday0") || null : kind === "habit" ? it.day || null : null, at: v("#plat") || null, due: v("#pldue") || null,
        remind_at: rem ? new Date(rem).toISOString() : null, every_days: kind === "habit" ? Math.max(1, Math.min(365, +v("#plev") || 7)) : null,
        start_day: kind === "event" ? v("#plsd") || today() : null, end_day: kind === "event" ? v("#pled2") || v("#plsd") || today() : null, goal_id: kind === "task" ? v("#plgoal") || null : null};
      if (row.end_day && row.start_day && row.end_day < row.start_day) row.end_day = row.start_day;
      if (kind === "task" && !row.day && row.remind_at) row.day = ymd(new Date(row.remind_at));
      try { await P.save(row, n ? null : x.id); sh.close(); haptic(8); draw(); } catch(err) { say("Ging nicht: " + (err.message || err)); } }; }

  /* ---------- reminders and cheers inside the app ---------- */
  function note(t, sub, onTap){ document.querySelectorAll(".pl-note-top").forEach(n => n.remove());
    const n = document.createElement("button"); n.type = "button"; n.className = "pl-note-top"; n.innerHTML = `<span class="pl-nb">${svg(UI.bell, 22)}</span><span><b>${h(t)}</b><small>${h(sub)}</small></span>`;
    document.body.appendChild(n); const go = () => { n.classList.add("out"); setTimeout(() => n.remove(), 300); }; n.onclick = () => { go(); if (onTap) onTap(); }; setTimeout(go, 9000); }
  async function remind(x){ const y = P.get(x.id); if (!y || y.done_at || y.reminded_at) return; ding(); haptic([30, 60, 30, 60, 30]);
    note(y.title, y.note || "Erinnerung aus deinem Tagesplaner", () => { if (App.route !== "plan") App.go("plan", {id: y.id}); else edit(y); });
    try { await sb().from("plan_items").update({reminded_at: new Date().toISOString()}).eq("id", y.id); y.reminded_at = new Date().toISOString(); } catch(e) {} }
  function cheer(t, sub){ const c = document.createElement("div"); c.className = "pl-cheer"; c.innerHTML = `<span>${svg(UI.flame, 46, 2)}</span><b>${h(t)}</b><small>${h(sub)}</small>`;
    document.body.appendChild(c); setTimeout(() => c.classList.add("out"), 1800); setTimeout(() => c.remove(), 2300); }

  /* ---------- settings (Einstellungen → Tagesplaner) ---------- */
  window.planSettings = async el => { if (!el) return; if (!meId()){ el.hidden = true; return; } el.hidden = false;
    const paint = () => { const p = P.prof || {}; el.innerHTML = `<h3>Tagesplaner</h3><label class="chk"><input type="checkbox" id="plon" ${p.enabled ? "checked" : ""}> Tagesplaner an (unten der Tab „Tag“)</label>
      ${p.enabled ? `<label class="muted pl-set">Wie soll ich dich nennen? <input type="text" id="plnm" maxlength="30" value="${h(p.name || "")}" placeholder="${h(name() || "Name")}"></label>
      <label class="chk"><input type="checkbox" id="plmo" ${p.morning_on !== false ? "checked" : ""}> Morgens dein Tag als Push um <input type="time" id="plmt" value="${h(hm(p.morning || "09:00"))}"></label>
      <label class="chk"><input type="checkbox" id="plev2" ${p.evening_on !== false ? "checked" : ""}> Abends erinnern, wenn deine Flamme sonst ausgeht</label>` : ""}`;
      const put = async patch => { const r = await sb().from("plan_profile").upsert(Object.assign({user_id: meId()}, P.prof || {}, patch, {updated_at: new Date().toISOString()})).select().single();
        if (r.error){ say("Ging nicht: " + r.error.message); return; } P.prof = r.data; P.setOn(!!r.data.enabled); paint(); };
      el.querySelector("#plon").onchange = e => put({enabled: e.target.checked});
      const q = s => el.querySelector(s); if (q("#plnm")) q("#plnm").onchange = e => put({name: e.target.value.trim() || null});
      if (q("#plmo")) q("#plmo").onchange = e => put({morning_on: e.target.checked}); if (q("#plmt")) q("#plmt").onchange = e => e.target.value && put({morning: e.target.value});
      if (q("#plev2")) q("#plev2").onchange = e => put({evening_on: e.target.checked}); };
    if (!P.prof) await P.check().catch(() => {}); paint(); };

  if (typeof Views !== "undefined"){
    Views.plan = {
      async mount(main, arg){ root = main; if (!meId()){ main.innerHTML = `<div class="page"><h1 class="h-title">Tagesplaner</h1><p class="muted">Bitte erst anmelden.</p></div>`; return; }
        try { const d = JSON.parse(localStorage.getItem("chessnat-plan-day") || "null"); if (d && d.day === today()) P.plan = d; } catch(e) {}
        draw(); if (!P.prof) P.check().then(() => root === main && draw()).catch(() => {});
        try { if (!P.loaded || Date.now() - (P.loadedAt || 0) > 10000) await P.load(); } catch(e){ say("Laden ging nicht: " + (e.message || e)); }
        if (root !== main) return; draw();
        if (window.Brief && Brief.on() && !Brief.loaded) Brief.load().then(() => root === main && draw()).catch(() => {});
        if (window.Haus && !Haus.loaded) Haus.load().then(() => root === main && draw()).catch(() => {});
        if (arg && arg.id){ const x = P.get(arg.id); if (x) edit(x); } },
      unmount(){ root = null; mic && mic.stop(); }
    };
  }
  if (typeof TAB_OF !== "undefined") TAB_OF.plan = "plan";
  const boot = () => { if (!meId()) return setTimeout(boot, 3000); P.check().then(on => { if (on && !P.loaded) P.load().catch(() => {}); }).catch(() => {}); };
  setTimeout(boot, 1200);
  /* back in the app: fresh data (Claude or another phone may have added something), the reminders of the day */
  let back = 0; document.addEventListener("visibilitychange", () => { if (document.hidden || !meId() || !P.on() || Date.now() - back < 15000) return; back = Date.now();
    P.load().then(() => { if (App.route === "plan") draw(); }).catch(() => {}); });
  P._t = {ymd, add, diff, rowOf, draw, edit, every};

  const css = document.createElement("style");
  css.textContent = `
.pl-page{max-width:640px}.pl-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.pl-hi{font:800 14px var(--body);color:var(--muted)}.pl-head .h-title{margin:2px 0 0}
.pl-ic{display:inline-grid;place-items:center;flex:none;width:var(--s,36px);height:var(--s,36px);border-radius:calc(var(--s,36px) * .3);background:color-mix(in srgb,var(--c) 18%,transparent);color:var(--c)}
.pl-flame{display:flex;align-items:center;gap:4px;padding:6px 12px 6px 9px;border-radius:999px;background:var(--panel-2);color:var(--muted)}.pl-flame b{font:900 18px var(--display)}
.pl-flame.on{color:#E9873A}.pl-flame.lit{background:color-mix(in srgb,#E9873A 20%,var(--panel-2));animation:plLit .6s ease-out}@keyframes plLit{50%{transform:scale(1.12)}}
.pl-say{display:flex;gap:8px;margin:14px 0 8px}.pl-say input{flex:1;min-width:0;padding:13px 14px;border-radius:16px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:600 16px var(--body)}
.pl-say input:focus{outline:none;border-color:var(--go)}.pl-mic,.pl-go{flex:none;width:50px;border:0;border-radius:16px;background:var(--panel-2);color:var(--fg);display:grid;place-items:center;cursor:pointer}
.pl-go{background:var(--go);color:#fff}.pl-mic.on{background:#E2523E;color:#fff;animation:plPulse 1.2s infinite}@keyframes plPulse{50%{box-shadow:0 0 0 8px rgba(226,82,62,.18)}}
.pl-seg{margin:6px 0 12px;display:flex}.pl-seg button{flex:1}
.pl-card{border-radius:18px;background:var(--panel-2);padding:12px 12px 8px;margin:10px 0}.pl-ch{display:flex;align-items:center;gap:6px;font:900 13px var(--body);text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:8px}
.pl-card.nudge{background:color-mix(in srgb,#E9B64A 12%,var(--panel-2))}.pl-card.plan{background:color-mix(in srgb,var(--go) 12%,var(--panel-2))}.pl-re{margin-left:auto;border:0;background:none;color:var(--go);font:800 12px var(--body);cursor:pointer;text-transform:none;letter-spacing:0}
.pl-said{margin:0 0 8px;font-weight:700}.pl-nu,.pl-pick{display:flex;align-items:center;gap:10px;padding:6px 0;transition:.35s}.pl-nu.gone,.pl-hab.gone,.pl-pick.gone{opacity:0;transform:translateX(30px)}
.pl-do{flex:none;display:flex;align-items:center;gap:4px;border:0;border-radius:12px;padding:9px 12px;background:var(--go);color:#fff;font:800 13px var(--body);cursor:pointer}.pl-do.sm{padding:9px}.pl-do.on{opacity:.6}
.pl-later{flex:none;border:0;background:none;color:var(--muted);font:700 12px var(--body);cursor:pointer;padding:8px 4px}
.pl-ai{display:flex;align-items:center;gap:12px;width:100%;margin:8px 0;padding:14px;border:0;border-radius:18px;background:linear-gradient(135deg,color-mix(in srgb,var(--go) 28%,var(--panel-2)),var(--panel-2));color:var(--fg);text-align:left;cursor:pointer;font:inherit}
.pl-ai b{display:block;font:900 17px var(--display)}.pl-ai small{color:var(--muted);font-weight:700}.pl-ai svg{color:var(--go)}.pl-ai.busy{justify-content:center}
.pl-sec{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:16px 0 6px;width:100%;border:0;background:none;color:inherit;padding:0;font:inherit}.pl-sec h3{margin:0;font:900 16px var(--display)}.pl-fold{cursor:pointer}.pl-fold span{display:flex;align-items:center;gap:4px}
.pl-row{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px 8px 6px;margin:0 0 6px;border:0;border-radius:14px;background:var(--panel-2);color:var(--fg);text-align:left;font:inherit;cursor:pointer}
.pl-row.done .pl-t{text-decoration:line-through;color:var(--muted)}.pl-row.late .pl-m{color:#E2523E}.pl-row.prio{box-shadow:inset 3px 0 0 #E9B64A}.pl-t{font-weight:800;line-height:1.25}.pl-m{font-size:12.5px;color:var(--muted);font-weight:600;margin-top:1px;display:flex;flex-wrap:wrap;align-items:center;gap:3px}
.pl-tick{flex:none;width:28px;height:28px;border-radius:50%;border:2.5px solid var(--muted);background:none;display:grid;place-items:center;color:transparent;cursor:pointer;transition:.2s;padding:0}.pl-tick.on{background:var(--go);border-color:var(--go);color:#fff;animation:plPop .3s}
.pl-ext .pl-tick{border-style:dashed;opacity:.5}@keyframes plPop{50%{transform:scale(1.25)}}
.pl-today{flex:none;border:0;border-radius:10px;padding:7px 10px;background:var(--panel-3,#3D3A35);color:var(--fg);font:800 12px var(--body);cursor:pointer}
.pl-empty{margin:4px 2px 10px}.pl-add{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin:14px 0 4px;padding:12px;border:2px dashed var(--line);border-radius:14px;background:none;color:var(--muted);font:800 14px var(--body);cursor:pointer}
.pl-ev,.pl-span{display:flex;align-items:center;gap:10px;width:100%;padding:8px 12px 8px 8px;margin:0 0 8px;border:0;border-radius:14px;background:color-mix(in srgb,#5AA3E0 14%,var(--panel-2));color:var(--fg);text-align:left;font:inherit;cursor:pointer}
.pl-bar{height:6px;border-radius:3px;background:var(--panel-3,#3D3A35);overflow:hidden;margin-top:6px}.pl-bar i{display:block;height:100%;background:var(--go);border-radius:3px;transition:width .5s}.pl-bar.big{height:8px;margin:2px 0 10px}
.pl-day{margin:0 0 12px}.pl-dh{display:flex;align-items:baseline;gap:8px;margin:0 0 6px;position:sticky;top:0}.pl-dh b{font:900 15px var(--display)}.pl-dh span{color:var(--muted);font-weight:700;font-size:13px}.pl-day.now .pl-dh b{color:var(--go)}
.pl-mini{display:flex;align-items:center;gap:8px;width:100%;padding:5px 10px 5px 5px;margin:0 0 5px;border:0;border-radius:12px;background:var(--panel-2);color:var(--fg);text-align:left;font:700 14px var(--body);cursor:pointer}.pl-mini>span:not(.pl-ic){flex:1}.pl-mini small{color:var(--muted);font-weight:700}.pl-mini.hab{opacity:.75}
.pl-goal{border-radius:18px;background:var(--panel-2);padding:12px;margin:0 0 12px}.pl-goal .pl-row{background:var(--panel);}.pl-goal.done{opacity:.7}.pl-gh{display:flex;align-items:center;gap:12px;cursor:pointer;margin-bottom:8px}.pl-gt{font:900 18px var(--display)}
.pl-note{margin:0 0 8px;color:var(--muted);font-size:13.5px}.pl-wins{display:flex;align-items:center;gap:5px;font-size:12.5px;font-weight:700;color:#E9B64A;margin:6px 2px}.pl-gb{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.pl-gb .btn{display:inline-flex;align-items:center;gap:4px}
.pl-hab{display:flex;align-items:center;gap:12px;padding:8px 10px 8px 8px;margin:0 0 6px;border-radius:14px;background:var(--panel-2);cursor:pointer;transition:.35s}.pl-hab.due{box-shadow:inset 3px 0 0 #E9B64A}.pl-hab.fresh .pl-t{color:var(--muted)}
.pl-ring{position:relative;border-radius:12px;padding:3px;background:conic-gradient(var(--go) calc(var(--p) * 1%),var(--panel-3,#3D3A35) 0)}.pl-hab.due .pl-ring{background:conic-gradient(#E9B64A 100%,#E9B64A 0)}.pl-ring .pl-ic{background:var(--panel-2)}
.pl-st{display:inline-flex;align-items:center;gap:2px;color:#E9873A;font-weight:900}
.pl-chips{display:flex;flex-wrap:wrap;gap:6px}.pl-chip{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:4px 12px 4px 4px;background:var(--panel-2);color:var(--fg);font:700 13px var(--body);cursor:pointer}
.pl-card.said{background:color-mix(in srgb,var(--go) 10%,var(--panel-2))}.pl-got{display:flex;align-items:center;gap:8px;padding:4px 0;cursor:pointer}.pl-got .pl-gn{flex:1;font-weight:800}.pl-got small{color:var(--muted);font-weight:700;text-align:right}
.pl-undo{border:0;background:none;color:var(--muted);font:800 12px var(--body);padding:6px 0;cursor:pointer}
.pl-wait{display:flex;align-items:center;gap:4px;color:var(--muted);font-weight:700;padding:4px 0}.pl-wait i{width:7px;height:7px;border-radius:50%;background:var(--go);animation:plDot 1s infinite}.pl-wait i:nth-child(2){animation-delay:.15s}.pl-wait i:nth-child(3){animation-delay:.3s;margin-right:6px}@keyframes plDot{50%{opacity:.25;transform:translateY(-3px)}}
.pl-sh h3{display:flex;align-items:center;gap:8px;margin:0 0 4px}.pl-sug{display:flex;flex-direction:column;gap:6px;margin-top:10px}.pl-sg{display:flex;align-items:center;gap:8px;border:0;border-radius:12px;padding:8px;background:var(--panel-2);color:var(--fg);text-align:left;font:inherit;cursor:pointer;opacity:.55}.pl-sg.on{opacity:1}.pl-sg b{display:block}.pl-sg small{display:block;color:var(--muted);font-size:12px}
.pl-ed{display:flex;flex-direction:column;gap:10px}.pl-kind{display:flex}.pl-kind button{flex:1}.pl-tt{display:flex;align-items:center;gap:10px}.pl-tt input{flex:1;min-width:0;padding:11px 12px;border-radius:12px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:800 17px var(--body)}
.pl-icb{border:0;background:none;padding:0;cursor:pointer}.pl-icons{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:6px}.pl-icons button{border:0;background:none;padding:2px;cursor:pointer}
.pl-f{display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:700}.pl-f[hidden]{display:none}.pl-f input,.pl-f select,.pl-ed textarea{padding:9px 10px;border-radius:10px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:600 15px var(--body);min-width:0}
.pl-f input,.pl-f select{max-width:62%}.pl-two{display:flex;gap:6px;max-width:66%}.pl-two input{max-width:none;flex:1}.pl-ed textarea{width:100%;resize:vertical}.pl-eb{display:flex;gap:8px}.pl-eb .grow{flex:1}
.pl-set{display:flex;align-items:center;gap:8px;margin:8px 0}.pl-set input{flex:1;min-width:0}
.pl-note-top{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 10px);transform:translateX(-50%);z-index:260;display:flex;align-items:center;gap:12px;width:min(92vw,440px);padding:10px 16px 10px 10px;border:0;border-radius:20px;background:var(--panel-3,#3D3A35);color:var(--fg,#F4F2EE);box-shadow:0 12px 34px rgba(0,0,0,.5);text-align:left;font:inherit;cursor:pointer;animation:plNote .4s cubic-bezier(.2,1.3,.4,1)}
.pl-note-top b{display:block;font-size:15px}.pl-note-top small{display:block;color:var(--muted);font-weight:700}.pl-nb{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:#E9B64A;color:#2b2208;flex:none}
.pl-note-top.out{opacity:0;transform:translate(-50%,-40px);transition:.3s}@keyframes plNote{from{transform:translate(-50%,-90px);opacity:0}}
.pl-cheer{position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);z-index:270;display:flex;flex-direction:column;align-items:center;gap:4px;padding:22px 30px;border-radius:26px;background:var(--panel-3,#3D3A35);color:var(--fg);box-shadow:0 18px 50px rgba(0,0,0,.5);animation:plCheer .5s cubic-bezier(.2,1.4,.4,1);pointer-events:none;text-align:center}
.pl-cheer span{color:#E9873A}.pl-cheer b{font:900 22px var(--display)}.pl-cheer small{color:var(--muted);font-weight:700}.pl-cheer.out{opacity:0;transform:translate(-50%,-60%);transition:.45s}@keyframes plCheer{from{transform:translate(-50%,-30%) scale(.6);opacity:0}}
`;
  document.head.appendChild(css);
})();

/* ===== Briefkasten (Wunsch von Nat, 28.11.2026): jeden Brief abfotografieren, das Papier wegwerfen.
   Scannen: die Kamera läuft im App-Fenster, OpenCV (vendor/opencv, Open Source) findet den Brief, ein grüner Rahmen zeigt ihn,
   hält er still, wird er von selbst fotografiert, gerade gerückt, ausgeschnitten und wie im Scanner aufbereitet (weißes Papier,
   kein Farbstich, keine Schatten). Mehrere Seiten → ein PDF in Reihenfolge. Ohne Kamera-Erlaubnis: die normale Foto-Kamera.
   Nicht warten (Meldung von Nat): Nach „Fertig“ oder „Nächster Brief“ liegt der Brief in einer Warteschlange auf dem Handy
   (IndexedDB), wird hochgeladen und im Hintergrund gelesen (api/brief.js, mode "read"). Ist er gelesen, kommt oben ein Hinweis
   „Neuer Brief erfasst“, ist die App zu, ein Push. Wird die App beim Hochladen geschlossen, geht es beim nächsten Öffnen weiter.
   Mehrere Briefe am Stück fotografiert: Der Server trennt sie an Seitenzahlen und Briefköpfen, jeder bekommt seinen Namen.
   Danach: was für ein Brief, von wem, von wann, Frist/Betrag, ganzer Text, Schlagwörter, Ordner. Fristen erinnern per Push
   (7 und 2 Tage vorher, am Tag selbst; supabase/briefkasten.sql). Suche: sofort nach Wörtern, mit Enter nach Bedeutung.
   Öffnen: eigene Ansicht mit allen Seiten (zwei Finger oder Doppeltippen zoomt), Teilen als PDF. Eigene Icons, keine Emojis.
   Daten: mail_letters / mail_folders (nur die eigenen), PDFs im privaten Bucket „briefe“. ===== */
(() => {
  const h = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const say = (t, ms) => { try { toast(t, ms); } catch(e) {} };
  const haptic = p => { try { if (typeof Haptic !== "undefined") Haptic.go(p || 10); } catch(e) {} };
  const sb = () => window.ChessSite && window.ChessSite.sb;
  const meId = () => { const s = window.ChessSite && ChessSite.getSession && ChessSite.getSession(); return s && s.user ? s.user.id : null; };
  const token = () => { const s = window.ChessSite && ChessSite.getSession && ChessSite.getSession(); return s ? s.access_token : ""; };
  const myName = () => { try { return (typeof Social !== "undefined" && Social.P && Social.P(meId()) || {}).name || ""; } catch(e) { return ""; } };
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, x => (x ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> x / 4).toString(16));
  const svg = (p, s = 24, w = 2.2) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const IC = {x: '<path d="M6 6l12 12M18 6L6 18"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>', check: '<path d="M5 12l5 5 9-10"/>', share: '<path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V5.5A1.5 1.5 0 0 0 14 4H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/>',
    give: '<circle cx="9" cy="8" r="3.5"/><path d="M2.8 20c.6-3.4 3-5.3 6.2-5.3 1.3 0 2.5.3 3.5 1M15 17h6M18.5 14.5L21 17l-2.5 2.5"/>', again: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>'};
  /* own icons (same line style as the tab bar), each on a softly tinted tile in the app's colours */
  const BI = {
    rechnung: ['<path d="M6 3h12v18l-2.4-1.5L13.2 21l-2.4-1.5L8.4 21 6 19.5z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>', "#E9B64A"],
    warnung: ['<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.3v.1"/>', "#E2523E"],
    uhr: ['<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 3h6"/>', "#E9B64A"],
    steuer: ['<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9.5 17.5l5-6.5"/><circle cx="10" cy="12" r="1.1"/><circle cx="14" cy="16.6" r="1.1"/>', "#5AA3E0"],
    stempel: ['<path d="M9.5 3.5h5v3.2c0 1.6-1.4 2.7-1.4 5h-2.2c0-2.3-1.4-3.4-1.4-5z"/><path d="M5 14.5h14V18H5zM7 21h10"/>', "#B58BD6"],
    vertrag: ['<path d="M13.5 3H6v18h6"/><path d="M13.5 3L18 7.5V10"/><path d="M9 8h4M9 11.5h3"/><path d="M14.2 20.8l.6-2.6 4.6-4.6 2 2-4.6 4.6z"/>', "#B58BD6"],
    kuendigung: ['<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M10 11.5l4 4M14 11.5l-4 4"/>', "#E2523E"],
    versicherung: ['<path d="M12 3l7 3v5.2c0 4.4-3 8.1-7 9.8-4-1.7-7-5.4-7-9.8V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>', "#5C8BD6"],
    gesundheit: ['<path d="M9.2 4h5.6v5.2H20v5.6h-5.2V20H9.2v-5.2H4V9.2h5.2z"/>', "#E2523E"],
    arzt: ['<path d="M6 3.5V8a4 4 0 0 0 8 0V3.5"/><path d="M10 12v2.5a5 5 0 0 0 10 0V13"/><circle cx="20" cy="11" r="2"/>', "#E2523E"],
    bank: ['<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 14.5h4"/>', "#26C2A3"],
    konto: ['<rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M8 7.5h8M8 11h8M8 14.5h4.5M14.5 17.5h2"/>', "#26C2A3"],
    geld: ['<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>', "#7FB24A"],
    arbeit: ['<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M3 12.5h18M11 12.5v2h2v-2"/>', "#7FB24A"],
    behoerde: ['<path d="M3 9.5L12 4l9 5.5"/><path d="M4 20h16M4.5 17.5h15M6.5 10v7.5M10 10v7.5M14 10v7.5M17.5 10v7.5"/>', "#5C8BD6"],
    info: ['<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>', "#5AA3E0"],
    werbung: ['<path d="M3.5 10v4h3l8 4.5V5.5L6.5 10z"/><path d="M18 9.2a4 4 0 0 1 0 5.6M6.5 14l1.2 5h2.6l-1-4.2"/>', "#A39C91"],
    privat: ['<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 16s-3.2-1.9-3.2-4a1.7 1.7 0 0 1 3.2-.8 1.7 1.7 0 0 1 3.2.8c0 2.1-3.2 4-3.2 4z"/>', "#E37BA5"],
    brief: ['<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>', "#7FB24A"],
    haus: ['<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', "#E9B64A"],
    auto: ['<path d="M3.5 13.5l1.7-5A2 2 0 0 1 7.1 7h9.8a2 2 0 0 1 1.9 1.5l1.7 5V18h-17z"/><path d="M3.5 13.5h17M5.5 18v2M18.5 18v2"/><circle cx="7.5" cy="15.8" r=".9" fill="currentColor"/><circle cx="16.5" cy="15.8" r=".9" fill="currentColor"/>', "#9AA6B2"],
    telefon: ['<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>', "#26C2A3"],
    energie: ['<path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z"/>', "#E9B64A"],
    bildung: ['<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5V16c1.5 1.4 3.5 2.1 5.5 2.1s4-.7 5.5-2.1v-4.5M21.5 9.5V15"/>', "#5C8BD6"],
    familie: ['<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16 14.6c2.8.2 4.8 1.9 5.4 5.4"/>', "#E37BA5"],
    rente: ['<path d="M4.5 12a7 6 0 0 1 12.8-3.4L20 7.5v3.8l1 1.4v2.6h-2.3a7 6 0 0 1-2.2 2V20h-3v-1.8h-3V20h-3v-3a6.2 6.2 0 0 1-3-5z"/><circle cx="15.5" cy="11" r=".7" fill="currentColor"/>', "#26C2A3"],
    reise: ['<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V4.5h6V7M9 11v5M15 11v5"/>', "#5AA3E0"],
    eingang: ['<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1.5 2.5h5L16 13h5"/>', "#BAB5AC"],
    ordner: ['<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>', "#BAB5AC"]};
  BI.steuern = BI.steuer; BI.schild = BI.versicherung;
  const KIND_I = {Rechnung: "rechnung", Mahnung: "warnung", Zahlungserinnerung: "uhr", Steuerbescheid: "steuer", Bescheid: "stempel", Vertrag: "vertrag", "Kündigung": "kuendigung", Versicherung: "versicherung", Krankenkasse: "gesundheit",
    Kontoauszug: "konto", Bank: "bank", Lohnabrechnung: "geld", Arzt: "arzt", "Behörde": "behoerde", Information: "info", Werbung: "werbung", Privat: "privat", Sonstiges: "brief"};
  const tile = (k, s = 36) => { const b = BI[k] || BI.brief; return `<span class="bk-ic" style="--c:${b[1]};--s:${s}px">${svg(b[0], Math.round(s * .6), 1.9)}</span>`; };
  /* the folders the AI named before it had icons: guessed from the name (the old emoji as a last hint) */
  const GUESS = [[/steuer|finanzamt/i, "steuer"], [/kranken|gesund|arzt|hkk|aok|barmer|techniker/i, "gesundheit"], [/versicher/i, "versicherung"], [/bank|konto|finanz|sparkasse|kredit/i, "bank"],
    [/wohn|miete|neben|haus/i, "haus"], [/arbeit|gehalt|lohn|job/i, "arbeit"], [/vertr|abo/i, "vertrag"], [/auto|kfz|verkehr/i, "auto"], [/behörd|amt|stadt|gemeinde|bürger/i, "behoerde"],
    [/rechnung|einkauf|bestell/i, "rechnung"], [/privat|freund/i, "privat"], [/werbung/i, "werbung"], [/telefon|handy|internet|mobilfunk/i, "telefon"], [/strom|gas\b|energie|wasser/i, "energie"],
    [/schul|uni\b|universit|studi|bildung|hochschul/i, "bildung"], [/famil|kind/i, "familie"], [/rente|pension|altersvors/i, "rente"], [/reise|urlaub|flug/i, "reise"], [/unsortiert|eingang/i, "eingang"]];
  const EMO = {"🏛️": "behoerde", "🏦": "bank", "🏥": "gesundheit", "🛡️": "versicherung", "🏠": "haus", "💼": "arbeit", "🚗": "auto", "🧾": "rechnung", "📥": "eingang", "💌": "privat", "📣": "werbung", "📱": "telefon", "⚡": "energie", "🎓": "bildung"};
  const guessIcon = p => { const g = GUESS.find(([re]) => re.test(p || "")); return g ? g[1] : "ordner"; };
  const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const dShort = d => { if (!d) return ""; const x = new Date(String(d).length === 10 ? d + "T12:00:00" : d); return x.toLocaleDateString("de-DE", {day: "2-digit", month: "2-digit", year: "numeric"}); };
  const today0 = () => { const t = new Date(); t.setHours(12, 0, 0, 0); return t; };
  const daysTo = d => Math.round((new Date(d + "T12:00:00") - today0()) / 864e5);
  const money = (a, c) => a == null ? "" : Number(a).toLocaleString("de-DE", {minimumFractionDigits: 2, maximumFractionDigits: 2}) + " " + (c || "€");
  const dueTxt = d => { const n = daysTo(d); return n < 0 ? `seit ${-n} ${-n === 1 ? "Tag" : "Tagen"} überfällig` : n === 0 ? "heute fällig" : n === 1 ? "morgen fällig" : `in ${n} Tagen fällig`; };
  const nPages = n => n + " " + (n === 1 ? "Seite" : "Seiten");

  /* ---------- data ---------- */
  const COLS = "id,user_id,scanned_by,created_at,letter_date,sender,recipient,kind,title,summary,folder,labels,amount,currency,due_date,action,reference,iban,task_done,pages,file_path,thumb,state,ai,updated_at";
  const B = {
    letters: [], folders: [], jobs: [], loaded: false, allowed: null, fired: {},
    on(){ if (this.allowed == null) try { this.allowed = localStorage.getItem("chessnat-brief") === "1"; } catch(e) { this.allowed = false; } return !!this.allowed; },
    /* everyone signed in may scan (mail_allowed); the tab comes once you use the mailbox (mail_tab) */
    async check(){ const c = sb(); if (!c || !meId()) return false; try { let {data, error} = await c.rpc("mail_tab"); if (error) ({data, error} = await c.rpc("mail_allowed")); if (error) return this.on();
      const was = this.on(); this.allowed = !!data; try { localStorage.setItem("chessnat-brief", data ? "1" : "0"); } catch(e) {}
      if (was !== this.allowed && typeof renderTabs === "function") renderTabs(); if (this.allowed) this.sync(); else Q.pump(); return this.allowed; } catch(e) { return this.on(); } },
    /* the first letter: from now on the tab is there */
    tabOn(){ if (this.allowed) return; this.allowed = true; try { localStorage.setItem("chessnat-brief", "1"); } catch(e) {} if (typeof renderTabs === "function") renderTabs(); },
    async load(){ const c = sb(); if (!c || !meId()) return;
      const [a, f] = await Promise.all([c.from("mail_letters").select(COLS).order("created_at", {ascending: false}).limit(2000), c.from("mail_folders").select("path,emoji,icon,about,created_at").order("path")]);
      if (a.error) throw a.error; this.letters = a.data || []; this.folders = f.data || []; this.jobs = await Q.mine().catch(() => this.jobs); this.loaded = true; },
    done(){ return this.letters.filter(l => (l.state || "done") === "done"); },
    pending(){ return this.letters.filter(l => l.state === "queued" || l.state === "reading"); },
    failed(){ return this.letters.filter(l => l.state === "failed"); },
    folderOf(p){ return this.folders.find(f => f.path === p); },
    folderIcon(p){ const f = this.folderOf(p), top = this.folderOf(String(p).split("/")[0]);
      for (const x of [f, top]) if (x && BI[x.icon]) return x.icon;
      const g = guessIcon(p); if (g !== "ordner") return g;
      for (const x of [f, top]) if (x && EMO[x.emoji]) return EMO[x.emoji]; return "ordner"; },
    open(){ return this.done().filter(l => l.due_date && !l.task_done).sort((a, b) => a.due_date < b.due_date ? -1 : 1); },
    async patch(id, p){ const c = sb(), {error} = await c.from("mail_letters").update(Object.assign({}, p, {updated_at: new Date().toISOString()})).eq("id", id); if (error) throw error;
      const l = this.letters.find(x => x.id === id); if (l) Object.assign(l, p, {updated_at: new Date().toISOString()}); },
    async addFolder(path, icon, about){ if (!path || this.folderOf(path)) return; const c = sb(), row = {path, icon: icon || guessIcon(path), about: about || null};
      const {error} = await c.from("mail_folders").upsert(Object.assign({user_id: meId()}, row)); if (!error) this.folders.push(row); },
    /* after the start and when the app comes back: send what is still on the phone, read what waits, ask what is done */
    async sync(){ if (!meId() || !this.on() || this.syncing) return; this.syncing = true;
      try { Q.pump();
        if (!this.loaded || Date.now() - (this.loadedAt || 0) > 15000){ await this.load().catch(() => {}); this.loadedAt = Date.now(); }
        /* letters photographed before 29.11.2026 with several pages are read once more: several letters in one go are separated now */
        for (const l of this.letters.filter(l => l.state === "done" && l.pages > 1 && !(l.ai && l.ai.v === 2) && l.created_at < "2026-11-29" && l.user_id === meId() && l.scanned_by === meId()))
          await this.patch(l.id, {state: "queued"}).catch(() => {});
        const now = Date.now(); for (const l of this.pending()) if (l.state === "queued" || now - Date.parse(l.updated_at || l.created_at) > 200e3) read(l.id);
        this.poll(); fixThumbs(); refresh();
      } finally { this.syncing = false; } },
    /* while letters are being read: every few seconds, are they done? */
    poll(ms){ clearTimeout(this.pt); if (!this.pending().length) return; this.pt = setTimeout(() => this.ask(), ms == null ? 3500 : ms); },
    async ask(){ if (document.hidden) return; const ids = this.pending().map(l => l.id); if (!ids.length) return;
      let data = null; try { ({data} = await sb().from("mail_letters").select("id,state,updated_at").in("id", ids)); } catch(e) {}
      if (!data) return this.poll(6000);
      const now = Date.now(); data.forEach(d => { if (d.state === "queued" || (d.state === "reading" && now - Date.parse(d.updated_at) > 200e3)) read(d.id); });
      if (data.length < ids.length || data.some(d => d.state === "done" || d.state === "failed")) await this.settle(new Set(ids));
      this.poll(); },
    async settle(was){ await this.load().catch(() => {}); this.loadedAt = Date.now();
      const got = this.letters.filter(l => l.state === "done" && (was.has(l.id) || (l.ai && l.ai.split && was.has(l.ai.split.of)))).sort((a, b) => ((a.ai && a.ai.split && a.ai.split.part) || 0) - ((b.ai && b.ai.split && b.ai.split.part) || 0));
      const bad = this.letters.filter(l => l.state === "failed" && was.has(l.id));
      if (got.length || bad.length) note(got, bad); refresh(); fixThumbs(); }
  };
  window.Brief = B;

  /* ---------- the queue on the phone: nothing gets lost when the app is closed while sending ---------- */
  const Q = {
    mem: [], p: null, busy: false, wait: 0,
    db(){ if (!window.indexedDB) return Promise.reject(new Error("no idb"));
      return this.p || (this.p = new Promise((ok, no) => { const r = indexedDB.open("chessnat-brief", 1); r.onupgradeneeded = () => r.result.createObjectStore("jobs", {keyPath: "id"});
        r.onsuccess = () => ok(r.result); r.onerror = () => { this.p = null; no(r.error); }; r.onblocked = () => { this.p = null; no(new Error("blocked")); }; })); },
    async run(mode, fn){ const d = await this.db(); return new Promise((ok, no) => { const t = d.transaction("jobs", mode), r = fn(t.objectStore("jobs")); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error || new Error("idb")); }); },
    async put(j){ try { await this.run("readwrite", s => s.put(j)); this.mem = this.mem.filter(x => x.id !== j.id); } catch(e){ this.mem = this.mem.filter(x => x.id !== j.id).concat([j]); } },
    async del(id){ this.mem = this.mem.filter(x => x.id !== id); try { await this.run("readwrite", s => s.delete(id)); } catch(e) {} },
    async mine(){ const me = meId(); let a = []; try { a = (await this.run("readonly", s => s.getAll())) || []; } catch(e) {}
      const ids = new Set(a.map(j => j.id)); return a.concat(this.mem.filter(j => !ids.has(j.id))).filter(j => j.user === me).sort((x, y) => x.created_at < y.created_at ? -1 : 1); },
    async add(pages){ const me = meId(); if (!me){ say("Bitte erst anmelden"); return null; }
      const j = {id: uuid(), user: me, created_at: new Date().toISOString(), pages: pages.length, thumb: pages[0].big || pages[0].thumb, pdf: pdf(pages)};
      await this.put(j); B.jobs = await this.mine().catch(() => B.jobs.concat([j])); refresh(); this.pump(); return j.id; },
    async pump(){ if (this.busy) return; this.busy = true; clearTimeout(this.t);
      try { for (;;){ const J = await this.mine(); if (!J.length || !meId() || !sb()) break;
          if (!(await this.send(J[0]))){ this.t = setTimeout(() => this.pump(), Math.min(60000, 4000 * (++this.wait))); break; } this.wait = 0; }
      } finally { this.busy = false; B.jobs = await this.mine().catch(() => B.jobs); refresh(); } },
    /* PDF into the bucket, the row with state "queued", then the server reads it */
    async send(j){ const c = sb(), path = j.user + "/" + j.id + ".pdf";
      try {
        if (!j.up){ const r = await c.storage.from("briefe").upload(path, j.pdf, {contentType: "application/pdf", upsert: false});
          if (r.error && !/exist|duplicate/i.test(String(r.error.message || r.error.error || "")) && String(r.error.statusCode) !== "409") throw r.error;
          j.up = 1; await this.put(j); }
        const row = {id: j.id, user_id: j.user, scanned_by: j.user, created_at: j.created_at, pages: j.pages, file_path: path, thumb: j.thumb, title: "Neuer Brief", folder: "Unsortiert", state: "queued", ai: {tries: 0}};
        const ins = await c.from("mail_letters").insert(row);
        if (ins.error && ins.error.code !== "23505") throw ins.error;
        await this.del(j.id); B.tabOn();
        if (!B.letters.some(l => l.id === j.id)) B.letters.unshift(Object.assign({labels: [], updated_at: new Date().toISOString()}, row));
        read(j.id); return true;
      } catch(e){ j.err = String(e && e.message || e).slice(0, 120); B.jobs.forEach(x => { if (x.id === j.id) x.err = j.err; }); return false; }
    }
  };
  /* hand a letter to the server; it keeps reading even if the app is closed right after (keepalive) */
  function read(id){ const t = B.fired[id]; if (t && Date.now() - t < 170e3) return; B.fired[id] = Date.now();
    const l = B.letters.find(x => x.id === id); if (l && l.state === "queued"){ l.state = "reading"; l.updated_at = new Date().toISOString(); }
    try { fetch("/api/brief", {method: "POST", keepalive: true, headers: {"Content-Type": "application/json", Authorization: "Bearer " + token()}, body: JSON.stringify({mode: "read", id, me: myName()})})
      .then(r => r.json().catch(() => ({}))).then(() => B.poll(600)).catch(() => B.poll(3000)); } catch(e) { B.poll(3000); }
    B.poll(); refresh(); }
  /* "Neuer Brief erfasst" at the top, wherever you are in the app (the push does this when the app is closed) */
  function note(got, bad){ document.querySelectorAll(".bk-note").forEach(e => e.remove());
    const n = got.length, one = got[0], el = document.createElement("button"); el.className = "bk-note"; el.setAttribute("data-notr", "");
    el.innerHTML = n ? `${tile(KIND_I[one.kind] || "brief", 42)}<span><b>${n === 1 ? "Neuer Brief erfasst" : n + " neue Briefe erfasst"}</b><small>${h(n === 1 ? [one.title, one.sender].filter(Boolean).join(" · ") : got.map(l => l.title).join(" · "))}</small></span>`
      : `${tile("warnung", 42)}<span><b>Brief nicht gelesen</b><small>Er ist gespeichert. Tippen, um es nochmal zu versuchen.</small></span>`;
    document.body.appendChild(el);
    const gone = () => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, t = setTimeout(gone, 7000);
    el.onclick = () => { clearTimeout(t); gone(); const id = n === 1 ? one.id : !n && bad[0] ? bad[0].id : null;
      if (document.querySelector(".bk-scan")) return; if (App.route !== "brief") App.go("brief", id ? {id} : undefined); else if (id) sheet(id); }; }

  /* ---------- OpenCV: find the letter (the biggest four-cornered shape) ---------- */
  /* OpenCV's module is "thenable": handing it to a promise directly loops forever, so it travels wrapped in {cv} */
  let cvP = null;
  const loadCv = () => (cvP || (cvP = new Promise((ok, no) => {
    const ready = () => { const cv = window.cv; if (cv && cv.Mat) return ok({cv}); if (cv){ const prev = cv.onRuntimeInitialized; cv.onRuntimeInitialized = () => { if (prev) try { prev(); } catch(e) {} ok({cv: window.cv}); }; } else no(new Error("cv")); };
    if (window.cv && window.cv.Mat) return ok({cv: window.cv});
    const s = document.createElement("script"); s.src = "vendor/opencv/opencv.js?v=4.10.0"; s.async = true; s.onload = () => setTimeout(ready, 0); s.onerror = () => { cvP = null; no(new Error("cv load")); }; document.head.appendChild(s);
  })));
  const order = p => { const s = p.map(q => q.x + q.y), d = p.map(q => q.x - q.y); const tl = p[s.indexOf(Math.min(...s))], br = p[s.indexOf(Math.max(...s))], tr = p[d.indexOf(Math.max(...d))], bl = p[d.indexOf(Math.min(...d))]; return [tl, tr, br, bl]; };
  /* corners in the source's own pixels, or null; src = canvas/image; the work is done on a copy at most `max` px wide */
  function findDoc(cv, src, max = 480){
    const W = src.videoWidth || src.naturalWidth || src.width, H = src.videoHeight || src.naturalHeight || src.height; if (!W || !H) return null;
    const k = Math.min(1, max / Math.max(W, H)), w = Math.round(W * k), hh = Math.round(H * k), c = findDoc.c || (findDoc.c = document.createElement("canvas"));
    c.width = w; c.height = hh; const x = c.getContext("2d", {willReadFrequently: true}); x.drawImage(src, 0, 0, w, hh);
    const m = cv.imread(c), g = new cv.Mat(), e = new cv.Mat(), cs = new cv.MatVector(), hi = new cv.Mat(); let best = null, bestA = 0;
    try {
      cv.cvtColor(m, g, cv.COLOR_RGBA2GRAY); cv.GaussianBlur(g, g, new cv.Size(5, 5), 0); cv.Canny(g, e, 40, 120);
      const kr = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)); cv.dilate(e, e, kr); kr.delete();
      cv.findContours(e, cs, hi, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < cs.size(); i++){ const ct = cs.get(i), a = cv.contourArea(ct);
        if (a > w * hh * .12 && a > bestA){ const ap = new cv.Mat(); cv.approxPolyDP(ct, ap, .02 * cv.arcLength(ct, true), true);
          if (ap.rows === 4 && cv.isContourConvex(ap)){ bestA = a; best = []; for (let j = 0; j < 4; j++) best.push({x: ap.data32S[j * 2] / k, y: ap.data32S[j * 2 + 1] / k}); }
          ap.delete(); }
        ct.delete(); }
    } finally { m.delete(); g.delete(); e.delete(); cs.delete(); hi.delete(); }
    return best ? order(best) : null;
  }
  /* cut the letter out and make it straight, then make it look scanned */
  function warp(cv, src, q){
    const W = src.videoWidth || src.naturalWidth || src.width, H = src.videoHeight || src.naturalHeight || src.height, c = document.createElement("canvas");
    c.width = W; c.height = H; c.getContext("2d").drawImage(src, 0, 0, W, H);
    if (!q){ const k = Math.min(1, 1800 / Math.max(W, H)), o = document.createElement("canvas"); o.width = Math.round(W * k); o.height = Math.round(H * k); o.getContext("2d").drawImage(c, 0, 0, o.width, o.height); c.width = 0; return enhance(cv, o, false); }
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), ow0 = Math.max(d(q[0], q[1]), d(q[3], q[2])), oh0 = Math.max(d(q[0], q[3]), d(q[1], q[2])), k = Math.min(1, 1800 / Math.max(ow0, oh0));
    const ow = Math.round(ow0 * k), oh = Math.round(oh0 * k), m = cv.imread(c), out = new cv.Mat();
    const s = cv.matFromArray(4, 1, cv.CV_32FC2, q.flatMap(p => [p.x, p.y])), t = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, ow, 0, ow, oh, 0, oh]), M = cv.getPerspectiveTransform(s, t);
    cv.warpPerspective(m, out, M, new cv.Size(ow, oh), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
    const o = document.createElement("canvas"); cv.imshow(o, out); m.delete(); out.delete(); s.delete(); t.delete(); M.delete(); c.width = 0; return enhance(cv, o, true);
  }
  /* like a scanner: the paper is estimated (the page with the writing taken away and blurred) and divided out, so the paper turns
     white without a colour cast or shadows, the writing stays dark and coloured things keep their colour. Cut out: a thin edge
     goes too, where the table often still shows. Without OpenCV: only the colour cast goes. */
  function enhance(cv, c, cut){
    const t = cut ? Math.round(Math.min(c.width, c.height) * .012) : 0, o = document.createElement("canvas"); o.width = c.width - 2 * t; o.height = c.height - 2 * t;
    const ox = o.getContext("2d", {willReadFrequently: true}); ox.drawImage(c, t, t, o.width, o.height, 0, 0, o.width, o.height); c.width = 0;
    if (!cv || !cv.Mat) return whiten(o);
    let src = null, small = null, bg = null, k = null;
    try {
      src = cv.imread(o); small = new cv.Mat(); bg = new cv.Mat();
      const sw = Math.max(24, Math.round(o.width / 4)), sh = Math.max(24, Math.round(o.height / 4)), ks = Math.max(3, Math.round(Math.max(sw, sh) / 60) | 1);
      cv.resize(src, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA);
      k = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(ks, ks)); cv.dilate(small, small, k);
      cv.GaussianBlur(small, small, new cv.Size(0, 0), ks, ks);
      cv.resize(small, bg, new cv.Size(o.width, o.height), 0, 0, cv.INTER_LINEAR);
      const s = src.data, g = bg.data, im = ox.getImageData(0, 0, o.width, o.height), p = im.data;
      for (let i = 0; i < p.length; i += 4) for (let j = i; j < i + 3; j++){ let v = s[j] / (g[j] || 1) * 255; if (v > 255) v = 255; v = 255 - (255 - v) * 1.35; p[j] = v < 0 ? 0 : v; }
      ox.putImageData(im, 0, 0); return o;
    } catch(e){ return whiten(o); } finally { [src, small, bg, k].forEach(m => { try { m && m.delete(); } catch(e) {} }); }
  }
  function whiten(c){ const x = c.getContext("2d", {willReadFrequently: true}), im = x.getImageData(0, 0, c.width, c.height), p = im.data, H = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < p.length; i += 16){ H[0][p[i]]++; H[1][p[i + 1]]++; H[2][p[i + 2]]++; }
    const pct = (hh, q) => { const tot = hh.reduce((a, b) => a + b, 0); let acc = 0; for (let i = 0; i < 256; i++){ acc += hh[i]; if (acc >= tot * q) return i; } return 255; };
    const lo = H.map(hh => pct(hh, .02)), hi = H.map(hh => pct(hh, .9));
    if (hi.every((v, j) => v - lo[j] > 40)){ for (let i = 0; i < p.length; i += 4) for (let j = 0; j < 3; j++){ const v = (p[i + j] - lo[j]) * 255 / (hi[j] - lo[j]); p[i + j] = v < 0 ? 0 : v > 255 ? 255 : v; } x.putImageData(im, 0, 0); }
    return c; }
  const jpeg = (c, max, q) => { const k = Math.min(1, max / Math.max(c.width, c.height)); if (k === 1) return c.toDataURL("image/jpeg", q); const o = document.createElement("canvas"); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); const x = o.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, o.width, o.height); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, o.width, o.height); return o.toDataURL("image/jpeg", q); };
  /* how wide a preview picture is (from the JPEG header): old previews were small and blurry */
  const thumbW = u => { try { const b = atob(String(u).split(",")[1] || ""); for (let i = 2; i < b.length - 9;){ if (b.charCodeAt(i) !== 0xFF){ i++; continue; } const m = b.charCodeAt(i + 1);
      if (m >= 0xC0 && m <= 0xC3) return b.charCodeAt(i + 7) * 256 + b.charCodeAt(i + 8); if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)){ i += 2; continue; } i += 2 + b.charCodeAt(i + 2) * 256 + b.charCodeAt(i + 3); } } catch(e) {} return 0; };

  /* ---------- a PDF from the pages (JPEG inside, one page each, A4 wide) and the pages back out of it ---------- */
  function pdf(pages){
    const enc = new TextEncoder(), parts = [], offs = []; let len = 0; const add = x => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const bin = u => { const s = atob(u.split(",")[1]), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
    const n = pages.length, obj = i => { offs[i] = len; add(i + " 0 obj\n"); };
    add("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    obj(1); add("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    obj(2); add(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ")}] >>\nendobj\n`);
    pages.forEach((p, i) => { const pw = 595.28, ph = Math.round(pw * p.h / p.w * 100) / 100, pg = 3 + i * 3, im = pg + 1, ct = pg + 2, data = bin(p.url), cs = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
      obj(pg); add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>\nendobj\n`);
      obj(im); add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`); add(data); add("\nendstream\nendobj\n");
      obj(ct); add(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream\nendobj\n`); });
    const xr = len, cnt = 3 + n * 3; add(`xref\n0 ${cnt}\n0000000000 65535 f \n` + offs.slice(1, cnt).map(o => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${cnt} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`);
    return new Blob(parts, {type: "application/pdf"});
  }
  function jpegsOf(u8){ const s = new TextDecoder("latin1").decode(u8), out = [], re = /\/Subtype\s*\/Image\b([\s\S]{0,500}?)>>\s*stream\r?\n/g; let m;
    while ((m = re.exec(s))){ const d = m[1], len = +((/\/Length\s+(\d+)/.exec(d) || [])[1] || 0); if (!/DCTDecode/.test(d) || !len) continue; const at = m.index + m[0].length;
      out.push({w: +((/\/Width\s+(\d+)/.exec(d) || [])[1] || 0), h: +((/\/Height\s+(\d+)/.exec(d) || [])[1] || 0), bytes: u8.slice(at, at + len)}); re.lastIndex = at + len; }
    return out; }
  /* a letter's PDF and its pages as pictures, fetched once */
  const PC = new Map();
  function got(l){ if (!l.file_path) return Promise.reject(new Error("keine Datei")); let p = PC.get(l.file_path);
    if (!p){ p = (async () => { const {data, error} = await sb().storage.from("briefe").download(l.file_path); if (error) throw error;
        const u8 = new Uint8Array(await data.arrayBuffer()); return {pdf: data, pages: jpegsOf(u8).map(x => ({w: x.w, h: x.h, url: URL.createObjectURL(new Blob([x.bytes], {type: "image/jpeg"}))}))}; })();
      PC.set(l.file_path, p); p.catch(() => PC.delete(l.file_path)); }
    return p; }
  const fname = l => (l.title || "Brief").replace(/[\\/:*?"<>|]+/g, " ").trim() + (l.letter_date ? " " + l.letter_date : "") + ".pdf";
  const fileOf = l => got(l).then(x => new window.File([x.pdf], fname(l), {type: "application/pdf"}));
  function share(l, f){ if (!f) return say("Lädt noch …");
    if (navigator.canShare && navigator.canShare({files: [f]})) return navigator.share({files: [f], title: l.title}).catch(() => {});
    const u = URL.createObjectURL(f), a = document.createElement("a"); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  const loadImg = u => new Promise(ok => { const x = new Image(); x.onload = () => ok(x); x.onerror = () => ok(null); x.src = u; });
  /* previews: letters that were split have none yet, old ones were small; made from the first page of the PDF */
  let fixing = false;
  async function fixThumbs(){ if (fixing) return; fixing = true;
    try { for (const l of B.letters.filter(l => l.state === "done" && l.file_path && l.user_id === meId() && (!l.thumb || thumbW(l.thumb) < 330)).slice(0, 12)){
        const P = await got(l).then(x => x.pages).catch(() => null), im = P && P[0] && await loadImg(P[0].url); if (!im) continue;
        const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext("2d").drawImage(im, 0, 0);
        try { await B.patch(l.id, {thumb: jpeg(c, 560, .8)}); refresh(); } catch(e) {} }
    } finally { fixing = false; } }

  /* ---------- the scanner ---------- */
  const Scan = (() => {
    let ov = null, video = null, stream = null, raf = 0, timer = 0, cv = null, pages = [], last = null, still = 0, busy = false, auto = true, sent = 0, stay = false;
    const tip = () => { try { return localStorage.getItem("chessnat-brief-tip") !== "1"; } catch(e) { return true; } };
    function ui(){
      ov = document.createElement("div"); ov.className = "kc-ov-full bk-scan"; ov.setAttribute("data-notr", "");
      ov.innerHTML = `<video class="bk-vid" playsinline muted autoplay></video><canvas class="bk-draw"></canvas><div class="bk-flash"></div>
        <div class="bk-top"><button class="kc-x" data-x aria-label="Schließen">${svg(IC.x, 22)}</button><span class="bk-hint" id="bkhint">Kamera startet …</span><button class="bk-auto on" id="bkauto">Auto</button></div>
        <div class="bk-how" id="bkhow" ${tip() ? "" : "hidden"}><div class="bk-anim"><div class="bk-paper"><i></i><i></i><i></i><i></i><i></i></div><div class="bk-phone"><b></b><b></b><b></b><b></b></div></div>
          <b>Brief flach hinlegen</b><span>Alle vier Ecken ins Bild. Wird der Rahmen grün, mache ich das Foto selbst. Mehrere Briefe? Nach jedem „Nächster Brief“.</span><button class="btn go" id="bkgo">Los geht's</button></div>
        <button class="bk-next" id="bknext" hidden>${svg(IC.plus, 18, 2.6)}Nächster Brief</button>
        <div class="bk-bot"><button class="bk-side" id="bkgal">${svg(IC.img, 22)}<small>Galerie</small></button><button class="bk-shut" id="bkshut" aria-label="Foto"><i></i></button>
          <button class="bk-side bk-done" id="bkdone" hidden><span class="bk-stack" id="bkstack"></span><small>Fertig</small></button></div>`;
      document.body.appendChild(ov); video = ov.querySelector(".bk-vid");
      ov.querySelector("[data-x]").onclick = () => pages.length ? finish() : close();
      ov.querySelector("#bkgo").onclick = () => { ov.querySelector("#bkhow").hidden = true; try { localStorage.setItem("chessnat-brief-tip", "1"); } catch(e) {} };
      ov.querySelector("#bkauto").onclick = e => { auto = !auto; e.currentTarget.classList.toggle("on", auto); say(auto ? "Ich fotografiere selbst, sobald der Brief still liegt" : "Foto mit dem runden Knopf"); };
      ov.querySelector("#bkshut").onclick = () => shoot();
      ov.querySelector("#bkdone").onclick = () => finish();
      ov.querySelector("#bknext").onclick = () => next();
      ov.querySelector("#bkgal").onclick = () => gallery();
    }
    const hint = t => { const e = ov && ov.querySelector("#bkhint"); if (e) e.textContent = t; };
    const stack = () => { if (!ov) return; const b = ov.querySelector("#bkdone"); b.hidden = !pages.length && !sent; ov.querySelector("#bknext").hidden = !pages.length;
      ov.querySelector("#bkstack").innerHTML = pages.slice(-3).map((p, i, a) => `<img src="${p.thumb}" style="--i:${a.length - 1 - i}" alt="">`).join("") + (pages.length ? `<em>${pages.length}</em>` : sent ? `<span class="bk-sent">${svg(IC.check, 26, 3)}</span>` : ""); };
    /* opt.stay: started from somewhere else (the box in the calorie tracker): afterwards you stay there, the note comes on top */
    async function open(opt){ if (ov) return; pages = []; sent = 0; still = 0; last = null; busy = false; stay = !!(opt && opt.stay); ui();
      if (opt && opt.gallery){ ov.querySelector("#bkhow").hidden = true; ov.classList.add("nocam"); hint("Bilder aus der Galerie"); return gallery(true); }
      loadCv().then(w => { cv = w.cv; }).catch(() => {});
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("no camera");
        stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: "environment"}, width: {ideal: 3840}, height: {ideal: 2160}}});
        if (!ov){ stream.getTracks().forEach(t => t.stop()); return; }
        video.srcObject = stream; await video.play().catch(() => {}); hint("Brief ins Bild halten"); loop();
      } catch(e){ /* no permission or no camera in the window: the phone's own camera, the letter is cut out afterwards */
        hint("Foto mit der Handy-Kamera"); ov.classList.add("nocam"); }
    }
    function fit(){ const c = ov.querySelector(".bk-draw"), r = video.getBoundingClientRect(); if (c.width !== Math.round(r.width) || c.height !== Math.round(r.height)){ c.width = Math.round(r.width); c.height = Math.round(r.height); }
      const vw = video.videoWidth, vh = video.videoHeight, s = Math.max(r.width / vw, r.height / vh); return {c, s, dx: (r.width - vw * s) / 2, dy: (r.height - vh * s) / 2}; }
    function draw(q, ready){ const {c, s, dx, dy} = fit(), x = c.getContext("2d"); x.clearRect(0, 0, c.width, c.height); if (!q) return;
      x.beginPath(); q.forEach((p, i) => x[i ? "lineTo" : "moveTo"](p.x * s + dx, p.y * s + dy)); x.closePath();
      x.fillStyle = ready ? "rgba(127,178,74,.24)" : "rgba(255,255,255,.12)"; x.fill(); x.lineWidth = 4; x.strokeStyle = ready ? "#7FB24A" : "rgba(255,255,255,.85)"; x.lineJoin = "round"; x.stroke();
      q.forEach(p => { x.beginPath(); x.arc(p.x * s + dx, p.y * s + dy, 7, 0, 7); x.fillStyle = ready ? "#7FB24A" : "#fff"; x.fill(); }); }
    function loop(){ clearTimeout(timer); if (!ov || !video) return;
      timer = setTimeout(() => { raf = requestAnimationFrame(() => {
        if (!ov) return; if (cv && video.videoWidth && !busy && ov.querySelector("#bkhow").hidden){
          let q = null; try { q = findDoc(cv, video); } catch(e) {}
          if (q && last){ const mv = Math.max(...q.map((p, i) => Math.hypot(p.x - last[i].x, p.y - last[i].y))) / Math.max(video.videoWidth, video.videoHeight); still = mv < .018 ? still + 1 : 0;
            q = q.map((p, i) => ({x: last[i].x * .5 + p.x * .5, y: last[i].y * .5 + p.y * .5})); } else still = 0;
          last = q; const ready = !!q && still >= 4; draw(q, ready);
          hint(!q ? (pages.length ? "Nächste Seite ins Bild" : sent ? `Brief ${sent} ist unterwegs – der nächste ins Bild` : "Brief ins Bild halten") : ready ? (auto ? "Stillhalten …" : "Jetzt fotografieren") : "Gefunden – kurz stillhalten");
          if (auto && q && still >= 9) shoot();
        } loop(); }); }, 110); }
    function flash(){ const f = ov.querySelector(".bk-flash"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go"); haptic(20); try { if (typeof Sound !== "undefined") Sound.tap(); } catch(e) {} }
    /* each page: the JPEG for the PDF, a small picture for the stack, a sharper one as the letter's preview; the big canvas goes */
    function addPage(c){ const k = Math.min(1, 2000 / Math.max(c.width, c.height)); pages.push({url: jpeg(c, 2000, .84), w: Math.round(c.width * k), h: Math.round(c.height * k), thumb: jpeg(c, 260, .7), big: jpeg(c, 560, .8)}); c.width = c.height = 0; stack(); }
    async function shoot(){ if (busy || !ov) return; busy = true;
      try {
        if (ov.classList.contains("nocam")){ const f = await pick(false); if (f) await fromFiles(f); busy = false; return; }
        if (!video.videoWidth){ busy = false; return; }
        flash(); if (!cv) try { cv = (await loadCv()).cv; } catch(e) {}
        let q = last; if (cv) try { q = findDoc(cv, video, 900) || q; } catch(e) {}
        const c = cv ? warp(cv, video, q) : (() => { const o = document.createElement("canvas"); o.width = video.videoWidth; o.height = video.videoHeight; o.getContext("2d").drawImage(video, 0, 0); return whiten(o); })();
        addPage(c); still = -6; last = null; hint(`Seite ${pages.length} – nächste Seite, nächster Brief oder Fertig`);
      } catch(e){ say("Foto ging nicht: " + (e.message || e)); }
      setTimeout(() => { busy = false; }, 700);
    }
    const pick = (gal) => new Promise(ok => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; if (gal) i.multiple = true; else i.setAttribute("capture", "environment");
      i.style.cssText = "position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0"; i.id = "bkfile"; document.body.appendChild(i); let fin = false;
      const end = v => { if (fin) return; fin = true; i.remove(); ok(v); }; i.onchange = () => end(i.files && i.files.length ? [...i.files] : null); i.addEventListener("cancel", () => end(null)); i.click(); });
    async function fromFiles(files){ hint("Ich schneide den Brief aus …"); if (!cv) try { cv = (await loadCv()).cv; } catch(e) {}
      for (const f of files){ const u = URL.createObjectURL(f), im = await loadImg(u); if (!im) continue;
        let q = null; if (cv) try { q = findDoc(cv, im, 900); } catch(e) {} addPage(cv ? warp(cv, im, q) : warpless(im)); URL.revokeObjectURL(u); }
      hint(pages.length ? `${nPages(pages.length)} – weitere, nächster Brief oder Fertig` : "Kein Bild"); }
    const warpless = im => { const k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight)), o = document.createElement("canvas"); o.width = Math.round(im.naturalWidth * k); o.height = Math.round(im.naturalHeight * k); o.getContext("2d").drawImage(im, 0, 0, o.width, o.height); return whiten(o); };
    async function gallery(first){ const f = await pick(true); if (!f){ if (first && !pages.length) close(); return; } await fromFiles(f); if (first && pages.length) finish(); }
    function stop(){ clearTimeout(timer); cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }
    function close(){ stop(); if (ov){ ov.remove(); ov = null; } pages = []; }
    /* this letter is done, the camera stays on for the next one; the stack flies off, it is read in the background */
    async function next(){ if (!pages.length || !ov) return; const P = pages; pages = []; const st = ov.querySelector("#bkstack"); st.classList.add("fly"); haptic([10, 20]);
      await Q.add(P); sent++; setTimeout(() => { if (!ov) return; st.classList.remove("fly"); stack(); }, 450); still = -6; last = null;
      hint(`Brief ${sent} ist unterwegs – der nächste`); }
    async function finish(){ const P = pages; pages = []; const n = sent + (P.length ? 1 : 0); stop(); if (ov){ ov.remove(); ov = null; }
      if (P.length) await Q.add(P);
      if (n){ if (!stay && App.route !== "brief") App.go("brief"); say(n === 1 ? "Ich lese den Brief im Hintergrund und sage Bescheid" : `Ich lese die ${n} Briefe im Hintergrund und sage Bescheid`, 3200); } }
    return {open, close, preload(){ loadCv().catch(() => {}); }, open_(){ return !!ov; }};
  })();

  /* friends by the name on the letter ("Max Mustermann" ↔ the friend "Max") */
  function friends(){ try { const me = Social.me; return Social.data.friends.filter(r => r.status === "accepted").map(r => r.a === me ? r.b : r.a).map(id => ({id, name: (Social.P(id) || {}).name || "Freund"})); } catch(e) { return []; } }
  function friendNamed(n){ const w = String(n).toLowerCase().split(/[\s,.-]+/).filter(x => x.length > 2); if (!w.length) return null;
    const meName = myName().toLowerCase(); if (meName && w.some(x => meName.split(/\s+/).includes(x))) return null;
    return friends().find(f => f.name.toLowerCase().split(/\s+/).some(x => x.length > 2 && w.includes(x))) || null; }
  async function give(id, to, ok){ try { const {data, error} = await sb().rpc("mail_give", {p_id: id, p_to: to}); if (error) throw error; if (data !== "ok") throw new Error(data);
      B.letters = B.letters.filter(l => l.id !== id); say("Weitergegeben"); if (ok) ok(); refresh(); } catch(e) { say("Ging nicht: " + (e.message || e)); } }

  /* ---------- reading a letter: all its pages, zoom with two fingers or a double tap, share as PDF ---------- */
  async function viewer(l){
    const ov = document.createElement("div"); ov.className = "bk-view"; ov.setAttribute("data-notr", "");
    ov.innerHTML = `<div class="bk-vt"><button class="kc-x" data-x aria-label="Schließen">${svg(IC.x, 22)}</button><b>${h(l.title)}</b><button class="kc-x" id="bkvs" aria-label="Teilen">${svg(IC.share, 20)}</button></div>
      <div class="bk-vsc" id="bkvsc"><div class="bk-vpg" id="bkvpg">${l.thumb ? `<img src="${l.thumb}" alt="" class="ph">` : ""}<div class="kc-think"><i></i><i></i><i></i></div></div></div><div class="bk-vn" id="bkvn"></div>`;
    document.body.appendChild(ov); document.documentElement.classList.add("kc-sopen");
    const sc = ov.querySelector("#bkvsc"), pg = ov.querySelector("#bkvpg"), nEl = ov.querySelector("#bkvn"); let z = 1, f = null, P = [];
    ov.querySelector("[data-x]").onclick = () => { ov.remove(); if (!document.querySelector(".kc-sov,.bk-view")) document.documentElement.classList.remove("kc-sopen"); };
    ov.querySelector("#bkvs").onclick = () => share(l, f);
    try { P = (await got(l)).pages; f = await fileOf(l); } catch(e){ pg.innerHTML = `<p class="bk-verr">Öffnen ging nicht: ${h(e.message || e)}</p>`; return; }
    if (!ov.isConnected) return;
    pg.innerHTML = P.map((p, i) => `<img src="${p.url}" alt="Seite ${i + 1}" style="aspect-ratio:${p.w || 1} / ${p.h || 1.41}" data-pg="${i}">`).join("");
    /* the page that fills most of the screen */
    const count = () => { const top = sc.scrollTop, bot = top + sc.clientHeight; let k = 0, best = -1;
      pg.querySelectorAll("img").forEach((im, i) => { const v = Math.min(bot, im.offsetTop + im.offsetHeight) - Math.max(top, im.offsetTop); if (v > best + 1){ best = v; k = i; } });
      nEl.textContent = P.length > 1 ? `Seite ${k + 1} von ${P.length}` : ""; };
    sc.addEventListener("scroll", count, {passive: true}); count();
    const setZ = (nz, cx, cy) => { nz = Math.max(1, Math.min(4, nz)); const r = sc.getBoundingClientRect(), x = sc.scrollLeft + cx - r.left, y = sc.scrollTop + cy - r.top, k = nz / z; z = nz;
      pg.style.width = (z * 100) + "%"; sc.scrollLeft = x * k - (cx - r.left); sc.scrollTop = y * k - (cy - r.top); };
    let t0 = null, tap = 0, touched = 0;
    const D = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    sc.addEventListener("touchstart", e => { touched = Date.now(); if (e.touches.length === 2) t0 = {d: D(e), z}; }, {passive: true});
    sc.addEventListener("touchmove", e => { if (e.touches.length === 2 && t0){ e.preventDefault(); setZ(t0.z * D(e) / t0.d, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2); } }, {passive: false});
    sc.addEventListener("touchend", e => { if (e.touches.length) return; if (t0){ t0 = null; tap = 0; return; } const p = e.changedTouches[0], now = Date.now();
      if (now - tap < 300){ tap = 0; e.preventDefault(); setZ(z > 1.2 ? 1 : 2.5, p.clientX, p.clientY); } else tap = now; });
    sc.addEventListener("dblclick", e => { if (Date.now() - touched > 800) setZ(z > 1.2 ? 1 : 2.5, e.clientX, e.clientY); });
  }

  /* ---------- one letter ---------- */
  async function sheet(id){
    const l = B.letters.find(x => x.id === id); if (!l) return say("Brief nicht gefunden");
    if (l.state && l.state !== "done") return waitSheet(l);
    const due = l.due_date, ai = l.ai || {}, friend = l.recipient ? friendNamed(l.recipient) : null; let F = null;
    const S = detailSheet(`<div class="bk-sheet" data-notr>
      <button class="bk-big" id="bkpdf"><img id="bkbig" src="${l.thumb || ""}" alt=""><span>${svg(IC.doc, 18)} ${nPages(l.pages || 1)} · ansehen</span></button>
      <div class="bk-st">${tile(KIND_I[l.kind] || "brief", 38)}<span>${h(l.title)}</span></div>
      <div class="bk-meta">${h(l.sender || "")}${l.recipient ? " → " + h(l.recipient) : ""}</div>
      <div class="bk-dates"><span>Brief vom <b>${l.letter_date ? dShort(l.letter_date) : "–"}</b></span><span>fotografiert <b>${dShort(l.created_at)}</b></span>${l.kind ? `<span>${h(l.kind)}</span>` : ""}</div>
      ${due || l.amount != null ? `<div class="bk-task ${l.task_done ? "done" : ""}"><b>${h(l.action || (l.amount != null ? money(l.amount, l.currency) + " zahlen" : "Frist"))}</b><span>${l.amount != null ? money(l.amount, l.currency) : ""}${due ? (l.amount != null ? " · " : "") + "bis " + dShort(due) + (l.task_done ? "" : " · " + dueTxt(due)) : ""}</span>
        ${l.iban ? `<button class="bk-copy" data-copy="${h(l.iban)}">IBAN ${h(l.iban)} ${svg(IC.copy, 14)}</button>` : ""}${l.reference ? `<button class="bk-copy" data-copy="${h(l.reference)}">Nr. ${h(l.reference)} ${svg(IC.copy, 14)}</button>` : ""}
        <button class="btn ${l.task_done ? "" : "go"}" id="bkdone2">${l.task_done ? "Wieder offen" : "Erledigt"}</button></div>` : ""}
      ${ai.question && ai.options && ai.options.length ? `<div class="bk-q"><b>${h(ai.question)}</b><div class="bk-chips">${ai.options.map(o => `<button class="chip" data-qf="${h(o)}">${h(o)}</button>`).join("")}</div></div>` : ""}
      ${friend ? `<div class="bk-q"><b>Der Brief ist an ${h(l.recipient)}. ${h(friend.name)} geben?</b><div class="bk-chips"><button class="chip on" data-give1="${friend.id}">Ja, an ${h(friend.name)}</button></div></div>` : ""}
      ${l.summary ? `<p class="bk-sum">${h(l.summary)}</p>` : ""}
      <div class="bk-row"><span>Ordner</span><button class="chip bk-fchip" id="bkfold">${tile(B.folderIcon(l.folder), 24)}${h(l.folder.replace("/", " › "))}</button></div>
      ${l.labels && l.labels.length ? `<div class="bk-labels">${l.labels.map(x => `<button data-lab="${h(x)}">${h(x)}</button>`).join("")}</div>` : ""}
      <details class="bk-text" id="bktxt"><summary>Ganzer Text</summary><div class="muted">lädt …</div></details>
      <div class="bk-acts"><button class="btn" id="bkshare">${svg(IC.share, 18)} Teilen</button>${typeof Social !== "undefined" ? `<button class="btn" id="bkgive">${svg(IC.give, 18)} Weitergeben</button>` : ""}<button class="btn" id="bkre">${svg(IC.again, 18)} Neu lesen</button><button class="btn" id="bkdel">${svg(IC.trash, 18)} Löschen</button></div></div>`);
    const el = S.el;
    /* the sharp first page instead of the small preview, and the PDF ready for sharing (sharing needs the tap itself, no waiting) */
    got(l).then(x => { const im = el.querySelector("#bkbig"); if (im && x.pages[0]) im.src = x.pages[0].url; }).catch(() => {});
    fileOf(l).then(f => { F = f; }).catch(() => {});
    el.querySelector("#bkpdf").onclick = () => viewer(l);
    el.querySelector("#bkshare").onclick = async () => { if (F) return share(l, F); try { share(l, await fileOf(l)); } catch(e) { say("Teilen ging nicht: " + (e.message || e)); } };
    el.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy.replace(/\s+/g, b.dataset.copy.startsWith("DE") ? "" : " ")).then(() => say("Kopiert")); });
    const dn = el.querySelector("#bkdone2"); if (dn) dn.onclick = async () => { try { await B.patch(l.id, {task_done: !l.task_done}); haptic(15); S.close(); refresh(); say(l.task_done ? "Erledigt" : "Wieder offen"); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    el.querySelector("#bkfold").onclick = () => folderPick(l, () => { S.close(); refresh(); });
    el.querySelectorAll("[data-qf]").forEach(b => b.onclick = async () => { try { await B.addFolder(b.dataset.qf); await B.patch(l.id, {folder: b.dataset.qf, ai: Object.assign({}, ai, {question: "", options: []})}); say("In " + b.dataset.qf); S.close(); refresh(); } catch(e) { say("Ging nicht: " + (e.message || e)); } });
    el.querySelectorAll("[data-give1]").forEach(b => b.onclick = () => give(l.id, b.dataset.give1, () => S.close()));
    el.querySelectorAll("[data-lab]").forEach(b => b.onclick = () => { S.close(); V.tab = "labels"; V.label = b.dataset.lab; refresh(); });
    el.querySelector("#bktxt").addEventListener("toggle", async e => { if (!e.target.open || e.target.dataset.l) return; e.target.dataset.l = 1;
      const {data} = await sb().from("mail_letters").select("body").eq("id", l.id).maybeSingle(); e.target.querySelector("div").textContent = (data && data.body) || "Kein Text gelesen."; });
    const gv = el.querySelector("#bkgive"); if (gv) gv.onclick = () => { const fr = friends(); if (!fr.length) return say("Erst Freunde hinzufügen, dann kannst du Briefe weitergeben");
      const s2 = detailSheet(`<h3 style="margin-top:0">Wem gehört der Brief?</h3><p class="muted">Er verschwindet bei dir und liegt dann in seinem Briefkasten.</p><div class="bk-chips">${fr.map(f => `<button class="chip" data-g="${f.id}">${h(f.name)}</button>`).join("")}</div>`);
      s2.el.querySelectorAll("[data-g]").forEach(b => b.onclick = () => give(l.id, b.dataset.g, () => { s2.close(); S.close(); })); };
    el.querySelector("#bkre").onclick = async () => { try { await B.patch(l.id, {state: "queued"}); delete B.fired[l.id]; read(l.id); S.close(); say("Ich lese ihn nochmal und sage Bescheid"); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    wireDel(el.querySelector("#bkdel"), l, () => S.close());
  }
  /* a letter that is still being read, or could not be read */
  function waitSheet(l){ const bad = l.state === "failed", err = l.ai && l.ai.error;
    const S = detailSheet(`<div class="bk-sheet" data-notr>
      <button class="bk-big" id="bkpdf"><img src="${l.thumb || ""}" alt=""><span>${svg(IC.doc, 18)} ${nPages(l.pages || 1)} · ansehen</span></button>
      <div class="bk-st">${bad ? tile("warnung", 38) : `<span class="bk-spin big"></span>`}<span>${bad ? "Nicht gelesen" : "Wird gelesen …"}</span></div>
      <p class="bk-sum">${bad ? `Der Brief ist gespeichert, aber das Lesen ging nicht${err ? ` (${h(String(err).slice(0, 90))})` : ""}.` : "Ich lese den Brief gerade und sage Bescheid, sobald er abgelegt ist. Du kannst die App solange schließen."}</p>
      <div class="bk-acts">${bad ? `<button class="btn go" id="bkre">${svg(IC.again, 18)} Nochmal lesen</button>` : ""}<button class="btn" id="bkdel">${svg(IC.trash, 18)} Löschen</button></div></div>`);
    S.el.querySelector("#bkpdf").onclick = () => viewer(l);
    const re = S.el.querySelector("#bkre"); if (re) re.onclick = async () => { try { await B.patch(l.id, {state: "queued"}); delete B.fired[l.id]; read(l.id); S.close(); refresh(); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    wireDel(S.el.querySelector("#bkdel"), l, () => S.close()); }
  function wireDel(del, l, done){ del.onclick = async () => { if (!del.dataset.armed){ del.dataset.armed = 1; del.innerHTML = "Wirklich löschen?"; del.classList.add("bad"); return; }
    try { const c = sb(); const {error} = await c.from("mail_letters").delete().eq("id", l.id); if (error) throw error; if (l.file_path) await c.storage.from("briefe").remove([l.file_path]).catch(() => {});
      B.letters = B.letters.filter(x => x.id !== l.id); done(); refresh(); say("Gelöscht"); } catch(e) { say("Ging nicht: " + (e.message || e)); } }; }
  function folderPick(l, ok){ const all = [...new Set(B.folders.map(f => f.path).concat(B.done().map(x => x.folder)))].sort();
    const s = detailSheet(`<h3 style="margin-top:0">In welchen Ordner?</h3><div class="bk-flist">${all.map(p => `<button data-p="${h(p)}" class="${p === l.folder ? "on" : ""}">${tile(B.folderIcon(p), 30)}<span>${h(p.replace("/", " › "))}</span></button>`).join("")}</div>
      <form class="bk-newf" id="bknf"><input id="bknfi" placeholder="Neuer Ordner, z. B. Versicherungen/Auto" maxlength="90" autocomplete="off" enterkeyhint="done"><button class="btn go">Anlegen</button></form>`);
    const set = async p => { try { await B.addFolder(p); await B.patch(l.id, {folder: p}); s.close(); say("In " + p); ok && ok(); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    s.el.querySelectorAll("[data-p]").forEach(b => b.onclick = () => set(b.dataset.p));
    s.el.querySelector("#bknf").onsubmit = e => { e.preventDefault(); const v = s.el.querySelector("#bknfi").value.split("/").map(x => x.trim()).filter(Boolean).slice(0, 2).join("/"); if (v) set(v); }; }

  /* ---------- the tab ---------- */
  const V = {tab: "new", label: null, open: {}, q: "", ans: null};
  let root = null;
  function refresh(){ if (root && root.isConnected) draw(); }
  const row = l => { const d = l.due_date && !l.task_done ? daysTo(l.due_date) : null;
    return `<button class="bk-li" data-id="${l.id}"><span class="bk-th">${l.thumb ? `<img src="${l.thumb}" alt="" loading="lazy">` : svg(IC.doc, 22)}</span><span class="bk-lt"><b>${h(l.title)}</b><small>${h([l.sender, l.letter_date ? dShort(l.letter_date) : dShort(l.created_at)].filter(Boolean).join(" · "))}</small></span>
      ${d != null ? `<span class="bk-due ${d < 0 ? "late" : d <= 2 ? "soon" : ""}">${d < 0 ? "überfällig" : d === 0 ? "heute" : d + " T"}</span>` : tile(KIND_I[l.kind] || "brief", 32)}</button>`; };
  /* on its way: still on the phone, being read, or could not be read */
  function waiting(){ const J = B.jobs, P = B.pending(), X = B.failed(); if (!J.length && !P.length && !X.length) return "";
    const pr = (th, t, s, id, end, cls) => `<button class="bk-li bk-pl ${cls || ""}" ${id ? `data-id="${id}"` : "disabled"}><span class="bk-th">${th ? `<img src="${th}" alt="">` : svg(IC.doc, 22)}</span><span class="bk-lt"><b>${t}</b><small>${s}</small></span>${end}</button>`;
    return `<div class="bk-pend">${J.map(j => pr(j.thumb, j.err ? "Wartet auf Netz" : "Wird hochgeladen …", nPages(j.pages) + (j.err ? " · geht weiter, sobald es klappt" : ""), "", `<span class="bk-spin"></span>`)).join("")}
      ${P.map(l => pr(l.thumb, l.title && l.title !== "Neuer Brief" ? h(l.title) : "Wird gelesen …", nPages(l.pages || 1) + " · " + (l.title && l.title !== "Neuer Brief" ? "wird neu gelesen" : "ich sage Bescheid"), l.id, `<span class="bk-spin"></span>`)).join("")}
      ${X.map(l => pr(l.thumb, "Nicht gelesen", "Gespeichert · tippen, um es nochmal zu versuchen", l.id, tile("warnung", 32), "bad")).join("")}</div>`; }
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const hits = q => { const w = norm(q).split(/\s+/).filter(Boolean); if (!w.length) return []; return B.done().filter(l => { const t = norm([l.title, l.sender, l.recipient, l.kind, l.folder, l.summary, l.reference, (l.labels || []).join(" "), l.letter_date, dShort(l.letter_date)].join(" ")); return w.every(x => t.includes(x)); }); };
  function list(L){ return L.length ? `<div class="bk-list">${L.map(row).join("")}</div>` : `<p class="muted bk-empty">Noch nichts hier.</p>`; }
  function body(){
    const L = B.done();
    if (V.q){ const H = hits(V.q).filter(l => !(V.ans && V.ans.ids && V.ans.ids.includes(l.id))); return `${V.ans ? `<div class="bk-ans">${V.ans === 1 ? `<div class="kc-think"><i></i><i></i><i></i></div>` : `<p>${h(V.ans.answer)}</p>${list(V.ans.ids.map(i => L.find(l => l.id === i)).filter(Boolean))}`}</div>` : `<p class="muted bk-hint2">Enter: ich suche nach Bedeutung und antworte.</p>`}
      ${H.length ? `<div class="bk-sh">Treffer mit diesen Wörtern</div>${list(H)}` : ""}`; }
    const W = waiting();
    if (!L.length) return W || `<div class="bk-first"><div class="bk-anim sm"><div class="bk-paper"><i></i><i></i><i></i><i></i><i></i></div><div class="bk-phone"><b></b><b></b><b></b><b></b></div></div><b>Dein Briefkasten ist leer</b><span>Brief bekommen? Foto machen, fertig. Ich lese ihn, lege ihn ab und erinnere dich an Fristen.</span></div>`;
    if (V.tab === "folders"){ const tops = {}; L.forEach(l => { const [a, b] = l.folder.split("/"); (tops[a] = tops[a] || {n: 0, subs: {}, own: []}).n++; if (b) (tops[a].subs[b] = tops[a].subs[b] || []).push(l); else tops[a].own.push(l); });
      return W + `<div class="bk-tree">${Object.keys(tops).sort().map(a => { const t = tops[a], op = V.open[a];
        return `<div class="bk-f ${op ? "open" : ""}"><button class="bk-fh" data-fo="${h(a)}">${tile(B.folderIcon(a), 36)}<b>${h(a)}</b><em>${t.n}</em></button>${op ? `<div class="bk-fb">${Object.keys(t.subs).sort().map(b => { const k = a + "/" + b, o2 = V.open[k];
          return `<div class="bk-f sub ${o2 ? "open" : ""}"><button class="bk-fh" data-fo="${h(k)}">${tile(B.folderIcon(k), 30)}<b>${h(b)}</b><em>${t.subs[b].length}</em></button>${o2 ? list(t.subs[b]) : ""}</div>`; }).join("")}${t.own.length ? list(t.own) : ""}</div>` : ""}</div>`; }).join("")}</div>`; }
    if (V.tab === "labels"){ const C = {}; L.forEach(l => (l.labels || []).concat(l.kind ? [l.kind] : []).forEach(x => { C[x] = (C[x] || 0) + 1; }));
      const keys = Object.keys(C).sort((a, b) => C[b] - C[a] || a.localeCompare(b)), sel = V.label;
      return W + `<div class="bk-cloud">${keys.slice(0, 80).map(k => `<button class="chip ${sel === k ? "on" : ""}" data-lb="${h(k)}">${h(k)} <small>${C[k]}</small></button>`).join("")}</div>${sel ? list(L.filter(l => (l.labels || []).includes(sel) || l.kind === sel)) : ""}`; }
    /* by time: grouped by the month it came (newest first) */
    const G = []; L.forEach(l => { const d = new Date(l.created_at), k = MON[d.getMonth()] + " " + d.getFullYear(); let g = G.find(x => x.k === k); if (!g) G.push(g = {k, L: []}); g.L.push(l); });
    return W + G.map(g => `<div class="bk-sh">${g.k}</div>${list(g.L)}`).join("");
  }
  function draw(){
    if (!root) return; const O = B.open(), q = V.q, n = B.done().length;
    root.innerHTML = `<div class="page bk-page" data-notr>
      <div class="bk-head"><h1 class="h-title">Briefkasten</h1><span class="muted">${n ? n + " " + (n === 1 ? "Brief" : "Briefe") : ""}</span></div>
      <div class="bk-cta"><button class="bk-scanb" id="bkscan">${svg(IC.cam, 30)}<span><b>Brief scannen</b><small>Foto machen, ich mache den Rest</small></span></button><button class="bk-galb" id="bkgal2">${svg(IC.img, 22)}<small>Galerie</small></button></div>
      <form class="bk-search" id="bkf">${svg(IC.search, 18)}<input id="bkq" type="search" placeholder="Frag deinen Briefkasten …" value="${h(q)}" autocomplete="off" enterkeyhint="search">${q ? `<button type="button" class="bk-clr" id="bkclr">${svg(IC.x, 16)}</button>` : ""}</form>
      ${!q && O.length ? `<div class="bk-todo"><div class="bk-sh">Zu erledigen</div>${O.slice(0, 5).map(l => { const d = daysTo(l.due_date); return `<div class="bk-ti ${d < 0 ? "late" : d <= 2 ? "soon" : ""}"><button class="bk-tick" data-tick="${l.id}" aria-label="Erledigt"></button><button class="bk-tt" data-id="${l.id}"><b>${h(l.action || l.title)}</b><small>${h([l.sender, l.amount != null ? money(l.amount, l.currency) : "", dShort(l.due_date)].filter(Boolean).join(" · "))} · ${dueTxt(l.due_date)}</small></button></div>`; }).join("")}</div>` : ""}
      ${!q && n ? `<div class="bk-tabs">${[["new", "Zeitlich"], ["folders", "Ordner"], ["labels", "Labels"]].map(([k, t]) => `<button class="${V.tab === k ? "on" : ""}" data-tb="${k}">${t}</button>`).join("")}</div>` : ""}
      <div id="bkbody">${B.loaded ? body() : `<div class="kc-think" style="margin:30px auto"><i></i><i></i><i></i></div>`}</div></div>`;
    wire();
  }
  function wire(){
    root.querySelector("#bkscan").onclick = () => Scan.open({});
    root.querySelector("#bkgal2").onclick = () => Scan.open({gallery: true});
    const qi = root.querySelector("#bkq");
    qi.oninput = () => { V.q = qi.value.trim(); V.ans = null; const b = root.querySelector("#bkbody"); b.innerHTML = body(); wireBody(); };
    root.querySelector("#bkf").onsubmit = async e => { e.preventDefault(); const q = qi.value.trim(); if (q.length < 2) return; qi.blur(); V.q = q; V.ans = 1; draw();
      try { const r = await fetch("/api/brief", {method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token()}, body: JSON.stringify({mode: "ask", q, also: hits(q).slice(0, 4).map(l => l.id)})});
        const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); if (V.q === q){ V.ans = j; draw(); } } catch(err){ if (V.q === q){ V.ans = {answer: "Die Suche nach Bedeutung ging gerade nicht. Unten stehen die Treffer mit deinen Wörtern.", ids: []}; draw(); } } };
    const cl = root.querySelector("#bkclr"); if (cl) cl.onclick = () => { V.q = ""; V.ans = null; draw(); };
    root.querySelectorAll("[data-tb]").forEach(b => b.onclick = () => { V.tab = b.dataset.tb; draw(); });
    root.querySelectorAll("[data-tick]").forEach(b => b.onclick = async () => { b.classList.add("on"); haptic(15); try { await B.patch(b.dataset.tick, {task_done: true}); setTimeout(refresh, 350); say("Erledigt"); } catch(e) { b.classList.remove("on"); say("Ging nicht: " + (e.message || e)); } });
    wireBody();
  }
  function wireBody(){
    root.querySelectorAll("[data-id]").forEach(b => b.onclick = () => sheet(b.dataset.id));
    root.querySelectorAll("[data-fo]").forEach(b => b.onclick = () => { V.open[b.dataset.fo] = !V.open[b.dataset.fo]; draw(); });
    root.querySelectorAll("[data-lb]").forEach(b => b.onclick = () => { V.label = V.label === b.dataset.lb ? null : b.dataset.lb; draw(); });
  }
  if (typeof Views !== "undefined"){
    Views.brief = {
      async mount(main, arg){ root = main; if (!meId()){ main.innerHTML = `<div class="page"><h1 class="h-title">Briefkasten</h1><p class="muted">Bitte erst anmelden.</p></div>`; return; }
        draw(); Scan.preload();
        try { await B.load(); B.loadedAt = Date.now(); } catch(e){ say("Laden ging nicht: " + (e.message || e)); }
        draw(); B.sync(); if (arg && arg.id) sheet(arg.id); },
      unmount(){ root = null; }
    };
  }
  if (typeof TAB_OF !== "undefined") TAB_OF.brief = "brief";
  /* after signing in: may this person use the mailbox? (the tab replaces the Tippspiel tab, Tippspiel moves to More) */
  const boot = () => { if (!meId()) return setTimeout(boot, 3000); B.check(); };
  setTimeout(boot, 1500);
  let back = 0; document.addEventListener("visibilitychange", () => { if (document.hidden || !meId() || Date.now() - back < 20000) return; back = Date.now(); if (B.on()) B.sync(); else Q.pump(); });
  B.Scan = Scan; B.Q = Q; B._t = {pdf, findDoc, warp, enhance, whiten, hits, loadCv, jpegsOf, thumbW, viewer, read, sheet};

  const css = document.createElement("style");
  css.textContent = `
.bk-page{max-width:640px}.bk-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.bk-ic{display:inline-grid;place-items:center;flex:none;width:var(--s,36px);height:var(--s,36px);border-radius:calc(var(--s,36px) * .3);background:color-mix(in srgb,var(--c) 18%,transparent);color:var(--c)}
.bk-cta{display:flex;gap:10px;margin:12px 0}.bk-scanb{flex:1;display:flex;align-items:center;gap:14px;padding:18px;border:0;border-radius:22px;background:var(--go);color:#fff;box-shadow:inset 0 -5px 0 rgba(0,0,0,.18);cursor:pointer;text-align:left;font:inherit}
.bk-scanb b{display:block;font:900 20px var(--display)}.bk-scanb small{display:block;opacity:.85;font-weight:700;font-size:13px}.bk-scanb:active{transform:translateY(2px)}
.bk-galb{flex:none;width:76px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:22px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);cursor:pointer}.bk-galb small{font:800 11px var(--body);color:var(--muted)}
.bk-search{display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:16px;border:2px solid var(--line);background:var(--panel-2);color:var(--muted)}.bk-search input{flex:1;min-width:0;border:0;background:none;color:var(--fg);font:700 16px var(--body);padding:13px 0;outline:none}
.bk-clr{border:0;background:none;color:var(--muted);padding:6px;cursor:pointer}
.bk-sh{font:800 12px var(--body);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:16px 0 6px}
.bk-todo .bk-ti{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:14px;background:var(--panel-2);margin-bottom:6px;border-left:4px solid var(--line)}.bk-ti.soon{border-left-color:var(--warn,#E9B64A)}.bk-ti.late{border-left-color:var(--bad,#E2523E)}
.bk-tick{flex:none;width:26px;height:26px;border-radius:50%;border:2.5px solid var(--muted);background:none;cursor:pointer;transition:.2s}.bk-tick.on{background:var(--go);border-color:var(--go)}
.bk-tt{flex:1;min-width:0;text-align:left;border:0;background:none;color:var(--fg);cursor:pointer;font:inherit;padding:0}.bk-tt b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bk-tt small{color:var(--muted);font-size:12.5px}
.bk-tabs{display:flex;gap:6px;margin:16px 0 4px;background:var(--panel-2);padding:4px;border-radius:14px}.bk-tabs button{flex:1;border:0;background:none;color:var(--muted);font:800 14px var(--body);padding:9px;border-radius:10px;cursor:pointer}.bk-tabs button.on{background:var(--panel);color:var(--fg);box-shadow:0 1px 3px rgba(0,0,0,.2)}
.bk-list{display:flex;flex-direction:column;gap:6px}.bk-li{display:flex;align-items:center;gap:12px;padding:8px 10px 8px 8px;border-radius:14px;border:0;background:var(--panel-2);color:var(--fg);text-align:left;cursor:pointer;font:inherit;width:100%}
.bk-th{flex:none;width:44px;height:56px;border-radius:8px;overflow:hidden;background:#fff;display:grid;place-items:center;color:#999;box-shadow:0 1px 4px rgba(0,0,0,.25)}.bk-th img{width:100%;height:100%;object-fit:cover;object-position:top}
.bk-lt{flex:1;min-width:0}.bk-lt b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bk-lt small{color:var(--muted);font-size:12.5px}
.bk-due{flex:none;font:800 12px var(--body);padding:4px 8px;border-radius:999px;background:var(--panel);color:var(--muted)}.bk-due.soon{background:var(--warn,#E9B64A);color:#000}.bk-due.late{background:var(--bad,#E2523E);color:#fff}
.bk-pend{display:flex;flex-direction:column;gap:6px;margin:14px 0 4px}.bk-pl[disabled]{cursor:default;opacity:1;color:var(--fg)}.bk-pl.bad b{color:var(--bad,#E2523E)}
.bk-spin{flex:none;width:22px;height:22px;margin-right:5px;border-radius:50%;border:3px solid color-mix(in srgb,var(--go) 25%,transparent);border-top-color:var(--go);animation:bkSpin .9s linear infinite}.bk-spin.big{width:30px;height:30px;margin:4px}@keyframes bkSpin{to{transform:rotate(360deg)}}
.bk-empty{text-align:center;padding:20px}.bk-hint2{font-size:13px;margin:10px 2px}
.bk-ans{margin:12px 0;padding:14px;border-radius:16px;background:color-mix(in srgb,var(--go) 12%,var(--panel-2))}.bk-ans p{margin:0 0 10px;font-weight:700;line-height:1.45}
.bk-tree .bk-f{margin-bottom:6px}.bk-fh{display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px 10px 10px;border-radius:14px;border:0;background:var(--panel-2);color:var(--fg);font:inherit;cursor:pointer;text-align:left}
.bk-fh b{flex:1}.bk-fh em{font-style:normal;font-weight:800;color:var(--muted)}.bk-fb{padding:6px 0 0 18px}.bk-f.sub .bk-fh{background:var(--panel);padding:8px 10px}
.bk-cloud{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.bk-cloud small{opacity:.6}
.bk-first{text-align:center;padding:26px 10px;display:flex;flex-direction:column;align-items:center;gap:8px}.bk-first b{font:900 20px var(--display)}.bk-first span{color:var(--muted);max-width:340px}
/* "Neuer Brief erfasst", from the top */
.bk-note{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 10px);transform:translateX(-50%);z-index:260;display:flex;align-items:center;gap:12px;width:min(92vw,440px);padding:10px 16px 10px 10px;border:0;border-radius:20px;background:var(--panel-3,#3D3A35);color:var(--fg,#F4F2EE);box-shadow:0 12px 34px rgba(0,0,0,.5);text-align:left;font:inherit;cursor:pointer;animation:bkNote .4s cubic-bezier(.2,1.3,.4,1)}
.bk-note>span:last-child{min-width:0;flex:1}.bk-note b{display:block;font:900 15.5px var(--body)}.bk-note small{display:block;color:var(--muted,#BAB5AC);font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bk-note.out{opacity:0;transform:translate(-50%,-40px);transition:.3s}@keyframes bkNote{from{transform:translate(-50%,-90px);opacity:0}}
/* the little film: a phone moves over a letter, the corners turn green, flash */
.bk-anim{position:relative;width:180px;height:150px;margin:0 auto 6px}.bk-anim.sm{transform:scale(.8)}
.bk-paper{position:absolute;left:42px;top:22px;width:96px;height:122px;background:#fff;border-radius:4px;box-shadow:0 6px 18px rgba(0,0,0,.35);padding:14px 12px;display:flex;flex-direction:column;gap:7px;transform:rotate(-6deg);animation:bkPaper 3.2s ease-in-out infinite}
.bk-paper i{display:block;height:5px;border-radius:3px;background:#d8d8d8}.bk-paper i:first-child{width:50%;background:#bdbdbd}.bk-paper i:nth-child(3){width:80%}.bk-paper i:last-child{width:60%}
.bk-phone{position:absolute;left:28px;top:4px;width:124px;height:150px;border-radius:20px;border:4px solid rgba(255,255,255,.9);animation:bkPhone 3.2s ease-in-out infinite}
.bk-phone b{position:absolute;width:18px;height:18px;border:4px solid rgba(255,255,255,.9);animation:bkCorner 3.2s infinite}.bk-phone b:nth-child(1){left:10px;top:12px;border-right:0;border-bottom:0}.bk-phone b:nth-child(2){right:10px;top:12px;border-left:0;border-bottom:0}.bk-phone b:nth-child(3){right:10px;bottom:12px;border-left:0;border-top:0}.bk-phone b:nth-child(4){left:10px;bottom:12px;border-right:0;border-top:0}
@keyframes bkPhone{0%{transform:translate(40px,-14px) rotate(8deg);opacity:0}20%{opacity:1}45%,80%{transform:none}100%{transform:none;opacity:0}}
@keyframes bkPaper{0%,40%{transform:rotate(-6deg)}55%,100%{transform:rotate(0)}}
@keyframes bkCorner{0%,52%{border-color:rgba(255,255,255,.9)}58%,80%{border-color:#7FB24A}62%{filter:drop-shadow(0 0 6px #7FB24A)}100%{border-color:#7FB24A}}
.bk-scan{padding:0!important;background:#000}.bk-vid,.bk-draw{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.bk-draw{pointer-events:none}
.bk-flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}.bk-flash.go{animation:bkFlash .45s ease-out}@keyframes bkFlash{0%{opacity:.85}100%{opacity:0}}
.bk-top{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:calc(env(safe-area-inset-top) + 12px) 14px 12px;background:linear-gradient(rgba(0,0,0,.55),transparent)}
.bk-hint{font:800 15px var(--body);color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6);text-align:center;flex:1}
.bk-auto{border:2px solid rgba(255,255,255,.5);background:rgba(0,0,0,.3);color:#fff;border-radius:999px;padding:6px 12px;font:800 13px var(--body);cursor:pointer}.bk-auto.on{border-color:#7FB24A;color:#9CCB66}
.bk-bot{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-around;padding:18px 14px calc(env(safe-area-inset-bottom) + 22px);background:linear-gradient(transparent,rgba(0,0,0,.65))}
.bk-shut{width:78px;height:78px;border-radius:50%;border:5px solid #fff;background:none;padding:5px;cursor:pointer}.bk-shut i{display:block;width:100%;height:100%;border-radius:50%;background:#fff;transition:transform .1s}.bk-shut:active i{transform:scale(.88)}
.bk-side{width:70px;display:flex;flex-direction:column;align-items:center;gap:4px;border:0;background:none;color:#fff;cursor:pointer}.bk-side small{font:800 12px var(--body)}
.bk-next{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 128px);transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:11px 18px 11px 14px;border-radius:999px;border:0;background:rgba(255,255,255,.94);color:#141312;font:900 15px var(--body);box-shadow:0 4px 16px rgba(0,0,0,.45);cursor:pointer;animation:bkIn2 .3s ease-out}.bk-next[hidden]{display:none}.bk-next:active{transform:translateX(-50%) scale(.96)}
@keyframes bkIn2{from{opacity:0;transform:translate(-50%,10px)}}
.bk-stack{position:relative;width:46px;height:56px}.bk-stack img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:6px;border:2px solid #fff;transform:rotate(calc(var(--i) * -7deg)) translate(calc(var(--i) * -3px),0);box-shadow:0 2px 8px rgba(0,0,0,.4);animation:bkIn .4s ease-out}
.bk-stack em{position:absolute;right:-8px;top:-8px;background:#7FB24A;color:#fff;font:900 12px var(--body);font-style:normal;min-width:22px;height:22px;border-radius:11px;display:grid;place-items:center;z-index:2}
.bk-stack .bk-sent{position:absolute;inset:4px;border-radius:50%;background:#7FB24A;color:#fff;display:grid;place-items:center;animation:bkPop .35s cubic-bezier(.2,1.6,.4,1)}@keyframes bkPop{from{transform:scale(.3);opacity:0}}
.bk-stack.fly img,.bk-stack.fly em{animation:bkFly .45s ease-in forwards}@keyframes bkFly{to{transform:translate(-30vw,-70vh) scale(.3) rotate(-20deg);opacity:0}}
@keyframes bkIn{from{transform:translate(-120px,-260px) scale(2.2);opacity:.6}}
.bk-done small{color:#9CCB66}
.bk-scan.nocam{background:#141312}.bk-scan.nocam .bk-shut{border-color:#7FB24A}
.bk-how{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(20,19,18,.94);color:#fff;text-align:center;padding:30px;z-index:3}.bk-how[hidden]{display:none}
.bk-how b{font:900 24px var(--display)}.bk-how span{opacity:.75;max-width:300px;font-weight:700}.bk-how .btn{margin-top:14px;min-width:200px}
/* reading a letter */
.bk-view{position:fixed;inset:0;z-index:230;display:flex;flex-direction:column;background:#141312;color:#fff}
.bk-vt{display:flex;align-items:center;gap:10px;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px 10px}.bk-vt b{flex:1;min-width:0;text-align:center;font:900 16px var(--body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bk-vsc{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:4px 10px calc(env(safe-area-inset-bottom,0px) + 48px)}
.bk-vpg{position:relative;width:100%;min-height:50vh}.bk-vpg img{display:block;width:100%;height:auto;margin:0 0 12px;border-radius:4px;background:#fff;box-shadow:0 4px 20px rgba(0,0,0,.5)}.bk-vpg img.ph{filter:blur(3px)}.bk-vpg .kc-think{position:absolute;left:0;right:0;top:30%}
.bk-vn{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 14px);transform:translateX(-50%);z-index:231;background:rgba(0,0,0,.7);color:#fff;padding:6px 12px;border-radius:999px;font:800 13px var(--body);pointer-events:none}.bk-vn:empty{display:none}
.bk-verr{padding:40px 20px;text-align:center}
.bk-task{display:flex;flex-direction:column;gap:3px;text-align:left;width:100%;padding:12px 14px;border-radius:16px;background:color-mix(in srgb,var(--warn,#E9B64A) 16%,transparent);border:2px solid color-mix(in srgb,var(--warn,#E9B64A) 50%,transparent)}.bk-task span{opacity:.8;font-size:13.5px;font-weight:600}.bk-task.done{opacity:.55;background:var(--panel-2);border-color:var(--line)}
.bk-task .btn{margin-top:8px;align-self:flex-start}.bk-copy{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;border:0;background:none;color:inherit;opacity:.85;font:700 13px var(--mono,monospace);padding:2px 0;cursor:pointer}
.bk-q{width:100%;text-align:left;margin:10px 0}.bk-q b{display:block;margin-bottom:6px}.bk-chips{display:flex;flex-wrap:wrap;gap:6px}
.bk-labels{display:flex;flex-wrap:wrap;gap:5px}.bk-labels>*{font:700 12px var(--body);padding:4px 9px;border-radius:999px;color:inherit;border:0}
.bk-sheet .bk-labels{justify-content:flex-start;margin:10px 0}.bk-sheet .bk-labels>*{background:var(--panel-2);cursor:pointer}
.bk-big{display:block;position:relative;width:100%;max-height:300px;overflow:hidden;border:0;padding:0;border-radius:16px;background:#fff;cursor:pointer}.bk-big img{width:100%;display:block}
.bk-big span{position:absolute;left:10px;bottom:10px;display:flex;align-items:center;gap:6px;background:rgba(0,0,0,.7);color:#fff;font:800 13px var(--body);padding:6px 10px;border-radius:999px}
.bk-st{display:flex;align-items:center;gap:12px;font:900 21px var(--display);margin-top:14px;line-height:1.2}.bk-meta{color:var(--muted);font-weight:700;margin-top:4px}.bk-dates{display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0;font-size:13px;color:var(--muted)}.bk-dates b{color:var(--fg)}
.bk-sheet .bk-task{margin:10px 0;color:var(--fg)}.bk-sum{line-height:1.45;margin:10px 0}.bk-row{display:flex;align-items:center;gap:10px;justify-content:space-between;margin:8px 0}.bk-row>span{color:var(--muted);font-weight:700}
.bk-fchip{display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 4px}
.bk-text summary{cursor:pointer;font-weight:800;margin:8px 0}.bk-text div{white-space:pre-wrap;font-size:13.5px;line-height:1.45;max-height:50vh;overflow:auto}
.bk-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.bk-acts .btn{display:inline-flex;align-items:center;gap:6px}.bk-acts .btn.bad{background:var(--bad,#E2523E);color:#fff}
.bk-flist{display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto}.bk-flist button{display:flex;align-items:center;gap:10px;text-align:left;padding:8px 12px 8px 8px;border-radius:12px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:700 15px var(--body);cursor:pointer}.bk-flist button.on{border-color:var(--go)}
.bk-newf{display:flex;gap:8px;margin-top:10px}.bk-newf input{flex:1;min-width:0;padding:11px;border-radius:12px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:600 16px var(--body)}
`;
  document.head.appendChild(css);
})();

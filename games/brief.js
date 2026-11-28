/* ===== Briefkasten (Wunsch von Nat, 28.11.2026): jeden Brief abfotografieren, das Papier wegwerfen.
   Scannen: die Kamera läuft im App-Fenster, OpenCV (vendor/opencv, Open Source) findet den Brief, ein grüner Rahmen zeigt ihn,
   hält er still, wird er von selbst fotografiert, gerade gerückt und ausgeschnitten. Mehrere Seiten → ein PDF in Reihenfolge.
   Ohne Kamera-Erlaubnis: die normale Foto-Kamera, der Brief wird danach genauso ausgeschnitten. Galerie: eigener Knopf.
   Danach liest die KI (api/brief.js): was für ein Brief, von wem, von wann, Frist/Betrag, ganzer Text, Schlagwörter, und legt
   ihn in einen Ordner (ihre eigene Ordnung, sie legt neue an, wenn es besser passt). Fristen erinnern per Push (7 und 2 Tage
   vorher, am Tag selbst; supabase/briefkasten.sql). Suche: sofort nach Wörtern, mit Enter nach Bedeutung, mit Antwort.
   Daten: mail_letters / mail_folders (nur die eigenen), PDFs im privaten Bucket „briefe“. ===== */
(() => {
  const h = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const say = (t, ms) => { try { toast(t, ms); } catch(e) {} };
  const haptic = p => { try { if (typeof Haptic !== "undefined") Haptic.go(p || 10); } catch(e) {} };
  const sb = () => window.ChessSite && window.ChessSite.sb;
  const meId = () => { const s = window.ChessSite && ChessSite.getSession && ChessSite.getSession(); return s && s.user ? s.user.id : null; };
  const token = () => { const s = window.ChessSite && ChessSite.getSession && ChessSite.getSession(); return s ? s.access_token : ""; };
  const svg = (p, s = 24) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const IC = {x: '<path d="M6 6l12 12M18 6L6 18"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>', check: '<path d="M5 12l5 5 9-10"/>', share: '<path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', folder: '<path d="M3 6h6l2 2h10v11H3z"/>', doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>', back: '<path d="M15 5l-7 7 7 7"/>'};
  const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const dShort = d => { if (!d) return ""; const x = new Date(String(d).length === 10 ? d + "T12:00:00" : d); return x.toLocaleDateString("de-DE", {day: "2-digit", month: "2-digit", year: "numeric"}); };
  const today0 = () => { const t = new Date(); t.setHours(12, 0, 0, 0); return t; };
  const daysTo = d => Math.round((new Date(d + "T12:00:00") - today0()) / 864e5);
  const money = (a, c) => a == null ? "" : Number(a).toLocaleString("de-DE", {minimumFractionDigits: 2, maximumFractionDigits: 2}) + " " + (c || "€");
  const dueTxt = d => { const n = daysTo(d); return n < 0 ? `seit ${-n} ${-n === 1 ? "Tag" : "Tagen"} überfällig` : n === 0 ? "heute fällig" : n === 1 ? "morgen fällig" : `in ${n} Tagen fällig`; };
  const KIND_E = {Rechnung: "🧾", Mahnung: "⚠️", Zahlungserinnerung: "⏰", Steuerbescheid: "🏛️", Bescheid: "📜", Vertrag: "✍️", "Kündigung": "✂️", Versicherung: "🛡️", Krankenkasse: "🏥", Kontoauszug: "🏦", Bank: "🏦", Lohnabrechnung: "💶", Arzt: "🩺", "Behörde": "🏛️", Information: "ℹ️", Werbung: "📣", Privat: "💌", Sonstiges: "✉️"};

  /* ---------- data ---------- */
  const B = {
    letters: [], folders: [], loaded: false, allowed: null,
    on(){ if (this.allowed == null) try { this.allowed = localStorage.getItem("chessnat-brief") === "1"; } catch(e) { this.allowed = false; } return !!this.allowed; },
    async check(){ const c = sb(); if (!c || !meId()) return false; try { const {data, error} = await c.rpc("mail_allowed"); if (error) return this.on(); const was = this.on(); this.allowed = !!data;
      try { localStorage.setItem("chessnat-brief", data ? "1" : "0"); } catch(e) {} if (was !== this.allowed && typeof renderTabs === "function") renderTabs(); return this.allowed; } catch(e) { return this.on(); } },
    async load(){ const c = sb(); if (!c || !meId()) return;
      const [a, f] = await Promise.all([c.from("mail_letters").select("id,user_id,scanned_by,created_at,letter_date,sender,recipient,kind,title,summary,folder,labels,amount,currency,due_date,action,reference,iban,task_done,pages,file_path,thumb").order("created_at", {ascending: false}).limit(2000),
        c.from("mail_folders").select("path,emoji,about,created_at").order("path")]);
      if (a.error) throw a.error; this.letters = a.data || []; this.folders = f.data || []; this.loaded = true; },
    folderOf(p){ return this.folders.find(f => f.path === p); },
    emojiOf(p){ const f = this.folderOf(p) || this.folderOf(String(p).split("/")[0]); return f && f.emoji || "📁"; },
    open(){ return this.letters.filter(l => l.due_date && !l.task_done).sort((a, b) => a.due_date < b.due_date ? -1 : 1); },
    async patch(id, p){ const c = sb(), {error} = await c.from("mail_letters").update(Object.assign({}, p, {updated_at: new Date().toISOString()})).eq("id", id); if (error) throw error;
      const l = this.letters.find(x => x.id === id); if (l) Object.assign(l, p); },
    async addFolder(path, emoji, about){ if (!path || this.folderOf(path)) return; const c = sb(), row = {path, emoji: emoji || "📁", about: about || null};
      const {error} = await c.from("mail_folders").upsert(Object.assign({user_id: meId()}, row)); if (!error) this.folders.push(row); }
  };
  window.Brief = B;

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
  /* cut the letter out and make it straight; a little brighter and with more contrast so it reads like a scan */
  function warp(cv, src, q){
    const W = src.videoWidth || src.naturalWidth || src.width, H = src.videoHeight || src.naturalHeight || src.height, c = document.createElement("canvas");
    c.width = W; c.height = H; c.getContext("2d").drawImage(src, 0, 0, W, H);
    if (!q){ const k = Math.min(1, 1800 / Math.max(W, H)), o = document.createElement("canvas"); o.width = Math.round(W * k); o.height = Math.round(H * k); o.getContext("2d").drawImage(c, 0, 0, o.width, o.height); return clean(o); }
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), ow0 = Math.max(d(q[0], q[1]), d(q[3], q[2])), oh0 = Math.max(d(q[0], q[3]), d(q[1], q[2])), k = Math.min(1, 1800 / Math.max(ow0, oh0));
    const ow = Math.round(ow0 * k), oh = Math.round(oh0 * k), m = cv.imread(c), out = new cv.Mat();
    const s = cv.matFromArray(4, 1, cv.CV_32FC2, q.flatMap(p => [p.x, p.y])), t = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, ow, 0, ow, oh, 0, oh]), M = cv.getPerspectiveTransform(s, t);
    cv.warpPerspective(m, out, M, new cv.Size(ow, oh), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
    const o = document.createElement("canvas"); cv.imshow(o, out); m.delete(); out.delete(); s.delete(); t.delete(); M.delete(); return clean(o);
  }
  function clean(c){ const x = c.getContext("2d"), im = x.getImageData(0, 0, c.width, c.height), p = im.data, n = p.length / 4, hist = new Uint32Array(256);
    for (let i = 0; i < p.length; i += 16) hist[(p[i] * 3 + p[i + 1] * 6 + p[i + 2]) / 10 | 0]++;
    const tot = hist.reduce((a, b) => a + b, 0); let lo = 0, hi = 255, acc = 0; for (let i = 0; i < 256; i++){ acc += hist[i]; if (acc > tot * .01){ lo = i; break; } } acc = 0; for (let i = 255; i >= 0; i--){ acc += hist[i]; if (acc > tot * .05){ hi = i; break; } }
    if (hi - lo > 40){ const f = 255 / (hi - lo); for (let i = 0; i < n * 4; i += 4) for (let j = 0; j < 3; j++){ const v = (p[i + j] - lo) * f; p[i + j] = v < 0 ? 0 : v > 255 ? 255 : v; } x.putImageData(im, 0, 0); }
    return c; }
  const jpeg = (c, max, q) => { const k = Math.min(1, max / Math.max(c.width, c.height)); if (k === 1) return c.toDataURL("image/jpeg", q); const o = document.createElement("canvas"); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); const x = o.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0, o.width, o.height); return o.toDataURL("image/jpeg", q); };

  /* ---------- a PDF from the pages (JPEG inside, one page each, A4 wide) ---------- */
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

  /* ---------- the scanner ---------- */
  const Scan = (() => {
    let ov = null, video = null, stream = null, raf = 0, timer = 0, cv = null, pages = [], last = null, still = 0, busy = false, auto = true, done = null;
    const tip = () => { try { return localStorage.getItem("chessnat-brief-tip") !== "1"; } catch(e) { return true; } };
    function ui(){
      ov = document.createElement("div"); ov.className = "kc-ov-full bk-scan"; ov.setAttribute("data-notr", "");
      ov.innerHTML = `<video class="bk-vid" playsinline muted autoplay></video><canvas class="bk-draw"></canvas><div class="bk-flash"></div>
        <div class="bk-top"><button class="kc-x" data-x aria-label="Schließen">${svg(IC.x, 22)}</button><span class="bk-hint" id="bkhint">Kamera startet …</span><button class="bk-auto on" id="bkauto">Auto</button></div>
        <div class="bk-how" id="bkhow" ${tip() ? "" : "hidden"}><div class="bk-anim"><div class="bk-paper"><i></i><i></i><i></i><i></i><i></i></div><div class="bk-phone"><b></b><b></b><b></b><b></b></div></div>
          <b>Brief flach hinlegen</b><span>Alle vier Ecken ins Bild. Wird der Rahmen grün, mache ich das Foto selbst.</span><button class="btn go" id="bkgo">Los geht's</button></div>
        <div class="bk-bot"><button class="bk-side" id="bkgal">${svg(IC.img, 22)}<small>Galerie</small></button><button class="bk-shut" id="bkshut" aria-label="Foto"><i></i></button>
          <button class="bk-side bk-done" id="bkdone" hidden><span class="bk-stack" id="bkstack"></span><small>Fertig</small></button></div>`;
      document.body.appendChild(ov); video = ov.querySelector(".bk-vid");
      ov.querySelector("[data-x]").onclick = () => close(true);
      ov.querySelector("#bkgo").onclick = () => { ov.querySelector("#bkhow").hidden = true; try { localStorage.setItem("chessnat-brief-tip", "1"); } catch(e) {} };
      ov.querySelector("#bkauto").onclick = e => { auto = !auto; e.currentTarget.classList.toggle("on", auto); say(auto ? "Ich fotografiere selbst, sobald der Brief still liegt" : "Foto mit dem runden Knopf"); };
      ov.querySelector("#bkshut").onclick = () => shoot();
      ov.querySelector("#bkdone").onclick = () => finish();
      ov.querySelector("#bkgal").onclick = () => gallery();
    }
    const hint = t => { const e = ov && ov.querySelector("#bkhint"); if (e) e.textContent = t; };
    const stack = () => { const b = ov.querySelector("#bkdone"); b.hidden = !pages.length; ov.querySelector("#bkstack").innerHTML = pages.slice(-3).map((p, i, a) => `<img src="${p.thumb}" style="--i:${a.length - 1 - i}" alt="">`).join("") + `<em>${pages.length}</em>`; };
    async function open(opt){ if (ov) return; done = opt && opt.done; pages = []; still = 0; last = null; busy = false; ui();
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
      x.fillStyle = ready ? "rgba(88,204,2,.22)" : "rgba(255,255,255,.12)"; x.fill(); x.lineWidth = 4; x.strokeStyle = ready ? "#58CC02" : "rgba(255,255,255,.85)"; x.lineJoin = "round"; x.stroke();
      q.forEach(p => { x.beginPath(); x.arc(p.x * s + dx, p.y * s + dy, 7, 0, 7); x.fillStyle = ready ? "#58CC02" : "#fff"; x.fill(); }); }
    function loop(){ clearTimeout(timer); if (!ov || !video) return;
      timer = setTimeout(() => { raf = requestAnimationFrame(() => {
        if (!ov) return; if (cv && video.videoWidth && !busy && ov.querySelector("#bkhow").hidden){
          let q = null; try { q = findDoc(cv, video); } catch(e) {}
          if (q && last){ const mv = Math.max(...q.map((p, i) => Math.hypot(p.x - last[i].x, p.y - last[i].y))) / Math.max(video.videoWidth, video.videoHeight); still = mv < .018 ? still + 1 : 0;
            q = q.map((p, i) => ({x: last[i].x * .5 + p.x * .5, y: last[i].y * .5 + p.y * .5})); } else still = 0;
          last = q; const ready = !!q && still >= 4; draw(q, ready);
          hint(!q ? (pages.length ? "Nächste Seite ins Bild" : "Brief ins Bild halten") : ready ? (auto ? "Stillhalten …" : "Jetzt fotografieren") : "Gefunden – kurz stillhalten");
          if (auto && q && still >= 9) shoot();
        } loop(); }); }, 110); }
    function flash(){ const f = ov.querySelector(".bk-flash"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go"); haptic(20); try { if (typeof Sound !== "undefined") Sound.tap(); } catch(e) {} }
    function addPage(c){ const k = Math.min(1, 2000 / Math.max(c.width, c.height)); pages.push({url: jpeg(c, 2000, .84), w: Math.round(c.width * k), h: Math.round(c.height * k), thumb: jpeg(c, 260, .7), c}); stack(); }
    async function shoot(){ if (busy || !ov) return; busy = true;
      try {
        if (ov.classList.contains("nocam")){ const f = await pick(false); if (f) await fromFiles(f); busy = false; return; }
        if (!video.videoWidth){ busy = false; return; }
        flash(); if (!cv) try { cv = (await loadCv()).cv; } catch(e) {}
        let q = last; if (cv) try { q = findDoc(cv, video, 900) || q; } catch(e) {}
        const c = cv ? warp(cv, video, q) : (() => { const o = document.createElement("canvas"); o.width = video.videoWidth; o.height = video.videoHeight; o.getContext("2d").drawImage(video, 0, 0); return clean(o); })();
        addPage(c); still = -6; last = null; hint(`Seite ${pages.length} ✓ – nächste Seite oder Fertig`);
      } catch(e){ say("Foto ging nicht: " + (e.message || e)); }
      setTimeout(() => { busy = false; }, 700);
    }
    const pick = (gal) => new Promise(ok => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; if (gal) i.multiple = true; else i.setAttribute("capture", "environment");
      i.style.cssText = "position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0"; i.id = "bkfile"; document.body.appendChild(i); let fin = false;
      const end = v => { if (fin) return; fin = true; i.remove(); ok(v); }; i.onchange = () => end(i.files && i.files.length ? [...i.files] : null); i.addEventListener("cancel", () => end(null)); i.click(); });
    async function fromFiles(files){ hint("Ich schneide den Brief aus …"); if (!cv) try { cv = (await loadCv()).cv; } catch(e) {}
      for (const f of files){ const u = URL.createObjectURL(f), im = await new Promise(ok => { const x = new Image(); x.onload = () => ok(x); x.onerror = () => ok(null); x.src = u; }); if (!im) continue;
        let q = null; if (cv) try { q = findDoc(cv, im, 900); } catch(e) {} addPage(cv ? warp(cv, im, q) : warpless(im)); URL.revokeObjectURL(u); }
      hint(pages.length ? `${pages.length} ${pages.length === 1 ? "Seite" : "Seiten"} – weitere oder Fertig` : "Kein Bild"); }
    const warpless = im => { const k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight)), o = document.createElement("canvas"); o.width = Math.round(im.naturalWidth * k); o.height = Math.round(im.naturalHeight * k); o.getContext("2d").drawImage(im, 0, 0, o.width, o.height); return clean(o); };
    async function gallery(first){ const f = await pick(true); if (!f){ if (first && !pages.length) close(true); return; } await fromFiles(f); if (first && pages.length) finish(); }
    function stop(){ clearTimeout(timer); cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }
    function close(cancel){ stop(); if (ov){ ov.remove(); ov = null; } if (cancel) pages = []; }
    function finish(){ if (!pages.length) return; const P = pages.slice(); stop(); close(false); Filer.run(P, done); }
    return {open, close, preload(){ loadCv().catch(() => {}); }};
  })();

  /* ---------- reading and filing: the screen the kcal photo has (thumb, big title, dots), then what it found ---------- */
  const Filer = (() => {
    let ov = null;
    function ui(pages){ ov = document.createElement("div"); ov.className = "kc-ov-full bk-file"; ov.setAttribute("data-notr", "");
      ov.innerHTML = `<div class="kc-vtop"><button class="kc-x" data-x aria-label="Schließen">${svg(IC.x, 22)}</button><span></span><span style="width:44px"></span></div>
        <div class="kc-vmid" id="bkmid"><div class="bk-pages">${pages.slice(0, 4).map((p, i) => `<img src="${p.thumb}" style="--i:${i}" alt="">`).join("")}</div>
          <div class="kc-vt">Ich lese den Brief</div><div class="kc-think"><i></i><i></i><i></i></div><div class="kc-vh">${pages.length} ${pages.length === 1 ? "Seite" : "Seiten"} · Absender, Datum, Fristen, Ordner</div></div>`;
      document.body.appendChild(ov); ov.querySelector("[data-x]").onclick = () => { ov.remove(); ov = null; }; }
    async function run(pages, done){
      if (!meId()) return say("Bitte erst anmelden"); ui(pages);
      const c = sb(), me = meId(), id = crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, x => (x ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> x / 4).toString(16));
      let ai = null, err = null;
      try { if (!B.loaded) await B.load().catch(() => {});
        const r = await fetch("/api/brief", {method: "POST", headers: {"Content-Type": "application/json", Authorization: "Bearer " + token()},
          body: JSON.stringify({mode: "file", total: pages.length, pages: pages.slice(0, 4).map(p => jpeg(p.c || imgCanvas(p), 1400, .78)), folders: B.folders.map(f => ({path: f.path, about: f.about})), me: (typeof Social !== "undefined" && Social.P && Social.P(me) || {}).name || ""})});
        ai = await r.json().catch(() => null); if (!r.ok) throw new Error((ai && ai.error) || "HTTP " + r.status);
      } catch(e){ err = e; ai = null; }
      /* the file first: nothing is lost even if reading failed */
      const path = me + "/" + id + ".pdf"; let up = null;
      try { up = await c.storage.from("briefe").upload(path, pdf(pages), {contentType: "application/pdf", upsert: false}); } catch(e) { up = {error: e}; }
      if (up && up.error){ fail("Speichern ging nicht: " + (up.error.message || up.error), pages, done); return; }
      const a = ai && ai.readable !== false ? ai : null;
      const row = {id, user_id: me, scanned_by: me, created_at: new Date().toISOString(), pages: pages.length, file_path: path, thumb: jpeg(pages[0].c || imgCanvas(pages[0]), 300, .7),
        title: a ? a.title : "Brief vom " + dShort(new Date()), sender: a && a.sender || null, recipient: a && a.recipient || null, kind: a ? a.kind : "Sonstiges",
        letter_date: a && a.letter_date || null, summary: a && a.summary || null, folder: a ? a.folder : "Unsortiert", labels: a ? a.labels : [], amount: a && a.amount != null ? a.amount : null, currency: a && a.currency || null,
        due_date: a && a.due_date || null, action: a && a.action || null, reference: a && a.reference || null, iban: a && a.iban || null, body: a && a.text || null,
        emb: a && a.emb ? "[" + a.emb.join(",") + "]" : null, emb_model: a && a.emb_model || null, ai: a ? {model: a.model, confidence: a.confidence, question: a.question, options: a.options} : (err ? {error: String(err.message || err).slice(0, 200)} : null)};
      if (a && a.folder_new) await B.addFolder(a.folder, a.folder_emoji, a.folder_about); else if (!B.folderOf(row.folder)) await B.addFolder(row.folder, a ? a.folder_emoji : "📥", a ? a.folder_about : "Briefe, die noch nicht gelesen werden konnten");
      const ins = await c.from("mail_letters").insert(row);
      if (ins.error){ try { await c.storage.from("briefe").remove([path]); } catch(e) {} fail("Speichern ging nicht: " + (ins.error.message || ins.error), pages, done); return; }
      delete row.emb; delete row.body; B.letters.unshift(row); haptic([20, 40, 20]);
      show(row, a, err, pages, done);
      if (done) try { done(row); } catch(e) {}
    }
    const imgCanvas = p => { const o = document.createElement("canvas"), im = new Image(); im.src = p.url; o.width = p.w; o.height = p.h; o.getContext("2d").drawImage(im, 0, 0); return o; };
    function fail(msg, pages, done){ if (!ov) return; ov.querySelector("#bkmid").innerHTML = `<div class="kc-vt">Das hat nicht geklappt</div><div class="kc-vh">${h(msg)}</div><button class="btn go big" id="bkre">Nochmal versuchen</button>`;
      ov.querySelector("#bkre").onclick = () => { ov.remove(); ov = null; run(pages, done); }; }
    function show(l, a, err, pages, done){ if (!ov) return; const due = l.due_date;
      const friend = a && a.recipient ? friendNamed(a.recipient) : null;
      ov.querySelector("#bkmid").innerHTML = `<div class="bk-ok">${svg(IC.check, 40)}</div>
        <div class="bk-res"><img src="${l.thumb}" alt=""><div><div class="bk-rt">${h(l.title)}</div><div class="bk-rs">${h([l.sender, l.letter_date ? "vom " + dShort(l.letter_date) : ""].filter(Boolean).join(" · "))}</div>
          <div class="bk-fold">${B.emojiOf(l.folder)} ${h(l.folder.replace("/", " › "))}</div></div></div>
        ${err ? `<div class="bk-warn">Lesen ging gerade nicht (${h(String(err.message || err).slice(0, 80))}). Der Brief ist gespeichert, unter „Unsortiert“.</div>` : ""}
        ${due || l.amount != null ? `<div class="bk-task"><b>${h(l.action || (l.amount != null ? money(l.amount, l.currency) + " zahlen" : "Frist"))}</b><span>${due ? "bis " + dShort(due) + " · " + dueTxt(due) + "<br>Ich erinnere dich 7 und 2 Tage vorher und am Tag selbst." : ""}</span></div>` : ""}
        ${a && a.question && a.options && a.options.length ? `<div class="bk-q"><b>${h(a.question)}</b><div class="bk-chips">${a.options.map(o => `<button class="chip" data-fo="${h(o)}">${h(o)}</button>`).join("")}</div></div>` : ""}
        ${friend ? `<div class="bk-q"><b>Der Brief ist an ${h(a.recipient)}. ${h(friend.name)} geben?</b><div class="bk-chips"><button class="chip on" data-give="${friend.id}">Ja, an ${h(friend.name)}</button></div></div>` : ""}
        ${l.labels && l.labels.length ? `<div class="bk-labels">${l.labels.slice(0, 8).map(x => `<span>${h(x)}</span>`).join("")}</div>` : ""}
        <div class="bk-two"><button class="btn ghost" id="bkopen">Ansehen</button><button class="btn go big" id="bknext">Nächster Brief</button></div>`;
      ov.querySelector("#bknext").onclick = () => { ov.remove(); ov = null; Scan.open({done}); };
      ov.querySelector("#bkopen").onclick = () => { ov.remove(); ov = null; if (App.route !== "brief") App.go("brief"); setTimeout(() => sheet(l.id), 150); };
      ov.querySelectorAll("[data-fo]").forEach(b => b.onclick = async () => { try { await B.addFolder(b.dataset.fo, "📁"); await B.patch(l.id, {folder: b.dataset.fo}); say("In " + b.dataset.fo); b.parentNode.innerHTML = `<span class="muted">✓ ${h(b.dataset.fo)}</span>`; refresh(); } catch(e) { say("Ging nicht: " + (e.message || e)); } });
      ov.querySelectorAll("[data-give]").forEach(b => b.onclick = () => give(l.id, b.dataset.give, () => { b.parentNode.innerHTML = `<span class="muted">✓ weitergegeben</span>`; }));
      refresh(); }
    return {run};
  })();

  /* friends by the name on the letter ("Max Mustermann" ↔ the friend "Max") */
  function friends(){ try { const me = Social.me; return Social.data.friends.filter(r => r.status === "accepted").map(r => r.a === me ? r.b : r.a).map(id => ({id, name: (Social.P(id) || {}).name || "Freund"})); } catch(e) { return []; } }
  function friendNamed(n){ const w = String(n).toLowerCase().split(/[\s,.-]+/).filter(x => x.length > 2); if (!w.length) return null;
    const meName = String(((typeof Social !== "undefined" && Social.P && Social.P(meId())) || {}).name || "").toLowerCase(); if (meName && w.some(x => meName.split(/\s+/).includes(x))) return null;
    return friends().find(f => f.name.toLowerCase().split(/\s+/).some(x => x.length > 2 && w.includes(x))) || null; }
  async function give(id, to, ok){ try { const {data, error} = await sb().rpc("mail_give", {p_id: id, p_to: to}); if (error) throw error; if (data !== "ok") throw new Error(data);
      B.letters = B.letters.filter(l => l.id !== id); say("✉️ Weitergegeben"); if (ok) ok(); refresh(); } catch(e) { say("Ging nicht: " + (e.message || e)); } }

  /* ---------- one letter ---------- */
  async function sheet(id){
    const l = B.letters.find(x => x.id === id); if (!l) return say("Brief nicht gefunden");
    const due = l.due_date, fr = friends();
    const S = detailSheet(`<div class="bk-sheet" data-notr>
      <button class="bk-big" id="bkpdf"><img src="${l.thumb || ""}" alt=""><span>${svg(IC.doc, 18)} ${l.pages || 1} ${l.pages === 1 ? "Seite" : "Seiten"} · öffnen</span></button>
      <div class="bk-st">${KIND_E[l.kind] || "✉️"} ${h(l.title)}</div>
      <div class="bk-meta">${h(l.sender || "")}${l.recipient ? " → " + h(l.recipient) : ""}</div>
      <div class="bk-dates"><span>Brief vom <b>${l.letter_date ? dShort(l.letter_date) : "–"}</b></span><span>fotografiert <b>${dShort(l.created_at)}</b></span>${l.kind ? `<span>${h(l.kind)}</span>` : ""}</div>
      ${due || l.amount != null ? `<div class="bk-task ${l.task_done ? "done" : ""}"><b>${h(l.action || (l.amount != null ? money(l.amount, l.currency) + " zahlen" : "Frist"))}</b><span>${l.amount != null ? money(l.amount, l.currency) : ""}${due ? (l.amount != null ? " · " : "") + "bis " + dShort(due) + (l.task_done ? "" : " · " + dueTxt(due)) : ""}</span>
        ${l.iban ? `<button class="bk-copy" data-copy="${h(l.iban)}">IBAN ${h(l.iban)} ⧉</button>` : ""}${l.reference ? `<button class="bk-copy" data-copy="${h(l.reference)}">Nr. ${h(l.reference)} ⧉</button>` : ""}
        <button class="btn ${l.task_done ? "" : "go"}" id="bkdone2">${l.task_done ? "Wieder offen" : "✓ Erledigt"}</button></div>` : ""}
      ${l.summary ? `<p class="bk-sum">${h(l.summary)}</p>` : ""}
      <div class="bk-row"><span>Ordner</span><button class="chip" id="bkfold">${B.emojiOf(l.folder)} ${h(l.folder.replace("/", " › "))}</button></div>
      ${l.labels && l.labels.length ? `<div class="bk-labels">${l.labels.map(x => `<button data-lab="${h(x)}">${h(x)}</button>`).join("")}</div>` : ""}
      <details class="bk-text" id="bktxt"><summary>Ganzer Text</summary><div class="muted">lädt …</div></details>
      <div class="bk-acts"><button class="btn" id="bkshare">${svg(IC.share, 18)} Teilen</button>${fr.length ? `<button class="btn" id="bkgive">✉️ Weitergeben</button>` : ""}<button class="btn" id="bkdel">${svg(IC.trash, 18)} Löschen</button></div></div>`);
    const el = S.el;
    el.querySelector("#bkpdf").onclick = () => openPdf(l, false);
    el.querySelector("#bkshare").onclick = () => openPdf(l, true);
    el.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy.replace(/\s+/g, b.dataset.copy.startsWith("DE") ? "" : " ")).then(() => say("Kopiert")); });
    const dn = el.querySelector("#bkdone2"); if (dn) dn.onclick = async () => { try { await B.patch(l.id, {task_done: !l.task_done}); haptic(15); S.close(); refresh(); say(l.task_done ? "✓ Erledigt" : "Wieder offen"); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    el.querySelector("#bkfold").onclick = () => folderPick(l, () => { S.close(); refresh(); });
    el.querySelectorAll("[data-lab]").forEach(b => b.onclick = () => { S.close(); V.tab = "labels"; V.label = b.dataset.lab; refresh(); });
    el.querySelector("#bktxt").addEventListener("toggle", async e => { if (!e.target.open || e.target.dataset.l) return; e.target.dataset.l = 1;
      const {data} = await sb().from("mail_letters").select("body").eq("id", l.id).maybeSingle(); e.target.querySelector("div").textContent = (data && data.body) || "Kein Text gelesen."; });
    const gv = el.querySelector("#bkgive"); if (gv) gv.onclick = () => { const s2 = detailSheet(`<h3 style="margin-top:0">Wem gehört der Brief?</h3><p class="muted">Er verschwindet bei dir und liegt dann in seinem Briefkasten.</p><div class="bk-chips">${fr.map(f => `<button class="chip" data-g="${f.id}">${h(f.name)}</button>`).join("")}</div>`);
      s2.el.querySelectorAll("[data-g]").forEach(b => b.onclick = () => give(l.id, b.dataset.g, () => { s2.close(); S.close(); })); };
    const del = el.querySelector("#bkdel"); del.onclick = async () => { if (!del.dataset.armed){ del.dataset.armed = 1; del.innerHTML = "Wirklich löschen?"; del.classList.add("bad"); return; }
      try { const c = sb(); const {error} = await c.from("mail_letters").delete().eq("id", l.id); if (error) throw error; if (l.file_path) await c.storage.from("briefe").remove([l.file_path]).catch(() => {});
        B.letters = B.letters.filter(x => x.id !== l.id); S.close(); refresh(); say("Gelöscht"); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
  }
  async function openPdf(l, share){
    if (!l.file_path) return say("Keine Datei");
    try { const {data, error} = await sb().storage.from("briefe").download(l.file_path); if (error) throw error;
      const name = (l.title || "Brief").replace(/[\\/:*?"<>|]+/g, " ").trim() + (l.letter_date ? " " + l.letter_date : "") + ".pdf", f = new window.File([data], name, {type: "application/pdf"});
      if (share && navigator.canShare && navigator.canShare({files: [f]})) return navigator.share({files: [f], title: l.title}).catch(() => {});
      const u = URL.createObjectURL(f), a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; if (share) a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    } catch(e){ say("Öffnen ging nicht: " + (e.message || e)); }
  }
  function folderPick(l, ok){ const all = [...new Set(B.folders.map(f => f.path).concat(B.letters.map(x => x.folder)))].sort();
    const s = detailSheet(`<h3 style="margin-top:0">In welchen Ordner?</h3><div class="bk-flist">${all.map(p => `<button data-p="${h(p)}" class="${p === l.folder ? "on" : ""}">${B.emojiOf(p)} ${h(p.replace("/", " › "))}</button>`).join("")}</div>
      <form class="bk-newf" id="bknf"><input id="bknfi" placeholder="Neuer Ordner, z. B. Versicherungen/Auto" maxlength="90" autocomplete="off" enterkeyhint="done"><button class="btn go">Anlegen</button></form>`);
    const set = async p => { try { await B.addFolder(p, "📁"); await B.patch(l.id, {folder: p}); s.close(); say("In " + p); ok && ok(); } catch(e) { say("Ging nicht: " + (e.message || e)); } };
    s.el.querySelectorAll("[data-p]").forEach(b => b.onclick = () => set(b.dataset.p));
    s.el.querySelector("#bknf").onsubmit = e => { e.preventDefault(); const v = s.el.querySelector("#bknfi").value.split("/").map(x => x.trim()).filter(Boolean).slice(0, 2).join("/"); if (v) set(v); }; }

  /* ---------- the tab ---------- */
  const V = {tab: "new", label: null, open: {}, q: "", ans: null};
  let root = null;
  function refresh(){ if (root && root.isConnected) draw(); }
  const row = l => { const d = l.due_date && !l.task_done ? daysTo(l.due_date) : null;
    return `<button class="bk-li" data-id="${l.id}"><span class="bk-th">${l.thumb ? `<img src="${l.thumb}" alt="" loading="lazy">` : svg(IC.doc, 22)}</span><span class="bk-lt"><b>${h(l.title)}</b><small>${h([l.sender, l.letter_date ? dShort(l.letter_date) : dShort(l.created_at)].filter(Boolean).join(" · "))}</small></span>
      ${d != null ? `<span class="bk-due ${d < 0 ? "late" : d <= 2 ? "soon" : ""}">${d < 0 ? "überfällig" : d === 0 ? "heute" : d + " T"}</span>` : `<span class="bk-k">${KIND_E[l.kind] || "✉️"}</span>`}</button>`; };
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const hits = q => { const w = norm(q).split(/\s+/).filter(Boolean); if (!w.length) return []; return B.letters.filter(l => { const t = norm([l.title, l.sender, l.recipient, l.kind, l.folder, l.summary, l.reference, (l.labels || []).join(" "), l.letter_date, dShort(l.letter_date)].join(" ")); return w.every(x => t.includes(x)); }); };
  function list(L){ return L.length ? `<div class="bk-list">${L.map(row).join("")}</div>` : `<p class="muted bk-empty">Noch nichts hier.</p>`; }
  function body(){
    const L = B.letters;
    if (V.q){ const H = hits(V.q).filter(l => !(V.ans && V.ans.ids && V.ans.ids.includes(l.id))); return `${V.ans ? `<div class="bk-ans">${V.ans === 1 ? `<div class="kc-think"><i></i><i></i><i></i></div>` : `<p>${h(V.ans.answer)}</p>${list(V.ans.ids.map(i => L.find(l => l.id === i)).filter(Boolean))}`}</div>` : `<p class="muted bk-hint2">Enter: ich suche nach Bedeutung und antworte.</p>`}
      ${H.length ? `<div class="bk-sh">Treffer mit diesen Wörtern</div>${list(H)}` : ""}`; }
    if (!L.length) return `<div class="bk-first"><div class="bk-anim sm"><div class="bk-paper"><i></i><i></i><i></i><i></i><i></i></div><div class="bk-phone"><b></b><b></b><b></b><b></b></div></div><b>Dein Briefkasten ist leer</b><span>Brief bekommen? Foto machen, fertig. Ich lese ihn, lege ihn ab und erinnere dich an Fristen.</span></div>`;
    if (V.tab === "folders"){ const tops = {}; L.forEach(l => { const [a, b] = l.folder.split("/"); (tops[a] = tops[a] || {n: 0, subs: {}, own: []}).n++; if (b) (tops[a].subs[b] = tops[a].subs[b] || []).push(l); else tops[a].own.push(l); });
      return `<div class="bk-tree">${Object.keys(tops).sort().map(a => { const t = tops[a], op = V.open[a];
        return `<div class="bk-f ${op ? "open" : ""}"><button class="bk-fh" data-fo="${h(a)}"><span>${B.emojiOf(a)}</span><b>${h(a)}</b><em>${t.n}</em></button>${op ? `<div class="bk-fb">${Object.keys(t.subs).sort().map(b => { const k = a + "/" + b, o2 = V.open[k];
          return `<div class="bk-f sub ${o2 ? "open" : ""}"><button class="bk-fh" data-fo="${h(k)}"><span>${B.emojiOf(k)}</span><b>${h(b)}</b><em>${t.subs[b].length}</em></button>${o2 ? list(t.subs[b]) : ""}</div>`; }).join("")}${t.own.length ? list(t.own) : ""}</div>` : ""}</div>`; }).join("")}</div>`; }
    if (V.tab === "labels"){ const C = {}; L.forEach(l => (l.labels || []).concat(l.kind ? [l.kind] : []).forEach(x => { C[x] = (C[x] || 0) + 1; }));
      const keys = Object.keys(C).sort((a, b) => C[b] - C[a] || a.localeCompare(b)), sel = V.label;
      return `<div class="bk-cloud">${keys.slice(0, 80).map(k => `<button class="chip ${sel === k ? "on" : ""}" data-lb="${h(k)}">${h(k)} <small>${C[k]}</small></button>`).join("")}</div>${sel ? list(L.filter(l => (l.labels || []).includes(sel) || l.kind === sel)) : ""}`; }
    /* by time: grouped by the month it came (newest first) */
    const G = []; L.forEach(l => { const d = new Date(l.created_at), k = MON[d.getMonth()] + " " + d.getFullYear(); let g = G.find(x => x.k === k); if (!g) G.push(g = {k, L: []}); g.L.push(l); });
    return G.map(g => `<div class="bk-sh">${g.k}</div>${list(g.L)}`).join("");
  }
  function draw(){
    if (!root) return; const O = B.open(), q = V.q;
    root.innerHTML = `<div class="page bk-page" data-notr>
      <div class="bk-head"><h1 class="h-title">Briefkasten</h1><span class="muted">${B.letters.length ? B.letters.length + " " + (B.letters.length === 1 ? "Brief" : "Briefe") : ""}</span></div>
      <div class="bk-cta"><button class="bk-scanb" id="bkscan">${svg(IC.cam, 30)}<span><b>Brief scannen</b><small>Foto machen, ich mache den Rest</small></span></button><button class="bk-galb" id="bkgal2">${svg(IC.img, 22)}<small>Galerie</small></button></div>
      <form class="bk-search" id="bkf">${svg(IC.search, 18)}<input id="bkq" type="search" placeholder="Frag deinen Briefkasten …" value="${h(q)}" autocomplete="off" enterkeyhint="search">${q ? `<button type="button" class="bk-clr" id="bkclr">${svg(IC.x, 16)}</button>` : ""}</form>
      ${!q && O.length ? `<div class="bk-todo"><div class="bk-sh">Zu erledigen</div>${O.slice(0, 5).map(l => { const d = daysTo(l.due_date); return `<div class="bk-ti ${d < 0 ? "late" : d <= 2 ? "soon" : ""}"><button class="bk-tick" data-tick="${l.id}" aria-label="Erledigt"></button><button class="bk-tt" data-id="${l.id}"><b>${h(l.action || l.title)}</b><small>${h([l.sender, l.amount != null ? money(l.amount, l.currency) : "", dShort(l.due_date)].filter(Boolean).join(" · "))} · ${dueTxt(l.due_date)}</small></button></div>`; }).join("")}</div>` : ""}
      ${!q && B.letters.length ? `<div class="bk-tabs">${[["new", "Zeitlich"], ["folders", "Ordner"], ["labels", "Labels"]].map(([k, t]) => `<button class="${V.tab === k ? "on" : ""}" data-tb="${k}">${t}</button>`).join("")}</div>` : ""}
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
    root.querySelectorAll("[data-tick]").forEach(b => b.onclick = async () => { b.classList.add("on"); haptic(15); try { await B.patch(b.dataset.tick, {task_done: true}); setTimeout(refresh, 350); say("✓ Erledigt"); } catch(e) { b.classList.remove("on"); say("Ging nicht: " + (e.message || e)); } });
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
        try { await B.load(); } catch(e){ say("Laden ging nicht: " + (e.message || e)); }
        draw(); if (arg && arg.id) sheet(arg.id); },
      unmount(){ root = null; }
    };
  }
  if (typeof TAB_OF !== "undefined") TAB_OF.brief = "brief";
  /* after signing in: may this person use the mailbox? (the tab replaces the Tippspiel tab, Tippspiel moves to More) */
  const boot = () => { if (!meId()) return setTimeout(boot, 3000); B.check(); };
  setTimeout(boot, 1500);
  B.Scan = Scan; B.Filer = Filer; B._t = {pdf, findDoc, warp, hits, loadCv};

  const css = document.createElement("style");
  css.textContent = `
.bk-page{max-width:640px}.bk-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.bk-cta{display:flex;gap:10px;margin:12px 0}.bk-scanb{flex:1;display:flex;align-items:center;gap:14px;padding:18px;border:0;border-radius:22px;background:var(--go);color:#fff;box-shadow:inset 0 -5px 0 rgba(0,0,0,.18);cursor:pointer;text-align:left;font:inherit}
.bk-scanb b{display:block;font:900 20px var(--display)}.bk-scanb small{display:block;opacity:.85;font-weight:700;font-size:13px}.bk-scanb:active{transform:translateY(2px)}
.bk-galb{flex:none;width:76px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:22px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);cursor:pointer}.bk-galb small{font:800 11px var(--body);color:var(--muted)}
.bk-search{display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:16px;border:2px solid var(--line);background:var(--panel-2);color:var(--muted)}.bk-search input{flex:1;min-width:0;border:0;background:none;color:var(--fg);font:700 16px var(--body);padding:13px 0;outline:none}
.bk-clr{border:0;background:none;color:var(--muted);padding:6px;cursor:pointer}
.bk-sh{font:800 12px var(--body);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:16px 0 6px}
.bk-todo .bk-ti{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:14px;background:var(--panel-2);margin-bottom:6px;border-left:4px solid var(--line)}.bk-ti.soon{border-left-color:#F5A524}.bk-ti.late{border-left-color:var(--bad,#E5484D)}
.bk-tick{flex:none;width:26px;height:26px;border-radius:50%;border:2.5px solid var(--muted);background:none;cursor:pointer;transition:.2s}.bk-tick.on{background:var(--go);border-color:var(--go)}
.bk-tt{flex:1;min-width:0;text-align:left;border:0;background:none;color:var(--fg);cursor:pointer;font:inherit;padding:0}.bk-tt b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bk-tt small{color:var(--muted);font-size:12.5px}
.bk-tabs{display:flex;gap:6px;margin:16px 0 4px;background:var(--panel-2);padding:4px;border-radius:14px}.bk-tabs button{flex:1;border:0;background:none;color:var(--muted);font:800 14px var(--body);padding:9px;border-radius:10px;cursor:pointer}.bk-tabs button.on{background:var(--panel);color:var(--fg);box-shadow:0 1px 3px rgba(0,0,0,.2)}
.bk-list{display:flex;flex-direction:column;gap:6px}.bk-li{display:flex;align-items:center;gap:12px;padding:8px;border-radius:14px;border:0;background:var(--panel-2);color:var(--fg);text-align:left;cursor:pointer;font:inherit}
.bk-th{flex:none;width:44px;height:56px;border-radius:8px;overflow:hidden;background:#fff;display:grid;place-items:center;color:#999;box-shadow:0 1px 4px rgba(0,0,0,.25)}.bk-th img{width:100%;height:100%;object-fit:cover;object-position:top}
.bk-lt{flex:1;min-width:0}.bk-lt b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bk-lt small{color:var(--muted);font-size:12.5px}
.bk-due{flex:none;font:800 12px var(--body);padding:4px 8px;border-radius:999px;background:var(--panel);color:var(--muted)}.bk-due.soon{background:#F5A524;color:#000}.bk-due.late{background:var(--bad,#E5484D);color:#fff}.bk-k{flex:none;font-size:20px}
.bk-empty{text-align:center;padding:20px}.bk-hint2{font-size:13px;margin:10px 2px}
.bk-ans{margin:12px 0;padding:14px;border-radius:16px;background:color-mix(in srgb,var(--go) 12%,var(--panel-2))}.bk-ans p{margin:0 0 10px;font-weight:700;line-height:1.45}
.bk-tree .bk-f{margin-bottom:6px}.bk-fh{display:flex;align-items:center;gap:10px;width:100%;padding:12px;border-radius:14px;border:0;background:var(--panel-2);color:var(--fg);font:inherit;cursor:pointer;text-align:left}
.bk-fh span{font-size:22px}.bk-fh b{flex:1}.bk-fh em{font-style:normal;font-weight:800;color:var(--muted)}.bk-fb{padding:6px 0 0 18px}.bk-f.sub .bk-fh{background:var(--panel);padding:10px}
.bk-cloud{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.bk-cloud small{opacity:.6}
.bk-first{text-align:center;padding:26px 10px;display:flex;flex-direction:column;align-items:center;gap:8px}.bk-first b{font:900 20px var(--display)}.bk-first span{color:var(--muted);max-width:340px}
/* the little film: a phone moves over a letter, the corners turn green, flash */
.bk-anim{position:relative;width:180px;height:150px;margin:0 auto 6px}.bk-anim.sm{transform:scale(.8)}
.bk-paper{position:absolute;left:42px;top:22px;width:96px;height:122px;background:#fff;border-radius:4px;box-shadow:0 6px 18px rgba(0,0,0,.35);padding:14px 12px;display:flex;flex-direction:column;gap:7px;transform:rotate(-6deg);animation:bkPaper 3.2s ease-in-out infinite}
.bk-paper i{display:block;height:5px;border-radius:3px;background:#d8d8d8}.bk-paper i:first-child{width:50%;background:#bdbdbd}.bk-paper i:nth-child(3){width:80%}.bk-paper i:last-child{width:60%}
.bk-phone{position:absolute;left:28px;top:4px;width:124px;height:150px;border-radius:20px;border:4px solid rgba(255,255,255,.9);animation:bkPhone 3.2s ease-in-out infinite}
.bk-phone b{position:absolute;width:18px;height:18px;border:4px solid rgba(255,255,255,.9);animation:bkCorner 3.2s infinite}.bk-phone b:nth-child(1){left:10px;top:12px;border-right:0;border-bottom:0}.bk-phone b:nth-child(2){right:10px;top:12px;border-left:0;border-bottom:0}.bk-phone b:nth-child(3){right:10px;bottom:12px;border-left:0;border-top:0}.bk-phone b:nth-child(4){left:10px;bottom:12px;border-right:0;border-top:0}
@keyframes bkPhone{0%{transform:translate(40px,-14px) rotate(8deg);opacity:0}20%{opacity:1}45%,80%{transform:none}100%{transform:none;opacity:0}}
@keyframes bkPaper{0%,40%{transform:rotate(-6deg)}55%,100%{transform:rotate(0)}}
@keyframes bkCorner{0%,52%{border-color:rgba(255,255,255,.9)}58%,80%{border-color:#58CC02}62%{filter:drop-shadow(0 0 6px #58CC02)}100%{border-color:#58CC02}}
.bk-scan{padding:0!important;background:#000}.bk-vid,.bk-draw{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.bk-draw{pointer-events:none}
.bk-flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}.bk-flash.go{animation:bkFlash .45s ease-out}@keyframes bkFlash{0%{opacity:.85}100%{opacity:0}}
.bk-top{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:calc(env(safe-area-inset-top) + 12px) 14px 12px;background:linear-gradient(rgba(0,0,0,.55),transparent)}
.bk-hint{font:800 15px var(--body);color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6);text-align:center;flex:1}
.bk-auto{border:2px solid rgba(255,255,255,.5);background:rgba(0,0,0,.3);color:#fff;border-radius:999px;padding:6px 12px;font:800 13px var(--body);cursor:pointer}.bk-auto.on{border-color:#58CC02;color:#58CC02}
.bk-bot{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-around;padding:18px 14px calc(env(safe-area-inset-bottom) + 22px);background:linear-gradient(transparent,rgba(0,0,0,.65))}
.bk-shut{width:78px;height:78px;border-radius:50%;border:5px solid #fff;background:none;padding:5px;cursor:pointer}.bk-shut i{display:block;width:100%;height:100%;border-radius:50%;background:#fff;transition:transform .1s}.bk-shut:active i{transform:scale(.88)}
.bk-side{width:70px;display:flex;flex-direction:column;align-items:center;gap:4px;border:0;background:none;color:#fff;cursor:pointer}.bk-side small{font:800 12px var(--body)}
.bk-stack{position:relative;width:46px;height:56px}.bk-stack img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:6px;border:2px solid #fff;transform:rotate(calc(var(--i) * -7deg)) translate(calc(var(--i) * -3px),0);box-shadow:0 2px 8px rgba(0,0,0,.4);animation:bkIn .4s ease-out}
.bk-stack em{position:absolute;right:-8px;top:-8px;background:#58CC02;color:#fff;font:900 12px var(--body);font-style:normal;min-width:22px;height:22px;border-radius:11px;display:grid;place-items:center;z-index:2}
@keyframes bkIn{from{transform:translate(-120px,-260px) scale(2.2);opacity:.6}}
.bk-done small{color:#58CC02}
.bk-scan.nocam{background:#141312}.bk-scan.nocam .bk-shut{border-color:#58CC02}
.bk-how{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(20,19,18,.94);color:#fff;text-align:center;padding:30px;z-index:3}.bk-how[hidden]{display:none}
.bk-how b{font:900 24px var(--display)}.bk-how span{opacity:.75;max-width:300px;font-weight:700}.bk-how .btn{margin-top:14px;min-width:200px}
.bk-pages{position:relative;width:min(56vw,210px);aspect-ratio:3/4;margin:0 auto 14px}.bk-pages img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:top;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.45);transform:rotate(calc(var(--i) * 4deg)) translate(calc(var(--i) * 6px),calc(var(--i) * 4px));animation:bkRead 1.6s ease-in-out infinite alternate}
.bk-pages img:first-child{z-index:4}@keyframes bkRead{to{filter:brightness(1.06)}}
.bk-file .kc-vmid{gap:14px}.bk-ok{width:72px;height:72px;border-radius:50%;background:#58CC02;color:#fff;display:grid;place-items:center;margin:0 auto;animation:bkPop .45s cubic-bezier(.2,1.6,.4,1)}@keyframes bkPop{from{transform:scale(.3);opacity:0}}
.bk-res{display:flex;gap:14px;align-items:center;text-align:left;background:rgba(255,255,255,.08);padding:12px;border-radius:18px;width:100%}.bk-res img{width:64px;height:84px;object-fit:cover;object-position:top;border-radius:8px;flex:none}
.bk-rt{font:900 19px var(--display)}.bk-rs{opacity:.7;font-weight:700;font-size:14px}.bk-fold{margin-top:6px;display:inline-block;background:rgba(88,204,2,.2);color:#9be15d;padding:4px 10px;border-radius:999px;font-weight:800;font-size:13px}
.bk-task{display:flex;flex-direction:column;gap:3px;text-align:left;width:100%;padding:12px 14px;border-radius:16px;background:rgba(245,165,36,.16);border:2px solid rgba(245,165,36,.5)}.bk-task span{opacity:.8;font-size:13.5px;font-weight:600}.bk-task.done{opacity:.55;background:var(--panel-2);border-color:var(--line)}
.bk-task .btn{margin-top:8px;align-self:flex-start}.bk-copy{align-self:flex-start;border:0;background:none;color:inherit;opacity:.85;font:700 13px var(--mono,monospace);padding:2px 0;cursor:pointer}
.bk-warn{background:rgba(229,72,77,.15);padding:10px 12px;border-radius:12px;font-size:13.5px;text-align:left}
.bk-q{width:100%;text-align:left}.bk-q b{display:block;margin-bottom:6px}.bk-chips{display:flex;flex-wrap:wrap;gap:6px}
.bk-labels{display:flex;flex-wrap:wrap;gap:5px;justify-content:center}.bk-labels>*{font:700 12px var(--body);padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.1);color:inherit;border:0}
.bk-sheet .bk-labels{justify-content:flex-start;margin:10px 0}.bk-sheet .bk-labels>*{background:var(--panel-2);cursor:pointer}
.bk-two{display:flex;gap:10px;width:100%}.bk-two .btn{flex:1}.bk-two .btn.ghost{color:#fff;border-color:rgba(255,255,255,.3)}
.bk-big{display:block;position:relative;width:100%;max-height:300px;overflow:hidden;border:0;padding:0;border-radius:16px;background:#fff;cursor:pointer}.bk-big img{width:100%;display:block}
.bk-big span{position:absolute;left:10px;bottom:10px;display:flex;align-items:center;gap:6px;background:rgba(0,0,0,.7);color:#fff;font:800 13px var(--body);padding:6px 10px;border-radius:999px}
.bk-st{font:900 21px var(--display);margin-top:12px}.bk-meta{color:var(--muted);font-weight:700}.bk-dates{display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0;font-size:13px;color:var(--muted)}.bk-dates b{color:var(--fg)}
.bk-sheet .bk-task{margin:10px 0;color:var(--fg)}.bk-sum{line-height:1.45;margin:10px 0}.bk-row{display:flex;align-items:center;gap:10px;justify-content:space-between;margin:8px 0}.bk-row span{color:var(--muted);font-weight:700}
.bk-text summary{cursor:pointer;font-weight:800;margin:8px 0}.bk-text div{white-space:pre-wrap;font-size:13.5px;line-height:1.45;max-height:50vh;overflow:auto}
.bk-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.bk-acts .btn{display:inline-flex;align-items:center;gap:6px}.bk-acts .btn.bad{background:var(--bad,#E5484D);color:#fff}
.bk-flist{display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto}.bk-flist button{text-align:left;padding:11px 12px;border-radius:12px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:700 15px var(--body);cursor:pointer}.bk-flist button.on{border-color:var(--go)}
.bk-newf{display:flex;gap:8px;margin-top:10px}.bk-newf input{flex:1;min-width:0;padding:11px;border-radius:12px;border:2px solid var(--line);background:var(--panel-2);color:var(--fg);font:600 16px var(--body)}
`;
  document.head.appendChild(css);
})();

/* ===== Online party games: everyone on their own phone, like a chess invite.
   One phone hosts (it runs the game), the others join by link, QR code, 5-letter code or a friend invite.
   Each phone only shows its own part: your card, your role, your vote.
   Transport: a Supabase realtime channel per lobby (broadcast for messages, presence for who's connected).
   The host sends every phone a small "view" (plain text and choices, no HTML), phones send back taps. ===== */
const PNet = (() => {
  const {T} = PG;
  const me = (() => { let id = null; try { id = sessionStorage.getItem("chessnat-pid"); } catch(e) {} if (!id){ id = Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem("chessnat-pid", id); } catch(e) {} } return id; })();
  const ok = () => !!(window.ChessSite && window.ChessSite.sb);
  const ALPHA = "abcdefghjkmnpqrstuvwxyz23456789";
  const newCode = () => Array.from({length: 5}, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("");
  const link = code => location.origin + "/#p-" + code;
  /* what this phone's app can do in a lobby: "rdy" = it has the ready button. A phone with an older app version can't say
     "ready", so the host doesn't wait for it */
  const CAP = ["rdy"];

  /* one realtime channel; reconnects by itself when the phone comes back from the background */
  function open(code, {onMsg, onPeers, onConn}){
    const sb = window.ChessSite.sb; let cur = null, dead = false, live = false;
    const sub = () => {
      const ch = sb.channel("chessnat-party-" + code, {config: {broadcast: {self: false, ack: false}, presence: {key: me}}}); cur = ch;
      ch.on("broadcast", {event: "m"}, ({payload}) => { if (ch === cur && payload) onMsg(payload); });
      ch.on("presence", {event: "sync"}, () => { if (ch === cur) try { onPeers(Object.keys(ch.presenceState())); } catch(e) {} });
      ch.subscribe(async st => { if (ch !== cur) return; live = st === "SUBSCRIBED"; onConn(live);
        if (live){ try { await ch.track({t: Date.now()}); } catch(e) {} }
        else if (!dead && /ERROR|TIMED_OUT|CLOSED/.test(st)) setTimeout(revive, 1500); });
    };
    const revive = () => { if (dead || (cur && cur.state === "joined")) return; const old = cur; cur = null; try { sb.removeChannel(old); } catch(e) {} sub(); };
    const vis = () => { if (!document.hidden) revive(); };
    document.addEventListener("visibilitychange", vis); window.addEventListener("online", revive);
    sub();
    return {send(m){ if (cur && live) cur.send({type: "broadcast", event: "m", payload: m}).catch(() => {}); }, get live(){ return live; },
      close(){ dead = true; document.removeEventListener("visibilitychange", vis); window.removeEventListener("online", revive); const c = cur; cur = null; try { c.untrack(); } catch(e) {} try { sb.removeChannel(c); } catch(e) {} }};
  }

  /* ---------- the running party (survives switching screens) ---------- */
  let P = null;
  const myName = () => (PG.st.myName || (typeof S !== "undefined" && S.name && S.name !== "You" ? S.name : "") || "").slice(0, 16);

  /* --- host --- */
  /* the game a new lobby starts with: the one played last (Nathan: "default in der Lobby, die man zuletzt gespielt hat") */
  const lastGame = () => { const g = PG.st.lobbyGame; return g && (g === "chess" || PG.online[g] || PG.games.some(x => x.id === g)) ? g : "song"; };
  function host(game){
    leave(true);
    const code = newCode(); game = game || lastGame(); PG.st.lobbyGame = game; PG.persist();
    P = {code, isHost: true, game: game || "imposter", opts: Object.assign({}, defaults(game || "imposter"), (PG.st.onOpts || {})[game || "imposter"] || {}), roster: [{id: me, name: myName() || T("Host", "Gastgeber"), av: myAv(), uid: (typeof Social !== "undefined" && Social.me) || null, cap: CAP}], on: new Set([me]), G: null, seq: 0, view: null, last: Date.now(), lob: {rdy: {}, d: {}, v: {}, ep: 1},
      /* private until you invite someone or someone joins: friends don't see "In the lobby" for every visit of the tab */
      pub: false};
    start(); save(); return P;
  }
  /* practice: just you and the bots, on this phone only (works offline too) */
  function practice(game, extra){
    leave(true);
    P = {code: "solo", solo: true, isHost: true, game, opts: Object.assign({}, defaults(game), (PG.st.onOpts || {})[game] || {}, extra || {}, (PG.st.soloOpts || {})[game] || {}), roster: [{id: me, name: myName() || T("You", "Du"), av: myAv(), uid: null}], on: new Set([me]), G: null, seq: 0, view: null, last: Date.now()};
    start(); begin(); return P;
  }
  function resume(){
    try { const r = JSON.parse(sessionStorage.getItem("chessnat-party-host") || "null"); if (!r || Date.now() - r.t > 3 * 3600e3) return false;
      /* go on counting from where the host stopped: the phones skip messages that look older than the last one they got */
      P = Object.assign(r.P, {isHost: true, on: new Set([me]), seq: (+r.P.seq || 0) + 10, view: null}); P.lob = P.lob || {rdy: {}, d: {}, v: {}, ep: 1}; start(); return true; } catch(e) { return false; }
  }
  const save = () => { if (!P || !P.isHost || P.solo) return; try { const {conn, on, timer, beat, ...rest} = P; sessionStorage.setItem("chessnat-party-host", JSON.stringify({t: Date.now(), P: rest})); } catch(e) {} };
  const eng = () => P && PG.online[P.game];
  const nameOf = id => { const L = P.roster || (P.msg && P.msg.players) || []; const r = L.find(x => x.id === id); return r ? r.name : "?"; };

  function start(){
    if (P.solo) P.conn = {send(){}, live: true, close(){}};
    else P.conn = open(P.code, {
      onMsg: m => { if (!P) return; if (m && m.t === "host") return clientMsg(m); P.isHost ? hostMsg(m) : clientMsg(m); },
      onPeers: ids => { if (!P) return; P.on = new Set(ids.concat(me)); if (P.isHost){ seen(); push(); } else redraw(); },
      onConn: live => { if (!P) return; if (live){ if (P.isHost) push(true); else hello(); } redraw(); }});
    beat();
  }
  function beat(){
    clearInterval(P.beat);
    if (P.isHost){
      P.beat = setInterval(() => { if (!P || !P.isHost) return; const e = eng(); let ch = false; seen();
        if (P.G && e && e.tick){ try { ch = !!e.tick(P.G, api()); } catch(err) { console.error(err); } }
        /* someone who has been gone for a while is out of the running round; back again (the phone was in the background),
           they play on (Nathan: nobody is thrown out of a round for answering a message) */
        if (P.G && !P.solo && e && e.gone){ P.offT = P.offT || {}; P.roster.forEach(r => { if (r.id === me || P.on.has(r.id)){ delete P.offT[r.id];
            if (e.back && P.G.ids.includes(r.id) && P.G.s && P.G.s.out && P.G.s.out[r.id]){ try { e.back(P.G, r.id, api()); } catch(err) {} ch = true; } return; }
          if (!P.offT[r.id]) P.offT[r.id] = Date.now(); else if (Date.now() - P.offT[r.id] > 45000 && P.G.ids.includes(r.id)){ try { e.gone(P.G, r.id, api()); } catch(err) {} ch = true; } }); }
        if (ch || Date.now() - (P.sent || 0) > 2500) push(true); }, 1000);
    } else {
      P.beat = setInterval(() => { if (!P || P.isHost) return; if (!P.gotMe || Date.now() - P.last > 6000) hello();
        /* the host is gone without a word: the first one still here takes over, everyone goes back to the lobby. A host who only
           switched apps for a moment (to send the link) gets time: 20 s in the lobby, 45 s while a round runs */
        const m = P.msg; if (m && Date.now() - P.last > (m.lobby ? 20000 : 45000) && !P.on.has(m.host)){ const left = m.players.filter(x => x.id !== m.host && (P.on.has(x.id) || x.id === me)).map(x => x.id).sort(); if (left[0] === me) takeOver({roster: m.players.filter(x => x.id !== m.host).map(x => ({id: x.id, name: x.name, av: x.av, uid: x.uid})), game: m.game, opts: m.opts, G: null, seq: m.seq + 5}, m.host); } }, 3000);
    }
  }
  /* the host hands the party to someone else when leaving */
  function takeOver(snap, old){
    if (!P) return; P.isHost = true; P.game = snap.game; P.opts = snap.opts || defaults(snap.game); P.roster = (snap.roster || []).map(r => r.id === old ? Object.assign({}, r, {gone: 1}) : r); if (!P.roster.some(r => r.id === me)) P.roster.unshift({id: me, name: P.name || myName() || T("Host", "Gastgeber"), av: myAv(), uid: (typeof Social !== "undefined" && Social.me) || null, cap: CAP});
    P.G = snap.G || null; P.seq = snap.seq || 0; P.on = P.on || new Set([me]); P.on.add(me); P.view = null;
    /* the lobby wishes and "ready"s were on the old host's phone: the others send theirs again by themselves (see clientMsg) */
    P.lob = {rdy: {}, d: {}, v: {}, ep: 1}; P.pub = true; if (P.myLob) lobIn(me, Object.assign({d: P.myLob.d}, P.myLob.v ? {v: P.myLob.v} : {}));
    if (P.G){ P.G.host = me; const e = eng(); if (e && e.gone) try { e.gone(P.G, old, api()); } catch(err) {} }
    beat(); save(); push(true); toast(T("You're the host now.", "Du bist jetzt Gastgeber."), 2500); }
  function hostMsg(m){
    if (!m || m.code !== P.code) return;
    if (m.t === "mv" || m.t === "mvb"){ PG.onMv && PG.onMv(m); return; }
    if (/^a(m|mb|s|h|hp|fl|br|cu|cg|em|ch|cr)$/.test(m.t)){ PG.onArena && PG.onArena(m); return; }
    if (m.t === "rtc"){ PVoice.onMsg(m); return; }
    /* another phone runs this lobby (it took over while this one was in the background): this phone joins it as a player */
    if (m.t === "v"){ if (m.host !== me && Array.isArray(m.players) && (m.seq > P.seq || (m.seq === P.seq && m.host < me))) demote(m); return; }
    if (m.t === "lob"){ lobIn(m.id, m); return; }
    if (m.t === "hi"){ const n = String(m.name || "").replace(/\s+/g, " ").trim().slice(0, 16) || T("Player", "Spieler");
      let r = P.roster.find(x => x.id === m.id); const uid = typeof m.uid === "string" && /^[0-9a-f-]{36}$/.test(m.uid) ? m.uid : null;
      const av = m.av && typeof m.av === "object" && JSON.stringify(m.av).length < 1500 ? m.av : null, cap = Array.isArray(m.cap) ? m.cap.filter(x => typeof x === "string").slice(0, 8) : [];
      /* the same person again with a new phone id (the app was closed and opened again): the old, greyed-out place in the lobby is
         theirs, not a second one (Nathan had to remove a ghost of Pupsi by hand) */
      if (!r && uid){ const old = P.roster.find(x => x.uid === uid && x.id !== m.id && x.id !== me && !P.on.has(x.id) && !(P.G && P.G.ids.includes(x.id)));
        if (old){ P.roster = P.roster.filter(x => x !== old); const L = P.lob; if (L){ if (L.d[old.id] && !L.d[m.id]) L.d[m.id] = L.d[old.id]; delete L.d[old.id]; delete L.rdy[old.id]; delete L.v[old.id]; } } }
      if (r){ r.name = uniq(n, m.id); r.uid = uid; r.av = av; r.cap = cap; r.gone = 0; r.seen = Date.now(); if (P.on) P.on.add(m.id); } else { if (P.roster.length >= 24) return; P.roster.push({id: m.id, name: uniq(n, m.id), uid, av, cap, seen: Date.now()}); if (P.on) P.on.add(m.id); Sound.blub ? Sound.blub() : Sound.tap(); PG.vib(20); }
      push(true); }
    else if (m.t === "act" && P.G){ const e = eng(); if (!e) return; try { e.act(P.G, m.id, m.a || {}, api()); } catch(err) { console.error(err); } push(); }
    else if (m.t === "bye"){ const inG = P.G && P.G.ids.includes(m.id); if (inG){ const e = eng(); if (e && e.gone) try { e.gone(P.G, m.id, api()); } catch(err) {} const r = P.roster.find(x => x.id === m.id); if (r) r.gone = 1; } P.roster = P.roster.filter(x => x.id !== m.id || inG); if (P.on) P.on.delete(m.id); push(true); }
  }
  const uniq = (n, id) => { let k = n, i = 2; while (P.roster.some(x => x.id !== id && x.name.toLowerCase() === k.toLowerCase())) k = n + " " + i++; return k; };
  /* what the engines get to work with */
  function api(){
    return {T, me, now: () => Date.now(), av: id => { const r = P.roster.find(x => x.id === id); return r && r.av; }, name: id => nameOf(id), push: () => push(), online: id => P.on.has(id), roster: () => P.roster.slice(),
      /* what each player set in the lobby (e.g. their music wish) */
      lob: id => (P.lob && P.lob.d[id]) || null};
  }
  /* ---------- the lobby: every player says "ready" and can set things of their own (a music wish, a playlist).
     The phones send it to the host ({t: "lob"}); the host keeps it and shows everyone who is ready. Each phone keeps what it sent
     (P.myLob) and sends it again when the host doesn't show it (a new host after a takeover, a lost message) ---------- */
  function lobIn(id, m){
    if (!P || !P.isHost || !P.roster.some(r => r.id === id)) return; const L = P.lob = P.lob || {rdy: {}, d: {}, v: {}, ep: 1};
    if (typeof m.rdy === "boolean" && !P.G){ if (m.rdy) L.rdy[id] = 1; else delete L.rdy[id]; }
    if (m.d && typeof m.d === "object" && !Array.isArray(m.d)){ let j = ""; try { j = JSON.stringify(m.d); } catch(e) {}
      if (j && j.length < 40000){ L.d[id] = Object.assign({}, L.d[id] || {}, m.d); if (m.v != null) L.v[id] = +m.v || 0; } }
    push();
  }
  function lobSet(x){ if (!P || P.solo) return; const L = P.myLob = P.myLob || {rdy: false, d: {}, v: 0}, out = {};
    /* "ready" counts for this round of the lobby only (a new game picked or a game played: everyone says it again) */
    if ("rdy" in x){ L.rdy = !!x.rdy; L.ep = P.isHost ? (P.lob && P.lob.ep) || 1 : (P.msg && P.msg.rep) || 0; out.rdy = L.rdy; }
    if (x.d){ Object.assign(L.d, x.d); L.v++; out.d = x.d; out.v = L.v; }
    P.lobT = Date.now();
    if (P.isHost) lobIn(me, out); else P.conn.send(Object.assign({t: "lob", code: P.code, id: me}, out)); }
  /* the host lost what this phone set: send it again (at most every 3 s) */
  function lobHeal(m){ const L = P.myLob, mine = m.lobby && m.players.find(p => p.id === me); if (!L || !mine || Date.now() - (P.lobT || 0) < 3000) return;
    if (L.rdy && L.ep !== m.rep) L.rdy = false;
    const out = {}; if (!!mine.rdy !== !!L.rdy) out.rdy = !!L.rdy; if (L.v && (mine.lv || 0) !== L.v){ out.d = L.d; out.v = L.v; }
    if (Object.keys(out).length){ P.lobT = Date.now(); P.conn.send(Object.assign({t: "lob", code: P.code, id: me}, out)); } }
  /* someone the lobby hasn't seen for a while: their place goes when the round ends */
  const seen = () => { const t = Date.now(); P.roster.forEach(r => { if (P.on.has(r.id)) r.seen = t; }); };
  const keep = r => !r.gone && (r.id === me || P.on.has(r.id) || Date.now() - (r.seen || 0) < 90000);
  let pushT = null;
  function push(now){
    if (!P || !P.isHost) return;
    if (!now){ if (pushT) return; pushT = setTimeout(() => { pushT = null; push(true); }, 60); return; }
    /* the game is over: back to the lobby, with the result of the game for everyone's screen */
    if (P.G && P.G.s && P.G.s.toLobby){ P.res = P.G.s.res || null; P.G = null; P.roster = P.roster.filter(keep); }
    const e = eng(), views = {}, L = P.lob || {rdy: {}, d: {}, v: {}, ep: 1};
    if (P.roster.length > 1) P.pub = true;
    if (P.G && e){ P.roster.forEach(r => { let v; try { v = P.G.ids.includes(r.id) ? e.view(P.G, r.id, api()) : spect(); } catch(err) { console.error(err); v = {say: "…"}; } views[r.id] = v; }); }
    const pub = d => { try { return d && e && e.lobPub ? e.lobPub(d) : null; } catch(err) { return null; } };
    const msg = {t: "v", code: P.code, seq: ++P.seq, host: me, game: P.game, opts: P.opts, lobby: !P.G, players: P.roster.map(r => ({id: r.id, name: r.name, on: P.on.has(r.id), uid: r.uid || null, av: r.av || null,
      rdy: !!L.rdy[r.id], lv: L.v[r.id] || 0, lw: pub(L.d[r.id]), cap: r.cap || []})), views, rep: L.ep || 1};
    if (!P.G && P.res) msg.res = P.res;
    P.conn && P.conn.send(msg); P.sent = Date.now(); P.msg = msg; save(); redraw();
  }
  /* another phone runs the lobby now (it took over while this one was away): go on there as a player */
  function demote(m){
    const r = P.roster.find(x => x.id === me); P.isHost = false; P.G = null; P.name = P.name || (r && r.name) || myName(); P.msg = m; P.last = Date.now(); P.gotMe = m.players.some(p => p.id === me); P.game = m.game;
    try { sessionStorage.removeItem("chessnat-party-host"); } catch(e) {} beat(); hello(); redraw(); toast(T("Someone else runs the lobby now.", "Jemand anderes leitet jetzt die Lobby."), 2500);
  }
  const spect = () => ({k: "spect", emo: "👀", say: T("A round is running. You're in from the next round.", "Gerade läuft eine Runde. Ab der nächsten bist du dabei.")});

  /* --- client --- */
  function join(code, name){
    leave(true);
    P = {code: code.toLowerCase(), isHost: false, name, msg: null, last: Date.now(), gotMe: false, on: new Set([me])};
    PG.st.myName = name; PG.persist(); start(); return P;
  }
  const myAv = () => { try { const a = typeof myAvatar === "function" ? myAvatar() : null; const j = a ? JSON.stringify(a) : ""; return j && j.length < 1500 ? JSON.parse(j) : null; } catch(e) { return null; } };
  const hello = () => { if (P && !P.isHost) P.conn.send({t: "hi", code: P.code, id: me, name: P.name, av: myAv(), uid: (typeof Social !== "undefined" && Social.me) || null, cap: CAP}); };
  function clientMsg(m){
    if (!m || m.code !== P.code) return;
    if (m.t === "mv" || m.t === "mvb"){ PG.onMv && PG.onMv(m); return; }
    if (/^a(m|mb|s|h|hp|fl|br|cu|cg|em|ch|cr)$/.test(m.t)){ PG.onArena && PG.onArena(m); return; }
    if (m.t === "rtc"){ PVoice.onMsg(m); return; }
    if (m.t === "host"){ if (m.to === me && m.snap) takeOver(m.snap, m.id); return; }
    if (m.t === "v"){ if (P.isHost) return; if (P.msg && m.seq < P.msg.seq && m.host === P.msg.host && P.msg.seq - m.seq < 50) return;
      /* an old host that comes back from the background still sends for a moment: the one that took over (newer, still here) counts */
      if (P.msg && m.host !== P.msg.host && P.on.has(P.msg.host) && m.seq < P.msg.seq) return;
      P.msg = m; P.last = Date.now(); P.gotMe = m.players.some(p => p.id === me); P.game = m.game;
      /* a round started or another game was picked: "ready" is used up, everyone says it again */
      if (P.myLob && P.myLob.rdy && P.myLob.ep !== m.rep) P.myLob.rdy = false; if (m.lobby) lobHeal(m);
      redraw(); }
    else if (m.t === "kick" && m.id === me){ leave(true); toast(T("The host removed you from the lobby.", "Der Gastgeber hat dich aus der Lobby entfernt."), 3500); if (App.route === "lobby") App.go("home"); }
    else if (m.t === "end" && (!P.msg || m.id === P.msg.host || !m.id)){ leave(true); toast(T("The host closed the lobby.", "Der Gastgeber hat die Lobby geschlossen."), 3500); if (App.route === "lobby") App.go("home"); }
  }
  function act(a){ if (!P) return; if (P.isHost){ const e = eng(); if (P.G && e){ try { e.act(P.G, me, a, api()); } catch(err) { console.error(err); } push(); } } else P.conn.send({t: "act", code: P.code, id: me, a}); }

  function leave(quiet){
    if (!P) return;
    if (!quiet && !P.solo){ PG.st.left = {c: P.code, t: Date.now()}; PG.persist(); }
    try { if (P.isHost && !P.solo){ const next = P.roster.filter(r => r.id !== me && P.on.has(r.id) && !r.gone)[0];
        if (next){ const G = P.G ? JSON.parse(JSON.stringify(P.G)) : null; P.conn.send({t: "host", code: P.code, id: me, to: next.id, snap: {roster: P.roster.map(r => r.id === me ? Object.assign({}, r, {gone: 1}) : r), game: P.game, opts: P.opts, G, seq: P.seq + 5}}); }
        else P.conn && P.conn.send({t: "end", code: P.code, id: me}); }
      else if (!P.isHost) P.conn && P.conn.send({t: "bye", code: P.code, id: me}); } catch(e) {}
    clearInterval(P.beat); const c = P.conn; P = null; setTimeout(() => c && c.close(), 300);
    try { if (typeof PVoice !== "undefined" && PVoice.on && !PVoice.viaSet) PVoice.stop(); } catch(e) {}
    try { sessionStorage.removeItem("chessnat-party-host"); } catch(e) {}
    PG.awake(false); if (PG.custom) Object.values(PG.custom).forEach(c => c.stop && c.stop()); pill(); if (!quiet) redraw();
  }

  /* host controls */
  function setGame(g){ if (!P || !P.isHost) return; P.game = g; P.opts = Object.assign({}, defaults(g), (PG.st.onOpts || {})[g] || {}); PG.st.lobbyGame = g; PG.persist(); newRound(); push(); }
  /* everyone taps "ready" again */
  const newRound = () => { P.lob = P.lob || {rdy: {}, d: {}, v: {}, ep: 1}; P.lob.rdy = {}; P.lob.ep = (P.lob.ep || 1) + 1; };
  const defaults = g => { const e = PG.online[g]; const o = {}; (e && e.opts || []).forEach(x => { o[x.k] = x.d; }); return o; };
  function setOpt(k, v){ if (!P || !P.isHost) return; P.opts[k] = v; const key = P.solo ? "soloOpts" : "onOpts"; PG.st[key] = PG.st[key] || {}; PG.st[key][P.game] = Object.assign({}, P.opts); PG.persist(); push(); }
  function begin(){
    const e = eng(); if (!e) return;
    const ids = P.roster.filter(r => P.on.has(r.id)).map(r => r.id);
    const extra = e.extra ? e.extra(Object.assign({}, defaults(P.game), P.opts), !!P.solo) : 0;
    const min = e.minFor ? e.minFor(P.opts) : e.min; if (ids.length + extra < min) return toast(T(`${min} players needed (bots count).`, `Mindestens ${min} Spieler nötig (Bots zählen mit).`));
    if (e.max && ids.length > e.max) return toast(T(`At most ${e.max} players.`, `Höchstens ${e.max} Spieler.`));
    /* a game with a ready button starts only when everyone in the lobby has said "ready" (the host starts it) */
    const wait = notReady(); if (wait.length) return toast(T(`Waiting for ${wait.map(r => r.name).join(", ")}`, `Warte auf ${wait.map(r => r.name).join(", ")}`));
    P.G = {ids, host: me, solo: !!P.solo, opts: Object.assign({}, defaults(P.game), P.opts), s: {}, sk: 0};
    try { e.start(P.G, api()); } catch(err) { console.error(err); P.G = null; return toast("Error: " + err.message); }
    newRound(); P.res = null; P.pub = true; PG.st.lobbyGame = P.game; PG.persist();
    PG.awake(true); push();
  }
  /* who still has to tap "ready": everyone here except the host (phones with an older app can't, the host doesn't wait for them) */
  function notReady(){ const e = eng(); if (!P || P.solo || !e || e.noReady) return [];
    return P.roster.filter(r => r.id !== me && !r.gone && P.on.has(r.id) && (r.cap || []).includes("rdy") && !(P.lob && P.lob.rdy[r.id])); }
  function toLobby(){ if (!P || !P.isHost) return; P.G = null; P.roster = P.roster.filter(keep); push(); }
  function kick(id){ if (!P || !P.isHost || id === me) return; P.roster = P.roster.filter(r => r.id !== id); P.conn.send({t: "kick", code: P.code, id}); push(); }

  /* the one place that draws: the lobby screen, if it's open; otherwise the little "back to the game" pill */
  function redraw(){ pill(); if (App.route === "lobby" && Views.lobby.draw) Views.lobby.draw(); }
  function pill(){
    let el = document.querySelector(".pg-pill");
    /* not over a game started from the lobby (live chess, a game on one phone): the "Play" tab leads back */
    if (!P || ["lobby", "friend", "party"].includes(App.route) || (P.isHost && !P.pub && !P.G)){ if (el) el.remove(); return; }
    if (!el){ el = document.createElement("button"); el.className = "pg-pill"; el.onclick = () => App.go("lobby"); document.body.appendChild(el); }
    const g = PG.games.find(x => x.id === P.game);
    el.innerHTML = `${icon("users", 18)}<span>${(P.isHost ? P.G : P.msg && !P.msg.lobby) ? T("Back to the game", "Zurück zum Spiel") : T("Back to the lobby", "Zurück zur Lobby")}${g ? " · " + PG.h(T(g.name[0], g.name[1])) : ""}</span>`;
  }
  window.addEventListener("chessnat:route", pill);

  /* someone opened an invite link */
  const fromHash = h => { const m = /^#?p-([a-z0-9]{4,12})$/i.exec(h || ""); return m ? m[1].toLowerCase() : null; };
  const refresh = () => { if (!P) return; if (P.isHost){ const r = P.roster.find(x => x.id === me); if (r){ r.av = myAv(); r.name = myName() || r.name; } push(); } else hello(); };
  const raw = m => { if (P && P.conn) P.conn.send(Object.assign({code: P.code, id: me}, m)); };
  /* someone was invited or the link was shared: the lobby is visible now */
  const publish = () => { if (P && !P.pub){ P.pub = true; save(); pill(); } };
  return {refresh, practice, raw, me, ok, link, newCode, host, resume, join, act, leave, setGame, setOpt, begin, toLobby, kick, fromHash, get P(){ return P; }, nameOf: id => P ? nameOf(id) : "", myName, defaults, lobSet, notReady, lastGame, publish};
})();
PG.online = {};

/* ---------- the iPhone's audio session (Safari 16.4+, navigator.audioSession): by default sound from a web page counts as
   "ambient" and the silent switch mutes it. A game with music says "playback" (plays like a music app, also on silent),
   the voice chat "play-and-record" (like a call). Back to "auto" when nothing of it runs. Other phones: nothing happens. ---------- */
PG.audio = (() => { let want = {}; const set = t => { try { const a = navigator.audioSession; if (a && a.type !== t){ a.type = t;
      /* the iPhone switches the sound hardware (call vs. music, another sample rate): a player made before keeps the old rate and
         crackles, so the app's sound-effects player starts fresh with the next sound */
      if (typeof Sound !== "undefined" && Sound.ac){ const old = Sound.ac; Sound.ac = null; Sound.bus = null; try { old.close(); } catch(e) {} } } } catch(e) {} };
  const apply = () => set(want.voice ? "play-and-record" : want.music ? "playback" : "auto");
  return {music(on){ want.music = !!on; apply(); }, voice(on){ want.voice = !!on; apply(); }, get type(){ try { return navigator.audioSession ? navigator.audioSession.type : null; } catch(e) { return null; } }}; })();

/* ---------- voice chat: every phone talks straight to every other phone (WebRTC); the party channel only carries the hand-shake.
   The game decides when your microphone is open (e.g. only in meetings, and never when you're dead). ---------- */
const PVoice = (() => {
  const STUN = [{urls: "stun:stun.l.google.com:19302"}, {urls: "stun:stun.cloudflare.com:3478"}];
  /* phones on mobile data or behind strict routers can't reach each other directly: a TURN relay passes the audio through.
     Open Relay's shared-secret TURN; the short-lived login is made here (HMAC of the expiry), so there's nothing to sign up for. */
  let ICE = STUN, iceAt = 0;
  async function iceServers(){
    if (ICE !== STUN && Date.now() - iceAt < 6 * 3600e3) return ICE;
    try { const user = Math.floor(Date.now() / 1000 + 24 * 3600) + ":chessnat", enc = new TextEncoder();
      const k = await crypto.subtle.importKey("raw", enc.encode("openrelayprojectsecret"), {name: "HMAC", hash: "SHA-1"}, false, ["sign"]);
      const cred = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(user))))), H = "staticauth.openrelay.metered.ca";
      ICE = [STUN[0], {urls: [`turn:${H}:80`, `turn:${H}:443?transport=tcp`, `turns:${H}:443?transport=tcp`], username: user, credential: cred}]; iceAt = Date.now(); } catch(e) { ICE = STUN; }
    return ICE;
  }
  const log = (n, m) => { try { if (typeof Track !== "undefined") Track.push("voice", n, m); } catch(e) {} };
  let stream = null, keep = null, keepT = 0, on = false, starting = null, mic = false, mute = false, pcs = {}, lastHi = 0, hiT = 0, lvT = 0;
  const level = {}, an = {};
  /* the hand-shake normally travels over the party channel; watching a friend's board brings its own channel (via) */
  let tx = null;
  const send = (to, d) => tx ? tx({t: "rtc", to, d}) : PNet.raw({t: "rtc", to, d});
  const me = () => PNet.me;
  async function start(){
    if (on || starting) return starting; if (!navigator.mediaDevices || !window.RTCPeerConnection) return false;
    /* the microphone is asked for once: the stream stays with the app (muted) between lobby and rounds, so the phone doesn't ask again every game */
    PG.audio.voice(true);
    starting = (async () => { try { clearTimeout(keepT); if (keep && keep.getAudioTracks().some(t => t.readyState === "live")) stream = keep; else { stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1}, video: false}); keep = stream; } }
      catch(e) { starting = null; PVoice.denied = true; PG.audio.voice(false); log("deny", {e: String(e && e.name || e).slice(0, 30)}); return false; }
      await iceServers(); log("start", {turn: ICE !== STUN ? 1 : 0});
      on = true; PVoice.denied = false; applyMic(); watch(me(), stream); send("*", {hi: 1}); lastHi = Date.now();
      hiT = setInterval(() => { if (on){ send("*", {hi: 1}); fix(); } }, 4000); lvT = setInterval(levels, 180); starting = null; return true; })();
    return starting;
  }
  function stop(){ if (!on && !starting) return; if (on) send("*", {bye: 1}); on = false; PG.audio.voice(false); clearInterval(hiT); clearInterval(lvT); Object.keys(pcs).forEach(close); if (stream) stream.getTracks().forEach(t => { t.enabled = false; }); stream = null; clearTimeout(keepT); keepT = setTimeout(() => { if (!on && keep){ keep.getTracks().forEach(t => t.stop()); keep = null; } }, 10 * 60e3); }
  /* 12 s after connecting, once: does sound really flow (bytes out and in, level of what comes in), is the voice playing.
     That tells "the line works but nobody hears" apart from "the microphone sends nothing" */
  function stat(id, x){ if (pcs[id] !== x || !x.pc) return; x.pc.getStats().then(r => { let out = 0, inn = 0, lvl = null; r.forEach(v => { if (v.type === "outbound-rtp" && v.kind === "audio") out += v.bytesSent || 0; if (v.type === "inbound-rtp" && v.kind === "audio"){ inn += v.bytesReceived || 0; if (v.audioLevel != null) lvl = Math.round(v.audioLevel * 1000) / 1000; } });
      const t = stream && stream.getAudioTracks()[0]; log("stat", {out, in: inn, lvl, mic: t ? t.readyState + (t.muted ? "/muted" : "") + (t.enabled ? "" : "/off") : "none", au: x.au ? (x.au.paused ? "paused" : "playing") : "none", sess: PG.audio.type}); }).catch(() => {}); }
  /* back from the background (iPhone stops the microphone there) or any tap: the microphone is fetched again if it ended,
     the others' voices play on */
  let fixing = false;
  async function fix(){ if (!on || fixing) return; PG.audio.voice(true); Object.values(pcs).forEach(x => { if (x.au && (x.au.paused || x.blocked)) x.au.play().then(() => { x.blocked = 0; }).catch(() => {}); });
    const t = stream && stream.getAudioTracks()[0]; if (t && t.readyState === "live") return; fixing = true;
    try { const ns = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1}, video: false}), nt = ns.getAudioTracks()[0];
      if (!on){ ns.getTracks().forEach(x => x.stop()); return; }
      if (stream) stream.getTracks().forEach(x => { try { x.stop(); } catch(e) {} }); stream = keep = ns; applyMic(); watch(me(), ns);
      Object.values(pcs).forEach(x => x.pc.getSenders().forEach(sd => { if (!sd.track || sd.track.kind === "audio") sd.replaceTrack(nt).catch(() => {}); })); log("revive", {was: t ? t.readyState : "none"}); }
    catch(e) { log("revive-fail", {e: String(e && e.name || e).slice(0, 30)}); } finally { fixing = false; } }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(fix, 700); });
  document.addEventListener("pointerdown", () => { if (on) fix(); }, true);
  function close(id){ const x = pcs[id]; if (!x) return; try { x.pc.close(); } catch(e) {} if (x.au){ x.au.srcObject = null; x.au.remove(); } delete pcs[id]; delete level[id]; delete an[id]; }
  function applyMic(){ if (stream) stream.getAudioTracks().forEach(t => { t.enabled = mic && !mute; }); }
  /* one fixed side makes the offer (the smaller id), so two phones never offer at the same time and get stuck */
  const offerer = id => me() < id;
  function peer(id){
    close(id);
    const pc = new RTCPeerConnection({iceServers: ICE}), x = pcs[id] = {pc, au: null, t: Date.now(), sid: Math.random().toString(36).slice(2, 8), rs: null, pend: [], q: Promise.resolve()};
    if (stream) stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = e => { if (e.candidate) send(id, {s: x.sid, r: x.rs, cand: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate}); };
    pc.ontrack = e => { const st = e.streams && e.streams[0] || new MediaStream([e.track]); if (!x.au){ x.au = document.createElement("audio"); x.au.autoplay = true; x.au.setAttribute("playsinline", ""); x.au.style.display = "none"; document.body.appendChild(x.au); }
      x.au.srcObject = st; x.au.play().then(() => { x.blocked = 0; }).catch(e => { x.blocked = 1; log("play-fail", {e: String(e && e.name || e).slice(0, 30)}); }); watch(id, st); };
    pc.onconnectionstatechange = () => { const s = pc.connectionState; if (pcs[id] !== x) return; if (s === "disconnected") x.dis = Date.now();
      if (s === "connected" && !x.up){ x.up = 1; setTimeout(() => stat(id, x), 12000); pc.getStats().then(r => { let pair = null; const L = {}; r.forEach(v => { L[v.id] = v; if (v.type === "candidate-pair" && v.nominated && v.state === "succeeded") pair = v; });
        log("up", {ms: Date.now() - x.t, l: pair && L[pair.localCandidateId] ? L[pair.localCandidateId].candidateType : "?", r: pair && L[pair.remoteCandidateId] ? L[pair.remoteCandidateId].candidateType : "?"}); }).catch(() => log("up", {ms: Date.now() - x.t})); }
      if (s === "failed"){ log("fail", {ms: Date.now() - x.t, up: x.up ? 1 : 0}); close(id); if (offerer(id)) offer(id); else send(id, {hi: 1}); } };
    return x;
  }
  /* the voice codec (Opus) as the other phone should send it: the settings in the description we send are our wishes for their
     encoder. No pauses in silence (usedtx=0: the comfort noise came and went as a hiss), lost packets made up from the next one
     (useinbandfec=1: no crackle when a packet is late), 40 kbit/s mono: clear speech */
  const tune = sdp => String(sdp).replace(/a=fmtp:(\d+) ([^\r\n]*)/g, (m, pt, p) => { if (!new RegExp("a=rtpmap:" + pt + " opus/", "i").test(sdp)) return m;
    const kv = {}; p.split(";").forEach(x => { const [k, v] = x.split("="); if (k && k.trim()) kv[k.trim()] = v; });
    Object.assign(kv, {usedtx: "0", useinbandfec: "1", maxaveragebitrate: "40000", stereo: "0", "sprop-stereo": "0"});
    return "a=fmtp:" + pt + " " + Object.entries(kv).map(([k, v]) => v == null ? k : k + "=" + v).join(";"); });
  /* the offerer starts a fresh connection and sends its offer */
  function offer(id){ const x = peer(id), pc = x.pc;
    x.q = x.q.then(async () => { try { await pc.setLocalDescription(await pc.createOffer()); if (pcs[id] === x) send(id, {s: x.sid, desc: {type: "offer", sdp: tune(pc.localDescription.sdp)}}); } catch(e) { console.warn("voice", e); } }); }
  /* who is talking right now. Before, every voice (and your own microphone) also went through an audio graph for a level meter;
     on the iPhone that made the voices crackle. Now the connection itself says how loud each voice is (the RTP level of the
     last packets), and your own level comes from what your phone sends */
  function watch(){}
  const nowMs = () => Date.now();
  let lvBusy = false;
  function levels(){
    Object.entries(pcs).forEach(([id, x]) => { try { const r = x.pc.getReceivers().find(q => q.track && q.track.kind === "audio"), S = r && r.getSynchronizationSources ? r.getSynchronizationSources() : [];
      const s2 = S[0]; const fresh = s2 && (Math.abs(nowMs() - s2.timestamp) < 700 || Math.abs(performance.now() - s2.timestamp) < 700 || Math.abs(performance.timeOrigin + performance.now() - s2.timestamp) < 700);
      level[id] = !!(fresh && s2.audioLevel > .03); } catch(e) { level[id] = false; } });
    /* my own level: from the sending side's statistics, at most every 360 ms */
    const x = Object.values(pcs).find(q => q.pc.connectionState === "connected"); if (!x || lvBusy || !mic || mute){ if (!mic || mute) level[me()] = false; return; }
    lvBusy = true; x.pc.getStats().then(r => { let a = null; r.forEach(v => { if (v.type === "media-source" && v.kind === "audio" && v.audioLevel != null) a = v.audioLevel; }); level[me()] = a != null && a > .04; }).catch(() => {}).finally(() => { setTimeout(() => { lvBusy = false; }, 180); }); }
  const heard = {};
  async function onMsg(m){
    if (m && m.id && m.id !== me() && m.d){ if (m.d.hi) heard[m.id] = Date.now(); else if (m.d.bye) delete heard[m.id]; }
    if (!on || !m || !m.id || m.id === me() || (m.to !== "*" && m.to !== me())) return; const d = m.d || {}, id = m.id;
    if (d.bye){ close(id); return; }
    let x = pcs[id];
    /* "I'm here": the offerer connects (again, if the last try is stuck); the other side just answers with its own hello */
    if (d.hi){ if (offerer(id)){ const st = x && x.pc.connectionState, age = x ? Date.now() - x.t : 0;
        if (!x || (st === "disconnected" ? Date.now() - x.dis > 6000 : st !== "connected" && age > (st === "connecting" ? 20000 : 9000))){ if (x) log("retry", {st}); offer(id); } }
      else if (!x) send(id, {hi: 1}); return; }
    if (d.desc && d.desc.type === "offer"){ if (offerer(id)) return; /* a new offer: always a fresh connection */ x = peer(id); x.rs = d.s; }
    else { if (!x || (d.r && d.r !== x.sid)) return; if (d.desc){ if (d.r !== x.sid) return; if (!x.rs) x.rs = d.s; } else if (x.rs && d.s !== x.rs) return; }
    const X = x; X.q = X.q.then(() => handle(X, d, id)); }
  /* one message at a time per connection, so a candidate never overtakes the offer it belongs to; early candidates wait for it */
  async function handle(x, d, id){ const pc = x.pc; if (pcs[id] !== x) return;
    try {
      if (d.desc){ if (d.desc.type === "answer" && pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(d.desc);
        if (d.desc.type === "offer"){ await pc.setLocalDescription(await pc.createAnswer()); if (pcs[id] === x) send(id, {s: x.sid, r: x.rs, desc: {type: "answer", sdp: tune(pc.localDescription.sdp)}}); }
        const P = x.pend; x.pend = []; for (const c of P){ try { await pc.addIceCandidate(c); } catch(e) {} } }
      else if (d.cand){ if (!pc.remoteDescription) x.pend.push(d.cand); else { try { await pc.addIceCandidate(d.cand); } catch(e) {} } }
    } catch(e) { console.warn("voice", e); }
  }
  return {start, stop, onMsg, via(f){ tx = f || null; }, get viaSet(){ return !!tx; }, others: () => Object.keys(heard).filter(id => Date.now() - heard[id] < 10000), get on(){ return on; }, get starting(){ return !!starting; }, denied: false,
    setMic(v){ mic = !!v; applyMic(); }, get mic(){ return mic; }, toggleMute(){ mute = !mute; applyMic(); return mute; }, get muted(){ return mute; },
    talking: id => !!level[id], _tune: tune, peers: () => Object.keys(pcs).filter(id => pcs[id].pc.connectionState === "connected"), get _pcs(){ return pcs; }};
})();

/* ---------- safe rendering of a view: plain text, *bold*, line breaks; never HTML from another phone ---------- */
const PView = (() => {
  const {T} = PG;
  const md = s => esc(String(s == null ? "" : s)).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  const SND = {night: () => { if (Sound.fx && Sound.fx()) [79, 76, 72, 67, 64].forEach((m, i) => Sound.note(m, i * .2, 1.4, .06, "bell")); },
    day: () => { if (Sound.fx && Sound.fx()){ [60, 64, 67, 72, 76].forEach((m, i) => Sound.note(m, i * .1, .7, .08, "marimba")); Sound.sparkle && Sound.sparkle(.5, 5, 0, .02); } },
    death: () => { Sound.play("Capture", .8); PG.vib([60, 40, 120]); }, cheer: () => PG.cheer(3), win: () => PG.cheer(3), lose: () => Sound.play("Defeat", .7), victory: () => Sound.play("Victory", .7),
    reveal: () => Sound.play("Capture", .5), xp: () => Sound.xp ? Sound.xp() : Sound.right(), right: () => Sound.right(), wrong: () => Sound.wrong(), notify: () => Sound.play("GenericNotify", .7), plop: () => Sound.play("Move", .6),
    heart: () => Sound.heart && Sound.heart(), unlock: () => Sound.unlock && Sound.unlock(), tick: () => Sound.tick(),
    boom: () => { PG.vib([200, 80, 400]); if (Sound.fx && Sound.fx()){ Sound.air(0, 1.1, 1400, 60, .3, .6); Sound.air(.05, .6, 300, 40, .25, .8); } Sound.play("Capture", 1); setTimeout(() => Sound.play("Defeat", .8), 350); },
    bomb: () => { if (Sound.fx && Sound.fx()) Sound.tone([[1500, .035]], "square", .045); }};
  const st = {open: {}, snd: null, tk: {}, sel: {}, sent: {}, tick: null};
  const c4 = c => `<div class="row" style="justify-content:space-between;width:100%;max-width:440px"><span class="pill ${c.turn === 1 && !c.over ? "go" : ""}">⚪ ${md(c.names[0])}${c.mine === 1 ? " (" + T("you", "du") + ")" : ""}</span><span class="pill ${c.turn === 2 && !c.over ? "go" : ""}">⚫ ${md(c.names[1])}${c.mine === 2 ? " (" + T("you", "du") + ")" : ""}</span></div>
    <div class="pg-c4">${c.b.map((col, ci) => `<div class="pg-c4c" ${c.mine === c.turn && !c.over ? `data-a="drop" data-v="${ci}"` : ""}>${col.slice().reverse().map((x, ri) => { const y = 5 - ri, last = c.last && c.last[0] === ci && c.last[1] === y, w = c.win && c.win.some(([a, b]) => a === ci && b === y);
      return `<div class="pg-c4h">${x ? `<i class="pg-d d${x} ${last ? "drop" : ""} ${w ? "win" : ""}" style="--r:${ri + 1}"></i>` : ""}</div>`; }).join("")}</div>`).join("")}</div>`;
  const cardH = c => `<button class="pg-card ${c.mini ? "mini" : ""} ${st.open[c.k] ? "open" : ""}" data-card data-quiet><span class="in"><span class="b"><span class="pg-cardtag">${T("Tap to look", "Tippen zum Aufdecken")}</span></span><span class="f ${c.bad ? "bad" : ""} ${c.night ? "night" : ""}">${c.lab ? `<span class="lab">${md(c.lab)}</span>` : ""}${c.em ? `<span class="em">${md(c.em)}</span>` : ""}${c.big ? `<span class="big">${md(c.big)}</span>` : ""}${(c.sm || []).map(x => `<span class="sm">${md(x)}</span>`).join("")}</span></span></button><p class="pg-hint">${T("Tap to look, tap again to hide. Only you see it.", "Antippen zum Anschauen, nochmal zum Verdecken. Nur du siehst das.")}</p>`;
  function html(v){
    const c = v.card, p = v.pick;
    return `<div class="pg-stage pg-on">${v.emo ? `<div class="pg-moon">${md(v.emo)}</div>` : ""}${v.who ? `<div class="pg-who">${md(v.who)}</div>` : ""}${v.name ? `<div class="pg-name" style="${v.nameSize ? `font-size:${+v.nameSize}px` : ""}">${md(v.name)}</div>` : ""}
      ${v.say ? `<p class="pg-say">${md(v.say)}${v.small ? `<small>${md(v.small)}</small>` : ""}</p>` : v.small ? `<p class="muted" style="margin:0">${md(v.small)}</p>` : ""}
      ${c && !c.mini ? cardH(c) : ""}
      ${v.big ? `<div class="pg-big ${v.big.c === "bad" ? "pg-bad" : v.big.c === "light" ? "pg-light" : ""}" ${v.big.tap ? `data-a="${esc(v.big.tap)}" style="cursor:pointer"` : ""}>${v.big.k ? `<span class="k">${md(v.big.k)}</span>` : ""}<div class="q" style="${v.big.size ? `font-size:${+v.big.size}px` : ""}">${md(v.big.q)}</div>${(v.big.sub || []).map(x => `<span style="font:800 17px var(--body);color:${v.big.subc || "#F07B68"}">${md(x)}</span>`).join("")}${v.big.hint ? `<p class="pg-hint" style="margin:0">${md(v.big.hint)}</p>` : ""}</div>` : ""}
      ${v.timer ? `<div class="pg-timer" data-tm></div>` : ""}
      ${v.stats ? `<div class="grid${v.stats.length > 2 ? 3 : 2}" style="width:100%">${v.stats.map(s => `<div class="stat"><b>${md(s[0])}</b><span>${md(s[1])}</span></div>`).join("")}</div>` : ""}
      ${p ? `${p.title ? `<div class="pg-who">${md(p.title)}</div>` : ""}<div class="pg-grid">${p.opts.map(o => `<button class="btn ${o.sel ? "go" : ""} ${o.off ? "pg-off" : ""}" data-pv="${esc(String(o.v))}" ${o.off || p.lock ? "disabled" : ""}>${md(o.l)}${o.mark ? `<small class="pg-mk">${md(o.mark)}</small>` : ""}</button>`).join("")}</div>` : ""}
      ${v.input ? `<div class="unit" style="width:100%;text-align:left;margin:0">${v.input.fields.map(f => `<label class="muted" style="display:block;margin:6px 0 2px;font-weight:800">${md(f.l)}</label><input type="text" data-in="${esc(f.k)}" maxlength="${f.max || 40}" value="${esc(f.v || "")}" ${v.input.lock ? "disabled" : ""} style="width:100%" autocomplete="off" autocapitalize="sentences">`).join("")}</div>` : ""}
      ${(v.btns || []).length ? `<div class="pg-btns ${v.btns.length === 2 && !v.btnsCol && !v.btns.some(b => b.s === "ghost") ? "two" : ""}">${v.btns.map(b => `<button class="btn ${b.s === "go" ? "go big" : b.s === "bad" ? "big pg-badb" : b.s === "ghost" ? "ghost" : "big"}" data-a="${esc(b.a)}" data-v="${esc(b.v == null ? "" : String(b.v))}" ${b.dis ? "disabled" : ""}>${md(b.l)}</button>`).join("")}</div>` : ""}
      ${v.c4 ? c4(v.c4) : ""}
      ${(v.lists || []).concat(v.list ? [v.list] : []).map(L => `<div class="unit" style="width:100%;text-align:left;margin:0">${L.t ? `<h3>${md(L.t)}</h3>` : ""}<div class="list">${L.rows.map(r => `<div class="li" ${r.a ? `data-a="${esc(r.a)}" data-v="${esc(String(r.v))}" style="cursor:pointer;${r.d ? "opacity:.5" : ""}"` : `style="${r.d ? "opacity:.5" : ""}"`}>${r.e != null ? `<span style="font-size:20px;width:28px;text-align:center">${md(r.e)}</span>` : ""}<div class="grow"><div class="t">${md(r.l)}</div>${r.s ? `<div class="s">${md(r.s)}</div>` : ""}</div>${r.r != null ? `<b style="font:900 18px var(--display);color:${r.c === "go" ? "var(--go-hi)" : r.c === "bad" ? "#F07B68" : "var(--fg)"}">${md(r.r)}</b>` : ""}</div>`).join("")}</div></div>`).join("")}
      ${v.foot ? `<p class="pg-hint">${md(v.foot)}</p>` : ""}${c && c.mini ? cardH(c) : ""}${v.hostBack ? `<button class="btn ghost sm" data-a="lobby" style="margin-top:10px;opacity:.75">${T("End round · back to the lobby", "Runde beenden · zurück zur Lobby")}</button>` : ""}</div>`;
  }
  /* draw a view; same view again = nothing changes (typed text and open cards stay) */
  function draw(box, v, act){
    if (!v) return;
    const json = JSON.stringify(v); if (box._json === json && box.isConnected && box.firstChild) return; box._json = json;
    const keep = {}; let foc = null; $$("[data-in]", box).forEach(i => { keep[i.dataset.in] = i.value; if (document.activeElement === i) foc = i.dataset.in; });
    const sameK = box._k === v.k; box._k = v.k;
    box.innerHTML = html(v);
    if (sameK) $$("[data-in]", box).forEach(i => { if (keep[i.dataset.in] != null && !v.input.force) i.value = keep[i.dataset.in]; if (foc === i.dataset.in) i.focus(); });
    document.documentElement.classList.toggle("pg-night", !!v.night);
    if (v.snd && v.snd.k !== st.snd){ st.snd = v.snd.k; try { (SND[v.snd.n] || (() => {}))(); } catch(e) {} }
    if (!sameK){ window.scrollTo(0, 0); if (v.pick && !v.pick.lock || v.input && !v.input.lock || (v.btns || []).some(b => b.s === "go" || b.s === "bad")) PG.vib(25); }
    /* card: tap to open, tap to close */
    const c = box.querySelector("[data-card]"); if (c){ const k = v.card.k; c.onclick = () => { st.open[k] = !st.open[k]; c.classList.toggle("open", st.open[k]); if (st.open[k]) Sound.play("Capture", .45); else Sound.tap(); if (v.card.seen && st.open[k]) act({a: v.card.seen}); }; }
    /* timer counts down on this phone from what the host said was left */
    const tm = box.querySelector("[data-tm]"); if (tm && v.timer){ const t = v.timer, k = t.k; let o = st.tk[k]; const end = Date.now() + t.left;
      if (!o || Math.abs(o.end - end) > 2500 || t.paused) o = st.tk[k] = {end, last: null}; const paused = t.paused;
      const run = () => { if (!tm.isConnected) return clearInterval(id); const left = paused ? t.left : o.end - Date.now(), s = Math.max(0, Math.ceil(left / 1000)); tm.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); tm.classList.toggle("low", s <= 10);
        if (!paused && s !== o.last && s <= 5 && s > 0){ Sound.tick(); PG.vib(s <= 3 ? 40 : 20); } o.last = s; };
      const id = setInterval(run, 250); run(); }
    $$("[data-pv]", box).forEach(b => b.onclick = () => { b.classList.toggle("go"); act({a: v.pick.act, v: b.dataset.pv}); });
    /* the bomb ticks on the phone that holds it, faster as the fuse burns */
    clearTimeout(st.tick); if (v.ticking != null){ let i = 0; const loop = () => { if (!box.isConnected || box._k !== v.k) return; SND.bomb(); if (i++ % 2) PG.vib(8); st.tick = setTimeout(loop, 760 - 560 * Math.pow(v.ticking, 1.3)); }; loop(); }
    /* time's up: hand in what you typed */
    if (v.input && v.input.auto && !st.sent[v.k]){ st.sent[v.k] = 1; const f = {}; Object.entries(keep).forEach(([k, val]) => { f[k] = String(val).trim().slice(0, 60); }); $$("[data-in]", box).forEach(i => { if (f[i.dataset.in] == null) f[i.dataset.in] = i.value.trim().slice(0, 60); }); act({a: v.input.act, f}); }
    $$("[data-a]", box).forEach(b => b.onclick = () => {
      if (b.dataset.armed === undefined && /^(end|lobby|leave)$/.test(b.dataset.a)){ b.dataset.armed = ""; b.textContent = T("Sure? Tap again", "Sicher? Nochmal tippen"); return; }
      const a = {a: b.dataset.a, v: b.dataset.v};
      if (v.input && b.dataset.a === v.input.act){ a.f = {}; $$("[data-in]", box).forEach(i => { a.f[i.dataset.in] = i.value.trim().slice(0, 60); }); }
      act(a); });
  }
  return {draw, md};
})();

/* a picture for each kind of setting in the lobby's tiles */
const OPT_E = {lv: "🌶️", mode: "🎭", cat: "🗂️", cats: "🗂️", imp: "🕵️", imps: "🕵️", time: "⏱️", secs: "⏱️", meet: "⏱️", cd: "⏳", roles: "🎭", wolves: "🐺", dead: "💀", goal: "🏁", tc: "⏱️",
  team: "👥", role: "🎭", bots: "🤖", fill: "🤖", tasks: "🧰", spd: "🏃", vis: "👁️", voice: "🎙️", duel: "🎯", conf: "📢", rounds: "🔁"};
/* a player's face in the lobby: their avatar, or the first letter of the name */
const LBFACE = {};
const lbFace = (p, n) => { const k = p.id + ":" + n + ":" + (p.av ? JSON.stringify(p.av).length : 0); if (LBFACE[k]) return LBFACE[k];
  try { if (typeof avatarBadge === "function") return LBFACE[k] = avatarBadge(p.av || {}, n); } catch(e) {}
  return LBFACE[k] = `<span class="sgl-ini" style="width:${n}px;height:${n}px">${PG.h(String(p.name || "?").slice(0, 1).toUpperCase())}</span>`; };
/* ===== The lobby screen ===== */
Views.lobby = {
  mount(main, arg){
    const {T} = PG; this.main = main;
    if (arg && arg.practice){ PNet.practice(arg.practice, arg.opts); this.draw(); return; }
    if (!PNet.ok() && !(PNet.P && PNet.P.solo)){ main.innerHTML = `<div class="page"><div class="msg no"><div class="ic">!</div><div><h4>${T("Online games need the website", "Online-Spiele brauchen die Website")}</h4><p>${T("Open Chess.nat at chess-nat.vercel.app to play with several phones.", "Öffne Chess.nat unter chess-nat.vercel.app, um mit mehreren Handys zu spielen.")}</p></div></div>
      <div class="sgs-games" style="margin-top:12px">${PG.games.filter(g => g.id !== "song").map(g => `<button class="sgs-g" data-lg1="${g.id}"><span>${(PG.ART[g.id] || ["🎲"])[0]}</span><b>${PG.h(T(g.name[0], g.name[1]))}</b></button>`).join("")}</div></div>`;
      main.querySelectorAll("[data-lg1]").forEach(b => b.onclick = () => App.go("party", {g: b.dataset.lg1})); return; }
    let code = arg && arg.join ? String(arg.join).toLowerCase() : PNet.fromHash(location.hash) || window.__pgJoin || null; window.__pgJoin = null;
    /* a lobby you just left doesn't pull you back in by itself, only a fresh tap on an invite does */
    if (code && !(arg && arg.join) && PG.st.left && PG.st.left.c === code && Date.now() - PG.st.left.t < 3 * 3600e3) code = null;
    if (arg && arg.join && PG.st.left && PG.st.left.c === code){ PG.st.left = null; PG.persist(); }
    if (arg && arg.host){ PNet.host(arg.game); if (arg.opts) Object.entries(arg.opts).forEach(([k, v]) => PNet.setOpt(k, v)); if (arg.invite) PG.inviteSoon(arg.invite, arg.game); }
    else if (code && (!PNet.P || PNet.P.code !== code)){ if (PNet.P) PNet.leave(true); const nm = PNet.myName(); if (!(arg && arg.join) || !nm) return this.ask(code); PNet.join(code, nm); }
    /* no lobby yet (Nathan): the games tab is the lobby. A new one starts with the game played last, private until you invite someone */
    else if (!PNet.P && !PNet.resume()) PNet.host();
    this.npSet = false; PNet.refresh(); this.draw();
  },
  unmount(){ if (PG.custom) Object.values(PG.custom).forEach(c => c.stop && c.stop()); document.documentElement.classList.remove("pg-night");
    /* a lobby nobody else knows about closes when you go elsewhere (the tab makes a new one next time, with the same game) */
    setTimeout(() => { const P = PNet.P; if (P && P.isHost && !P.pub && !P.solo && !P.G && App.route !== "lobby" && P.roster.length <= 1) PNet.leave(true); window.dispatchEvent(new Event("chessnat:route")); }, 0); },
  /* joining: what's your name? */
  ask(code){
    const {T} = PG;
    this.main.innerHTML = `<div class="page pg" data-notr style="max-width:640px"><div class="pg-stage"><div class="pg-who">${T("Lobby", "Lobby")}</div><div class="pg-name" style="letter-spacing:.12em">${esc(code.toUpperCase())}</div>
      <div class="unit" style="width:100%;text-align:left"><h3>${T("Your name", "Dein Name")}</h3><form class="pg-add" id="ln" style="margin-top:8px"><input type="text" maxlength="16" value="${esc(PNet.myName())}" placeholder="${T("Name", "Name")}" autocomplete="off"><button class="btn go" type="submit">${T("Join", "Beitreten")}</button></form></div>
      <p class="pg-hint">${T("You'll see your own card, role and vote on this phone.", "Auf diesem Handy siehst du deine eigene Karte, Rolle und Stimme.")}</p></div></div>`;
    const f = $("#ln"), i = f.querySelector("input"); if (!i.value) i.focus();
    f.onsubmit = e => { e.preventDefault(); const n = i.value.trim().replace(/\s+/g, " "); if (!n) return toast(T("Enter your name.", "Gib deinen Namen ein.")); PNet.join(code, n); this.draw(); };
  },
  draw(){
    const {T, h} = PG, P = PNet.P, main = this.main; if (!P || !main || !main.isConnected) return;
    if (!main.querySelector(".pg-lob")){
      main.innerHTML = `<div class="page pg pg-lob" data-notr style="max-width:640px"><div class="row pg-lbar"><span class="pill" id="lcode"></span><span class="grow"></span><button class="btn ghost sm" id="lvoice" hidden></button><button class="btn ghost sm" id="lvx" hidden aria-label="${T("Leave voice chat", "Sprachchat verlassen")}">✕</button><button class="btn ghost sm" id="lleave"></button></div><div id="lbody"></div></div>`;
      clearInterval(this.vT); this.vT = setInterval(() => { if (!this.main || !this.main.isConnected || App.route !== "lobby" || !this.main.querySelector(".pg-lob")){ clearInterval(this.vT); return; } this.voiceBar(); }, 1500);
      const lv = $("#lleave", main); lv.onclick = () => { if (!lv.dataset.armed){ lv.dataset.armed = 1; lv.textContent = T("Sure? Tap again", "Sicher? Nochmal tippen"); setTimeout(() => { if (lv.isConnected){ delete lv.dataset.armed; this.draw(); } }, 3000); return; } PNet.leave(); App.go("home"); };
    }
    const lv = $("#lleave", main); if (!lv.dataset.armed) lv.textContent = P.solo ? T("End", "Beenden") : P.isHost ? T("Close", "Schließen") : T("Leave", "Verlassen");
    const m = P.isHost ? P.msg : P.msg, conn = P.conn && P.conn.live; this.voiceBar();
    $("#lcode", main).innerHTML = P.solo ? `🤖 ${T("Practice", "Übungsmodus")}` : `<span style="width:8px;height:8px;border-radius:50%;background:${conn ? "var(--go-hi)" : "var(--warn)"};display:inline-block"></span> ${T("Lobby", "Lobby")} <b style="letter-spacing:.1em">${esc(P.code.toUpperCase())}</b>`;
    const body = $("#lbody", main);
    if (!m){ P.t0 = P.t0 || Date.now(); const gone = Date.now() - P.t0 > 12000;
      body.innerHTML = `<div class="pg-stage"><div class="pg-moon">${gone ? "🌑" : "📡"}</div><p class="pg-say">${gone ? T("This lobby isn't there anymore", "Diese Lobby gibt es nicht mehr") : T("Connecting…", "Verbinde…")}<small>${gone ? T("The game is over or the host closed it.", "Das Spiel ist vorbei oder der Gastgeber hat sie geschlossen.") : T("Waiting for the host's phone.", "Warte auf das Handy des Gastgebers.")}</small></p>${gone ? `<button class="btn go big" id="lgone">${T("Back to games", "Zurück zu den Spielen")}</button>` : ""}</div>`; body._json = null;
      const bg = $("#lgone", body); if (bg) bg.onclick = () => { PNet.leave(true); App.go("home"); }; if (!gone) setTimeout(() => { if (PNet.P === P && !P.msg) this.draw(); }, 12500); return; }
    if (!P.isHost && Date.now() - P.last > 15000) toast(T("Lost the host… reconnecting", "Verbindung zum Gastgeber weg… verbinde neu"), 1800);
    if (m.lobby && m.game === "natposter" && !P.solo && !this.npSet && PG.custom.np){ body._json = null; body._lk = null;
      const lv = {custom: "np", k: "lobby", phase: "lobby", round: 0, alive: true, imp: false, mates: [], tasks: [], fake: [], prog: 0, bodies: [], kill: 0, emer: 0, intro: 0, sab: null, sabCd: 0, meet: null, eject: null, deadList: [], bots: (() => { const f = +(m.opts || {}).fill || 0; try { return f && typeof BOTS !== "undefined" ? BOTS.slice(0, f).map((b, i) => ({id: "lb-" + i, name: b.name, av: botCfg(b)})) : []; } catch(e) { return []; } })(), doors: {}, host: P.isHost, lob: {code: P.code, fill: +(m.opts || {}).fill || 0, n: m.players.filter(p => p.on).length, min: PG.online.natposter && PG.online.natposter.minFor ? PG.online.natposter.minFor(m.opts) : 4, arena: (m.opts || {}).mode === "arena", coop: (m.opts || {}).mode === "arena" && (m.opts || {}).team === "coop"}};
      PG.custom.np.draw(body, lv, m, a => { if (a.a === "start") PNet.begin(); else if (a.a === "settings"){ this.npSet = true; PG.custom.np.stop(); this.draw(); } else if (a.a === "invite") this.inviteSheet(m); else if (a.a === "look") App.go("me"); });
      return; }
    if (m.lobby){ if (PG.custom) Object.values(PG.custom).forEach(c => c.stop && c.stop()); return this.lobby(body, m); }
    body._lk = null;
    const v = m.views[PNet.me];
    if (v && v.custom && PG.custom && PG.custom[v.custom]){ body._json = null; body._lk = null; PG.custom[v.custom].draw(body, v, m, a => { if (a.a === "lobby"){ PNet.toLobby(); return; } PNet.act(a); }); return; }
    if (PG.custom) Object.values(PG.custom).forEach(c => c.stop && c.stop());
    if (!v){ PView.draw(body, {k: "wait-join", emo: "⏳", say: T("Joining…", "Trete bei…")}, () => {}); return; }
    /* the host also gets a small bar to end the round */
    const hv = P.isHost ? Object.assign({}, v, {hostBack: true}) : v;
    PView.draw(body, hv, a => { if (a.a === "lobby"){ PNet.toLobby(); return; } PNet.act(a); });
  },
  /* voice chat for every game in the lobby and while it runs (Natposter has its own): tap to join, tap again to mute, ✕ to leave.
     Before you join you see how many are in already. */
  voiceBar(){
    const {T} = PG, P = PNet.P, m = P && P.msg, b = this.main && $("#lvoice", this.main), x = this.main && $("#lvx", this.main); if (!b) return;
    const show = !!(P && !P.solo && m && m.game !== "natposter" && typeof PVoice !== "undefined" && navigator.mediaDevices && window.RTCPeerConnection);
    b.hidden = !show; if (x) x.hidden = !show || !PVoice.on; if (!show) return;
    const n = PVoice.others().length, on = PVoice.on, mu = on && PVoice.muted, pe = on ? PVoice.peers().length : 0;
    b.className = "btn sm " + (on && !mu ? "go" : "ghost");
    b.textContent = !on ? "🎙 " + (n ? T(`Voice · ${n}`, `Sprechen · ${n}`) : T("Voice", "Sprechen")) : mu ? "🔇 " + T("Muted", "Stumm") : "🎙 " + T("On", "An") + (pe ? " · " + pe : "");
    if (!b.onclick) b.onclick = async () => { if (!PVoice.on){ b.disabled = true; const ok = await PVoice.start(); b.disabled = false;
        if (!ok){ toast(T("The microphone isn't allowed. Allow it in the settings.", "Das Mikrofon ist nicht erlaubt. Erlaube es in den Einstellungen."), 3500); return; } PVoice.setMic(true); toast(T("Voice chat on 🎙", "Sprachchat an 🎙"), 1400); }
      else { const now = PVoice.toggleMute(); toast(now ? T("You're muted", "Du bist stumm") : T("Mic on", "Mikro an"), 1200); } this.voiceBar(); };
    if (x && !x.onclick) x.onclick = () => { PVoice.stop(); toast(T("Left the voice chat", "Sprachchat verlassen"), 1400); this.voiceBar(); };
  },
  practiceUI(body, m, e, g){
    const {T, h} = PG; document.documentElement.classList.remove("pg-night"); const lk = JSON.stringify(["solo", m.game, m.opts]); if (body._lk === lk && body.querySelector(".pg-solo")) return; body._lk = lk; body._json = null;
    body.innerHTML = `<div class="pg-stage pg-solo"><div class="pg-moon">🤖</div><div class="pg-name">${g ? h(T(g.name[0], g.name[1])) : ""}</div><p class="muted" style="margin:0">${T("Practice with bots", "Üben mit Bots")}</p>
      <div class="unit" style="width:100%;text-align:left;margin:0">${(e.opts || []).filter(o => !o.online).slice().sort((a, b) => (b.solo ? 1 : 0) - (a.solo ? 1 : 0)).map(o => `<div style="margin-top:8px"><div class="pg-who" style="text-align:left">${h(T(o.l[0], o.l[1]))}</div><div class="pg-opt">${(typeof o.c === "function" ? o.c() : o.c).map(([v, l]) => `<button class="btn sm ${String(m.opts[o.k]) === String(v) ? "go" : ""}" data-ok="${o.k}" data-ov="${esc(String(v))}">${h(Array.isArray(l) ? T(l[0], l[1]) : l)}</button>`).join("")}</div></div>`).join("")}</div>
      <button class="btn go big" id="lgo" style="max-width:400px">${T("Play", "Spielen")}</button></div>`;
    $$("[data-ok]", body).forEach(b => b.onclick = () => { const o = e.opts.find(x => x.k === b.dataset.ok), v = (typeof o.c === "function" ? o.c() : o.c).find(c => String(c[0]) === b.dataset.ov)[0]; PNet.setOpt(o.k, v); });
    $("#lgo", body).onclick = () => PNet.begin();
  },
  /* inviting, all in one card: friends first (one tap, they get a notification and land right in the lobby), then the link to
     share (WhatsApp …) and the QR code with the code for whoever sits next to you */
  inviteSheet(m){
    const {T} = PG, P = PNet.P; if (!P) return; const g = PG.games.find(x => x.id === m.game), gn = g ? T(g.name[0], g.name[1]) : "Chess.nat", fr = typeof Social !== "undefined" && Social.me;
    PNet.publish();
    const sh = detailSheet(`<div class="pg-ish"><div style="font:900 21px var(--display)">${T("Invite", "Einladen")}</div>
      ${fr ? `<div class="pg-who" style="text-align:left;margin-top:10px">${T("Friends", "Freunde")}</div><div id="ifl" class="list pg-ifl"></div>` : ""}
      <div class="pg-ishr"><div class="pg-qr" id="iqr"></div><div class="pg-ishc"><div class="pg-who" style="text-align:left">${T("Code", "Code")}</div><div class="pg-name" style="letter-spacing:.14em;font-size:32px;line-height:1.1">${esc(P.code.toUpperCase())}</div>
        <button class="btn go" id="ish" style="margin-top:8px;width:100%">${icon("send", 16)} ${T("Share link", "Link teilen")}</button></div></div>
      <form class="pg-add pg-ijn" id="ijn" autocomplete="off"><input type="text" maxlength="12" placeholder="${T("Someone else's code", "Code von jemand anderem")}" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.12em;font-weight:800"><button class="btn sm" type="submit">${T("Join", "Beitreten")}</button></form></div>`);
    sh.el.querySelector("#ijn").onsubmit = ev => { ev.preventDefault(); const c = ev.target.querySelector("input").value.trim().toLowerCase().replace(/[^a-z0-9]/g, ""); if (c.length < 4) return toast(T("Enter the code from the other phone.", "Gib den Code vom anderen Handy ein."));
      if (c === P.code) return toast(T("That's this lobby.", "Das ist diese Lobby.")); sh.close(); App.go("lobby", {join: c}); };
    PG.qr(PNet.link(P.code)).then(svg => { const q = sh.el.querySelector("#iqr"); if (q) q.innerHTML = svg; });
    sh.el.querySelector("#ish").onclick = async () => { const url = PNet.link(P.code), txt = T(`Join my ${gn} lobby on Chess.nat: `, `Komm in meine ${gn}-Lobby auf Chess.nat: `);
      try { if (navigator.share){ await navigator.share({title: "Chess.nat", text: txt, url}); return; } } catch(e) { if (e && e.name === "AbortError") return; }
      try { await navigator.clipboard.writeText(url); toast(T("Link copied", "Link kopiert")); } catch(e) { prompt("Link", url); } };
    const fl = sh.el.querySelector("#ifl"); if (fl) PG.friendList(fl, P.code, m.game, m.players.map(p => p.uid).filter(Boolean));
    return sh;
  },
  /* ===== one lobby for every game (Nathan, Nov 2026: "einheitlich, die Grundlobby bleibt gleich"). The same screen whatever
     is played: the game at the top (the host taps it and picks another one: party games, chess, games for one phone), the
     players with "ready" and the invite tile, the game's settings as tiles (a tap opens a card), one big button. A game adds
     its own tiles and badges through PG.online[game].lobby (Song raten: modes, music, everyone's wish) ===== */
  lobby(body, m){
    const P = PNet.P, e = PG.online[m.game], g = PG.games.find(x => x.id === m.game);
    if (P.solo) return this.practiceUI(body, m, e, g);
    return this.base(body, m);
  },
  /* the games to pick from: what is played together first, then the ones for one phone */
  games(){ const {T} = PG, L = [], add = (id, e, n, d, one) => { if (!L.some(x => x.id === id)) L.push({id, e, n, d, one}); };
    const G1 = id => PG.games.find(x => x.id === id), art = id => (PG.ART[id] || ["🎲"])[0], nm = g => T(g.name[0], g.name[1]), sub = g => T(g.sub[0], g.sub[1]);
    if (G1("song")) add("song", art("song"), nm(G1("song")), sub(G1("song")));
    if (PG.online.chess) add("chess", "♟️", T("Chess", "Schach"), T("Two play, the others watch.", "Zwei spielen, die anderen schauen zu."));
    if (G1("natposter")) add("natposter", "🚀", "Natposter", T("Space station, tasks, a traitor.", "Raumstation, Aufgaben, ein Verräter."));
    if (G1("arena")) add("arena", art("arena"), nm(G1("arena")), sub(G1("arena")));
    PG.games.forEach(x => add(x.id, art(x.id), nm(x), sub(x), !PG.online[x.id]));
    return L; },
  gameOf(m){ const {T} = PG, id = m.game === "natposter" && (m.opts || {}).mode === "arena" ? "arena" : m.game; return this.games().find(x => x.id === id) || {id, e: "🎲", n: id, d: ""}; },
  /* the host picks the game: every game on one screen */
  gameSheet(){ const {T, h} = PG, P = PNet.P; if (!P || !P.isHost || !P.msg) return; const cur = this.gameOf(P.msg).id;
    const sh = detailSheet(`<div class="sgs" data-notr><div class="sgs-h">${T("What do we play?", "Was spielen wir?")}</div><div class="sgs-games">${this.games().map(x => `<button class="sgs-g ${x.id === cur ? "on" : ""}" data-gm="${h(x.id)}"><span>${x.e}</span><b>${h(x.n)}</b>${x.one ? `<small>📱 ${T("one phone", "ein Handy")}</small>` : ""}</button>`).join("")}</div></div>`);
    sh.el.querySelectorAll("[data-gm]").forEach(b => b.onclick = () => { const id = b.dataset.gm; PG.vib(10); sh.close(); this.npSet = false;
      if (id === "arena" || id === "natposter"){ if (P.game !== "natposter") PNet.setGame("natposter"); PNet.setOpt("mode", id === "arena" ? "arena" : "np"); PG.st.lobbyGame = "natposter"; PG.persist(); }
      else if (id !== P.game) PNet.setGame(id); }); },
  base(body, m){
    const {T, h} = PG, P = PNet.P, isH = P.isHost, me = PNet.me, gid = m.game, e = PG.online[gid], X = (e && e.lobby) || {}, G0 = this.gameOf(m);
    document.documentElement.classList.remove("pg-night"); body._json = null; body._lk = null;
    const ctx = {isHost: isH, invite: () => this.inviteSheet(m), redraw: () => { body._lbk = null; const P2 = PNet.P; if (P2 && P2.msg && P2.msg.lobby && App.route === "lobby" && body.isConnected) this.base(body, P2.msg); }};
    if (X.pre) try { X.pre(m, ctx); } catch(err) { console.error(err); }
    const o = Object.assign({}, PNet.defaults(gid), m.opts || {}), myRdy = !!(P.myLob && P.myLob.rdy && P.myLob.ep === m.rep);
    const key = JSON.stringify([m.players, gid, o, isH, m.host, m.rep, m.res ? (m.res.gid || m.res.at || 1) : 0, myRdy, X.key ? X.key(m) : 0, this.npSet]);
    if (body._lbk === key && body.querySelector(".sgl")) return; body._lbk = key;
    const pls = m.players, on = pls.filter(p => p.on), host = pls.find(p => p.id === m.host), ready = !!e && !e.noReady;
    const extra = e && e.extra ? e.extra(o, false) : 0, need = e ? Math.max(1, e.min - extra) : 1;
    const need2 = ready ? on.filter(p => p.id !== m.host && (p.cap || []).includes("rdy")) : [], wait = need2.filter(p => !p.rdy);
    /* the players: avatar, name, ready or not, and what the game shows about them (Song raten: their music wish) */
    const ptile = p => { let w = null; try { w = X.badge ? X.badge(p.lw, o) : null; } catch(err) {}
      const st = p.id === m.host ? `<small class="hs">👑 ${T("Host", "Gastgeber")}</small>` : !p.on ? `<small>${T("away", "weg")}</small>` : !ready ? `<small class="ok">${T("here", "dabei")}</small>` : p.rdy ? `<small class="ok">✓ ${T("Ready", "Bereit")}</small>` : `<small>${T("not ready", "nicht bereit")}</small>`;
      return `<div class="sgl-p ${p.on ? "" : "off"} ${ready && p.rdy && p.id !== m.host ? "rdy" : ""} ${p.id === me ? "me" : ""}"><span class="sgl-av">${lbFace(p, 42)}${w ? `<span class="sgl-w" title="${h(w[1])}">${w[0]}</span>` : ""}</span>
        <b>${h(p.name)}</b>${st}${isH && p.id !== me ? `<button class="sgl-k" data-kick="${h(p.id)}" aria-label="${T("Remove", "Entfernen")}">×</button>` : ""}</div>`; };
    const grid = pls.map(ptile).join("") + `<button class="sgl-p sgl-inv" data-x="inv"><span class="sgl-plus">＋</span><b>${T("Invite", "Einladen")}</b><small>${T("friends · link · QR", "Freunde · Link · QR")}</small></button>`;
    /* the settings: one tile each; the host taps to change, the others see what is set */
    const tile = (x, em, lab, val, sub, wide, cls) => isH ? `<button class="sgl-t ${wide ? "wide" : ""} ${cls || ""}" data-x="${x}"><span class="e">${em}</span><span class="tx"><small>${lab}</small><b>${val}</b>${sub ? `<i>${sub}</i>` : ""}</span><span class="chev">›</span></button>`
      : `<div class="sgl-t ro ${wide ? "wide" : ""} ${cls || ""}"><span class="e">${em}</span><span class="tx"><small>${lab}</small><b>${val}</b>${sub ? `<i>${sub}</i>` : ""}</span></div>`;
    let set = "";
    if (X.tiles) set = X.tiles(o, isH, m, tile, ctx);
    else if (e){ const L = this.optList(e, o); set = L.map((x, i) => { const v = this.optVal(x, o[x.k]); return tile("o:" + x.k, v.e, h(T(x.l[0], x.l[1])), h(v.l), v.d ? h(v.d) : "", x.cards || (i === L.length - 1 && L.length % 2 === 1)); }).join(""); }
    else set = `<div class="sgl-t ro wide"><span class="e">📱</span><span class="tx"><small>${T("One phone", "Ein Handy")}</small><b>${T("Pass it around", "Reihum weitergeben")}</b><i>${T("This game runs on one phone, the host's.", "Dieses Spiel läuft auf einem Handy, dem des Gastgebers.")}</i></span></div>`;
    /* the one big button */
    let btn, st, alt = ""; const names = L2 => L2.map(p => p.name).join(", ");
    const foot = X.foot ? X.foot(m, {isH, on, wait, need, myRdy, host}) : null;
    if (foot){ btn = foot.btn; st = foot.st; alt = foot.alt || ""; }
    else if (!e){ btn = isH ? `<button class="btn go big sgl-go" data-x="local">📱 ${T("Start on this phone", "Auf diesem Handy starten")}</button>` : `<button class="btn big sgl-go" disabled>📱 ${h(G0.n)}</button>`;
      st = isH ? T("Then pass your phone around.", "Dann gebt dein Handy reihum weiter.") : T(`${host ? host.name : "The host"} starts it on their phone.`, `${host ? host.name : "Der Gastgeber"} startet es auf seinem Handy.`); }
    else if (isH){
      if (on.length < Math.max(2, need)){ btn = `<button class="btn go big sgl-go" data-x="inv">＋ ${T("Invite friends", "Freunde einladen")}</button>`;
        st = on.length < 2 ? T("You're alone in the lobby. Friends get a notification and land right here.", "Du bist noch allein. Freunde bekommen eine Benachrichtigung und landen direkt hier.") : T(`At least ${need} players`, `Mindestens ${need} Spieler`); }
      else if (wait.length){ btn = `<button class="btn big sgl-go" data-x="go" disabled>${T("Waiting for", "Warte auf")} ${h(names(wait))}</button>`; st = T(`${need2.length - wait.length} of ${need2.length} ready · you start once everyone is`, `${need2.length - wait.length} von ${need2.length} bereit · du startest, sobald alle bereit sind`); }
      else { btn = `<button class="btn go big sgl-go pulse" data-x="go">▶ ${T("Start", "Los geht's")}</button>`; st = ready ? T("Everyone is ready.", "Alle sind bereit.") : ""; } }
    else if (!ready){ btn = `<button class="btn big sgl-go" disabled>${T("The host starts", "Der Gastgeber startet")}</button>`; st = ""; }
    else { const w2 = wait.filter(p => p.id !== me);
      btn = myRdy ? `<button class="btn big sgl-go done" data-x="rdy">✓ ${T("Ready", "Bereit")}</button>` : `<button class="btn go big sgl-go" data-x="rdy">${T("Ready", "Bereit")}</button>`;
      st = myRdy ? (w2.length ? T(`Waiting for ${names(w2)}`, `Warte auf ${names(w2)}`) : T(`${host ? host.name : "The host"} starts the game`, `${host ? host.name : "Der Gastgeber"} startet gleich`)) + " · " + T("tap again to undo", "nochmal tippen = doch nicht")
        : X.hint ? X.hint(o) : T("Tap “Ready” when you are.", "Tipp auf „Bereit“, wenn du so weit bist."); }
    /* a party game that also works on one phone: the host can play it that way too */
    if (isH && e && !foot && PG.games.some(x => x.id === gid) && !e.direct && gid !== "natposter") alt += `<button class="btn ghost sm sgl-alt" data-x="local">📱 ${T("Rather on one phone", "Lieber an einem Handy")}</button>`;
    if (gid === "natposter") alt += `<button class="btn ghost sm sgl-alt" data-x="station">🚀 ${T("Back to the station", "Zurück zur Station")}</button>`;
    body.innerHTML = `<div class="sgl"><div class="sgl-hd">${isH ? `<button class="sgl-ti sgl-gm" data-x="game">` : `<span class="sgl-ti">`}<span class="sgl-ge">${G0.e}</span><span>${h(G0.n)}</span>${isH ? `<i class="sgl-sw">⇄</i></button>` : `</span>`}${X.head ? X.head(m, ctx) : ""}</div>
      <div><div class="sgl-lab">${T("Players", "Spieler")} <span>${on.length}</span></div><div class="sgl-pls">${grid}</div></div>
      ${set ? `<div class="sgl-set">${set}</div>` : ""}
      <div class="sgl-foot">${btn}${st ? `<p class="sgl-st">${h(st)}</p>` : ""}${alt}</div></div>`;
    body.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { const x = b.dataset.x; PG.vib(10);
      if (X.click) { let done = false; try { done = X.click(x, m, ctx); } catch(err) { console.error(err); } if (done) return; }
      if (x === "inv") return ctx.invite();
      if (x === "rdy"){ PNet.lobSet({rdy: !myRdy}); try { Sound.tap(); } catch(err) {} ctx.redraw(); return; }
      if (!isH) return;
      if (x === "game") return this.gameSheet();
      if (x === "go") return PNet.begin();
      if (x === "local") return App.go("party", {g: gid === "natposter" && o.mode === "arena" ? "arena" : gid});
      if (x === "station"){ this.npSet = false; body._lbk = null; this.draw(); return; }
      if (x.startsWith("o:")) return this.optSheet(e, x.slice(2)); });
    /* removing someone: tap the ×, then once more to be sure */
    body.querySelectorAll("[data-kick]").forEach(b => b.onclick = ev => { ev.stopPropagation(); if (!b.classList.contains("armed")){ b.classList.add("armed"); b.textContent = T("Remove?", "Entfernen?"); setTimeout(() => { if (b.isConnected){ b.classList.remove("armed"); b.textContent = "×"; } }, 3000); return; } PNet.kick(b.dataset.kick); });
  },
  /* a game's settings, as tiles and cards */
  optList(e, o){ return (e.opts || []).filter(x => !x.solo && !x.hide && (typeof x.c === "function" || Array.isArray(x.c)) && (!x.show || x.show(o))); },
  optVal(x, v){ const {T} = PG, L = typeof x.c === "function" ? x.c() : x.c, c = L.find(y => String(y[0]) === String(v)) || L[0] || [v, String(v)];
    const l = Array.isArray(c[1]) ? T(c[1][0], c[1][1]) : String(c[1]), d = c[2] ? (Array.isArray(c[2]) ? T(c[2][0], c[2][1]) : c[2]) : "";
    const m2 = /^(\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*)\s*(.*)$/u.exec(l);
    return {e: c[3] || (m2 ? m2[1] : OPT_E[x.k] || "⚙️"), l: m2 ? m2[2] : l, d}; },
  optSheet(e, k){ const {T, h} = PG, P = PNet.P, x = (e.opts || []).find(y => y.k === k); if (!x || !P) return; const cur = String((P.opts || {})[k] != null ? P.opts[k] : x.d), L = typeof x.c === "function" ? x.c() : x.c;
    const sh = detailSheet(`<div class="sgs" data-notr><div class="sgs-h">${h(T(x.l[0], x.l[1]))}</div><div class="${x.cards ? "pg-pkg sgs-modes" : "sgs-col"}">${L.map(c => { const v = this.optVal(x, c[0]);
      return x.cards ? `<button class="pg-pk ${String(c[0]) === cur ? "on" : ""}" data-ov="${h(String(c[0]))}"><span class="e">${v.e}</span><b>${h(v.l)}</b>${v.d ? `<small>${h(v.d)}</small>` : ""}</button>`
        : `<button class="sgs-big ${String(c[0]) === cur ? "on" : ""}" data-ov="${h(String(c[0]))}">${v.e !== "⚙️" ? `<span class="e">${v.e}</span>` : ""}<span><b>${h(v.l)}</b>${v.d ? `<small>${h(v.d)}</small>` : ""}</span></button>`; }).join("")}</div></div>`);
    sh.el.querySelectorAll("[data-ov]").forEach(b => b.onclick = () => { const c = L.find(y => String(y[0]) === b.dataset.ov); if (c) PNet.setOpt(k, c[0]); PG.vib(8); sh.close(); }); },
};

/* ---- QR code (vendor/qrcode.js, loaded the first time it's needed) ---- */
PG.qr = (() => { let lib = null;
  const load = () => lib || (lib = new Promise((res, rej) => { if (window.qrcode) return res(); const s = document.createElement("script"); s.src = "vendor/qrcode.js?v=1"; s.onload = res; s.onerror = rej; document.head.appendChild(s); }));
  return async text => { try { await load(); const q = qrcode(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(); let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
    return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges" aria-label="QR"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#262421"/></svg>`; } catch(e) { return ""; } }; })();

/* ---- invite friends, right in the lobby: the same invite as for a chess game or a puzzle duel ---- */
const pgInvited = {};   /* code + friend → when the invite went out; after a few seconds it can go out again */
const PG_REINV = 6000;
/* a lobby opened from a friend's "Play" button: as soon as the lobby has its code, that friend gets the invite */
PG.inviteSoon = (to, game) => { let n = 0; const go = async () => { const P = PNet.P, code = P && P.code; if (!code){ if (++n < 40) setTimeout(go, 250); return; }
    if (typeof Social === "undefined" || !Social.me || (pgInvited[code + to] && Date.now() - pgInvited[code + to] < PG_REINV)) return; pgInvited[code + to] = Date.now();
    PNet.publish(); try { const {error} = await Social.sb.from("chess_invites").insert({from_id: Social.me, to_id: to, code, tc: ("p:" + game).slice(0, 12)}); if (error) throw error;
      toast(PG.T("Invite sent to ", "Einladung geschickt an ") + Social.P(to).name + " 📨", 2600); PG.vib(15); }
    catch(e) { delete pgInvited[code + to]; toast(PG.T("Couldn't invite: ", "Einladen ging nicht: ") + (e.message || e), 3500); } }; go(); };
PG.friendList = (box, code, game, inLobby) => {
  const {T, h} = PG; if (typeof Social === "undefined" || !Social.me) return;
  /* right after the app opened the friends may not be loaded yet: load them first instead of saying there are none */
  if (!Social.data.friends.length && !box._ld && Social.load){ box._ld = 1; box.innerHTML = `<p class="muted" style="margin:4px 0">${T("Loading your friends …", "Deine Freunde laden …")}</p>`;
    Promise.resolve(Social.load(true)).catch(() => {}).then(() => { if (box.isConnected) PG.friendList(box, code, game, inLobby); }); return; }
  const me = Social.me, ids =Social.data.friends.filter(r => r.status === "accepted").map(r => r.a === me ? r.b : r.a).filter(id => !inLobby.includes(id));
  if (typeof friendRank === "function") ids.splice(0, ids.length, ...friendRank(ids)); else ids.sort((a, b) => (Social.isOnline(Social.P(b)) ? 1 : 0) - (Social.isOnline(Social.P(a)) ? 1 : 0));
  /* an invite can go out again after a few seconds (Nathan: someone was thrown out or closed it by mistake) */
  const draw = () => { if (!box.isConnected) return; clearTimeout(box._re);
    box.innerHTML = ids.map(id => { const p = Social.P(id), on = Social.isOnline(p), at = pgInvited[code + id], done = !!at && Date.now() - at < PG_REINV;
      return `<div class="li">${Social.face ? Social.face(p, 34) : ""}<div class="grow"><div class="t">${h(p.name)}</div><div class="s" style="${on ? "color:var(--go-hi)" : ""}">${on ? "● " + T("online", "online") : T("offline", "offline")}</div></div><button class="btn sm ${done ? "" : "go"}" data-inv="${esc(id)}" ${done ? "disabled" : ""}>${done ? T("Invited ✓", "Eingeladen ✓") : at ? T("Invite again", "Nochmal einladen") : T("Invite", "Einladen")}</button></div>`; }).join("")
      || `<p class="muted" style="margin:4px 0">${T("All your friends are here, or you have none yet. Share the link or the QR code.", "Alle deine Freunde sind schon da oder du hast noch keine. Teil den Link oder den QR-Code.")}</p>`;
    $$("[data-inv]", box).forEach(b => b.onclick = async () => { b.disabled = true;
      const {error} = await Social.sb.from("chess_invites").insert({from_id: me, to_id: b.dataset.inv, code, tc: ("p:" + game).slice(0, 12)});
      if (error){ b.disabled = false; toast(T("Couldn't send: ", "Ging nicht: ") + error.message, 3500); return; }
      pgInvited[code + b.dataset.inv] = Date.now(); PNet.publish(); PG.vib(15); draw(); });
    /* the "Invited ✓" turns back into "Invite again" by itself */
    const wait = ids.map(id => pgInvited[code + id]).filter(at => at && Date.now() - at < PG_REINV).map(at => PG_REINV - (Date.now() - at));
    if (wait.length) box._re = setTimeout(draw, Math.min(...wait) + 50); };
  draw();
};

/* ---- links: #p-CODE opens the lobby (at start and while the app is open) ---- */
(() => {
  const c = PNet.fromHash(location.hash);
  if (c){ window.__pgJoin = c; try { history.replaceState(null, "", "#lobby"); } catch(e) {} }
  window.addEventListener("hashchange", () => { if (document.documentElement.classList.contains("np-on")) return; const k = PNet.fromHash(location.hash); if (k) App.go("lobby", {join: k}); });
  Object.assign(TAB_OF, {lobby: "games"});
  const css = `.pg-lbar{gap:6px;align-items:center;margin-bottom:6px;flex-wrap:nowrap}.pg-lbar .btn{white-space:nowrap;padding-left:10px;padding-right:10px}.pg-lbar #lvx{padding:0 9px}
.pg-inv{display:flex;gap:14px;align-items:center}
.pg-ifl{margin-top:4px;max-height:38vh;overflow-y:auto}.pg-ifl .li{padding:7px 0}
.pg-ishr{display:flex;gap:14px;align-items:center;margin-top:12px;padding-top:12px;border-top:1px solid var(--line)}.pg-ishr .pg-qr{width:116px;height:116px}.pg-ishc{flex:1;min-width:0}
.sgl{display:flex;flex-direction:column;gap:12px;padding-top:2px}
.sgl-hd{display:flex;align-items:center;gap:8px}.sgl-ti{display:flex;align-items:center;gap:8px;font:900 22px var(--display);flex:1;min-width:0;white-space:nowrap}.sgl-ti svg{flex:none}.sgl-ti span{overflow:hidden;text-overflow:ellipsis}
.sgl-rk,.sgl-res{flex:none;border:0;background:var(--panel-2);color:inherit;border-radius:999px;padding:7px 12px;font:800 13px var(--body);cursor:pointer;white-space:nowrap}
.sgl-res{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;background:color-mix(in srgb,#FFC93C 22%,var(--panel-2))}
.sgl-lab{font:800 12px var(--body);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}.sgl-lab span{color:var(--fg);margin-left:3px}
.sgl-pls{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:8px;max-height:222px;overflow-y:auto;overscroll-behavior:contain}
.sgl-p{position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 6px 8px;border-radius:16px;background:var(--panel);box-shadow:inset 0 0 0 1px var(--hair,rgba(255,255,255,.06));text-align:center;min-width:0;border:0;color:inherit;font:inherit}
.sgl-p b{font:800 14px var(--body);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sgl-p small{font:800 11.5px var(--body);color:var(--muted);white-space:nowrap}.sgl-p small.ok{color:var(--go-hi)}.sgl-p small.hs{color:#FFC93C}
.sgl-p.rdy{box-shadow:inset 0 0 0 2px var(--go);background:color-mix(in srgb,var(--go) 14%,var(--panel))}.sgl-p.off{opacity:.45}
.sgl-av{position:relative;display:grid;place-items:center;width:46px;height:46px}.sgl-ini{display:grid;place-items:center;border-radius:50%;background:var(--panel-3);font:900 18px var(--display)}
.sgl-w{position:absolute;right:-9px;bottom:-3px;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:14px;background:var(--panel-2);box-shadow:0 0 0 2px var(--panel)}
.sgl-k{position:absolute;top:3px;right:3px;border:0;background:none;color:var(--muted);font:800 17px/1 var(--body);min-width:26px;height:26px;border-radius:13px;cursor:pointer;padding:0}.sgl-k.armed{padding:0 8px;background:var(--bad,#E2523E);color:#fff;font-size:11.5px}
.sgl-inv{cursor:pointer;background:none;box-shadow:inset 0 0 0 2px rgba(127,178,74,.55)}.sgl-inv:active,.sgl-t:active{transform:scale(.97)}
.sgl-plus{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font:900 26px var(--display);background:color-mix(in srgb,var(--go) 24%,transparent);color:var(--go-hi)}
.sgl-set{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.sgl-t{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:16px;background:var(--panel);border:0;color:inherit;font:inherit;text-align:left;min-width:0;cursor:pointer;box-shadow:inset 0 0 0 1px var(--hair,rgba(255,255,255,.06));min-height:58px}
.sgl-t.wide{grid-column:1/-1}.sgl-t .e{flex:none;font-size:26px;line-height:1}.sgl-t .tx{display:flex;flex-direction:column;min-width:0;flex:1}
.sgl-t small{font:800 10.5px var(--body);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.sgl-t b{font:800 16px var(--body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sgl-t i{font:600 12.5px var(--body);font-style:normal;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sgl-t .chev{flex:none;font:900 24px/1 var(--display);color:var(--muted)}.sgl-t.ro{cursor:default}.sgl-t:not(.wide) .chev{display:none}
.sgl-t.wish{background:color-mix(in srgb,#B65CE0 18%,var(--panel));box-shadow:inset 0 0 0 1.5px color-mix(in srgb,#B65CE0 55%,transparent)}
.sgl-foot{display:flex;flex-direction:column;gap:6px}.sgl-go{width:100%;min-height:58px;font-size:19px}.sgl-go.done{background:var(--panel-2);color:var(--go-hi);box-shadow:inset 0 0 0 2px var(--go)}.sgl-go[disabled]{opacity:.65}
.sgl-go.pulse{animation:sglP 1.6s ease-in-out infinite}@keyframes sglP{50%{box-shadow:0 0 0 6px color-mix(in srgb,var(--go) 30%,transparent),inset 0 -4px 0 var(--go-deep,rgba(0,0,0,.25))}}
.sgl-st{margin:0;text-align:center;font:700 13px/1.35 var(--body);color:var(--muted)}
.sgs-h{font:900 21px var(--display);margin:0 0 10px}.sgs-or{text-align:left;margin:14px 0 6px}
.sgs-modes .pg-pk{position:relative;min-height:84px}.sgs-modes .pg-pk small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.sgs-pl{margin-top:3px;font:800 11px var(--body);color:var(--go-hi)}.sgs-og{width:100%;margin-top:10px}
.sgs-cats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.sgs-cat{display:flex;flex-direction:column;align-items:center;gap:3px;padding:9px 4px;border-radius:12px;border:2px solid transparent;background:var(--panel-2);color:inherit;font:inherit;cursor:pointer;min-width:0}
.sgs-cat span{font-size:22px;line-height:1.1}.sgs-cat b{font:800 12px/1.2 var(--body);text-align:center;overflow-wrap:anywhere}.sgs-cat.on,.sgs-big.on{border-color:var(--go);background:color-mix(in srgb,var(--go) 18%,var(--panel-2))}
.sgs-big{display:flex;gap:12px;align-items:center;width:100%;padding:12px;border-radius:16px;border:2px solid transparent;background:var(--panel-2);color:inherit;font:inherit;text-align:left;cursor:pointer}
.sgs-big .e{font-size:28px;line-height:1}.sgs-big b{display:block;font:800 16px var(--body)}.sgs-big small{display:block;color:var(--muted);font:600 12.5px/1.3 var(--body)}
.sgs-col{display:flex;flex-direction:column;gap:8px}.sgs-n{display:grid;grid-template-columns:1fr 1fr;gap:8px}.sgs-n .sgs-big{flex-direction:column;gap:0;align-items:center}.sgs-n b{font:900 30px var(--display)}
.sgs-r{margin-top:10px}.sgs-r .pg-who{text-align:left}.sgs-f{margin:0 0 10px}.sgs-pl{margin-bottom:12px}
.sgl-gm{border:0;background:none;color:inherit;padding:0;cursor:pointer;text-align:left}.sgl-ge{flex:none;font-size:24px;line-height:1}.sgl-sw{flex:none;font-style:normal;font:900 15px var(--body);color:var(--go-hi);background:color-mix(in srgb,var(--go) 18%,var(--panel-2));border-radius:999px;padding:3px 9px;margin-left:2px}
.sgl-alt{align-self:center;margin-top:2px}
.sgs-games{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
.sgs-g{display:flex;flex-direction:column;align-items:center;gap:3px;padding:11px 4px 9px;border-radius:14px;border:2px solid transparent;background:var(--panel-2);color:inherit;font:inherit;cursor:pointer;min-width:0}
.sgs-g span{font-size:26px;line-height:1.1}.sgs-g b{font:800 12.5px/1.2 var(--body);text-align:center;overflow-wrap:anywhere}.sgs-g small{font:700 10.5px var(--body);color:var(--muted)}.sgs-g.on{border-color:var(--go);background:color-mix(in srgb,var(--go) 18%,var(--panel-2))}
.pg-ijn{margin-top:12px}
.pg-qr{width:132px;height:132px;flex:0 0 auto;background:#fff;border-radius:10px;padding:6px}
.pg-qr svg{width:100%;height:100%;display:block}
.pg-btns{display:flex;flex-direction:column;gap:8px;width:100%;max-width:400px;align-items:stretch}
.pg-btns.two{display:grid;grid-template-columns:1fr 1fr}
.pg-badb{background:var(--bad)!important;color:#fff!important;box-shadow:inset 0 -4px 0 rgba(0,0,0,.25)!important}
.pg-big.pg-bad{background:#E2523E;color:#fff}.pg-big.pg-bad .k{color:rgba(255,255,255,.8)}
.pg-big.pg-light{background:#F4F2EE;color:#262421}.pg-big.pg-light .k{color:#6b665f}
.pg-card.mini{width:min(150px,40vw);margin-top:6px}.pg-card.mini .big{font-size:20px}.pg-card.mini .em{font-size:34px}.pg-card.mini .sm{font-size:11.5px;line-height:1.3}.pg-card.mini .f,.pg-card.mini .b{padding:10px;gap:4px}.pg-card.mini .pg-cardtag{font-size:12px;padding:6px 10px}
.pg-pill{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(var(--tab-h,0px) + env(safe-area-inset-bottom,0px) + 12px);z-index:2500;display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:11px 18px;background:var(--go);color:#fff;font:800 15px var(--body);box-shadow:0 8px 22px rgba(0,0,0,.45),inset 0 -3px 0 var(--go-deep);cursor:pointer;white-space:nowrap}
@media (min-width:901px){.pg-pill{bottom:20px}}
@media (max-width:420px){.pg-inv{flex-direction:column;text-align:center}.pg-inv>div{text-align:center!important}.pg-inv .row{justify-content:center}}`;
  const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
})();

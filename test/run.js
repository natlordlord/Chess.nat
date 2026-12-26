#!/usr/bin/env node
/* Chess.nat, signed in, clicked through in a real browser against the stand-in database.
     node test/run.js            everything
     node test/run.js shop chat  only the parts named
   Every part opens the app as a test person on a phone-sized screen, does what a player would do and checks the result on the page
   and in the database. At the end: what failed, plus every error the page or the database reported on the way. */
const L = require("./lib"), {ID} = L;
const only = process.argv.slice(2), results = [], sleep = ms => new Promise(r => setTimeout(r, ms));
let part = "", seen = 0;
const ok = (cond, name, detail) => { results.push({part, name, ok: !!cond, detail: cond ? "" : detail}); console.log((cond ? "  ✓ " : "  ✗ ") + name + (cond || detail == null ? "" : "  →  " + String(detail).slice(0, 300))); return !!cond; };
/* errors the page or the database reported since the last check; "allow" = expected ones (regex on the text) */
async function clean(pages, name, allow){
  const db = (await L.problems()).slice(seen); seen += db.length; let bad = [];
  for (const p of [].concat(pages)) bad = bad.concat(p.bad.splice(0).map(b => p.who + ": " + b.kind + " " + b.text));
  bad = bad.concat(db.map(d => "Datenbank " + d.status + " " + (d.code || "") + " " + d.message + "  ←  " + d.req));
  if (allow) bad = bad.filter(b => !allow.test(b));
  /* a failed request shows up twice (page + database): one line is enough */
  bad = bad.filter(b => !(/^\w+: Anfrage \d+/.test(b) && db.length));
  ok(!bad.length, name + ": keine Fehler", bad.join("\n      "));
}
const txt = (page, sel) => page.locator(sel).first().innerText().then(s => s.replace(/\s+/g, " ").trim(), () => "");
const has = (page, sel) => page.locator(sel).count().then(n => n > 0);
const sums = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#main [data-cnt]")].map(e => [e.dataset.cnt, Number(e.dataset.v)])));
const closeSheets = async page => { for (let i = 0; i < 5 && await has(page, ".dsheet [data-dclose]"); i++){ await page.locator(".dsheet [data-dclose]").last().click({force: true}).catch(() => {}); await sleep(350); } };
const toast = page => page.evaluate(() => [...document.querySelectorAll(".toast")].map(e => e.innerText).join(" | "));
const meals = (who, q = "") => L.table("kcal_meals", "user_id=eq." + ID[who] + "&order=created_at.desc" + q);

const PARTS = {
  /* ---------- invite link: straight to "create an account", no film in the way (Nat, 26.12.2026) ---------- */
  async einladung(browser){
    for (const [route, what] of [["?ref=tester&film=1#invite", "alter Einladungslink"], ["?ref=tester", "neuer Einladungslink"]]){
      const page = await L.open(browser, null, {route, seasoned: false, app: false}); await sleep(1500);   /* a link opens in the browser, not in the home-screen app */
      ok(!(await has(page, ".inv")), what + ": kein Film");
      ok(/@tester/.test(await txt(page, ".onb h2")) && await has(page, '.onb input[type="email"]') && await has(page, '.onb input[type="password"]'), what + ": sofort „@tester hat dich eingeladen“ mit Konto erstellen", await txt(page, ".onb"));
      ok(!/film=|#invite/.test(page.url()), what + ": die Adresse ist aufgeräumt", page.url());
      ok(await page.evaluate(() => localStorage.getItem("chessnat-ref")) === "tester", what + ": der Einlader ist gemerkt");
      await clean(page, what); await page.context().close();
    }
    const page = await L.open(browser, "tester"); await sleep(800);
    const link = await page.evaluate(() => { let u = ""; const n = navigator.share; navigator.share = d => { u = d.url; return Promise.resolve(); }; return Social.shareInvite().then(() => { navigator.share = n; return u; }); });
    ok(/\/\?ref=[a-z0-9_]+$/.test(link), "„Freunde einladen“ teilt den Link direkt zur Anmeldung, ohne Film", link);
    await clean(page, "Einladen teilen"); await page.context().close();
  },
  /* ---------- signing in with email and password ---------- */
  async login(browser){
    const page = await L.open(browser, null, {route: "#account"}); await sleep(600);
    ok(await has(page, 'input[type="email"]'), "Anmeldeseite zeigt das Formular");
    /* Nathan: right at the start, before the account is made: the confirmation email is almost always in spam */
    if (!(await has(page, ".auth-spam"))){ await page.locator("#sw").click(); await sleep(400); }
    ok(/Spam-Ordner|spam folder/i.test(await txt(page, ".auth-spam")), "Konto erstellen: Hinweis, dass die Bestätigungsmail fast immer im Spam-Ordner landet", await txt(page, "#afw")); await page.shot("anmelden-spam");
    await page.locator("#sw").click(); await sleep(400);
    await page.fill('input[type="email"]', "tester@chessnat.test"); await page.fill('input[type="password"]', "falsch123");
    await page.locator("#afw button.go, #afw button[type=submit]").first().click(); await sleep(1200);
    ok(/invalid|falsch|stimmt|Passwort|credentials/i.test(await txt(page, "#afw") + await toast(page)), "falsches Passwort wird abgelehnt und gemeldet", await txt(page, "#afw"));
    await clean(page, "falsches Passwort", /invalid_credentials|Invalid login|Anfrage 400 POST \/auth\/v1\/token/);
    await page.fill('input[type="password"]', "test1234"); await page.locator("#afw button.go, #afw button[type=submit]").first().click();
    await page.waitForFunction(() => window.ChessSite && ChessSite.getSession() && typeof Social !== "undefined" && Social.me, null, {timeout: 15000}).catch(() => {});
    ok(await page.evaluate(() => !!(window.ChessSite.getSession() && Social.me)), "mit richtigem Passwort angemeldet");
    await clean(page, "Anmelden"); await page.context().close();
  },

  /* ---------- Coach Nat: warum der bessere Zug besser ist (Analyse) und worauf man im Spiel hinarbeitet (Sparringspartner) ---------- */
  async coach(browser){
    const page = await L.open(browser, "tester"); await sleep(800);
    /* Nathans Partie gegen Finn bis zum 8. Zug: zweimal hätte der Springer den Bauern auf g5 nehmen können */
    const pgn = '[White "Nat Tester"]\n[Black "Finnel"]\n[Result "*"]\n\n1. e4 e5 2. Bc4 f6 3. Nc3 g5 4. d3 d6 5. Nf3 c5 6. Be3 b6 7. a4 a5 8. O-O *';
    await page.evaluate(p => App.go("review", {pgn: p, meta: {id: "coachtest", color: "w", opp: "Finnel", oppR: 634, result: "*", mode: "friend"}}), pgn);
    await page.waitForFunction(() => Views.review.A && Views.review.A.done, null, {timeout: 180000}).catch(() => {});
    ok(await page.evaluate(() => !!(Views.review.A && Views.review.A.done)), "Analyse fertig");
    const misses = await page.evaluate(() => { const A = Views.review.A; return A.moves.map((m, i) => ({i, san: m.san, c: A.cls[i], best: sanOf(A.fens[i], A.lines[i] && A.lines[i].best)})).filter(x => x.i % 2 === 0 && ["mistake", "miss", "blunder"].includes(x.c)); });
    ok(misses.some(x => x.best === "Nxg5"), "die Analyse findet: Springer schlägt auf g5 wäre besser gewesen", JSON.stringify(misses));
    const at = (misses.find(x => x.best === "Nxg5") || misses[0] || {}).i;
    if (at != null){
      const n0 = (global.__coachWhy || []).length;
      await page.evaluate(i => Views.review.go(i + 1), at);
      await page.waitForSelector("#sp .cw .cw-t", {timeout: 60000}).catch(() => {});
      ok(await has(page, "#sp .cw .cw-t"), "eigener Fehler: Coach Nat erklärt ihn sofort, ohne extra Tippen", await txt(page, "#sp"));
      const sent = (global.__coachWhy || [])[n0] || "";
      ok(/^id (best|r\d+) \((if )?they take back on g5 with the pawn\): Nxg5 fxg5 Qh5\+/m.test(sent), "an die KI geht „was, wenn er mit dem Bauern zurückschlägt“, mit dem Schach der Dame auf h5", sent.slice(-900));
      ok(/^id r\d+ \(if they don't take back\): Nxg5 /m.test(sent), "und „was, wenn er nicht zurückschlägt“", sent.slice(-900));
      ok(/Open lines into their king: e8 to h5 \(f7, g6, h5 empty\)/.test(sent), "Fakt für die KI: die Diagonale vom schwarzen König bis h5 ist leer", sent.slice(0, 1200));
      ok(/Take the pawn/.test(await txt(page, "#sp .cw")) && /h5/.test(await txt(page, "#sp .cw-rule")), "Überschrift, Idee und Merksatz stehen in der Karte");
      /* eine Linie Zug für Zug auf dem Brett */
      const li = await page.evaluate(() => Views.review.A.why[Views.review.A.ply - 1].res.lines.findIndex(L => L.sans[1] === "fxg5")); await page.locator("#sp [data-cwl]").nth(Math.max(0, li)).click(); await sleep(500);
      const st1 = await page.evaluate(() => ({fen: Views.review.board && new Chess(Views.review.A.fens[Views.review.LN.i]).fen(), s: Views.review.LN.s, sq: [...document.querySelectorAll("#bw [data-sq]")].length}));
      ok(st1.s === 1 && /Comment 1 on Nxg5/.test(await txt(page, "#sp .cw-step")), "Linie gewählt: der erste Zug steht auf dem Brett, mit Satz dazu", JSON.stringify(st1) + " " + await txt(page, "#sp .cw-step"));
      await page.locator("#sp [data-cwn]").click(); await sleep(300); await page.locator("#sp [data-cwn]").click(); await sleep(300);
      ok(/They:|You:|Gegner:|Du:/.test(await txt(page, "#sp .cw-step")) && /Comment 3 on Qh5\+/.test(await txt(page, "#sp .cw-step")), "weiter: Zug für Zug, wer zieht und warum", await txt(page, "#sp .cw-step"));
      const box = await page.locator("#bw").boundingBox(); await page.mouse.click(box.x + box.width * .8, box.y + box.height / 2); await sleep(500);
      ok(await page.evaluate(() => Views.review.LN && Views.review.LN.s === 4), "Tippen rechts aufs Brett geht in der Linie weiter (nicht in der Partie)");
      ok(await has(page, "#sp .rv-off [data-back]") && await has(page, "#sf .rv-backbig"), "in einer Variante: „Back to the game“ groß oben und unten");
      const sent2 = (global.__coachWhy || [])[n0] || "", lm = sent2.match(/^id \w+ \((if )?they take back on g5 with the pawn\): (.*)$/m);
      ok(lm && lm[2].trim().split(/\s+/).length >= 8, "die Variante „er schlägt zurück“ ist mindestens 8 Halbzüge lang", lm ? lm[2] : sent2.slice(-600));
      ok(/   \d+\. Qh5\+ = you: queen d1→h5, check, material afterwards/.test(sent2), "die KI bekommt zu jedem Zug, was er tut (Schach, Material)", sent2.slice(-900));
      /* eine Mattführung wird bis zum Matt gespielt: die Falle im Alien Gambit, 8...Kg6?? 9.Ne5+ */
      const mateLine = await page.evaluate(async () => { const fen = "rnbq1b1r/pp2p1p1/5nkp/2p5/2BP4/5N2/PPP2PPP/R1BQK2R w KQ - 2 9", L = {sans: ["Ne5+"], end: 9994}; await Coach.finish(fen, L); return L.sans.join(" "); });
      ok(/#$/.test(mateLine), "eine Variante mit erzwungenem Matt läuft bis zum Matt", mateLine);
      await page.locator("#sf .rv-backbig").click(); await sleep(400);
      ok(await page.evaluate(i => !Views.review.LN && Views.review.A.ply === i + 1, at), "„Back to the game“ stellt die Partie wieder her");
      /* selbst ziehen: ein eigener kleiner Variantenbaum */
      await page.evaluate(i => Views.review.go(i), at); await sleep(300);
      ok(await page.evaluate(() => Views.review.board.canPick("f3") && !Views.review.board.canPick("e8")), "im Review lassen sich die Figuren der Seite am Zug anfassen");
      await page.evaluate(() => Views.review.board.onMove("f3", "g5")); await sleep(300);
      ok(await page.evaluate(() => Views.review.xOn() && Views.review.A.X.nodes.length === 1) && await has(page, "#sp .rv-off") && /Nxg5/.test(await txt(page, "#sp .xp-tree")), "eigener Zug: eigene Linie mit Leiste „zurück zur Partie“", await txt(page, "#sp"));
      await page.waitForFunction(() => { const n = Views.review.A.X.nodes[0]; return n.cls && n.reply; }, null, {timeout: 30000}).catch(() => {});
      ok(await page.evaluate(() => { const n = Views.review.A.X.nodes[0]; return !!(n.cls && n.reply && Views.review.board.arrows.some(a => a[2] === "b")); }), "der Zug wird bewertet, die Antwort der Engine steht als blauer Pfeil da");
      await page.locator("#sp [data-xreply]").click(); await sleep(400);
      ok(await page.evaluate(() => Views.review.A.X.nodes.length === 2 && Views.review.A.X.cur === 1), "„Play the answer“ spielt die Antwort der Engine in die Linie");
      const g1 = global.__coachGoal || 0; await page.locator("#sp [data-xgoal]").click(); await page.waitForFunction(() => /open king/.test(document.querySelector("#sp").innerText), null, {timeout: 20000}).catch(() => {});
      ok((global.__coachGoal || 0) > g1, "„Ask Coach Nat“ fragt nach dem Ziel in der eigenen Stellung");
      const box2 = await page.locator("#bw").boundingBox(); await page.mouse.click(box2.x + box2.width * .2, box2.y + box2.height / 2); await sleep(300); await page.mouse.click(box2.x + box2.width * .2, box2.y + box2.height / 2); await sleep(300);
      ok(await page.evaluate(() => Views.review.A.X.cur === -1), "Tippen links aufs Brett geht in der eigenen Linie zurück");
      await page.evaluate(() => Views.review.board.onMove("d1", "e2")); await sleep(500);
      ok(/\(/.test(await txt(page, "#sp .xp-tree")) && await page.evaluate(() => Views.review.A.X.nodes.filter(n => n.parent === -1).length === 2), "ein anderer Zug von dort wird eine Nebenvariante in Klammern", await txt(page, "#sp .xp-tree"));
      await page.shot("review-eigene-zuege");
      await page.locator("#sp .rv-off [data-back]").click(); await sleep(400);
      ok(await page.evaluate(i => !Views.review.xOn() && Views.review.A.ply === i, at) && await has(page, "#sp [data-xback]"), "zurück zur Partie; die eigene Linie lässt sich wieder öffnen");
      const n1 = (global.__coachWhy || []).length; await page.evaluate(i => { Views.review.A.why = {}; Views.review.go(i + 1); }, at); await sleep(1500);
      ok((global.__coachWhy || []).length === n1 && await has(page, "#sp .cw .cw-t"), "ein zweites Mal kommt die Erklärung aus dem Speicher, ohne neue KI-Anfrage");
    }
    await page.shot("coach-warum");
    await clean(page, "Coach in der Analyse");
    /* im Spiel: der Sparringspartner fragt Coach Nat nach dem Ziel, ohne den Zug zu verraten */
    await page.evaluate(() => { App.go("bots"); }); await sleep(600);
    await page.evaluate(() => { const V = Views.bots; V.start(BOTS.find(b => b.id === "ines"), "w", {spar: true, coach: false, hints: false, threats: false, tips: false, level: "normal", tc: null, rated: false}); }); await sleep(1200);
    await page.waitForSelector("[data-goal]", {timeout: 15000}).catch(() => {});
    if (ok(await has(page, "[data-goal]"), "Sparringspartner zeigt „What should I aim for here?“")){
      const g0 = global.__coachGoal || 0; await page.locator("[data-goal]").first().click();
      await page.waitForFunction(() => /open king/.test(document.body.innerText), null, {timeout: 30000}).catch(() => {});
      ok((global.__coachGoal || 0) > g0 && /Go after their open king/.test(await page.evaluate(() => document.body.innerText)), "Coach Nat antwortet mit dem Ziel");
    }
    await clean(page, "Coach im Spiel"); await page.context().close();
  },

  /* ---------- Spielende: Matt-Animation über dem König, danach der Endbildschirm mit Genauigkeit, Game-Rating und Coach Nat ---------- */
  async eroeffnung(browser){
    const page = await L.open(browser, "tester"); await sleep(800);
    await page.evaluate(() => Openings.load()); await sleep(300);
    const S = async l => page.evaluate(l => { const t = new Chess(), f = [t.fen()]; l.split(" ").forEach(m => { t.move(m); f.push(t.fen()); }); return Openings.sides(f); }, l);
    let r = await S("e4 e6 Bc4 Ne7 d3 Nbc6 Nf3 d5 Bf4"); ok(r.w === "Bishop's Opening" && r.b === "French Defense", "1.e4 e6 2.Bc4: Weiß Läuferspiel, Schwarz Französisch → " + JSON.stringify(r));
    r = await S("e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7"); ok(r.w === "Alien Gambit" && r.b === "Caro-Kann Defense", "Alien Gambit für Weiß, Caro-Kann für Schwarz → " + JSON.stringify(r));
    r = await S("e4 e5 Nf3 Nc6 Bc4 Bc5"); ok(r.w === "Italian Game" && r.b === "Giuoco Piano", "Italienisch: Weiß Italian Game, Schwarz Giuoco Piano → " + JSON.stringify(r));
    r = await S("d4 d5 Bf4 Nf6 e3 e6"); ok(/London/.test(r.w) && r.b, "Londoner System erkannt → " + JSON.stringify(r));
    r = await S("e4 c5 Nf3 d6 d4"); ok(/Sicilian/.test(r.b) && r.w === "Open Sicilian", "Sizilianisch für Schwarz, Offenes Sizilianisch für Weiß → " + JSON.stringify(r));
    /* im Spiel gegen den Bot: unter dem Namen steht, was du spielst und was der Bot spielt */
    await page.evaluate(() => App.go("bots")); await sleep(500);
    await page.evaluate(() => Views.bots.start(BOTS.find(b => b.id === "ines"), "w", {spar: false, coach: false, hints: false, threats: false, tips: false, level: "normal", tc: null, rated: false})); await sleep(1000);
    await page.evaluate(() => { const G = Views.bots.G; G.thinking = true; ["e4", "e6", "Bc4", "Ne7"].forEach(m => G.g.move(m)); G.board.set(G.g, null); G.thinking = false; Views.bots.panel(); }); await sleep(400);
    const tx = await txt(page, ".opn-sides"); ok(/(You|Du)[\s\S]*(Bishop's Opening|Läuferspiel)/.test(tx) && /Ines[\s\S]*(French Defense|Französisch)/.test(tx), "Spiel: „Du – Läuferspiel“, „Ines – Französisch“ → " + tx.replace(/\s+/g, " "));
    await page.evaluate(() => document.querySelectorAll(".lvup, .ntf, .notif").forEach(n => n.remove())); await page.evaluate(() => document.querySelector(".opn") && document.querySelector(".opn").scrollIntoView({block: "center"})); await sleep(300); await page.shot("eroeffnung-seiten");
    /* Partieanalyse: beide Seiten in der Eröffnungskarte, Felder in der Farbe der Bewertung */
    await page.evaluate(() => { const p = '[White "Nat Tester"]\n[Black "Ines"]\n[Result "0-1"]\n\n1. e4 e6 2. Bc4 Ne7 3. d3 Nbc6 4. Nf3 d5 5. Bf4 dxc4 6. dxc4 Qxd1+ 7. Kxd1 Bd7 0-1'; App.go("review", {pgn: p, meta: {id: "t-op", color: "w", result: "0-1", opponent: "Ines"}}); });
    await page.waitForSelector(".opn-sides", {timeout: 120000}).catch(() => {});
    const rt = await txt(page, ".opn-sides"); ok(/(You|Du)[\s\S]*Bishop's Opening/.test(rt) && /Ines[\s\S]*French Defense/.test(rt), "Partieanalyse: „Du – Bishop's Opening“, „Ines – French Defense“ → " + rt.replace(/\s+/g, " "));
    await page.evaluate(() => Views.review.go && Views.review.go(3)); await sleep(500);
    await page.waitForFunction(() => Views.review.A && Views.review.A.cls && Views.review.A.cls.length > 4, null, {timeout: 150000}).catch(() => {});
    ok(await page.evaluate(() => document.querySelectorAll(".sq.tint").length === 2), "Partieanalyse: die zwei Felder des Zugs in der Farbe seiner Bewertung");
    await page.shot("review-farbe");
    await page.close();
    /* am Laptop: das Zeichen bleibt klein und verdeckt die Figur nicht */
    { const dp = await L.open(browser, "tester", {desktop: true}); await sleep(800);
      await dp.evaluate(() => { const p = '[White "Nat Tester"]\n[Black "Ines"]\n[Result "0-1"]\n\n1. e4 e6 2. Bc4 Ne7 3. d3 Nbc6 4. Nf3 d5 5. Bf4 dxc4 6. dxc4 Qxd1+ 7. Kxd1 Bd7 0-1'; App.go("review", {pgn: p, meta: {id: "t-op", color: "w", result: "0-1", opponent: "Ines"}}); });
      await dp.waitForFunction(() => Views.review.A && Views.review.A.cls && Views.review.A.cls.length > 4, null, {timeout: 150000}).catch(() => {});
      await dp.evaluate(() => Views.review.go(3)); await sleep(500);
      ok(await dp.evaluate(() => { const b = document.querySelector(".badge-mv").getBoundingClientRect(), q = document.querySelector('.sq[data-sq="c4"]').getBoundingClientRect(); return b.width < q.width * .45 && b.width > 18; }), "am Laptop: Zeichen der Zug-Bewertung kleiner als ein halbes Feld");
      await dp.shot("review-farbe-laptop"); await dp.close(); }
  },
  async matt(browser){
    const page = await L.open(browser, "tester"); await sleep(800);
    await page.evaluate(() => App.go("bots")); await sleep(500);
    /* Weiß setzt mit der Dame auf f7 matt */
    await page.evaluate(() => Views.bots.start(BOTS.find(b => b.id === "ines"), "w", {spar: false, coach: false, hints: false, threats: false, tips: false, level: "normal", tc: null, rated: false}, "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4")); await sleep(1200);
    await page.evaluate(() => Views.bots.G.board.onMove("h5", "f7")); await sleep(500);
    ok(await has(page, ".ef-conf i"), "gewonnen: Konfetti aus dem Feld des Siegers"); await sleep(200);
    ok(/Checkmate|Schachmatt/.test(await txt(page, ".endfx.lose .ef-pill")) && /Winner|Sieger/.test(await txt(page, ".endfx.win .ef-pill")) && await page.evaluate(() => !!document.querySelector(".endfx.lose") && document.querySelector(".endfx.lose").style.top === "0%"), "Matt: rotes Feld mit weißem König und „Schachmatt“ am schwarzen König (e8), grünes Feld mit Krone und „Sieger“ beim weißen");
    ok(!(await has(page, ".overlay .card-over")), "der Endbildschirm wartet, bis man das Matt gesehen hat");
    await page.evaluate(() => document.querySelectorAll(".lvup, .ntf, .notif").forEach(n => n.remove())); await sleep(500); await page.shot("matt-animation");
    await page.waitForSelector(".overlay .card-over", {timeout: 6000}).catch(() => {});
    ok(await has(page, ".overlay .card-over") && /won|gewonnen/i.test(await txt(page, ".overlay .card-over")), "danach kommt der Endbildschirm „You won“");
    ok(await has(page, ".endfx.lose"), "die Zeichen bleiben auf dem Brett stehen");
    /* Zug-Bewertung auf dem Brett: beide Felder des Zugs in der Farbe der Bewertung, kleines Zeichen in der Ecke */
    await page.evaluate(() => { const B = Views.bots.G.board; B.badge("f7", CLS.brilliant.sym, CLS.brilliant.c); });
    ok(await page.evaluate(() => { const t = [...document.querySelectorAll(".sq.tint")].map(d => d.dataset.sq).sort().join(); const b = document.querySelector(".badge-mv").getBoundingClientRect(), q = document.querySelector('.sq[data-sq="f7"]').getBoundingClientRect(); return t === "f7,h5" && b.width < q.width * .5; }), "Zug-Bewertung: Von- und Zielfeld in der Farbe der Bewertung, das Zeichen kleiner als ein halbes Feld");
    await page.evaluate(() => Views.bots.G.board.badge(null)); ok(await page.evaluate(() => !document.querySelector(".sq.tint")), "ohne Bewertung keine Färbung");
    /* am Computer: die Zeichen bleiben so groß wie ein Feld, das Label klein */
    { const dp = await L.open(browser, "tester", {desktop: true}); await sleep(800); await dp.evaluate(() => App.go("bots")); await sleep(500);
      await dp.evaluate(() => Views.bots.start(BOTS.find(b => b.id === "ines"), "w", {spar: false, coach: false, hints: false, threats: false, tips: false, level: "normal", tc: null, rated: false}, "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4")); await sleep(1200);
      await dp.evaluate(() => Views.bots.G.board.onMove("h5", "f7")); await sleep(900);
      ok(await dp.evaluate(() => { const p = document.querySelector(".endfx.lose .ef-pill").getBoundingClientRect(), q = document.querySelector(".endfx.lose").getBoundingClientRect(); return p.height < q.height * .4 && p.width < q.width * 1.4 && !!document.querySelector(".endfx.lose .ef-k"); }), "am Computer: „Schachmatt“-Label klein (unter 40 % der Feldhöhe), statt # der weiße König");
      await dp.shot("matt-desktop"); await dp.close(); }
    /* Aufgeben: dasselbe, mit Fahne und „Aufgegeben“ */
    await page.evaluate(() => Views.bots.start(BOTS.find(b => b.id === "ines"), "w", {spar: false, coach: false, hints: false, threats: false, tips: false, level: "normal", tc: null, rated: false})); await sleep(1000);
    await page.evaluate(() => Views.bots.finish("0-1", "by resignation")); await sleep(400);
    ok(/Resigned|Aufgegeben/.test(await txt(page, ".endfx.lose .ef-pill")) && /Winner|Sieger/.test(await txt(page, ".endfx.win .ef-pill")) && !(await has(page, ".overlay .card-over")), "Aufgeben: rotes Feld mit Fahne und „Aufgegeben“ an deinem König, erst danach der Endbildschirm");
    await page.waitForSelector(".overlay .card-over", {timeout: 5000}).catch(() => {}); ok(await has(page, ".overlay .card-over"), "der Endbildschirm kommt danach");
    /* die Auswertung auf dem Endbildschirm: dieselbe Partie wie gegen Finn */
    const pgn = '[White "Nat Tester"]\n[Black "Finnel"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 f6 3. Nc3 g5 4. d3 d6 5. Nf3 c5 6. Be3 b6 7. a4 a5 8. O-O *';
    const s0 = (global.__coachSum || []).length;
    await page.evaluate(p => { const o = Views.bots.G.board.overlay('<div class="card-over has-emst"><h3>You won!</h3><div class="grid2"><button class="btn go" id="rv">Game Review</button><button class="btn">Rematch</button></div></div>'); EndReview.mount(o, {pgn: p, me: "w", oppName: "Finnel", res: "1-0", why: "by checkmate"}); }, pgn);
    ok(await has(page, ".overlay .end-coach .end-bub") && await page.evaluate(() => document.querySelectorAll(".overlay .end-tiles .et .cls svg").length === 3), "Endbildschirm: Coach Nat mit Sprechblase „analysiert die Partie …“, darunter drei Kacheln mit wechselnden Zug-Symbolen");
    await page.waitForSelector(".overlay .end-acc", {timeout: 180000}).catch(() => {});
    const card = await txt(page, ".overlay .end-an");
    ok(/Game[ -]rating ≈ \d+/i.test(card) && /Finnel/.test(card) && (card.match(/\d+\.\d/g) || []).length >= 2, "Genauigkeit und Game-Rating für beide stehen da", card);
    await page.waitForFunction(() => /open king/.test((document.querySelector(".overlay .end-an") || {}).innerText || ""), null, {timeout: 20000}).catch(() => {});
    const sent = (global.__coachSum || [])[s0] || "";
    ok(/Decided by the open king/.test(await txt(page, ".overlay .end-an")) && /move 6, you played Be3 \((mistake|miss|blunder)\), better was Nxg5/.test(sent), "Coach Nat sagt, woran es lag (mit den Schlüsselmomenten)", sent.slice(-600));
    /* Nat, Nov 2026: the coach said "you lost your queen on d1 to the bishop on c4" – it only had the move names. Now every key moment comes with what really happened on the board */
    ok(/move 6, you played Be3[^\n]*\n   on the board: you: bishop c1→e3/.test(sent) && /better was: you: knight f3→g5, takes the pawn on g5/.test(sent) && /their best answer would have been: they: /.test(sent) && /At the end: material [+-]?\d+ for you/.test(sent), "Coach Nat bekommt zu jedem Schlüsselmoment, was wirklich auf dem Brett passiert ist (schlagen, Material) – und darf nichts anderes erfinden", sent.slice(-900));
    /* accuracy like Lichess: one blunder among good moves pulls it down hard; same moves without the blunder stay high */
    const ac = await page.evaluate(() => { const wp = new Array(21).fill(50), col = Array.from({length: 20}, (_, i) => i % 2 ? "b" : "w");
      const l1 = col.map((c, i) => c === "w" && i === 8 ? 40 : 1), a1 = accuracyGame(wp, l1, col), old = accuracyFrom(l1.filter((_, i) => col[i] === "w")); return {neu: a1.w, alt: old, b: a1.b}; });
    /* strict like Chess.com (Nat: "Go ja"): giving the queen away in an already lost game still counts – winning chances alone barely moved there */
    const st = await page.evaluate(() => { const g = new Chess(), f = [g.fen()], mv = []; "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4".split(" ").forEach(x => { mv.push(g.move(x)); f.push(g.fen()); });
      const ev = f.map((_, i) => i <= 8 ? -600 : -1500), A = {moves: mv, fens: f, evals: ev, lines: f.map(() => Object.assign([], {best: "h2h4"})), cls: []}; Views.review.classify.call({A}); return A.sum; });
    ok(st.accW < st.rawW - 10 && st.accB > 95, `Genauigkeit streng wie bei Chess.com: Dame weggegeben in schon verlorener Stellung drückt sie deutlich (${st.accW} statt ${st.rawW}), der andere bleibt bei ${st.accB}`, JSON.stringify(st));
    ok(ac.neu < ac.alt - 3 && ac.neu < 78 && ac.b > 90, `Genauigkeit wie bei Lichess: ein grober Patzer unter 10 Zügen drückt sie stärker (${ac.neu.toFixed(1)} statt bisher ${ac.alt.toFixed(1)}), ohne Patzer bleibt sie hoch (${ac.b.toFixed(1)})`, JSON.stringify(ac));
    await page.evaluate(() => { document.querySelectorAll(".lvup, .ntf").forEach(n => n.remove()); [...document.body.children].forEach(n => { if (getComputedStyle(n).position === "fixed" && !n.querySelector(".overlay") && !n.matches("nav,.tabbar,#app,main")) n.remove(); }); }); await page.shot("endbildschirm");
    ok(await page.evaluate(p => !!(Views.review.cache && Views.review.cache[p]), pgn), "die Analyse liegt schon für das Review bereit");
    await clean(page, "Spielende"); await page.context().close();
  },

  /* ---------- Eröffnungs-Sparring mit Coach Nat: das Alien Gambit ---------- */
  async sparring(browser){
    const page = await L.open(browser, "tester"); await sleep(800);
    await page.evaluate(() => App.go("learn")); await sleep(600);
    ok(await has(page, "#cnsp") && /Alien Gambit/.test(await txt(page, ".cn-card")), "Lernen: Karte „Eröffnungs-Sparring mit Coach Nat“ mit dem Alien Gambit", await txt(page, ".cn-card"));
    await page.locator("#cnsp").click(); await sleep(900);
    ok(await page.evaluate(() => App.route === "repdrill" && Views.repdrill.A.id === "alien" && Views.repdrill.me === "w"), "Sparring startet: du spielst Weiß im Alien Gambit");
    /* alle Varianten sind gültige Züge und der weiße Zug ist in gleichen Stellungen immer derselbe */
    const chk = await page.evaluate(() => { const A = THEORY.find(t => t.id === "alien"), seen = {}, bad = [];
      A.lines.forEach(L => { const t = new Chess(); L.san.split(" ").forEach(m => { const k = t.fen().split(" ").slice(0, 2).join(" "); if (t.turn() === "w"){ if (seen[k] && seen[k] !== m) bad.push(L.name + ": " + m + " vs " + seen[k]); seen[k] = m; } if (!t.move(m)) bad.push(L.name + ": illegal " + m); }); });
      return {n: A.lines.length, bad, mates: A.lines.filter(L => { const t = new Chess(); L.san.split(" ").forEach(m => t.move(m)); return t.in_checkmate(); }).length}; });
    ok(chk.n >= 12 && !chk.bad.length && chk.mates === 2, "15 Varianten, alle Züge gültig, Weiß spielt in gleicher Stellung immer gleich, zwei enden mit Matt", JSON.stringify(chk));
    await page.evaluate(() => { const V = Views.repdrill; V.pickLine = () => 0; V.next(); }); await sleep(600);   /* the main line, so the test is the same every time */
    /* ein falscher Zug: Coach Nat zeigt den richtigen und sagt, warum */
    await page.evaluate(() => Views.repdrill.board.onMove("g1", "f3")); await sleep(500);
    const n1 = await txt(page, "#sp .cn-note");
    ok(/e4/.test(n1) && await page.evaluate(() => Views.repdrill.miss === 1), "falscher Zug: Coach Nat zeigt den Zug des Repertoires", n1);
    /* die Variante zu Ende spielen */
    for (let k = 0; k < 40; k++){
      const st = await page.evaluate(() => { const V = Views.repdrill; return {ply: V.ply, n: V.mv.length, turn: V.t.turn(), me: V.me}; });
      if (st.ply >= st.n) break;
      if (st.turn === st.me){ await page.evaluate(() => { const V = Views.repdrill, g = new Chess(V.t.fen()), m = g.move(V.mv[V.ply]); V.board.onMove(m.from, m.to, m.promotion); }); await sleep(250); }
      else await sleep(700);
    }
    const end = await page.evaluate(() => ({ply: Views.repdrill.ply, n: Views.repdrill.mv.length, name: Views.repdrill.L.name}));
    ok(end.ply === end.n && await has(page, "#rdp"), "Variante durchgespielt, „Weiterspielen“ wird angeboten", JSON.stringify(end));
    const notes = await page.evaluate(() => Object.values(Views.repdrill.L.notes || {}).length);
    ok(notes >= 2 && /Line|Variante/.test(await txt(page, "#sp")), "jede Variante hat Erklärungen, am Ende steht ihr Name", end.name);
    ok(/Schwarz|Black|Läufer|bishop|Springer|knight|König|king/.test(await txt(page, "#sp .cn-note")), "die Erklärung von Coach Nat steht da (auf Deutsch, wenn die App Deutsch ist)", await txt(page, "#sp .cn-note"));
    await page.shot("sparring-alien");
    const fenEnd = await page.evaluate(() => Views.repdrill.t.fen());
    await page.locator("#rdp").click(); await sleep(1500);
    ok(await page.evaluate(f => App.route === "bots" && !!Views.bots.G && !!Views.bots.G.opt.spar && Views.bots.G.startFen === f && Views.bots.G.color === "w", fenEnd), "„Weiterspielen“: Partie gegen einen Bot ab dieser Stellung, Sparringspartner an", await page.evaluate(() => JSON.stringify({r: App.route, s: Views.bots.G && Views.bots.G.startFen})));
    /* eine Fallen-Variante, die mit Matt endet: Matt wie in einer echten Partie */
    await page.evaluate(() => App.go("repdrill", {id: "alien"})); await sleep(800);
    await page.evaluate(() => { const V = Views.repdrill, i = V.A.lines.findIndex(L => /10\.\.\.g6/.test(L.name)); V.pickLine = () => i; V.next(); }); await sleep(600);
    for (let k = 0; k < 40; k++){ const st = await page.evaluate(() => { const V = Views.repdrill; return {ply: V.ply, n: V.mv.length, turn: V.t.turn()}; }); if (st.ply >= st.n) break;
      if (st.turn === "w"){ await page.evaluate(() => { const V = Views.repdrill, g = new Chess(V.t.fen()), m = g.move(V.mv[V.ply]); V.board.onMove(m.from, m.to, m.promotion); }); await sleep(250); } else await sleep(700); }
    await sleep(400); ok(await has(page, ".endfx.lose") && !(await has(page, "#rdp")), "Fallen-Variante mit Matt: Matt-Zeichen, kein „Weiterspielen“");
    await clean(page, "Sparring"); await page.context().close();
  },

  /* ---------- Kalorien: Start, Suche, Mengen, selbst eintragen, Vorschläge, Sprechen, Barcode ---------- */
  async kcal(browser){
    const page = await L.open(browser, "tester", {before: () => {
      /* a speech recognition that "hears" what the test says (headless browsers have none that works) */
      class SR { start(){ SR.cur = this; setTimeout(() => this.onstart && this.onstart(), 10); } stop(){ setTimeout(() => this.onend && this.onend(), 20); } abort(){ this.stop(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = SR; window.__hear = t => { const r = SR.cur; if (r && r.onresult) r.onresult({resultIndex: 0, results: Object.assign([Object.assign([{transcript: t, confidence: .9}], {isFinal: true})], {length: 1})}); };
    }});
    const s0 = await sums(page);
    ok(await page.evaluate(() => App.route === "home" && Views.home.k === true), "Start ist der Kalorien-Tracker");
    ok(s0.kcal === 1340 && s0.protein === 75 && s0.carbs === 175 && s0.fat === 31, "alle vier Werte stimmen mit der Datenbank (1.340 kcal, 75 P, 175 KH, 31 F)", JSON.stringify(s0));
    ok(/Frühstück/.test(await txt(page, "#main .kc-list2")), "Einträge innerhalb von 15 Minuten stehen als eine Mahlzeit (Frühstück) mit Summe");
    await clean(page, "Kalorien-Start");

    /* search: keyboard at once, pick, amount, add */
    await page.tap("[data-kc-find]"); await sleep(500);
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id === "kcq"), "Suche: Tastatur-Fokus sofort im Suchfeld");
    await page.keyboard.type("milch", {delay: 20}); await page.waitForSelector('.kc-sres:has-text("Weihenstephan")', {timeout: 5000}).catch(() => {});
    ok(/Vollmilch/.test(await txt(page, ".kc-sres")), "Suche findet „Vollmilch“ mit kcal");
    await page.tap('.kc-sres:has-text("Weihenstephan")'); await sleep(600); await page.tap('.kc-sov [data-g="500"]'); await sleep(300); await page.tap(".kc-sov [data-add]"); await sleep(1200);
    let m = (await meals("tester", "&limit=1"))[0];
    ok(m && m.source === "search" && m.kcal === 320 && m.grams === 500, "2 Portionen (500 g) Vollmilch → 320 kcal gespeichert", m && [m.title, m.source, m.kcal, m.grams].join(" "));
    ok((await sums(page)).kcal === 1660, "Tageszahl läuft auf 1.660", JSON.stringify(await sums(page)));
    ok(!(await has(page, ".kc-sov")), "Suche schließt sich nach dem Hinzufügen");
    await clean(page, "Suche");

    /* eggs count in pieces */
    await page.tap("[data-kc-find]"); await sleep(400); await page.keyboard.type("eier", {delay: 20}); await page.waitForSelector('.kc-sres:has-text("Landliebe")', {timeout: 5000}).catch(() => {}); await page.tap('.kc-sres:has-text("Landliebe")'); await sleep(600);
    ok(/Stück|Ei\b|Eier/.test(await txt(page, ".kc-sov .kc-sres.open, .kc-sov")), "Eier: Auswahl in Stück", (await txt(page, ".kc-sov")).slice(0, 200));
    await page.shot("kcal-suche-eier"); await page.tap("#kcsx"); await sleep(400);

    /* an entry: type a new amount, everything follows live and is saved when you leave the field */
    await page.locator("#main [data-meal]", {hasText: "Haferflocken"}).first().tap(); await sleep(600);
    const g = page.locator(".dsheet input[data-g]").first(); await g.tap(); await sleep(150); await page.keyboard.type("160", {delay: 120}); await sleep(700);
    ok(/810 kcal/.test(await txt(page, ".dsheet")), "Menge 80 → 160 g Haferflocken: Kalorien laufen live mit (520 → 810 kcal)", (await txt(page, ".dsheet")).slice(0, 160));
    await page.keyboard.press("Tab"); await sleep(900);
    m = (await L.table("kcal_meals", "title=eq.Haferflocken mit Banane"))[0];
    ok(m.kcal === 810 && m.items[0].kcal === 580, "beim Verlassen des Felds gespeichert (810 kcal, Haferflocken 580)", m.kcal + " / " + JSON.stringify(m.items.map(i => i.kcal)));
    ok(await has(page, ".dsheet"), "der Dialog bleibt dabei offen");
    /* "2×" only shows what it would be; × leaves the meal as it was, "Passt" keeps it */
    const openHafer = async () => { await page.locator("#main [data-meal]", {hasText: "Haferflocken"}).first().tap(); await sleep(700); };
    await page.locator('.dsheet [data-f="2"]').tap(); await sleep(900);
    m = (await L.table("kcal_meals", "title=eq.Haferflocken mit Banane"))[0];
    ok(m.kcal === 810 && /1\.620/.test(await txt(page, ".dsheet")) && /Erst „Passt“/.test(await txt(page, ".dsheet")), "„2ד zeigt nur die Vorschau (1.620 kcal) mit Hinweis, gespeichert ist noch nichts", m.kcal + " / " + (await txt(page, ".dsheet")).slice(0, 120)); await page.shot("kcal-mal2");
    await page.locator(".dsheet .dx").last().tap(); await sleep(700);
    m = (await L.table("kcal_meals", "title=eq.Haferflocken mit Banane"))[0]; ok(m.kcal === 810 && !(await has(page, ".dsheet")), "mit × geschlossen: der Eintrag bleibt bei 810 kcal", m.kcal);
    await openHafer(); ok(/810/.test(await txt(page, ".dsheet .kc-mk")), "wieder geöffnet: zeigt den alten Wert", await txt(page, ".dsheet .kc-mk"));
    await page.locator('.dsheet [data-f="2"]').tap(); await sleep(500); await page.locator(".dsheet .kc-row2 .btn.go").tap(); await sleep(1000);
    m = (await L.table("kcal_meals", "title=eq.Haferflocken mit Banane"))[0]; ok(m.kcal === 1620 && !(await has(page, ".dsheet")), "„2ד und dann „Passt“ verdoppelt den Eintrag (1.620 kcal)", m.kcal);
    await openHafer();
    await page.locator(".dsheet [data-pin]").tap(); await sleep(700);
    ok((await L.table("kcal_profile", "user_id=eq." + ID.tester))[0].pins.length === 1, "Anpinnen wird im Profil gespeichert");
    await closeSheets(page); await sleep(300);
    ok(await has(page, "#main .kc-pinm"), "Angepinntes steht bei den Vorschlägen mit Pin");
    await clean(page, "Eintrag ändern");

    /* "Ändern": typing into "Was" lists the real products, a tap takes that product and keeps the amount */
    await page.locator("#main [data-meal]", {hasText: "Hähnchen"}).first().tap(); await sleep(500); await page.locator('.dsheet [data-it="0"]').tap(); await sleep(500);
    await page.fill("#kpn", ""); await page.tap("#kpn"); await page.keyboard.type("hähnchen", {delay: 25}); await page.waitForSelector('#kpsg [data-sg]:has-text("Wiesenhof")', {timeout: 5000}).catch(() => {});
    ok(/Wiesenhof/.test(await txt(page, "#kpsg")) && /kcal \/ 100 g/.test(await txt(page, "#kpsg")), "Ändern: beim Tippen in „Was“ erscheinen die echten Produkte zur Auswahl", await txt(page, "#kpsg")); await page.shot("kcal-aendern-produkte");
    await page.locator('#kpsg [data-sg]:has-text("Wiesenhof")').tap(); await sleep(900);
    if (await has(page, '.dsheet [data-ck="cooked"]')){ await page.tap('.dsheet [data-ck="dry"]'); await sleep(500); await page.fill("#kcg", "200"); await page.locator("#kcg").blur(); await page.tap("#kcadd"); await sleep(1000); }
    else if (await has(page, "#kcadd")){ await page.fill("#kcg", "200"); await page.locator("#kcg").blur(); await page.tap("#kcadd"); await sleep(1000); }
    m = (await L.table("kcal_meals", "title=like.H*hnchen*"))[0];
    ok(m && m.items && /Hähnchenbrustfilet \(Wiesenhof\)/.test(m.items[0].name) && m.items[0].code === "4000000000086" && m.kcal === 212, "das gewählte Produkt ersetzt die Position mit seinen eigenen Werten (200 g = 212 kcal)", JSON.stringify(m && [m.kcal, m.items]).slice(0, 300));
    await closeSheets(page); await clean(page, "Produkt in „Ändern“ wählen");

    /* typing your own entry */
    await page.tap("#kcmanual"); await sleep(500); await page.fill("#kcmt", "Proteinshake");
    const nums = page.locator(".dsheet [data-k]"); await nums.nth(0).fill("210"); await nums.nth(1).fill("8,5"); await nums.nth(2).fill("32"); await nums.nth(3).fill("4");
    await page.tap("#kcms"); await sleep(900); m = (await meals("tester", "&limit=1"))[0];
    ok(m.title === "Proteinshake" && m.source === "manual" && m.kcal === 210 && m.carbs === 8.5 && m.protein === 32, "Selbst eintragen speichert Name, kcal und Makros (Komma-Zahl 8,5)", JSON.stringify([m.title, m.kcal, m.carbs, m.protein, m.fat]));
    await clean(page, "Selbst eintragen");

    /* suggestions: tap shows the entry, + adds it again */
    const before = (await meals("tester")).length; await page.locator("#main [data-qi]").first().tap(); await sleep(500);
    ok(await has(page, "#kceadd"), "Vorschlag antippen zeigt den Eintrag mit „Hinzufügen“"); await page.tap("#kceadd"); await sleep(900);
    m = (await meals("tester", "&limit=1"))[0]; ok((await meals("tester")).length === before + 1 && m.source === "quick", "Vorschlag wird als neuer Eintrag gespeichert (Quelle quick)", m.source);
    await closeSheets(page); await clean(page, "Vorschläge");

    /* speaking on Android: after a pause the phone starts a new piece; nothing said before may get lost (Feedback von Adri) */
    { const R = a => Object.assign(a.map(t => Object.assign([{transcript: t}], {isFinal: true})), {length: a.length});
      const st = await page.evaluate(([x, y]) => [Kcal.srText(x, true), Kcal.srText(y, true)], [R(["zu Mittag gab's Nudeln", "und zu Abend Pizza", "dazu einen halben Liter Cola"]), R(["zu Mittag", "zu Mittag gab's Nudeln", "zu Mittag gab's Nudeln und zu Abend Pizza"])]);
      ok(st[0] === "zu Mittag gab's Nudeln und zu Abend Pizza dazu einen halben Liter Cola", "Android, neue Stücke nach Pausen: alles Gesagte bleibt", st[0]);
      ok(st[1] === "zu Mittag gab's Nudeln und zu Abend Pizza", "Android, Stücke wiederholen das Bisherige: nichts doppelt", st[1]); }

    /* speaking */
    await page.tap("#main [data-kc-say]"); await sleep(700); await page.evaluate(() => window.__hear("zwei Brötchen mit Nutella und ein Kakao")); await sleep(500);
    await page.shot("kcal-sprechen");
    if (await page.locator("#kcmic").isVisible().catch(() => false)){ await page.tap("#kcmic"); await sleep(400); }
    if (await page.locator("#kcvdone").isVisible().catch(() => false)) await page.tap("#kcvdone");
    await page.waitForSelector(".dsheet [data-commit]", {timeout: 8000}).catch(() => {});
    const nb = (await meals("tester")).length, sb0 = (await sums(page)).kcal;
    ok(/Brötchen/.test(await txt(page, ".dsheet")) && /674 kcal/.test(await txt(page, ".dsheet")), "Sprechen: Gesagtes wird ausgerechnet und gezeigt (674 kcal, drei Positionen)", (await txt(page, ".dsheet")).slice(0, 160));
    ok((await meals("tester")).length === nb && /Noch nicht eingetragen/.test(await txt(page, ".dsheet")), "noch nichts gespeichert: erst „Passt“ trägt es ein (vorher geht auch keine Nachricht an Freunde)");
    /* "Passt" and "Verwerfen" are in sight at once, without scrolling down, also on a small phone where the card is longer than the screen (Wunsch von Wolfsuii) */
    { const seen = () => page.evaluate(() => { const c = document.querySelector(".dsheet .dcard"), v = x => { const b = document.querySelector(".dsheet " + x), r = b && b.getBoundingClientRect(); return !!r && r.height > 20 && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; };
        return {top: c.scrollTop, long: c.scrollHeight > c.clientHeight + 40, ok: v("[data-commit]") && v("[data-kc-del]"), close: !!document.querySelector(".dsheet .dfoot [data-dclose]")}; });
      let v = await seen(); ok(v.top === 0 && v.ok && !v.close, "Entwurf: „Passt“ und „Verwerfen“ sind sofort zu sehen, ohne zu scrollen", JSON.stringify(v));
      await page.setViewportSize({width: 390, height: 520}); await sleep(400); v = await seen(); await page.shot("kcal-passt-sofort");
      ok(v.top === 0 && v.long && v.ok, "kleines Handy, Karte länger als der Bildschirm: „Passt“ und „Verwerfen“ bleiben unten stehen", JSON.stringify(v));
      await page.setViewportSize({width: 390, height: 844}); await sleep(300); }
    /* closed without "Passt": nothing is entered, and it says so */
    await page.locator(".dsheet .dx").first().tap(); await sleep(2400);
    ok((await meals("tester")).length === nb && /Nicht eingetragen/.test(await toast(page)), "ohne „Passt“ geschlossen: nichts eingetragen, mit Hinweis", await toast(page));
    await page.tap("#main [data-kc-say]"); await sleep(700); await page.evaluate(() => window.__hear("zwei Brötchen mit Nutella und ein Kakao")); await sleep(500);
    if (await page.locator("#kcmic").isVisible().catch(() => false)){ await page.tap("#kcmic"); await sleep(400); } if (await page.locator("#kcvdone").isVisible().catch(() => false)) await page.tap("#kcvdone");
    await page.waitForSelector(".dsheet [data-commit]", {timeout: 8000}).catch(() => {});
    /* change an amount on the draft, then "Passt" */
    const dg = page.locator(".dsheet input[data-g]").first(); await dg.tap(); await sleep(150); await page.keyboard.type("60", {delay: 120}); await page.keyboard.press("Tab"); await sleep(600);
    ok((await meals("tester")).length === nb, "Menge im Entwurf ändern speichert noch nichts"); await page.tap(".dsheet [data-commit]"); await sleep(1300);
    m = (await meals("tester", "&limit=1"))[0];
    ok((await meals("tester")).length === nb + 1 && m.source === "voice" && m.kcal === 508 && m.items.length === 3, "„Passt“ trägt den Entwurf ein, mit der geänderten Menge (1 Brötchen: 508 kcal)", JSON.stringify([m.title, m.source, m.kcal]));
    ok(m.items[0].h && m.items[0].h.q && m.said, "mit Gesundheits-Werten je Position und dem gesagten Satz", JSON.stringify(m.items[0]));
    ok((await sums(page)).kcal === sb0 + 508 && !(await has(page, ".dsheet")), "erst jetzt läuft die Tageszahl hoch, das Blatt schließt sich", JSON.stringify(await sums(page)));
    await closeSheets(page); await clean(page, "Sprechen");

    /* barcode typed by hand (the camera sees nothing in a test) */
    await page.tap("#main [data-kc-scan]"); await page.waitForSelector("#kccode", {timeout: 6000}).catch(() => {});
    if (ok(await has(page, "#kccode"), "Barcode: Scanner öffnet, Nummer lässt sich eintippen")){
      await page.fill("#kccode", "4000000000079"); await page.locator("#kcman button").tap(); await page.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {});
      ok(/Nutella/.test(await txt(page, ".dsheet")), "Produkt zur Nummer wird gefunden (Nutella)", (await txt(page, ".dsheet")).slice(0, 160)); await page.shot("kcal-barcode");
      if (await has(page, "#kcadd")){ await page.tap("#kcadd"); await sleep(1000); m = (await meals("tester", "&limit=1"))[0]; ok(m.source === "barcode" && m.code === "4000000000079" && m.kcal > 0, "gescanntes Produkt gespeichert", JSON.stringify([m.title, m.source, m.kcal, m.grams])); } }
    await closeSheets(page); if (await has(page, ".kc-scanov, .kc-ov-full")) await page.evaluate(() => document.querySelectorAll(".kc-ov-full [data-x], .kc-ov-full .kc-x").forEach(b => b.click()));
    await clean(page, "Barcode");

    /* a pack Open Food Facts doesn't know: photograph the nutrition table, confirm, and it is mine from then on */
    await page.tap("#main [data-kc-scan]"); await page.waitForSelector("#kccode", {timeout: 6000}).catch(() => {});
    await page.fill("#kccode", "4999999999993"); await page.locator("#kcman button").tap(); await page.waitForSelector("#kclab", {timeout: 6000}).catch(() => {});
    if (ok(await has(page, "#kclab") && await has(page, "#kcname"), "Unbekannte Packung: bietet „Nährwerte abfotografieren“ und „Beim Namen suchen“ an")){ await page.shot("kcal-unbekannt");
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
      const [fc] = await Promise.all([page.waitForEvent("filechooser", {timeout: 6000}), page.tap("#kclab")]); await fc.setFiles({name: "tabelle.png", mimeType: "image/png", buffer: png});
      await page.waitForSelector("#kclok", {timeout: 8000}).catch(() => {}); await sleep(900);
      const top = () => page.evaluate(() => { const l = [...document.querySelectorAll(".dsheet")]; return l.length ? l[l.length - 1].innerText.replace(/\s+/g, " ") : ""; });
      ok(/Stimmt das mit der Packung/.test(await top()) && /76 kcal/.test(await top()) && /9,4 g/.test(await top()) && !/Ballaststoffe/.test(await top()), "Foto der Nährwerttabelle: zeigt die abgelesenen Werte zum Bestätigen (nicht Gedrucktes fehlt)", (await top()).slice(0, 300)); await page.shot("kcal-etikett");
      ok(/Milbona Skyr Vanille/.test(await page.inputValue("#kcln")), "Name vom Etikett ist vorausgefüllt");
      /* "Stimmt" opens the camera once more, for the front of the pack; closing it without a picture saves nothing yet */
      { const [f0] = await Promise.all([page.waitForEvent("filechooser", {timeout: 6000}), page.tap("#kclok")]); await f0.setFiles([]); await page.evaluate(() => { const i = document.querySelector("#kclabf"); if (i) i.dispatchEvent(new Event("cancel")); }); await sleep(500);
        ok((await L.table("kcal_own_products")).length === 0 && await page.evaluate(() => { const b = document.querySelector("#kclnop"); return !!b && !b.hidden; }), "Vorderseite nicht fotografiert: noch nichts gespeichert, „Ohne Bild speichern“ wird angeboten"); }
      const [fc2] = await Promise.all([page.waitForEvent("filechooser", {timeout: 6000}), page.tap("#kclok")]); await fc2.setFiles({name: "vorne.png", mimeType: "image/png", buffer: png});
      await page.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {}); await sleep(900);
      const own = await L.table("kcal_own_products"); ok(own.length === 1 && own[0].code === "4999999999993" && Number(own[0].k) === 76 && own[0].status === "new" && own[0].user_id === ID.tester && (own[0].img || "").startsWith("data:image/jpeg"), "gespeichert, mit Foto der Tabelle zum Prüfen", JSON.stringify(own.map(o => [o.code, o.k, o.status])));
      ok((own[0].pic || "").startsWith("data:image/jpeg;base64,") && own[0].pic.length < 60000 && await page.evaluate(() => { const l = [...document.querySelectorAll(".dsheet")], i = l.length && l[l.length - 1].querySelector(".kc-ph img"); return !!i && i.src.startsWith("data:image/jpeg"); }), "Foto der Vorderseite ist gespeichert und steht beim Produkt", String((own[0].pic || "").length));
      ok(/Skyr/.test(await top()) && /76 kcal/.test(await top()), "danach gleich die Menge wählen", (await top()).slice(0, 200));
      if (await has(page, "#kcadd")){ await page.tap("#kcadd"); await sleep(1000); m = (await meals("tester", "&limit=1"))[0]; ok(m.code === "4999999999993" && m.kcal > 0, "Mahlzeit mit dem eigenen Produkt eingetragen", JSON.stringify([m.title, m.kcal, m.grams])); }
      await closeSheets(page);
      /* scanned again (also on a fresh phone): found without a photo */
      await page.evaluate(() => localStorage.removeItem("chessnat-off-4999999999993"));
      await page.tap("#main [data-kc-scan]"); await page.waitForSelector("#kccode", {timeout: 6000}).catch(() => {}); await page.fill("#kccode", "4999999999993"); await page.locator("#kcman button").tap(); await page.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {});
      ok(/Skyr/.test(await txt(page, ".dsheet")), "nochmal gescannt: wird ohne Foto gefunden", (await txt(page, ".dsheet")).slice(0, 120)); }
    /* everybody else gets it too, at once: by its barcode and in the search, with the name of who photographed it */
    { const b2 = await L.open(browser, "mila");
      await b2.tap("#main [data-kc-scan]"); await b2.waitForSelector("#kccode", {timeout: 6000}).catch(() => {}); await b2.fill("#kccode", "4999999999993"); await b2.locator("#kcman button").tap(); await b2.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {});
      ok(/Skyr/.test(await txt(b2, ".dsheet")) && /76 kcal/.test(await txt(b2, ".dsheet")), "Foto-Produkt: eine andere Person findet es per Barcode, ohne selbst zu fotografieren", (await txt(b2, ".dsheet")).slice(0, 160));
      await closeSheets(b2); if (await has(b2, ".kc-scanov, .kc-ov-full")) await b2.evaluate(() => document.querySelectorAll(".kc-ov-full [data-x], .kc-ov-full .kc-x").forEach(x => x.click()));
      await b2.tap("[data-kc-find]"); await b2.waitForSelector("#kcq", {timeout: 6000}).catch(() => {});
      await b2.fill("#kcq", "Skyr Vanille"); await sleep(1800);
      const hit = await txt(b2, "#kcsr"); ok(/Milbona Skyr Vanille/.test(hit) && /Foto von Nat Tester/.test(hit), "Foto-Produkt: steht bei anderen in der Suche, mit dem Namen des Fotografen", hit.slice(0, 300));
      ok(await b2.evaluate(() => { const r = [...document.querySelectorAll("#kcsr .kc-sres")].find(x => /Skyr Vanille/.test(x.innerText)), i = r && r.querySelector("img"); return !!i && i.src.startsWith("data:image/jpeg"); }), "Foto-Produkt: in der Suche steht das Bild der Vorderseite statt des Kartons"); await b2.shot("kcal-foto-suche");
      /* a photographed pack without a picture: anybody adds one with a tap on the camera */
      await L.stage("PATCH", "kcal_own_products", "code=eq.4999999999993", {pic: null});
      await b2.fill("#kcq", "Skyr Vanill"); await sleep(1500); await b2.fill("#kcq", "Skyr Vanille"); await sleep(1800);
      await b2.evaluate(() => { const r = [...document.querySelectorAll("#kcsr .kc-sres")].find(x => /Skyr Vanille/.test(x.innerText)); if (r) r.click(); }); await b2.waitForSelector("#kcpic", {timeout: 6000}).catch(() => {});
      if (ok(await has(b2, "#kcpic"), "Foto-Produkt ohne Bild: in der Suche steht „Foto der Vorderseite hinzufügen“")){
        const png2 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
        const [f3] = await Promise.all([b2.waitForEvent("filechooser", {timeout: 6000}), b2.tap("#kcpic")]); await f3.setFiles({name: "vorne.png", mimeType: "image/png", buffer: png2}); await sleep(1200);
        const o2 = await L.table("kcal_own_products"); ok(o2.length === 1 && (o2[0].pic || "").startsWith("data:image/jpeg") && o2[0].user_id === ID.tester && await b2.evaluate(() => { const r = [...document.querySelectorAll("#kcsr .kc-sres")].find(x => /Skyr Vanille/.test(x.innerText)); return !!r && !!r.querySelector("img") && !document.querySelector("#kcpic"); }), "Bild nachgetragen von jemand anderem: gespeichert, das Produkt gehört weiter dem Fotografen", JSON.stringify(o2.map(o => [o.user_id === ID.tester, (o.pic || "").length]))); }
      await closeSheets(b2);
      await clean(b2, "Foto-Produkt für alle"); await b2.context().close(); }
    /* "Fehler korrigieren" (Wolfsuii): wrong numbers → photo of the nutrition table, for everybody; wrong portion → for everybody (barcode) */
    await closeSheets(page); if (await has(page, ".kc-scanov, .kc-ov-full")) await page.evaluate(() => document.querySelectorAll(".kc-ov-full [data-x], .kc-ov-full .kc-x").forEach(b => b.click()));
    await page.evaluate(() => localStorage.removeItem("chessnat-off-4000000000079"));
    await page.tap("#main [data-kc-scan]"); await page.waitForSelector("#kccode", {timeout: 6000}).catch(() => {}); await page.fill("#kccode", "4000000000079"); await page.locator("#kcman button").tap(); await page.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {});
    if (ok(await has(page, ".dsheet [data-fix]"), "gescanntes Produkt: roter Knopf „Fehler korrigieren“")){
      await page.tap(".dsheet [data-fix]"); await sleep(500); const top2 = () => page.evaluate(() => { const l = [...document.querySelectorAll(".dsheet")]; return l.length ? l[l.length - 1].innerText.replace(/\s+/g, " ") : ""; });
      ok(/Nährwerte sind falsch/.test(await top2()) && /Portion stimmt nicht/.test(await top2()), "zur Wahl: Nährwerte falsch (Foto) oder Portion falsch", (await top2()).slice(0, 200)); await page.shot("kcal-fehler");
      const png3 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
      const [f4] = await Promise.all([page.waitForEvent("filechooser", {timeout: 6000}), page.tap('.dsheet [data-fx="val"]')]); await f4.setFiles({name: "tabelle.png", mimeType: "image/png", buffer: png3});
      await page.waitForSelector("#kclok", {timeout: 8000}).catch(() => {}); await sleep(800);
      ok(/Nutella/.test(await page.inputValue("#kcln")) && /für alle korrigieren/.test(await top2()), "Korrektur: Name bleibt, „Stimmt – für alle korrigieren“", await page.inputValue("#kcln"));
      await page.tap("#kclok"); await page.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {}); await sleep(800);
      const fx = (await L.table("kcal_own_products", "code=eq.4000000000079"))[0];
      ok(fx && fx.fix === true && Number(fx.k) === 76 && fx.user_id === ID.tester, "Korrektur gespeichert (fix, 76 kcal, ohne zweites Foto)", JSON.stringify(fx && [fx.fix, fx.k, fx.name]));
      ok(/76 kcal/.test(await top2()) && /korrigiert von dir/.test(await top2()), "Produkt zeigt gleich die korrigierten Werte, mit Herkunft", (await top2()).slice(0, 260));
      /* the portion */
      await page.tap(".dsheet [data-fix]"); await sleep(500); await page.tap('.dsheet [data-fx="por"]'); await sleep(600);
      ok(/Gilt für alle/.test(await top2()), "Portion eines Barcode-Produkts gilt für alle", (await top2()).slice(0, 200));
      await page.fill("#kfg", "20"); await page.tap("#kfok"); await page.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {}); await sleep(700);
      const po = (await L.table("kcal_portions"))[0]; ok(po && po.key === "c:4000000000079" && Number(po.g) === 20 && po.shared === true, "Portion gespeichert (20 g, für alle)", JSON.stringify(po));
      ok(/à 20 g/.test(await top2()), "das Produkt rechnet gleich mit der neuen Portion", (await top2()).slice(0, 260));
      await closeSheets(page); if (await has(page, ".kc-scanov, .kc-ov-full")) await page.evaluate(() => document.querySelectorAll(".kc-ov-full [data-x], .kc-ov-full .kc-x").forEach(b => b.click()));
      /* somebody else scans it */
      const b3 = await L.open(browser, "mila"); await b3.evaluate(() => localStorage.removeItem("chessnat-off-4000000000079"));
      await b3.tap("#main [data-kc-scan]"); await b3.waitForSelector("#kccode", {timeout: 6000}).catch(() => {}); await b3.fill("#kccode", "4000000000079"); await b3.locator("#kcman button").tap(); await b3.waitForSelector("#kcadd", {timeout: 6000}).catch(() => {});
      const t3 = await txt(b3, ".dsheet"); ok(/76 kcal/.test(t3) && /korrigiert von Nat Tester/.test(t3) && /à 20 g/.test(t3) && /angepasst von Nat Tester/.test(t3), "eine andere Person bekommt die korrigierten Werte und die Portion, mit Namen", t3.slice(0, 300));
      await b3.shot("kcal-korrigiert"); await closeSheets(b3); await clean(b3, "Fehler korrigieren (andere)"); await b3.context().close(); }
    await clean(page, "Fehler korrigieren");
    await closeSheets(page); if (await has(page, ".kc-scanov, .kc-ov-full")) await page.evaluate(() => document.querySelectorAll(".kc-ov-full [data-x], .kc-ov-full .kc-x").forEach(b => b.click()));
    await clean(page, "Etikett");

    /* delete with two taps */
    await page.locator("#main [data-meal]", {hasText: "Proteinshake"}).first().tap(); await sleep(500); await page.tap(".dsheet [data-kc-del]"); await sleep(200);
    ok(/Wirklich/.test(await txt(page, ".dsheet [data-kc-del]")), "Löschen fragt erst nach"); await page.tap(".dsheet [data-kc-del]"); await sleep(900);
    ok(!(await L.table("kcal_meals", "title=eq.Proteinshake")).length, "zweiter Tipp löscht den Eintrag"); await closeSheets(page);
    await clean(page, "Löschen"); await page.context().close();
  },

  /* ---------- gleiche Werte für alle, trocken oder gekocht gewogen ---------- */
  async nudeln(browser){
    const hear = () => { class SR { start(){ SR.cur = this; } stop(){ setTimeout(() => this.onend && this.onend(), 20); } abort(){ this.stop(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = SR; window.__hear = t => { const r = SR.cur; if (r && r.onresult) r.onresult({resultIndex: 0, results: Object.assign([Object.assign([{transcript: t, confidence: .9}], {isFinal: true})], {length: 1})}); }; };
    const a = await L.open(browser, "tester", {before: hear}), b = await L.open(browser, "mila", {before: hear});
    const say = async (page, who, text) => { const n = (await meals(who)).length; await page.tap("#main [data-kc-say]"); await sleep(700); await page.evaluate(t => window.__hear(t), text); await sleep(400);
      if (await page.locator("#kcmic").isVisible().catch(() => false)){ await page.tap("#kcmic"); await sleep(300); } if (await page.locator("#kcvdone").isVisible().catch(() => false)) await page.tap("#kcvdone");
      await page.waitForSelector(".dsheet [data-commit]", {timeout: 8000}); await page.tap(".dsheet [data-commit]");
      for (let i = 0; i < 30 && (await meals(who)).length === n; i++) await sleep(200); return (await meals(who, "&limit=1"))[0]; };
    /* the stand-in AI guesses wildly different calories for the noodles each time; the table has to win */
    const m1 = await say(a, "tester", "250 g gekochte Nudeln mit Pesto"), m2 = await say(b, "mila", "180 Gramm gekochte Nudeln mit Pesto");
    const n1 = m1.items.find(i => /Nudeln/.test(i.name)), n2 = m2.items.find(i => /Nudeln/.test(i.name)), per = (i, g) => Math.round(i.kcal / g * 1000) / 10;
    ok(n1.kcal === 376 && n2.kcal === 271, "„gekochte Nudeln“: du 250 g = 376 kcal, die andere Person 180 g = 271 kcal", JSON.stringify([n1, n2]));
    ok(Math.abs(per(n1, 250) - per(n2, 180)) < .3 && Math.abs(per(n1, 250) - 150.4) < .5, "bei beiden derselbe Wert pro 100 g gekocht (150 kcal), egal was die KI schätzt", per(n1, 250) + " vs " + per(n2, 180));
    ok(m1.items.find(i => /Pesto/.test(i.name)).kcal === m2.items.find(i => /Pesto/.test(i.name)).kcal, "auch das Pesto hat bei beiden denselben Wert");
    ok(/gekocht/.test(n1.amount) && n1.ref === "pasta" && n1.st === "cooked", "die Position merkt sich „250 g gekocht“", JSON.stringify(n1));
    await closeSheets(a); await closeSheets(b);
    const m3 = await say(a, "tester", "100 g Nudeln trocken"); ok(m3.items[0].kcal === 346 && /trocken/.test(m3.items[0].amount), "„100 g Nudeln trocken“ = 346 kcal (Trockengewicht)", JSON.stringify(m3.items[0])); await closeSheets(a);
    /* a named product: exactly that product from Open Food Facts, not the value of the category */
    const m5 = await say(a, "tester", "250 g Barilla Spaghetti gekocht"), bs = m5.items[0];
    ok(/Spaghetti No\. 5 \(Barilla\)/.test(bs.name) && bs.code === "4000000000093", "Marke genannt („Barilla Spaghetti“): genau dieses Produkt aus Open Food Facts wird genommen", JSON.stringify([bs.name, bs.code]));
    ok(bs.kcal === 390 && bs.carbs === 77.4 && bs.per.ck === "cooked" && /250 g gekocht/.test(bs.amount), "mit den Werten der Packung (71,2 g KH trocken), umgerechnet auf 250 g gekocht", JSON.stringify([bs.kcal, bs.carbs, bs.amount, bs.per.k])); await closeSheets(a);
    const m6 = await say(a, "tester", "250 g Dingsbums Spaghetti gekocht");
    ok(m6.items[0].kcal === 376 && !m6.items[0].code && /Dingsbums Spaghetti.*nicht in Open Food Facts gefunden/.test(m6.note || ""), "unbekanntes Produkt: der allgemeine Wert wird genommen und das steht im Eintrag", JSON.stringify([m6.items[0].name, m6.items[0].kcal, m6.note])); await closeSheets(a);
    await clean([a, b], "Sprechen mit Tabelle");

    /* scan the pack over what was said: 250 g cooked stay 250 g cooked, with the pack's values */
    await a.locator("#main [data-meal]", {hasText: /250 g gekochte|Nudeln mit Pesto/}).first().tap(); await sleep(500); await a.locator(".dsheet [data-round]").tap(); await sleep(900);
    await a.evaluate(() => KCScan._round("4000000000093")); await a.waitForFunction(() => /Spaghetti/.test((document.querySelector("#kcrp") || {}).innerText || ""), null, {timeout: 6000}).catch(() => {});
    ok(/✓[\s\S]*Spaghetti/.test(await txt(a, "#kcrp")) && !(await has(a, "#kcrp .kc-rask")), "Packung Spaghetti gescannt: wird von selbst den gesagten „Nudeln“ zugeordnet", await txt(a, "#kcrp")); await a.shot("nudeln-scan-runde");
    await a.tap("#kcrdone"); await sleep(1200); const m4 = (await L.table("kcal_meals", "id=eq." + m1.id))[0], sp = m4.items.find(i => /Spaghetti/.test(i.name));
    ok(sp && sp.kcal === 390 && sp.g === 250 && sp.per.ck === "cooked", "die 250 g bleiben gekocht gewogen: 390 kcal mit den Werten der Packung (nicht 898 wie bei Trockengewicht)", JSON.stringify(sp && [sp.name, sp.amount, sp.kcal, sp.per.k]));
    await closeSheets(a); await clean(a, "Packung über Gesagtes scannen");

    /* scan a pack of noodles on its own: asked once how it was weighed */
    await a.tap("#main [data-kc-scan]"); await a.waitForSelector("#kccode"); await a.fill("#kccode", "4000000000093"); await a.locator("#kcman button").tap(); await a.waitForSelector("#kcadd", {timeout: 6000});
    ok(/Wie hast du gewogen/.test(await txt(a, ".dsheet")) && /100 g trocken werden gekocht etwa 230 g/.test(await txt(a, ".dsheet")), "Nudel-Packung scannen: fragt „Wie hast du gewogen?“ und nennt den Umrechnungssatz", (await txt(a, ".dsheet")).slice(0, 300));
    const n0 = (await meals("tester")).length; await a.tap("#kcadd"); await sleep(600); ok((await meals("tester")).length === n0 && await has(a, "#kcadd"), "ohne Auswahl wird nichts eingetragen");
    await a.tap('.dsheet [data-ck="cooked"]'); await sleep(600); await a.fill("#kcg", "250"); await a.locator("#kcg").blur(); await sleep(300); await a.shot("nudeln-scan-gekocht");
    ok(/pro 100 g gekocht: 156 kcal/.test(await txt(a, ".dsheet")), "gekocht gewählt: zeigt 156 kcal pro 100 g gekocht", (await txt(a, ".dsheet")).slice(0, 200));
    await a.tap("#kcadd"); await sleep(1100); let m = (await meals("tester", "&limit=1"))[0];
    ok(m.kcal === 390 && /gekocht/.test(m.items[0].amount), "250 g gekocht aus der gescannten Packung = 390 kcal", JSON.stringify([m.title, m.kcal, m.items[0].amount]));
    await a.tap("#main [data-kc-scan]"); await a.waitForSelector("#kccode"); await a.fill("#kccode", "4000000000109"); await a.locator("#kcman button").tap(); await a.waitForSelector("#kcadd", {timeout: 6000});
    ok(await has(a, '.dsheet [data-ck="cooked"].on'), "beim nächsten Mal (Reis) ist deine letzte Wahl schon gesetzt, kein Extra-Tipp"); await a.tap('.dsheet [data-ck="dry"]'); await sleep(600); await a.fill("#kcg", "100"); await a.locator("#kcg").blur(); await a.tap("#kcadd"); await sleep(1100);
    m = (await meals("tester", "&limit=1"))[0]; ok(m.kcal === 349 && /trocken/.test(m.items[0].amount), "Reis trocken gewogen: 100 g = 349 kcal wie auf der Packung", JSON.stringify([m.title, m.kcal, m.items[0].amount]));
    await a.tap("#main [data-kc-scan]"); await a.waitForSelector("#kccode"); await a.fill("#kccode", "4000000000116"); await a.locator("#kcman button").tap(); await a.waitForSelector("#kcadd", {timeout: 6000});
    ok(!(await has(a, ".dsheet .kc-ck")), "Reiswaffeln: keine Frage nach gekocht (wird nicht gekocht)"); await closeSheets(a); await clean(a, "Packung scannen");

    /* the table in the search */
    await a.tap("#main [data-kc-find]"); await sleep(400); await a.keyboard.type("nudeln", {delay: 20}); await a.waitForFunction(() => /Standardwert/.test((document.querySelector(".kc-sov") || {}).innerText || ""), null, {timeout: 5000}).catch(() => {});
    const first = await txt(a, ".kc-sres"); ok(/Nudeln, gekocht/.test(first) && /Bundeslebensmittelschlüssel/.test(first) && /150/.test(first), "Suche „nudeln“: zuerst „Nudeln, gekocht“ aus dem Bundeslebensmittelschlüssel mit 150 kcal", first); await a.shot("nudeln-suche");
    await a.tap(".kc-sres"); await sleep(500); await a.locator(".kc-sadd input").fill("200"); await a.locator(".kc-sadd input").blur(); await a.tap(".kc-sadd [data-add]"); await sleep(1100);
    m = (await meals("tester", "&limit=1"))[0]; ok(m.kcal === 301 && m.items[0].per.tab === "pasta", "200 g aus der Tabelle = 301 kcal", JSON.stringify([m.title, m.kcal, m.items[0].amount]));
    await clean(a, "Tabelle in der Suche");

    /* "wie letztes Mal" (Idee von Adri): oat flakes were scanned yesterday; said today without a brand, the scanned pack's values are taken */
    { const y = new Date(Date.now() - 864e5), day = y.getFullYear() + "-" + String(y.getMonth() + 1).padStart(2, "0") + "-" + String(y.getDate()).padStart(2, "0");
      await L.stage("POST", "kcal_meals", "", {user_id: ID.tester, day, ts: y.toISOString(), title: "Haferflocken", emoji: "🥣", source: "barcode", kcal: 144, carbs: 22.4, protein: 5.6, fat: 2.7, code: "4000000000055",
        items: [{name: "Haferflocken zart (Kölln)", amount: "40 g", kcal: 144, carbs: 22.4, protein: 5.6, fat: 2.7, code: "4000000000055", g: 40, per: {n: "Haferflocken zart", b: "Kölln", k: 361, c: 56, pr: 14, f: 6.7, s: 40, pk: 500, img: null, ss: "40 g", fi: 11, su: 0, sf: 0, sa: 0, ns: "", hd: 0}}]});
      await a.reload(); await a.waitForFunction(() => window.Kcal && Kcal.meals && Kcal.meals.some(m => m.code === "4000000000055"), null, {timeout: 10000}).catch(() => {}); await sleep(800);
      const m2 = await say(a, "tester", "60 g Haferflocken mit Milch"), oat = (m2.items || [])[0] || {};
      ok(/Kölln/.test(oat.name) && oat.kcal === 217 && oat.code === "4000000000055" && oat.last === 1, "„Haferflocken“ ohne Marke gesagt: die gestern gescannten von Kölln, 60 g = 217 kcal", JSON.stringify([oat.name, oat.kcal, oat.code]));
      ok(/Wie letztes Mal: Haferflocken zart \(Kölln\)/.test(m2.note || ""), "der Eintrag sagt „Wie letztes Mal“ und wie man es ändert", m2.note);
      ok(m2.items[1] && !m2.items[1].last && !m2.items[1].code, "die Milch (nie gescannt) bleibt eine Schätzung", JSON.stringify(m2.items[1])); }
    await clean(a, "Wie letztes Mal");

    /* a photo of the plate (Idee von Adri): the camera opens, the AI sees the food, "Passt" enters it */
    { const n0 = (await meals("tester")).length, png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
      const fc = a.waitForEvent("filechooser", {timeout: 5000}).catch(() => null); await a.tap("#main [data-kc-photo]"); const ch = await fc;
      ok(!(await has(a, ".kc-voice")), "Foto-Knopf: hinter der Kamera steht nicht das Sprechen-Fenster");
      ok(!!ch && await a.evaluate(() => { const i = document.getElementById("kclabf"); return !!i && i.getAttribute("capture") === "environment"; }), "Foto-Knopf öffnet sofort die Kamera (Wunsch von Nat)"); if (ch) await ch.setFiles([]);
      await sleep(400); await closeSheets(a); await a.evaluate(() => { const o = document.querySelector(".kc-voice [data-x]"); if (o) o.click(); }); await sleep(300);
      ok(await has(a, "#main [data-kc-gal]"), "neben dem Foto-Knopf steht ein eigener Knopf „Galerie“");
      const fg = a.waitForEvent("filechooser", {timeout: 5000}).catch(() => null); await a.tap("#main [data-kc-gal]"); const ch2 = await fg;
      ok(!(await has(a, ".kc-voice")), "Galerie-Knopf: hinter der Auswahl steht nicht das Sprechen-Fenster (Wunsch von Nat)");
      ok(!!ch2 && await a.evaluate(() => { const i = document.getElementById("kclabf"); return !!i && !i.hasAttribute("capture"); }), "Galerie-Knopf: Bild aus der Galerie (Idee von Adri), ohne Kamera"); if (ch2) await ch2.setFiles({name: "teller.png", mimeType: "image/png", buffer: png});
      await a.waitForSelector(".dsheet [data-commit]", {timeout: 8000}).catch(() => {}); const st = await txt(a, ".dsheet"); await a.shot("kcal-foto-essen");
      ok(/Spaghetti Bolognese/.test(st) && /560/.test(st), "Foto vom Teller: die KI erkennt Spaghetti Bolognese, 560 kcal, erst „Passt“ speichert", st.slice(0, 160));
      if (await has(a, ".dsheet [data-commit]")) await a.tap(".dsheet [data-commit]"); for (let i = 0; i < 30 && (await meals("tester")).length === n0; i++) await sleep(200);
      const mp = (await meals("tester", "&limit=1"))[0] || {}; ok(/^📷 Foto/.test(mp.said || "") && mp.kcal === 560, "eingetragen, mit „📷 Foto“ als Herkunft", JSON.stringify([mp.title, mp.said, mp.kcal])); }
    await clean(a, "Foto vom Essen"); await a.context().close(); await b.context().close();
  },

  /* ---------- Kalorien: Reiter, Einstellungen, Ziel, Wiegen, Kochen, Wochen-Rückblick, Flamme ---------- */
  /* ---------- Kalorien: Lücken. Was keine Datenbank kennt, wird geschätzt eingetragen, vorgemerkt und später von selbst berichtigt ---------- */
  async luecke(browser){
    const hear = () => { class SR { start(){ SR.cur = this; } stop(){ setTimeout(() => this.onend && this.onend(), 20); } abort(){ this.stop(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = SR; window.__hear = t => { const r = SR.cur; if (r && r.onresult) r.onresult({resultIndex: 0, results: Object.assign([Object.assign([{transcript: t, confidence: .9}], {isFinal: true})], {length: 1})}); }; };
    let a = await L.open(browser, "tester", {before: hear});
    const speak = async text => { await a.tap("#main [data-kc-say]"); await sleep(700); await a.evaluate(t => window.__hear(t), text); await sleep(400);
      if (await a.locator("#kcmic").isVisible().catch(() => false)){ await a.tap("#kcmic"); await sleep(300); } if (await a.locator("#kcvdone").isVisible().catch(() => false)) await a.tap("#kcvdone");
      await a.waitForSelector(".dsheet [data-commit]", {timeout: 8000}); };
    const n0 = (await meals("tester")).length;
    await speak("250 g Mascarpone");
    ok(/KI-Schätzung · wird geprüft/.test(await txt(a, ".dsheet")), "Unbekanntes Lebensmittel: trotzdem eintragbar, steht als „KI-Schätzung · wird geprüft“ da", (await txt(a, ".dsheet")).slice(0, 200));
    await a.tap(".dsheet [data-commit]"); for (let i = 0; i < 30 && (await meals("tester")).length === n0; i++) await sleep(200);
    let m = (await meals("tester", "&limit=1"))[0], it = m && m.items && m.items[0];
    ok(it && it.gap && it.gap.k === "mascarpone" && it.gap.g === 250 && it.gap.e === it.kcal && !it.food, "der Eintrag merkt sich, dass er nur geschätzt ist (Gramm und Schätzung)", JSON.stringify(it));
    let G = await L.table("kcal_gaps");
    ok(G.length === 1 && G[0].key === "mascarpone" && G[0].status === "open" && G[0].uses === 1 && !("user_id" in G[0]), "die Lücke ist vorgemerkt: nur der Name, nicht wer es gegessen hat", JSON.stringify(G));
    /* the amount is changed before the real values arrive: half of it */
    await closeSheets(a); if (await has(a, `#main [data-meal="${m.id}"]`)){ await a.tap(`#main [data-meal="${m.id}"]`); await sleep(600); }
    const edited = await has(a, ".dsheet [data-g]");
    if (edited){ await a.fill('.dsheet [data-g="0"]', "125"); await a.locator('.dsheet [data-g="0"]').blur(); await sleep(900); await closeSheets(a); }
    else { const half = Object.assign({}, it, {amount: "125 g", kcal: Math.round(it.kcal / 2), carbs: it.carbs / 2, protein: it.protein / 2, fat: it.fat / 2}); await L.stage("PATCH", "kcal_meals", "id=eq." + m.id, {items: [half], kcal: half.kcal}); }
    m = (await meals("tester", "&limit=1"))[0]; const est = m.kcal;
    ok(m.items[0].gap && Math.abs(m.kcal - it.kcal / 2) <= 1, "Menge halbiert: die Schätzung rechnet mit, der Eintrag wartet weiter", JSON.stringify(m.items[0]));
    /* a meal of a day long ago that reached the goal only through an estimate: the flame of that day must not break */
    const goal = ((await L.table("kcal_profile", "user_id=eq." + ID.tester))[0] || {}).goal || 2500, old = new Date(Date.now() - 60 * 864e5).toISOString();
    const om = await L.stage("POST", "kcal_meals", "", {user_id: ID.tester, day: old.slice(0, 10), ts: old, title: "Mascarpone-Berg", emoji: "🍨", source: "voice", kcal: goal + 300, carbs: 1, protein: 1, fat: 1, items: [{name: "Mascarpone", amount: "100 g", kcal: goal + 300, carbs: 1, protein: 1, fat: 1, h: {fi: 0, su: 0, sf: 0, q: 2}, gap: {k: "mascarpone", g: 100, e: goal + 300}}]});
    const omId = (Array.isArray(om) ? om[0] : om).id;
    /* still open: opening the app changes nothing */
    await a.context().close(); a = await L.open(browser, "tester", {before: hear}); await sleep(3500);
    ok((await meals("tester", "&id=eq." + m.id))[0].kcal === est, "solange nichts nachgetragen ist, bleibt die Schätzung stehen");
    /* the operator's run enters the real values: 400 kcal per 100 g */
    const ins = await L.stage("POST", "kcal_foods", "", {key: "mascarpone", name: "Mascarpone", k: 400, c: 3, p: 4.5, f: 41, fi: 0, su: 3, sf: 27, q: 2, source: "Test"}); ok(!ins.code, "der Betreiber trägt die echten Werte nach", JSON.stringify(ins));
    G = await L.table("kcal_gaps"); ok(G[0].status === "done" && G[0].food === "mascarpone", "die Lücke gilt damit als gefüllt", JSON.stringify(G));
    await a.context().close(); a = await L.open(browser, "tester", {before: hear});
    for (let i = 0; i < 40 && (await meals("tester", "&id=eq." + m.id))[0].kcal === est; i++) await sleep(250);
    const tt = await toast(a); m = (await meals("tester", "&id=eq." + m.id))[0]; it = m.items[0];
    ok(m.kcal === 500 && it.kcal === 500 && it.fat === 51.3 && it.food === "mascarpone" && !it.gap, "beim nächsten Öffnen berichtigt sich der Eintrag von selbst: 125 g × 400 kcal = 500 kcal", JSON.stringify(m.items));
    ok(/geprüften Werte/.test(tt), "und sagt es kurz", tt);
    const o2 = (await meals("tester", "&id=eq." + omId))[0];
    ok(o2.kcal === goal + 300 && o2.items[0].kcal === goal + 300 && !o2.items[0].gap && !o2.items[0].food, "ein alter Tag, der sein Ziel nur mit der Schätzung erreicht hat, bleibt wie er war (die Flamme bricht nicht)", JSON.stringify(o2.items));
    /* said again: now the checked values are used at once, nothing waits */
    const n1 = (await meals("tester")).length; await speak("100 g Mascarpone"); const sheet = await txt(a, ".dsheet");
    ok(/Geprüfte Datenbank/.test(sheet) && !/wird geprüft/.test(sheet) && /400 kcal/.test(sheet), "beim nächsten Mal gilt sofort der geprüfte Wert (100 g = 400 kcal)", sheet.slice(0, 200));
    await a.tap(".dsheet [data-commit]"); for (let i = 0; i < 30 && (await meals("tester")).length === n1; i++) await sleep(200);
    await closeSheets(a); await clean(a, "Lücken");
    await a.context().close();
  },

  async kcal2(browser){
    const page = await L.open(browser, "tester");
    for (const [tab, re, name] of [["history", /Ø kcal|Rekord/, "Verlauf"], ["stats", /Ø Kalorien|Gewicht/, "Analyse"], ["friends", /Mila/, "Freunde"]]){
      await page.tap(`#main [data-tab="${tab}"]`); await sleep(900); ok(re.test(await txt(page, "#kcbody")), "Reiter " + name + " zeigt Inhalt", (await txt(page, "#kcbody")).slice(0, 120)); await page.shot("kcal-" + tab); }
    ok(/Mila/.test(await txt(page, "#kchrl")), "Freunde: Rankings zeigen Mila und dich");
    for (const k of ["health", "kcal", "prot", "adh"]){ await page.tap(`#main [data-hr="${k}"]`); await sleep(250); }
    ok(await has(page, '#main [data-hr="adh"].on'), "Ranking-Reiter lassen sich umschalten");
    /* one list, not two (Wunsch von Nathan): every friend once, and every row opens that friend's days */
    ok(await page.evaluate(() => [...document.querySelectorAll("#main [data-fr]")].filter(b => /Mila/.test(b.innerText)).length === 1), "Mila steht nur einmal da (Ranking und Freundesliste sind eins)");
    await page.locator("#kchrl [data-fr]", {hasText: "Mila"}).first().tap(); await sleep(600);
    ok(/Mila/.test(await txt(page, ".dsheet")) && /Ziel/.test(await txt(page, ".dsheet")), "Tipp auf Mila im Ranking „Einhaltung“ öffnet ihre Tage (Deep Dive)", (await txt(page, ".dsheet")).slice(0, 120)); await closeSheets(page); await sleep(300);
    await page.tap('#main [data-hr="today"]'); await sleep(400);
    ok(/kcal heute/.test(await txt(page, "#kchrl")) && /heute/.test(await txt(page, "#kchrw")), "Reiter „Heute“: Fortschritt von heute mit Flamme", await txt(page, "#kchrl"));
    ok(await has(page, '#main [data-inv]'), "Jonas (trackt nicht) lässt sich einladen");
    await page.tap("#main [data-inv]"); await sleep(800); ok((await L.table("kcal_invites", "to_id=eq." + ID.jonas)).length === 1, "Einladung landet in der Datenbank");
    /* applause: Mila reached her goal today */
    if (!(await has(page, '#main [data-hr="today"].on'))){ await page.tap('#main [data-hr="today"]'); await sleep(500); }
    const clap = await has(page, "#main [data-clap]");
    ok(clap, "Applaudieren-Knopf bei Mila (Ziel heute erreicht)", "kein Knopf: fehlt die Tabelle kcal_claps?");
    if (clap){ await page.tap("#main [data-clap]"); await sleep(700); ok((await L.table("kcal_claps")).length === 1, "Applaus wird gespeichert"); }
    await clean(page, "Reiter und Freunde", /kcal_claps/);

    /* settings */
    await page.tap('#main [data-tab="today"]'); await sleep(300); await page.tap("#kcset"); await sleep(500);
    await page.tap('.dsheet [data-goal="2800"]'); await sleep(800); ok((await L.table("kcal_profile", "user_id=eq." + ID.tester))[0].goal === 2800, "Tagesziel 2.800 gespeichert");
    for (const k of ["kcal", "protein", "carbs", "fat"]) if (await has(page, `.dsheet [data-show="${k}"].on`)){ await page.tap(`.dsheet [data-show="${k}"]`); await sleep(350); }
    for (const k of ["fat", "carbs", "kcal", "protein"]){ await page.tap(`.dsheet [data-show="${k}"]`); await sleep(450); }
    const show = (await L.table("kcal_profile", "user_id=eq." + ID.tester))[0].show;
    ok(JSON.stringify(show) === JSON.stringify(["fat", "carbs", "kcal"]), "Reihenfolge des Antippens gespeichert (höchstens drei: Fett, KH, Kalorien)", JSON.stringify(show));
    await page.shot("kcal-einstellungen"); await closeSheets(page); await sleep(400);
    ok(/FETT|Fett/.test(await txt(page, "#main .kc-sum .kc-b2")), "oben groß steht jetzt, was zuerst angetippt wurde (Fett)", await txt(page, "#main .kc-sum"));
    ok(await page.locator("#main .kc-sum .kc-b2").count() === 1, "oben steht nur eines groß", String(await page.locator("#main .kc-sum .kc-b2").count()));
    ok(await page.locator("#main .kc-sum .kc-pf > span").count() === 3, "die anderen drei stehen klein darunter (auch was nicht angetippt wurde)", await txt(page, "#main .kc-sum .kc-pf"));
    ok(await page.evaluate(() => [...document.querySelectorAll("#main .kc-sum .kc-pf u")].every(u => !/255, 255, 255/.test(getComputedStyle(u).backgroundColor))), "die kleinen Balken sind farbig, nicht grau");
    await clean(page, "Einstellungen");

    /* streak freeze */
    await page.tap("#main .kc-top [data-kc-fl]"); await sleep(500); ok(/Ice|Eis|🧊/.test(await txt(page, ".dsheet")), "Flamme antippen zeigt „Streak on Ice“"); await page.shot("kcal-ice"); await closeSheets(page);
    /* weigh-in */
    await page.tap('#main [data-tab="stats"]'); await sleep(400); await page.tap("#kcwnow"); await sleep(500); await page.fill("#kwkg", "78,6");
    const poop = page.locator(".dsheet [data-p], .dsheet [data-pd]").first(); if (await poop.count()) await poop.tap(); await page.tap("#kwsave"); await sleep(900);
    const w = (await L.table("kcal_weights", "user_id=eq." + ID.tester + "&order=created_at.desc&limit=1"))[0]; ok(w && w.kg === 78.6, "Wiegen speichert 78,6 kg", JSON.stringify(w)); await closeSheets(page);
    /* before and after the toilet (Adri): weigh, go, the home reminds you, weigh again, see the grams */
    await page.tap("#kcwnow"); await sleep(500); await page.tap("#kwpoop"); await sleep(700); await page.fill("#kpkg", "78,6"); await page.tap("#kpgo"); await sleep(600);
    await page.tap('#main [data-tab="today"]'); await sleep(500);
    ok(/Nachher wiegen/.test(await txt(page, "#kcpoop")), "Vorher gewogen: auf der Startseite steht „Nachher wiegen“", await txt(page, "#kcpoop"));
    await page.tap("#kcpoopgo"); await sleep(600); ok(/Vorher: 78,6 kg/.test(await txt(page, ".dsheet")), "Nachher-Blatt zeigt das Vorher-Gewicht", await txt(page, ".dsheet"));
    await page.fill("#kpkg", "78,1"); await page.tap("#kpgo"); await sleep(1000);
    const pr = await txt(page, ".dsheet"); ok(/−500 g/.test(pr) && /Respekt/.test(pr) && /Rekord/.test(pr), "Ergebnis: −500 g, „Respekt“, neuer Rekord", pr); await page.shot("kcal-klo-waage");
    const w2 = (await L.table("kcal_weights", "user_id=eq." + ID.tester + "&order=created_at.desc&limit=1"))[0];
    ok(w2 && w2.kg === 78.1 && w2.pooped === true && w2.poop_g === 500, "gespeichert: 78,1 kg nach dem Klo, 500 g", JSON.stringify(w2));
    await closeSheets(page); await sleep(400); ok(!(await txt(page, "#kcpoop")).trim(), "danach ist die Erinnerung weg");
    await clean(page, "Flamme und Wiegen");
    /* cooking */
    await page.tap('#main [data-tab="today"]'); await sleep(500); await page.tap("#kccook"); await sleep(500); await page.fill("#kch", "Hähnchen, Reis, Paprika"); await page.tap("#kcgo"); await page.waitForFunction(() => /Hähnchen-Reis/.test(document.querySelector("#kcout").innerText), null, {timeout: 6000}).catch(() => {});
    ok(/Hähnchen-Reis-Pfanne/.test(await txt(page, "#kcout")), "Kochen: Vorschlag mit Grammzahlen kommt", (await txt(page, "#kcout")).slice(0, 150)); await page.shot("kcal-kochen");
    const eat = page.locator("#kceat"); if (await eat.count()){ const n = (await meals("tester")).length; await eat.tap(); await sleep(900); ok((await meals("tester")).length === n + 1, "Gericht lässt sich direkt eintragen"); }
    await closeSheets(page); await clean(page, "Kochen");
    /* weekly review */
    await page.tap('#main [data-tab="stats"]'); await sleep(300); await page.tap("#kcwrap"); await page.waitForFunction(() => /Solide Woche/.test(document.body.innerText), null, {timeout: 8000}).catch(() => {});
    ok(/Solide Woche/.test(await txt(page, ".kc-wrap")), "Wochen-Rückblick: Zahlen und Coach-Text kommen", (await txt(page, ".kc-wrap")).slice(0, 200)); await page.shot("kcal-woche");
    ok(await page.locator("#kcwok").isDisabled(), "„Gelesen“ ist erst nach ein paar Sekunden tippbar"); await sleep(5600); await page.tap("#kcwok").catch(() => {}); await sleep(400);
    ok(!(await has(page, ".kc-wrap")), "danach lässt er sich schließen"); await clean(page, "Wochen-Rückblick"); await page.context().close();
  },

  /* ---------- Einkaufsliste zu zweit: Nat Tester (Besitzer) und Mila gleichzeitig ---------- */
  async shop(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila");
    a.on("dialog", d => d.accept(d.type() === "prompt" ? "Party" : undefined)); b.on("dialog", d => d.accept(d.type() === "prompt" ? "halbe Packung" : undefined));
    const rows = p => p.evaluate(() => [...document.querySelectorAll("#kcslst .kc-shr:not(.log) .kc-shn b")].map(e => e.firstChild.textContent.trim()));
    await a.tap("#kcshop"); await a.waitForSelector("#kcsha"); await sleep(700);
    ok(/Milch/.test(await txt(a, "#kcslst")), "Liste öffnet mit den Produkten", (await txt(a, "#kcslst")).slice(0, 200));
    ok(/Obst & Gemüse[\s\S]*Kühlregal/.test(await txt(a, "#kcslst")), "nach Abteilungen im Laufweg sortiert (Obst & Gemüse vor Kühlregal)");
    ok(await a.evaluate(() => document.querySelector("#kcsha").placeholder === "Was fehlt?"), "Feld zeigt „Was fehlt?“"); await a.shot("shop-liste");
    await b.evaluate(() => App.go("kcal")); await sleep(500); await b.tap("#kcshop"); await b.waitForSelector("#kcsha"); await sleep(700);
    ok(/Milch/.test(await txt(b, "#kcslst")), "Mila sieht die geteilte Liste");
    await clean([a, b], "Liste öffnen");

    /* several products at once */
    await a.fill("#kcsha", "Butter, Zucker und Mehl"); await a.tap("#kcshb [data-add]"); await sleep(1500);
    const it = await L.table("shop_items", "name=in.(Butter,Zucker,Mehl)");
    ok(it.length === 3 && it.every(i => i.added_by === ID.tester && i.kind === "product"), "„Butter, Zucker und Mehl“ + OK legt drei Produkte an", JSON.stringify(it.map(i => i.name)));
    ok(new Set(it.map(i => i.created_at)).size === 1, "(die drei haben in der Datenbank denselben Zeitstempel, wie echt)");
    await sleep(700); ok(/Butter/.test(await txt(b, "#kcslst")) && /Mehl/.test(await txt(b, "#kcslst")), "bei Mila erscheinen sie live", (await txt(b, "#kcslst")).slice(0, 250));
    const orderA = await rows(a); ok(JSON.stringify(orderA) === JSON.stringify(await rows(b)), "beide sehen dieselbe Reihenfolge", JSON.stringify(orderA) + " vs " + JSON.stringify(await rows(b)));
    await clean([a, b], "Mehrere Produkte");

    /* fast ticking: five taps in a row, nothing may move or get lost */
    const names = ["Milch", "Tomaten", "Butter", "Zucker", "Mehl"];
    for (const n of names) await a.locator("#kcslst .kc-shr", {hasText: n}).first().locator(".kc-shc").tap();
    ok(JSON.stringify(await rows(a)) === JSON.stringify(orderA), "schnelles Abhaken von fünf Produkten: keine Zeile wechselt den Platz", JSON.stringify(await rows(a)));
    await sleep(2200); const done = await L.table("shop_items", "name=in.(" + names.join(",") + ")");
    ok(done.every(i => i.done_by === ID.tester), "alle fünf sind in der Datenbank abgehakt", JSON.stringify(done.map(i => i.name + ":" + !!i.done_by)));
    ok(JSON.stringify(await rows(a)) === JSON.stringify(orderA), "auch nach dem Nachladen steht alles an seinem Platz", JSON.stringify(await rows(a)));
    ok(await a.locator("#kcslst .kc-shr.done", {hasText: "Butter"}).count() === 1, "Abgehaktes bleibt durchgestrichen stehen");
    ok(await b.locator("#kcslst .kc-shr.done", {hasText: "Butter"}).count() === 1, "Mila sieht das Abgehakte live"); await a.shot("shop-abgehakt");
    await a.locator("#kcslst .kc-shr", {hasText: "Milch"}).first().locator(".kc-shc").tap(); await sleep(1500);
    ok((await L.table("shop_items", "name=eq.Milch"))[0].done_by === null, "nochmal tippen nimmt den Haken zurück");
    await clean([a, b], "Abhaken");

    /* "I'll buy it", and asking whether it's still at home */
    await b.locator("#kcslst .kc-shr", {hasText: "Bananen"}).first().locator("[data-claim]").tap(); await sleep(1300);
    ok((await L.table("shop_items", "name=eq.Bananen"))[0].claimed_by === ID.mila, "„Kaufe ich“ von Mila gespeichert"); ok(/Mila/.test(await txt(a, '#kcslst .kc-shr:has-text("Bananen")')), "bei dir steht, dass Mila es kauft", await txt(a, '#kcslst .kc-shr:has-text("Bananen")'));
    await a.locator("#kcslst .kc-shr", {hasText: "Toilettenpapier"}).first().locator("[data-ask]").tap(); await sleep(1200);
    ok(/Toilettenpapier/.test(await txt(b, ".kc-askc")), "Fragezeichen: bei Mila geht die Karte „Ist noch Toilettenpapier zu Hause?“ auf", await txt(b, ".kc-askc")); await b.shot("shop-frage");
    if (await has(b, '.kc-askc [data-a="yes"]')){ await b.fill(".kc-askc .kc-aski", "halbe Packung"); await b.tap('.kc-askc [data-a="yes"]'); await sleep(1600);
      const ans = await L.table("shop_answers"); ok(ans.length === 1 && ans[0].answer === "yes" && ans[0].amount === "halbe Packung", "Milas Antwort „Ja, halbe Packung“ gespeichert", JSON.stringify(ans));
      ok(/Mila/.test(await txt(a, ".kc-askc")) && /Toilettenpapier ist noch da/.test(await txt(a, ".kc-askc")) && /halbe Packung/.test(await txt(a, ".kc-askc")), "die Antwort kommt bei dir als Karte an", await txt(a, ".kc-askc")); await a.shot("shop-antwort"); await closeSheets(a); await sleep(500);
      ok(/Noch da · halbe Packung/.test(await txt(a, '#kcslst .kc-shr:has-text("Toilettenpapier")')), "und steht als Marke „✓ Noch da“ am Produkt", await txt(a, '#kcslst .kc-shr:has-text("Toilettenpapier")'));
      ok(await has(a, '#kcslst .kc-shr:has-text("Toilettenpapier") .kc-shq.on'), "das Fragezeichen leuchtet nach der Frage"); }
    /* the question mark can be taken back, and asked again right away */
    { const q = '#kcslst .kc-shr:has-text("Milch") [data-ask]', n0 = (await L.table("shop_asks", "kind=eq.home")).length;
      await a.locator(q).first().tap(); await sleep(1300); ok((await L.table("shop_asks", "kind=eq.home")).length === n0 + 1 && /Milch/.test(await txt(b, ".kc-askc")), "Fragezeichen bei Milch: Frage ist raus, Karte bei Mila", await txt(b, ".kc-askc"));
      await a.locator(q).first().tap(); await sleep(1500); ok((await L.table("shop_asks", "kind=eq.home")).length === n0, "zweiter Tipp nimmt die Frage zurück");
      ok(!(await has(a, '#kcslst .kc-shr:has-text("Milch") .kc-shq.on')), "das Fragezeichen leuchtet nicht mehr"); ok(!(await has(b, ".kc-askc")), "bei Mila geht die Karte wieder zu"); await a.shot("shop-frage-zurueck");
      await a.locator(q).first().tap(); await sleep(1300); ok((await L.table("shop_asks", "kind=eq.home")).length === n0 + 1 && /Milch/.test(await txt(b, ".kc-askc")), "dritter Tipp fragt sofort wieder", await txt(b, ".kc-askc"));
      await a.locator(q).first().tap(); await sleep(1500); ok((await L.table("shop_asks", "kind=eq.home")).length === n0 && !(await has(b, ".kc-askc")), "und lässt sich wieder zurücknehmen"); }
    await a.tap("#kcshb [data-imshop]"); await sleep(1300);
    ok(/ist gerade einkaufen/.test(await txt(b, ".kc-askc")), "„Ich bin einkaufen“ kommt bei Mila als Karte an", (await txt(b, ".kc-askc")).slice(0, 150));
    ok(/Alle gefragt/.test(await txt(a, "#kcshb [data-imshop]")), "bei dir bleibt der Knopf markiert („Alle gefragt“)", await txt(a, "#kcshb [data-imshop]"));
    if (await has(b, ".kc-askc .kc-aski")){ await b.fill(".kc-askc .kc-aski", "Chips und Cola"); await b.tap(".kc-askc [data-send]"); await sleep(1600);
      const w = await L.table("shop_items", "name=in.(Chips,Cola)"); ok(w.length === 2 && w.every(i => i.added_by === ID.mila), "Milas Wünsche „Chips und Cola“ landen direkt auf der Liste", JSON.stringify(w.map(i => i.name)));
      ok(/Chips/.test(await txt(a, "#kcslst")) && /Cola/.test(await txt(a, "#kcslst")), "und erscheinen bei dir live"); }
    await closeSheets(b);
    await clean([a, b], "Kaufe ich / Fragen");

    /* dishes */
    await a.tap('#kcshb [data-view="dish"]'); await sleep(400); ok(/Lasagne/.test(await txt(a, "#kcslst")) && /3 von 3 fehlen/.test(await txt(a, "#kcslst")), "Umschalter „Gerichte“: Lasagne mit eigener Zutaten-Liste", (await txt(a, "#kcslst")).slice(0, 200)); await a.shot("shop-gerichte");
    await a.tap("#kcslst [data-to]"); await sleep(300); ok(/Zutat für Lasagne/.test(await a.evaluate(() => document.querySelector("#kcsha").placeholder)), "„+ Zutat“ schaltet das Feld auf das Gericht");
    await a.fill("#kcsha", "Mozzarella"); await a.keyboard.press("Enter"); await sleep(1300);
    ok((await L.table("shop_items", "name=eq.Mozzarella"))[0].parent === "aaaaaaaa-0000-4000-8000-0000000000d1", "die Zutat landet unter dem Gericht");
    await a.tap("#kcsto [data-noto]"); await sleep(300); ok(await a.evaluate(() => document.querySelector("#kcsha").placeholder === "Was fehlt?"), "× beendet „Zutat für …“ wieder");
    await a.tap('#kcshb [data-view="all"]'); await sleep(300); await a.fill("#kcsha", "Ich will Chili machen und brauche noch 2 Liter Cola"); await a.tap("#kcshb [data-add]"); await sleep(2500);
    const dish = await L.table("shop_items", "kind=eq.dish&order=created_at.desc&limit=1"); ok(dish.length && (await L.table("shop_items", "parent=eq." + dish[0].id)).length === 3, "ein ganzer Satz wird in Gericht + Zutaten sortiert", JSON.stringify(dish.map(d => d.name)));
    await clean([a, b], "Gerichte");

    /* delete with two taps, typing a space, lists and sharing */
    const del = a.locator("#kcslst .kc-shr", {hasText: "Tomaten"}).first().locator("[data-del]"); await del.tap(); await sleep(200); ok(/Löschen\?/.test(await del.innerText()), "Löschen fragt beim ersten Tipp nach"); await del.tap(); await sleep(1300);
    ok(!(await L.table("shop_items", "name=eq.Tomaten")).length, "zweiter Tipp löscht");
    await a.tap("#kcsha"); await a.keyboard.type("was sehr leckeres", {delay: 25}); ok(await a.inputValue("#kcsha") === "was sehr leckeres", "im Feld lassen sich Leerzeichen und alle Buchstaben tippen", await a.inputValue("#kcsha")); await a.fill("#kcsha", "");
    await a.tap("#kcsftr [data-new]"); await sleep(1200); ok((await L.table("shop_lists", "name=eq.Party")).length === 1 && /Noch nichts/.test(await txt(a, "#kcslst")), "neue Liste „Party“ angelegt und geöffnet");
    await a.tap("#kcsftr [data-share]"); await sleep(500); await a.locator(".dsheet [data-m]").first().tap(); await sleep(900);
    ok((await L.table("shop_members", "list_id=eq." + (await L.table("shop_lists", "name=eq.Party"))[0].id)).length === 1, "Teilen: Freund zur Liste hinzugefügt"); await closeSheets(a);
    await clean([a, b], "Löschen, Listen, Teilen", /Dialog/);
    /* a list Mila doesn't share stays hidden from her */
    const mine = await b.evaluate(async () => (await ChessSite.sb.from("shop_lists").select("name")).data.map(x => x.name)); ok(mine.includes("Einkaufsliste"), "Mila kommt nur an Listen, die mit ihr geteilt sind", JSON.stringify(mine));
    await a.tap("#kcshx"); await sleep(400); ok(!(await has(a, ".kc-shov")), "„Fertig“ schließt die Liste"); await a.context().close(); await b.context().close();
  },

  /* ---------- Chat zwischen zwei Handys, Freunde, Spielen ---------- */
  async chat(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila");
    await a.tap('#tabbar [data-t="friends"]'); await sleep(900); ok(/Mila/.test(await txt(a, "#main")) && /Jonas/.test(await txt(a, "#main")), "Freunde-Seite zeigt Mila und Jonas"); ok(/Ole/.test(await txt(a, "#main")), "offene Anfrage von Ole wird gezeigt"); await a.shot("freunde");
    await a.evaluate(id => App.go("chat", {id}), ID.mila); await a.waitForSelector("#ctext"); await sleep(800); await b.evaluate(id => App.go("chat", {id}), ID.tester); await b.waitForSelector("#ctext"); await sleep(800);
    ok(/Ich bin weiß/.test(await txt(a, "#cmsgs")), "Chat zeigt den bisherigen Verlauf");
    const SAY = "probier mal, ob es jetzt geht"; await a.tap("#ctext"); await a.keyboard.type(SAY, {delay: 20}); ok(await a.inputValue("#ctext") === SAY, "Tippen im Chat: jeder Buchstabe und jedes Leerzeichen kommt an", await a.inputValue("#ctext"));
    await a.keyboard.press("Enter"); await sleep(1200); ok(new RegExp(SAY).test(await txt(b, "#cmsgs")), "die Nachricht erscheint bei Mila live", (await txt(b, "#cmsgs")).slice(-120));
    await b.tap("#ctext"); await b.keyboard.type("Geht! 🎉", {delay: 20}); await b.keyboard.press("Enter"); await sleep(1200); ok(/Geht! 🎉/.test(await txt(a, "#cmsgs")), "Milas Antwort erscheint bei dir live");
    ok((await L.table("chess_messages", "body=eq." + encodeURIComponent(SAY)))[0].read_at, "gelesen-Haken: die Nachricht ist als gelesen markiert");
    await a.shot("chat"); await clean([a, b], "Chat");
    /* after a round of Nat Stars the keys must still type */
    await a.evaluate(() => App.go("party", {g: "arena"})); await sleep(900); await a.locator("#main button", {hasText: "Gegen Bots"}).first().tap(); await sleep(6500); await a.shot("natstars");
    ok(await a.evaluate(() => !!document.querySelector(".ar-l")), "Nat Stars startet gegen Bots");
    for (let i = 0; i < 40 && (await a.evaluate(() => __ar().ph)) !== "fight"; i++) await sleep(250);
    const ar = await a.evaluate(() => __ar()); await sleep(1800); const ar2 = await a.evaluate(() => __ar()); await a.shot("natstars-kampf");
    ok(ar.ph === "fight" && ar.z < ar2.z * .8, "Nat Stars: zum Start kurz die ganze Karte, dann gleitet die Kamera zu dir (Zoom " + (ar.z || 0).toFixed(2) + " → " + (ar2.z || 0).toFixed(2) + ")", JSON.stringify([ar.z, ar2.z]));
    ok(ar.crates >= 10 && ar.crates <= 18 && ar.crateHp >= 200, "Nat Stars: wenige Kisten, meist einzeln (" + ar.crates + " auf der Karte „" + ar.map + "“, vorher 56 bis 68), jede hält " + ar.crateHp + " aus (vorher 72)", JSON.stringify({c: ar.crates, map: ar.map, hp: ar.crateHp}));
    await a.evaluate(() => __arAt(80000)); await sleep(600); await a.shot("natstars-gas");
    const pw = await a.evaluate(() => __arGive(15)); ok(pw === 15, "Nat Stars: kein Limit mehr bei 12 Power-Würfeln (15 aufgesammelt, 15 zählen)", String(pw));
    await a.evaluate(() => document.querySelector("#lleave").click()); await sleep(1200);
    await a.evaluate(id => App.go("chat", {id}), ID.mila); await a.waitForSelector("#ctext"); await sleep(600); await a.tap("#ctext"); await a.keyboard.type("was die sache ist", {delay: 20});
    ok(await a.inputValue("#ctext") === "was die sache ist", "nach einer Runde Nat Stars: W A S D E Q und Leerzeichen lassen sich weiter tippen", await a.inputValue("#ctext"));
    await clean([a, b], "Nat Stars und zurück", /AudioContext|play\(\)/);
    /* friends → play leads to every game */
    await a.evaluate(() => App.go("friends", {tab: "friends"})); await sleep(900);
    const play = a.locator("#main .fa-play, #main [data-play], #main button:has-text('Spielen')").first();
    if (ok(await play.count() > 0, "Freunde: „Spielen“-Knopf bei einem Freund")){ await play.tap(); await sleep(600); const t = await txt(a, ".dsheet"); ok(/Schach/.test(t) && /Nat Stars/.test(t) && /Natposter/.test(t) && /Party/.test(t), "„Spielen“ führt zu jedem Spiel (Schach, Natposter, Nat Stars, Partyspiele)", t.slice(0, 200)); await a.shot("freunde-spielen"); await closeSheets(a); }
    await clean([a, b], "Freunde → Spielen"); await a.context().close(); await b.context().close();
  },

  /* ---------- Nat Stars: der Lichtstrahl (neuer Kämpfer) ---------- */
  async natstars(browser){
    const a = await L.open(browser, "tester");
    await a.evaluate(() => App.go("party", {g: "arena"})); await sleep(900); await a.locator("#main button", {hasText: "Gegen Bots"}).first().tap();
    await a.waitForSelector('.ar-card[data-arc="beam"]', {timeout: 8000}).catch(() => {}); await sleep(400); await a.shot("natstars-auswahl");
    const cards = await a.$$eval(".ar-card", x => x.map(c => c.dataset.arc + ":" + c.getBoundingClientRect().width));
    ok(cards.length === 8 && cards.some(c => c.startsWith("beam")) && cards.some(c => c.startsWith("hammer")), "Auswahl: 8 Kämpfer, mit Lichtstrahl und neu dem Hammer", JSON.stringify(cards));
    /* read the cards in one go and pick at once (the pick time runs) */
    const cd = await a.$$eval(".ar-card", x => Object.fromEntries(x.map(c => [c.dataset.arc, {t: c.innerText.replace(/\s+/g, " "), b: (c.querySelector("b") || {}).textContent, s: (c.querySelector("small") || {}).textContent, svg: (c.querySelector(".ar-pic svg") || {}).innerHTML || ""}])));
    await a.tap('.ar-card[data-arc="beam"]');
    ok(cd.hammer.b === "Frank" && /Hammer · trifft alle im Kreis/.test(cd.hammer.s) && /Erdbeben/.test(cd.hammer.t), "Hammer-Karte: heißt Frank, „Hammer · trifft alle im Kreis“, Super „Erdbeben“", JSON.stringify(cd.hammer).slice(0, 200));
    ok(cd.beam.b === "Glowy" && /Lichtstrahl/.test(cd.beam.s) && /Blendlicht/.test(cd.beam.t), "Lichtstrahl-Karte: heißt Glowy, „Lichtstrahl · hält fest …“, Super „Blendlicht“", JSON.stringify(cd.beam).slice(0, 200));
    const names = Object.values(cd).map(c => c.b);
    ok(["Shelly", "Dynamike", "Piper", "El Primo", "Colt", "Carl", "Glowy", "Frank"].every(n => names.includes(n)), "alle Kämpfer heißen wie in Brawl Stars", JSON.stringify(names));
    ok(Object.values(cd).length === 8 && Object.values(cd).every(c => /#A9652F|#2E3340|#E2463B|#B9C1CE|#C98A4E|#5FE6F2|#7A8496|#9A5B2B/i.test(c.svg)), "Karten zeigen die Waffen in Farbe (Holz, Metall, Leder)");
    for (let i = 0; i < 60 && (await a.evaluate(() => __ar().ph)) !== "fight"; i++) await sleep(250);
    await sleep(1800); await a.evaluate(() => __arFreeze(true));
    const me = await a.evaluate(() => { const r = __ar(), id = Object.keys(r.cls).find(x => r.cls[x] === "beam" && !/^bot/.test(x)) || Object.keys(r.cls).find(x => !/^bot/.test(x)); return {id, cls: r.cls[id], x: r.me.x, y: r.me.y, bot: Object.keys(r.cls).find(x => /^bot/.test(x) || x !== id)}; });
    ok(me.cls === "beam", "du kämpfst als Lichtstrahl", JSON.stringify(me));
    let f3 = []; for (let i = 0; i < 30; i++){ f3 = await a.evaluate(() => __ar3()); if (f3.length && f3.every(x => x[1] === "ok")) break; await sleep(250); }
    ok(f3.length >= 2 && f3.every(x => x[1] === "ok"), "3D-Kämpfer: jeder als eigene 3D-Figur mit Laufbildern (vorn und hinten)", JSON.stringify(f3));
    /* a bot right in front of you, frozen */
    const spot = await a.evaluate(m => { for (let r = 200; r <= 360; r += 40) for (let k = 0; k < 16; k++){ const an = k / 16 * Math.PI * 2, f = __arFree(m.x + Math.cos(an) * r, m.y + Math.sin(an) * r); if (!f) continue; const d = Math.hypot(f.x - m.x, f.y - m.y); if (d > 150 && d < 400 && __arClear(m, f)) return f; } return null; }, me);
    ok(!!spot, "freie Stelle mit Sicht für den Test-Gegner", JSON.stringify(me));
    await a.evaluate(([id, s]) => __arBot(id, s.x, s.y), [me.bot, spot]); await sleep(300);
    await a.evaluate(() => __arHurt(60)); await sleep(600);
    const hp0 = await a.evaluate(() => __ar().hp), b0 = await a.evaluate(id => __arBotS(id), me.bot);
    await a.evaluate(([m, s]) => __arFire(Math.atan2(s.y - m.y, s.x - m.x)), [me, spot]); await sleep(450);
    const mid = await a.evaluate(id => ({beams: __arBeams(), b: __arBotS(id)}), me.bot); await a.shot("natstars-lichtstrahl");
    ok(mid.beams.some(b => b.tg === me.bot && !b.heal) && mid.b.slow < 1, "der Strahl haftet am Gegner und bremst ihn", JSON.stringify(mid));
    await sleep(1800); const hp1 = await a.evaluate(() => __ar().hp), b1 = await a.evaluate(id => __arBotS(id), me.bot), st1 = await a.evaluate(id => __arBeams().filter(b => b.by === id), me.id);
    ok(st1.length === 1 && b0.hp - b1.hp >= 54, "der Strahl hält, solange der Gegner in Reichweite ist: nach gut 2 s " + (b0.hp - b1.hp) + " Schaden, Verbindung steht", JSON.stringify({b0, b1, st1}));
    ok(hp1[me.id] > hp0[me.id], "und du bekommst Leben zurück (" + hp0[me.id] + " → " + hp1[me.id] + ")", JSON.stringify([hp0[me.id], hp1[me.id]]));
    /* out of reach: a second to come back, then it is gone */
    await a.evaluate(([id, m]) => __arBot(id, m.x + 1400, m.y), [me.bot, me]); await sleep(500); await a.evaluate(([id, s]) => __arBot(id, s.x, s.y), [me.bot, spot]); await sleep(400);
    const mine = () => a.evaluate(id => __arBeams().filter(b => b.by === id), me.id);
    ok((await mine()).length === 1, "kurz außer Reichweite (0,5 s) und zurück: die Verbindung steht wieder", JSON.stringify(await mine()));
    await a.evaluate(([id, m]) => __arBot(id, m.x + 1400, m.y), [me.bot, me]); await sleep(1300); await a.evaluate(([id, s]) => __arBot(id, s.x, s.y), [me.bot, spot]); await sleep(300);
    ok((await mine()).length === 0, "über 1 s außer Reichweite: die Verbindung ist weg, man muss neu treffen", JSON.stringify(await mine()));
    await a.evaluate(([m, s]) => __arFire(Math.atan2(s.y - m.y, s.x - m.x)), [me, spot]); await sleep(300); const b1b = await a.evaluate(id => __arBotS(id), me.bot);
    /* the super: blinding light, the bot runs away (a fresh bot, the first one has taken a lot) */
    me.bot = await a.evaluate(([id, old]) => { const r = __ar(); return Object.keys(r.cls).filter(x => x !== id && x !== old && !r.out.includes(x)).sort((p, q) => r.hp[q] - r.hp[p])[0]; }, [me.id, me.bot]);
    await a.evaluate(([id, s]) => { __arNoCubes(); __arPark(id); __arBot(id, s.x, s.y); }, [me.bot, spot]); await sleep(300); const b1c = await a.evaluate(id => __arBotS(id), me.bot);
    await a.evaluate(() => __arSup(1)); await a.evaluate(([m, s]) => __arFire(Math.atan2(s.y - m.y, s.x - m.x), true), [me, spot]); await sleep(300); await a.shot("natstars-blendlicht");
    const b2 = await a.evaluate(id => __arBotS(id), me.bot);
    ok(!b2.fear && b1c.hp - b2.hp >= 60, "Blendlicht: Treffer (" + (b1c.hp - b2.hp) + "), keine Furcht mehr – niemand rennt weg", JSON.stringify(b2));
    await a.evaluate(() => __arFreeze(false)); await sleep(1200);
    /* the hammer: a wind-up, then a blow on everyone in the round circle around him (also behind him); the earthquake all around;
       its super charges while an enemy is close */
    await a.evaluate(() => { __arFreeze(true); __arCls("hammer"); __arSup(0); }); const m2 = await a.evaluate(() => __ar().me);
    /* a fresh bot for the rest (the first one has taken a lot by now) */
    me.bot = await a.evaluate(([id, old]) => { const r = __ar(); return Object.keys(r.cls).filter(x => x !== id && x !== old && !r.out.includes(x)).sort((p, q) => r.hp[q] - r.hp[p])[0]; }, [me.id, me.bot]);
    const near = await a.evaluate(m => { for (let r = 110; r <= 140; r += 10) for (let k = 0; k < 24; k++){ const an = k / 24 * Math.PI * 2, f = __arFree(m.x + Math.cos(an) * r, m.y + Math.sin(an) * r); if (!f) continue; const d = Math.hypot(f.x - m.x, f.y - m.y); if (d > 95 && d < 150 && __arClear(m, f)) return f; } return null; }, m2);
    if (ok(!!near, "freie Stelle direkt vor dem Hammer", JSON.stringify(m2))){
      await a.evaluate(([id, s]) => { __arNoCubes(); __arPark(id); __arBot(id, s.x, s.y); }, [me.bot, near]); await sleep(1200); const h0 = (await a.evaluate(id => __arBotS(id), me.bot)).hp, s0 = await a.evaluate(() => __ar().sup);
      ok(s0 > .05, "Lade-Radius: steht ein Gegner nah, lädt sich das Super von selbst (" + Math.round(s0 * 100) + " % nach gut 1 s)", String(s0));
      await a.evaluate(([m, s]) => __arFire(Math.atan2(m.y - s.y, m.x - s.x)), [m2, near]); await sleep(130); const h1 = (await a.evaluate(id => __arBotS(id), me.bot)).hp; await sleep(350); await a.shot("natstars-hammer"); const h2 = (await a.evaluate(id => __arBotS(id), me.bot)).hp;
      ok(h1 === h0 && h0 - h2 >= 38 && h0 - h2 <= 48, "Hammer: erst ausholen (nach 0,13 s noch kein Treffer), dann " + (h0 - h2) + " Schaden – auch hinter ihm, im ganzen Kreis", JSON.stringify([h0, h1, h2]));
      const fxS = await a.evaluate(() => __arFx().filter(f => f.k === "smash"));
      ok(fxS.length >= 1 && fxS.every(f => Math.hypot(f.x - m2.x, f.y - m2.y) < 40 && f.d <= 700), "Hammer: Risse im Kreis um ihn herum, nach 0,7 s wieder weg", JSON.stringify(fxS));
      const q0 = await a.evaluate(id => __arBotS(id), me.bot); await a.evaluate(() => __arSup(1)); await a.evaluate(() => __arFire(null, true)); await sleep(260); const q1 = await a.evaluate(id => __arBotS(id), me.bot); await a.shot("natstars-erdbeben"); const away = q1.kb ? q1.kb[0] * (q0.x - m2.x) + q1.kb[1] * (q0.y - m2.y) : -1;
      ok(q0.hp - q1.hp >= 50 && away > 0, "Erdbeben: " + (q0.hp - q1.hp) + " Schaden rundherum, der Gegner wird weggestoßen", JSON.stringify([m2, q0, q1]));
      await a.evaluate(([id, m]) => __arBot(id, m.x + 2000, m.y + 2000), [me.bot, m2]); await a.evaluate(() => __arSup(0)); await sleep(1000); ok(await a.evaluate(() => __ar().sup) === 0, "ohne Gegner im Radius lädt sich nichts", String(await a.evaluate(() => __ar().sup))); }
    /* power cubes fly to you when you're close */
    const pwa = (await a.evaluate(() => __arPw())).pw, kNear = await a.evaluate(() => __arDrop(95, 40)), kFar = await a.evaluate(() => __arDrop(-260, 0)); await sleep(1000); const pwb = await a.evaluate(() => __arPw());
    ok(pwb.pw === pwa + 1 && !pwb.cubes.includes(kNear) && pwb.cubes.includes(kFar), "Power-Würfel: aus gut 100 px fliegt er von selbst zu dir, aus 260 px nicht", JSON.stringify({pwa, pwb, kNear, kFar}));
    /* the tap aims ahead of a running enemy; bots go easier when friends play together, not alone */
    await a.evaluate(() => __arCls("gun")); const m3 = await a.evaluate(() => __ar().me);
    await a.evaluate(id => __arPark(id), me.bot);
    const far = await a.evaluate(([m, id]) => { for (let r = 380; r <= 460; r += 20) for (let k = 0; k < 24; k++){ const an = k / 24 * Math.PI * 2, f = __arFree(m.x + Math.cos(an) * r, m.y + Math.sin(an) * r); if (!f || !__arClear(m, f) || Math.hypot(f.x - m.x, f.y - m.y) < 350) continue; const dr = Math.atan2(f.y - m.y, f.x - m.x), lp = {x: f.x - Math.sin(dr) * 130, y: f.y + Math.cos(dr) * 130}, lf = __arFree(lp.x, lp.y); if (!lf || Math.hypot(lf.x - lp.x, lf.y - lp.y) > 8 || !__arClear(m, lp)) continue; __arBot(id, f.x, f.y); const sn = __arSeen(id); if (sn && sn.vis) return f; } return null; }, [m3, me.bot]);
    if (ok(!!far, "freie, sichtbare Stelle für den laufenden Gegner")){
      await a.evaluate(([id, s]) => __arBot(id, s.x, s.y), [me.bot, far]); const dir = Math.atan2(far.y - m3.y, far.x - m3.x), vx = -Math.sin(dir) * 250, vy = Math.cos(dir) * 250;
      await a.evaluate(([id, x, y]) => __arMoving(id, x, y), [me.bot, vx, vy]); await sleep(100); const au = await a.evaluate(() => __arAuto(false)), da = Math.atan2(Math.sin(au.a - dir), Math.cos(au.a - dir));
      ok(au.id === me.bot && da > .12, "Auto-Zielen: zielt beim Revolver vor den laufenden Gegner (" + Math.round(da * 57) + "° voraus)", JSON.stringify({au, dir, da})); }
    const sf = await a.evaluate(() => { const was = PNet.P.solo, r1 = __arSoft(["u1", "bot1", "bot2"]); PNet.P.solo = false; const r2 = __arSoft(["u1", "u2", "bot1"]), r3 = __arSoft(["u1", "bot1"]); PNet.P.solo = was; return [r1, r2, r3]; });
    ok(!sf[0] && sf[1] && !sf[2], "Bots: mit 2+ Menschen etwas schwächer, allein gegen Bots nicht", JSON.stringify(sf));
    /* the sniper pressed while still reloading: it starts charging as soon as a shot is ready, no plain shot */
    await a.evaluate(() => { __arCls("snipe"); __arAmmo(0); }); await a.keyboard.down("Space"); await sleep(400); const w1 = await a.evaluate(() => __arChg());
    await sleep(2300); const w2 = await a.evaluate(() => __arChg()); await a.keyboard.up("Space"); await sleep(100);
    ok(w1.wait && !w1.chg && w2.chg > .5 && !w2.wait, "Scharfschütze: gedrückt ohne Munition → lädt auf, sobald der Schuss bereit ist (" + Math.round(w2.chg * 100) + " %)", JSON.stringify([w1, w2]));
    ok(!!(await a.evaluate(() => __arRigShot(2))), "Kämpfer laufen: Beine, Arme, Körper und Kopf als eigene Teile (Laufanimation)");
    await a.evaluate(() => __arFreeze(false));
    await a.evaluate(() => document.querySelector("#lleave").click()); await sleep(800);
    await clean(a, "Nat Stars Lichtstrahl", /AudioContext|play\(\)/); await a.context().close();
    /* on a laptop: ideas & feedback in the sidebar; the super with right-click, E, or the button */
    const d = await L.open(browser, "tester", {desktop: true}); await sleep(800);
    if (ok(await d.locator("#rail [data-fbk]").isVisible().catch(() => false), "Laptop: „Ideen & Feedback“ in der Seitenleiste")){ await d.locator("#rail [data-fbk]").click(); await sleep(700); ok(await has(d, ".fb-ov"), "Laptop: der Knopf öffnet Ideen & Feedback"); await d.evaluate(() => { const x = document.querySelector(".fb-ov #fbx"); if (x) x.click(); }); await sleep(400); }
    await d.evaluate(() => App.go("party", {g: "arena"})); await sleep(900); await d.locator("#main button", {hasText: "Gegen Bots"}).first().click();
    for (let i = 0; i < 80 && (await d.evaluate(() => __ar().ph)) !== "fight"; i++) await sleep(250); await sleep(1800); await d.evaluate(() => __arFreeze(true));
    const vw = d.viewportSize(), sup = [];
    await d.evaluate(() => __arSup(1)); await d.mouse.click(vw.width * .7, vw.height * .4, {button: "right"}); await sleep(250); sup.push(await d.evaluate(() => __ar().sup));
    await d.evaluate(() => __arSup(1)); await d.keyboard.press("e"); await sleep(250); sup.push(await d.evaluate(() => __ar().sup));
    await d.evaluate(() => __arSup(1)); await d.locator(".ar-sup").click(); await sleep(250); sup.push(await d.evaluate(() => __ar().sup));
    ok(sup.every(x => x === 0), "Laptop: Super per Rechtsklick, Taste E und Knopf", JSON.stringify(sup));
    ok(await d.locator(".ar-sk").isVisible().catch(() => false), "Laptop: am Super-Knopf steht „Rechtsklick · E“"); await d.shot("natstars-laptop");
    await d.evaluate(() => document.querySelector("#lleave").click()); await sleep(800); await clean(d, "Nat Stars am Laptop", /AudioContext|play\(\)/); await d.context().close();
  },

  /* ---------- Tippspiel ---------- */
  async tipp(browser){
    const page = await L.open(browser, "tester"); await page.tap('#tabbar [data-t="tipp"]'); await sleep(1500);
    const t = await txt(page, "#main"); ok(/Bayern/.test(t) && /Leipzig/.test(t) && /8 offen/.test(t), "Tippspiel zeigt die offenen Spiele (8 offen, mit Deutschland in der Nations League, dem NBA-Spiel aus der Bibliothek, zwei UFC-Kämpfen und dem Boxkampf)", t.slice(0, 200)); await page.shot("tipp");
    ok(/Makhachev/.test(t), "UFC-Titelkampf ist tippbar gelistet", t.slice(0, 300));
    ok(/Pyfer/.test(t) && /Middleweight/.test(t) && !/TBA/.test(t), "UFC: auch ein Kampf ohne Titel ist tippbar, einer ohne feststehende Kämpfer nicht", t.slice(0, 600));
    ok(/Agit Kabayel/.test(t) && /WBC-WM Schwergewicht/.test(t) && /Remis/.test(await txt(page, '#main [data-ev="man:box"]')), "Boxen: der Kampf ohne Ergebnis-Lieferant ist tippbar gelistet, mit Remis", t.slice(0, 600));
    await clean(page, "Tippspiel öffnen");
    /* only the result: plus and minus, saved at once */
    const plus = page.locator('#main [data-d="1"]'); await plus.nth(0).tap(); await sleep(250); await plus.nth(0).tap(); await sleep(250); await plus.nth(1).tap(); await sleep(1500);
    const pick = (await L.table("tipp_picks", "event_id=eq.t-pre&user_id=eq." + ID.tester))[0];
    ok(pick && pick.sh != null && pick.sa != null, "Ergebnis mit + tippen wird sofort gespeichert", JSON.stringify(pick));
    if (pick) ok(new RegExp("Bayern . " + pick.sh + " . Dortmund . " + pick.sa).test((await txt(page, "#main")).replace(/[−+]/g, ".")), "die Seite zeigt denselben Tipp wie die Datenbank (" + pick.sh + ":" + pick.sa + ")", (await txt(page, "#main")).slice(120, 260));
    await page.tap('#main [data-ev="t-ufc"] [data-w="a"]'); await sleep(1200); const ufc = (await L.table("tipp_picks", "event_id=eq.t-ufc&user_id=eq." + ID.tester))[0]; ok(ufc && ufc.w === "a", "UFC: Sieger tippen gespeichert", JSON.stringify(ufc));
    await page.tap('#main [data-ev="t-ufc2"] [data-w="b"]'); await sleep(1200); const ufc2 = (await L.table("tipp_picks", "event_id=eq.t-ufc2&user_id=eq." + ID.tester))[0]; ok(ufc2 && ufc2.w === "b", "UFC: Sieger eines Kampfs ohne Titel gespeichert", JSON.stringify(ufc2));
    await page.tap('#main [data-ev="man:box"] [data-w="a"]'); await sleep(1200); const box = (await L.table("tipp_picks", "event_id=eq.man:box&user_id=eq." + ID.tester))[0]; ok(box && box.w === "a", "Boxen: Sieger tippen gespeichert", JSON.stringify(box));
    ok(/Worlds · Finale/i.test(await txt(page, "#main")) && /Bilibili Gaming/.test(await txt(page, "#main")), "League of Legends: das Worlds-Finale ist tippbar gelistet, mit vollem Teamnamen");
    await page.tap('#main [data-ev="t-lol"] [data-w="b"]'); await sleep(1200); const lol = (await L.table("tipp_picks", "event_id=eq.t-lol&user_id=eq." + ID.tester))[0]; ok(lol && lol.w === "b", "LoL: Sieger tippen gespeichert", JSON.stringify(lol)); await page.shot("tipp-lol");
    /* the library: a followed league's game (NBA) with Polymarket's chances; a league nobody follows stays out; a draw where the market has one */
    let tl = await txt(page, "#tpbody"); ok(/Lakers/.test(tl) && /42 %/.test(tl) && !/THW Kiel/.test(tl), "Bibliothek: Spiel einer gefolgten Liga (NBA) mit Polymarket-Chance, nicht gefolgte Liga (Handball) fehlt", tl.slice(0, 300));
    await page.tap('#main [data-ev="pm:9101"] [data-w="b"]'); await sleep(1200); const nba = (await L.table("tipp_picks", "event_id=eq.pm:9101&user_id=eq." + ID.tester))[0]; ok(nba && nba.w === "b", "NBA: Sieger tippen gespeichert", JSON.stringify(nba));
    await page.tap('#main [data-lib]'); await sleep(900);
    ok(await page.evaluate(() => !!document.activeElement && document.activeElement.id === "tlq"), "Ligen: das Suchfeld hat sofort den Fokus (Tastatur geht auf)");
    let sh = await txt(page, ".dsheet"); ok(/Deine Ligen/i.test(sh) && /NBA/.test(sh) && /immer dabei/.test(sh), "Ligen: deine Ligen oben, Bundesliga „immer dabei“", sh.slice(0, 300)); await page.shot("tipp-ligen");
    await page.fill("#tlq", "handb"); await sleep(400); sh = await txt(page, ".dsheet"); ok(/Handball Bundesliga/.test(sh) && !/Premier League/.test(sh), "Ligen: Suche findet „Handball Bundesliga“", sh.slice(0, 200));
    await page.tap('.dsheet [data-k="hbbundesliga"]'); await sleep(1200);
    ok((await L.table("tipp_follows", "user_id=eq." + ID.tester + "&league=eq.hbbundesliga")).length === 1, "Ligen: Folgen wird gespeichert");
    await closeSheets(page); await sleep(1500);
    tl = await txt(page, "#tpbody"); ok(/THW Kiel/.test(tl) && /Remis/.test(tl), "nach dem Folgen: das Handball-Spiel ist da, mit Remis-Knopf", tl.slice(0, 400)); await page.shot("tipp-bibliothek");
    await page.tap('#main [data-ev="pm:9102"] [data-w="d"]'); await sleep(1200); const hb = (await L.table("tipp_picks", "event_id=eq.pm:9102&user_id=eq." + ID.tester))[0]; ok(hb && hb.w === "d", "Handball: Unentschieden tippen gespeichert", JSON.stringify(hb));
    ok(await has(page, '#main [data-f="pm:hbbundesliga"]'), "neuer Chip für die gefolgte Liga");
    await page.tap('#main [data-tab="res"]'); await sleep(1000); const r = await txt(page, "#main"); ok(/Leverkusen/.test(r) && /Freiburg/.test(r), "Ergebnisse: laufendes und beendetes Spiel", r.slice(0, 250)); await page.shot("tipp-ergebnisse");
    ok(/Knicks/.test(r) && /112:104/.test(r), "Ergebnisse: beendetes Bibliotheks-Spiel mit Endstand", r.slice(0, 400));
    await page.tap('#main [data-tab="table"]'); await sleep(1000); const tb = await txt(page, "#main"); ok(/Nat Tester|Du/.test(tb) && /Mila/.test(tb), "Rangliste zeigt dich und Mila", tb.slice(0, 250)); await page.shot("tipp-rangliste");
    /* a fight nobody delivers the result for: the admin taps the winner (asked twice), everyone has their points */
    await page.tap('#main [data-tab="res"]'); await sleep(900); let rr = await txt(page, '#main [data-det="man:box0"]');
    ok(/Ergebnis folgt/.test(rr) && /Sieger eintragen/.test(rr), "Boxkampf vorbei: „Ergebnis folgt“, der Admin sieht „Sieger eintragen“", rr);
    await page.tap('#main [data-det="man:box0"]'); await sleep(900); ok(/Wer hat gewonnen\?/.test(await txt(page, ".dsheet")) && await has(page, '.dsheet [data-res="d"]'), "Admin: Sieger, Remis oder Abgesagt zur Auswahl", (await txt(page, ".dsheet")).slice(0, 200)); await page.shot("tipp-sieger-eintragen");
    await page.tap('.dsheet [data-res="a"]'); await sleep(400); ok((await L.table("tipp_events", "id=eq.man:box0"))[0].state === "pre" && /sicher\?/.test(await txt(page, '.dsheet [data-res="a"]')), "erster Tipp fragt nach, gespeichert ist noch nichts");
    await page.tap('.dsheet [data-res="a"]'); await sleep(1800); const b0 = (await L.table("tipp_events", "id=eq.man:box0"))[0];
    ok(b0.state === "post" && b0.meta.winner === "a" && b0.settled === true, "zweiter Tipp speichert den Sieger", JSON.stringify([b0.state, b0.meta]));
    rr = await txt(page, '#main [data-det="man:box0"]'); ok(/🏆\s*Bivol/.test(rr) && /\+3/.test(rr), "Ergebnisse: Bivol als Sieger, dein Tipp bringt +3", rr); await page.shot("tipp-boxen-ergebnis");
    /* Mila is no admin: she sees the result, but can't enter one */
    const pm2 = await L.open(browser, "mila"); const deny = await pm2.evaluate(async () => { const r = await ChessSite.sb.rpc("tipp_result", {p_event: "man:box", p_w: "b"}); return r.error ? r.error.message : "ok"; });
    ok(/forbidden/.test(deny), "wer kein Admin ist, kann kein Ergebnis eintragen", deny); await pm2.context().close();
    /* the UFC is a choice: switched off in the library, its fights are gone (except the ones I tipped) */
    await page.tap('#main [data-tab="tip"]'); await sleep(700); ok(await has(page, '#main [data-f="ufc"]'), "UFC: Chip, weil ich der UFC folge");
    await page.tap('#main [data-lib]'); await sleep(900); sh = await txt(page, ".dsheet"); ok(await page.locator('.dsheet [data-k="mma-ufc"].on').count() === 1 && !(await has(page, '.dsheet [data-k="ufc"]')), "Ligen: UFC ist ein Schalter (an), kein „immer dabei“ mehr", sh.slice(0, 300));
    await page.tap('.dsheet [data-k="mma-ufc"]'); await sleep(1200); ok(!(await L.table("tipp_follows", "user_id=eq." + ID.tester + "&league=eq.mma-ufc")).length, "UFC abgewählt: gespeichert");
    await closeSheets(page); await sleep(1500); ok(!(await has(page, '#main [data-f="ufc"]')), "UFC abgewählt: der Chip ist weg");
    await clean(page, "Tippen", /forbidden/); await page.context().close();
  },

  /* ---------- Frag Nat: the AI coach in the calorie tracker (Idee von Finnel) ---------- */
  async fragnat(browser){
    const page = await L.open(browser, "tester", {before: () => {
      class SR { start(){ SR.cur = this; setTimeout(() => this.onstart && this.onstart(), 10); } stop(){ setTimeout(() => this.onend && this.onend(), 20); } abort(){ this.stop(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = SR;
      window.__hear = t => { const r = SR.cur; if (r && r.onresult) r.onresult({resultIndex: 0, results: Object.assign([Object.assign([{transcript: t, confidence: .9}], {isFinal: true})], {length: 1})}); };
    }});
    await page.waitForSelector("#kcai"); await page.locator("#kcai").scrollIntoViewIfNeeded(); await page.shot("fragnat-start"); ok(/Frag Nat/.test(await txt(page, "#kcai")) && !(await has(page, ".kc-btns #kcai")), "Kalorien-Start: „Frag Nat“ als eigene Zeile unter den Kacheln");
    await page.tap("#kcai"); await page.waitForSelector("#kcaiq"); await sleep(400); await page.shot("fragnat-leer");
    let t = await txt(page, ".kc-aiov"); ok(/Warum stagniert mein Gewicht/.test(t) && /eingetragen wird nichts/.test(t), "leer: Startfragen zum Antippen und der Hinweis, was mit den Daten passiert", t.slice(0, 200));
    const n0 = (global.__aiChat || []).length;
    await page.tap(".kc-aich >> nth=0"); await page.waitForSelector(".kc-aia", {timeout: 8000}); await sleep(300); t = await txt(page, ".kc-aic"); await page.shot("fragnat-antwort");
    ok(/Zu „Warum stagniert mein Gewicht\?“/.test(t) && /78 kg/.test(t), "eine Startfrage antippen fragt sofort; die Antwort kennt das eigene Gewicht", t.slice(0, 200));
    const sent = (global.__aiChat || []).slice(n0).find(x => /FRAGE: Warum stagniert/.test(x)) || "";
    ok(/Tagesziele: \d+ kcal/.test(sent) && /Gewicht \(neueste zuerst\): \S+ 78 kg nüchtern; \S+ 77.2 kg/.test(sent) && /Tage mit Einträgen/.test(sent) && /Mahlzeiten seit/.test(sent) && !/Mila|60.2/.test(sent),
      "mitgeschickt: Ziele, Gewichtsverlauf, Tage und Mahlzeiten – nur die eigenen", sent.slice(0, 400));
    ok(await has(page, ".kc-aia b") && await has(page, ".kc-aia li"), "fett und Listen in der Antwort werden schön dargestellt");
    ok(/Und am Wochenende\?/.test(await txt(page, "#kcaisg")), "danach: Anschlussfragen zum Antippen");
    /* speaking: the microphone listens, a second tap asks */
    await page.tap(".kc-aiov [data-mic]"); await sleep(150); await page.evaluate(() => window.__hear("wie viel protein brauche ich")); await sleep(150);
    ok(await page.inputValue("#kcaiq") === "wie viel protein brauche ich", "Sprechen schreibt die Frage ins Feld");
    await page.tap(".kc-aiov [data-mic]"); await page.waitForFunction(() => document.querySelectorAll(".kc-aia").length === 2, null, {timeout: 8000});
    const sent2 = (global.__aiChat || []).slice(n0).find(x => /FRAGE: wie viel protein/.test(x)) || "";
    ok(/FRAGE: wie viel protein brauche ich/.test(sent2) && /Er: Warum stagniert mein Gewicht\?/.test(sent2), "Mikrofon nochmal tippen fragt; das Gespräch bisher geht mit", sent2.slice(-300));
    ok(/wie viel protein/i.test(await txt(page, ".kc-aic >> nth=0")), "die neueste Antwort steht oben, direkt unter dem Feld");
    /* stays when you come back, "Neu" clears */
    await page.tap("#kcaix"); await sleep(400); await page.tap("#kcai"); await page.waitForSelector(".kc-aia"); ok((await page.locator(".kc-aia").count()) === 2, "beim nächsten Öffnen ist das Gespräch noch da");
    await page.tap("#kcainew"); await sleep(200); ok((await page.locator(".kc-aia").count()) === 0 && await has(page, ".kc-aich"), "„Neu“ fängt ein neues Gespräch an");
    await page.tap("#kcaix"); await sleep(300);
    /* Nats Tipp für heute: once a day on the start page, about your own last days; a tap opens the talk with it */
    await page.waitForSelector(".kc-aitip", {timeout: 8000}).catch(() => {}); const tip = await txt(page, ".kc-aitip"); await page.locator(".kc-aitip").scrollIntoViewIfNeeded().catch(() => {}); await page.shot("fragnat-tipp");
    ok(/Nats Tipp für heute/.test(tip) && /78 kg/.test(tip) && (global.__aiChat || []).some(x => /FRAGE: Nats Tipp für heute/.test(x)), "Kalorien-Start: „Nats Tipp für heute“ mit einer echten Zahl (dein Gewicht)", tip);
    const calls = (global.__aiChat || []).filter(x => /FRAGE: Nats Tipp/.test(x)).length; await page.evaluate(() => App.go("home")); await sleep(600); await page.evaluate(() => App.go("kcal")).catch(() => {}); await sleep(900);
    ok((global.__aiChat || []).filter(x => /FRAGE: Nats Tipp/.test(x)).length === calls, "der Tipp wird nur einmal am Tag geholt");
    await page.tap(".kc-aitip").catch(() => {}); await page.waitForSelector(".kc-aiq", {timeout: 6000}).catch(() => {});
    ok(/Nats Tipp für heute/.test(await txt(page, ".kc-aiq")) && /Und am Wochenende/.test(await txt(page, "#kcaisg")), "antippen öffnet Frag Nat mit dem Tipp als erste Antwort und Anschlussfragen", await txt(page, ".kc-aiov"));
    await page.tap("#kcaix"); await sleep(300);
    await clean(page, "Frag Nat"); await page.context().close();
  },

  /* ---------- Nations League: groups, what has to happen (with the tie-breakers), what if, bracket ---------- */
  async nations(browser){
    const page = await L.open(browser, "tester"); await page.tap('#tabbar [data-t="tipp"]'); await sleep(1500);
    /* the chip: only the Nations League games */
    await page.tap('#main [data-f="uefa.nations"]'); await sleep(500); let t = await txt(page, "#tpbody");
    ok(/Deutschland/.test(t) && /Niederlande/.test(t) && /Gruppe A2/.test(t) && !/Bayern/.test(t), "Chip „Nations League“: nur die Nations-League-Spiele, mit Gruppe", t.slice(0, 200));
    await page.tap('#main [data-f="all"]'); await sleep(300);
    await page.tap('#main [data-tab="nl"]'); await sleep(1500); t = await txt(page, "#tpbody"); await page.shot("nations");
    ok(/Gruppe A1/.test(t) && /Gruppe A2/.test(t), "Tab „Nations League“: die Gruppen mit Tabelle", t.slice(0, 200));
    ok(/Live/.test(t) && /Frankreich/.test(t) && /1:0/.test(t), "das laufende Spiel Frankreich – Türkei steht live oben", t.slice(0, 200));
    ok(/Deutschland kommt weiter, wenn/.test(t) && /Sieg gegen die Niederlande: sicher weiter/.test(t), "Deutschland: mit einem Sieg sicher weiter", t.slice(0, 600));
    ok(/Remis gegen die Niederlande: weiter nur, wenn Serbien gegen Griechenland gewinnt/.test(t), "Deutschland: bei Remis muss Serbien gegen Griechenland gewinnen (Griechenland hat den direkten Vergleich)", t.slice(0, 600));
    ok(/Niederlage gegen die Niederlande: raus \(Platz 3 → Relegation\)/.test(t), "Deutschland: bei einer Niederlage raus, Platz 3", t.slice(0, 600));
    ok(/Frankreich fliegt raus, wenn/.test(t) && /Niederlage gegen die Türkei: raus, wenn Belgien gegen Italien gewinnt/.test(t), "Frankreich fliegt nur raus, wenn es verliert und Belgien gegen Italien gewinnt", t.slice(0, 900));
    /* the tie-breakers on their own: Germany beat the Netherlands, Greece beat Serbia: three teams on 11 points */
    const tie = await page.evaluate(() => { const d = NL.d, A2 = d.matches.filter(m => m.grp === "A2" && m.state === "post"), ids = ["449", "481", "455", "6757"];
      const r = (g, x) => NL._order(ids, A2.concat([{h: "481", a: "449", sh: g, sa: 0}, {h: "455", a: "6757", sh: 1, sa: 0}]))[x][0];
      return [r(4, "449"), r(4, "481"), r(4, "455"), r(5, "481"), r(5, "449")]; });
    ok(JSON.stringify(tie) === "[1,2,3,1,2]", "Dreiergleichstand: direkter Vergleich (Tordifferenz, dann Tore) – 4:0 reicht nicht für Platz 1, 5:0 schon", JSON.stringify(tie));
    /* a team: what has to happen, and what if */
    await page.locator('#main .nl-g.ger [data-nlteam="481"]').first().tap(); await sleep(700); let sh = await txt(page, ".dsheet");
    ok(/Was muss passieren, damit Deutschland weiterkommt/.test(sh) && await has(page, ".dsheet .nl-mx .nl-c"), "Deutschland antippen: was muss passieren, mit allen Ausgängen", sh.slice(0, 300)); await page.shot("nations-team");
    const plus = (i, s) => page.locator(`.dsheet .nl-sm >> nth=${i}`).locator(`[data-s="${s}"] [data-d="1"]`).tap(), minus = (i, s) => page.locator(`.dsheet .nl-sm >> nth=${i}`).locator(`[data-s="${s}"] [data-d="-1"]`).tap();
    await plus(0, "h"); await sleep(300); ok(/Deutschland: Platz 1/.test(await txt(page, ".dsheet .nl-simv")), "Was wäre wenn: 1:0 gegen die Niederlande → Platz 1", await txt(page, ".dsheet .nl-simv"));
    await minus(0, "h"); await sleep(200); await plus(1, "h"); await sleep(300);
    ok(/Platz 3/.test(await txt(page, ".dsheet .nl-simv")), "Was wäre wenn: 0:0 und Griechenland gewinnt → Platz 3 (Relegation)", await txt(page, ".dsheet .nl-simv"));
    await page.locator(".dsheet [data-reset]").tap(); await sleep(200); ok(/\?/.test(await txt(page, ".dsheet .nl-sim .nl-sm")), "„Zurück auf Stand jetzt“ setzt die eigenen Ergebnisse zurück");
    await closeSheets(page);
    /* the bracket */
    await page.tap('#main [data-nlsub="tree"]'); await sleep(500); t = await txt(page, "#tpbody"); await page.shot("nations-tree");
    ok(/Viertelfinale/i.test(t) && /Halbfinale/i.test(t) && /Finale/i.test(t) && /Niederlande/.test(t), "Turnierbaum: Viertelfinale bis Finale, dazu wer Stand jetzt drin ist", t.slice(0, 300));
    await page.locator('#main .nl-seeds [data-nlteam]').first().tap(); await sleep(600); ok(/Was muss passieren/.test(await txt(page, ".dsheet")), "Team im Turnierbaum antippen öffnet „Was muss passieren“");
    await closeSheets(page); await page.tap('#main [data-nlsub="groups"]'); await sleep(300);
    await clean(page, "Nations League"); await page.context().close();
  },

  /* ---------- Feedback im Mehr-Menü ---------- */
  /* ---------- "is in a game right now": the status on the friends list and the profile, and joining from there ---------- */
  async now(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila");
    await b.evaluate(() => { PG.st.myName = "Mila"; App.go("lobby", {host: true, game: "imposter"}); }); await sleep(5500);
    /* a lobby is private until you invite someone (Nathan): opening it alone shows nothing to friends */
    ok(!(await L.table("chess_now", "user_id=eq." + ID.mila)).length && !(await has(b, ".pg-pill")), "Mila allein in ihrer neuen Lobby: Freunde sehen nichts (privat, bis sie einlädt)");
    await b.tap(".sgl-inv"); await sleep(600); await b.evaluate(() => document.querySelectorAll(".dsheet").forEach(e => e.remove())); await sleep(5500);
    const row = (await L.table("chess_now", "user_id=eq." + ID.mila))[0]; ok(row && row.what && row.what.k === "party" && row.what.g === "imposter" && /^[a-z0-9]{5}$/.test(row.what.c || ""), "Mila öffnet „Einladen“: jetzt steht ihr Lobby-Status in der Datenbank", JSON.stringify(row && row.what));
    await a.tap('#tabbar [data-t="friends"]'); await sleep(1800);
    const fr = await txt(a, '#main .fr:has-text("Mila")'); ok(/In der Lobby: Imposter/.test(fr) && /Mitspielen/.test(fr), "Freunde-Liste zeigt bei Mila „In der Lobby: Imposter“ mit Knopf „Mitspielen“", fr.slice(0, 200)); await a.shot("now-freunde");
    ok(!/Lobby|Spielt gerade/.test(await txt(a, '#main .fr:has-text("Jonas")')), "bei Jonas steht nichts");
    await a.evaluate(id => App.go("fprofile", {id}), ID.mila); await sleep(1800);
    const card = await txt(a, "#main .now-card"); ok(/Ist gerade im Game/i.test(card) && /Imposter/.test(card), "Profil zeigt die Karte „Ist gerade im Game“", card.slice(0, 200)); await a.shot("now-profil");
    await a.evaluate(() => { PG.st.myName = "Nat"; }); await a.tap("#main .now-card [data-now-join]"); await sleep(3000);
    ok(await a.evaluate(() => App.route === "lobby" && !!PNet.P && !PNet.P.isHost), "Tipp auf „Mitspielen“ führt in Milas Lobby");
    ok(await b.evaluate(() => PNet.P.roster.length === 2), "Mila sieht dich in ihrer Lobby", JSON.stringify(await b.evaluate(() => PNet.P.roster.map(r => r.name)))); await b.shot("now-lobby");
    await b.evaluate(() => { PNet.leave(true); App.go("home"); }); await sleep(5500);
    ok(!(await L.table("chess_now", "user_id=eq." + ID.mila)).length, "Mila verlässt die Lobby: der Status ist wieder weg");
    await clean([a, b], "Ist gerade im Game");
  },

  /* ---------- watching a friend's board: live position, a suggested move as an arrow ---------- */
  async watch(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila");
    await b.evaluate(() => App.go("puzzles")); await b.waitForSelector("#bw .board .pc, #bw .board [class*=pc]", {timeout: 15000}).catch(() => {}); await sleep(6000);
    const row = (await L.table("chess_now", "user_id=eq." + ID.mila))[0]; ok(row && row.what && row.what.k === "puzzle", "Mila löst ein Puzzle: Status „puzzle“ in der Datenbank", JSON.stringify(row && row.what));
    await a.evaluate(id => App.go("fprofile", {id}), ID.mila); await sleep(2000);
    const card = await txt(a, "#main .now-card"); ok(/Löst gerade Puzzles/.test(card) && /Zuschauen/.test(card), "Profil: „Löst gerade Puzzles“ mit Knopf „Zuschauen“", card.slice(0, 200));
    await a.tap("#main .now-card [data-now-watch]"); await sleep(3500);
    const fenB = await b.evaluate(() => App.view.board && App.view.board.live ? App.view.board.live.g.fen() : null), fenA = await a.evaluate(() => Views.watch.fen);
    ok(!!fenA && fenA === fenB, "du siehst dieselbe Stellung wie Mila", JSON.stringify([fenA, fenB])); await a.shot("watch-zuschauer");
    ok(/Nat Tester/.test(await txt(b, ".watch-pill")), "bei Mila steht, dass du zuschaust", await txt(b, ".watch-pill").catch(() => ""));
    ok(await a.evaluate(() => Views.watch.board.o) === await b.evaluate(() => App.view.board.o), "dein Brett steht so herum wie Milas");
    await b.evaluate(() => App.view.board.flip()); await sleep(1200);
    ok(await a.evaluate(() => Views.watch.board.o) === await b.evaluate(() => App.view.board.o), "Mila dreht ihr Brett: deins dreht sich mit", JSON.stringify([await a.evaluate(() => Views.watch.board.o), await b.evaluate(() => App.view.board.o)]));
    await b.evaluate(() => App.view.board.flip()); await sleep(1200);
    /* an arrow between any two squares, also for the side that is not to move: dragged with the finger */
    const box = async sq => { const r = await a.locator(`#bw .sq[data-sq="${sq}"]`).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const dragArrow = async (f, t) => { const [x1, y1] = await box(f), [x2, y2] = await box(t); await a.mouse.move(x1, y1); await a.mouse.down(); await a.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, {steps: 4}); await a.mouse.move(x2, y2, {steps: 4}); await a.mouse.up(); };
    const sugB = () => b.evaluate(() => (App.view.board.sug || []).map(x => x[0] + x[1]).join());
    await dragArrow("a8", "h3"); await sleep(1500);
    ok(await sugB() === "a8h3", "ein frei gezogener Pfeil (kein legaler Zug, Gegner-Seite) kommt bei Mila an", await sugB());
    ok(await b.evaluate(() => /#003088/i.test(document.querySelector("#bw .arrows").innerHTML)), "der Pfeil ist blau auf ihrem Brett gezeichnet"); ok(/Vorschlag von Nat Tester/.test(await txt(b, ".watch-pill")), "und sie sieht, von wem er kommt"); await b.shot("watch-spieler");
    ok(/Mila sieht deinen Pfeil/.test(await txt(a, "#whint")), "bei dir steht die Bestätigung „Mila sieht deinen Pfeil“", await txt(a, "#whint"));
    ok(await b.evaluate(() => App.view.board.live.g.fen()) === fenB, "an Milas Stellung ändert der Vorschlag nichts");
    { const before = await a.evaluate(() => Object.keys(Views.watch.board.pieces).sort().join());
      await a.tap('#bw .sq[data-sq="d1"]'); await sleep(300); await a.tap('#bw .sq[data-sq="d7"]'); await sleep(1500);
      ok(await sugB() === "d1d7", "zwei Felder nacheinander angetippt: der neue Pfeil ersetzt den alten", await sugB());
      ok(await a.evaluate(() => Object.keys(Views.watch.board.pieces).sort().join()) === before, "auf deinem Brett bleibt die Stellung stehen (nur der Pfeil)"); await a.shot("watch-vorschlag"); }
    for (const [f, t] of [["e2", "e4"], ["g8", "f6"], ["h1", "a8"], ["c3", "c3x"]].slice(0, 3)){ await dragArrow(f, t); await sleep(900); }
    ok(await sugB() === "h1a8", "drei Pfeile schnell hintereinander: der letzte steht bei Mila", await sugB());
    await a.tap("#wmic"); await sleep(800); await b.tap(".watch-pill [data-watch-mic]"); await sleep(7000);
    ok(await a.evaluate(() => Watch.voice && PVoice.peers().length === 1) && await b.evaluate(() => Watch.voice && PVoice.peers().length === 1), "Sprachchat: beide schalten das Mikrofon ein und sind verbunden", JSON.stringify([await a.evaluate(() => [Watch.voice, PVoice.on, Object.values(PVoice._pcs).map(x => x.pc.connectionState)]), await b.evaluate(() => [Watch.voice, PVoice.on, Object.values(PVoice._pcs).map(x => x.pc.connectionState)])]));
    await a.evaluate(() => App.go("friends")); await sleep(1500); ok(!(await has(b, ".watch-pill")), "du gehst: der Hinweis bei Mila verschwindet");
    ok(await a.evaluate(() => !Watch.voice && !PVoice.on), "und der Sprachchat ist bei dir wieder aus");
    await clean([a, b], "Zuschauen");
  },

  /* ---------- household: bin plan from the address, whose turn, "can't" passes it on, tick box on the start page ---------- */
  async haus(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila"), tick = () => a.evaluate(() => ChessSite.sb.rpc("home_tick")), tasks = q => L.table("home_tasks", q || "");
    await a.evaluate(() => App.go("home")); await sleep(1200);
    ok(/Haushalt/.test(await txt(a, "#kchaus")), "Startseite: große Kachel „Haushalt“", await txt(a, "#kchaus")); await a.tap("#kchaus"); await sleep(1800);
    const g = (await L.table("home_groups", "owner=eq." + ID.tester))[0]; ok(!!g, "erstes Öffnen legt den Haushalt an"); ok(/allein/.test(await txt(a, ".hs-ov")), "Hinweis: noch allein, Mitbewohner hinzufügen"); await a.shot("haus-leer");
    await a.tap(".hs-ov [data-share]"); await sleep(600); await a.tap(`.kc-frr:has-text("Mila") [data-m]`); await sleep(900); await a.tap(".dsheet [data-dclose], .kc-shop [data-dclose]"); await sleep(1200);
    ok((await L.table("home_members", "group_id=eq." + g.id)).some(m => m.user_id === ID.mila), "Mila wohnt jetzt mit im Haushalt");
    /* the address: town, street, and the dates come in by themselves */
    await a.tap(".hs-ov [data-addr]"); await sleep(900); ok(await a.evaluate(() => document.activeElement && document.activeElement.id === "hsai"), "Adresse: das Feld hat sofort den Cursor (Tastatur geht auf)");
    await a.fill("#hsai", "geibelstr 5 berlin"); await sleep(900); await a.tap('#hsal .hs-ai:has-text("Berlin")'); await sleep(1500);
    ok(/noch kein Abfuhrkalender angebunden/.test(await txt(a, "#hsal")), "eine Adresse ohne angebundenen Kalender (Berlin): klare Auskunft statt Fehler", (await txt(a, "#hsal")).slice(0, 140)); ok((await L.table("home_plan_wishes", "")).some(w => w.city === "Berlin"), "und der Wunsch ist notiert");
    await a.fill("#hsai", "geiglbergstr 2a wang"); await sleep(900); const sug = await txt(a, "#hsal"); ok(/Geiglbergstraße 2a/.test(sug) && /85368 Wang/.test(sug) && /Landkreis Freising/.test(sug), "„geiglbergstr 2a wang“ schlägt die ganze Adresse vor: Straße, Hausnummer, PLZ, Ort", sug.slice(0, 120)); await a.shot("haus-adresse");
    await a.tap('#hsal .hs-ai:has-text("Geiglbergstraße")'); await sleep(2500);
    const g2 = (await L.table("home_groups", "id=eq." + g.id))[0], plan = (await tasks("kind=eq.plan")).sort((x, y) => x.due_at < y.due_at ? -1 : 1);
    ok(g2.ort === "85368 Wang" && g2.strasse === "Geiglbergstraße 2a" && g2.addr && g2.addr.hnr === "2a", "die Adresse ist gespeichert, mit Hausnummer und PLZ", JSON.stringify([g2.ort, g2.strasse])); ok(plan.length === 3 && plan[0].title === "Gelber Sack + Schwarze Tonne" && plan[1].title === "Biotonne + Papiertonne" && plan[2].title === "Restmüll + Wertstofftonne", "drei Abholungen der nächsten 8 Wochen sind eingetragen, Tonnen eines Tages zusammen (die in 90 Tagen noch nicht)", JSON.stringify(plan.map(p => p.title)));
    ok(/Geiglbergstraße 2a, 85368 Wang/.test(await txt(a, "#hsaddr")) && /Abholung morgen/.test(await txt(a, "#hsplan")), "der Müllplan zeigt die Adresse und „Abholung morgen“", (await txt(a, "#hsplan")).slice(0, 160)); await a.shot("haus-plan");
    await a.evaluate(() => Haus.sync()); await sleep(1200); ok((await tasks("kind=eq.plan")).length === 3, "nochmal laden trägt nichts doppelt ein");
    /* the evening before: one person is asked; "can't" passes it on */
    await L.stage("PATCH", "home_tasks", "id=eq." + plan[0].id, {ask_at: new Date(Date.now() - 60000).toISOString()}); /* it is 5 pm on the evening before */
    await tick(); await a.evaluate(() => Haus.load()); await sleep(1500);
    ok(/Du bist dran/.test(await txt(a, ".kc-askc")) && /Schwarze Tonne/.test(await txt(a, ".kc-askc")), "du bekommst die Frage als Karte: „Du bist dran“", (await txt(a, ".kc-askc").catch(() => "")).slice(0, 120)); await a.shot("haus-frage");
    await a.tap(".kc-askc [data-n]"); await sleep(1500); let t1 = (await tasks("id=eq." + plan[0].id))[0]; ok(t1.state === "asked" && t1.asked === ID.mila, "„Kann nicht“: jetzt ist Mila gefragt", JSON.stringify([t1.state, t1.asked]));
    await b.evaluate(() => { App.go("home"); }); await sleep(1200); await b.evaluate(() => Haus.load()); await sleep(1500);
    ok(/Du bist dran/.test(await txt(b, ".kc-askc")), "Mila bekommt die Karte"); await b.tap(".kc-askc [data-y]"); await sleep(1800);
    ok(/Schwarze Tonne/.test(await txt(b, "#hsslot .hs-todo")), "„Mach ich“: die Aufgabe steht als Kästchen oben auf Milas Startseite", JSON.stringify((await tasks("id=eq." + plan[0].id)).map(t => [t.state, t.asked, t.taken_by])) + " " + await b.evaluate(() => JSON.stringify([document.querySelectorAll(".kc-askc").length, Haus.tasks.map(t => [t.state, t.taken_by === Social.me])]))); await b.shot("haus-todo");
    await b.tap("#hsslot .hs-todo"); await sleep(2200); t1 = (await tasks("id=eq." + plan[0].id))[0]; ok(t1.state === "done" && t1.done_by === ID.mila, "ein Tipp hakt ab: erledigt von Mila"); ok(!(await has(b, "#hsslot .hs-todo")), "das Kästchen ist wieder weg");
    const log = await L.table("home_log", "group_id=eq." + g.id); ok(log.some(l => l.user_id === ID.tester && l.what === "pass") && log.some(l => l.user_id === ID.mila && l.what === "done"), "im Protokoll: du hast abgegeben, Mila hat es gemacht");
    /* the others say thank you: a heart to hold down until it is full */
    await a.evaluate(() => Haus.load()); await sleep(1500);
    ok(/Mila hat das erledigt/i.test(await txt(a, ".hs-hov")) && /Herz gedrückt/.test(await txt(a, ".hs-hov")), "du bekommst die Karte mit dem leeren Herz: „Mila hat das erledigt“", (await txt(a, ".hs-hov").catch(() => "")).slice(0, 120)); await a.shot("haus-herz-leer");
    { const r = await a.locator(".hs-heart").boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      await a.mouse.move(x, y); await a.mouse.down(); await sleep(1200); await a.mouse.up(); await sleep(250);
      ok(await has(a, ".hs-hov") && !(await L.table("home_thanks", "")).length && /Nicht loslassen/.test(await txt(a, "#hstx")), "zu früh losgelassen: die Karte bleibt, noch kein Dank gespeichert", await txt(a, "#hstx")); await a.shot("haus-herz-halb");
      await sleep(1300); ok(await a.evaluate(() => +document.querySelector("#hsfill").getAttribute("y") > 90), "das Herz läuft wieder leer", String(await a.evaluate(() => document.querySelector("#hsfill").getAttribute("y"))));
      await a.mouse.down(); await sleep(3300); ok(/Dankeschön, Mila/.test(await txt(a, ".hs-hov")), "drei Sekunden gehalten: das Herz ist voll, „Dankeschön, Mila!“", await txt(a, "#hstx").catch(() => "")); await a.shot("haus-herz-voll"); await a.mouse.up(); await sleep(2200); }
    const th = await L.table("home_thanks", ""); ok(th.length === 1 && th[0].user_id === ID.tester && th[0].task_id === plan[0].id, "der Dank ist gespeichert", JSON.stringify(th)); ok(!(await has(a, ".hs-hov")), "erst jetzt schließt sich die Karte");
    await a.evaluate(() => Haus.load()); await sleep(1200); ok(!(await has(a, ".hs-hov")), "und sie kommt nicht noch einmal");
    /* next time the one who passed is first */
    await a.evaluate(() => Haus.load()); await sleep(800); await a.tap('.hs-ov [data-q="1"]'); await sleep(200); await a.tap("#hsadd"); await sleep(1200); await tick(); await a.evaluate(() => Haus.load()); await sleep(1500);
    const bad = (await tasks("title=eq.Bad putzen"))[0]; ok(bad && bad.state === "asked" && bad.asked === ID.tester && bad.emoji === "🚿", "neue Aufgabe „Bad putzen“: weil du vorher abgegeben hast, bist du jetzt als Erster dran", JSON.stringify(bad && [bad.state, bad.asked]));
    await a.tap(".kc-askc [data-y]"); await sleep(1500); ok(/machst das/.test(await txt(a, "#hsopen")) && /Erledigt/.test(await txt(a, "#hsopen")), "angenommen: in der Liste steht „Du machst das“ mit „Erledigt ✓“", (await txt(a, "#hsopen")).slice(0, 160));
    /* something urgent for everyone, with the first to say yes taking it */
    await a.fill("#hsti", "Küche ist dreckig"); await a.tap('.hs-ov [data-seg="who"] [data-v="all"]'); await a.tap("#hsadd"); await sleep(1200); await tick(); await b.evaluate(() => Haus.load()); await sleep(1500);
    ok(/Wer übernimmt das/.test(await txt(b, ".kc-askc")) && /Küche ist dreckig/.test(await txt(b, ".kc-askc")), "„Alle fragen“: Mila bekommt „Nat Tester fragt: Wer übernimmt das?“", (await txt(b, ".kc-askc").catch(() => "")).slice(0, 120));
    await b.tap(".kc-askc [data-y]"); await sleep(1500); const ku = (await tasks("title=eq.Küche ist dreckig"))[0]; ok(ku.state === "taken" && ku.taken_by === ID.mila && ku.emoji === "🍳", "Mila übernimmt sie");
    await a.evaluate(() => Haus.load()); await sleep(1200); ok(/Mila/.test(await txt(a, "#hsstat")) && /abgegeben/.test(await txt(a, "#hsstat")), "Statistik: wer wie viel gemacht hat, und wer abgegeben hat", (await txt(a, "#hsstat")).slice(0, 160)); await a.shot("haus-voll");
    /* housemates who aren't friends with each other still see each other's names (not "Player") */
    await L.stage("POST", "home_members", "", {group_id: g.id, user_id: ID.jonas}); await b.evaluate(() => Haus.load()); await sleep(1200); await b.evaluate(() => Haus.open()); await sleep(1800);
    const who = await txt(b, "#hsmem"); ok(!/Player|Mitbewohner<|Freund\b/.test(who) && await b.evaluate(id => Haus.nm(id) !== "Player" && Haus.nm(id) !== "Mitbewohner" && Haus.nm(id).length > 1, ID.jonas), "Mila sieht den Namen eines Mitbewohners, mit dem sie nicht befreundet ist", who.slice(0, 160) + " | " + await b.evaluate(id => Haus.nm(id), ID.jonas));
    await clean([a, b], "Haushalt");
  },

  /* ---------- the forgiving search (Wunsch von Nathan): typos, other spelling, other word order, and by meaning; what you ate before comes first ---------- */
  async suche(browser){
    const d3 = new Date(Date.now() - 3 * 864e5), day = d3.getFullYear() + "-" + String(d3.getMonth() + 1).padStart(2, "0") + "-" + String(d3.getDate()).padStart(2, "0"), code = "4063367101045";
    const trio = {name: "Buntes Frucht-Trio (Danone)", amount: "125 g", kcal: 120, carbs: 17, protein: 4, fat: 3.6, code, g: 125, per: {n: "Buntes Frucht-Trio", b: "Danone", k: 96, c: 13.6, pr: 3.2, f: 2.9, s: 125, pk: 500, img: null, ss: "125 g", fi: 0, su: 12, sf: 1.9, sa: .1, ns: "", hd: 1}};
    for (const hh of [0, 5]) await L.stage("POST", "kcal_meals", "", {user_id: ID.tester, day, ts: new Date(d3.getTime() + hh * 36e5).toISOString(), title: "Buntes Frucht-Trio", emoji: "📦", source: "barcode", kcal: 120, carbs: 17, protein: 4, fat: 3.6, code, items: [trio]});
    const page = await L.open(browser, "tester"); await page.waitForFunction(c => window.Kcal && Kcal.meals && Kcal.meals.some(m => m.code === c), code, {timeout: 10000}).catch(() => {});
    const search = async (text, want) => { await page.tap("#main [data-kc-find]"); await sleep(400); await page.keyboard.type(text, {delay: 15});
      await page.waitForFunction(w => { const o = document.querySelector("#kcsr"); return o && !o.classList.contains("busy") && new RegExp(w).test(o.innerText); }, want, {timeout: 7000}).catch(() => {}); await sleep(250); return txt(page, "#kcsr"); };
    const shut = async () => { if (await has(page, "#kcsx")){ await page.tap("#kcsx"); await sleep(400); } };
    const e0 = global.__embeds || 0;
    /* products that the new search of Open Food Facts does not find the way they were typed (Wolf, Idee 85872525: "Lidl Croissant Schoko Nougat") */
    { const food = async q => (await (await fetch(L.BASE + "/api/food?debug=1&q=" + encodeURIComponent(q))).json());
      let j = await food("Lidl Croissant Schoko Nougat"), f = (j.items || [])[0] || {};
      ok(/Schoko-Nougat/.test(f.name || "") && f.brand === "Lidl" && f.k === 428 && f.serving === 80, "„Lidl Croissant Schoko Nougat“: das Lidl-Croissant steht ganz oben (aus der zweiten Suche, „Lidl“ muss nicht im Namen stehen)", JSON.stringify(j).slice(0, 300));
      ok((j.items || []).some(x => x.name === "Schokocroissant"), "… darunter weitere Croissants, die nur einen Teil der Wörter haben", JSON.stringify((j.items || []).map(x => x.name)));
      j = await food("Schoko Croissant"); ok((j.items || []).length >= 2 && /Schokocroissant|Schoko-Nougat/.test(j.items[0].name) && j.items.every(x => x.name !== "Mini croissants" || x !== j.items[0]), "„Schoko Croissant“ findet „Schokocroissant“ (zusammengeschrieben) und das Lidl-Croissant statt nichts", JSON.stringify((j.items || []).map(x => x.name)));
      { const g = (j.items || []).find(x => x.name === "Schoko-Croissant"); ok(g && g.k === 433 && g.serving === 90 && j.items.indexOf(g) < 3, "ein Treffer ohne Nährwerte (so antwortet die neue Suche meistens) wird nicht verworfen: die Werte werden über den Barcode nachgelesen, er steht bei den ersten", JSON.stringify((j.items || []).slice(0, 3))); }
      j = await food("Croissant"); ok((j.items || []).length >= 2 && j.items[0].name !== "Mini croissants", "„Croissant“: Produkte aus Deutschland stehen vor dem amerikanischen", JSON.stringify((j.items || []).map(x => x.name)));
      j = await (await fetch(L.BASE + "/api/food?q=Bananen")).json(); ok((j.items || []).some(x => x.name === "Bananen") && !("asked" in j), "die Suche findet weiter, was sie vorher fand (Bananen)", JSON.stringify(j).slice(0, 200)); }
    let t = await search("Fruchtrio", "Schon gegessen"); await page.shot("suche-fruchtrio");
    ok(/^Schon gegessen/.test(t) && /Buntes Frucht-Trio/.test(t) && /2× gegessen/.test(t), "„Fruchtrio“ (falsch geschrieben) findet das „Buntes Frucht-Trio“ ganz oben unter „Schon gegessen“ (2× gegessen)", t.slice(0, 160));
    /* taking it from there works like any product: its own portion, its own values */
    const n0 = (await L.table("kcal_meals", "user_id=eq." + ID.tester)).length;
    await page.tap('#kcsr .kc-sres:has-text("Buntes Frucht-Trio")'); await sleep(500); await page.tap(".kc-sov [data-add]"); await sleep(1100);
    const m = (await L.table("kcal_meals", "user_id=eq." + ID.tester + "&order=created_at.desc&limit=1"))[0] || {};
    ok((await L.table("kcal_meals", "user_id=eq." + ID.tester)).length === n0 + 1 && m.code === code && m.kcal === 120 && m.source === "search", "angetippt und hinzugefügt: 125 g Frucht-Trio = 120 kcal, mit Barcode", JSON.stringify([m.title, m.kcal, m.code, m.source]));
    await clean(page, "Suche mit Tippfehler");
    t = await search("trio frucht", "Schon gegessen"); ok(/Schon gegessen[\s\S]*Buntes Frucht-Trio/.test(t), "andere Reihenfolge („trio frucht“) findet es auch", t.slice(0, 120)); await shut();
    t = await search("Fruchtjoghurt", "Passt vielleicht"); await page.shot("suche-fruchtjoghurt");
    ok(/Passt vielleicht[\s\S]*Buntes Frucht-Trio/.test(t), "„Fruchtjoghurt“: kein Wort gleich, trotzdem schlägt die Bedeutungs-Suche das Frucht-Trio vor", t.slice(0, 200));
    ok((global.__embeds || 0) > e0, "dafür wurde das Embedding-Modell gefragt");
    ok(!/Passt vielleicht[\s\S]*Haferflocken/.test(t), "Unpassendes (Haferflocken) steht nicht bei „Passt vielleicht“", t.slice(0, 200)); await shut();
    t = await search("Hafrflocken", "Haferflocken[\\s\\S]*pro 100 g|pro 100 g[\\s\\S]*Haferflocken"); ok(/Haferflocken/.test(t), "„Hafrflocken“ (Tippfehler) findet die Haferflocken", t.slice(0, 160)); await shut();
    /* nothing typed: what you eat often */
    await page.tap("#main [data-kc-find]"); await sleep(600); t = await txt(page, "#kcsr"); ok(/Buntes Frucht-Trio/.test(t), "leeres Suchfeld: zuletzt Gesuchtes und oft Gegessenes stehen schon da", t.slice(0, 160)); await shut();
    /* the free AI tier: no embedding model allowed; the language model picks instead, and a misspelt "Fruchtyogurt" still finds the Frucht-Trio */
    process.env.FAKE_EMBED_DOWN = "1"; const l0 = global.__findLLM || 0; t = await search("Fruchtyogurt", "Passt vielleicht|Am ehesten"); delete process.env.FAKE_EMBED_DOWN;
    ok(/Frucht-Trio/.test(t) && (global.__findLLM || 0) > l0, "kein Embedding-Modell erlaubt (kostenloser Tarif): die KI wählt, „Fruchtyogurt“ schlägt das Frucht-Trio vor", t.slice(0, 200)); await page.shot("suche-fruchtyogurt"); await shut();
    /* nothing at all fits: still the closest ones, never an empty list */
    t = await search("Xylophonbrei", "Am ehesten|Nichts"); ok(/Am ehesten/.test(t) && /pro 100 g/.test(t), "auch bei Unsinn steht nie „nichts“ da, sondern was am nächsten kommt", t.slice(0, 160)); await shut();
    /* the model is down: the forgiving search still works */
    process.env.FAKE_AI_DOWN = "1"; t = await search("Fruchtrio", "Schon gegessen"); delete process.env.FAKE_AI_DOWN;
    ok(/Schon gegessen[\s\S]*Buntes Frucht-Trio/.test(t), "ohne KI findet die Suche Bekanntes trotzdem", t.slice(0, 120)); await shut();
    /* just write it into the search field (Idee von Adri): the typed text is a row of its own, a tap lets the AI work it out.
       A single word leaves the results first, a whole sentence puts the row on top */
    { const where = () => page.evaluate(() => { const c = document.querySelector("#kccalc"), o = document.querySelector("#kcsr"); return !c || c.hidden ? "weg" : c.nextElementSibling === o ? "oben" : c.previousElementSibling === o ? "unten" : "?"; });
      await page.tap("#main [data-kc-find]"); await sleep(500); ok(await where() === "weg", "leeres Suchfeld: keine „ausrechnen“-Zeile", await where());
      await page.keyboard.type("eier", {delay: 15}); await sleep(700); ok(await where() === "unten" && /ausrechnen lassen\s*„eier“/.test(await txt(page, "#kccalc")), "ein Wort getippt: Treffer zuerst, „Einfach ausrechnen lassen“ steht darunter", await where() + " " + await txt(page, "#kccalc"));
      await shut(); await page.tap("#main [data-kc-find]"); await sleep(500);
      /* the time that was said (Feedback von Adri): "gestern Abend 21 Uhr" lands yesterday at 21:00, not 24 hours back */
      await page.keyboard.type("gestern abend um 21 uhr ein nutellabrot", {delay: 10}); await sleep(600); await page.shot("suche-einfach-schreiben");
      ok(await where() === "oben", "ganzer Satz getippt: „Einfach ausrechnen lassen“ steht ganz oben", await where());
      const n0 = (await meals("tester")).length; await page.tap("#kccalc"); await page.waitForSelector(".dsheet [data-commit]", {timeout: 8000}).catch(() => {});
      await sleep(400); ok(!(await has(page, ".kc-sov")) && /Nutella/.test(await txt(page, ".dsheet")) && /228 kcal/.test(await txt(page, ".dsheet")), "Antippen rechnet den getippten Satz aus (ohne Sprechen, ohne extra Knopf)", (await txt(page, ".dsheet")).slice(0, 140));
      await page.tap(".dsheet [data-commit]"); await sleep(1300); const m = (await meals("tester", "&limit=1"))[0] || {};
      const B = d => new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).format(d).replace(",", "");
      const want = B(new Date(Date.now() - 864e5)).slice(0, 10) + " 21:0", got = B(new Date(m.ts || 0));
      ok((await meals("tester")).length === n0 + 1 && m.source === "voice" && /nutellabrot/.test(m.said || ""), "eingetragen mit dem getippten Satz", JSON.stringify([m.title, m.source, m.said]));
      ok(got.startsWith(want), "„gestern Abend um 21 Uhr“ steht bei gestern 21:00 Uhr (nicht bei gestern um die jetzige Uhrzeit)", got + " statt " + want + "x"); }
    await clean(page, "Suche nach Bedeutung"); await page.context().close();
  },

  /* ---------- the friends page: the friends that matter most first (Wunsch von Nathan) ---------- */
  async freunde(browser){
    const order = async page => { await page.evaluate(() => App.go("friends")); await page.waitForSelector(".fr-list .li", {timeout: 8000}).catch(() => {}); await sleep(1200);
      return page.evaluate(() => [...document.querySelectorAll(".fr-list .li .t")].map(x => x.innerText.replace(/\(.*\)/, "").trim())); };
    let page = await L.open(browser, "tester"), o = await order(page);
    ok(o[0] === "Mila" && o.includes("Jonas"), "ungelesene Nachricht von Mila: Mila steht oben", JSON.stringify(o)); await page.context().close();
    /* Mila's messages read; with Jonas written just now: Jonas comes first, even though Mila is online */
    await L.stage("PATCH", "chess_messages", "to_id=eq." + ID.tester, {read_at: new Date().toISOString()});
    for (let i = 0; i < 3; i++) await L.stage("POST", "chess_messages", "", {from_id: ID.tester, to_id: ID.jonas, body: "Hey Jonas " + i, created_at: new Date(Date.now() - (3 - i) * 60000).toISOString(), read_at: null});
    page = await L.open(browser, "tester"); o = await order(page); await page.shot("freunde-reihenfolge");
    ok(o[0] === "Jonas", "zuletzt mit Jonas geschrieben: Jonas steht oben", JSON.stringify(o));
    await clean(page, "Freunde-Reihenfolge"); await page.context().close();
  },

  /* ---------- Song raten (Wunsch von Nathan): played together only. A tap on the game opens the lobby right away; the song
     lists (fair wrong answers, how well known, Jahrgang) are checked here, the game itself in songon ---------- */
  async song(browser){
    const page = await L.open(browser, "tester");
    const shares = await page.evaluate(() => JSON.parse(JSON.stringify(PG._song.LVL)));
    await page.tap('#tabbar [data-t="games"]'); await page.waitForSelector(".sgl", {timeout: 6000}).catch(() => {}); await sleep(600);
    ok(await page.evaluate(() => App.route === "lobby" && PNet.P && PNet.P.isHost && PNet.P.game === "song") && /Spielen/.test(await txt(page, '#tabbar [data-t="games"]')), "der Tab „Spielen“ ist gleich die Lobby, neu mit Song raten");
    await page.tap('.sgl [data-x="game"]'); await sleep(500); const order = await page.$$eval(".dsheet [data-gm]", x => x.map(y => y.dataset.gm));
    ok(order[0] === "song" && order.includes("chess") && order.includes("imposter") && order.includes("heads"), "Spiel wählen: Song raten zuerst, dazu Schach, Partyspiele und Spiele für ein Handy", order.join(", "));
    await page.evaluate(() => document.querySelectorAll(".dsheet").forEach(e => e.remove()));
    const code = await page.evaluate(() => PNet.P.code);
    await page.evaluate(() => App.go("home")); await sleep(500); await page.tap('#tabbar [data-t="games"]'); await sleep(900);
    ok(await page.evaluate(c => App.route === "lobby" && PNet.P && PNet.P.code !== c && PNet.P.game === "song", code), "allein und niemanden eingeladen: woanders hin schließt die Lobby, der Tab macht eine neue mit demselben Spiel");
    await page.tap(".sgl-inv"); await sleep(500); await page.evaluate(() => document.querySelectorAll(".dsheet").forEach(e => e.remove())); const code2 = await page.evaluate(() => PNet.P.code);
    await page.evaluate(() => App.go("home")); await sleep(500); ok(await has(page, ".pg-pill"), "nach „Einladen“ bleibt die Lobby, unten „Zurück zur Lobby“"); await page.tap('#tabbar [data-t="games"]'); await sleep(900);
    ok(await page.evaluate(c => App.route === "lobby" && PNet.P && PNet.P.code === c, code2), "der Tab führt zurück in dieselbe Lobby");
    await page.evaluate(() => { PNet.leave(true); PG.st.last = "song"; App.go("party", {g: "song"}); }); await sleep(900);
    ok(await page.evaluate(() => App.route === "lobby" && PNet.P && PNet.P.game === "song"), "auch der alte Weg (Song raten an einem Handy) führt in die Lobby");
    await page.evaluate(() => { PNet.leave(true); App.go("home"); }); await sleep(400);
    /* the wrong answers: never a song that is still to come, never shown first and played later; the song's language */
    const fair = await page.evaluate(async () => { const {Pool, langOf} = PG._song, P = Pool.make({genre: "own", own: "Queen, Nena, a-ha"}); P.used.clear(); await P.fill(6); const bad = [], shown = new Set(), n = P.songs.length, was = [], pos = [0, 0, 0, 0];
      for (let i = 0; i < n; i++){ const s = P.next(); if (!s) break; const N = x => x.toLowerCase().replace(/\s*\(.*\)$/, "");
        if (shown.has(N(s.title))) bad.push("schon als falsch gezeigt: " + s.title);
        const o = P.opts(s, "title", 4) || []; o.forEach(x => { if (P.songs.some(c => N(c.title) === N(x))) bad.push("kommt noch: " + x); if (was.includes(N(x))) bad.push("war schon dran: " + x); if (N(x) !== N(s.title)) shown.add(N(x)); });
        for (let k = 0; k < 400; k++){ const o2 = P.opts(s, "title", 4) || []; if (o2.some(x => was.includes(N(x)))) bad.push("war schon dran: " + s.title); const at = o2.findIndex(x => N(x) === N(s.title)); if (at >= 0) pos[at]++; }
        was.push(N(s.title)); }
      return {n, bad: [...new Set(bad)], pos, de: [langOf("Ich will nur, dass du weißt"), langOf("Bierkönig", "party"), langOf("Take On Me"), langOf("Don't Stop Me Now")]}; });
    ok(fair.n >= 4 && !fair.bad.length, "falsche Antworten: nie ein Song, der noch kommt, nie einer, der schon dran war, und kein Song kommt, der schon als falsch dastand", JSON.stringify(fair));
    { const sum = fair.pos.reduce((a, b) => a + b, 0); ok(sum > 800 && fair.pos.every(c => c > sum * .19 && c < sum * .31), "die richtige Antwort steht an jeder der 4 Stellen etwa gleich oft (zufällig)", JSON.stringify(fair.pos)); }
    ok(fair.de.join() === "de,de,en,en", "Sprache erkannt (deutsch / englisch), damit die falschen Titel zur Sprache passen", JSON.stringify(fair.de));
    /* how well known: Mainstream are mostly the radio hits everyone knows, Groupie mostly an artist's deep cuts */
    /* (the shares are random; here once only radio hits, once only deep cuts, to see where each comes from) */
    const lv = await page.evaluate(async () => { const {Pool, LVL} = PG._song, keep = JSON.stringify(LVL); LVL.main = [1, 0, 0]; LVL.fan = [0, 0, 1];
      const P1 = Pool.make({genre: "y80", lvl: "main"}); P1.used.clear(); await P1.fill(4); const P2 = Pool.make({genre: "own", own: "Queen", lvl: "fan"}); P2.used.clear(); await P2.fill(2);
      Object.assign(LVL, JSON.parse(keep)); return {main: P1.songs.map(x => x.tier + ":" + x.title), fan: P2.songs.map(x => x.tier + ":" + x.title)}; });
    ok(lv.main.length >= 2 && lv.main.some(x => /^hit:(Take On Me|99 Luftballons|Radio Ga Ga|Another One Bites the Dust|Under Pressure|Irgendwie)/.test(x)), "Radio-Hits: kommen aus der Liste der Songs, die jeder kennt (80er: " + lv.main.join(", ") + ")", JSON.stringify(lv.main));
    ok(lv.fan.length >= 1 && lv.fan.every(x => x.startsWith("fan:")), "Groupie mit nur Queen: Album-Songs für Kenner (" + lv.fan.join(", ") + ")", JSON.stringify(lv.fan));
    ok(shares.main[0] >= .8 && shares.main[2] > 0 && shares.mid[0] < shares.main[0] && shares.fan[2] >= .5, "Mainstream vor allem Hits (mit ein paar Kenner-Songs), Medium gemischt, Groupie vor allem Kenner-Songs", JSON.stringify(shares));
    /* Jahrgang (Nathan): the songs someone grew up with: the hits of their childhood and teens, and songs everybody heard later (YouTube memes) */
    const jg = await page.evaluate(async () => { const {jgList, jgWin, Pool, LVL} = PG._song, L01 = jgList(2001), keep = JSON.stringify(LVL); LVL.main = [1, 0, 0];
      const J0 = window.SONG_JG, n75 = jgList(1975).length;
      /* the test catalog knows only a few songs: a small list, with one song from before (Bohemian Rhapsody, 1975) that must not come */
      window.SONG_JG = {y: {1975: "Bohemian Rhapsody|Queen", 1980: "Another One Bites the Dust|Queen", 1983: "99 Luftballons|Nena", 1984: "Radio Ga Ga|Queen", 1985: "Take On Me|a-ha"}, late: ""};
      const P = Pool.make({genre: "jg", jg: 1975, lvl: "main"}); P.used.clear(); await P.fill(4); Object.assign(LVL, JSON.parse(keep)); window.SONG_JG = J0;
      return {n: L01.length, win: jgWin(2001), sand: L01.some(x => x.t === "Sandstorm"), old: L01.filter(x => +x.y < 2005 && !["Sandstorm", "Never Gonna Give You Up", "All Star", "Africa", "What Is Love", "Dragostea Din Tei", "Ievan Polkka", "Caramelldansen", "Seven Nation Army", "Kernkraft 400", "Freed from Desire", "Cotton Eye Joe", "Mambo No. 5 (A Little Bit of...)", "Narcotic", "Running Up That Hill (A Deal with God)", "Dreams", "Rasputin", "Mr. Blue Sky", "Hooked on a Feeling", "Blue (Da Ba Dee)", "Barbie Girl", "Pokémon Theme", "Can We Fix It?", "The Ketchup Song (Aserejé)", "Cha Cha Slide", "Teletubbies Say \"Eh-Oh!\"", "Hakuna Matata", "Macarena", "Lemon Tree", "Smells Like Teen Spirit", "Axel F", "Schnappi, das kleine Krokodil", "Ich bin dein Gummibär", "Gummy Bear Song"].includes(x.t)).map(x => x.t),
        n75, songs: P.songs.map(x => x.title + " " + x.year + " " + x.g) }; });
    ok(jg.n >= 250 && jg.win[0] === 2005 && jg.win[1] === 2022 && jg.sand && !jg.old.length, "Jahrgang 2001: " + jg.n + " Songs aus 2005–2022, dazu Sandstorm & Co. (YouTube), nichts, was davor nur damals lief", JSON.stringify(jg).slice(0, 300));
    ok(jg.n75 >= 200 && jg.songs.length >= 2 && jg.songs.every(x => / jg$/.test(x) && /19(79|8\d|9[0-6])/.test(x) && !/Bohemian/.test(x)), "Jahrgang 1975: die Songs kommen aus 1979–1996, mit ihrem Jahr (" + jg.songs.join(", ") + ")", JSON.stringify(jg.songs));
    /* Buzzer (Nathan: fair): whose right answer reaches the host first doesn't decide – whoever was faster on their own phone does */
    const bz = await page.evaluate(async () => { const O = PG.online.song, now = Date.now(), cur = {title: "Song A", artist: "X", year: 2000, url: "", g: "pop"};
      const Gm = {ids: ["h", "g"], host: "h", s: {phase: "play", cfg: {mode: "fast", what: "title", ans: "pick", clip: 10, rounds: 5}, kind: "pick", n: 1, cur, opts: ["Song A", "Song B", "Song C", "Song D"],
        ans: {}, more: {}, rdy: {}, pts: {}, log: [], st: [{at: now - 3000, len: 10, from: 0}], t0: now - 3000, until: now + 20000, win: null}};
      O.act(Gm, "h", {a: "pick", v: 0, ms: 2500}, null); const p1 = Gm.s.phase;
      O.act(Gm, "g", {a: "pick", v: 0, ms: 1900}, null); const p2 = Gm.s.phase, w = Gm.s.win;
      return {p1, p2, w, gain: Gm.s.gain}; });
    ok(bz.p1 === "play" && bz.w === "g" && bz.p2 === "rev" && bz.gain.g === 3 && !bz.gain.h, "Blitzrunde: wer auf seinem Handy schneller war (1,9 s), holt den Song – auch wenn seine Antwort später ankommt", JSON.stringify(bz));
    await clean(page, "Song raten"); await page.context().close();
  },

  /* ---------- Song raten online: two phones, a lobby, voice chat button, the same song on both, answers, points ---------- */
  async songquelle(browser){
    const page = await L.open(browser, "tester"); await sleep(800);
    const exp = s => Math.floor(Date.now() / 1000) + s, dz = (id, t, a, e) => ({trackId: "dz" + id, trackName: t, artistName: a, previewUrl: `https://cdnt-preview.dzcdn.net/api/1/1/${id}.mp3?hdnea=exp=${e}~acl=x`, artworkUrl100: "https://e-cdns-images.dzcdn.net/images/cover/" + id + "/250x250.jpg", rank: 1000 - id, src: "dz"});
    const asked = [];
    await page.route(/\/api\/songs\?/, r => { const u = new URL(r.request().url()); asked.push(u.search);
      if (u.searchParams.get("pl") === "disney") return r.fulfill({status: 200, contentType: "application/json", body: JSON.stringify({results: [dz(1, "Hakuna Matata", "Nathan Lane", exp(900)), dz(2, "Under the Sea", "Samuel E. Wright", exp(900)), dz(3, "Circle of Life", "Carmen Twillie", exp(900)), dz(4, "Old Song", "Old Artist", exp(30))]})});
      if (/let it/i.test(u.searchParams.get("term") || "")) return r.fulfill({status: 200, contentType: "application/json", body: JSON.stringify({results: [dz(9, "Let It Go", "Idina Menzel", exp(900))], src: "dz"})});
      return r.fulfill({status: 200, contentType: "application/json", body: JSON.stringify({results: []})}); });
    const cats = await page.evaluate(() => Object.keys(PG._song.G));
    ok(["disney", "musical", "series", "kids", "esc", "apres", "boy", "summer", "tiktok", "onehit", "ballad", "ndw"].every(k => cats.includes(k)), "neue Kategorien: Disney, Musicals, Serien, Kinderlieder, Eurovision, Après-Ski, Boybands, Sommerhits, TikTok, One-Hit-Wonder, Balladen, NDW", cats.join(" "));
    const nh = await page.evaluate(() => Object.fromEntries(Object.entries(PG._song.HITS).map(([k, v]) => [k, v.split(";").length])));
    ok(cats.includes("groove") && nh.groove >= 250, "Kategorie Smooth Groove mit Hunderten Songs (" + nh.groove + ")");
    ok(Object.values(nh).every(n => n >= 20) && Object.values(nh).reduce((a, b) => a + b, 0) >= 1150, "jede Kategorie mit Hit-Liste hat mindestens 20 bekannte Songs, zusammen " + Object.values(nh).reduce((a, b) => a + b, 0), JSON.stringify(nh));
    /* Disney: the radio hits aren't in this test's catalog, so the songs come from the category's playlists (api/songs?pl=disney) */
    const r = await page.evaluate(async () => { const P = PG._song.Pool.make({genre: "disney", lvl: "main"}); P.used.clear(); await P.fill(3); return P.songs.map(s => ({t: s.title, u: s.url, g: s.g})); });
    ok(r.length >= 3 && r.filter(x => /dzcdn\.net/.test(x.u)).length >= 2 && r.every(x => x.g === "disney") && !r.some(x => x.t === "Old Song") && asked.some(q => /pl=disney/.test(q)), "Disney: die Songs kommen aus den großen Playlists (Deezer) und von den Künstlern, ein Song mit bald ablaufendem Link fliegt raus", JSON.stringify(r));
    /* the titles in the ranking */
    const tags = await page.evaluate(() => [PG._song.Rank.tags({genres: {y60: [8, 10], rock: [2, 4]}, avg_ms: 2500, right_n: 10, heard: 14}), PG._song.Rank.tags({genres: {musical: [13, 15]}, best_ms: 700, right_n: 13, heard: 15}), PG._song.secs(540), PG._song.secs(12400)]);
    ok(/Oldie-Scanner/.test(tags[0].join()) && /Blitzmerker/.test(tags[0].join()) && /Musical-Experte/.test(tags[1].join()) && /Sekundenschnell/.test(tags[1].join()) && /Treffsicher/.test(tags[1].join()), "Rangliste: Titel wie „Oldie-Scanner“, „Musical-Experte“, „Blitzmerker“, „Treffsicher“", JSON.stringify(tags));
    ok(tags[2] === "0,5 s" && tags[3] === "12 s", "Zeiten: „0,5 s“, „12 s“", JSON.stringify(tags.slice(2)));
    /* the start screen shows the ranking */
    await page.evaluate(() => PG.openLobby("song")); await page.waitForSelector(".sgl", {timeout: 6000}).catch(() => {}); await sleep(500);
    await page.tap('.sgl [data-x="music"]'); await sleep(500);
    ok(/Rangliste/.test(await txt(page, ".sgl-hd")) && /Disney/.test(await txt(page, ".dsheet")) && /Musicals/.test(await txt(page, ".dsheet")), "Song raten: Lobby mit Rangliste, Disney und Musicals bei der Musik", (await txt(page, ".dsheet")).slice(0, 300));
    await page.shot("song-start-rangliste"); await page.evaluate(() => { PNet.leave(true); App.go("home"); });
    await page.close();
  },
  async songon(browser){
    const fakeAS = () => { Object.defineProperty(navigator, "audioSession", {value: {_t: "auto", get type(){ return this._t; }, set type(v){ this._t = v; }}, configurable: true}); };
    const a = await L.open(browser, "tester", {before: fakeAS}); let b = await L.open(browser, "mila", {before: fakeAS}); const heard = {a: [], b: []};
    const listen = (pg, k) => pg.on("request", r => { const m = /audio-ssl\.itunes\.apple\.com\/fake\/([^?]+)\.m4a/.exec(r.url()); if (m && heard[k][heard[k].length - 1] !== decodeURIComponent(m[1])) heard[k].push(decodeURIComponent(m[1])); });
    listen(a, "a"); listen(b, "b");
    /* what the fake catalog knows about a song: its artist and year ("Michael Jackson Hit 3": 2015) */
    const info = t => { for (const [ar, L2] of Object.entries(L.SONGS)) for (const [tt, y] of L2) if (tt === t) return {a: ar, y: +y}; const m = /^(.*) Hit \d$/.exec(t); return {a: m ? m[1] : "", y: 2015}; };
    const bareT = t => t.replace(/\s*\(.*\)$/, ""), cur = () => heard.a[heard.a.length - 1] || "", esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const audio = pg => pg.evaluate(() => ({on: !PG.songSA.au.paused, t: PG.songSA.au.currentTime}));
    /* the lobby has no scrolling (Nathan): it ends above the tab bar and the page doesn't scroll */
    const fits = pg => pg.evaluate(() => { const r = document.querySelector(".sgl").getBoundingClientRect(), tab = document.querySelector(".tabbar"), lim = tab && tab.getBoundingClientRect().height ? tab.getBoundingClientRect().top : innerHeight;
      return {b: Math.round(r.bottom), lim: Math.round(lim), scroll: document.scrollingElement.scrollHeight - innerHeight}; });
    const fitOk = f => f.b <= f.lim && f.scroll <= 1;
    /* everyone taps "Ready", then the host starts (nobody is skipped) */
    const go = async () => { await closeSheets(a); await closeSheets(b);
      if (!(await b.evaluate(() => !!(PNet.P.myLob && PNet.P.myLob.rdy)))) await b.tap('.sgl [data-x="rdy"]');
      await a.waitForSelector('.sgl [data-x="go"]:not([disabled])', {timeout: 6000}).catch(() => {}); await a.tap('.sgl [data-x="go"]'); };
    const toLobby = async () => { await a.tap('[data-x="lobby"]').catch(() => {}); await sleep(300); if (await has(a, '[data-x="lobby"]')) await a.tap('[data-x="lobby"]').catch(() => {});
      await a.waitForSelector(".sgl", {timeout: 6000}).catch(() => {}); await b.waitForSelector(".sgl", {timeout: 6000}).catch(() => {}); await sleep(600); };
    const startAndPlay = async (sel) => { await go(); await a.waitForSelector(sel, {timeout: 12000}).catch(() => {}); await b.waitForSelector(sel, {timeout: 12000}).catch(() => {}); await sleep(2400); };
    await a.evaluate(() => { const L2 = PG._song.LVL; L2.main = [.8, .2, 0]; L2.mid = [.6, .4, 0]; L2.fan = [.2, .8, 0]; App.go("home"); }); await sleep(600);
    await a.tap('#tabbar [data-t="games"]'); await sleep(1500);
    ok(await a.evaluate(() => App.route === "lobby" && PNet.P && PNet.P.isHost && PNet.P.game === "song"), "der Tab „Spielen“ öffnet die Lobby mit Song raten");
    /* the lobby (Nathan): one screen without scrolling, the settings as tiles, inviting right there */
    let lob = await txt(a, "#main"); await a.shot("songon-lobby-allein");
    ok(await has(a, ".sgl") && !(await has(a, '[data-g="werwolf"]')) && /Spielmodus/i.test(lob) && /Party/.test(lob) && /Musik/i.test(lob) && /Rangliste/.test(lob), "eigene Song-Lobby: Spieler, Spielmodus, Musik, Rangliste – keine Liste aller Partyspiele", lob.slice(0, 300));
    ok(/Freunde einladen/.test(await txt(a, ".sgl-foot")) && await has(a, ".sgl-inv"), "allein in der Lobby: der große Knopf lädt ein, dazu die Kachel „Einladen“", await txt(a, ".sgl-foot"));
    let f = await fits(a); ok(fitOk(f), `die Lobby passt auf einen Bildschirm, kein Scrollen (unterer Rand ${f.b} px, Platz bis ${f.lim} px)`, JSON.stringify(f));
    /* inviting: one card with friends (one tap), link and QR code */
    await a.tap(".sgl-inv"); await sleep(900); const inv = await txt(a, ".dsheet"); await a.shot("songon-einladen");
    ok(/Einladen/.test(inv) && /Mila/.test(inv) && /Jonas/.test(inv) && /Link teilen/.test(inv) && await has(a, ".dsheet .pg-qr svg"), "„Einladen“: Freunde mit einem Tipp, Link teilen, QR-Code und Code in einer Karte", inv.slice(0, 200));
    await closeSheets(a);
    /* the game modes: a tap on the tile opens them all as cards, on one screen */
    await a.tap('.sgl [data-x="mode"]'); await sleep(600); lob = await txt(a, ".dsheet"); await a.shot("songon-modi");
    ok([/Party/, /Profi/, /Immer länger/, /Blitzrunde/, /Zeitstrahl/, /Musik-Bingo/, /Wessen Song/, /Jahr raten/, /Eigene Regeln/].every(re => re.test(lob)), "Spielmodus: alle Modi als Karten (Party, Profi, Immer länger, Blitzrunde, Zeitstrahl, Musik-Bingo, Wessen Song?, Jahr raten, Eigene Regeln)", lob.slice(0, 300));
    ok(await a.evaluate(() => { const c = document.querySelector(".dsheet .dcard"); return c.scrollHeight <= c.clientHeight + 2; }), "alle Spielmodi passen ohne Scrollen auf den Bildschirm");
    await a.tap('.dsheet [data-pk="custom"]'); await sleep(500); lob = await txt(a, ".dsheet");
    ok([/4 zur Auswahl/, /6 zur Auswahl/, /Song-Bibliothek/, /Ganzer Song/, /Immer länger 1→10 s/, /Wer zuerst richtig hat/, /Als Spielmodus speichern/i].every(re => re.test(lob)), "„Eigene Regeln“: alle Einstellungen und „Als Spielmodus speichern“", lob.slice(0, 300));
    await a.tap('.dsheet [data-rk="what"][data-rv="both"]'); await sleep(250); await a.tap('.dsheet [data-rk="ans"][data-rv="type"]'); await sleep(250); await a.tap('.dsheet [data-rk="clip"][data-rv="10"]'); await sleep(250);
    await a.locator(".dsheet [data-sv] input").fill("Testrunde"); await a.locator(".dsheet [data-sv] button").tap(); await sleep(700);
    ok(await a.evaluate(() => PNet.P.opts.pkg === "c:Testrunde" && PNet.P.opts.what === "both" && PNet.P.opts.ans === "type") && /Testrunde/.test(await txt(a, '.sgl [data-x="mode"]')), "eigene Regeln gespeichert: „⭐ Testrunde“ ist jetzt der Spielmodus", await txt(a, '.sgl [data-x="mode"]'));
    await a.tap('.sgl [data-x="mode"]'); await sleep(500); ok(await has(a, '.dsheet [data-pk="c:Testrunde"].on') && /Ändern/.test(await txt(a, ".dsheet")), "„⭐ Testrunde“ steht bei den Spielmodi, mit Ändern und Löschen");
    await a.tap('.dsheet [data-pk="party"]'); await sleep(400);
    /* music: everyone wishes, or one category for all, or own artists */
    await a.tap('.sgl [data-x="music"]'); await sleep(500); await a.shot("songon-musik");
    ok(/Jeder wünscht sich was/.test(await txt(a, ".dsheet")) && await has(a, '.dsheet [data-gn="kpop"]') && await has(a, '.dsheet [data-gn="groove"]') && await has(a, '.dsheet [data-gn="own"]'), "Musik: „Jeder wünscht sich was“ oder eine Kategorie für alle, als Kacheln");
    await a.tap('.dsheet [data-gn="own"]'); await sleep(400); await a.locator(".dsheet [data-own] input").fill("Michael Jackson"); await a.locator(".dsheet [data-own] button").tap(); await sleep(600);
    ok(await a.evaluate(() => PNet.P.opts.own === "Michael Jackson" && PNet.P.opts.genre === "own") && /Michael Jackson/.test(await txt(a, '.sgl [data-x="music"]')), "Musik „Eigene Künstler“: Feld für die Künstler (z. B. nur Michael Jackson)", await txt(a, '.sgl [data-x="music"]'));
    await a.tap('.sgl [data-x="music"]'); await sleep(400); await a.tap('.dsheet [data-gn="wish"]'); await sleep(400);
    await a.tap('.sgl [data-x="lvl"]'); await sleep(400); lob = await txt(a, ".dsheet");
    ok(/Mainstream/.test(lob) && /Medium/.test(lob) && /Groupie/.test(lob), "Wie bekannt: Mainstream, Medium, Groupie", lob.slice(0, 200)); await a.tap('.dsheet [data-lv="main"]'); await sleep(300);
    await a.tap('.sgl [data-x="rounds"]'); await sleep(400); ok(await has(a, '.dsheet [data-n="20"]'), "Länge: 5, 10, 15 oder 20 Songs"); await a.tap('.dsheet [data-n="5"]'); await sleep(300);
    await a.evaluate(() => { PNet.setOpt("rounds", 2); }); await sleep(300);
    ok(/2 Songs/.test(await txt(a, '.sgl [data-x="rounds"]')), "Länge: 2 Songs", await txt(a, '.sgl [data-x="rounds"]'));
    const code = await a.evaluate(() => PNet.P.code);
    await b.evaluate(c => { PG.st.myName = "Mila"; App.go("lobby", {join: c}); }, code); await sleep(3000);
    ok(await a.evaluate(() => PNet.P.roster.length === 2), "Mila ist in der Lobby", JSON.stringify(await a.evaluate(() => PNet.P.roster.map(r => r.name))));
    ok(/nicht bereit/.test(await txt(a, ".sgl-pls")) && await has(a, '.sgl [data-x="go"][disabled]') && /Warte auf Mila/.test(await txt(a, '.sgl [data-x="go"]')), "Mila ist „nicht bereit“: Starten geht erst, wenn alle bereit sind („Warte auf Mila“)", await txt(a, ".sgl-foot"));
    ok(await has(b, '.sgl [data-x="rdy"]') && !(await has(b, '.sgl [data-x="go"]')) && await has(b, ".sgl-t.ro") && await has(b, '.sgl [data-x="wish"]'), "Mila sieht die Lobby: die Einstellungen (nur ansehen), ihren Musikwunsch und „Bereit“");
    f = await fits(b); ok(fitOk(f), `auch bei Mila: alles auf einem Bildschirm (unterer Rand ${f.b} px, Platz bis ${f.lim} px)`, JSON.stringify(f));
    /* voice chat: you turn it on, Mila sees that someone is in, joins, and the two phones are connected */
    await a.tap("#lvoice"); await sleep(2500);
    for (let i = 0; i < 8 && !/An/.test(await txt(a, "#lvoice")); i++) await sleep(500);
    ok(/An/.test(await txt(a, "#lvoice")), "Sprachchat-Knopf: an (Mikrofon erlaubt)", await txt(a, "#lvoice"));
    for (let i = 0; i < 12 && !/Sprechen · 1/.test(await txt(b, "#lvoice")); i++) await sleep(500);
    ok(/Sprechen · 1/.test(await txt(b, "#lvoice")), "Mila sieht: 1 ist schon im Sprachchat", await txt(b, "#lvoice"));
    await b.tap("#lvoice"); let vc = false; for (let i = 0; i < 20 && !vc; i++){ await sleep(500); vc = await a.evaluate(() => PVoice.peers().length === 1) && await b.evaluate(() => PVoice.peers().length === 1); }
    ok(vc, "beide im Sprachchat: die Handys sind verbunden", JSON.stringify([await a.evaluate(() => PVoice.peers()), await b.evaluate(() => PVoice.peers())]));
    /* clear voice: the other phone sends Opus without silence gaps, with loss repair, 40 kbit/s mono; no audio graph on the voices */
    const sdp = await b.evaluate(() => { const x = Object.values(PVoice._pcs)[0]; return x && x.pc.remoteDescription ? x.pc.remoteDescription.sdp : ""; });
    ok(/usedtx=0/.test(sdp) && /useinbandfec=1/.test(sdp) && /maxaveragebitrate=40000/.test(sdp), "Sprachchat klar: Opus ohne Pausen-Rauschen (usedtx=0), mit Verlust-Ausgleich (FEC), 40 kbit/s", (sdp.match(/a=fmtp:\d+ [^\r\n]*/) || [""])[0]);
    /* Mila's music wish, in the lobby: everything to pick from, and her Spotify playlist */
    await b.tap('.sgl [data-x="wish"]'); await sleep(500); await b.shot("songon-wunsch");
    ok(await has(b, '.dsheet [data-gn="any"]') && await has(b, '.dsheet [data-gn="kpop"]') && await has(b, '.dsheet [data-gn="own"]'), "Musikwunsch in der Lobby: Egal, alle Kategorien, eigene Künstler (kein Extra-Schritt im Spiel)");
    await b.tap('.dsheet [data-gn="jg"]'); await sleep(300); ok(await b.isVisible(".dsheet [data-jgf] select"), "Wunsch „Jahrgang“: das eigene Geburtsjahr lässt sich wählen"); await b.shot("songon-jahrgang");
    await b.locator(".dsheet .sgs-pl input").fill("https://open.spotify.com/playlist/pl2bbbbbbbbbbb"); await b.locator(".dsheet .sgs-pl button[type=submit]").tap(); await sleep(1500);
    ok(/Milas Lieblinge/.test(await txt(b, ".dsheet .sgs-pl")), "Mila lädt ihre Spotify-Playlist im Musikwunsch", await txt(b, ".dsheet .sgs-pl"));
    await closeSheets(b); await sleep(1000);
    ok(/Milas Lieblinge/.test(await txt(b, '.sgl [data-x="wish"]')) && /🎧/.test(await txt(a, ".sgl-pls")), "ihr Wunsch ist jetzt ihre Playlist, der Gastgeber sieht es an ihrer Kachel (🎧)", await txt(b, '.sgl [data-x="wish"]') + " | " + await txt(a, ".sgl-pls"));
    await a.tap('.sgl [data-x="wish"]'); await sleep(400); await a.tap('.dsheet [data-gn="y80"]'); await sleep(600);
    ok(/80er/.test(await txt(a, '.sgl [data-x="wish"]')), "dein Musikwunsch: 80er", await txt(a, '.sgl [data-x="wish"]'));
    /* ready */
    await b.tap('.sgl [data-x="rdy"]'); await sleep(900); await b.shot("songon-bereit"); await a.shot("songon-lobby");
    ok(/✓ Bereit/.test(await txt(a, ".sgl-pls")) && await has(a, '.sgl [data-x="go"]:not([disabled])') && /Alle sind bereit/.test(await txt(a, ".sgl-st")), "Mila tippt „Bereit“: bei dir steht sie auf bereit, „Los geht's“ geht", await txt(a, ".sgl"));
    ok(/startet gleich/.test(await txt(b, ".sgl-st")), "Mila sieht: Nat startet gleich", await txt(b, ".sgl-st"));
    await a.tap('.sgl [data-x="go"]');
    await b.waitForSelector(".sg-cd.on", {timeout: 12000}).catch(() => {}); const cd = await txt(b, ".sg-cd"); await b.shot("songon-countdown");
    ok(/^[123]$/.test(cd.trim()), "gleich nach dem Start ein schnelles 3, 2, 1 (die Wünsche kamen schon aus der Lobby)", cd);
    await a.waitForSelector("[data-op]", {timeout: 10000}).catch(() => {}); await b.waitForSelector("[data-op]", {timeout: 10000}).catch(() => {}); await sleep(2400); await a.shot("songon-frage");
    const auA = await audio(a), auB = await audio(b);
    ok(auA.on && auB.on && auA.t > .1 && auA.t < 2.5 && Math.abs(auA.t - auB.t) < .6, "nach dem 3-2-1 spielt der Song auf beiden Handys im selben Moment, ab Sekunde 0", JSON.stringify([auA, auB]));
    const wl = await txt(a, ".sg-wl"); ok(/Wunsch|·/.test(wl) && (/80er/.test(wl) || /Milas Lieblinge/.test(wl)), "der Song kommt aus einem der Wünsche: „" + wl.trim() + "“", wl);
    const sc = await txt(b, ".sg-sc"); ok(/Tester/.test(sc) && /Mila/.test(sc), "während des Songs steht oben der Stand (wer führt)", sc);
    const oa = await a.$$eval("[data-op]", x => x.map(y => y.innerText)), ob = await b.$$eval("[data-op]", x => x.map(y => y.innerText));
    ok(oa.length === 4 && JSON.stringify(oa) === JSON.stringify(ob), "beide Handys: dieselben 4 Titel zur Auswahl", JSON.stringify([oa, ob]));
    ok(heard.a.length && heard.a[heard.a.length - 1] === heard.b[heard.b.length - 1], "beide Handys spielen denselben Song", JSON.stringify([heard.a.slice(-1), heard.b.slice(-1)]));
    ok(await b.evaluate(() => { const r = document.querySelector("[data-skip]").getBoundingClientRect(); return r.height >= 50 && /Weiß nicht/.test(document.querySelector("[data-skip]").innerText); }), "„Weiß nicht“ ist ein großer Knopf");
    const right = oa.find(x => bareT(cur()) === x || cur().startsWith(x));
    await b.tap("[data-skip]"); await sleep(400); ok(/Abgegeben/.test(await txt(b, "#main")), "Mila: „Weiß nicht“ – sie wartet");
    await a.locator("[data-op]", {hasText: right}).first().tap(); await a.waitForSelector(".sg-ans", {timeout: 6000}).catch(() => {}); await b.waitForSelector(".sg-ans", {timeout: 6000}).catch(() => {}); await sleep(1200); await a.shot("songon-aufloesung"); await b.shot("songon-aufloesung-mila");
    const ra = await txt(a, "#main"), rb = await txt(b, "#main");
    /* Maxi: speed pays: your time is shown, and right within 2/4/7 s gives 3/2/1 tempo points on top */
    const sbm = /\+(\d) ⚡/.exec(ra), sb2 = sbm ? +sbm[1] : 0, ms2 = /(\d+,\d) s/.exec(ra), mine2 = await txt(a, ".sg-gain");
    ok(ms2 && mine2.trim() === "+" + (3 + sb2) && new RegExp(esc(bareT(cur()))).test(rb), `beide fertig: sofort die Auflösung mit deiner Zeit (${ms2 && ms2[1]} s), du +${3 + sb2} (2 richtig + ${sb2} Tempo + 1 schnellster), Mila sieht die Lösung`, ra.slice(0, 300) + " | " + mine2);
    ok(/\(du\)/.test(await txt(a, ".sg-br.me")) && new RegExp("\\b" + (3 + sb2) + "$").test(await txt(a, ".sg-br.me")), "eine Liste für alle: Antwort, Zeit, Punkte für den Song und der Stand", await txt(a, ".sg-bd"));
    { const wn = await txt(a, ".sg-win"), wm = await txt(b, ".sg-win"), fr = await a.evaluate(() => { const r = document.querySelector(".sg-br"); return {win: r.classList.contains("win"), me: r.classList.contains("me"), n: document.querySelectorAll(".sg-br.win").length}; });
      ok(/Nat Tester/.test(wn) && /holt den Song/.test(wn) && new RegExp("\\+" + (3 + sb2)).test(wn) && /Nat Tester/.test(wm) && fr.win && fr.me && fr.n === 1, "im Mittelpunkt steht, wer den Song geholt hat: groß und grün oben, in der Liste ganz oben mit 🏆 – der Gesamtstand nur klein", wn + " | " + wm + " | " + JSON.stringify(fr)); }
    ok(!(await has(a, '[data-x="next"]')) && await has(a, '[data-x="nx"]'), "auch der Gastgeber tippt „Weiter“ – keiner überspringt die anderen");
    f = await b.evaluate(() => ({b: Math.round(document.querySelector('[data-x="nx"]').getBoundingClientRect().bottom), h: innerHeight})); ok(f.b < f.h - 60, "die Auflösung passt auf einen Bildschirm (Weiter bei " + f.b + " px)", JSON.stringify(f));
    ok((await audio(a)).on && (await audio(b)).on, "nach der Auflösung läuft der Song weiter", JSON.stringify([await audio(a), await audio(b)]));
    /* no delay any more (Nathan): while someone talks, the music on the other phones keeps its time and its speed, no banner */
    await b.evaluate(id => { window.__sing = true; PG._song.Sing.test({talking: x => x === id && window.__sing, lat: {[id]: 220}}); }, await a.evaluate(() => PNet.me)); await sleep(1900);
    const s1 = await b.evaluate(() => ({lag: PG.songSA.lagMs, want: PG.songSA.lagWant, rate: PG.songSA.rate, txt: (document.querySelector(".sg-sing") || {}).innerText || ""}));
    ok(s1.lag === 0 && s1.want === 0 && s1.rate === 1 && !s1.txt, "Sprachchat: keine Verzögerung mehr – die Musik läuft weiter im selben Moment und im selben Tempo, auch wenn jemand singt", JSON.stringify(s1));
    await b.evaluate(() => { window.__sing = false; PG._song.Sing.test({talking: null, lat: null}); });
    await b.tap('[data-x="nx"]'); await sleep(600); ok(/1\/2/.test(await txt(b, "[data-rdy]")) && /Warte auf Nat Tester/.test(await txt(b, "[data-st]")) && await has(b, ".sg-ans"), "Mila tippt „Weiter“: 1/2, „Warte auf Nat Tester“, der Song läuft noch", await txt(b, "[data-rdy]") + " | " + await txt(b, "[data-st]"));
    await sleep(1500); ok(await has(a, ".sg-rv") && /1\/2/.test(await txt(a, "[data-rdy]")), "ohne dein „Weiter“ geht es nicht weiter");
    await a.tap('[data-x="nx"]'); await a.waitForSelector("[data-op]", {timeout: 10000}).catch(() => {}); await b.waitForSelector("[data-op]", {timeout: 10000}).catch(() => {}); await sleep(2400);
    ok(/Mila 0/.test(await txt(a, ".sg-sc")) && new RegExp("👑 Nat Tester " + (3 + sb2)).test(await txt(a, ".sg-sc")), "Song 2: oben der Stand – du führst (👑)", await txt(a, ".sg-sc"));
    /* both "No idea": the answer comes at once */
    await a.tap("[data-skip]"); await b.tap("[data-skip]"); const t0 = Date.now(); await a.waitForSelector(".sg-ans", {timeout: 6000}).catch(() => {});
    ok(await has(a, ".sg-ans") && Date.now() - t0 < 2500, "beide „Weiß nicht“: sofort die Auflösung (" + (Date.now() - t0) + " ms)");
    await a.tap('[data-x="nx"]'); await b.tap('[data-x="nx"]'); await a.waitForSelector(".sgr", {timeout: 8000}).catch(() => {}); await b.waitForSelector(".sgr", {timeout: 8000}).catch(() => {}); await sleep(800);
    ok(/gewinnt/.test(await txt(a, ".sgr")) && /gewinnt/.test(await txt(b, ".sgr")) && await has(a, ".sgl") && await has(b, ".sgl"), "nach 2 Songs: alle bleiben in der Lobby, das Ergebnis kommt als Karte (Sieger und Stand)", (await txt(b, ".sgr")).slice(0, 200));
    ok(/1\/2\s*richtig/.test(await txt(a, ".sgr")) && /schnellster Treffer/.test(await txt(a, ".sgr")), "Ergebnis: deine Werte (1/2 richtig, schnellster Treffer)", await txt(a, ".sgr"));
    await a.tap('.sgr [data-sr="rank"]'); await a.waitForFunction(() => /Nat|Tester/.test((document.querySelector(".sgr .sg-rkbox") || {}).innerText || ""), null, {timeout: 6000}).catch(() => {}); await sleep(300);
    ok(/Songraten-Rangliste/.test(await txt(a, ".sgr")) && /% richtig/.test(await txt(a, ".sgr")), "aus dem Ergebnis die Songraten-Rangliste, mit deinem Spiel", (await txt(a, ".sgr")).slice(-300));
    await a.shot("songon-ergebnis"); await b.shot("songon-ergebnis-mila");
    await b.tap('.sgr [data-sr="songs"]'); await sleep(300); ok((await b.$$(".sgr-songs .li")).length === 2, "die 2 Songs des Spiels, einen Tipp entfernt");
    await closeSheets(a); await closeSheets(b); await sleep(400); await b.shot("songon-lobby-danach");
    ok(await a.evaluate(() => PNet.P.roster.length === 2) && /Bereit/.test(await txt(b, '.sgl [data-x="rdy"]')) && !/✓/.test(await txt(b, '.sgl [data-x="rdy"]')) && await has(a, '.sgl [data-x="go"][disabled]'), "danach: beide noch in der Lobby, „Bereit“ gilt fürs nächste Spiel neu", await txt(b, ".sgl-foot"));
    ok(/🏆 Mila|🏆 Nat Tester/.test(await txt(b, ".sgl-hd")), "oben in der Lobby: wer das letzte Spiel gewonnen hat (tippen zeigt das Ergebnis)", await txt(b, ".sgl-hd"));
    ok(await a.evaluate(() => PVoice.on) && /An/.test(await txt(a, "#lvoice")), "der Sprachchat lief das ganze Spiel über weiter");
    await a.tap('.sgl [data-x="mode"]'); await sleep(500); ok(/1× gespielt/.test(await txt(a, '.dsheet [data-pk="party"]')) && !/gespielt/.test(await txt(a, '.dsheet [data-pk="bingo"]')), "bei den Spielmodi steht, welche du schon gespielt hast", await txt(a, '.dsheet [data-pk="party"]')); await closeSheets(a);
    /* own rules: song library, 5 s, fastest takes it. Mila taps a wrong song; you want to hear more; "Search" only searches */
    await a.evaluate(() => { PNet.setOpt("pkg", "custom"); PNet.setOpt("genre", "y80"); PNet.setOpt("what", "title"); PNet.setOpt("ans", "type"); PNet.setOpt("clip", 5); PNet.setOpt("mode", "fast"); PNet.setOpt("rounds", 1); }); await sleep(500);
    await startAndPlay('.sg-lib input[data-in="t"]');
    /* Mila's phone was in the background long enough to be out of the round: back, she plays on (Nathan: nobody is thrown out) */
    const milaId = await b.evaluate(() => PNet.me);
    await a.evaluate(id => { PNet.P.G.s.out[id] = 1; }, milaId); await sleep(1600);
    ok(await a.evaluate(id => !PNet.P.G.s.out[id], milaId), "wer kurz weg war (Handy im Hintergrund), spielt danach weiter statt rauszufliegen");
    const t2 = cur(), b2 = bareT(t2);
    const bot = await b.evaluate(() => Math.round(document.querySelector('.sg-lib input[data-in="t"]').getBoundingClientRect().bottom)); await b.shot("songon-tippen");
    ok(bot <= 844 - 336 - 4, "das Suchfeld liegt über einer iPhone-Tastatur (unterer Rand " + bot + " px)", String(bot));
    const other = ["Leuchtturm", "Take On Me", "Radio Ga Ga"].find(x => x !== b2);
    await b.locator('.sg-lib input[data-in="t"]').tap(); await b.keyboard.type(other.slice(0, 5), {delay: 20}); await b.waitForSelector(".sg-sug", {timeout: 5000}).catch(() => {}); await sleep(200);
    await b.locator(".sg-sug", {hasText: other}).first().tap(); await sleep(700);
    ok(/Leider falsch/.test(await txt(b, "#main")), "„Wer zuerst richtig hat“: Mila tippt in der Song-Bibliothek den falschen Song an und ist für diesen Song raus", (await txt(b, "#main")).slice(0, 160));
    await sleep(3200); ok(await has(a, "[data-more]:not([hidden])") && !(await audio(a)).on, "nach 5 s ist Pause, „Weiter hören“ erscheint", await txt(a, ".sg-act"));
    await a.tap("[data-more]"); await sleep(900); const ex = await audio(a);
    ok(ex.on && ex.t > 5, "„Weiter hören“: der Song geht weiter, ab Sekunde " + ex.t.toFixed(1), JSON.stringify(ex)); await a.shot("songon-weiterhoeren");
    await a.locator('.sg-lib input[data-in="t"]').tap(); await a.keyboard.type(b2.slice(0, 6), {delay: 15}); await a.keyboard.press("Enter"); await sleep(900);
    ok(!(await has(a, ".sg-ans")) && await has(a, ".sg-sug:not([disabled])"), "Enter („Suchen“) gibt nichts ab, die Treffer bleiben antippbar", (await txt(a, "#main")).slice(0, 160));
    await a.locator(".sg-sug", {hasText: b2}).first().tap(); await a.waitForSelector(".sg-ans", {timeout: 6000}).catch(() => {}); await sleep(300);
    ok(/\+3/.test(await txt(a, "#main")), "du tippst den richtigen Song an: +3, gleich die Auflösung", (await txt(a, "#main")).slice(0, 160));
    await a.tap('[data-x="nx"]'); await b.tap('[data-x="nx"]'); await a.waitForSelector(".sgr", {timeout: 8000}).catch(() => {}); await closeSheets(a); await closeSheets(b);
    /* longer and longer: both want the next part at once; then both "No idea" and it stops */
    await a.evaluate(() => { PNet.setOpt("pkg", "intro"); PNet.setOpt("rounds", 5); }); await sleep(500);
    await startAndPlay("[data-op], .sg-lib"); await sleep(600);
    const up1 = await b.evaluate(() => ({on: !PG.songSA.au.paused, chips: document.querySelector("[data-stg]").innerText}));
    ok(!up1.on && /Gleich: 2 s/.test(up1.chips), "„Immer länger“: 1 Sekunde, dann Pause („Gleich: 2 s“)", JSON.stringify(up1));
    await a.tap("[data-more]"); await sleep(300); ok(/1\/2/.test(await txt(b, "[data-more]")), "„Nächster Teil“: Mila sieht 1/2", await txt(b, "[data-more]"));
    await b.tap("[data-more]"); await sleep(900); const up2 = await audio(b);
    ok(up2.on && up2.t < 1.2, "beide wollen weiter: der nächste Teil (2 s) kommt sofort, wieder ab dem Anfang", JSON.stringify(up2)); await b.shot("songon-immer-laenger");
    await a.tap("[data-skip]"); await b.tap("[data-skip]"); const t3 = Date.now(); await a.waitForSelector(".sg-ans", {timeout: 6000}).catch(() => {});
    ok(await has(a, ".sg-ans") && Date.now() - t3 < 2500, "„Immer länger“: beide „Weiß nicht“ – es hört sofort auf, die Auflösung kommt (" + (Date.now() - t3) + " ms)");
    await toLobby(); ok(await has(a, ".sgl") && await has(b, ".sgl"), "„Runde beenden“: alle zurück in der Lobby");
    /* the timeline: everyone starts with one card and places each song by its year */
    await a.evaluate(() => { PNet.setOpt("pkg", "zeit"); PNet.setOpt("genre", "y80"); }); await sleep(500);
    ok(/8 Karten gewinnen/.test(await txt(a, ".sgl-set")), "Zeitstrahl: in der Lobby steht das Ziel (8 Karten)", await txt(a, ".sgl-set"));
    await startAndPlay("[data-sl]"); await a.shot("songon-zeitstrahl");
    const tl = async pg => pg.$$eval(".sg-card b", x => x.map(y => +y.innerText)), ya = await tl(a), yb = await tl(b), y = info(cur()).y;
    ok(ya.length === 1 && yb.length === 1, "Zeitstrahl: jeder startet mit einer Karte (" + ya[0] + " / " + yb[0] + ")", JSON.stringify([ya, yb]));
    await a.tap(`[data-sl="${y >= ya[0] ? 1 : 0}"]`); await b.tap(`[data-sl="${y >= yb[0] ? 0 : 1}"]`).catch(() => {});
    await a.waitForSelector(".sg-ans", {timeout: 8000}).catch(() => {}); await sleep(400); const za = await txt(a, "#main");
    ok(/2 von 8 Karten/.test(za) && new RegExp("📅 " + y).test(za), "richtig eingeordnet: das Jahr (" + y + ") wird gezeigt, du hast 2 von 8 Karten", za.slice(0, 220));
    ok(y === ya[0] || y === yb[0] || /1 von 8 Karten/.test(await txt(b, "#main")), "Mila lag falsch: weiter 1 Karte", (await txt(b, "#main")).slice(0, 200));
    await toLobby();
    /* music bingo: artists on your card; you mark the one that sings (or say it isn't on your card), Mila taps a wrong one */
    await a.evaluate(() => { PNet.setOpt("pkg", "bingo"); PNet.setOpt("genre", "y80"); }); await sleep(500);
    await startAndPlay("[data-bc]"); await a.shot("songon-bingo");
    const cells = async pg => pg.$$eval(".sg-bc", x => x.map(y => y.innerText.replace("✓", "").trim())), ca = await cells(a), cb = await cells(b), who = info(cur()).a;
    ok(ca.length === 9 && cb.length === 9, "Musik-Bingo: jeder hat eine Karte mit 9 Künstlern", JSON.stringify([ca, cb]));
    const ia = ca.indexOf(who); if (ia >= 0) await a.tap(`[data-bc="${ia}"]`); else await a.tap("[data-skip]");
    const ib = cb.findIndex(x => x !== who); await b.tap(`[data-bc="${ib}"]`);
    await a.waitForSelector(".sg-ans", {timeout: 8000}).catch(() => {}); await sleep(400); const ba = await txt(a, "#main");
    ok(ia < 0 ? !/✓/.test(await a.$eval(".sg-bingo", x => x.innerText)) : (await a.$$eval(".sg-bc.m", x => x.length)) === 1, ia >= 0 ? "der Künstler stand auf deiner Karte: markiert ✓" : "nicht auf deiner Karte: nichts markiert", ba.slice(0, 200));
    ok((await b.$$eval(".sg-bc.m", x => x.length)) === 0, "Mila hat den falschen angetippt: nichts markiert");
    await toLobby();
    /* whose song: your playlist and Mila's; who owns it waits, the other guesses */
    await a.evaluate(() => { PNet.setOpt("pkg", "wer"); PNet.setOpt("rounds", 5); }); await sleep(600);
    ok(/Deine Playlist/i.test(await txt(a, '.sgl [data-x="wish"]')) && /Playlist laden/.test(await txt(a, '.sgl [data-x="wish"]')) && /Milas Lieblinge/.test(await txt(b, '.sgl [data-x="wish"]')), "„Wessen Song?“: in der Lobby lädt jeder seine Playlist (Mila hat ihre schon)", await txt(a, '.sgl [data-x="wish"]'));
    await a.tap('.sgl [data-x="wish"]'); await sleep(400); await a.locator(".dsheet .sgs-pl input").fill("https://open.spotify.com/playlist/pl1aaaaaaaaaaa"); await a.locator(".dsheet .sgs-pl button[type=submit]").tap(); await sleep(1500); await closeSheets(a); await sleep(600);
    await go(); await a.waitForSelector("[data-op], .sg-own", {timeout: 15000}).catch(() => {}); await b.waitForSelector("[data-op], .sg-own", {timeout: 15000}).catch(() => {}); await sleep(2400); await a.shot("songon-wessen"); await b.shot("songon-wessen-mila");
    const PL1 = ["Radio Ga Ga", "99 Luftballons", "Leuchtturm", "Irgendwie, irgendwo, irgendwann"], mine = PL1.some(t => cur().startsWith(t)), owner = mine ? a : b, guesser = mine ? b : a;
    ok(await has(owner, ".sg-own") && !(await has(owner, "[data-op]")) && await has(guesser, "[data-op]"), "„Wessen Song?“: wem der Song gehört, der wartet („Der ist aus deiner Playlist!“), der andere rät", cur());
    await guesser.locator("[data-op]", {hasText: mine ? "Tester" : "Mila"}).first().tap(); await a.waitForSelector(".sg-ans", {timeout: 8000}).catch(() => {}); await sleep(400);
    const wa = await txt(a, "#main"); ok(new RegExp("Aus der Playlist von (Nat )?" + (mine ? "(Nat )?Tester" : "Mila")).test(wa) && /\+2/.test(await txt(guesser, "#main")), "richtig geraten: +2, die Auflösung zeigt, aus wessen Playlist er war", wa.slice(0, 200));
    await toLobby();
    /* the year */
    await a.evaluate(() => { PNet.setOpt("pkg", "jahr"); PNet.setOpt("genre", "y80"); PNet.setOpt("rounds", 5); }); await sleep(500);
    /* Mila's phone gets no sound (the clip never arrives): it tries once more, then shows "Tap to listen", and it's in the logs */
    await a.evaluate(() => Track.flush()); await b.evaluate(() => Track.flush()); await sleep(800);
    const ns0 = await L.table("chess_events", "name=eq.nosound"); ok(!ns0.length, "bis hierhin lief jeder Song mit Ton – kein „kein Ton“-Eintrag", JSON.stringify(ns0.slice(0, 2)));
    const hang = () => {}; await b.route(/audio-ssl\.itunes\.apple\.com\/fake\//, hang);
    await startAndPlay('.sg-form input[data-in="y"]');
    await b.waitForSelector('[data-x="hear"]:not([hidden])', {timeout: 9000}).catch(() => {}); await b.evaluate(() => Track.flush()); await sleep(800);
    const ns = (await L.table("chess_events", "name=eq.nosound")).filter(x => x.user_id === ID.mila);
    ok(await b.isVisible('[data-x="hear"]') && ns.length >= 1 && ns[0].meta && /stall|error/.test(ns[0].meta.why), "kein Ton bei Mila: nach einem zweiten Versuch „Tippen zum Hören“, und es steht im Log (" + (ns[0] && ns[0].meta && ns[0].meta.why) + ")", JSON.stringify({hear: await b.isVisible('[data-x="hear"]'), ns: ns.slice(0, 2)}));
    await b.unroute(/audio-ssl\.itunes\.apple\.com\/fake\//, hang);
    ok(await has(b, '.sg-form input[data-in="y"][inputmode="numeric"]'), "„Jahr raten“: ein Zahlenfeld zum Schätzen");
    await a.locator('.sg-form input[data-in="y"]').fill("1985"); await a.locator('.sg-form input[data-in="y"]').press("Enter"); await b.locator('.sg-form input[data-in="y"]').fill("1950"); await b.locator('.sg-form input[data-in="y"]').press("Enter");
    await a.waitForSelector(".sg-ans", {timeout: 6000}).catch(() => {}); await sleep(300); const yr = await txt(a, "#main");
    ok(/· (19|20)\d\d/.test(yr) && /1985/.test(yr) && /1950/.test(yr), "Auflösung mit Jahr und den Schätzungen beider", yr.slice(0, 200));
    await toLobby();
    /* fair time (Nathan): Mila's phone starts the sound 1.8 s later than planned; her clock starts with her sound, not with the plan */
    await b.evaluate(() => { const orig = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function(){ if (this.muted || !window.__slow || !/fake/.test(this.src)) return orig.call(this);
      return new Promise((res, rej) => setTimeout(() => orig.call(this).then(res, rej), window.__slow)); }; window.__slow = 1800; });
    await go(); await b.waitForSelector('.sg-form input[data-in="y"]', {timeout: 12000}).catch(() => {});
    await b.waitForFunction(() => PG.songSA.playing, null, {timeout: 9000}).catch(() => {}); const late = await b.evaluate(() => PG.songSA.heardAt ? Date.now() - PG.songSA.heardAt : -1); await sleep(1000);
    await b.locator('.sg-form input[data-in="y"]').fill("1985"); await b.locator('.sg-form input[data-in="y"]').press("Enter");
    await a.locator('.sg-form input[data-in="y"]').fill("1986").catch(() => {}); await a.locator('.sg-form input[data-in="y"]').press("Enter").catch(() => {});
    await b.waitForSelector(".sg-ans", {timeout: 8000}).catch(() => {}); await sleep(300); const fr = await txt(b, ".sg-br.me"), fs = /(\d+),(\d) s/.exec(fr), fsec = fs ? +fs[1] + fs[2] / 10 : 99;
    ok(late >= 0 && late < 600 && fsec >= .9 && fsec <= 1.9, `faire Zeit: Milas Ton kam 1,8 s später, ihre Zeit zählt ab ihrem Ton (${fsec} s statt fast 3 s)`, fr + " | late " + late);
    await b.evaluate(() => { window.__slow = 0; }); await toLobby();
    /* Mila's app is closed and opened again (a new phone id): she gets her old place back, no grey ghost to remove by hand */
    await b.context().close(); await sleep(2500);
    b = await L.open(browser, "mila", {before: fakeAS}); await b.evaluate(c => { PG.st.myName = "Mila"; App.go("lobby", {join: c}); }, code); await sleep(3000);
    const ros = await a.evaluate(() => PNet.P.roster.map(r => r.name));
    ok(ros.length === 2 && ros.filter(n => /Mila/.test(n)).length === 1, "Mila kommt mit neu geöffneter App zurück: ihr alter Platz, kein zweiter „Mila“", JSON.stringify(ros));
    await a.evaluate(() => { PNet.leave(true); App.go("home"); }); await b.evaluate(() => { PNet.leave(true); App.go("home"); });
    await clean([a, b], "Song raten online"); await a.context().close(); await b.context().close();
  },

  /* ---------- one lobby for every game (Nathan): the tab is the lobby, the host picks the game there (party games, chess,
     games for one phone), everyone says "ready"; chess: two play live, the others watch ---------- */
  async lobby(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila"), c = await L.open(browser, "jonas");
    await a.tap('#tabbar [data-t="games"]'); await a.waitForSelector(".sgl", {timeout: 6000}).catch(() => {}); await sleep(600);
    /* another game: Imposter. Its settings are tiles too, a tap opens a card */
    await a.tap('.sgl [data-x="game"]'); await sleep(500); await a.shot("lobby-spiele"); await a.tap('.dsheet [data-gm="imposter"]'); await sleep(800);
    ok(/Imposter/.test(await txt(a, ".sgl-hd")) && await has(a, '.sgl [data-x="o:cat"]') && await has(a, '.sgl [data-x="o:imp"]'), "Spiel gewechselt: Imposter, seine Einstellungen als Kacheln", await txt(a, ".sgl"));
    await a.tap('.sgl [data-x="o:time"]'); await sleep(500); const times = await a.$$eval(".dsheet [data-ov]", x => x.length); await a.locator(".dsheet [data-ov]").last().tap(); await sleep(500);
    ok(times >= 3 && !(await has(a, ".dsheet")), "Einstellung als Karte: antippen, fertig (" + times + " zur Wahl)", String(times));
    ok(await has(a, '.sgl [data-x="local"].sgl-alt'), "„Lieber an einem Handy“ gibt es für Spiele, die auch an einem Handy gehen");
    const code = await a.evaluate(() => PNet.P.code);
    for (const [p, n] of [[b, "Mila"], [c, "Jonas"]]) await p.evaluate(([cd, nm]) => { PG.st.myName = nm; App.go("lobby", {join: cd}); }, [code, n]);
    await sleep(3000); await b.tap('.sgl [data-x="rdy"]'); await sleep(900);
    ok(/Imposter/.test(await txt(b, ".sgl-hd")) && /✓ Bereit/.test(await txt(a, ".sgl-pls")) && /Warte auf Jonas/.test(await txt(a, ".sgl-foot")), "alle sehen dieselbe Lobby; Mila ist bereit, du wartest auf Jonas", await txt(a, ".sgl-foot"));
    /* the host picks another game: everyone says "ready" again */
    await a.tap('.sgl [data-x="game"]'); await sleep(500); await a.tap('.dsheet [data-gm="chess"]'); await sleep(1200);
    ok(/Schach/.test(await txt(b, ".sgl-hd")) && !/✓/.test(await txt(b, '.sgl [data-x="rdy"]')) && !/✓ Bereit/.test(await txt(a, ".sgl-pls")), "neues Spiel (Schach): „Bereit“ gilt neu, auch bei Mila", await txt(b, ".sgl-foot"));
    ok(/Nat Tester – Mila/.test(await txt(a, '.sgl [data-x="cwho"]')) && /schauen live zu/.test(await txt(a, '.sgl [data-x="cwho"]')), "Schach: wer spielt (du und Mila), die anderen schauen zu", await txt(a, '.sgl [data-x="cwho"]'));
    await a.tap('.sgl [data-x="cwho"]'); await sleep(500); await a.locator('.dsheet [data-cp]', {hasText: "Mila"}).tap(); await sleep(200); await a.locator('.dsheet [data-cp]', {hasText: "Jonas"}).tap(); await sleep(200);
    await a.tap(".dsheet [data-ok]"); await sleep(700); ok(/Nat Tester – Jonas/.test(await txt(a, '.sgl [data-x="cwho"]')), "wer spielt, lässt sich ändern: du gegen Jonas", await txt(a, '.sgl [data-x="cwho"]'));
    await a.tap('.sgl [data-x="o:tc"]'); await sleep(500); await a.tap('.dsheet [data-ov="5+0"]'); await sleep(500); await a.shot("lobby-schach");
    await b.tap('.sgl [data-x="rdy"]'); await c.tap('.sgl [data-x="rdy"]'); await a.waitForSelector('.sgl [data-x="go"]:not([disabled])', {timeout: 6000}).catch(() => {}); await a.tap('.sgl [data-x="go"]');
    for (const p of [a, b, c]) await p.waitForFunction(() => App.route === "friend" && Views.friend.st && Views.friend.st.seat, null, {timeout: 12000}).catch(() => {});
    const seat = p => p.evaluate(() => [App.route, Views.friend.st && Views.friend.st.seat, Views.friend.st && (Views.friend.st.tc || []).join("+")]), sa = await seat(a), sb2 = await seat(b), sc = await seat(c);
    ok(sa[0] === "friend" && sc[0] === "friend" && ["w", "b"].includes(sa[1]) && ["w", "b"].includes(sc[1]) && sa[1] !== sc[1] && sb2[1] === "spec" && sa[2] === "5+0", "Start: du und Jonas spielen live (5 min), Mila schaut zu", JSON.stringify([sa, sb2, sc]));
    ok(!(await has(b, ".pg-pill")), "über der Partie liegt kein „Zurück“-Knopf");
    await b.shot("lobby-schach-zuschauen"); await sleep(8000);
    await b.tap('#tabbar [data-t="games"]'); await sleep(1500);
    ok(/Nat Tester – Jonas/.test(await txt(b, ".sgl-hd")) && /Schach/.test(await txt(b, ".sgl-hd")), "zurück über „Spielen“: die Lobby, oben die laufende Partie zum Ansehen", await txt(b, ".sgl-hd"));
    await b.tap('.sgl [data-x="cwatch"]'); await sleep(2500); ok(await b.evaluate(() => App.route === "friend" && Views.friend.st && Views.friend.st.seat === "spec"), "ein Tipp darauf: Mila schaut wieder zu");
    /* a game for one phone: the host starts it on their phone */
    await a.tap('#tabbar [data-t="games"]'); await sleep(1500); await a.tap('.sgl [data-x="game"]'); await sleep(500); await a.tap('.dsheet [data-gm="heads"]'); await sleep(900);
    ok(/Ein Handy/i.test(await txt(a, ".sgl-set")) && /Auf diesem Handy starten/.test(await txt(a, ".sgl-foot")), "Spiel für ein Handy (Stirnraten): „Auf diesem Handy starten“", await txt(a, ".sgl-foot"));
    await a.tap('.sgl [data-x="local"]'); await sleep(900); ok(await a.evaluate(() => App.route === "party" && PG.st.last === "heads"), "startet Stirnraten auf deinem Handy");
    for (const p of [a, b, c]) await p.evaluate(() => { if (PNet.P) PNet.leave(true); App.go("home"); });
    await clean([a, b, c], "Eine Lobby für alle Spiele"); for (const p of [a, b, c]) await p.context().close();
  },

  /* ---------- promotions: a new tier for the first time, everyone hears it and can congratulate (Nathan, Nov 2026) ---------- */
  async aufstieg(browser){
    const a = await L.open(browser, "tester"), b = await L.open(browser, "mila"); await sleep(1500);
    /* Nat Tester stands just under Silver (1316) and solves a hard rated puzzle */
    await a.evaluate(() => { S.puzzle.r = 1306; S.puzzle.peak = 1306; S.puzzle.n = Math.max(S.puzzle.n || 0, 150); save(); App.go("puzzles"); });
    await a.waitForSelector("#bw .board .pc, #bw .board [class*=pc]", {timeout: 15000}).catch(() => {}); await sleep(1500);
    await a.evaluate(() => { const V = Views.puzzles; V.settled = false; V.review = false; if (V.R && V.R.p) V.R.p.r = 2300; V.settle(true); });
    await a.waitForSelector("#rkok", {timeout: 5000}).catch(() => {}); await sleep(400);
    const ov = await txt(a, ".card-over");
    ok(/Silber|Silver/.test(ov) && /Alle bekommen eine Nachricht|Everyone gets a message/.test(ov), "Puzzle-Aufstieg Bronze → Silber: die Karte sagt, dass alle Bescheid bekommen", ov); await a.shot("aufstieg-eigen");
    await sleep(800);
    const pr = await a.evaluate(() => Promo.load().then(f => f.map(x => x.kind + ":" + x.from_tier + ">" + x.tier)));
    ok(pr.length === 1 && pr[0] === "puzzle:bronze>silver", "der Server kennt den Aufstieg (einmal)", JSON.stringify(pr));
    /* the same tier again (after a dip) is no news */
    await a.evaluate(() => { const V = Views.puzzles; S.puzzle.r = 1300; V.settled = false; if (V.R && V.R.p) V.R.p.r = 2300; V.settle(true); }); await sleep(900);
    ok((await a.evaluate(() => Promo.load().then(f => f.length))) === 1, "nach einem Absacker wieder Silber: kein zweites Mal");
    /* Mila: the big card with "Congratulate", live or at the next look */
    await b.waitForSelector(".promo-card", {timeout: 4000}).catch(() => {}); if (!(await has(b, ".promo-card"))){ await b.evaluate(() => Promo.check(true)); await b.waitForSelector(".promo-card", {timeout: 5000}).catch(() => {}); }
    const card = await txt(b, ".promo-card");
    ok(/Nat Tester/.test(card) && /ist jetzt Silber|is now Silver/.test(card) && /Bronze → Silber|Bronze → Silver/.test(card), "Mila sieht die Aufstiegs-Karte: „Nat Tester ist jetzt Silber“", card);
    ok(await has(b, ".promo-card [data-cheer]"), "… mit „Gratulieren“"); await sleep(600); await b.shot("aufstieg-karte");
    await b.tap(".promo-card [data-cheer]"); await sleep(900);
    ok(/Gratuliert|Congratulated/.test(await txt(b, ".promo-card")), "Gratulieren: die Karte zeigt, dass Mila gratuliert hat", await txt(b, ".promo-card"));
    await sleep(1600); ok(!(await has(b, ".promo-card")), "die Karte geht danach von selbst zu");
    await b.evaluate(() => Promo.check(true)); await sleep(800); ok(!(await has(b, ".promo-card")), "… und kommt nicht wieder");
    /* Nat Tester hears about it */
    await a.waitForSelector(".ntf", {timeout: 4000}).catch(() => {}); if (!/gratuliert|congratulates/i.test(await txt(a, ".ntf"))){ await a.evaluate(() => Promo.check(true)); await sleep(900); }
    /* other messages (trophies) may be in front of it: they come one after the other */
    let n = ""; for (let i = 0; i < 30 && !/gratuliert dir|congratulates you/i.test(n); i++){ await sleep(500); n = await a.evaluate(() => [...document.querySelectorAll(".ntf")].map(e => e.innerText).join(" | ")); }
    ok(/Mila/.test(n) && /gratuliert dir|congratulates you/i.test(n), "Nat Tester bekommt „Mila gratuliert dir“", n);
    await a.evaluate(() => { document.querySelectorAll(".ntf,.card-over,.lvup").forEach(e => e.remove()); return Promo.open(Promo.feed[0].id); }); await a.waitForSelector(".promo-card", {timeout: 4000}).catch(() => {}); await sleep(500);
    const own = await txt(a, ".promo-card");
    ok(/Du bist jetzt Silber|You're now Silver/.test(own) && /Glückwünsche von|Congratulated by/.test(own) && /Mila/.test(own), "ein Tipp auf die Nachricht: die eigene Karte mit allen, die gratuliert haben", own); await a.shot("aufstieg-gratuliert");
    await clean([a, b], "Aufstieg");
  },
  async feedback(browser){
    const page = await L.open(browser, "tester"); await page.evaluate(() => openSheet()); await sleep(400); await page.locator('#sheet [data-s="__feedback"]').tap(); await sleep(600);
    /* ideas come first: a long wish is kept whole */
    if (!(await has(page, "#idt")) && await has(page, '.fb-ov [data-fbt="ideas"]')){ await page.locator('.fb-ov [data-fbt="ideas"]').tap(); await sleep(500); }
    const long = "Ich und Wolf haben das Problem, dass gewisse Produkte nicht erkannt werden. Falls das nicht geht, bitte eine Fotofunktion einbauen, mit der man die Nährwerte abfotografieren kann, damit sie gespeichert werden.";
    if (ok(await has(page, "#idt"), "Mehr → Feedback öffnet die Ideen")){ await page.fill("#idt", long); await page.locator("#idf button").tap(); await sleep(1200);
      const ideas = await L.table("chess_ideas"); ok(ideas.length === 1 && ideas[0].body === long && ideas[0].title.length <= 120 && /…$/.test(ideas[0].title), "lange Idee: ganzer Text gespeichert, Titel ist der Anfang", JSON.stringify(ideas.map(i => [i.title.length, (i.body || "").length])));
      ok((await txt(page, "#idl")).includes("abfotografieren kann, damit sie gespeichert werden."), "die Liste zeigt den ganzen Text", (await txt(page, "#idl")).slice(0, 200)); await page.shot("ideen"); }
    await clean(page, "Ideen");
    await page.locator('.fb-ov [data-fbt="report"]').tap(); await sleep(600);
    ok(await has(page, "#fbtx"), "Melden öffnet das Formular"); await page.fill("#fbtx", "Test: die Einkaufsliste ist super"); await page.tap("#fbs"); await sleep(1000);
    const f = await L.table("chess_feedback"); ok(f.length === 1 && f[0].name === "Nat Tester" && /Start|home/.test(f[0].info || ""), "Feedback mit Name und Geräte-Info gespeichert", JSON.stringify(f));
    ok(/die Einkaufsliste ist super/.test(await txt(page, "#fbl")), "es steht danach im eigenen Feedback-Log"); await page.shot("feedback"); await clean(page, "Feedback"); await page.context().close();

    /* Fair Play: the owner entered a case for Mila. She gets the screen instead of the app, her NatCoins are gone,
       and only holding the button (not a tap) brings the app back, with 5,000 NatCoins for the fresh start */
    await L.stage("POST", "chess_fairplay", "", {user_id: ID.mila, quote: "Bitte den User Tester aus der App entfernen"});
    const m = await L.open(browser, "mila", {before: () => { try { if (!sessionStorage.getItem("fp-seed")){ sessionStorage.setItem("fp-seed", "1"); const k = "chessnat-v2", st = JSON.parse(localStorage.getItem(k) || "{}"); st.natE = 1234; st.natS = 0; localStorage.setItem(k, JSON.stringify(st)); } } catch(e) {} }});
    await m.waitForSelector(".fpx", {timeout: 8000}).catch(() => {}); await sleep(500);
    const fp = await txt(m, ".fpx"); ok(/Das war nicht okay/.test(fp) && /Tester aus der App entfernen/.test(fp) && /Zusammenhalt/.test(fp), "Fair Play: der Hinweis erscheint mit dem eigenen Satz", fp.slice(0, 200)); await m.shot("fairplay");
    ok(await m.evaluate(() => natBal()) < 1234 && await m.evaluate(() => (S.natS || 0) >= 1234), "Fair Play: die NatCoins von vorher sind weg", JSON.stringify(await m.evaluate(() => [S.natE, S.natS])));
    await m.locator("#fphold").tap(); await sleep(600); ok(await has(m, ".fpx"), "Fair Play: ein kurzer Tipp reicht nicht");
    await m.locator("#fphold").dispatchEvent("pointerdown"); await sleep(1500); ok(await has(m, ".fpx") && !(await has(m, ".fpx2")), "Fair Play: nach 1,5 Sekunden noch nicht frei"); await sleep(2200);
    await m.waitForSelector(".fpx2", {timeout: 5000}).catch(() => {}); await sleep(600);
    const w = await txt(m, ".fpx2"); ok(/zweite Chancen/.test(w) && /5\.000 NatCoins/.test(w), "Fair Play: nach dem langen Drücken kommt der Neustart mit 5.000 NatCoins", w.slice(0, 200)); await m.shot("fairplay-neustart");
    ok(await m.evaluate(() => natBal()) === 5000, "Fair Play: 5.000 NatCoins sind da", String(await m.evaluate(() => natBal())));
    const row = (await L.table("chess_fairplay"))[0]; ok(row && row.status === "sorry" && row.sorry_at, "Fair Play: die Entschuldigung steht in der Datenbank", JSON.stringify(row));
    await m.locator(".fpx2 .newsx-ok").tap(); await sleep(500); await m.reload(); await sleep(4500);
    ok(!(await has(m, ".fpx")) && await m.evaluate(() => natBal()) === 5000, "Fair Play: danach kommt der Hinweis nicht wieder, die NatCoins bleiben");
    await clean(m, "Fair Play"); await m.context().close();

    /* Melden: only the operator sees "Melden" on ideas and feedback. Two taps remove the entry and open a case for its author. */
    await L.stage("DELETE", "chess_fairplay", "id=not.is.null"); await L.stage("DELETE", "chess_ideas", "id=not.is.null"); await L.stage("DELETE", "chess_feedback", "id=not.is.null");
    await L.stage("POST", "chess_ideas", "", {user_id: ID.mila, name: "Mila", title: "Bitte den User Jonas aus der App entfernen"});
    await L.stage("POST", "chess_feedback", "", {user_id: ID.jonas, name: "Jonas", body: "Mila nervt"});
    { const j = await L.open(browser, "jonas"); await j.evaluate(() => openSheet()); await sleep(400); await j.locator('#sheet [data-s="__feedback"]').tap(); await sleep(900);
      if (await has(j, '.fb-ov [data-fbt="ideas"]')){ await j.locator('.fb-ov [data-fbt="ideas"]').tap(); await sleep(700); }
      ok(/Jonas aus der App/.test(await txt(j, "#idl")) && !(await has(j, "[data-rep]")), "Melden: wer nicht Betreiber ist, sieht keinen Melden-Knopf"); await j.context().close(); }
    await fetch(L.BASE + "/__fake/admin?on=1&u=" + ID.tester);
    const ad = await L.open(browser, "tester"); await ad.evaluate(() => News.isAdmin()); await ad.evaluate(() => openSheet()); await sleep(400); await ad.locator('#sheet [data-s="__feedback"]').tap(); await sleep(900);
    if (await has(ad, '.fb-ov [data-fbt="ideas"]')){ await ad.locator('.fb-ov [data-fbt="ideas"]').tap(); await sleep(700); }
    if (ok(await has(ad, '#idl [data-rep^="idea:"]'), "Melden: der Betreiber sieht den Knopf an der Idee")){
      await ad.locator('#idl [data-rep^="idea:"]').tap(); await sleep(500);
      ok(/Wirklich/.test(await txt(ad, '#idl [data-rep^="idea:"]')) && (await L.table("chess_ideas")).length === 1, "Melden: ein Tipp fragt erst nach, es passiert noch nichts"); await ad.shot("melden-sicher");
      await ad.locator('#idl [data-rep^="idea:"]').tap(); await sleep(1200);
      const fp = await L.table("chess_fairplay"); ok(!(await L.table("chess_ideas")).length && !/Jonas aus der App/.test(await txt(ad, "#idl")), "Melden: die Idee ist weg, auch aus der Liste");
      ok(fp.length === 1 && fp[0].user_id === ID.mila && fp[0].quote === "Bitte den User Jonas aus der App entfernen" && fp[0].status === "open", "Melden: Mila bekommt einen Fall mit genau ihrem Satz", JSON.stringify(fp)); }
    await ad.locator('.fb-ov [data-fbt="report"]').tap(); await sleep(900);
    if (ok(await has(ad, '#fbl [data-rep^="feedback:"]'), "Melden: der Knopf steht auch am Feedback")){
      await ad.locator('#fbl [data-rep^="feedback:"]').tap(); await sleep(300); ok(await ad.locator('#fbl [data-shame]').isVisible(), "Melden: beim Nachfragen steht auch „Mit Schande“"); await ad.shot("melden-schande-wahl");
      await ad.locator('#fbl [data-shame]').tap(); await sleep(1200);
      const fp = await L.table("chess_fairplay"); ok(!(await L.table("chess_feedback")).length && fp.length === 2 && fp.some(f => f.user_id === ID.jonas && f.quote === "Mila nervt" && f.shame === true) && fp.some(f => f.user_id === ID.mila && !f.shame), "Melden: Feedback weg, Jonas bekommt einen Fall mit Schande (Mila ohne)", JSON.stringify(fp)); }
    await clean(ad, "Melden"); await ad.context().close(); await fetch(L.BASE + "/__fake/admin?on=0&u=" + ID.tester);
    /* Schande: before the apology Jonas has to ring the bell four times, each time after "Schande!" */
    { const j = await L.open(browser, "jonas", {before: () => { window.__said = []; const sp = {speak: u => window.__said.push(u.text), cancel(){}}; Object.defineProperty(window, "speechSynthesis", {get: () => sp}); }}); await j.evaluate(() => FairPlay.check()); await sleep(1500);
      if (ok(await has(j, "#fpbell") && !(await j.locator("#fphold").isVisible()), "Schande: erst die Glocke, der Entschuldigen-Knopf ist noch nicht da")){
        await j.shot("schande");
        for (let i = 0; i < 4; i++){ await sleep(1300); await j.locator("#fpbell").tap(); }
        await sleep(1700); ok(await j.evaluate(() => window.__said.filter(t => t === "Schande!").length) === 4, "Schande: die Stimme sagt viermal „Schande!“", await j.evaluate(() => JSON.stringify(window.__said)));
        ok(await j.locator("#fphold").isVisible() && !(await has(j, "#fpbell")), "Schande: nach viermal Klingeln kommt der Entschuldigen-Knopf"); await j.shot("schande-fertig"); }
      await clean(j, "Schande"); await j.context().close(); }
  },

  /* ---------- jede Seite einmal öffnen, am Handy und am PC ---------- */
  /* ---------- Briefkasten (Wunsch von Nat): scannen, die KI liest und legt ab, Fristen, Suche, weitergeben ---------- */
  async brief(browser){
    await fetch(L.BASE + "/__fake/admin?u=" + ID.tester + "&on=1");
    const m0 = await L.open(browser, "mila"); await sleep(3500);
    ok(await has(m0, '#tabbar [data-t="tipp"]') && !(await has(m0, '#tabbar [data-t="brief"]')), "ohne Briefkasten: unten bleibt das Tippspiel");
    await clean(m0, "Briefkasten (ohne)"); await m0.context().close();
    const page = await L.open(browser, "tester"); await sleep(3500);
    ok(await has(page, '#tabbar [data-t="brief"]') && !(await has(page, '#tabbar [data-t="tipp"]')), "unten: Briefe statt Tippspiel");
    await page.evaluate(() => openSheet()); await sleep(400);
    ok(await has(page, '#sheet [data-s="tipp"]'), "das Tippspiel steht jetzt unter Mehr"); await page.evaluate(() => { const s = document.getElementById("sheet"); if (s) s.remove(); document.querySelectorAll(".sheet-bg,.sheetbg").forEach(e => e.remove()); });
    await page.goto(L.BASE + "/#brief"); await sleep(2500);
    ok(/Briefkasten ist leer/.test(await txt(page, "#main")), "leerer Briefkasten erklärt, wie es geht", (await txt(page, "#main")).slice(0, 200)); await page.shot("brief-leer");
    /* the letter finder (OpenCV): a white sheet lying askew on a dark table is found, cut out and made straight */
    const det = await page.evaluate(async () => { const c = document.createElement("canvas"); c.width = 1600; c.height = 1200; const x = c.getContext("2d"); x.fillStyle = "#5a3d24"; x.fillRect(0, 0, 1600, 1200);
      for (let i = 0; i < 60; i++){ x.fillStyle = "rgba(0,0,0," + (Math.random() * .15) + ")"; x.fillRect(0, i * 20, 1600, 8); }
      const P = [[420, 180], [1180, 260], [1120, 1100], [360, 1020]]; x.beginPath(); P.forEach((p, i) => x[i ? "lineTo" : "moveTo"](p[0], p[1])); x.closePath(); x.fillStyle = "#f6f4ef"; x.fill();
      x.fillStyle = "#333"; for (let i = 0; i < 14; i++) x.fillRect(480 + i * 3, 300 + i * 50, 500, 10);
      const cv = (await Brief._t.loadCv()).cv, q = Brief._t.findDoc(cv, c, 480), o = q && Brief._t.warp(cv, c, q);
      return {q: q && q.map(p => [Math.round(p.x), Math.round(p.y)]), w: o && o.width, h: o && o.height}; });
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 30;
    ok(det.q && [[420, 180], [1180, 260], [1120, 1100], [360, 1020]].every((p, i) => near(p, det.q[i])) && det.h > det.w, "Brief-Erkennung: schief liegendes Blatt gefunden, alle vier Ecken, gerade ausgeschnitten", JSON.stringify(det));
    /* like a scanner: yellowish paper with a shadow over one half turns white and even, the writing stays dark */
    const sc = await page.evaluate(async () => { const c = document.createElement("canvas"); c.width = 900; c.height = 1200; const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, 900, 0); g.addColorStop(0, "#d9cba2"); g.addColorStop(1, "#8f8466"); x.fillStyle = g; x.fillRect(0, 0, 900, 1200);
      x.fillStyle = "#2a2620"; for (let i = 0; i < 20; i++) x.fillRect(80, 100 + i * 50, 740, 8);
      const px = (cc, X, Y) => [...cc.getContext("2d").getImageData(X, Y, 1, 1).data].slice(0, 3);
      const before = [px(c, 60, 60), px(c, 840, 60)], cv = (await Brief._t.loadCv()).cv, o = Brief._t.enhance(cv, c, false);
      return {before, light: px(o, 60, 60), shade: px(o, 840, 60), ink: px(o, 400, 102)}; });
    const white = p => p.every(v => v > 232) && Math.max(...p) - Math.min(...p) < 12;
    ok(white(sc.light) && white(sc.shade) && sc.ink.every(v => v < 90), "Bild wie gescannt: Papier weiß ohne Gelbstich und Schatten, Schrift dunkel", JSON.stringify(sc));
    /* scanning with the camera (the test camera shows a test picture): two pages, „Nächster Brief“, one page, Fertig. Nobody waits. */
    await page.tap("#bkscan"); await sleep(800);
    ok(await has(page, ".bk-scan #bkhow:not([hidden])"), "beim ersten Mal: kleine Anleitung mit Film"); await page.shot("brief-anleitung");
    await page.tap("#bkgo"); await sleep(2500);
    ok(await page.evaluate(() => { const v = document.querySelector(".bk-vid"); return !!v && v.videoWidth > 0; }), "die Kamera läuft im App-Fenster");
    ok(!(await has(page, "#bknext:not([hidden])")), "ohne Seite noch kein „Nächster Brief“");
    await page.tap("#bkshut"); await sleep(1500); await page.tap("#bkshut"); await sleep(1500);
    ok(/2/.test(await txt(page, "#bkstack")) && await has(page, "#bknext:not([hidden])"), "zwei Seiten aufgenommen, „Nächster Brief“ ist da", await txt(page, "#bkstack")); await page.shot("brief-kamera");
    await page.tap("#bknext"); await sleep(900);
    ok(await has(page, ".bk-scan") && /unterwegs/.test(await txt(page, "#bkhint")), "Nächster Brief: Kamera bleibt an, Brief 1 ist unterwegs", await txt(page, "#bkhint"));
    await page.tap("#bkshut"); await sleep(1500); await page.shot("brief-kamera-2");
    const t0 = Date.now(); await page.tap("#bkdone"); await sleep(300);
    ok(!(await has(page, ".bk-scan")) && !(await has(page, ".kc-ov-full")) && Date.now() - t0 < 2000, "Fertig: sofort zurück im Briefkasten, kein Warten");
    await page.waitForSelector(".bk-note", {timeout: 15000}).catch(() => {}); const nt = await txt(page, ".bk-note"); await page.shot("brief-erfasst");
    ok(/Neue[rn]? Brief/.test(nt) && /hkk/.test(nt), "oben kommt „Neuer Brief erfasst“ mit dem Namen", nt);
    await page.waitForFunction(() => Brief.letters.length >= 2 && Brief.letters.every(l => l.state === "done"), null, {timeout: 15000}).catch(() => {});
    let L1 = await L.table("mail_letters");
    ok(L1.length === 2 && L1.every(l => l.state === "done" && l.user_id === ID.tester && l.folder === "Krankenkasse & Gesundheit/hkk" && l.amount === 84.5 && l.emb && (l.ai || {}).v === 2) && L1.map(l => l.pages).sort().join() === "1,2",
      "zwei Briefe gelesen und abgelegt (2 Seiten und 1 Seite), mit Betrag, Ordner, Suchvektor", JSON.stringify(L1.map(l => [l.pages, l.state, l.folder, l.amount, !!l.emb])));
    ok((await L.table("mail_folders")).some(f => f.path === "Krankenkasse & Gesundheit/hkk" && f.icon === "gesundheit"), "den Ordner hat die KI angelegt, mit eigenem Icon (kein Emoji)");
    let log = await (await fetch(L.BASE + "/__fake/brief-log")).json();
    ok(log.read.slice().sort().join() === "1,2" && log.push.filter(p => !p.failed).length === 2, "jeder Brief einmal gelesen (alle Seiten an die KI), je ein Push „Neuer Brief erfasst“", JSON.stringify({read: log.read, push: log.push}));
    const l2 = L1.find(l => l.pages === 2) || {};
    const pdf = await page.evaluate(async p => { const {data} = await ChessSite.sb.storage.from("briefe").download(p); const t = await data.text(); return {head: t.includes("%PDF-1.4") ? "%PDF-1.4" : t.slice(0, 8), count: (/\/Count (\d+)/.exec(t) || [])[1], imgs: (t.match(/\/DCTDecode/g) || []).length}; }, l2.file_path);
    ok(pdf.head.startsWith("%PDF-1.4") && pdf.count === "2" && pdf.imgs === 2, "ein PDF mit beiden Seiten in Reihenfolge", JSON.stringify(pdf));
    ok(await page.evaluate(() => Brief.letters.every(l => Brief._t.thumbW(l.thumb) >= 330)), "Vorschaubilder scharf (statt 230 jetzt mindestens 330 Pixel breit)", await page.evaluate(() => Brief.letters.map(l => Brief._t.thumbW(l.thumb)).join()));
    await page.locator(".bk-note").click().catch(() => {}); await sleep(900); await closeSheets(page); await sleep(300);
    /* the list: to do, the tabs, own icons instead of emojis */
    ok(/84,50 € überweisen/.test(await txt(page, ".bk-todo")) && /in [45] Tagen fällig/.test(await txt(page, ".bk-todo")), "Zu erledigen: 84,50 € überweisen, in 5 Tagen (kurz vor Mitternacht 4)", await txt(page, ".bk-todo")); await page.shot("brief-liste");
    await page.tap('[data-tb="folders"]'); await sleep(300); ok(/Krankenkasse & Gesundheit/.test(await txt(page, "#bkbody")) && await has(page, "#bkbody .bk-fh .bk-ic svg"), "Ordneransicht zeigt den Ordner mit Icon"); await page.shot("brief-ordner");
    await page.tap('[data-tb="labels"]'); await sleep(300); ok(/Beitrag/.test(await txt(page, "#bkbody")), "Labels zeigen die Schlagwörter"); await page.tap('[data-tb="new"]'); await sleep(300);
    const emo = await page.evaluate(() => (document.querySelector("#main").innerText.match(/\p{Extended_Pictographic}/gu) || []).join(""));
    ok(!emo, "keine Emojis im Briefkasten", emo);
    /* four photos from the gallery in one go, but two letters: the server separates them, each with its own name and PDF */
    /* a photo of a page: white paper with lines of writing on a table */
    const png = Buffer.from((await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 900; c.height = 1200; const x = c.getContext("2d"); x.fillStyle = "#6b4f33"; x.fillRect(0, 0, 900, 1200);
      x.fillStyle = "#f4f1ea"; x.fillRect(90, 80, 720, 1020); x.fillStyle = "#333"; for (let i = 0; i < 16; i++) x.fillRect(150, 160 + i * 55, 560 - (i % 3) * 90, 9); return c.toDataURL("image/png"); })).split(",")[1], "base64");
    let fc = page.waitForEvent("filechooser", {timeout: 5000}).catch(() => null); await page.tap("#bkgal2"); let ch = await fc;
    ok(!!ch && await page.evaluate(() => { const i = document.getElementById("bkfile"); return !!i && i.multiple && !i.hasAttribute("capture"); }), "Galerie-Knopf: mehrere Bilder wählbar");
    if (ch) await ch.setFiles([1, 2, 3, 4].map(i => ({name: "s" + i + ".png", mimeType: "image/png", buffer: png})));
    await page.waitForFunction(() => Brief.letters.length >= 4 && Brief.letters.every(l => l.state === "done"), null, {timeout: 20000}).catch(() => {}); await sleep(600);
    const nt2 = await txt(page, ".bk-note"); await page.shot("brief-getrennt");
    L1 = await L.table("mail_letters"); log = await (await fetch(L.BASE + "/__fake/brief-log")).json();
    const fa = L1.find(l => l.title === "Einkommensteuerbescheid 2025"), hk = L1.filter(l => l.title === "hkk Zahlungserinnerung November" && l.created_at === (fa || {}).created_at)[0];
    ok(L1.length === 4 && fa && hk && fa.pages === 2 && hk.pages === 2 && fa.file_path !== hk.file_path && fa.folder === "Steuern & Finanzamt/Finanzamt Freising", "vier Fotos, zwei Briefe: getrennt, jeder mit eigenem Namen, eigenem PDF und Ordner", JSON.stringify(L1.map(l => [l.title, l.pages, l.folder])));
    ok(/2 neue Briefe erfasst/.test(nt2) && /Einkommensteuerbescheid/.test(nt2), "oben: „2 neue Briefe erfasst“ mit beiden Namen", nt2);
    ok(log.read.includes(4) && log.deleted.length === 1 && !log.files.includes(log.deleted[0]), "alle vier Fotos an die KI, das alte gemeinsame PDF ist weg", JSON.stringify(log));
    const pf = await page.evaluate(async p => { const {data} = await ChessSite.sb.storage.from("briefe").download(p); return (/\/Count (\d+)/.exec(await data.text()) || [])[1]; }, fa && fa.file_path);
    ok(pf === "2", "das PDF des Steuerbescheids hat seine zwei Seiten", pf);
    ok((await L.table("mail_folders")).some(f => f.path === "Steuern & Finanzamt/Finanzamt Freising" && f.icon === "steuer"), "neuer Ordner fürs Finanzamt mit Steuer-Icon");
    await page.waitForFunction(() => Brief.letters.every(l => Brief._t.thumbW(l.thumb) >= 330), null, {timeout: 10000}).catch(() => {});
    ok(await page.evaluate(() => Brief.letters.every(l => Brief._t.thumbW(l.thumb) >= 330)), "auch der abgetrennte Brief hat eine scharfe Vorschau", await page.evaluate(() => Brief.letters.map(l => Brief._t.thumbW(l.thumb)).join()));
    await page.evaluate(() => document.querySelectorAll(".bk-note").forEach(e => e.remove()));
    /* the AI ran out of room in the middle of the text: the letter is still sorted (only the text is missing) */
    await fetch(L.BASE + "/__fake/brief-cut?n=1");
    fc = page.waitForEvent("filechooser", {timeout: 5000}).catch(() => null); await page.tap("#bkgal2"); ch = await fc; if (ch) await ch.setFiles([{name: "c.png", mimeType: "image/png", buffer: png}]);
    await page.waitForFunction(() => Brief.letters.length >= 5 && Brief.letters.every(l => l.state === "done"), null, {timeout: 20000}).catch(() => {});
    L1 = await L.table("mail_letters"); const cut = L1.find(l => (l.ai || {}).cut);
    ok(cut && cut.state === "done" && cut.folder === "Krankenkasse & Gesundheit/hkk" && cut.amount === 84.5, "Antwort der KI abgeschnitten: Brief trotzdem gelesen und abgelegt", JSON.stringify(L1.map(l => [l.title, l.state, (l.ai || {}).cut])));
    /* the app was closed while sending: the letter waits on the phone and goes out at the next start */
    const jid = await page.evaluate(async () => { const c = document.createElement("canvas"); c.width = 600; c.height = 800; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 800);
      const url = c.toDataURL("image/jpeg", .8), id = crypto.randomUUID(); await Brief.Q.put({id, user: ChessSite.getSession().user.id, created_at: new Date().toISOString(), pages: 1, thumb: url, pdf: Brief._t.pdf([{url, w: 600, h: 800}])}); return id; });
    await page.reload(); await sleep(3000); await page.goto(L.BASE + "/#brief"); await page.waitForFunction(id => (Brief.letters.find(l => l.id === id) || {}).state === "done", jid, {timeout: 20000}).catch(() => {});
    ok(((await L.table("mail_letters", "id=eq." + jid))[0] || {}).state === "done" && !(await page.evaluate(() => Brief.Q.mine().then(j => j.length))), "App beim Hochladen geschlossen: beim nächsten Öffnen hochgeladen und gelesen");
    /* letters photographed before (several pages, read the old way) are read once more and separated */
    const oid = await page.evaluate(async () => { const pg = () => { const c = document.createElement("canvas"); c.width = 600; c.height = 800; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 800); return {url: c.toDataURL("image/jpeg", .8), w: 600, h: 800}; };
      const me = ChessSite.getSession().user.id, id = crypto.randomUUID(), path = me + "/" + id + ".pdf";
      await ChessSite.sb.storage.from("briefe").upload(path, Brief._t.pdf([pg(), pg(), pg()]), {contentType: "application/pdf"});
      const {error} = await ChessSite.sb.from("mail_letters").insert({id, user_id: me, scanned_by: me, created_at: "2026-11-28T17:00:00Z", pages: 3, file_path: path, title: "Brief vom 28.11.2026", folder: "Unsortiert", ai: {error: "bad json from google/gemini-2.5-flash"}});
      return error ? "error " + error.message : id; });
    await page.reload(); await sleep(3000); await page.goto(L.BASE + "/#brief"); await page.waitForFunction(() => Brief.letters.length >= 8 && Brief.letters.every(l => l.state === "done"), null, {timeout: 20000}).catch(() => {});
    L1 = await L.table("mail_letters"); const parts = L1.filter(l => l.id === oid || ((l.ai || {}).split || {}).of === oid);
    ok(parts.length === 2 && parts.every(l => l.state === "done" && l.folder !== "Unsortiert") && parts.map(l => l.pages).sort().join() === "1,2", "alter unsortierter Brief: neu gelesen, getrennt und einsortiert", JSON.stringify(parts.map(l => [l.title, l.pages, l.folder])));
    await page.evaluate(() => document.querySelectorAll(".bk-note").forEach(e => e.remove()));
    /* search: words at once, meaning with Enter (with an answer) */
    await page.fill("#bkq", "hkk"); await sleep(300); ok((await page.locator("#bkbody .bk-li").count()) >= 4, "Suche nach Wörtern: die hkk-Briefe sofort", await page.locator("#bkbody .bk-li").count());
    await page.press("#bkq", "Enter"); await page.waitForSelector(".bk-ans p", {timeout: 10000}).catch(() => {});
    ok(/84,50/.test(await txt(page, ".bk-ans")), "Frage mit Enter: Antwort aus den Briefen", await txt(page, ".bk-ans")); await page.shot("brief-suche");
    await page.tap("#bkclr"); await sleep(300);
    /* ticked off: no more reminders */
    await page.locator(".bk-todo [data-tick]").first().tap(); await sleep(900);
    ok((await L.table("mail_letters")).filter(l => l.task_done).length === 1, "abgehakt: als erledigt gespeichert");
    /* open one: the letter itself in its own view (all pages, zoom), not a link that does nothing */
    await page.evaluate(id => { App.go("brief", {id}); }, fa.id); await sleep(1200);
    ok(/Brief vom/.test(await txt(page, ".dsheet")) && /fotografiert/.test(await txt(page, ".dsheet")) && await has(page, ".dsheet .bk-st .bk-ic svg"), "Brief öffnen: Briefdatum, wann fotografiert, Icon statt Emoji", (await txt(page, ".dsheet")).slice(0, 200));
    ok(await page.evaluate(() => (document.querySelector("#bkbig") || {}).src.startsWith("blob:")), "oben die scharfe erste Seite statt der kleinen Vorschau"); await page.shot("brief-detail");
    await page.tap("#bkpdf"); await page.waitForSelector(".bk-view [data-pg]", {timeout: 8000}).catch(() => {}); await sleep(400);
    ok((await page.locator(".bk-view [data-pg]").count()) === 2 && /Seite 1 von 2/.test(await txt(page, "#bkvn")), "Ansehen: beide Seiten in der App, mit Seitenzahl", await txt(page, "#bkvn")); await page.shot("brief-ansicht");
    await page.locator("#bkvsc").dblclick({position: {x: 150, y: 200}}); await sleep(300);
    ok(await page.evaluate(() => parseFloat(document.querySelector("#bkvpg").style.width) > 200), "Doppeltippen zoomt hinein", await page.evaluate(() => document.querySelector("#bkvpg").style.width));
    await page.locator(".bk-view [data-x]").tap(); await sleep(300); ok(!(await has(page, ".bk-view")), "Ansicht schließt");
    ok(await has(page, ".dsheet #bkgive"), "danach ist der Brief noch offen", await page.evaluate(() => App.route + " · " + document.querySelectorAll(".dsheet").length + " Karten · " + location.hash + " · " + [...document.querySelectorAll(".dsheet")].map(d => d.innerText.slice(0, 300).replace(/\s+/g, " ")).join(" | ") + " · Freunde " + (typeof Social !== "undefined" && Social.data && Social.data.friends ? Social.data.friends.length : "?")));
    if (!(await has(page, ".dsheet #bkgive"))){ await page.evaluate(id => Brief._t.sheet && Brief._t.sheet(id), fa.id); await sleep(800); }
    /* hand one to Mila */
    await page.tap("#bkgive"); await sleep(500); await page.locator(".dsheet [data-g]").filter({hasText: "Mila"}).first().tap(); await sleep(1000);
    const L2 = await L.table("mail_letters"); ok(L2.filter(l => l.user_id === ID.mila).length === 1 && L2.filter(l => l.user_id === ID.tester).length === L2.length - 1, "an Mila weitergegeben: der Brief gehört jetzt ihr", JSON.stringify(L2.map(l => l.user_id === ID.mila ? "mila" : "tester")));
    await clean(page, "Briefkasten"); await page.context().close();
    const m1 = await L.open(browser, "mila"); await sleep(3500);
    ok(await has(m1, '#tabbar [data-t="brief"]'), "Mila hat jetzt einen Brief, also auch den Briefkasten");
    await m1.goto(L.BASE + "/#brief"); await sleep(2000); ok(/Einkommensteuerbescheid/.test(await txt(m1, "#bkbody")), "Mila sieht den Brief");
    await clean(m1, "Briefkasten (Mila)"); await m1.context().close();
    await fetch(L.BASE + "/__fake/admin?u=" + ID.tester + "&on=0");
  },

  /* ---------- Brief scannen direkt im Kalorien-Tracker, für alle (Wunsch von Nat, 29.11.2026) ---------- */
  async briefbox(browser){
    const page = await L.open(browser, "mila"); await sleep(3500);
    ok(!(await has(page, '#tabbar [data-t="brief"]')) && await has(page, '#tabbar [data-t="tipp"]'), "Mila hat noch keine Briefe: unten bleibt das Tippspiel");
    await page.evaluate(() => App.go("kcal")); await page.waitForSelector("#kcbrief", {timeout: 8000}).catch(() => {}); await sleep(400);
    ok(/Brief scannen/.test(await txt(page, ".kc-btns #kcbrief")) && !/Frag Nat/.test(await txt(page, ".kc-btns")) && await has(page, "#kcai"), "Kachel „Brief scannen“ statt „Frag Nat“, Frag Nat bleibt als Zeile darunter", await txt(page, ".kc-btns"));
    await page.locator("#kcbrief").scrollIntoViewIfNeeded(); await page.shot("briefbox-kacheln");
    await page.tap("#kcbrief"); await sleep(900);
    ok(await has(page, ".bk-scan"), "ein Tipp: der Scanner ist offen");
    if (await has(page, "#bkgo")) await page.tap("#bkgo"); await sleep(2200);
    await page.tap("#bkshut"); await sleep(1500); await page.tap("#bkdone"); await sleep(400);
    ok(!(await has(page, ".bk-scan")) && ["kcal", "home"].includes(await page.evaluate(() => App.route)) && await has(page, "#kcbrief"), "Fertig: zurück im Kalorien-Tracker, kein Warten", await page.evaluate(() => App.route));
    await page.waitForSelector(".bk-note", {timeout: 15000}).catch(() => {}); await page.shot("briefbox-erfasst");
    ok(/Neuer Brief erfasst/.test(await txt(page, ".bk-note")), "oben: „Neuer Brief erfasst“", await txt(page, ".bk-note"));
    const L1 = await L.table("mail_letters"); ok(L1.length === 1 && L1[0].user_id === ID.mila && L1[0].state === "done", "Mila darf scannen (ohne Freischaltung), der Brief ist ihrer und gelesen", JSON.stringify(L1.map(l => [l.user_id === ID.mila, l.state])));
    ok(await has(page, '#tabbar [data-t="brief"]'), "mit dem ersten Brief kommt unten der Tab „Briefe“");
    await clean(page, "Brief-Kachel"); await page.context().close();
  },

  /* ---------- Tagesplaner (Wunsch von Nat): Tab „Tag“ statt Briefe, einsprechen → Einträge, Routinen mit „Heute mal dran“, Ziele mit Schritten,
     Zeitleiste mit Zeiträumen, Flamme, Erinnerung in der offenen App, nur die eigenen Einträge ---------- */
  async plan(browser){
    const hear = () => { class SR { start(){ SR.cur = this; } stop(){ setTimeout(() => this.onend && this.onend(), 20); } abort(){ this.stop(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = SR; window.__hear = t => { const r = SR.cur; if (r && r.onresult) r.onresult({resultIndex: 0, results: Object.assign([Object.assign([{transcript: t, confidence: .9}], {isFinal: true})], {length: 1})}); }; };
    const page = await L.open(browser, "tester", {route: "#settings", before: hear}); await sleep(1800);
    const items = q => L.table("plan_items", "user_id=eq." + ID.tester + (q || "")), log = () => L.table("plan_log", "user_id=eq." + ID.tester);
    ok(!(await has(page, '#tabbar [data-t="plan"]')), "ohne Einschalten: kein Tab „Tag“");
    await page.waitForSelector("#planSet #plon", {timeout: 8000}).catch(() => {}); await page.locator("#planSet #plon").check(); await sleep(900);
    const pr = (await L.table("plan_profile", "user_id=eq." + ID.tester))[0] || {}; ok(pr.enabled === true, "Einstellungen → Tagesplaner an: gespeichert", JSON.stringify(pr));
    ok(await has(page, '#tabbar [data-t="plan"]') && !(await has(page, '#tabbar [data-t="brief"]')), "unten der Tab „Tag“ (statt Briefe/Tippspiel)", await txt(page, "#tabbar"));
    await page.locator("#planSet #plnm").fill("Nathan"); await page.locator("#planSet #plnm").press("Enter"); await page.locator("#planSet #plnm").blur(); await sleep(700);
    ok(((await L.table("plan_profile", "user_id=eq." + ID.tester))[0] || {}).name === "Nathan", "Name für die Ansprache gespeichert");
    await page.tap('#tabbar [data-t="plan"]'); await page.waitForSelector("#plin", {timeout: 8000}); await sleep(800);
    ok(/Nathan/.test(await txt(page, ".pl-hi")), "oben: Ansprache mit Namen", await txt(page, ".pl-hi"));
    await page.fill("#plin", "Erinnere mich heute um 23:59 an Zahnarzt anrufen und jeden Sonntag Klo putzen"); await page.press("#plin", "Enter");
    for (let i = 0; i < 40 && (await items()).length < 2; i++) await sleep(200); await sleep(300); let I = await items();
    const za = I.find(x => x.title === "Zahnarzt anrufen"), kl = I.find(x => x.title === "Klo putzen");
    const hmOf = await page.evaluate(t => { const d = new Date(t); return d.getHours() + ":" + d.getMinutes(); }, za && za.remind_at);
    ok(za && za.kind === "task" && hmOf === "23:59" && za.source === "voice", "Getippt: Aufgabe mit Erinnerung um 23:59", JSON.stringify(za));
    ok(kl && kl.kind === "habit" && kl.every_days === 7, "und eine Routine „Klo putzen“ jede Woche", JSON.stringify(kl));
    ok(/Steht drin/.test(await txt(page, "#plmsg")) && /Zahnarzt/.test(await txt(page, "#plmsg")), "Antwort oben mit den neuen Einträgen", await txt(page, "#plmsg")); await page.shot("plan-eingetragen");
    /* sprechen */
    await page.tap("#plmic"); await sleep(300); await page.evaluate(() => window.__hear("Ich hab Urlaub")); await sleep(200); await page.tap("#plmic");
    for (let i = 0; i < 40 && !(await items()).some(x => x.kind === "event"); i++) await sleep(200); I = await items(); const ur = I.find(x => x.kind === "event");
    ok(ur && ur.title === "Urlaub" && ur.end_day > ur.start_day, "Gesprochen „Ich hab Urlaub“ → Zeitraum", JSON.stringify(ur));
    await page.locator('[data-pv="heute"]').tap(); await sleep(400);
    ok(/Heute mal dran/i.test(await txt(page, ".pl-card.nudge")) && /Klo putzen/.test(await txt(page, ".pl-card.nudge")), "„Heute mal dran: Klo putzen“", await txt(page, "#plb"));
    ok(/Urlaub/.test(await txt(page, ".pl-ev")), "oben der laufende Zeitraum (Urlaub, noch N Tage)", await txt(page, ".pl-ev")); await page.shot("plan-heute");
    await page.locator(".pl-card.nudge [data-hab]").first().tap(); await sleep(1200);
    const kl2 = (await items("&title=eq.Klo putzen"))[0], lg = await log();
    ok(kl2.last_done && kl2.streak === 1 && lg.length === 1 && lg[0].kind === "habit", "Routine erledigt: zuletzt heute, Serie 1, im Protokoll", JSON.stringify([kl2.last_done, kl2.streak, lg.length]));
    ok((await txt(page, "[data-flame]")) === "1", "Flamme: 1 Tag", await txt(page, "[data-flame]"));
    await page.locator('.pl-row [data-tick="' + za.id + '"]').first().tap(); await sleep(1100);
    ok(!!(await items("&id=eq." + za.id))[0].done_at && (await log()).length === 2, "Aufgabe abgehakt: erledigt und im Protokoll");
    ok(/Geschafft heute/.test(await txt(page, "#plb")), "unten „Geschafft heute“");
    /* rückgängig */
    await page.locator('.pl-row [data-tick="' + za.id + '"]').first().tap(); await sleep(1000);
    ok(!(await items("&id=eq." + za.id))[0].done_at && (await log()).length === 1, "nochmal tippen: wieder offen, aus dem Protokoll raus");
    /* Ziel mit Schritten */
    await page.fill("#plin", "Ich muss einen neuen Job finden"); await page.press("#plin", "Enter");
    for (let i = 0; i < 40 && !(await items()).some(x => x.kind === "goal"); i++) await sleep(200); await sleep(400);
    ok(await page.evaluate(() => Plan.view === "ziele") && /Neuen Job finden/.test(await txt(page, ".pl-goal")), "ein Ziel: die Seite springt zu den Zielen", await txt(page, "#plb"));
    await page.locator("[data-steps]").first().tap(); await page.waitForSelector("#plsgok", {timeout: 8000}).catch(() => {}); await page.shot("plan-schritte");
    await page.tap("#plsgok"); await sleep(1200); const goal = (await items("&kind=eq.goal"))[0], st = (await items()).filter(x => x.goal_id === goal.id);
    ok(st.length === 3, "Schritte vorschlagen → 3 Schritte zum Ziel", JSON.stringify(st.map(x => x.title)));
    await page.locator('.pl-goal [data-tick="' + st[0].id + '"]').first().tap(); await sleep(1200);
    ok((await log()).some(l => l.goal_id === goal.id), "Schritt abgehakt: Zwischenerfolg beim Ziel");
    ok(/1 Zwischenerfolg/.test(await txt(page, ".pl-goal")) && /1 von 3/.test(await txt(page, ".pl-goal")), "Ziel zeigt 1 von 3 Schritten und den Zwischenerfolg", await txt(page, ".pl-goal"));
    await page.fill("#plin", "Lebenslauf aktualisieren"); await page.press("#plin", "Enter"); for (let i = 0; i < 40 && !(await items()).some(x => x.title === "Lebenslauf aktualisieren"); i++) await sleep(200);
    ok(((await items("&title=eq.Lebenslauf aktualisieren"))[0] || {}).goal_id === goal.id, "die KI ordnet eine Aufgabe dem vorhandenen Ziel zu");
    /* Plan meinen Tag */
    await page.locator('[data-pv="heute"]').tap(); await sleep(400); await page.tap("#plday"); await page.waitForSelector(".pl-card.plan", {timeout: 8000}).catch(() => {});
    ok(/Hey Nathan/.test(await txt(page, ".pl-card.plan")) && await page.locator(".pl-card.plan .pl-pick").count() >= 1, "Plan meinen Tag: Satz und was heute dran ist", await txt(page, ".pl-card.plan")); await page.shot("plan-tag");
    /* Routinen: Schnell dazu */
    await page.locator('[data-pv="routinen"]').tap(); await sleep(400); await page.locator('[data-pre="Duschen"]').tap(); await sleep(900);
    ok(((await items("&title=eq.Duschen"))[0] || {}).every_days === 1, "Routine „Duschen“ mit einem Tipp: täglich"); await page.shot("plan-routinen");
    /* Zeitleiste */
    await page.locator('[data-pv="zeit"]').tap(); await sleep(400); const zt = await txt(page, "#plb");
    ok(/Zeiträume/.test(zt) && /Urlaub/.test(zt) && /noch \d+ Tage/.test(zt) && /Heute/.test(zt), "Zeitleiste: Zeiträume und Tag für Tag", zt.slice(0, 200)); await page.shot("plan-zeitleiste");
    /* bearbeiten */
    await page.locator('[data-pv="heute"]').tap(); await sleep(300); await page.locator('#plb [data-it="' + za.id + '"]').first().tap(); await page.waitForSelector("#pltt", {timeout: 5000});
    await page.fill("#pltt", "Zahnarzt anrufen wegen Termin"); await page.locator("#pled button[type=submit]").tap(); await sleep(900);
    ok((await items("&id=eq." + za.id))[0].title === "Zahnarzt anrufen wegen Termin", "Eintrag bearbeiten und speichern");
    /* Erinnerung in der offenen App */
    await page.evaluate(() => Plan.save({kind: "task", title: "Pizza aus dem Ofen", remind_at: new Date(Date.now() + 1500).toISOString(), day: Plan._t.ymd(new Date())}));
    await page.waitForSelector(".pl-note-top", {timeout: 6000}).catch(() => {}); ok(/Pizza aus dem Ofen/.test(await txt(page, ".pl-note-top")), "Erinnerung kommt auf die Sekunde oben in der App", await txt(page, ".pl-note-top"));
    for (let i = 0; i < 20 && !((await items("&title=eq.Pizza aus dem Ofen"))[0] || {}).reminded_at; i++) await sleep(150);
    ok(!!((await items("&title=eq.Pizza aus dem Ofen"))[0] || {}).reminded_at, "und ist danach als erinnert markiert (kein doppelter Push)");
    /* Mehr: Tippspiel bleibt erreichbar */
    await page.tap('#tabbar [data-t="friends"], #tabbar [data-t="more"]').catch(() => {}); await page.evaluate(() => openSheet()); await sleep(400);
    ok(/Tippspiel|Tipping/.test(await txt(page, "#sheet")), "Tippspiel liegt unter „Mehr“", (await txt(page, "#sheet")).slice(0, 200));
    await clean(page, "Tagesplaner"); await page.context().close();
    /* nur die eigenen */
    const m = await L.open(browser, "mila"); await sleep(1500);
    const seen = await m.evaluate(async () => { const r = await ChessSite.sb.from("plan_items").select("id"); return (r.data || []).length; });
    ok(seen === 0, "Mila sieht keinen einzigen Eintrag von Nathan", seen); ok(!(await has(m, '#tabbar [data-t="plan"]')), "bei Mila ändert sich unten nichts");
    await clean(m, "Tagesplaner Mila"); await m.context().close();
  },

  /* ---------- Benachrichtigungen einstellen (Wunsch von Nat): ankreuzen, gilt für alle Geräte, Pflicht-Arten nicht abschaltbar ---------- */
  async benachrichtigung(browser){
    const page = await L.open(browser, "tester", {route: "#settings"}); await sleep(1200);
    await page.waitForSelector("#notifSet [data-nt]", {timeout: 8000}).catch(() => {});
    const t = await txt(page, "#notifSet"); await page.shot("benachrichtigungen");
    ok(/Chat|Chat messages/.test(t) && /Bundesliga/.test(t) && /Haushalt|Household/.test(t), "Einstellungen: Liste der Benachrichtigungen mit Chat, Bundesliga, Haushalt", t.slice(0, 300));
    ok(await page.evaluate(() => { const l = [...document.querySelectorAll("#notifSet .nt-row.lock input")]; return l.length === 3 && l.every(i => i.disabled && i.checked); }), "Einladungen, Neues und Feedback-Antworten sind an und nicht abschaltbar");
    await page.locator('#notifSet [data-nt="messages"]').click(); await sleep(800);
    let n = await L.table("chess_notify"); ok(n.length === 1 && n[0].user_id === ID.tester && n[0].prefs.messages === false, "Chat-Nachrichten aus: für die Person gespeichert", JSON.stringify(n));
    await page.locator('#notifSet [data-ntc="tipp.bl"]').click(); await sleep(800);
    n = await L.table("chess_notify"); ok(n[0].prefs["tipp.bl"] === false && n[0].prefs.messages === false, "Bundesliga-Erinnerung aus, Chat bleibt aus", JSON.stringify(n[0].prefs));
    ok(!(await has(page, '#notifSet [data-ntc="tipp.bl"].on')) && await has(page, '#notifSet [data-ntc="tipp.cl"].on'), "Bundesliga ist abgewählt, Champions League bleibt an");
    await page.locator('#notifSet [data-nt="tipp"]').click(); await sleep(800);
    ok(await page.evaluate(() => [...document.querySelectorAll("#notifSet [data-ntc]")].every(b => b.disabled)), "Tippspiel ganz aus: die Sportarten sind ausgegraut");
    await page.locator('#notifSet [data-nt="k:fpush"]').click(); await sleep(800);
    const kp = (await L.table("kcal_profile", "user_id=eq." + ID.tester))[0] || {}; ok(kp.fpush === false, "„Wenn Freunde essen“ aus: im Kalorien-Profil gespeichert", JSON.stringify([kp.fpush]));
    await page.reload(); await sleep(1500); await page.waitForSelector("#notifSet [data-nt]", {timeout: 8000}).catch(() => {});
    ok(await page.evaluate(() => { const q = s => document.querySelector(s); return !q('#notifSet [data-nt="messages"]').checked && !q('#notifSet [data-nt="tipp"]').checked && !q('#notifSet [data-nt="k:fpush"]').checked && q('#notifSet [data-nt="hearts"]').checked; }), "nach dem Neuladen steht alles noch so da");
    await clean(page, "Benachrichtigungen"); await page.context().close();
  },

  async seiten(browser){
    for (const desktop of [false, true]){
      const page = await L.open(browser, "tester", {desktop}), routes = await page.evaluate(() => Object.keys(Views)), broken = [];
      for (const r of routes){ if (["lobby", "linkgame", "duel", "online", "lesson", "jlevel", "fprofile", "repdrill"].includes(r)) continue;
        await page.evaluate(r => { try { App.go(r); } catch(e) { window.__goErr = String(e && e.stack || e); } }, r); await sleep(450);
        const st = await page.evaluate(() => { const e = window.__goErr; window.__goErr = null; return {e, empty: !document.querySelector("#main").innerText.trim() && !document.querySelector("#main canvas, #main svg, #main img")}; });
        const bad = page.bad.splice(0); if (st.e || st.empty || bad.length) broken.push(r + ": " + (st.e || (st.empty ? "leere Seite" : "") || bad.map(b => b.kind + " " + b.text).join("; ")).slice(0, 200));
        await page.evaluate(() => { document.querySelectorAll(".dsheet [data-dclose]").forEach(b => b.click()); }); }
      ok(!broken.length, (desktop ? "PC" : "Handy") + ": alle " + routes.length + " Seiten öffnen ohne Fehler", broken.join("\n      ")); await clean(page, "Seiten " + (desktop ? "PC" : "Handy"), /kcal_claps/); await page.context().close();
    }
  },

  /* ---------- Start und Home: nichts flackert ---------- */
  async start(browser){
    await fetch(L.BASE + "/__fake/delay?ms=250");
    const page = await L.open(browser, "tester"); const first = await page.evaluate(() => window.__fx);
    ok(first.rebuilds <= 2, "App-Start: die Startseite wird höchstens zweimal aufgebaut (einmal aus dem Handy-Speicher, einmal mit frischen Daten)", JSON.stringify(first));
    await page.tap('#tabbar [data-t="tipp"]'); await sleep(1500); await page.evaluate(() => { window.__fx.fades = 0; window.__fx.rebuilds = 0; }); await page.tap('#tabbar [data-t="home"]'); await sleep(2500);
    const fx = await page.evaluate(() => window.__fx); ok(fx.fades === 1 && fx.rebuilds === 1, "Tipp auf Home: die Seite blendet genau einmal ein und wird einmal aufgebaut (kein Flackern)", JSON.stringify(fx));
    await fetch(L.BASE + "/__fake/delay?ms=0"); await clean(page, "Start und Home"); await page.context().close();
  },

  /* ---------- die Tabellenwerte kommen aus Open Food Facts (Median der Kategorie). Muss der letzte Teil sein: er stellt die Tabelle um ---------- */
  async quelle(browser){
    await fetch(L.BASE + "/__fake/off-cats?on=1");
    const j = await (await fetch(L.BASE + "/api/foods?debug=1")).json(), pe = j.foods.pesto;
    ok(pe && pe.k === 471 && pe.n === 29, "/api/foods: Pesto = Median aus 29 Gläsern der Kategorie (471 kcal), das falsch einsortierte Produkt fliegt raus", JSON.stringify(pe));
    ok(j.miss.includes("nutella") && !j.foods.nutella, "ein Lebensmittel ohne genug Produkte wird als fehlend gemeldet und behält seinen Tabellenwert", JSON.stringify(j.miss).slice(0, 120));
    ok(!j.foods.pasta && !j.miss.includes("pasta") && !j.foods.reis, "was der Bundeslebensmittelschlüssel führt (Nudeln, Reis), wird bei Open Food Facts gar nicht mehr gefragt", JSON.stringify(Object.keys(j.foods)));
    const hear = () => { class SR { start(){ SR.cur = this; } stop(){ setTimeout(() => this.onend && this.onend(), 20); } abort(){ this.stop(); } }
      window.SpeechRecognition = window.webkitSpeechRecognition = SR; window.__hear = t => { const r = SR.cur; if (r && r.onresult) r.onresult({resultIndex: 0, results: Object.assign([Object.assign([{transcript: t, confidence: .9}], {isFinal: true})], {length: 1})}); }; };
    const page = await L.open(browser, "tester", {before: hear}); await page.evaluate(() => KCAL_FOODS.ready);
    ok(await page.evaluate(() => KCAL_FOODS.byId.pesto.k === 471 && KCAL_FOODS.byId.pesto.src.n === 29), "die App übernimmt die Werte von /api/foods (Pesto 471)");
    ok(await page.evaluate(() => { const p = KCAL_FOODS.byId.pasta, b = KCAL_BLS.pasta; return p.k === 346 && p.c === 68.8 && p.src.bls === "E401000" && b.code === "E401000" && KCAL_FOODS.byId.apfel.k === 58 && KCAL_FOODS.byId.nutella.k === 539 && !KCAL_FOODS.byId.nutella.bls; }), "Nudeln und Apfel haben die Werte des Bundeslebensmittelschlüssels (346 und 58 kcal), Nutella bleibt wie es war");
    await page.tap("#main [data-kc-find]"); await sleep(400); await page.keyboard.type("nudeln", {delay: 20}); await page.waitForFunction(() => /Bundeslebensmittel/.test((document.querySelector(".kc-sov") || {}).innerText || ""), null, {timeout: 5000}).catch(() => {});
    const first = await txt(page, ".kc-sres"); ok(/Nudeln, gekocht/.test(first) && /Bundeslebensmittelschlüssel/.test(first) && /150/.test(first), "Suche nennt die Quelle: „Bundeslebensmittelschlüssel“, 150 kcal gekocht", first); await page.shot("quelle-suche"); await page.tap("#kcsx"); await sleep(400);
    const n = (await meals("tester")).length; await page.tap("#main [data-kc-say]"); await sleep(700); await page.evaluate(() => window.__hear("250 g gekochte Nudeln")); await sleep(400);
    if (await page.locator("#kcmic").isVisible().catch(() => false)){ await page.tap("#kcmic"); await sleep(300); } if (await page.locator("#kcvdone").isVisible().catch(() => false)) await page.tap("#kcvdone");
    await page.waitForSelector(".dsheet [data-commit]", {timeout: 8000}); await page.tap(".dsheet [data-commit]");
    for (let i = 0; i < 30 && (await meals("tester")).length === n; i++) await sleep(200); const m = (await meals("tester", "&limit=1"))[0];
    ok(m.items[0].kcal === 376, "Sprechen rechnet mit demselben Wert: 250 g gekocht = 376 kcal (346 ÷ 2,3 × 2,5)", JSON.stringify(m.items[0]));
    await fetch(L.BASE + "/__fake/off-cats?on=0"); await clean(page, "Quelle Open Food Facts"); await page.context().close();
  }
};

(async () => {
  const {browser, stop} = await L.start(); let crashed = 0;
  for (const [name, fn] of Object.entries(PARTS)){
    if (only.length && !only.includes(name)) continue;
    part = name; console.log("\n" + name); await fetch(L.BASE + "/__fake/reset" + (process.env.FAKE_PENDING === "1" ? "?pending=1" : "")); seen = 0;
    try { await fn(browser); } catch(e) { crashed++; ok(false, "Ablauf abgebrochen", String(e && e.message || e).split("\n").slice(0, 4).join(" ")); for (const c of browser.contexts()) await c.close().catch(() => {}); }
  }
  await stop();
  const bad = results.filter(r => !r.ok);
  console.log("\n" + "=".repeat(60) + "\n" + (results.length - bad.length) + " von " + results.length + " Prüfungen bestanden" + (bad.length ? ", " + bad.length + " nicht:" : "."));
  bad.forEach(r => console.log("  ✗ [" + r.part + "] " + r.name + (r.detail ? "\n      " + r.detail : "")));
  console.log("Bilder: " + L.OUT); process.exit(bad.length ? 1 : 0);
})();

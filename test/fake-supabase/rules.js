/* The rules of the real database, rewritten by hand in JavaScript from what the database reported on 2026-11-11:
   CHECK constraints, row level security policies, triggers and the functions behind /rpc.
   "R" is the raw row store ({table: [rows]}), "uid" the signed-in user (null = not signed in). */
const len = v => v == null ? null : [...String(v)].length;
const between = (v, a, b) => v == null || (Number(v) >= a && Number(v) <= b);
const oneOf = (v, list) => v == null || list.includes(v);
const maxLen = (v, n) => v == null || len(v) <= n;
const size = v => v == null ? 0 : Buffer.byteLength(JSON.stringify(v));
const day = d => { const p = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };
const addDays = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return day(d); };

/* CHECK constraints: [constraint name, row => ok] */
const CHECKS = {
  plan_items: [["plan_items_kind_check", r => oneOf(r.kind, ["task", "goal", "habit", "event"])], ["plan_items_title_check", r => String(r.title || "").trim().length >= 1 && len(r.title) <= 120], ["plan_items_note_check", r => maxLen(r.note, 2000)],
    ["plan_items_icon_check", r => maxLen(r.icon, 24)], ["plan_items_every_days_check", r => r.every_days == null || (r.every_days >= 1 && r.every_days <= 365)], ["plan_items_prio_check", r => r.prio >= 0 && r.prio <= 2],
    ["plan_items_source_check", r => oneOf(r.source, ["app", "voice", "claude", "mail", "brief"])], ["plan_items_src_ref_check", r => maxLen(r.src_ref, 200)], ["plan_items_check", r => r.end_day == null || r.start_day == null || r.end_day >= r.start_day]],
  plan_profile: [["plan_profile_name_check", r => maxLen(r.name, 30)]], plan_log: [["plan_log_title_check", r => maxLen(r.title, 120)]],
  chess_duels: [["chess_duels_check", r => r.white !== r.black], ["chess_duels_id_check", r => maxLen(r.id, 40)], ["chess_duels_reason_check", r => maxLen(r.reason, 40)], ["chess_duels_result_check", r => oneOf(r.result, ["1-0", "0-1", "1/2-1/2"])]],
  chess_events: [["chess_events_device_check", r => maxLen(r.device, 12)], ["chess_events_kind_check", r => maxLen(r.kind, 24)], ["chess_events_name_check", r => maxLen(r.name, 64)]],
  chess_feedback: [["chess_feedback_body_check", r => len(r.body) >= 1 && len(r.body) <= 2000], ["chess_feedback_img_check", r => maxLen(r.img, 400000)], ["chess_feedback_info_check", r => maxLen(r.info, 300)], ["chess_feedback_name_check", r => maxLen(r.name, 60)]],
  chess_friends: [["chess_friends_check", r => r.a < r.b], ["chess_friends_check1", r => r.requested_by === r.a || r.requested_by === r.b], ["chess_friends_status_check", r => oneOf(r.status, ["pending", "accepted"])]],
  chess_gifts: [["chess_gifts_kind_check", r => oneOf(r.kind, ["heart", "poop"])]],
  chess_invites: [["chess_invites_code_check", r => /^[a-z0-9]{4,12}$/.test(r.code)], ["chess_invites_status_check", r => oneOf(r.status, ["open", "accepted", "declined", "cancelled"])], ["chess_invites_tc_check", r => maxLen(r.tc, 12)]],
  chess_matches: [["chess_matches_status_check", r => oneOf(r.status, ["live", "done", "void", "disputed"])]],
  chess_messages: [["chess_messages_body_check", r => len(r.body) >= 1 && len(r.body) <= 500]],
  chess_news: [["chess_news_audio_url_check", r => r.audio_url == null || len(r.audio_url) < 500], ["chess_news_body_check", r => len(r.body) >= 1 && len(r.body) <= 300], ["chess_news_title_check", r => len(r.title) >= 1 && len(r.title) <= 80]],
  chess_players: [["chess_players_avatar_size", r => size(r.avatar) < 2000], ["chess_players_handle_format", r => r.handle == null || /^[a-z0-9_]{3,20}$/.test(r.handle)],
    ["chess_players_name_check", r => { const n = len(String(r.name).trim()); return n >= 2 && n <= 24; }], ["chess_players_ratings_size", r => size(r.ratings) < 600], ["chess_players_ref_not_self", r => r.referred_by == null || r.referred_by !== r.id]],
  chess_push: [["chess_push_hour_check", r => between(r.hour, 0, 23)]],
  chess_ratings: [["chess_ratings_cat_check", r => oneOf(r.cat, ["bullet", "blitz", "rapid"])]],
  kcal_body: [["kcal_body_activity_check", r => between(r.activity, 1, 2.5)], ["kcal_body_aim_check", r => oneOf(r.aim, ["lose", "keep", "gain", "muscle", "bulk"])], ["kcal_body_born_check", r => between(r.born, 1900, 2030)],
    ["kcal_body_height_check", r => between(r.height, 100, 250)], ["kcal_body_sex_check", r => oneOf(r.sex, ["m", "f"])], ["kcal_body_weigh_min_check", r => between(r.weigh_min, 0, 1439)], ["kcal_body_weight_check", r => between(r.weight, 25, 400)]],
  kcal_invites: [["kcal_invites_check", r => r.from_id !== r.to_id]],
  kcal_claps: [["kcal_claps_check", r => r.from_id !== r.to_id]],
  /* private.kcal_recipe_stamp: only ingredients with checked values (fixed table, checked database, real product) */
  kcal_recipes: [["kcal_recipes_checked_only", r => Array.isArray(r.items) && r.items.every(e => e && (e.ref || e.code || (e.per && e.per.tab) || e.food))]],
  kcal_meals: [["kcal_meals_emoji_check", r => maxLen(r.emoji, 16)], ["kcal_meals_kcal_check", r => between(r.kcal, 0, 20000)], ["kcal_meals_note_check", r => maxLen(r.note, 500)], ["kcal_meals_said_check", r => maxLen(r.said, 2000)],
    ["kcal_meals_source_check", r => oneOf(r.source, ["voice", "barcode", "manual", "text", "search", "quick"])], ["kcal_meals_title_check", r => len(r.title) >= 1 && len(r.title) <= 120]],
  kcal_profile: [["kcal_profile_goal_check", r => between(r.goal, 800, 7000)], ["kcal_profile_ice_check", r => between(r.ice, 0, 2)],
    ["kcal_profile_pins_ok", r => Array.isArray(r.pins) && r.pins.length <= 12 && size(r.pins) < 60000],
    ["kcal_profile_show_ok", r => r.show == null || (r.show.length >= 1 && r.show.length <= 3 && r.show.every(x => ["kcal", "carbs", "protein", "fat"].includes(x)))]],
  kcal_weights: [["kcal_weights_kg_check", r => between(r.kg, 25, 400)]],
  kv: [["kv_size", r => size(r.data) < 1000000]],
  shop_answers: [["shop_answers_amount_check", r => maxLen(r.amount, 40)], ["shop_answers_answer_check", r => oneOf(r.answer, ["yes", "no", "maybe"])]],
  shop_asks: [["shop_asks_kind_check", r => oneOf(r.kind, ["shop", "home"])]],
  shop_items: [["shop_items_amount_check", r => maxLen(r.amount, 60)], ["shop_items_kind_check", r => oneOf(r.kind, ["product", "dish"])], ["shop_items_name_check", r => len(r.name) >= 1 && len(r.name) <= 120]],
  shop_lists: [["shop_lists_name_check", r => len(r.name) >= 1 && len(r.name) <= 60]],
  tipp_groups: [["tipp_groups_name_check", r => len(r.name) >= 1 && len(r.name) <= 40]],
  tipp_picks: [["tipp_picks_check", r => (r.user_id == null) !== (r.bot == null)], ["tipp_picks_sa_check", r => between(r.sa, 0, 20)], ["tipp_picks_sh_check", r => between(r.sh, 0, 20)], ["tipp_picks_w_check", r => oneOf(r.w, ["a", "b", "d"])]],
  tipp_tips: [["tipp_tips_stake_check", r => between(r.stake, 1, 1000000)]]
};
/* UNIQUE constraints besides the primary keys */
const UNIQUE = {chess_players: [["chess_players_name_lc_key", ["name_lc"]]], tipp_groups: [["tipp_groups_code_key", ["code"]]], tipp_picks: [["tipp_picks_user_event", ["user_id", "event_id"]]], kcal_recipes: [["kcal_recipes_own_name", ["user_id", "name"]]]};
const GENERATED = {chess_players: {name_lc: r => r.name == null ? null : String(r.name).trim().toLowerCase()}};

module.exports = db => {
  const R = db.rows;
  const friends = (a, b) => !!a && !!b && R.chess_friends.some(f => f.status === "accepted" && f.a === (a < b ? a : b) && f.b === (a < b ? b : a));
  const kcalCanSee = (uid, owner) => owner === uid || (R.kcal_profile.some(k => k.user_id === owner && k.enabled && k.share) && friends(owner, uid));
  const shopOwns = (uid, l) => R.shop_lists.some(s => s.id === l && s.owner === uid);
  const shopCan = (uid, l) => shopOwns(uid, l) || R.shop_members.some(m => m.list_id === l && m.user_id === uid);
  const isAdmin = uid => db.admins.includes(uid);
  /* public.kcal_food_key */
  const foodKey = t => String(t || "").replace(/\(.*?\)/g, " ").toLowerCase().replace(/[äöüßéèêàáâíóúñç]/g, ch => "aouseeeaaaiounc"["äöüßéèêàáâíóúñç".indexOf(ch)]).replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60);
  /* Briefkasten: admins, who is in mail_access, and who already has letters */
  /* everyone signed in may scan; the tab comes with the old rule (admins, mail_access, who has letters) */
  const mailAllowed = u => !!u, mailTab = u => !!u && (isAdmin(u) || R.mail_access.some(a => a.user_id === u) || R.mail_letters.some(l => l.user_id === u));
  const vec = t => { try { return JSON.parse(t); } catch(e) { return null; } };
  const own = col => ({all: (r, u) => r[col] === u});
  const T = () => true;
  const homeOwns = (u, g) => R.home_groups.some(x => x.id === g && x.owner === u), homeCan = (u, g) => homeOwns(u, g) || R.home_members.some(m => m.group_id === g && m.user_id === u);

  /* Row level security. select/delete: USING; insert: WITH CHECK; update: {using, check}; "all" covers every command.
     A command without a policy is not allowed at all, exactly like in Postgres. Every policy is for signed-in users. */
  const POLICIES = {
    chess_promos: {select: (r, u) => !!u}, chess_promo_cheers: {select: (r, u) => !!u},
    kcal_portions: {select: (r, u) => r.user_id === u || r.shared, insert: (r, u) => r.user_id === u, update: (r, u) => r.user_id === u, delete: (r, u) => r.user_id === u},
    kv: own("user_id"), chess_push: own("user_id"), chess_notify: own("user_id"), plan_profile: own("user_id"), plan_items: own("user_id"), plan_log: own("user_id"),
    mail_access: {select: (r, u) => r.user_id === u || isAdmin(u)}, mail_folders: own("user_id"),
    mail_letters: {select: (r, u) => r.user_id === u, insert: (r, u) => r.user_id === u && r.scanned_by === u && mailAllowed(u), update: {using: (r, u) => r.user_id === u, check: (r, u) => r.user_id === u}, delete: (r, u) => r.user_id === u}, kcal_body: own("user_id"), kcal_weights: own("user_id"),
    chess_players: {select: T, insert: (r, u) => r.id === u, update: {using: (r, u) => r.id === u, check: (r, u) => r.id === u}},
    home_groups: {select: (r, u) => r.owner === u || homeCan(u, r.id), insert: (r, u) => r.owner === u, update: {using: (r, u) => r.owner === u, check: (r, u) => r.owner === u}, delete: (r, u) => r.owner === u},
    home_members: {select: (r, u) => homeCan(u, r.group_id), insert: (r, u) => homeOwns(u, r.group_id), delete: (r, u) => homeOwns(u, r.group_id) || r.user_id === u},
    home_tasks: {select: (r, u) => homeCan(u, r.group_id), insert: (r, u) => homeCan(u, r.group_id) && r.created_by === u, delete: (r, u) => r.created_by === u || homeOwns(u, r.group_id)},
    home_log: {select: (r, u) => homeCan(u, r.group_id)},
    home_plan_wishes: {insert: (r, u) => r.user_id === u},
    chess_fairplay: {select: (r, u) => r.user_id === u},
    chess_ideas: {select: () => true, insert: (r, u) => r.user_id === u},
    chess_idea_votes: {select: () => true, insert: (r, u) => r.user_id === u, delete: (r, u) => r.user_id === u},
    kcal_own_products: {select: (r, u) => r.user_id === u || r.status !== "bad", insert: (r, u) => r.user_id === u && r.status === "new", update: (r, u) => r.user_id === u},
    home_thanks: {select: (r, u) => R.home_tasks.some(t => t.id === r.task_id && homeCan(u, t.group_id)), insert: (r, u) => r.user_id === u && R.home_tasks.some(t => t.id === r.task_id && homeCan(u, t.group_id) && t.state === "done" && t.done_by !== u)},
    chess_now: {select: (r, u) => r.user_id === u || friends(r.user_id, u), insert: (r, u) => r.user_id === u, update: {using: (r, u) => r.user_id === u, check: (r, u) => r.user_id === u}, delete: (r, u) => r.user_id === u},
    chess_friends: {select: (r, u) => r.a === u || r.b === u, delete: (r, u) => r.a === u || r.b === u, insert: (r, u) => r.requested_by === u && r.status === "pending",
      update: {using: (r, u) => (r.a === u || r.b === u) && r.requested_by !== u, check: r => r.status === "accepted"}},
    chess_duels: {select: (r, u) => r.white === u || r.black === u,
      insert: (r, u) => r.reported_by === u && ((r.result === "1-0" && r.black === u) || (r.result === "0-1" && r.white === u) || (r.result === "1/2-1/2" && (r.white === u || r.black === u)))},
    chess_gifts: {select: (r, u) => r.from_id === u || r.to_id === u,
      insert: (r, u) => r.from_id === u && R.chess_duels.some(d => (d.result === "1-0" && d.white === u && d.black === r.to_id) || (d.result === "0-1" && d.black === u && d.white === r.to_id))},
    chess_invites: {select: (r, u) => r.from_id === u || r.to_id === u, insert: (r, u) => r.from_id === u && r.status === "open" && friends(u, r.to_id),
      update: {using: (r, u) => r.from_id === u || r.to_id === u, check: (r, u) => r.from_id === u || r.to_id === u}},
    chess_messages: {select: (r, u) => r.from_id === u || r.to_id === u, insert: (r, u) => r.from_id === u && r.to_id !== r.from_id && friends(r.from_id, r.to_id),
      update: {using: (r, u) => r.to_id === u, check: (r, u) => r.to_id === u}},
    chess_news: {select: T}, chess_ratings: {select: T}, chess_matches: {select: T}, tipp_events: {select: T}, tipp_leagues: {select: T}, tipp_admins: {select: T},
    tipp_follows: {select: (r, u) => r.user_id === u, insert: (r, u) => r.user_id === u && !R.tipp_leagues.some(l => l.key === r.league && l.builtin), delete: (r, u) => r.user_id === u}, nl_state: {select: T}, tipp_tips: {select: T}, tipp_admins: {select: T},
    chess_events: {insert: (r, u) => r.user_id === u && size(r.meta) < 2000},
    chess_queue: {select: (r, u) => r.user_id === u}, chess_fixes: {select: (r, u) => r.user_id === u},
    chess_feedback: {select: (r, u) => r.user_id === u || isAdmin(u), insert: (r, u) => r.user_id === u, delete: (r, u) => isAdmin(u)},
    kcal_profile: {select: (r, u) => kcalCanSee(u, r.user_id), insert: (r, u) => r.user_id === u, update: {using: (r, u) => r.user_id === u, check: (r, u) => r.user_id === u}},
    kcal_meals: {select: (r, u) => kcalCanSee(u, r.user_id), insert: (r, u) => r.user_id === u, update: {using: (r, u) => r.user_id === u, check: (r, u) => r.user_id === u}, delete: (r, u) => r.user_id === u},
    kcal_invites: {select: (r, u) => r.from_id === u || r.to_id === u, delete: (r, u) => r.from_id === u || r.to_id === u},
    kcal_ice: {select: (r, u) => kcalCanSee(u, r.user_id)},
    kcal_foods: {select: (r, u) => !!u},
    /* the list of gaps: nobody but the operator reads or writes it; players reach it only through the two functions below */
    kcal_gaps: {},
    kcal_recipes: {select: (r, u) => !!u, insert: (r, u) => r.user_id === u, update: {using: (r, u) => r.user_id === u, check: (r, u) => r.user_id === u}, delete: (r, u) => r.user_id === u},
    kcal_claps: {select: (r, u) => r.from_id === u || r.to_id === u, insert: (r, u) => r.from_id === u},
    tipp_picks: {select: (r, u) => r.user_id === u || R.tipp_events.some(e => e.id === r.event_id && (e.state !== "pre" || Date.parse(e.start_at) <= Date.now()))},
    tipp_groups: {}, tipp_members: {},
    shop_lists: {select: (r, u) => r.owner === u || shopCan(u, r.id), insert: (r, u) => r.owner === u, update: {using: (r, u) => r.owner === u, check: (r, u) => r.owner === u}, delete: (r, u) => r.owner === u},
    shop_members: {select: (r, u) => shopCan(u, r.list_id), insert: (r, u) => shopOwns(u, r.list_id), delete: (r, u) => shopOwns(u, r.list_id) || r.user_id === u},
    shop_items: {select: (r, u) => shopCan(u, r.list_id), insert: (r, u) => shopCan(u, r.list_id) && r.added_by === u, update: {using: (r, u) => shopCan(u, r.list_id), check: (r, u) => shopCan(u, r.list_id)}, delete: (r, u) => shopCan(u, r.list_id)},
    shop_asks: {select: (r, u) => shopCan(u, r.list_id), insert: (r, u) => shopCan(u, r.list_id) && r.from_id === u, delete: (r, u) => r.from_id === u},
    shop_answers: {select: (r, u) => R.shop_asks.some(a => a.id === r.ask_id && shopCan(u, a.list_id)), insert: (r, u) => r.user_id === u && R.shop_asks.some(a => a.id === r.ask_id && shopCan(u, a.list_id)),
      update: {using: (r, u) => r.user_id === u, check: (r, u) => r.user_id === u}}
  };

  /* private.kcal_recalc: the flame (days in a row with the goal reached), bridged by streak freezes */
  function kcalRecalc(uid){
    const k = R.kcal_profile.find(p => p.user_id === uid); if (!k) return;
    const today = day(new Date(Date.now() - 4 * 3600e3)), sum = d => R.kcal_meals.filter(m => m.user_id === uid && m.day === d).reduce((s, m) => s + m.kcal, 0);
    const has = d => R.kcal_meals.some(m => m.user_id === uid && m.day === d);
    const hitToday = sum(today) >= k.goal, oldDay = k.flame_day; let d = hitToday ? today : addDays(today, -1), n = 0, last = null;
    for (let i = 0; i < 3650; i++){
      if (has(d) && sum(d) >= k.goal){ if (!last) last = d; n++; } else if (!R.kcal_ice.some(x => x.user_id === uid && x.day === d)) break;
      d = addDays(d, -1);
    }
    if (hitToday && oldDay !== today && n > 0 && n % 7 === 0) k.ice = Math.min(2, k.ice + 1);
    k.flame = n; k.flame_day = last; k.best = Math.max(k.best, n);
  }
  /* AFTER triggers: (op, new row, old row) */
  const TRIGGERS = {
    kcal_meals: (op, n, o) => kcalRecalc((n || o).user_id),
    /* private.kcal_gap_food: a food that arrives in the checked database fills the gap of the same name */
    kcal_foods: (op, n) => { if (op === "INSERT" && n) R.kcal_gaps.forEach(g => { if (g.key === n.key && g.status === "open"){ g.status = "done"; g.food = n.key; } }); },
    /* private.kcal_recipe_stamp: who published it comes from the players table, never from the phone */
    kcal_recipes: (op, n) => { if (n){ const p = R.chess_players.find(x => x.id === n.user_id); n.author = (p && p.name) || "A friend"; } },
    /* private.kcal_own_stamp: who photographed it comes from the players table */
    kcal_own_products: (op, n) => { if (n){ const p = R.chess_players.find(x => x.id === n.user_id); n.author = (p && p.name) || "A friend"; } },
    /* private.kcal_por_stamp: who set the portion; a barcode's portion counts for everybody */
    kcal_portions: (op, n) => { if (n){ const p = R.chess_players.find(x => x.id === n.user_id); n.author = (p && p.name) || "A friend"; n.shared = /^c:/.test(n.key); } },
    kcal_profile: (op, n, o) => { if (op === "INSERT" || (op === "UPDATE" && n.goal !== o.goal)) kcalRecalc(n.user_id); }
  };

  const raise = (message, code = "P0001") => { throw {status: 400, body: {code, message, details: null, hint: null}}; };
  const tippPts = (sport, sh, sa, w, rh, ra, rw) => (sport === "mma" || sport === "lol" || sport === "pm") ? (w == null || rw == null ? null : w === rw ? 3 : 0)
    : sh == null || sa == null || rh == null || ra == null ? null : sh === rh && sa === ra ? 4
    : Math.sign(sh - sa) === Math.sign(rh - ra) && rh !== ra && sh - sa === rh - ra ? 3 : Math.sign(sh - sa) === Math.sign(rh - ra) ? 2 : 0;
  const evPts = (e, sh, sa, w, final = true) => e.state === "canc" || (final && e.state !== "post") || e.state === "pre" ? null
    : tippPts(e.sport, sh, sa, w, e.meta && e.meta.reg ? Number(e.meta.reg[0]) : e.score_h, e.meta && e.meta.reg ? Number(e.meta.reg[1]) : e.score_a, e.state === "post" ? (e.meta && e.meta.winner) || null : null);
  const player = id => R.chess_players.find(p => p.id === id);
  const PT = ["iron", "bronze", "silver", "gold", "platinum", "emerald", "diamond", "master", "grandmaster", "challenger"], PLO = [400, 1010, 1316, 1517, 1713, 1900, 2153, 2404, 2672, 2782];

  /* the functions behind /rest/v1/rpc. Anything in the real database that the app doesn't call answers with a plain default. */
  /* the household functions of supabase/schema_home.sql, in the same order of thought. The real database starts the asking in an
     insert trigger and a cron job; here the test calls home_tick() for that. */
  const homePeople = g => { const x = R.home_groups.find(y => y.id === g); return x ? [x.owner].concat(R.home_members.filter(m => m.group_id === g && m.user_id !== x.owner).map(m => m.user_id)) : []; };
  const homeLog = (t, u, what) => R.home_log.push({id: R.home_log.length + 1, group_id: t.group_id, task_id: t.id, title: t.title, emoji: t.emoji, user_id: u, what, at: db.now()});
  const homeAsk = t => { if (["done", "skipped", "taken"].includes(t.state)) return; const L = R.home_log.filter(l => l.group_id === t.group_id), lastDone = u => Math.max(0, ...L.filter(l => l.user_id === u && l.what === "done").map(l => Date.parse(l.at)));
    const owes = u => { const mine = L.filter(l => l.user_id === u), d = mine.map(l => l.what).lastIndexOf("done"); return mine.slice(d + 1).some(l => l.what !== "done"); };
    const done = u => L.filter(l => l.user_id === u && l.what === "done").length;
    const c = homePeople(t.group_id).filter(u => !(t.passed || []).includes(u)).sort((a, b) => (owes(b) ? 1 : 0) - (owes(a) ? 1 : 0) || done(a) - done(b) || lastDone(a) - lastDone(b));
    if (!c.length) Object.assign(t, {state: "open", asked: null, asked_at: db.now()}); else Object.assign(t, {state: "asked", asked: c[0], asked_at: db.now()}); };
  const homeStart = t => { if (t.state !== "wait") return; if (t.everyone) Object.assign(t, {state: "open", asked_at: db.now()}); else homeAsk(t); };
  const homeTask = (u, id) => { if (!u) raise("not signed in"); const t = R.home_tasks.find(x => x.id === id); if (!t || !homeCan(u, t.group_id)) raise("no such task"); return t; };
  const RPC = {
    /* a picture of the front for a photographed pack that has none yet; never replaces one */
    kcal_own_pic(u, {p_code, p_pic}){ if (!u) raise("not signed in"); const l = R.kcal_own_products.filter(x => x.code === p_code && !x.pic && x.status !== "bad"); l.forEach(x => { x.pic = p_pic; }); return l.length > 0; },
    home_can: (u, a) => homeCan(u, a.g), home_owns: (u, a) => homeOwns(u, a.g),
    home_tick(){ R.home_tasks.filter(t => t.state === "wait" && Date.parse(t.ask_at) <= Date.now()).forEach(homeStart); return null; },
    home_answer(u, {p_task, p_yes}){ const t = homeTask(u, p_task); if (["done", "skipped"].includes(t.state)) return "closed";
      if (p_yes){ if (t.state === "taken") return t.taken_by === u ? "taken" : "gone"; Object.assign(t, {state: "taken", taken_by: u, taken_at: db.now(), asked: null, reminded_at: null}); return "taken"; }
      if (t.state === "taken" && t.taken_by === u){ homeLog(t, u, "pass"); Object.assign(t, {state: "wait", taken_by: null, taken_at: null, passed: (t.passed || []).concat(u)}); homeAsk(t); return "passed"; }
      if (t.state === "asked" && t.asked === u){ homeLog(t, u, "pass"); t.passed = (t.passed || []).concat(u); homeAsk(t); return "passed"; }
      if (t.state === "open"){ if (!(t.passed || []).includes(u)) t.passed = (t.passed || []).concat(u); return "passed"; }
      return "not yours"; },
    home_done(u, {p_task}){ const t = homeTask(u, p_task); if (t.state === "done") return "done"; Object.assign(t, {state: "done", done_by: u, done_at: db.now(), asked: null}); homeLog(t, u, "done");
      if (t.kind === "repeat" && t.every_days){ let na = Date.parse(t.ask_at) + t.every_days * 864e5; while (na <= Date.now()) na += t.every_days * 864e5;
        R.home_tasks.push(Object.assign({}, t, {id: require("crypto").randomUUID(), state: "wait", asked: null, asked_at: null, passed: [], taken_by: null, taken_at: null, reminded_at: null, done_by: null, done_at: null, img: null, ask_at: new Date(na).toISOString(), created_at: db.now()})); }
      return "done"; },
    kcal_can_see: (u, a) => kcalCanSee(u, a.owner), shop_can: (u, a) => shopCan(u, a.l), shop_owns: (u, a) => shopOwns(u, a.l),
    news_is_admin: u => isAdmin(u), push_config: () => ({}), events_summary: () => [],
    mail_allowed: u => mailAllowed(u), mail_tab: u => mailTab(u),
    mail_search(u, {q, n}){ const v = vec(q); if (!u || !v) return []; const cos = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++){ s += a[i] * (b[i] || 0); x += a[i] * a[i]; y += (b[i] || 0) * (b[i] || 0); } return s / (Math.sqrt(x * y) || 1); };
      return R.mail_letters.filter(l => l.user_id === u && l.emb).map(l => ({id: l.id, score: cos(v, vec(l.emb) || [])})).sort((a, b) => b.score - a.score).slice(0, Math.min(Math.max(n || 8, 1), 30)); },
    /* gelesen: der Push „Neuer Brief erfasst“ (die Attrappe merkt ihn sich nur, für die Tests) */
    mail_read_done(u, {p_ids, p_failed}){ const L = R.mail_letters.filter(l => (p_ids || []).includes(l.id) && l.user_id === u); if (!u || !L.length) return 0;
      (global.__mailPush = global.__mailPush || []).push({to: u, failed: !!p_failed, title: p_failed ? "Brief gespeichert, aber nicht gelesen" : L.length === 1 ? "Neuer Brief erfasst" : L.length + " neue Briefe erfasst", body: L.map(l => l.title).join(" · ")}); return L.length; },
    mail_give(u, {p_id, p_to}){ const l = R.mail_letters.find(x => x.id === p_id && x.user_id === u); if (!l) return "not_found"; if (!p_to || p_to === u) return "invalid"; if (!friends(u, p_to)) return "not_friends";
      l.user_id = p_to; l.remind_stage = 0; if (!R.mail_folders.some(f => f.user_id === p_to && f.path === l.folder)) R.mail_folders.push({user_id: p_to, path: l.folder, emoji: null, icon: null, about: null, created_at: db.now()}); return "ok"; },
    /* public.kcal_foods_lookup: reads the checked foods by name, never writes */
    kcal_foods_lookup(u, {names}){ if (!u) raise("Bitte anmelden"); if (!Array.isArray(names) || names.length > 40) return [];
      const key = foodKey;
      return names.map(n => R.kcal_foods.find(x => x.key === key(n)) || null); },
    /* public.kcal_gap_note: what could only be estimated is noted by name (never by person); a gap that is filled already answers with the checked food */
    kcal_gap_note(u, {items}){ if (!u) raise("Bitte anmelden"); if (!Array.isArray(items) || items.length > 30) return [];
      return items.map(e => { const nm = String((e && e.name) || "").replace(/\s+/g, " ").trim().slice(0, 80), k = foodKey(nm); if (nm.length < 2 || k.length < 2) return null;
        const F = R.kcal_foods.find(x => x.key === k); if (F) return {key: k, food: F};
        const G = R.kcal_gaps.find(x => x.key === k);
        if (G){ G.uses++; G.last_at = db.now(); if (G.status === "skipped") return null; return {key: k, food: (G.status === "done" && R.kcal_foods.find(x => x.key === G.food)) || null}; }
        R.kcal_gaps.push({key: k, name: nm, product: String((e && e.product) || "").trim().slice(0, 80) || null, uses: 1, status: "open", food: null, note: null, created_at: db.now(), last_at: db.now()}); return {key: k, food: null}; }); },
    /* public.kcal_gaps_resolved: per key null (still open), {skip: true} or the checked food. Reads only */
    kcal_gaps_resolved(u, {keys}){ if (!u || !Array.isArray(keys) || keys.length > 40) return [];
      return keys.map(k => { const G = R.kcal_gaps.find(x => x.key === k); return !G ? null : G.status === "skipped" ? {skip: true} : G.status === "done" ? R.kcal_foods.find(x => x.key === G.food) || null : null; }); },
    /* public.fairplay_report: operator only; deletes the idea/feedback and opens a case for its author (unless one is open) */
    fairplay_report(u, {src, rid, shame}){ if (!isAdmin(u)) raise("not allowed"); const T = src === "idea" ? "chess_ideas" : src === "feedback" ? "chess_feedback" : null; if (!T) raise("unknown source");
      const r = R[T].find(x => x.id === rid); if (!r) raise("not found"); if (r.user_id === u) raise("own entry");
      if (T === "chess_ideas") R.chess_idea_votes.filter(v => v.idea_id === rid).forEach(v => db.remove("chess_idea_votes", v)); db.remove(T, r);
      if (!r.user_id) return "removed"; if (R.chess_fairplay.some(f => f.user_id === r.user_id && f.status === "open")) return "already";
      R.chess_fairplay.push({id: require("crypto").randomUUID(), user_id: r.user_id, quote: String(src === "idea" ? r.body || r.title : r.body).trim().slice(0, 300), status: "open", created_at: db.now(), sorry_at: null, shame: !!shame}); return "warned"; },
    fairplay_sorry(u, a){ const f = R.chess_fairplay.find(x => x.id === a.fid && x.user_id === u && x.status === "open"); if (!f) return false; f.status = "sorry"; f.sorry_at = new Date().toISOString(); return true; },
    kcal_buy_ice(u){ if (!u) raise("Bitte anmelden"); const k = R.kcal_profile.find(p => p.user_id === u); if (!k || k.ice >= 2) raise("Du hast schon zwei"); k.ice++; return k.ice; },
    kcal_invite(u, {target}){
      if (!u || !target || target === u) return "invalid"; if (!friends(u, target)) return "not_friends";
      if (R.kcal_profile.some(k => k.user_id === target && k.enabled)) return "already";
      const ex = R.kcal_invites.find(i => i.from_id === u && i.to_id === target); if (ex && Date.now() - Date.parse(ex.created_at) < 20 * 3600e3) return "sent";
      if (ex) ex.created_at = db.now(); else R.kcal_invites.push({from_id: u, to_id: target, created_at: db.now()}); return "ok";
    },
    tipp_pick(u, {p_event, p_h = null, p_a = null, p_w = null}){
      if (!u) raise("not signed in"); const ev = R.tipp_events.find(e => e.id === p_event); if (!ev) raise("no such event");
      if (ev.state !== "pre" || Date.parse(ev.start_at) <= Date.now()) raise("closed");
      if (ev.sport === "fb"){ if (p_h == null || p_a == null || p_h < 0 || p_h > 20 || p_a < 0 || p_a > 20) raise("bad score"); p_w = null; }
      else if (ev.sport === "lol" || ev.sport === "pm" || (ev.sport === "mma" && !/\bTBA\b/i.test(ev.home + " " + ev.away))){ if (!(["a", "b"].includes(p_w) || (p_w === "d" && ev.meta && String(ev.meta.draw) === "true"))) raise("bad pick"); p_h = p_a = null; }
      else raise("not tippable");
      let r = R.tipp_picks.find(p => p.user_id === u && p.event_id === p_event);
      if (r) Object.assign(r, {sh: p_h, sa: p_a, w: p_w, updated_at: db.now()});
      else { r = {id: db.nextId("tipp_picks"), user_id: u, bot: null, event_id: p_event, sh: p_h, sa: p_a, w: p_w, created_at: db.now(), updated_at: db.now()}; R.tipp_picks.push(r); }
      return {event_id: r.event_id, sh: r.sh, sa: r.sa, w: r.w, updated_at: r.updated_at};
    },
    /* supabase/tipp_hand.sql: an admin enters the result of a game whose source is "hand" */
    tipp_result(u, {p_event, p_w}){
      if (!u || !R.tipp_admins.some(a => a.user_id === u)) raise("forbidden"); const ev = R.tipp_events.find(e => e.id === p_event); if (!ev) raise("no such event");
      if (!(ev.meta && ev.meta.src && ev.meta.src.kind === "hand")) raise("not by hand");
      if (p_w === "x") Object.assign(ev, {state: "canc", settled: true, clock: "abgesagt", meta: Object.assign({}, ev.meta, {winner: null}), updated_at: db.now()});
      else { if (Date.parse(ev.start_at) > Date.now()) raise("not started"); if (!(["a", "b"].includes(p_w) || (p_w === "d" && ev.meta && String(ev.meta.draw) === "true"))) raise("bad result");
        Object.assign(ev, {state: "post", settled: true, clock: "Ende", meta: Object.assign({}, ev.meta, {winner: p_w, by: u, pp: true}), updated_at: db.now()}); }
      return {id: ev.id, state: ev.state, winner: ev.meta.winner};
    },
    tipp_table(){
      const g = new Map();
      R.tipp_picks.forEach(p => { const e = R.tipp_events.find(x => x.id === p.event_id); if (!e) return; const k = (p.user_id || "") + "|" + (p.bot || ""), pl = player(p.user_id), pts = evPts(e, p.sh, p.sa, p.w);
        const o = g.get(k) || {uid: p.user_id, bot: p.bot, name: pl ? pl.name : p.bot === "ki" ? "Nat-KI" : "?", avatar: pl ? pl.avatar : null, pts: 0, exact: 0, n: 0, open: 0}; g.set(k, o);
        if (pts != null){ o.pts += pts; o.n++; if ((e.sport === "fb" && pts === 4) || ((e.sport === "mma" || e.sport === "lol" || e.sport === "pm") && pts === 3)) o.exact++; } else if (e.state !== "canc") o.open++; });
      return [...g.values()].sort((a, b) => b.pts - a.pts || b.exact - a.exact || a.n - b.n);
    },
    tipp_event_picks(u, {p_event}){
      const ev = R.tipp_events.find(e => e.id === p_event); if (!ev) return [];
      const row = (p, pts, final) => { const pl = player(p.user_id); return {uid: p.user_id, bot: p.bot, name: pl ? pl.name : p.bot === "ki" ? "Nat-KI" : "?", avatar: pl ? pl.avatar : null, sh: p.sh, sa: p.sa, w: p.w, pts, final}; };
      const mine = R.tipp_picks.filter(p => p.event_id === p_event);
      if (ev.state === "pre" && Date.parse(ev.start_at) > Date.now()) return mine.filter(p => p.user_id === u).map(p => row(p, null, false));
      return mine.map(p => row(p, evPts(ev, p.sh, p.sa, p.w, false), ev.state === "post")).sort((a, b) => (b.pts == null ? -1 : b.pts) - (a.pts == null ? -1 : a.pts) || a.name.localeCompare(b.name));
    },
    tipp_claim(u){ if (!u) return {sum: 0, n: 0}; const c = R.tipp_tips.filter(t => t.user_id === u && !t.claimed && ["won", "void"].includes(t.status)); c.forEach(t => { t.claimed = true; });
      return {sum: c.reduce((s, t) => s + t.payout, 0), n: c.length, won: c.filter(t => t.status === "won").length}; },
    /* Song raten: the ranking (kept in memory, like supabase/song_stats.sql) */
    song_add(u, {p_won, p_heard, p_right, p_pts, p_ms, p_genres}){ if (!u || !(p_heard > 0)) return null; R.__song = R.__song || {};
      const S = R.__song[u] = R.__song[u] || {games: 0, won: 0, heard: 0, right_n: 0, pts: 0, ms_sum: 0, ms_n: 0, best_ms: null, genres: {}}, ms = (p_ms || []).filter(x => x >= 150 && x <= 60000);
      S.games++; S.won += p_won > 0 ? 1 : 0; S.heard += Math.min(60, p_heard); S.right_n += Math.min(p_heard, p_right || 0); S.pts += Math.max(0, Math.min(600, p_pts || 0));
      S.ms_sum += ms.reduce((a, b) => a + b, 0); S.ms_n += ms.length; if (ms.length) S.best_ms = Math.min(S.best_ms == null ? 1e9 : S.best_ms, ...ms);
      Object.entries(p_genres || {}).forEach(([k, v]) => { const c = S.genres[k] || [0, 0]; S.genres[k] = [c[0] + (+v[0] || 0), c[1] + (+v[1] || 0)]; }); return null; },
    song_board: () => Object.entries(R.__song || {}).map(([uid, S]) => { const pl = player(uid); return {uid, name: pl ? pl.name : "?", avatar: pl ? pl.avatar : null, games: S.games, won: S.won, heard: S.heard, right_n: S.right_n, pts: S.pts, avg_ms: S.ms_n ? Math.round(S.ms_sum / S.ms_n) : null, best_ms: S.best_ms, genres: S.genres}; }).sort((a, b) => b.pts - a.pts),
    /* promotions (like supabase/promos.sql): a new tier once, everyone sees it and can congratulate */
    promo_add(u, {p_kind, p_tier, p_from, p_rating}){ const i = PT.indexOf(p_tier);
      if (!u || i < 1 || !["puzzle", "bullet", "blitz", "rapid"].includes(p_kind) || !(p_rating >= PLO[i])) return null;
      if (R.chess_promos.some(x => x.user_id === u && x.kind === p_kind && PT.indexOf(x.tier) >= i)) return null;
      const f = PT.indexOf(p_from), r = {id: db.nextId("chess_promos"), user_id: u, kind: p_kind, tier: p_tier, from_tier: f >= 0 && f < i ? p_from : null, rating: p_rating, created_at: db.now()};
      R.chess_promos.push(r); db.emit("chess_promos", "INSERT", r); return r.id; },
    promo_feed: u => !u ? [] : R.chess_promos.slice().reverse().map(p => { const pl = player(p.user_id), cs = R.chess_promo_cheers.filter(c => c.promo_id === p.id);
      return {id: p.id, uid: p.user_id, name: pl ? pl.name : "?", avatar: pl ? pl.avatar : null, kind: p.kind, tier: p.tier, from_tier: p.from_tier, rating: p.rating, created_at: p.created_at,
        cheers: cs.length, mine: cs.some(c => c.user_id === u), by: cs.map(c => { const q = player(c.user_id); return {uid: c.user_id, name: q ? q.name : "?", avatar: q ? q.avatar : null}; })}; }),
    promo_cheer(u, {p_id}){ const p = R.chess_promos.find(x => x.id === +p_id); if (!u || !p || p.user_id === u) return null;
      if (!R.chess_promo_cheers.some(c => c.promo_id === p.id && c.user_id === u)){ const c = {promo_id: p.id, user_id: u, owner: p.user_id, created_at: db.now()}; R.chess_promo_cheers.push(c); db.emit("chess_promo_cheers", "INSERT", c); }
      return R.chess_promo_cheers.filter(c => c.promo_id === p.id).length; },
    tipp_board: () => [], tipp_board_group: () => [], tipp_groups_mine: () => [], tipp_event_tips: () => [], tipp_lines: () => [],
    ranked_me: u => R.chess_ratings.filter(r => r.user_id === u).map(r => ({cat: r.cat, r: Math.round(r.r), rd: Math.round(r.rd), games: r.games, w: r.w, d: r.d, l: r.l, peak: r.peak})),
    ranked_lobby: () => ({}), ranked_top: () => [], ranked_leave: () => null, ranked_queue: () => ({status: "waiting"}), ranked_report: () => ({status: "ok"}),
    nudge_turn: () => null, news_reshow: () => null, news_delete: () => null, news_broadcast: () => 0, news_post: () => db.nextId("chess_news"), news_post_v: () => db.nextId("chess_news"),
    chess_gift_send: (u, {targets}) => (targets || []).filter(t => friends(u, t)).length
  };
  return {CHECKS, UNIQUE, GENERATED, POLICIES, TRIGGERS, RPC};
};

/* State, and everything derived from quest progress. Progress lives on the server, so every device shares it;
   what's on screen (map, tab, layers) stays with this browser. */
(function () {
  "use strict";
  const KEY = "raidsheet.v2";
  const SAVED = ["map", "tab", "filter", "kappa", "layers", "base", "loot", "best", "follow", "gun", "gunOwn", "gunGoal", "gunRecent", "kit", "gunView", "stash", "runAs", "runMin", "raidMin", "deep", "deepKnown", "duo", "voice", "voiceVol"];
  const PROGRESS = ["level", "faction", "tracked", "done", "failed", "objDone", "plan", "packed", "without", "got", "hide", "ll"];

  const state = {
    ready: false, mode: "regular", map: "ground-zero", tab: "quests", quest: null, hover: null, objective: null,
    level: null, faction: null, tracked: [], done: [], failed: [], objDone: [], plan: {}, packed: [], without: [], got: {}, hide: {}, keep: "all", keepFind: "", keepOpen: null, keepLater: false, station: null,
    filter: "tracked", kappa: false, search: "",
    layers: { exits: true, scavExits: false, spawns: false, scavs: false, bosses: false, locks: false, hazards: true, switches: false, guns: false, transits: false, btr: false, heat: false, un: true },
    loot: [], item: null, floor: null, base: "both", spot: null, ruler: null, open: null, bare: false, follow: true,
    gun: null, gunOwn: {}, gunGoal: "recoil", gunRecent: [], gunFind: "", gunSays: null, kit: null, gunView: "gun", ll: {}, stash: null, stashOpen: false, stashSays: null, runAs: "pmc", runMin: 15, raidMin: 15,
    deep: false, deepBusy: false, deepKnown: false, duo: false, pinging: null, aiming: false, door: null, voice: false, voiceVol: 1,
    me: null, code: null, picking: false, drill: null, best: {}, live: null, owner: false, toasts: [], getting: false, later: 0,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    for (const k of SAVED) if (saved[k] !== undefined) state[k] = k === "layers" ? Object.assign(state.layers, saved[k]) : saved[k];
  } catch { /* storage can be blocked; the app still works for the visit */ }

  const subs = new Set();
  let queued = false;
  function emit() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; subs.forEach((f) => f(state)); });
  }
  // Only what changed is written, on top of what's there: another open tab may have saved something newer.
  function save(keys) {
    const mine = keys.filter((k) => SAVED.includes(k)); if (!mine.length) return;
    try { const had = JSON.parse(localStorage.getItem(KEY) || "{}"); for (const k of mine) had[k] = state[k]; localStorage.setItem(KEY, JSON.stringify(had)); } catch { /* see above */ }
  }
  let onProgress = () => {};
  // A gun, kit or trader level changed in one tab shows in the others too.
  addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try { const now = JSON.parse(e.newValue); for (const k of ["gun", "gunOwn", "gunRecent", "gunGoal", "gunView", "kit", "ll"]) if (k in now) state[k] = now[k]; emit(); } catch { /* not ours */ }
  });
  function set(patch) {
    Object.assign(state, patch); save(Object.keys(patch)); emit();
    const mine = Object.fromEntries(Object.entries(patch).filter(([k]) => PROGRESS.includes(k)));
    if (Object.keys(mine).length) onProgress(mine);
  }
  // Progress that came from the server: take it as it is, without sending it back.
  function adopt(p) { for (const k of PROGRESS) if (k in p) state[k] = p[k]; state.got = state.got || {}; state.hide = state.hide || {}; state.ll = state.ll || {}; emit(); }

  // --- game data, swappable when a live refresh lands
  const db = {};
  function load(data) {
    db.stamp = data.stamp; db.items = data.items; db.traders = data.traders;
    db.maps = data.maps; db.quests = data.quests; db.art = data.art; db.hot = data.hot; db.goons = data.goons; db.hideout = data.hideout || [];
    db.map = Object.fromEntries(data.maps.map((m) => [m.slug, m]));
    db.quest = Object.fromEntries(data.quests.map((q) => [q.id, q]));
    db.next = {};
    for (const q of data.quests) for (const [id] of q.req || []) (db.next[id] = db.next[id] || []).push(q.id);
    if (!db.map[state.map]) state.map = data.maps[0].slug;
    if (state.quest && !db.quest[state.quest]) state.quest = null;
    emit();
  }

  const HAND_IN = new Set(["giveItem", "giveQuestItem", "sellItem", "traderLevel", "traderStanding", "taskStatus", "skill", "buildWeapon", "globalVariable", "dialogue"]);
  const VERB = {
    visit: "Go to", findQuestItem: "Pick up", findItem: "Find", plantItem: "Stash", plantQuestItem: "Stash", mark: "Mark",
    shoot: "Kill", extract: "Extract", useItem: "Use", giveItem: "Hand in", giveQuestItem: "Hand in", buildWeapon: "Build",
  };
  const GLYPH = {
    visit: "flag", findQuestItem: "bag", findItem: "bag", plantItem: "stash", plantQuestItem: "stash", mark: "beacon",
    shoot: "cross", extract: "exit", giveItem: "hand", giveQuestItem: "hand", sellItem: "hand", buildWeapon: "tool",
  };

  // Keys a quest needs on one map: [{any: [item ids], o}]. `left` leaves out finished steps: true for yours, or your own check.
  function keysFor(q, slug, left) {
    const out = [];
    for (const o of q.obj) {
      if (!o.k || (left && (typeof left === "function" ? !left(o) : objDone(q, o))) || (o.maps.length && !o.maps.includes(slug))) continue;
      for (const any of o.k) {
        const id = any.slice().sort().join();
        if (!out.some((x) => x.id === id)) out.push({ id, any, o });
      }
    }
    return out;
  }
  const isDone = (id) => state.done.includes(id);
  const isTracked = (id) => state.tracked.includes(id);
  const objDone = (q, o) => isDone(q.id) || state.objDone.includes(o.id);

  // Why can't this quest be picked up yet? An empty list means it is open.
  function blockers(q) {
    const out = [];
    if (state.level && q.lv > state.level) out.push({ level: q.lv });
    for (const [id, st] of q.req || []) {
      if (isDone(id)) continue;
      if (st.includes("active") && isTracked(id)) continue;
      if (st.length === 1 && st[0] === "failed") continue; // can't be known here; shown as a note instead
      if (db.quest[id]) out.push({ quest: id, active: st.includes("active") });
    }
    return out;
  }
  function status(q) {
    if (isDone(q.id)) return "done";
    if (isTracked(q.id)) return "tracked";
    if (state.failed.includes(q.id)) return "failed";
    return blockers(q).length ? "locked" : "open";
  }
  const mine = (q) => !q.f || !state.faction || q.f === state.faction;

  function ancestors(id, seen = new Set()) {
    for (const [r, st] of (db.quest[id] && db.quest[id].req) || []) {
      if (seen.has(r) || !st.includes("complete")) continue;
      seen.add(r); ancestors(r, seen);
    }
    return seen;
  }
  // How many quests you haven't done sit behind this one, all the way down the line.
  let openMemo = { sig: null, n: {} };
  function opens(id) {
    const sig = [db.stamp, state.done.length, state.faction].join("|"); if (openMemo.sig !== sig) openMemo = { sig, n: {} };
    if (id in openMemo.n) return openMemo.n[id];
    const seen = new Set(), go = (x) => { for (const y of db.next[x] || []) if (!seen.has(y) && !isDone(y) && mine(db.quest[y])) { const r = (db.quest[y].req || []).find(([i]) => i === x); if (r && r[1].length === 1 && r[1][0] === "failed") continue; seen.add(y); go(y); } };
    go(id); seen.delete(id); return (openMemo.n[id] = seen.size);
  }
  const uniq = (a) => [...new Set(a)];

  // Having a quest in game means everything before it is finished, so fill that in.
  function track(id) {
    if (isTracked(id)) return set({ tracked: state.tracked.filter((x) => x !== id) });
    const before = [...ancestors(id)].filter((x) => !isDone(x));
    set({
      tracked: uniq(state.tracked.filter((x) => !before.includes(x)).concat(id)),
      done: uniq(state.done.filter((x) => x !== id).concat(before)),
    });
    return before.length;
  }
  function finish(id) {
    if (isDone(id)) return set({ done: state.done.filter((x) => x !== id) });
    const before = [...ancestors(id)];
    set({ done: uniq(state.done.concat(before, id)), tracked: state.tracked.filter((x) => x !== id && !before.includes(x)) });
  }
  function tickObjective(id) {
    set({ objDone: state.objDone.includes(id) ? state.objDone.filter((x) => x !== id) : state.objDone.concat(id) });
  }

  function questsOn(slug, filter = state.filter) {
    return db.quests.filter((q) => {
      if (!mine(q) || !q.maps.includes(slug) || (state.kappa && !q.kappa)) return false;
      if (filter === "all") return true;
      const s = status(q);
      return filter === "tracked" ? s === "tracked" : s === "tracked" || s === "open";
    });
  }
  function search(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return db.quests.filter((q) => {
      if (!mine(q)) return false;
      const hay = (q.n + " " + db.traders[q.t] + " " + q.obj.map((o) => o.d + " " + (o.qi || "") + " " + (o.items || []).map((i) => (db.items[i] || []).join(" ")).join(" ")).join(" ")).toLowerCase();
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => {
      const w = words[0], s = (q) => (q.n.toLowerCase().startsWith(w) ? 0 : q.n.toLowerCase().includes(w) ? 1 : 2);
      return s(a) - s(b);
    });
  }

  // Raid work left on each map, for "which map next".
  function workByMap() {
    const pool = state.tracked.length
      ? state.tracked.map((id) => db.quest[id]).filter(Boolean)
      : db.quests.filter((q) => mine(q) && status(q) === "open");
    return db.maps.map((m) => {
      let quests = 0, tasks = 0;
      for (const q of pool) {
        const n = q.obj.filter((o) => !o.opt && !HAND_IN.has(o.t) && !objDone(q, o) && o.maps.includes(m.slug)).length;
        if (n) { quests++; tasks += n; }
      }
      return { m, quests, tasks };
    }).filter((r) => r.quests).sort((a, b) => b.quests - a.quests || b.tasks - a.tasks);
  }

  const itemName = (id) => (db.items[id] && db.items[id][0]) || (window.Finder && Finder.name(id)) || "Unknown item";
  const itemShort = (id) => (db.items[id] && (db.items[id][1] || db.items[id][0])) || (window.Finder && Finder.name(id, true)) || "Unknown item";

  // "3 weapon boxes", "1 dead Scav"
  const boxes = (n, name) => {
    const s = name.replace(/^(PC|[A-Z][a-z])/, (x) => (x === "PC" ? x : x.toLowerCase()));
    return `${n} ${n === 1 ? s : /y$/.test(s) ? s.slice(0, -1) + "ies" : /x$/.test(s) ? s + "es" : s + "s"}`;
  };
  // One colour per container type, steady across maps.
  const HUES = { "Weapon box": "#ff9d5c", Safe: "#ffe27a", "Bank safe": "#ffe27a", Jacket: "#8fc7ff", "Duffle bag": "#c4a2ff", "PC block": "#5fe0cf", Toolbox: "#ff7f8e", Drawer: "#d9c7a0" };
  const boxColor = (n) => HUES[n] || `hsl(${[...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 65% 70%)`;

  window.Store = {
    opens,
    state, db, set, load, subscribe: (f) => (subs.add(f), () => subs.delete(f)),
    HAND_IN, VERB, GLYPH, keysFor, isDone, isTracked, objDone, blockers, status, mine, ancestors, track, finish, tickObjective,
    questsOn, search, workByMap, itemName, itemShort, boxes, boxColor, adopt, onProgress: (f) => (onProgress = f),
  };
})();

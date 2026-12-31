/* Raid plan: which quests go in this raid, what to bring, where to go, in what order, and who starts near you. */
(function () {
  "use strict";
  const { state, db, set } = Store;
  let memo = { sig: null, val: null };

  const mine = () => state.plan[state.map] || {};
  const shut = (e) => !!(e.un && mine().hostile); // the UN closes its own exits to people it's after
  const lacks = (e) => e.f !== "scav" && (mine().no || []).includes(e.n); // you looked, and Tarkov didn't give you this one
  // Some exits only exist in raids for your level.
  const fits = (e) => { const m = /up to level (\d+)/.exec(e.only || ""); return !e.only || !!(m && state.level && state.level <= +m[1]); };
  // The exits surest to let you out. `sure` is worked out in server/exits.cjs: up to 2 opens for anyone, 5 needs something you may not have.
  function surest(list) {
    const l = list.filter((e) => !shut(e) && !lacks(e) && fits(e));
    for (const s of [2, 3, 4, 5]) { const c = l.filter((e) => e.sure <= s); if (c.length) return c; }
    return [];
  }
  // Somewhere else to go if that one lets you down. If the UN runs your exit, the other one shouldn't be theirs.
  function backup(open, exit, at) {
    const rank = (e) => (e.un && exit.un ? 100 : 0) + Math.max(2, e.sure) * 10;
    return open.filter((e) => e.n !== exit.n && !shut(e) && !lacks(e) && fits(e) && e.sure < 5).sort((a, b) => rank(a) - rank(b) || Geo.dist(at, a.p) - Geo.dist(at, b.p))[0] || null;
  }
  // Minutes into the raid you're in on this map.
  function clock() { const l = state.live, r = l && l.raid; return r && r.map === state.map ? (Date.now() - (l.skew || 0) - r.start) / 6e4 : null; }
  const patch = (p) => set({ plan: { ...state.plan, [state.map]: { ...mine(), ...p } } });

  // Planning with a friend adds what their quests still need here.
  const pals = () => (state.duo ? Mates.pals() : []);
  const who = (q, o) => ({ me: state.tracked.includes(q.id) && !Store.objDone(q, o), pals: pals().filter((m) => Mates.needs(m, q, o)) });
  const needed = (q, o) => { const w = who(q, o); return w.me || w.pals.length > 0; };
  const duoSig = () => (state.duo ? JSON.stringify(pals().map((m) => [m.id, m.q, m.o])) : "");
  const everyQuest = () => [...new Set(state.tracked.concat(...pals().map((m) => m.q)))].map((id) => db.quest[id]).filter((q) => q && q.maps.includes(state.map));
  // Things you've said you're not taking, and the quests that can't be done without them.
  const without = () => state.without || [], idOf = (any) => any.slice().sort().join();
  const takes = (o) => (o.mark ? [o.mark] : ["plantItem", "useItem"].includes(o.t) && o.items && o.items.length ? o.items : null);
  function needsOf(q) {
    const still = (o) => !o.opt && !Store.HAND_IN.has(o.t) && o.maps.includes(state.map) && needed(q, o);
    return Store.keysFor(q, state.map, still).map((k) => k.any).concat(q.obj.filter(still).map(takes).filter(Boolean)).map((any) => ({ id: idOf(any), any }));
  }
  const quests = () => (without().length ? everyQuest().filter((q) => !needsOf(q).some((n) => without().includes(n.id))) : everyQuest());
  function leftOut() {
    const out = new Map(); if (!without().length) return [];
    for (const q of everyQuest()) for (const n of needsOf(q)) if (without().includes(n.id)) { const x = out.get(n.id) || { ...n, q: [] }; if (!x.q.includes(q.n)) x.q.push(q.n); out.set(n.id, x); }
    return [...out.values()];
  }
  const leaveOut = (id) => set({ without: [...new Set(without().concat(id))] });
  const takeBack = (id) => set({ without: without().filter((x) => x !== id) });
  function jobs() {
    const placed = [], loose = [], exits = [], ways = [];
    const skip = mine().skip || [];
    for (const q of quests()) for (const o of q.obj) {
      if (o.opt || Store.HAND_IN.has(o.t) || !o.maps.includes(state.map)) continue;
      const w = who(q, o); if (!w.me && !w.pals.length) continue;
      const spots = o.pts && o.pts[state.map];
      const j = { q, o, ...w, skipped: skip.includes(o.id) };
      if (o.t === "extract" && o.exit) ways.push(j); // your friend's too: you leave together
      if (o.t === "extract") (o.exit && w.me ? exits : loose).push(j);
      else if (spots && spots.length) placed.push({ ...j, spots: spots.map((s) => s.p), zones: spots });
      else loose.push(j);
    }
    // Some quests aren't tied to a map, like kills with grenades. They count wherever you are, so they come along on every raid.
    const out = without().length ? everyQuest().filter((q) => !quests().includes(q)) : [];
    for (const id of new Set(state.tracked.concat(...pals().map((m) => m.q)))) {
      const q = db.quest[id]; if (!q || out.includes(q)) continue;
      for (const o of q.obj) {
        if (o.opt || o.maps.length || !(o.t === "shoot" || (!q.maps.length && ["extract", "experience"].includes(o.t)))) continue;
        const w = who(q, o); if (w.me || w.pals.length) loose.push({ q, o, ...w, skipped: skip.includes(o.id), any: true });
      }
    }
    return { placed, loose, exits, ways };
  }

  // --- where you are, and where you've already been this raid
  const here = () => (state.me && state.me.map === state.map ? state.me : null);
  const raid = () => { const r = state.live && state.live.raid; return r && r.map === state.map ? r : null; };
  const trail = () => (raid() && state.live.trail) || [];
  const within = (o, p) => { let c = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, az] = [o[i][0], o[i][o[i].length - 1]], [bx, bz] = [o[j][0], o[j][o[j].length - 1]]; if (az > p[2] !== bz > p[2] && p[0] < ((bx - ax) * (p[2] - az)) / (bz - az) + ax) c = !c; } return c; };
  const reach = (s) => (s.o ? Math.max(...s.o.map((p) => Math.hypot(p[0] - s.p[0], p[p.length - 1] - s.p[2]))) : 0); // how far an area goes from its middle
  const zone = (s, p) => !!s.o && Math.abs(p[1] - s.p[1]) < (reach(s) > 20 ? 12 : 3.5) && within(s.o, p);
  // Has someone who left these screenshots finished with this spot? Walking into an area is all a visit takes.
  // Anything else counts once they've stood there and then moved on.
  function went(o, s, steps) {
    const wide = reach(s), big = wide > 25;
    if (o.t === "visit" && steps.some((p) => zone(s, p))) return true;
    const at = steps.findIndex((p) => (Geo.dist(p, s.p) < (big ? 25 : 10) && Math.abs(p[1] - s.p[1]) < (big ? 12 : 3)) || (!big && zone(s, p)));
    return at >= 0 && steps.slice(at + 1).some((p) => Geo.dist(p, s.p) > 30 && !zone(s, p)); // coming back past it later doesn't put it back on
  }
  const again = () => { const a = mine().again, r = raid(); return a && r && a.raid === r.start ? a.ids : []; }; // ones you've put back on the route
  const putBack = (id) => patch({ again: { raid: raid() ? raid().start : 0, ids: again().concat(id) } });
  // The spots a job still has for you. An item can lie in any of its spots, so those go one at a time; for the rest, one spot is enough.
  function left(j) {
    if (again().includes(j.o.id)) return j.spots;
    const walks = [trail()]; if (!j.me) for (const m of j.pals) if (m.me && m.me.map === state.map && !Mates.apart(m)) walks.push(m.trail);
    const seen = j.zones.filter((s) => walks.some((w) => went(j.o, s, w)));
    return !seen.length ? j.spots : j.o.t === "findQuestItem" ? j.zones.filter((s) => !seen.includes(s)).map((s) => s.p) : [];
  }
  // The exit you can leave by soonest from here, counting any wait for it to open.
  const wait = (e) => { const ran = clock(); return ran === null || (!e.opens && e.tag !== "later") ? 0 : Math.max(0, (e.opens || 20) - ran); };
  const soonest = (at, list) => list.map((e) => ({ e, d: Geo.dist(at, e.p), t: Math.max(Geo.dist(at, e.p) / 2.8 / 60, wait(e)) })).sort((a, b) => a.t - b.t || a.d - b.d)[0].e;

  // Jobs a few steps apart are one stop.
  function gather(list) {
    const stops = [];
    for (const j of list) {
      const s = stops.find((s) => s.spots.some((a) => j.spots.some((b) => Geo.dist(a, b) < 14 && Math.abs(a[1] - b[1]) < 5)));
      if (s) { s.spots = s.spots.filter((a) => j.spots.some((b) => Geo.dist(a, b) < 14)); s.jobs.push(j); } else stops.push({ spots: j.spots.slice(), jobs: [j] });
    }
    return stops;
  }

  // --- which raid this is
  // Your quests here, split into raids. Before a raid you can pick any of them, and it starts on the first. Once you've loaded in,
  // the raid you're on is kept (`pick`), so ticking something off doesn't swap it for another halfway round.
  let split = { sig: null, val: [] };
  function raids(placed, exits, open) {
    if (!state.raidMin) return [];
    const byId = (a, b) => (a.o.id < b.o.id ? -1 : 1); placed = placed.filter((j) => !j.skipped).sort(byId); exits = exits.slice().sort(byId); // the same order on your friend's PC
    const list = placed, sig = [state.map, state.raidMin, db.stamp, list.map((j) => j.o.id + (j.me ? "m" : "") + j.pals.map((m) => m.id).join()).join(), exits.map((j) => j.o.id).join(), JSON.stringify([mine().no, mine().hostile]), state.done.length, state.level].join("|");
    if (split.sig === sig) return split.val;
    const m = db.map[state.map];
    split = { sig, val: Split.make(state.map, gather(list), exits, state.raidMin, { spawns: m.pmc.filter(MapView.inside), exits: surest(open).map((e) => e.p), named: new Map(open.map((e) => [e.n, e.p])) }) };
    return split.val;
  }
  const kept = () => { const p = mine().pick, r = raid(); return p && r && !r.scav && p.raid === r.start ? p.ids : null; };
  function choose(all) {
    const ids = kept(); if (ids) return { ids: new Set(ids), at: -1 };
    if (all.length < 2) return { ids: null, at: 0 };
    const p = mine().pick, hits = (r) => (p && !p.raid ? r.ids.filter((id) => p.ids.includes(id)).length : 0);
    const at = all.reduce((b, r, i) => (hits(r) > hits(all[b]) ? i : b), 0); return { ids: new Set(all[at].ids), at };
  }
  // Anything on the list that isn't left out counts as packed. So for another raid, only what this one didn't call for is worth a mention.
  function asks(r) {
    const each = (ids, say) => { for (const q of everyQuest()) { for (const k of Store.keysFor(q, state.map, (o) => ids.includes(o.id))) say(k.id, k.any); for (const o of q.obj) if (ids.includes(o.id) && takes(o)) say(idOf(takes(o)), takes(o)); } };
    const have = new Set(), out = new Map(); each(kept() || [], (id) => have.add(id)); each(r.ids, (id, any) => { if (!have.has(id)) out.set(id, any[0]); });
    return [...out.values()];
  }
  const pick = (ids) => { const r = raid(); patch({ pick: { ids, ...(r && !r.scav ? { raid: r.start } : {}) } }); };
  // You've loaded in: this is the raid from now on.
  function lock() {
    const r = raid(); if (!r || r.scav || !state.raidMin || kept()) return;
    const v = current(); if (v.raids.length > 1) pick(v.raids[v.at].ids);
  }

  // The best way round everything this raid has for you and out again. In a raid it starts where you stood in your last screenshot;
  // before one, at the spawn you picked.
  function current() {
    const m = db.map[state.map], me = here(), ran = clock();
    const sig = [state.map, JSON.stringify(mine()), state.tracked.join(), state.done.length, state.objDone.join(), without().join(), db.stamp, state.raidMin, duoSig(), me ? me.p.join() : "", trail().length, raid() ? raid().start : "", me && ran !== null ? Math.floor(ran) : "", state.duo ? pals().map((x) => x.me && x.me.at).join() : ""].join("|");
    if (memo.sig === sig) return memo.val;
    const { placed, loose, exits: outs, ways } = jobs(), been = [], open = m.extracts.filter((e) => e.f !== "scav" && MapView.inside(e.p));
    const held = kept(), rest = (j) => !held || !held.includes(j.o.id); // in a raid, the rest are for next time
    const all = raids(placed.filter(rest), ways.filter(rest), open), { ids, at } = choose(all), now = (j) => !ids || ids.has(j.o.id), exits = outs.filter(now);

    const todo = [];
    for (const job of placed) {
      if (job.skipped) continue;
      const rest = left(job), want = (mine().spot || {})[job.o.id], yours = want ? rest.filter((p) => Geo.dist(p, want) < 1) : [];
      const j = { ...job, spots: yours.length ? yours : rest, anyOf: rest }; if (!j.spots.length) been.push(job); else if (now(job)) todo.push(j);
    }
    const stops = gather(todo);

    const forced = exits.length && open.find((e) => e.n === exits[0].o.exit && !lacks(e));
    const chosen = mine().exit && open.find((e) => e.n === mine().exit && !shut(e) && !lacks(e));
    const pool = chosen ? [chosen] : forced ? [forced] : surest(open);
    const spawn = mine().start || null, start = me ? me.p : spawn;
    const route = stops.length || start ? Geo.solve(start, stops, pool) : { order: [], exit: chosen || forced || null, total: 0, exitLeg: 0 };

    if (me && !route.order.length && pool.length) { route.exit = soonest(start, pool); route.total = Geo.dist(start, route.exit.p); }

    const end = route.order.length ? route.order[route.order.length - 1].p : start;
    route.no = mine().no || [];
    route.backup = route.exit && end ? backup(open, route.exit, end) : null;

    // Who starts near you only matters until you've moved off.
    const rivals = spawn && (!me || Geo.dist(me.p, spawn) < 100)
      ? m.pmc.filter(MapView.inside).filter((p) => Geo.dist(spawn, p) > 14).map((p) => ({ p, d: Geo.dist(start, p) })).sort((a, b) => a.d - b.d).slice(0, 4)
        .map((r) => ({ ...r, w: Geo.wind(Geo.bearing(m, start, r.p)) }))
      : [];

    // Packing list
    const keys = [], skipping = mine().skip || [];
    for (const q of quests()) for (const k of Store.keysFor(q, state.map, (o) => needed(q, o))) {
      const w = who(q, k.o);
      if (skipping.includes(k.o.id) || without().includes(k.id) || (ids && !ids.has(k.o.id) && placed.some((j) => j.o.id === k.o.id))) continue;
      const have = keys.find((x) => x.id === k.id);
      if (have) { if (!have.q.includes(q.n)) have.q.push(q.n); have.me = have.me || w.me; have.pals = [...new Set(have.pals.concat(w.pals))]; } else keys.push({ id: k.id, any: k.any, q: [q.n], me: w.me, pals: w.pals });
    }
    for (const a of m.access) if (db.items[a]) keys.unshift({ id: a, any: [a], q: ["Getting into " + m.name], me: true, pals: [], door: true });
    const gear = [];
    for (const j of placed.concat(loose)) {
      if (j.skipped || (j.zones && !now(j))) continue;
      const { o, q } = j, want = takes(o); if (!want) continue;
      const k = idOf(want), have = gear.find((x) => x.id === k);
      if (have) { if (j.me || !have.me) have.n = (j.me && !have.me ? 0 : have.n) + (o.c || 1); have.me = have.me || j.me; have.pals = [...new Set(have.pals.concat(j.pals))]; if (!have.q.includes(q.n)) have.q.push(q.n); } else gear.push({ id: k, any: want, n: o.c || 1, q: [q.n], fir: o.fir, me: j.me, pals: j.pals });
    }

    // Raids you're not on, and how far each one's nearest stop is from you.
    const others = all.map((r, i) => ({ r, i, d: start && r.path.length ? Math.min(...r.path.map((p) => Geo.dist(start, p))) : null })).filter((x) => x.i !== at);
    route.mins = route.order.length ? Math.max(1, Math.round(Split.secs(route.total, route.order) / 60)) : 0;
    memo = { sig, val: { raids: all, at, others, start, me: !!me, n: (memo.val ? memo.val.n : 0) + 1, ...route, been, rivals, keys, gear, out: leftOut(), loose, exits, placed, exitWhy: chosen ? "yours" : forced ? "quest" : "near", open } };
    return memo.val;
  }

  function setStart(p) {
    const m = db.map[state.map];
    const near = m.pmc.filter(MapView.inside).reduce((a, s) => (!a || Geo.dist(s, p) < Geo.dist(a, p) ? s : a), null);
    const snap = near && Geo.dist(near, p) < (MapView.grid || 100) * 0.3 ? near : p;
    MapView.onPick(null);
    patch({ start: snap });
    set({ picking: false });
  }
  function pickStart() {
    if (state.picking) { MapView.onPick(null); return set({ picking: false }); }
    set({ picking: true });
    MapView.onPick(setStart);
  }
  function setExit(name) { patch({ exit: mine().exit === name ? null : name, no: (mine().no || []).filter((n) => n !== name) }); }
  const notMine = (name) => patch({ no: [...new Set((mine().no || []).concat(name))], exit: mine().exit === name ? null : mine().exit });
  function skip(ids) {
    const have = mine().skip || [];
    const off = ids.every((i) => have.includes(i));
    patch({ skip: off ? have.filter((i) => !ids.includes(i)) : [...new Set(have.concat(ids))] });
  }

  // Many steps can be done at any one of several places. The route takes the one that suits it; these are the others.
  function choices(j, at) {
    const p = j.spots.reduce((a, b) => (Geo.dist(at, a) <= Geo.dist(at, b) ? a : b)), here = Split.place(state.map, p), others = new Map();
    for (const s of (j.anyOf || []).slice().sort((a, b) => Geo.dist(p, a) - Geo.dist(p, b))) { if (Geo.dist(p, s) < 40) continue; const n = Split.place(state.map, s); if (n !== here && !others.has(n)) others.set(n, s); }
    return { here, others: [...others].map(([n, p]) => ({ n, p })) };
  }
  const goTo = (id, p) => patch({ spot: { ...(mine().spot || {}), [id]: p } });

  // --- what's next, from where you stand
  function aim(me, p) {
    const m = db.map[state.map], to = Geo.bearing(m, me.p, p);
    const turn = me.dir ? ((to - Geo.bearing(m, [0, 0, 0], [me.dir[0], 0, me.dir[1]]) + 540) % 360) - 180 : null;
    return { p, d: Geo.dist(me.p, p), wind: Geo.wind(to), side: turn === null ? "" : Math.abs(turn) < 30 ? "straight ahead" : Math.abs(turn) > 150 ? "behind you" : turn > 0 ? "to your right" : "to your left", angle: screenAngle(me.p, p) };
  }
  const isScav = () => state.runAs === "scav"; // set by the raid you load into, or by hand in Plan
  // The route's first stop, so the bar, the voice and the numbers on the map all send you to the same place.
  function goal() {
    if (isScav()) return null; // quests are for your PMC
    const me = here(), s = current().order[0]; if (!s) return null;
    const first = s.jobs.find((x) => x.me) || s.jobs[0], j = { ...first, also: [...new Set(s.jobs.filter((x) => x.q !== first.q).map((x) => x.q.n))] }, p = j.spots.reduce((a, b) => (Geo.dist(s.p, a) <= Geo.dist(s.p, b) ? a : b));
    return me ? { ...j, ...aim(me, p), here: (Geo.dist(me.p, p) < 6 && Math.abs(me.p[1] - p[1]) < 2.5) || j.zones.some((z) => zone(z, me.p)) } : { ...j, p };
  }
  // Nothing left to do: the way out.
  function wayOut() {
    const me = here(), plan = me && !isScav() && current(); if (!plan || !plan.exit) return null;
    return { exit: plan.exit, ...aim(me, plan.exit.p), wait: Math.ceil(wait(plan.exit)), backup: plan.backup };
  }
  const next = () => { if (!isScav()) return goal() || wayOut(); const me = here(), n = me && Run.next(); return n ? { ...n, ...aim(me, n.p) } : null; };
  // The map can be turned relative to north, so the arrow is worked out from the map, not the compass.
  function screenAngle(a, b) {
    const rot = MapView.art ? MapView.art.rot : 180, [x, y] = Geo.rotate(b[0] - a[0], b[2] - a[2], rot);
    return Math.atan2(x, y) * 180 / Math.PI;
  }

  window.Plan = { choices, goTo, leaveOut, takeBack, pick, lock, kept, asks, who, needed, duoSig, shut, lacks, fits, clock, notMine, hostile: () => isScav() || !!mine().hostile, aim, current, quests, setStart, pickStart, setExit, skip, putBack, patch, goal, wayOut, next, skipped: () => jobs().placed.filter((j) => j.skipped) };
})();

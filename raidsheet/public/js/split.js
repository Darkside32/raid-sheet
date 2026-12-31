/* Splits the quests you have on a map into raids. Each raid is stops you can walk round in the time you want to stay, and the
   raid that finishes the most quests comes first. It leaves out where you're standing, so the raids don't reshuffle as you move,
   and two friends planning together with the same quests and the same time get the same raids. */
(function () {
  "use strict";
  const { state, db } = Store;
  const LENGTHS = [10, 15, 20, 30];
  const PACE = 2.5; // metres a second in a straight line. Walls, listening and looking round are in it, so it's slower than a run
  // Seconds a stop takes once you're there.
  const TAKES = { visit: 10, findQuestItem: 45, plantItem: 45, plantQuestItem: 45, useItem: 30, mark: 25, shoot: 90 };
  const DAY = /\b(in one raid|in a single raid|in the same raid)\b/i;

  const { dist } = Geo;
  // One of several places means some searching before you find the right one.
  const spend = (stops) => stops.reduce((t, s) => t + 8 + s.jobs.reduce((a, j) => a + (TAKES[j.o.t] || 40) + (j.o.t === "findQuestItem" ? Math.min(3, (j.spots.length - 1) / 2) * 40 : 0), 0), 0);
  const secs = (metres, stops) => metres / PACE + spend(stops);
  const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] || 0;

  // --- how long a raid takes, from a typical spawn to an exit
  const near = (p, list) => list.reduce((d, q) => Math.min(d, dist(p, q)), Infinity);
  // Getting in and out only depends on where the walk starts and ends, and the same two come up again and again.
  function ends(path, map) {
    if (!path.length) return 0;
    const a = path[0], b = path[path.length - 1], known = map.known || (map.known = new Map()); let from = known.get(a); if (!from) known.set(a, (from = new Map()));
    if (!from.has(b)) {
      const out = (p) => (map.exits.length ? near(p, map.exits) : 0), oa = out(a), ob = out(b);
      from.set(b, map.spawns.length ? median(map.spawns.map((s) => Math.min(dist(s, a) + ob, dist(s, b) + oa))) : Math.min(oa, ob));
    }
    return from.get(b);
  }
  const walk = (path) => path.reduce((d, p, i) => d + (i ? dist(path[i - 1], p) : 0), 0);
  // The cheapest place in the walk for one more stop, at whichever of its spots is handiest.
  function slot(path, stop) {
    let best = { d: Infinity };
    for (const p of stop.spots) for (let i = 0; i <= path.length; i++) {
      const a = path[i - 1], b = path[i], d = (a ? dist(a, p) : 0) + (b ? dist(p, b) : 0) - (a && b ? dist(a, b) : 0);
      if (d < best.d) best = { d, i, p };
    }
    return best;
  }
  function tidy(path) {
    let best = walk(path), again = path.length > 3;
    while (again) {
      again = false;
      for (let i = 0; i < path.length - 1; i++) for (let j = i + 1; j < path.length; j++) {
        const t = path.slice(0, i).concat(path.slice(i, j + 1).reverse(), path.slice(j + 1)), d = walk(t);
        if (d < best - 0.01) { best = d; path = t; again = true; }
      }
    }
    return path;
  }

  // --- what a raid is worth
  // Everyone who needs a quest, with the steps they still have to do in a raid. Handing in comes free; finding items for a trader doesn't.
  function people(q) {
    const left = (done) => q.obj.filter((o) => !o.opt && !done(o)), out = [];
    if (state.tracked.includes(q.id)) out.push({ me: true, left: left((o) => Store.objDone(q, o)) });
    if (state.duo) for (const m of Mates.pals()) if (m.q.includes(q.id)) out.push({ m, left: left((o) => !Mates.needs(m, q, o)) });
    return out;
  }
  const finishes = (who, ids) => who.left.length > 0 && who.left.every((o) => o.t === "giveQuestItem" || ids.has(o.id));
  function worth(ids, quests) {
    let v = 0;
    for (const { q, who, here } of quests) for (const w of who) {
      const mine = w.left.filter((o) => here.has(o.id)), got = mine.filter((o) => ids.has(o.id)).length; if (!got) continue;
      v += finishes(w, ids) ? 1 + 0.12 * Math.min(6, (db.next[q.id] || []).length) : (0.4 * got) / mine.length;
    }
    return Math.round(v * 1e6) / 1e6; // adding up in another order mustn't change who comes first
  }
  // The quests you'd be able to pick up next, once these are done.
  function unlocks(done) {
    const have = new Set(state.done.concat(done)), out = new Set();
    for (const id of done) for (const n of db.next[id] || []) {
      const y = db.quest[n]; if (!y || have.has(n) || Store.isTracked(n) || state.failed.includes(n) || !Store.mine(y) || (state.level && y.lv > state.level)) continue;
      if ((y.req || []).every(([r, st]) => have.has(r) || (st.includes("active") && Store.isTracked(r)))) out.add(n);
    }
    return [...out];
  }

  // --- where a raid is
  function area(path, slug) {
    const names = (db.art[slug] && db.art[slug].labels) || [], by = new Map();
    for (const p of path) { const c = names.reduce((a, l) => { const d = Math.hypot(l.p[0] - p[0], l.p[1] - p[2]); return d < a.d ? { d, n: l.t.replace(/\s+/g, " ") } : a; }, { d: 150 }); if (c.n) by.set(c.n, (by.get(c.n) || 0) + 1); }
    const top = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([n]) => n);
    if (top.length) return top.slice(0, 2).join(" and ");
    const m = db.map[slug], all = m.pmc.concat(m.extracts.map((e) => e.p)), mid = [0, 1, 2].map((i) => all.reduce((s, p) => s + p[i], 0) / (all.length || 1)), at = [0, 1, 2].map((i) => path.reduce((s, p) => s + p[i], 0) / path.length);
    return dist(mid, at) < 90 ? "Middle of the map" : `${Geo.wind(Geo.bearing(m, mid, at)).replace(/^./, (c) => c.toUpperCase())} side`;
  }

  /* stops: what Plan has gathered, each with its spots and jobs. outs: jobs that need a certain exit. mins: how long to stay.
     Gives raids in the order to run them: { ids, stops, path, quests, done, opens, mins, name, exit }. */
  function make(slug, stops, outs, mins, map) {
    const quests = [], seen = new Map();
    for (const j of stops.flatMap((s) => s.jobs).concat(outs)) {
      let x = seen.get(j.q.id); if (!x) { seen.set(j.q.id, (x = { q: j.q, who: people(j.q), here: new Set() })); quests.push(x); }
      x.here.add(j.o.id);
    }
    // Steps that have to be done in one raid stay together.
    let units = stops.slice().sort((a, b) => (a.jobs[0].o.id < b.jobs[0].o.id ? -1 : 1)).map((s) => [s]);
    for (const { q } of quests) {
      const tied = units.filter((u) => u.some((s) => s.jobs.some((j) => j.q.id === q.id && DAY.test(j.o.d)))); if (tied.length < 2) continue;
      units = units.filter((u) => !tied.includes(u)).concat([tied.flat()]);
    }
    const idsOf = (u) => u.flatMap((s) => s.jobs.map((j) => j.o.id));
    // An item has to be picked up before it can be planted, in the same raid or an earlier one.
    const finds = new Map(); for (const j of stops.flatMap((s) => s.jobs)) if (j.o.t === "findQuestItem") finds.set(j.q.id, (finds.get(j.q.id) || []).concat(j.o.id));
    const needs = (u) => u.flatMap((s) => s.jobs).filter((j) => j.o.t === "plantQuestItem").flatMap((j) => finds.get(j.q.id) || []);
    const budget = mins * 60, takes = new Map(stops.map((s) => [s, spend([s])]));
    const time = (r) => (r.walk + ends(r.path, map)) / PACE + r.busy;
    const join = (r, u) => {
      let { path, walk: w, busy } = r; for (const s of u) { const at = slot(path, s); path = path.slice(0, at.i).concat([at.p], path.slice(at.i)); w += at.d; busy += takes.get(s); }
      const t = { path, stops: r.stops.concat(u), walk: w, busy }; t.secs = time(t); return t;
    };
    const tidied = (r) => { r.path = tidy(r.path); r.walk = walk(r.path); r.secs = time(r); return r; };

    const raids = [], had = new Set(); let left = units;
    while (left.length) {
      let best = null;
      const free = left.filter((u) => { const own = idsOf(u); return needs(u).every((id) => had.has(id) || own.includes(id)); });
      for (const seed of free.length ? free : left) {
        let r = join({ path: [], stops: [], walk: 0, busy: 0 }, seed), rest = left.filter((u) => u !== seed), ids = new Set(idsOf(seed)), v = worth(ids, quests);
        for (;;) {
          let pick = null;
          for (const u of rest) {
            if (needs(u).some((id) => !had.has(id) && !ids.has(id) && !idsOf(u).includes(id))) continue;
            const t = join(r, u); if (t.secs > budget) continue;
            // A step counts for its share of the quest, so a quest with three steps close together gets all three.
            const more = u.flatMap((s) => s.jobs).reduce((n, j) => { const x = seen.get(j.q.id); return n + x.who.reduce((m, w) => m + (w.left.some((o) => o.id === j.o.id) ? 1 / w.left.filter((o) => x.here.has(o.id)).length : 0), 0); }, 0), rate = Math.round((more / Math.max(20, t.secs - r.secs)) * 1e9) / 1e9;
            if (!pick || rate > pick.rate + 1e-9) pick = { u, t, rate };
          }
          if (!pick) break;
          r = tidied(pick.t); rest = rest.filter((u) => u !== pick.u); idsOf(pick.u).forEach((id) => ids.add(id)); v = worth(ids, quests);
        }
        if (!best || v > best.v + 1e-9 || (Math.abs(v - best.v) < 1e-9 && r.secs < best.r.secs - 0.5)) best = { r, v, rest, ids };
      }
      raids.push(best.r); left = best.rest; best.ids.forEach((id) => had.add(id));
    }
    // A raid for one leftover stop is a waste if another raid can take it with a few minutes to spare.
    for (let i = raids.length - 1; i > 0; i--) {
      const into = raids.slice(0, i).map((r, k) => ({ k, t: join(r, raids[i].stops) })).filter((x) => x.t.secs <= budget * 1.2 && !needs(raids[i].stops).some((id) => raids.findIndex((r) => idsOf(r.stops).includes(id)) > x.k)).sort((a, b) => a.t.secs - b.t.secs)[0];
      if (into && raids[i].stops.length <= 2) { raids[into.k] = tidied(into.t); raids.splice(i, 1); }
    }
    let out = raids.map((r) => ({ stops: r.stops, path: r.path, ids: idsOf(r.stops), exit: null, outs: [] }));
    // A quest that needs a certain exit goes with the raid that has its other steps, or the one that ends nearest it.
    for (const j of outs) {
      const p = map.named.get(j.o.exit), same = out.find((r) => r.exit === j.o.exit); let to = same || out.find((r) => !r.exit && r.stops.some((s) => s.jobs.some((x) => x.q.id === j.q.id)));
      if (!to && p) to = out.filter((r) => !r.exit).map((r) => ({ r, d: Math.min(dist(r.path[0], p), dist(r.path[r.path.length - 1], p)) })).filter((x) => x.d < 600).sort((a, b) => a.d - b.d).map((x) => x.r)[0];
      if (!to) out.push((to = { stops: [], path: p ? [p] : [], ids: [], exit: null, outs: [] }));
      to.exit = j.o.exit; to.outs.push(j); to.ids.push(j.o.id);
    }
    for (const r of out) {
      const ids = new Set(r.ids), qs = [...new Map(r.stops.flatMap((s) => s.jobs).concat(r.outs).map((j) => [j.q.id, j.q])).values()];
      r.v = worth(ids, quests); r.quests = qs; r.mins = Math.max(1, Math.round(secs(walk(r.path) + ends(r.path, map), r.stops) / 60));
      r.done = qs.filter((q) => seen.get(q.id).who.some((w) => w.me && finishes(w, ids))); r.theirs = state.duo ? qs.filter((q) => seen.get(q.id).who.some((w) => w.m && finishes(w, ids))) : [];
      r.opens = unlocks(r.done.map((q) => q.id)); r.name = r.path.length ? area(r.path, slug) : r.exit;
    }
    // Best first, but never a raid that plants something before the raid that picks it up.
    out.sort((a, b) => b.v - a.v || a.mins - b.mins || (a.ids[0] < b.ids[0] ? -1 : 1));
    for (let i = 0, tries = out.length * out.length; i < out.length && tries-- > 0; i++) { const need = needs(out[i].stops).filter((id) => !out[i].ids.includes(id)), k = out.findIndex((r, n) => n > i && r.ids.some((id) => need.includes(id))); if (k > i) { out.splice(i, 0, out.splice(k, 1)[0]); i--; } }
    // Two raids in the same place are told apart by what they're for.
    const count = {}; out.forEach((r) => { count[r.name] = (count[r.name] || 0) + 1; }); out.forEach((r) => { r.twin = count[r.name] > 1; });
    return out;
  }

  window.Split = { LENGTHS, make, secs, place: (slug, p) => area([p], slug) };
})();

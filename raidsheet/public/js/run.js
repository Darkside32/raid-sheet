/* Scav run: from where you stand, the best loot you can reach in the time you've got, ending at a Scav exit. */
(function () {
  "use strict";
  const { state, db, set } = Store;
  const PACE = 2.8; // metres a second in a straight line, which leaves room for walls and looking around
  const STOP = 12; // seconds lost at every stop before you start searching
  const CLEAR = 30; // metres to keep from soldiers who stay put, since they shoot Scavs on sight
  const GIVEN = 3; // exits a Scav gets with Fence reputation between 0 and 1
  const LENGTHS = [10, 15, 20, 30];

  const on = () => state.runAs === "scav";
  const live = () => { const r = state.live && state.live.raid; return r && r.scav && r.map === state.map ? r : null; };
  // What you've ticked belongs to one raid. A new Scav raid on the same map starts clean.
  function mine() {
    const r = (state.plan[state.map] || {}).run || {}, l = live();
    return l && r.raid && r.raid !== l.start ? {} : r;
  }
  const patch = (p) => { const l = live(); Plan.patch({ run: { ...mine(), ...(l ? { raid: l.start } : {}), ...p } }); };
  const now = () => Date.now() - ((state.live && state.live.skew) || 0);

  // --- keeping out of the way of the UN, mines and snipers
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  function hull(points) {
    const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    return half(pts).concat(half(pts.reverse()));
  }
  const within = (h, p) => h.length > 2 && h.every((a, i) => cross(a, h[(i + 1) % h.length], p) >= 0);
  // How far a straight walk goes through an outline, as [enters, leaves] along the way from 0 to 1.
  function cut(h, a, b) {
    let lo = 0, hi = 1;
    for (let i = 0; i < h.length; i++) {
      const p = h[i], q = h[(i + 1) % h.length], u = cross(p, q, a), v = cross(p, q, b);
      if (u < 0 && v < 0) return null;
      if (u < 0) lo = Math.max(lo, u / (u - v)); else if (v < 0) hi = Math.min(hi, u / (u - v));
    }
    return hi - lo > 1e-6 ? [lo, hi] : null;
  }
  const wider = (h, by) => { const c = [0, 1].map((i) => h.reduce((s, p) => s + p[i], 0) / h.length); return h.map((p) => { const d = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1; return [p[0] + ((p[0] - c[0]) / d) * by, p[1] + ((p[1] - c[1]) / d) * by]; }); };
  let ground = { key: null };
  function danger(m) {
    const key = m.slug + db.stamp;
    if (ground.key === key) return ground;
    const hard = [], soft = [];
    for (const a of (m.un && m.un.areas) || []) {
      if (!a.o) continue;
      const h = hull(a.o), fixed = a.who.some((w) => (w.k === "guards" || w.k === "snipers") && w.c >= 0.9);
      if (fixed) hard.push({ h: hull(wider(h, CLEAR)), un: a }); else soft.push({ h, un: a, w: Math.max(...a.who.map((w) => w.c * (w.k === "squad" ? 0.6 : 1))) });
    }
    for (const z of m.hazards) if (z.o && z.o.length > 2) hard.push({ h: hull(z.o.map((q) => (q.length > 2 ? [q[0], q[2]] : q))) });
    hard.forEach((z) => { z.out = wider(z.h, 5); });
    return (ground = { key, hard, soft });
  }
  // Around an outline instead of through it, whichever way is shorter.
  function bend(a, b, zones, deep = 0) {
    let first = null;
    for (const z of zones) { if (within(z.h, a) || within(z.h, b)) continue; const c = cut(z.h, a, b); if (c && (!first || c[0] < first.c[0])) first = { z, c }; }
    if (!first || deep > 4) return [a, b];
    const ring = hull([...first.z.out, a, b]), i = ring.indexOf(a), j = ring.indexOf(b);
    if (i < 0 || j < 0) return [a, b];
    const walk = (from, to) => { const w = []; for (let k = from; ; k = (k + 1) % ring.length) { w.push(ring[k]); if (k === to) return w; } };
    const long = (w) => w.reduce((s, p, k) => (k ? s + Math.hypot(p[0] - w[k - 1][0], p[1] - w[k - 1][1]) : 0), 0);
    const one = walk(i, j), two = walk(j, i).reverse(), way = long(one) <= long(two) ? one : two, rest = zones.filter((z) => z !== first.z);
    return way.slice(1).reduce((s, p, k) => s.concat(bend(way[k], p, rest, deep + 1).slice(1)), [a]);
  }

  // --- choosing the stops
  const HOLDS = { tool: ["Toolbox"], med: ["Medbag", "Medcase", "Medical supply crate"], tech: ["PC block", "Technical supply crate"], food: ["Ration supply crate"] };
  const kindOf = (ids) => { const n = {}; for (const i of ids) { const k = db.items[i] && db.items[i][3]; if (k) n[k] = (n[k] || 0) + 1; } const [k, c] = Object.entries(n).sort((a, b) => b[1] - a[1])[0] || []; return c > ids.length / 2 ? k : null; };
  // What your quests and hideout are still short of, one line per item. Broad ones like "any medicine" only while the quest is active.
  function shopping() {
    const out = new Map();
    for (const n of Keep.needs()) if (!n.key && n.tier < 3 && Keep.lacks(n) && (n.all.length <= 12 || n.tier === 0) && !out.has(n.k)) out.set(n.k, { need: n, ids: new Set(n.all), kind: kindOf(n.all) });
    return [...out.values()];
  }
  function wanted(s, list) {
    const boxes = Object.fromEntries(s.boxes);
    return list.map(({ need, ids, kind }) => {
      const lying = s.k.filter((k) => ids.has(k[0])), held = kind ? HOLDS[kind].reduce((t, b) => t + (boxes[b] || 0), 0) : 0;
      const odds = 100 * (1 - lying.reduce((t, k) => t * (1 - k[1] / 100), 1) * Math.pow(0.88, held));
      return { id: lying.length && need.all.length <= 12 ? lying[0][0] : need.any[0], odds, need };
    }).filter((w) => w.odds > 11);
  }
  const same = (a, b) => Geo.dist(a, b) < 4 && Math.abs(a[1] - b[1]) < 2.8;
  function blocked(m) {
    const h = db.hot[m.slug];
    if (m.access.length) return `You need a keycard or key to get into ${m.name}, so there's no Scav run here.`;
    if (!m.extracts.some((e) => e.f !== "pmc" && MapView.inside(e.p))) return `Nobody has published Scav exits for ${m.name} yet.`;
    if (!h || !h.run || !h.run.length) return `There's no loot data for ${m.name} yet.`;
    return null;
  }
  const exits = (m) => m.extracts.filter((e) => e.f !== "pmc" && MapView.inside(e.p));
  const easy = (e) => Plan.fits(e) && e.sure <= 2 && !(e.f === "shared" && e.un);

  // Where the route starts: your last screenshot, or the stop you've just emptied if that's newer.
  function from() {
    const me = state.me && state.me.map === state.map ? state.me : null, r = mine();
    if (me && !(r.at && r.at.t > me.at)) return { p: me.p, t: me.at, me: true };
    if (r.at) return { p: r.at.p, t: r.at.t };
    return r.start ? { p: r.start, t: null } : null;
  }
  // Where you spawned: this raid's first screenshot, or the spawn you picked.
  function spawn() {
    const trail = (live() && state.live.trail) || [], me = state.me && state.me.map === state.map ? state.me : null;
    return trail[0] || mine().start || (me && me.p) || null;
  }
  // Tarkov hands out Scav exits by where you spawned. It doesn't publish how, but it's the far ones you get, so those come first.
  function likely(open, at) {
    const far = open.slice().sort((a, b) => Geo.dist(b.p, at) - Geo.dist(a.p, at)), names = [...new Set(far.filter((e) => easy(e) || (e.f === "scav" && Plan.fits(e))).map((e) => e.n))];
    return { far, names: names.slice(0, GIVEN) };
  }
  // Stops you've stood in on an earlier screenshot and have since left.
  function visited(s, at) {
    const trail = (live() && state.live.trail) || [];
    return !(Geo.dist(at, s.p) < s.r) && trail.slice(mine().seen || 0, -1).some((p) => Geo.dist(p, s.p) < s.r && Math.abs(p[1] - s.p[1]) < 3);
  }

  let memo = { sig: null, val: null }, held = null; // the route you were last shown
  function current() {
    const m = db.map[state.map], start = from(), r = mine(), l = live(), mins = state.runMin;
    const sig = [m.slug, db.stamp, JSON.stringify(start), JSON.stringify(r), mins, l && l.start, ((state.live && state.live.trail) || []).length, JSON.stringify(state.got), state.tracked.length, state.done.length, state.objDone.length].join("|");
    if (memo.sig === sig) return memo.val;
    memo = { sig, val: work(m, start, r, l, mins) };
    return memo.val;
  }
  function work(m, start, r, l, mins) {
    const why = blocked(m), out = { start: start && start.p, why, order: [], line: [], full: [], exit: null, total: 0, secs: 0, open: exits(m), mine: r.exits || [], gone: (r.gone || []).length };
    if (why || !start) return out;
    const { hard, soft } = danger(m), flat = (p) => [p[0], p[2]], S = start.p;
    const inHard = (p) => hard.some((z) => within(z.h, flat(p)));
    const spent = l && start.t ? Math.max(0, (start.t - l.start) / 1000) : 0, budget = Math.max(0, mins * 60 - spent) * 0.94;

    // Exits you've ticked. Otherwise the ones you've most likely been given that ask for nothing and aren't by a UN post.
    const { far, names } = likely(out.open, spawn() || S), given = far.filter((e) => names.includes(e.n));
    const ticked = out.open.filter((e) => out.mine.includes(e.n)), fine = (l) => l.filter((e) => easy(e) && !inHard(e.p));
    out.likely = names; out.open = far;
    const E = ticked.length ? ticked : fine(given).length ? fine(given) : fine(far).length ? fine(far).slice(0, 1) : given.length ? given : far;

    const list = shopping();
    const spots = db.hot[m.slug].run.filter((s) => MapView.inside(s.p) && !inHard(s.p) && !(r.gone || []).some((g) => same(g, s.p)) && !visited(s, S)).map((s) => {
      const want = wanted(s, list).sort((a, b) => a.need.tier - b.need.tier || b.odds - a.odds), here = Geo.dist(s.p, S) < s.r && Math.abs(s.p[1] - S[1]) < 3;
      // PMCs have been in the raid for a while, so places by their spawns have often been searched already.
      const picked = Math.min(0.3, m.pmc.filter((p) => Geo.dist(p, s.p) < 55).length * 0.1);
      const risk = Math.max(0, ...soft.filter((z) => within(z.h, flat(s.p))).map((z) => z.w));
      return { ...s, want, here, un: risk ? 1 : 0, worth: (s.v + want.slice(0, 3).reduce((t, w) => t + (w.need.q ? 6e4 : 3e4) * Math.min(1, w.odds / 60), 0)) * (1 - picked) * (1 - 0.6 * risk) };
    });

    // Seconds between two places, going around what kills you and slower where a patrol might be.
    const legs = new Map(), nodes = [{ p: S }, ...spots, ...E], X = 1 + spots.length;
    const leg = (i, j) => {
      const k = i * 400 + j;
      let g = legs.get(k);
      if (!g) {
        const a = flat(nodes[i].p), b = flat(nodes[j].p), way = bend(a, b, hard);
        let d = 0, bad = 0;
        for (let q = 1; q < way.length; q++) {
          const len = Math.hypot(way[q][0] - way[q - 1][0], way[q][1] - way[q - 1][1]); d += len;
          for (const z of soft) { const c = cut(z.h, way[q - 1], way[q]); if (c) bad += (c[1] - c[0]) * len * z.w; }
          for (const z of hard) if (z.un) { const c = cut(z.h, way[q - 1], way[q]); if (c) bad += (c[1] - c[0]) * len * 2; }
        }
        const stairs = Math.abs(nodes[i].p[1] - nodes[j].p[1]) * 2.5;
        legs.set(k, (g = { d, way, t: (d + stairs + bad * 1.2) / PACE }));
      }
      return g;
    };
    const last = (i) => { let best = X; for (let x = X; x < nodes.length; x++) if (leg(i, x).t < leg(i, best).t) best = x; return best; };
    const cost = (o) => { let t = 0, at = 0; for (const i of o) { t += leg(at, i).t + nodes[i].t + STOP; at = i; } return t + leg(at, last(at)).t; };
    const worth = (o) => o.reduce((s, i) => s + nodes[i].worth, 0);
    const fill = (o, wild) => { // add whatever brings in the most for the time it takes
      for (;;) {
        const base = cost(o); let best = null;
        if (o.length >= 9) return o;
        for (let i = 1; i < X; i++) {
          if (o.includes(i)) continue;
          for (let k = 0; k <= o.length; k++) {
            const t = o.slice(0, k).concat(i, o.slice(k)), c = cost(t);
            if (c > budget) continue;
            const s = (nodes[i].worth / Math.max(8, c - base)) * (wild ? 0.6 + wild() * 0.8 : 1);
            if (!best || s > best.s) best = { s, t };
          }
        }
        if (!best) return o;
        o = best.t;
      }
    };
    const tidy = (o) => { // same stops, shorter walk
      let c = cost(o), again = true;
      while (again) {
        again = false;
        for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) for (const t of [o.slice(0, i).concat(o.slice(i, j + 1).reverse(), o.slice(j + 1)), (() => { const x = o.slice(); x.splice(j, 0, x.splice(i, 1)[0]); return x; })()]) {
          const d = cost(t); if (d < c - 0.05) { o = t; c = d; again = true; }
        }
      }
      return o;
    };
    let seed = 7; const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // the same picture always gives the same route
    let best = tidy(fill([]));
    const better = (a, b) => { const x = worth(a), y = worth(b); return x > y * 1.002 || (x > y * 0.998 && cost(a) < cost(b) - 1); };
    for (let n = 0; n < 45; n++) {
      const kept = best.filter(() => dice() > 0.45), t = tidy(fill(tidy(fill(kept, dice))));
      if (better(t, best)) best = t;
    }
    // Ticking off a stop shouldn't shuffle the rest, so the route you're on stays unless a new one is clearly better.
    const trip = m.slug + (l ? l.start : "");
    if (held && held.trip === trip) {
      let o = held.stops.map((p) => spots.findIndex((s) => s.p.join() === p) + 1).filter((i) => i > 0);
      while (o.length && cost(o) > budget) o = o.slice(0, -1);
      if (o.length) { o = fill(o); if (worth(o) > worth(best) * 0.88) best = o; }
    }
    held = { trip, stops: best.map((i) => nodes[i].p.join()) };

    let at = 0, secs = 0;
    for (const i of best) { const g = leg(at, i); out.order.push({ ...nodes[i], leg: g.d }); out.full.push(nodes[at].p, ...g.way.slice(1, -1)); out.line.push(...g.way.slice(out.line.length ? 1 : 0)); out.total += g.d; secs += g.t + nodes[i].t + STOP; at = i; }
    const x = last(at), g = leg(at, x);
    out.exit = nodes[x]; out.exitLeg = g.d; out.full.push(nodes[at].p, ...g.way.slice(1, -1), nodes[x].p); out.line.push(...g.way.slice(out.line.length ? 1 : 0)); out.total += g.d; out.secs = secs + g.t;
    out.late = budget < g.t && !best.length; out.exitUn = inHard(out.exit.p); out.ticked = !!ticked.length;
    return out;
  }

  // --- what you press
  function gone(s, looted) {
    patch({ gone: (mine().gone || []).concat([s.p]), ...(looted ? { at: { p: s.p, t: now() } } : {}) });
  }
  const back = () => patch({ gone: [], at: null, seen: Math.max(0, ((state.live && state.live.trail) || []).length - 1) });
  const pickExit = (n) => { const e = mine().exits || []; patch({ exits: e.includes(n) ? e.filter((x) => x !== n) : e.concat(n) }); };
  function pickStart() {
    if (state.picking) { MapView.onPick(null); return set({ picking: false }); }
    set({ picking: true });
    MapView.onPick(startAt);
  }
  // A click near a Scav spawn means that spawn. A new one means a new set of exits.
  function startAt(p) {
    const near = db.map[state.map].start.filter(MapView.inside).reduce((a, s) => (!a || Geo.dist(s, p) < Geo.dist(a, p) ? s : a), null);
    MapView.onPick(null);
    patch({ start: near && Geo.dist(near, p) < 40 ? near : p, at: null, gone: [], exits: [] });
    set({ picking: false });
    show();
  }
  const show = () => requestAnimationFrame(() => { const r = current(); if (r.start) MapView.focus([r.start, ...r.line.map((q) => [q[0], 0, q[1]])], { quick: true, out: 1 }); });
  const next = () => { const c = current(); return c.order[0] ? { stop: c.order[0], p: c.order[0].p } : c.exit ? { exit: c.exit, p: c.exit.p } : null; };

  window.Run = { on, live, current, next, gone, back, pickExit, pickStart, startAt, patch, blocked, LENGTHS };
})();

// Works out where the money is on each map, from container positions and the prices of loose loot.

// Typical take per container in roubles. Tarkov doesn't publish drop odds, so these are judgement
// calls used only to compare one area with another. They are never shown as a price.
const BOX = {
  "bank-safe": 48e3, safe: 45e3, "weapon-box": 34e3, "technical-supply-crate": 40e3, "medical-supply-crate": 45e3, medcase: 26e3,
  medbag: 20e3, "pc-block": 30e3, "ground-cache": 22e3, "buried-barrel-cache": 22e3, "wooden-ammo-box": 15e3, "duffle-bag": 14e3,
  jacket: 14e3, toolbox: 14e3, "plastic-suitcase": 14e3, "bank-cash-register": 15e3, "cash-register": 8e3, drawer: 10e3, "grenade-box": 8e3,
  "wooden-crate": 9e3, "ration-supply-crate": 8e3, "pmc-body": 20e3, "lab-technician-body": 20e3, "scav-body": 8e3, "dead-scav": 8e3,
  "civilian-body": 8e3, "shturmans-stash": 150e3,
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r1 = (n) => Math.round(n * 10) / 10;
// Which points are near which, worked out once. There are thousands on a map, so only those in the same strip get compared.
function neighbours(pts, reach, near) {
  const byX = pts.map((_, i) => i).sort((a, b) => pts[a].p[0] - pts[b].p[0]), out = pts.map(() => []);
  for (let a = 0; a < byX.length; a++) for (let b = a; b < byX.length && pts[byX[b]].p[0] - pts[byX[a]].p[0] <= reach; b++) {
    const i = byX[a], j = byX[b]; if (!near(pts[i].p, pts[j].p)) continue;
    out[i].push(j); if (i !== j) out[j].push(i);
  }
  return out.map((l) => l.sort((a, b) => a - b));
}

export function pricer(items) {
  const memo = new Map();
  return (id) => {
    if (memo.has(id)) return memo.get(id);
    const it = items[id];
    const trader = it ? Math.max(0, ...(it.sellToTrader || []).map((s) => s.priceRUB || 0)) : 0;
    const v = it ? Math.max(trader, it.avg24hPrice || it.lastLowPrice || 0) : 0;
    memo.set(id, v);
    return v;
  };
}

export function hotspots(map, raw, art, boxName, price) {
  const pts = [], worthOf = {};
  for (const c of raw.lootContainers) {
    const def = boxName(c.lootContainer);
    pts.push({ p: [c.position.x, c.position.y, c.position.z], v: BOX[def.slug] || 8e3, box: def.name });
    worthOf[def.name] = BOX[def.slug] || 8e3;
  }
  for (const l of raw.lootLoose) {
    const worth = l.items.map((i) => [price(i), i]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0]);
    if (!worth.length) continue;
    // One item out of the list appears, if any. The middle of the road is the average.
    const v = Math.min(4e5, worth.reduce((s, x) => s + x[0], 0) / l.items.length) * 0.45;
    pts.push({ p: [l.position.x, l.position.y, l.position.z], v, top: worth.slice(0, 3).filter((x) => x[0] > 6e4) });
  }
  if (pts.length < 8) return null;
  const xs = pts.map((q) => q.p[0]).sort((a, b) => a - b), zs = pts.map((q) => q.p[2]).sort((a, b) => a - b);
  const mid = (a) => a[Math.floor(a.length * 0.96)] - a[Math.floor(a.length * 0.04)];
  const reach = Math.max(7, Math.min(34, Math.max(mid(xs), mid(zs)) / 20));

  const by = neighbours(pts, reach * 1.6, (a, b) => dist(a, b) < reach * 1.6), gone = new Set(), pulls = [];
  const pull = (n) => by[n].reduce((s, k) => { if (gone.has(k)) return s; const d = dist(pts[n].p, pts[k].p); return s + pts[k].v * Math.exp(-(d * d) / (reach * reach)); }, 0);
  pts.forEach((q, n) => { q.n = n; });
  let left = pts.slice();
  const spots = [];
  for (let n = 0; n < 8 && left.length; n++) {
    let best = null, top = 0;
    for (const q of left) { const s = (pulls[q.n] ??= pull(q.n)); if (s > top) { top = s; best = q; } }
    if (!best || (spots.length && top < spots[0].score * 0.16)) break;
    const near = left.filter((q) => dist(q.p, best.p) < reach * 1.25), sum = near.reduce((s, q) => s + q.v, 0);
    const c = [0, 1, 2].map((i) => near.reduce((s, q) => s + q.p[i] * q.v, 0) / sum);
    const boxes = {}, finds = new Map();
    let loose = 0;
    for (const q of near) {
      if (q.box) boxes[q.box] = (boxes[q.box] || 0) + 1; else loose++;
      for (const [v, i] of q.top || []) finds.set(i, v);
    }
    spots.push({
      p: c.map(r1), r: r1(reach * 1.25), score: top, loose,
      boxes: Object.entries(boxes).sort((a, b) => b[1] * worthOf[b[0]] - a[1] * worthOf[a[0]]).slice(0, 6),
      finds: [...finds].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([i]) => i),
    });
    left = left.filter((q) => { if (dist(q.p, best.p) >= reach * 1.7) return true; gone.add(q.n); by[q.n].forEach((k) => { delete pulls[k]; }); return false; });
  }

  const labels = (art && art.labels) || [];
  const said = {}, best = spots[0].score;
  for (const s of spots) {
    s.hot = Math.round((s.score / best) * 100); delete s.score;
    const l = labels.map((l) => ({ t: l.t, d: Math.hypot(l.p[0] - s.p[0], l.p[1] - s.p[2]) })).sort((a, b) => a.d - b.d)[0];
    const e = map.extracts.map((e) => ({ t: e.n, d: dist(e.p, s.p) })).sort((a, b) => a.d - b.d)[0];
    s.n = l && l.d < Math.max(70, reach * 3) ? l.t : e ? `Near ${e.t}` : "Unnamed area";
    said[s.n] = (said[s.n] || 0) + 1;
    if (said[s.n] > 1) s.n += ` ${said[s.n]}`;
    s.keys = [...new Set(map.locks.filter((k) => dist(k.p, s.p) < s.r).map((k) => k.k))].slice(0, 6);
    const spawn = map.pmc.map((p) => dist(p, s.p)).sort((a, b) => a - b);
    s.spawn = spawn.length ? Math.round(spawn[0]) : null;
    s.rush = spawn.filter((d) => d < Math.max(90, reach * 4)).length;
    s.boss = [...new Set(map.bosses.filter((b) => b.spots.some((q) => dist(q.p, s.p) < Math.max(45, s.r * 1.3))).map((b) => b.n))];
  }
  return { reach: r1(reach), spots, heat: pts.map((q) => [Math.round(q.p[0]), Math.round(q.p[2]), Math.round(q.v / 1e3)]) };
}

// Seconds to search one container. Bodies and safes take longer than a jacket.
const SEARCH = { "bank-safe": 9, safe: 8, "weapon-box": 9, "pmc-body": 12, "scav-body": 10, "dead-scav": 10, "civilian-body": 9, "wooden-crate": 9, "technical-supply-crate": 9, "medical-supply-crate": 9 };

const NO_SCAVS = /lightkeeper/i; // mined and guarded: a Scav never gets in

/* Small stops for a Scav run: things to search within a few steps of each other, on one floor.
   v is only for comparing stops. t is about how long it takes to search the best of it, in seconds.
   k holds what quests and the hideout want from it, as [item, chance out of 100]. */
export function stops(map, raw, art, boxName, price, wanted) {
  const locked = (p) => map.locks.some((l) => dist(l.p, p) < 5 && Math.abs(l.p[1] - p[1]) < 2.5);
  const pts = [];
  for (const c of raw.lootContainers) {
    const def = boxName(c.lootContainer), p = [c.position.x, c.position.y, c.position.z];
    if (def.slug === "shturmans-stash") continue; // needs his key
    pts.push({ p, v: (BOX[def.slug] || 8e3) * (locked(p) ? 0.3 : 1), t: SEARCH[def.slug] || 7, box: def.name, w: BOX[def.slug] || 8e3 });
  }
  for (const l of raw.lootLoose) {
    if (!l.items.length) continue;
    const p = [l.position.x, l.position.y, l.position.z], shut = locked(p) ? 0.3 : 1;
    // The dearest things turn up least, so past 50,000 the extra counts for little. One great spawn shouldn't steer the whole run.
    const mean = l.items.reduce((s, i) => s + price(i), 0) / l.items.length, worth = Math.min(mean, 5e4 + (mean - 5e4) * 0.12);
    pts.push({ p, v: worth * 0.45 * shut, t: 2.5, want: [...new Set(l.items)].filter((i) => wanted.has(i)), odds: 0.45 * shut / l.items.length });
  }
  if (pts.length < 30) return [];
  const xs = pts.map((q) => q.p[0]).sort((a, b) => a - b), zs = pts.map((q) => q.p[2]).sort((a, b) => a - b);
  const mid = (a) => a[Math.floor(a.length * 0.96)] - a[Math.floor(a.length * 0.04)];
  const reach = Math.max(6, Math.min(16, Math.max(mid(xs), mid(zs)) / 34));
  const close = (a, b) => dist(a, b) < reach && Math.abs(a[1] - b[1]) < 2.8;
  // The best two minutes of searching: past that you'd do better moving on.
  const best = (list) => {
    let v = 0, t = 0;
    for (const q of list.slice().sort((a, b) => b.v / b.t - a.v / a.t)) { if (t + q.t > 120) break; v += q.v; t += q.t; }
    return { v, t };
  };
  const by = neighbours(pts, reach, close), gone = new Set(), scores = [];
  pts.forEach((q, n) => { q.n = n; });
  const around = (q) => by[q.n].filter((k) => !gone.has(k)).map((k) => pts[k]);
  let left = pts.slice();
  const out = [], labels = (art && art.labels) || [];
  while (out.length < 60 && left.length > 3) {
    let top = null, score = 0;
    for (const q of left) { const s = (scores[q.n] ??= best(around(q)).v); if (s > score) { score = s; top = q; } }
    if (!top || (out.length && score < out[0].v * 0.12)) break;
    const near = around(top), sum = near.reduce((s, q) => s + q.v, 0) || 1;
    const c = [0, 1, 2].map((i) => near.reduce((s, q) => s + q.p[i] * q.v, 0) / sum);
    // A real spot nearest the middle, so the number never lands inside a wall.
    const at = near.reduce((a, b) => (dist(a.p, c) <= dist(b.p, c) ? a : b)).p, b = best(near), boxes = {}, worth = {}, want = {};
    let loose = 0;
    for (const q of near) {
      if (q.box) { boxes[q.box] = (boxes[q.box] || 0) + 1; worth[q.box] = q.w; } else loose++;
      for (const i of q.want || []) want[i] = 1 - (1 - (want[i] || 0)) * (1 - q.odds);
    }
    near.forEach((q) => { gone.add(q.n); by[q.n].forEach((k) => { delete scores[k]; }); });
    left = left.filter((q) => !gone.has(q.n));
    const l = labels.filter((l) => (l.lo == null || at[1] >= l.lo) && (l.hi == null || at[1] <= l.hi)).map((l) => ({ t: l.t, d: Math.hypot(l.p[0] - at[0], l.p[1] - at[2]) })).sort((x, y) => x.d - y.d)[0];
    const e = map.extracts.map((e) => ({ t: e.n, d: dist(e.p, at) })).sort((x, y) => x.d - y.d)[0];
    if (l && l.d < 160 && NO_SCAVS.test(l.t)) continue;
    out.push({
      p: at.map(r1), r: r1(reach), v: Math.round(b.v), t: Math.round(b.t), loose,
      n: l && l.d < 45 ? l.t : l && (l.d < 110 || !e || l.d < e.d) ? `Near ${l.t}` : e ? `Near ${e.t.replace(/ \(.*/, "")}` : "Unnamed area",
      boxes: Object.entries(boxes).sort((x, y) => y[1] * worth[y[0]] - x[1] * worth[x[0]]),
      k: Object.entries(want).map(([i, o]) => [i, Math.round(o * 100)]).filter((x) => x[1] >= 3).sort((x, y) => y[1] - x[1]).slice(0, 24),
    });
  }
  return out;
}

/* Map geometry: game coordinates to sheet, floors, compass, screenshots, and the route solver. */
(function () {
  "use strict";
  const rad = (d) => (d * Math.PI) / 180;
  function rotate(x, z, deg) {
    const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
    return [x * c - z * s, x * s + z * c];
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

  // Bearing a player would read off the in-game compass.
  function bearing(map, a, b) {
    const [e, n] = rotate(b[0] - a[0], b[2] - a[2], map.cardinal);
    return (Math.atan2(e, n) * 180 / Math.PI + 360) % 360;
  }
  const WIND = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  const wind = (deg) => WIND[Math.round(deg / 45) % 8];

  function floorOf(art, p) {
    if (!art) return -1;
    for (let i = 0; i < art.floors.length; i++) {
      for (const x of art.floors[i].ext || []) {
        if (p[1] < x.height[0] || p[1] >= x.height[1]) continue;
        if (!x.bounds) return i;
        const inside = x.bounds.some(([a, b]) =>
          p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[2] >= Math.min(a[1], b[1]) && p[2] <= Math.max(a[1], b[1]));
        if (inside) return i;
      }
    }
    return -1;
  }
  function floorRank(f, i) {
    const n = /\((-?\d+)\)/.exec(f.n);
    if (n) return +n[1];
    return /under|garage|tunnel|bunker|technical|basement/i.test(f.n) ? -1 : i + 1;
  }
  function floorName(art, i) { return i < 0 ? (art && art.baseName) || "Ground" : art.floors[i].n; }
  function floorTag(art, i) {
    if (i < 0) return "G";
    const r = floorRank(art.floors[i], i);
    if (/\(/.test(art.floors[i].n)) return String(r);
    return r < 0 ? "B" : /(\d)/.test(art.floors[i].n) ? /(\d)/.exec(art.floors[i].n)[1] + "F" : "2F";
  }

  // Tarkov puts your position in the screenshot's file name:
  // 2026-12-27[16-40]_x, y, z_qx, qy, qz, qw_speed (0).png
  function readScreenshot(name) {
    const m = /\]_?\s*(-?\d+(?:\.\d+)?), ?(-?\d+(?:\.\d+)?), ?(-?\d+(?:\.\d+)?)_ ?(-?\d+(?:\.\d+)?), ?(-?\d+(?:\.\d+)?), ?(-?\d+(?:\.\d+)?), ?(-?\d+(?:\.\d+)?)/.exec(name);
    if (!m) return null;
    const [x, y, z, qx, qy, qz, qw] = m.slice(1).map(Number);
    return { p: [x, y, z], dir: [2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy)] };
  }

  /* Visit every stop once, starting at `start` and finishing at the handiest exit.
     Each stop has one or more candidate spots; only one of them has to be visited. */
  function solve(start, stops, exits) {
    if (!stops.length) {
      const exit = exits.length && start ? exits.reduce((a, b) => (dist(start, a.p) <= dist(start, b.p) ? a : b)) : exits[0] || null;
      return { order: [], exit, total: start && exit ? dist(start, exit.p) : 0 };
    }
    const mid = [0, 1, 2].map((i) => stops.reduce((s, q) => s + q.spots[0][i], 0) / stops.length);
    let pts = stops.map((s) => s.spots.reduce((a, b) => (dist(a, start || mid) <= dist(b, start || mid) ? a : b)));
    const exitFor = (p) => (exits.length ? exits.reduce((a, b) => (dist(p, a.p) <= dist(p, b.p) ? a : b)) : null);
    const cost = (o) => {
      let c = start ? dist(start, pts[o[0]]) : 0;
      for (let i = 1; i < o.length; i++) c += dist(pts[o[i - 1]], pts[o[i]]);
      const e = exitFor(pts[o[o.length - 1]]);
      return c + (e ? dist(pts[o[o.length - 1]], e.p) : 0);
    };
    const improve = (o) => {
      let best = cost(o), again = true;
      while (again) {
        again = false;
        for (let i = 0; i < o.length; i++) for (let j = 0; j < o.length; j++) {
          if (i === j) continue;
          const flipped = i < j ? o.slice(0, i).concat(o.slice(i, j + 1).reverse(), o.slice(j + 1)) : null;
          const moved = o.slice(); moved.splice(j, 0, moved.splice(i, 1)[0]);
          for (const t of [flipped, moved]) {
            if (!t) continue;
            const c = cost(t);
            if (c < best - 0.01) { best = c; o = t; again = true; }
          }
        }
      }
      return o;
    };
    const greedy = (first) => {
      const left = new Set(stops.keys()), o = [first]; left.delete(first);
      while (left.size) {
        const at = pts[o[o.length - 1]];
        const n = [...left].reduce((a, b) => (dist(at, pts[a]) <= dist(at, pts[b]) ? a : b));
        o.push(n); left.delete(n);
      }
      return o;
    };
    let order = null, best = Infinity;
    const seeds = stops.length <= 14 ? [...stops.keys()] : start ? [...stops.keys()].sort((a, b) => dist(start, pts[a]) - dist(start, pts[b])).slice(0, 8) : [0];
    for (const s of seeds) {
      const o = improve(greedy(s)), c = cost(o);
      if (c < best) { best = c; order = o; }
    }
    // With the order known, pick whichever candidate spot is least out of the way.
    for (let pass = 0; pass < 3; pass++) {
      pts = pts.slice();
      order.forEach((s, i) => {
        const a = i ? pts[order[i - 1]] : start, b = i < order.length - 1 ? pts[order[i + 1]] : null;
        const c = (p) => (a ? dist(a, p) : 0) + (b ? dist(p, b) : 0);
        pts[s] = stops[s].spots.reduce((x, y) => (c(x) <= c(y) ? x : y));
      });
      order = improve(order);
    }
    const out = [];
    let prev = start, total = 0;
    for (const i of order) {
      const leg = prev ? dist(prev, pts[i]) : 0;
      total += leg; prev = pts[i];
      out.push(Object.assign({}, stops[i], { p: pts[i], leg }));
    }
    const exit = exitFor(prev);
    if (exit) total += dist(prev, exit.p);
    return { order: out, exit, exitLeg: exit ? dist(prev, exit.p) : 0, total };
  }

  window.Geo = { rotate, dist, bearing, wind, floorOf, floorRank, floorName, floorTag, readScreenshot, solve };
})();

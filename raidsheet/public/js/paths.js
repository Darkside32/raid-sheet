/* The way from one spot to another when either is inside a building: in by a real door, up real stairs, to the right room.
   A floor's plan becomes a grid you can walk on. Doorways are the gaps in its walls, a locked door sits where its lock is,
   stairs join the floors, and the ground outside joins the lot. Where a plan shows no way through a wall, the line may
   still cross it, but only as a last resort, and the words say so. */
(function () {
  "use strict";
  const small = () => matchMedia("(max-width: 760px)").matches, TAU = Math.PI * 2, rest = () => new Promise((r) => setTimeout(r));
  const LOCKED = 14, STAIR = 6, SHUT = 260, SOLID = 25; // what things cost, in metres of walking: a locked door, a flight of stairs, each side of a wall
  let S = null; // the map it's working on, handed over by the 3D view

  // --- one floor as squares: 0 can't be there, 1 floor, 2 stairs, 3 a locked door, 4 open ground outside, 5 inside a wall
  async function grid(h, f) {
    const all = (h.walks = h.walks || new Map()); if (all.has(f)) return all.get(f);
    const o = { L: S.L, art: S.art, svg: S.svg, house: h, small: small() }, job = (async () => {
      await Trays.link(o); const p = await Trays.read({ ...o, f }); if (!p) return null;
      const { R, k, w, h: d, kind, home, pic } = p, n = w * d, on = new Uint8Array(n), out = f === -1 && !h.whole && h.den === undefined, lock = [];
      const cut = out && p.planned && p.trust && walled(p); // the photo shows this building's walls, so where it shows none you can walk through
      for (let i = 0; i < n; i++) on[i] = kind[i] || (out && !home[i]) || (cut && pic[i]) ? 1 : 0;
      const each = (x, z, r, fn) => { const X = (x - R.x) * k, Z = (z - R.z) * k, q = r * k; for (let j = Math.max(0, Math.floor(Z - q)); j <= Math.min(d - 1, Z + q); j++) for (let i = Math.max(0, Math.floor(X - q)); i <= Math.min(w - 1, X + q); i++) if (Math.hypot(i - X, j - Z) <= q) fn(j * w + i); };
      for (const l of S.M.locks) { if (Geo.floorOf(S.art, l.p) !== f) continue; const e = S.L.place(l.p); if (e[0] < R.x || e[2] < R.z || e[0] > R.x + R.w || e[2] > R.z + R.d) continue; lock.push({ x: e[0], z: e[2], k: l.k }); each(e[0], e[2], 0.7, (i) => { on[i] = 1; }); }
      for (const s of p.stairs) each(s.x, s.z, Math.max(0.45, Math.min(s.wide, s.long) * 0.45), (i) => { on[i] = 1; });
      for (const [x, z, on1, wide] of ((window.Insides || {}).doors || {})[S.slug] || []) if (on1 === f) { const e = S.L.place([x, 0, z]); each(e[0], e[2], wide / 2, (i) => { on[i] = 1; }); }
      if (out && p.planned && !cut) for (const [i, r] of gates(p)) each(R.x + ((i % w) + 0.5) / k, R.z + (Math.floor(i / w) + 0.5) / k, r, (q) => { on[q] = 1; });
      const far = Trays.far(on.map((v) => 1 - v), w, d), c = R.w * R.d > 14000 ? 0.36 : 0.25, nx = Math.ceil(R.w / c), nz = Math.ceil(R.d / c), t = new Uint8Array(nx * nz), clear = new Float32Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = Math.min(w - 1, Math.floor((i + 0.5) * c * k)), b = Math.min(d - 1, Math.floor((j + 0.5) * c * k)), q = b * w + a, e = far[q] / k, m = j * nx + i; clear[m] = e;
        t[m] = e > c * 0.5 ? (kind[q] === 2 ? 2 : kind[q] || home[q] ? 1 : out ? 4 : 1) : home[q] || h.whole ? 5 : out ? 5 : 0;
      }
      const g = { h, f, x: R.x, z: R.z, c, nx, nz, t, clear, lock, stairs: p.stairs.map((s) => ({ ...s })) };
      for (const l of lock) for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const m = at(g, l.x + i * c, l.z + j * c); if (m >= 0 && t[m] === 1 && Math.hypot(i * c, j * c) < 0.7) t[m] = 3; }
      return g;
    })().catch((e) => { console.warn("way", f, e); return null; });
    all.set(f, job); return job;
  }
  // Whether the photo of the ground floor has this building's outer walls in it: they show as gaps along its edge.
  function walled(p) {
    const { home, pic, w, h: d, k } = p, r = Math.round(0.7 * k); let rim = 0, wall = 0;
    for (let j = r; j < d - r; j += 2) for (let i = r; i < w - r; i += 2) { const m = j * w + i; if (!home[m] || (home[m - 2] && home[m + 2] && home[m - 2 * w] && home[m + 2 * w])) continue; rim++; let hit = false; for (let y = -r; y <= r && !hit; y += 2) for (let x = -r; x <= r; x += 2) if (!pic[m + y * w + x]) { hit = true; break; } if (hit) wall++; }
    p.shown = rim ? wall / rim : 0; return p.shown > 0.55;
  }
  // Doors to the outside are drawn as a notch: the floor runs nearly to the edge of the building where the wall is cut through.
  function gates(p) {
    const { kind, home, w, h: d, k } = p, gap = Trays.far(kind.map((v) => (v ? 1 : 0)), w, d), rim = []; for (let j = 1; j < d - 1; j++) for (let i = 1; i < w - 1; i++) { const m = j * w + i; if (home[m] && !kind[m] && (!home[m - 1] || !home[m + 1] || !home[m - w] || !home[m + w]) && gap[m] / k < 1.6) rim.push(m); }
    if (rim.length < 40) return []; const some = rim.filter((_, i) => i % 4 === 0), by = 4.5 * k, beside = (m) => { const x = m % w, y = Math.floor(m / w), l = []; for (const e of some) { const a = (e % w) - x, b = Math.floor(e / w) - y; if (a * a + b * b < by * by) l.push(gap[e]); } return l.sort((a, b) => a - b)[Math.floor(l.length * 0.6)] || 0; };
    const between = (c, wide) => { // a wall of ordinary thickness on both sides of it, in line
      const x = c % w, y = Math.floor(c / w), close = rim.map((m) => [(m % w) - x, Math.floor(m / w) - y, gap[m]]).filter(([a, b]) => Math.hypot(a, b) < 2.2 * k); let xx = 0, xy = 0, yy = 0; for (const [a, b] of close) { xx += a * a; xy += a * b; yy += b * b; } const t = Math.atan2(2 * xy, xx - yy) / 2, u = Math.cos(t), v = Math.sin(t), side = [[], []];
      for (const m of rim) { const a = (m % w) - x, b = Math.floor(m / w) - y, along = (a * u + b * v) / k, off = Math.abs(b * u - a * v) / k; if (off < 0.6 && Math.abs(along) > wide / 2 + 0.3 && Math.abs(along) < wide / 2 + 2.6) side[along > 0 ? 1 : 0].push(gap[m] / k); }
      return side.every((l) => { if (l.length < k) return false; const g = l.sort((a, b) => a - b)[l.length >> 1]; return g > (gap[c] / k) * 1.35 && g < 1.3; });
    };
    const thin = new Set(rim.filter((m) => gap[m] / k < 0.75 && gap[m] < beside(m) * 0.68 && beside(m) / k > 0.15)), out = [];
    while (thin.size) { const st = [thin.values().next().value], got = []; thin.delete(st[0]); while (st.length) { const m = st.pop(); got.push(m); for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const e = m + y * w + x; if (thin.has(e)) { thin.delete(e); st.push(e); } } } const xs = got.map((m) => m % w), zs = got.map((m) => Math.floor(m / w)), wide = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / k; if (wide > 0.6 && wide < 9) { const c = got.map((m) => [m, Math.hypot((m % w) - (Math.min(...xs) + Math.max(...xs)) / 2, Math.floor(m / w) - (Math.min(...zs) + Math.max(...zs)) / 2)]).sort((a, b) => a[1] - b[1])[0][0]; if (between(c, wide)) out.push([c, Math.max(gap[c] / k + 0.25, Math.min(1.2, wide / 2))]); } }
    p.gates = out; return out;
  }
  const at = (g, x, z) => { const i = Math.floor((x - g.x) / g.c), j = Math.floor((z - g.z) / g.c); return i >= 0 && j >= 0 && i < g.nx && j < g.nz ? j * g.nx + i : -1; };
  const spot = (g, m) => [g.x + ((m % g.nx) + 0.5) * g.c, g.z + (Math.floor(m / g.nx) + 0.5) * g.c];
  // The nearest square you could be standing on.
  function near(g, x, z, r = 4) { let best = -1, far = 1e9; const n = Math.ceil(r / g.c); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const d = Math.hypot(i, j) * g.c; if (d >= far || d > r) continue; const m = at(g, x + i * g.c, z + j * g.c); if (m >= 0 && g.t[m] && g.t[m] !== 5) { far = d; best = m; } } return best; }

  // --- rooms, and the doorways between them: only needed for the words
  function rooms(g) {
    if (g.rooms) return g.rooms; const { t, clear, nx, c } = g, n = t.length, lab = new Int32Array(n), list = new Int32Array(n), size = [0], open = (m) => t[m] && t[m] !== 5; let ids = 0;
    for (let s = 0; s < n; s++) { if (lab[s] || !open(s) || t[s] === 3 || clear[s] < 0.66) continue; ids++; let a = 0, b = 0; list[b++] = s; lab[s] = ids; while (a < b) { const m = list[a++], x = m % nx; for (const q of [m - 1, m + 1, m - nx, m + nx]) if (q >= 0 && q < n && Math.abs((q % nx) - x) < 2 && !lab[q] && open(q) && t[q] !== 3 && clear[q] >= 0.66) { lab[q] = ids; list[b++] = q; } } size[ids] = b; if (b * c * c < 0.8) { for (let i = 0; i < b; i++) lab[list[i]] = 0; ids--; } }
    let a = 0, b = 0; for (let m = 0; m < n; m++) if (lab[m]) list[b++] = m;
    const pairs = new Map(); while (a < b) { const m = list[a++], x = m % nx; for (const q of [m - 1, m + 1, m - nx, m + nx]) { if (q < 0 || q >= n || Math.abs((q % nx) - x) > 1 || !open(q)) continue; if (!lab[q]) { lab[q] = lab[m]; list[b++] = q; } else if (lab[q] !== lab[m]) { const k = Math.min(lab[q], lab[m]) + "," + Math.max(lab[q], lab[m]); if (!pairs.has(k)) pairs.set(k, new Set()); pairs.get(k).add(m).add(q); } } }
    const doors = [];
    for (const [k, cells] of pairs) { // squares of one pair that touch are one doorway
      const [p, q] = k.split(",").map(Number), left = new Set(cells); while (left.size) { const st = [left.values().next().value], got = []; left.delete(st[0]); while (st.length) { const m = st.pop(); got.push(m); for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const e = m + dz * nx + dx; if (left.has(e)) { left.delete(e); st.push(e); } } }
        let x = 0, z = 0, wide = 0; for (const m of got) { const s = spot(g, m); x += s[0]; z += s[1]; wide = Math.max(wide, clear[m] * 2); } x /= got.length; z /= got.length; if (wide > 2.4) continue; const l = g.lock.find((e) => Math.hypot(e.x - x, e.z - z) < 1.1); doors.push({ x, z, a: p, b: q, wide, key: l && l.k }); }
    }
    return (g.rooms = { lab, doors, size });
  }

  // --- the search: every floor that matters, and the ground outside, as one map
  let G = new Float32Array(0), from = new Int32Array(0), done = new Uint8Array(0);
  function search(layers, links, start, goal) {
    let N = 0; for (const l of layers) { l.off = N; N += l.nx * l.nz; } if (G.length < N) { G = new Float32Array(N); from = new Int32Array(N); done = new Uint8Array(N); } G.fill(Infinity, 0, N); from.fill(-1, 0, N); done.fill(0, 0, N);
    const heap = [], key = [], push = (k, f) => { let i = heap.length; heap.push(k); key.push(f); while (i) { const p = (i - 1) >> 1; if (key[p] <= f) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = k; key[i] = f; };
    const pop = () => { const r = heap[0], k = heap.pop(), f = key.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && key[c + 1] < key[c]) c++; if (key[c] >= f) break; heap[i] = heap[c]; key[i] = key[c]; i = c; } heap[i] = k; key[i] = f; } return r; };
    const layer = (m) => { let i = layers.length - 1; while (layers[i].off > m) i--; return layers[i]; }, S0 = start.l.off + start.m, E = goal.l.off + goal.m, [ex, ez] = spot(goal.l, goal.m), join = new Map();
    for (const [a, b, cost] of links) { const p = a.l.off + a.m, q = b.l.off + b.m; for (const [u, v] of [[p, q], [q, p]]) { if (!join.has(u)) join.set(u, []); join.get(u).push([v, cost]); } }
    const est = (l, m) => { const x = l.x + ((m % l.nx) + 0.5) * l.c - ex, z = l.z + (Math.floor(m / l.nx) + 0.5) * l.c - ez; return 0.8 * Math.sqrt(x * x + z * z); };
    G[S0] = 0; push(S0, est(start.l, start.m));
    while (heap.length) {
      const k = pop(); if (done[k]) continue; done[k] = 1; if (k === E) break; const l = layer(k), m = k - l.off, x = m % l.nx, z = (m / l.nx) | 0, g = G[k];
      const more = join.get(k); if (more) for (const [q, c] of more) if (!done[q] && g + c < G[q]) { G[q] = g + c; from[q] = k; const e = layer(q); push(q, G[q] + est(e, q - e.off)); }
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const p = x + dx, q = z + dz; if ((!dx && !dz) || p < 0 || q < 0 || p >= l.nx || q >= l.nz) continue; const r = q * l.nx + p, kr = l.off + r; if (done[kr]) continue; const b = l.pay[r]; if (b === Infinity) continue;
        if (dx && dz && l.t && (l.t[z * l.nx + p] === 5 || l.t[q * l.nx + x] === 5) && l.t[r] !== 5 && l.t[m] !== 5) continue; // no squeezing past a corner
        const f = g + (dx && dz ? 1.4142 : 1) * l.c * (l.pay[m] + b) / 2 + (l.t && (l.t[r] === 5) !== (l.t[m] === 5) ? SHUT : 0); if (f < G[kr]) { G[kr] = f; from[kr] = k; push(kr, f + est(l, r)); }
      }
    }
    if (from[E] < 0 && S0 !== E) return null; const path = []; for (let k = E; k !== -1; k = from[k]) { const l = layer(k); path.push({ l, m: k - l.off, g: G[k] }); } return path.reverse();
  }
  const fee = (g) => { if (g.pay) return g.pay; const n = g.t.length, pay = new Float32Array(n); for (let i = 0; i < n; i++) { const t = g.t[i], c = g.clear[i]; pay[i] = !t ? Infinity : t === 5 ? SOLID : t === 3 ? LOCKED : t === 4 ? 1.05 : 1 + 1.5 * Math.max(0, 1 - c / 0.7); } return (g.pay = pay); };

  // --- putting it together
  const home = (w) => S.whole || S.L.houses.find((h) => h.stack && h.stack.length > 1 && Math.hypot(h.cx - w[0], h.cz - w[2]) < h.reach + 1 && Land.within(h.r, w[0], w[2])) || null;
  const deep = (f) => !S.whole && f >= 0 && Geo.floorRank(S.art.floors[f], f) < 0;
  function cellar(f, pts) { // the stretch of tunnels round these spots
    const list = S.L.storeys[f]; if (!list.length) return null; const X = list.flatMap((q) => [q.r.x, q.r.x + q.r.w]), Z = list.flatMap((q) => [q.r.z, q.r.z + q.r.d]), all1 = (Math.max(...X) - Math.min(...X)) * (Math.max(...Z) - Math.min(...Z)) < (small() ? 3e4 : 6e4), pad = all1 ? 1e4 : 110, step = 25, lo = (v, l) => Math.max(Math.min(...l), Math.floor((v - pad) / step) * step), hi = (v, l) => Math.min(Math.max(...l), Math.ceil((v + pad) / step) * step);
    const x0 = lo(Math.min(...pts.map((p) => p[0])), X), x1 = hi(Math.max(...pts.map((p) => p[0])), X), z0 = lo(Math.min(...pts.map((p) => p[2])), Z), z1 = hi(Math.max(...pts.map((p) => p[2])), Z), key = [f, x0, x1, z0, z1].join(), all = (S.cellars = S.cellars || new Map()); if (!(x1 > x0 && z1 > z0)) return null;
    if (!all.has(key)) all.set(key, { den: f, whole: true, r: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], holes: [], base: list[0].y, stack: [{ f, y: list.map((q) => q.y).sort((a, b) => a - b)[list.length >> 1] }], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, reach: Math.hypot(x1 - x0, z1 - z0) / 2 }); return all.get(key);
  }
  // a and b are spots on Tarkov's own numbers: [x, height, z]. Gives back null when nothing indoors is involved.
  async function find(a, b) {
    const s = S, A = S.L.place(a), B = S.L.place(b), fl = (p) => (p.length < 3 || !p[1] ? -1 : Geo.floorOf(S.art, p)), fa = fl(a), fb = fl(b), ends = [[A, fa], [B, fb]].map(([w, f]) => ({ w, f, deep: deep(f), h: deep(f) ? null : home(w) }));
    const low = ends.filter((e) => e.deep); if (low.length === 2 && low[0].f === low[1].f) { const d = cellar(low[0].f, low.map((e) => e.w)); low.forEach((e) => { e.h = d; }); } else low.forEach((e) => { e.h = cellar(e.f, [e.w]); });
    if (!ends.some((e) => e.h)) return S.L.walk ? { plain: true, parts: [{ out: true, pts: Land.way(S.L.walk, [A[0], A[2]], [B[0], B[2]]) }], hops: [], through: 0 } : null; const houses = [...new Set(ends.map((e) => e.h).filter(Boolean))], W = S.L.walk; let path = null, layers, links, start, goal, lost = null;
    for (let go = 0; go < 4; go++) {
      layers = []; links = []; if (W) { const pay = Float32Array.from(W.cost); for (const h of houses) if (h.den === undefined) patch(W, h, (i) => { pay[i] = 40; }); layers.push({ x: W.x, z: W.z, c: W.cell, nx: W.nx, nz: W.nz, pay, out: true }); }
      for (const h of houses) for (const q of h.stack) { const g = await grid(h, q.f); if (S !== s) return null; if (g) { fee(g); layers.push(g); } } await rest(); if (S !== s) return null;
      const out = layers[0] && layers[0].out ? layers[0] : null, of = (h, f) => layers.find((g) => g.h === h && g.f === f), ground = (x, z) => { const g = layers.find((q) => !q.out && q.f === -1 && q.h.den === undefined && at(q, x, z) >= 0 && (q.h.whole || Land.within(q.h.r, x, z))); return g ? { l: g, m: near(g, x, z) } : out ? { l: out, m: at(out, x, z) } : null; };
      for (const g of layers) {
        if (g.out) continue; if (g.f === -1 && !g.h.whole && out) { const seen = new Map(); for (let m = 0; m < g.t.length; m++) if (g.t[m] === 4) { const [x, z] = spot(g, m), k = at(out, x, z); if (k < 0 || out.pay[k] >= 40) continue; const c = spot(out, k), d = Math.hypot(c[0] - x, c[1] - z), w = seen.get(k); if (!w || d < w[1]) seen.set(k, [m, d]); } for (const [k, [m, d]] of seen) links.push([{ l: g, m }, { l: out, m: k }, d]); }
        for (const q of g.stairs) { if (!q.up || q.toUp === undefined) continue; const u = near(g, q.x, q.z, 2.5); if (u < 0) continue;
          if (g.h.den !== undefined) { const t = ground(q.x, q.z); if (t && t.m >= 0) links.push([{ l: g, m: u }, t, STAIR, q]); continue; }
          const t = of(g.h, q.toUp); if (!t) continue; const twin = t.stairs.filter((e) => e.down !== false || e.up === false).map((e) => [e, Math.hypot(e.x - q.x, e.z - q.z)]).sort((x, y) => x[1] - y[1])[0], e = twin && twin[1] < Math.max(4, q.long) ? twin[0] : q, v = near(t, e.x, e.z, 3); if (v >= 0) links.push([{ l: g, m: u }, { l: t, m: v }, STAIR, q]); }
      }
      const put = (e, floor) => { const g = e.h && of(e.h, floor === undefined ? e.f : floor); if (g) { const m = near(g, e.w[0], e.w[2]); if (m >= 0) return { l: g, m }; } if (e.h && (e.h.den !== undefined || e.f !== -1) && floor === undefined) return null; const t = !e.h && layers.find((q) => !q.out && q.f === -1 && !q.h.whole && at(q, e.w[0], e.w[2]) >= 0 && q.t[at(q, e.w[0], e.w[2])] === 4); return t ? { l: t, m: at(t, e.w[0], e.w[2]) } : out ? { l: out, m: Math.max(0, at(out, e.w[0], e.w[2])) } : null; };
      if (go === 0) for (const e of ends) while (e.h && e.h.den === undefined && e.f !== -1) { const g = of(e.h, e.f); if (g && near(g, e.w[0], e.w[2], 3) >= 0) break; const i = e.h.stack.findIndex((q) => q.f === e.f); if (i < 1) break; e.f = e.h.stack[i - 1].f; } // over a gap in the floor: it's on the one below
      start = put(ends[0]); goal = put(ends[1]); const meets = () => { if (!start || !goal) return false; const seen = new Set([start.l]), go = [start.l]; while (go.length) { const l = go.pop(); for (const [p, q] of links) for (const [u, v] of [[p.l, q.l], [q.l, p.l]]) if (u === l && !seen.has(v)) { seen.add(v); go.push(v); } } return seen.has(goal.l); };
      if (!meets()) { // no stairs are marked that lead there: go as far as the building, and say which floor
        if (start && ends[1].h && ends[1].h.den === undefined && !S.whole) { lost = { to: ends[1].f }; goal = put(ends[1], -1); } if (!lost || !goal || !meets()) return { lost: { to: ends[1].f, from: ends[0].f }, parts: [], steps: [] }; }
      path = search(layers, links, start, goal); if (!path) return { lost: { to: fb, from: fa }, parts: [], steps: [] };
      const more = links.filter((k) => k[3]).filter(([p, q]) => path.some((n, i) => { const e = path[i + 1]; return e && ((n.l === p.l && n.m === p.m && e.l === q.l) || (n.l === q.l && n.m === q.m && e.l === p.l)); })).map(([, q, , t]) => q.l.out && home([t.x, 0, t.z])).filter((h) => h && !houses.includes(h)); if (!more.length) break; houses.push(...more); // comes up inside a building: that one's doors matter too
    }
    return trace(path, links, ends, lost);
  }
  function patch(W, h, fn) { const n = Math.ceil(h.reach / W.cell) + 1, ci = Math.floor((h.cx - W.x) / W.cell), cj = Math.floor((h.cz - W.z) / W.cell); for (let j = Math.max(0, cj - n); j <= Math.min(W.nz - 1, cj + n); j++) for (let i = Math.max(0, ci - n); i <= Math.min(W.nx - 1, ci + n); i++) if (Land.within(h.r, W.x + (i + 0.5) * W.cell, W.z + (j + 0.5) * W.cell)) fn(j * W.nx + i); }

  // From a chain of squares to tidy lines, one for each floor it crosses.
  function trace(path, links, ends, lost) {
    const runs = []; for (const n of path) { const r = runs[runs.length - 1]; if (r && r.l === n.l) r.n.push(n); else runs.push({ l: n.l, n: [n] }); }
    const parts = runs.map((r, i) => {
      const l = r.l, first = i === 0, last = i === runs.length - 1, tip = (k) => spot(l, r.n[k].m), a = first ? [ends[0].w[0], ends[0].w[2]] : tip(0), b = last ? [ends[1].w[0], ends[1].w[2]] : tip(r.n.length - 1);
      if (l.out) return { out: true, pts: Land.way(S.L.walk, a, b) };
      const cost = (p, q) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.max(1, Math.ceil(d / (l.c * 0.5))); let c = 0, was = -1; for (let t = 0; t <= n; t++) { const m = at(l, p[0] + (q[0] - p[0]) * t / n, p[1] + (q[1] - p[1]) * t / n); if (m < 0 || l.pay[m] === Infinity) return 1e9; c += l.pay[m]; if (was >= 0 && (l.t[m] === 5) !== (l.t[was] === 5)) c += SHUT * (n + 1) / Math.max(d, 0.01); was = m; } return c / (n + 1) * d; };
      const keep = [tip(0)]; let k = 0; while (k < r.n.length - 1) { let j = k + 1; for (let hop = Math.min(r.n.length - 1 - k, 240); hop > 1; hop = Math.floor(hop * 0.75)) if (cost(tip(k), tip(k + hop)) <= (r.n[k + hop].g - r.n[k].g) * 1.05 + 0.12) { j = k + hop; break; } keep.push(tip(j)); k = j; }
      if (first && Math.hypot(a[0] - keep[0][0], a[1] - keep[0][1]) > 0.05) keep.unshift(a); if (last && Math.hypot(b[0] - keep[keep.length - 1][0], b[1] - keep[keep.length - 1][1]) > 0.05) keep.push(b);
      return { h: l.h, f: l.f, g: l, corners: keep, pts: round(keep), through: r.n.filter((n, j) => l.t[n.m] === 5 && j && l.t[r.n[j - 1].m] !== 5).map((n) => spot(l, n.m)) };
    });
    const hops = runs.slice(1).map((r, i) => { const p = runs[i], u = p.n[p.n.length - 1], v = r.n[0], k = links.find(([x, y, , q]) => q && ((x.l === u.l && x.m === u.m && y.l === v.l && y.m === v.m) || (y.l === u.l && y.m === u.m && x.l === v.l && x.m === v.m))); return k ? { s: k[3], up: k[0].l === u.l } : null; });
    const len = parts.reduce((s, p) => s + p.pts.reduce((t, q, i) => (i ? t + Math.hypot(q[0] - p.pts[i - 1][0], q[1] - p.pts[i - 1][1]) : 0), 0), 0) + hops.filter(Boolean).length * STAIR; return { parts, hops, lost, len, through: parts.reduce((n, p) => n + (p.through ? p.through.length : 0), 0) };
  }
  const round = (r) => { for (let k = 0; k < 2; k++) { if (r.length < 3) break; const o = [r[0]]; for (let i = 0; i < r.length - 1; i++) { const p = r[i], q = r[i + 1], d = Math.hypot(q[0] - p[0], q[1] - p[1]), e = Math.min(0.25, 0.5 / (d || 1)); if (i) o.push([p[0] + (q[0] - p[0]) * e, p[1] + (q[1] - p[1]) * e]); if (i < r.length - 2) o.push([q[0] - (q[0] - p[0]) * e, q[1] - (q[1] - p[1]) * e]); } o.push(r[r.length - 1]); r = o; } return r; };

  // --- the words: what you'd tell a friend who is walking it
  const turnOf = (a, b) => { const t = Math.atan2(a[0], a[1]) - Math.atan2(b[0], b[1]); return Math.atan2(Math.sin(t), Math.cos(t)) * 180 / Math.PI; }; // from a to b: above 0 is to the right
  const floorWords = (f) => { const n = Geo.floorName(S.art, f).replace(/\s*\([^)]*\)/g, ""), l = n.toLowerCase(); return /^(ground|main)/.test(l) ? "the ground floor" : l === "technical" ? "the technical level" : /floor|level|roof|deck|helipad/.test(l) ? `the ${l}` : /^under/.test(l) ? "the basement" : /^stairs/.test(l) ? "the next deck" : /tunnels|bunkers|garage/.test(l) ? `the ${l}` : `the ${n} deck`; };
  function walk(r) { // the line as steps of a quarter of a metre, and what happens along it
    const T = [], ev = []; let s = 0;
    r.parts.forEach((p, i) => {
      const line = p.out ? p.pts : p.corners, from = T.length, R = p.out ? null : rooms(p.g), inside = (m) => p.f !== -1 || p.h.whole || (m >= 0 && p.g.t[m] !== 4); let was = null, lab = 0;
      const put = (x, z) => {
        const last = T[T.length - 1]; if (last && last.part === i) s += Math.hypot(x - last.x, z - last.z); const m = p.out ? -1 : at(p.g, x, z), q = { x, z, s, part: i, lab: R && m >= 0 ? R.lab[m] : 0, clear: m >= 0 ? p.g.clear[m] : 9, in: p.out ? false : inside(m) }; T.push(q); if (p.out) return;
        if (was !== null && q.in !== was) ev.push({ k: q.in ? "in" : "out", s, i: T.length - 1, x, z, h: p.h, g: p.g }); was = q.in;
        if (q.lab && lab && q.lab !== lab) { const d = R.doors.filter((e) => (e.a === lab && e.b === q.lab) || (e.b === lab && e.a === q.lab)).map((e) => [e, Math.hypot(e.x - x, e.z - z)]).sort((u, v) => u[1] - v[1])[0]; if (d && d[1] < 2) ev.push({ k: "door", s, i: T.length - 1, x, z, door: d[0], room: lab, R, g: p.g }); } if (q.lab) lab = q.lab;
      };
      line.forEach((q, j) => { const b = line[j + 1]; put(q[0], q[1]); if (!b) return; const n = Math.floor(Math.hypot(b[0] - q[0], b[1] - q[1]) / (p.out ? 2 : 0.25)); for (let t = 1; t < n; t++) put(q[0] + (b[0] - q[0]) * t / n, q[1] + (b[1] - q[1]) * t / n); });
      for (const w of p.through || []) { let best = null, far = 2; for (let j = from; j < T.length; j++) { const d = Math.hypot(T[j].x - w[0], T[j].z - w[1]); if (d < far) { far = d; best = T[j]; } } const e = best && ev.find((q) => Math.abs(q.s - best.s) < 1.6 && q.i >= from); if (e) e.wall = true; else if (best) ev.push({ k: "wall", s: best.s, i: T.indexOf(best), wall: true }); }
      const hop = r.hops[i]; if (hop) { const small1 = !hop.s.ramp && (hop.s.wide * hop.s.long < 1.5 || Math.min(hop.s.wide, hop.s.long) < 0.75); ev.push({ k: "stairs", s, i: T.length - 1, up: hop.up, to: r.parts[i + 1].out ? -1 : r.parts[i + 1].f, what: hop.s.ramp ? "ramp" : small1 ? "ladder" : "stairs", open: hop.s.open, den: r.parts[i + 1].out || (r.parts[i + 1].f === -1 && p.h && p.h.den !== undefined) }); }
    });
    const head = (i, a, b) => { const p = T[i].part, s0 = T[i].s; let u = null, v = null; for (let j = i; j >= 0 && T[j].part === p; j--) { if (T[j].s <= s0 + b) { v = v || T[j]; } if (T[j].s <= s0 + a) { u = T[j]; break; } u = T[j]; } for (let j = i; j < T.length && T[j].part === p; j++) { if (T[j].s <= s0 + b) v = T[j]; if (T[j].s <= s0 + a) u = T[j]; } return u && v && u !== v ? [v.x - u.x, v.z - u.z] : null; };
    // Bends in a corridor, where there's no door to steer by.
    for (let i = 0; i < T.length; i += 2) { const q = T[i]; if (r.parts[q.part].out || !q.in || q.clear > 1.7) continue; const a = head(i, -2.6, -0.5), b = head(i, 0.5, 2.6); if (!a || !b || Math.hypot(...a) < 1.5 || Math.hypot(...b) < 1.5) continue; const t = turnOf(a, b); if (Math.abs(t) < 58 || ev.some((e) => Math.abs(e.s - q.s) < 2.6 && T[e.i].part === q.part)) continue; ev.push({ k: "turn", s: q.s, i, t }); }
    ev.sort((a, b) => a.i - b.i || a.s - b.s);
    for (const e of ev) { if (e.t !== undefined || e.k === "stairs") continue; const a = head(e.i, -2.8, -0.5), b = head(e.i, 0.3, 1.5); e.t = a && b ? turnOf(a, b) : 0; }
    return { T, ev, len: s, head };
  }
  // "Second door on your right": how many doors on that side you pass first. Null when the plan leaves room for doubt.
  function nth(e, w, from) {
    const side = e.t > 0 ? 1 : -1, span = w.T.filter((q, i) => i <= e.i && q.s >= from + 0.4 && q.s < e.s - 0.6 && q.lab === e.room && q.part === w.T[e.i].part); if (!span.length) return null; let n = 1; const mine = new Set([e.door]);
    const past = (x, z) => { let best = null, far = 3.4, i = 0; span.forEach((q, j) => { const d = Math.hypot(q.x - x, q.z - z); if (d < far) { far = d; best = q; i = j; } }); if (!best || i === 0 || i === span.length - 1) return 0; const a = span[Math.max(0, i - 3)], b = span[Math.min(span.length - 1, i + 3)]; return turnOf([b.x - a.x, b.z - a.z], [x - best.x, z - best.z]) > 0 ? 1 : -1; };
    for (const d of e.R.doors) if (d !== e.door && (d.a === e.room || d.b === e.room) && past(d.x, d.z) === side) { n++; mine.add(d); }
    const known = new Set([...mine].flatMap((d) => [d.a, d.b])), odd = new Set(); // a room on that side with no door to here might have one the plan leaves out
    for (let j = 3; j < span.length - 3; j += 3) { const a = span[j - 3], b = span[j + 3], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, u = (-(b.z - a.z) / l) * side, v = ((b.x - a.x) / l) * side; let wall = 0; for (let d = 0.4; d < 4.2; d += 0.2) { const m = at(e.g, span[j].x + u * d, span[j].z + v * d); if (m < 0) break; if (e.g.t[m] === 5) wall++; else if (wall) { if (wall < 5 && e.R.lab[m] && !known.has(e.R.lab[m])) odd.add(e.R.lab[m]); break; } } }
    return odd.size ? null : n;
  }
  const NTH = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"], m5 = (d) => (d < 20 ? Math.max(1, Math.round(d)) : Math.round(d / 5) * 5), LR = (t) => (t > 0 ? "right" : "left");
  const facing = (t) => (Math.abs(t) < 35 ? "ahead" : Math.abs(t) > 145 ? "behind you" : `to your ${LR(t)}`);
  /* look: which way you were facing, as a step on the ground. Gives { text, next }: the whole way, and only the first bit of it. */
  function tell(r, look, unit = "m") {
    if (!r || r.plain) return null; if (!r.parts.length) return { text: `It's ${r.lost.to === -1 ? "on the ground floor" : /bunkers|tunnels|garage/i.test(Geo.floorName(S.art, r.lost.to)) ? `in ${floorWords(r.lost.to)}` : `on ${floorWords(r.lost.to)}`}. The plans don't show a way there.`, next: "" };
    const w = r.walked || (r.walked = walk(r)), far = (d) => `${m5(d)} ${unit === "m" ? "m" : m5(d) === 1 ? "metre" : "metres"}`, list = [];
    for (const e of w.ev) { // drop what you'd do without being told, and join flights of one staircase
      const last = list[list.length - 1]; if (e.k === "stairs" && last && last.k === "stairs" && last.up === e.up && e.s - last.s < 9 && !last.den) { last.to = e.to; last.den = e.den; last.i = e.i; last.s = e.s; continue; }
      if (last && (e.k === "door" || e.k === "wall") && /in|out/.test(last.k) && e.s - last.s < 1.6) { if (e.door && e.door.key) last.key = e.door.key; continue; } if (last && /in|out/.test(e.k) && last.k === "door" && e.s - last.s < 1.6) list.pop();
      if (e.k === "door" && !e.door.key && Math.abs(e.t) < 38 && !e.wall && !(w.len - e.s < 7)) continue; list.push({ ...e });
    }
    // In one door and straight out of another is one thing to do; a step under an overhang is nothing at all.
    for (let i = 0; i + 1 < list.length; i++) { const a = list[i], b = list[i + 1], gap = b.s - a.s; if (a.k === "in" && b.k === "out") { if (gap < 3) list.splice(i--, 2); else { a.k = "through"; a.wall = a.wall || b.wall; a.end = b.s; list.splice(i + 1, 1); } } else if (a.k === "out" && b.k === "in" && gap < 3) list.splice(i--, 2); }
    const say = (e, from) => { let t; if (e.k === "through") t = "straight through the building"; else if (e.k === "in") t = e.wall ? "into the building" : "in by the door"; else if (e.k === "out") t = e.wall ? "out of the building" : "out by the door"; else if (e.k === "wall") t = "on into the next room"; else if (e.k === "turn") t = `go ${LR(e.t)}`; else if (e.k === "stairs") t = e.open ? (e.up ? "out into the open" : "into the shelter") : `${e.up ? "up" : "down"} the ${e.what} to ${e.den ? "ground level" : floorWords(e.to)}`; else { const n = Math.abs(e.t) < 38 || from === null ? null : nth(e, w, from); t = Math.abs(e.t) < 38 || from === null || (!from && !e.R) ? "through the door" : `${n && NTH[n] ? NTH[n] + " " : ""}door on your ${LR(e.t)}`; } const key = e.key || (e.door && e.door.key); return key ? `${t} (needs the ${Store.itemName(key)})` : t; };
    const total = w.len, along = w.T.length > 1 ? (() => { const q = w.T.find((q) => q.s >= Math.min(5, total * 0.9) || q.part) || w.T[w.T.length - 1]; return [q.x - w.T[0].x, q.z - w.T[0].z]; })() : null, side = look && along && Math.hypot(...along) > 0.3 ? facing(turnOf(look, along)) : "";
    const tail = `${r.lost ? ` It's on ${floorWords(r.lost.to)}, but the plans don't mark stairs up to it.` : ""}${r.through ? " The plan shows no door where the line goes through a wall." : ""}`;
    if (!list.length) return { text: `${far(total)} ${side || "away"}${w.T.every((q) => q.lab === w.T[0].lab) && w.T[0].in ? ", in the same room" : ""}.${tail}`, next: "", ev: w.ev };
    let keyed = ""; const first = list[0], start = first.s < 2.5 ? "" : `${far(first.s)} ${side || "on"}, `, cap = (t) => t[0].toUpperCase() + t.slice(1), out = first.k === "turn" && start ? [start.slice(0, -2), say(first, null)] : [start + say(first, first.s < 2.5 ? null : 0)]; let prev = first.end || first.s; const end = list.length > 5 ? 4 : list.length;
    for (const e of list.slice(1, end)) { const gap = e.s - prev; out.push(`${gap > (e.k === "turn" ? 6 : 14) ? `${far(gap)} on, ` : ""}${say(e, prev)}`); prev = e.end || e.s; } if (end < list.length) { out.push("follow the line"); const k = list.slice(end).map((e) => e.key || (e.door && e.door.key)).find(Boolean); if (k) keyed = ` It needs the ${Store.itemName(k)}.`; } else if (total - prev > 7) out.push(`${far(total - prev)} more`);
    return { text: `${cap(out.join(", then "))}.${keyed}${tail}`, next: `${cap(first.k === "turn" ? out.slice(0, start ? 3 : 2).join(", then ") : out[0])}.`, ev: w.ev };
  }

  // --- remembered, so nothing is worked out twice: a new answer comes only with a new spot
  const { state } = Store, memo = new Map(), asked = new Set(), queue = []; let busy = false, tick = 0;
  const name = (a, b) => [...a, ...b].map((v) => v.toFixed(1)).join();
  function leg(a, b, first) { if (!S || S.slug !== state.map || !a || !b) return undefined; const k = name(a, b); if (!asked.has(k)) { asked.add(k); queue[first ? "unshift" : "push"]([k, a, b, first]); run(); } return memo.get(k); }
  async function run() {
    if (busy) return; busy = true; let told = performance.now(), owed = false; const tellAll = () => { owed = false; told = performance.now(); Store.set({ wayTick: ++tick }); };
    while (queue.length) { const [k, a, b, first] = queue.shift(), s = S; let r = null; try { r = await find(a, b); } catch (e) { console.warn("way", e); } if (S !== s) continue; memo.set(k, r || false); if (memo.size > 160) { const old = memo.keys().next().value; memo.delete(old); asked.delete(old); } owed = true; if (first || performance.now() - told > 500) tellAll(); }
    busy = false; if (owed) tellAll();
  }
  const me = () => (state.me && state.me.map === state.map ? state.me : null), look = () => { const m = me(); return m && m.dir && S ? S.L.turn(m.dir[0], m.dir[1]).map((v, i) => v - S.L.turn(0, 0)[i]) : null; };
  // The way from where you stood in your last screenshot to what's next.
  function now(unit) { const m = me(), n = m && Plan.next(); if (!n || !n.p) return null; const r = leg(m.p, n.p, true); return r ? { r, n, ...(tell(r, look(), unit) || {}) } : null; }
  const wait = async (ms) => { const m = me(), n = m && Plan.next(); if (!n || !n.p || !S || S.slug !== state.map) return; const k = name(m.p, n.p), end = performance.now() + ms; leg(m.p, n.p, true); while (!memo.has(k) && performance.now() < end) await new Promise((r) => setTimeout(r, 60)); };
  // Every part of a leg as one line on the flat map.
  const flat = (r) => r.parts.flatMap((p) => p.pts);
  window.Paths = { find, grid, rooms, at, spot, near, tell, leg, now, wait, flat, use: (s) => { S = { L: s.L, art: s.art, svg: s.svg, M: s.M, slug: s.slug, whole: s.whole }; memo.clear(); asked.clear(); queue.length = 0; } };
})();

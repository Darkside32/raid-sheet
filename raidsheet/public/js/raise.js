/* Puts up everything that stands on the land: buildings with proper walls and roofs, fences, pylons, boulders,
   trees, and each map's landmarks (sites.js says what they are and where). deep.js draws the result. */
(function () {
  "use strict";
  const { make } = Kit, TAU = Math.PI * 2;
  const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
  const pick = (a, h) => a[Math.min(a.length - 1, Math.floor(h * a.length))];

  // The tightest box round an outline: middle, length, width, and which way it runs.
  function hug(r) {
    let best = null;
    const seen = new Set();
    r.forEach((p, i) => { const q = r[(i + 1) % r.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), k = Math.round(a * 60); if (seen.has(k) || Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.5) return; seen.add(k); const c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, z] of r) { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const w = u1 - u0, d = v1 - v0; if (!best || w * d < best.area) best = { area: w * d, w, d, a, mu: (u0 + u1) / 2, mv: (v0 + v1) / 2 }; });
    if (!best) return null;
    const c = Math.cos(best.a), s = Math.sin(best.a), turn = best.w < best.d ? Math.PI / 2 : 0;
    return { x: best.mu * c - best.mv * s, z: best.mu * s + best.mv * c, l: Math.max(best.w, best.d), w: Math.min(best.w, best.d), yaw: -(best.a + turn), area: best.area };
  }

  // The same outline drawn in by d all the way round, or null where it's too narrow for that.
  function drawIn(rings, d) {
    const edges = rings.flatMap((r) => r.map((p, i) => [p, r[(i + 1) % r.length]])), far = (x, z) => { let m = 1e9; for (const [p, q] of edges) { const dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t)); } return m; };
    const out = rings.map((r, n) => { const s = (Land.area(r) > 0) === (n === 0) ? 1 : -1, N = r.length; return r.map((p, i) => { const a = r[(i + N - 1) % N], b = r[(i + 1) % N], l0 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l1 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1, n0 = [s * (p[1] - a[1]) / l0, -s * (p[0] - a[0]) / l0], n1 = [s * (b[1] - p[1]) / l1, -s * (b[0] - p[0]) / l1], k = d / Math.max(0.35, 1 + n0[0] * n1[0] + n0[1] * n1[1]); return [p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k]; }); });
    return out.every((q, n) => q.every((p, i) => { const r = rings[n], e = q[(i + 1) % q.length], a = r[i], b = r[(i + 1) % r.length]; return (e[0] - p[0]) * (b[0] - a[0]) + (e[1] - p[1]) * (b[1] - a[1]) > 0 && far(p[0], p[1]) > d * 0.86 && far((p[0] + e[0]) / 2, (p[1] + e[1]) / 2) > d * 0.86; })) ? out : null;
  }

  // --- one building
  const WINDOWED = new Set(["panel", "brick", "curtain", "plaster"]);
  function house(k, s, st, L) {
    const { r, holes, base } = s, tall = s.tall, box = s.hug, top = base + tall, fl = Math.max(1, Math.round(tall / (st.storey || 3.1))), win = WINDOWED.has(st.wall), wide = st.bay || (st.wall === "curtain" ? 1.6 : 3.1), gable = st.roof === "gable" || st.roof === "arch", c = Kit.hex(st.c), h1 = hash(s.cx, s.cz);
    const walls = [];
    for (const ring of [r, ...holes]) { const out = (Land.area(ring) > 0) === (ring === r); ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; walls.push(out ? [p, q] : [q, p]); }); }
    k.at(0, 0, 0); k.gone = 0;
    if (st.shell) { // floors on columns, no walls yet
      const n = st.shell, f = tall / n, t = Land.roof(r, holes), c2 = Kit.hex(st.c);
      for (let i = 0; i <= n; i++) { const y = base + i * f; k.gone = i ? 1 : 0; for (const [yy, d] of i ? [[y, 0], [y - 0.35, 1]] : [[y + 0.1, 0]]) { k.mat("concrete", Kit.shade(c2, d ? 0.7 : 1)); for (let j = 0; j + 2 < t.length; j += 3) { const [a, b, e] = [t[j], t[j + 1], t[j + 2]], up = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]) < 0, v = up !== !!d ? [a, b, e] : [a, e, b]; k.tri([v[0][0], yy, v[0][1]], [v[1][0], yy, v[1][1]], [v[2][0], yy, v[2][1]], [0, d ? -1 : 1, 0], v[0], v[1], v[2]); } } if (i) for (const [p, q] of walls) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); k.mat("concrete", c2).quad([p[0], y - 0.35, p[1]], [q[0], y - 0.35, q[1]], [q[0], y, q[1]], [p[0], y, p[1]], l, 0.35); } }
      const { l, w, yaw, x, z } = box, co = Math.cos(yaw), sn = Math.sin(yaw); k.mat("concrete", Kit.shade(c2, 0.9));
      for (let u = -l / 2 + 1; u < l / 2; u += 5.6) for (let v = -w / 2 + 1; v < w / 2; v += 5.6) { const X = x + u * co + v * sn, Z = z - u * sn + v * co; if (!Land.within(r, X, Z)) continue; for (let i = 0; i < n; i++) { k.gone = i ? 1 : 0; k.at(X, base + i * f, Z, yaw).box(0, 0, 0, 0.55, f - 0.3, 0.55); } }
      k.at(0, 0, 0); for (const [p, q] of walls) if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 2.4) for (let i = 0; i < n - 1; i++) if (hash(p[0] + i, q[1]) < 0.4) { const y = base + i * f; k.gone = i ? 1 : 0; k.mat("brickwork", "#a5694f"); k.quad([p[0], y, p[1]], [q[0], y, q[1]], [q[0], y + f * 0.62, q[1]], [p[0], y + f * 0.62, p[1]], 1, 1); k.quad([q[0], y, q[1]], [p[0], y, p[1]], [p[0], y + f * 0.62, p[1]], [q[0], y + f * 0.62, q[1]], 1, 1); }
      k.gone = 0; return;
    }
    const wallTop = gable ? top - (st.rise = Math.min(st.riseTo || 4.5, box.w * (st.roof === "arch" ? 0.3 : 0.26))) : top;
    const rough = [];
    for (const [p, q] of walls) {
      const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz); if (l < 0.05) continue;
      const n = [-dz / l, 0, dx / l], bays = win && l > (st.wall === "curtain" ? 0.7 : 1.5) ? Math.max(1, Math.round(l / wide)) : 0, un = win ? (bays || 0.001) : l, vy = (y) => (win ? (y - base) / tall * fl : y - base);
      k.mat(st.wall, c);
      const A = [p[0], base - 1.8, p[1]], B = [q[0], base - 1.8, q[1]], C = [q[0], wallTop, q[1]], D = [p[0], wallTop, p[1]], v0 = vy(base - 1.8), v1 = vy(wallTop);
      k.tri(A, B, C, n, [0, v0], [un, v0], [un, v1]); k.tri(A, C, D, n, [0, v0], [un, v1], [0, v1]);
      const yaw = Math.atan2(-dz, dx), mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, side = (o) => [mx + n[0] * o, mz + n[2] * o];
      if (!gable && l > 0.8 && st.edge !== 0) { k.gone = 1; k.mat("concrete", st.cap || Kit.shade(c, st.wall === "curtain" ? 0.7 : 0.86)); k.at(mx, top, mz, yaw).box(0, -0.06, 0, l + 0.36, 0.22, 0.44); k.at(0, 0, 0); k.gone = 0; }
      if (l > 1.4 && st.wall !== "curtain") { k.mat("concrete", "#75736a"); const e = side(0.06); k.at(e[0], base - 0.4, e[1], yaw).box(0, 0, 0, l + 0.12, 0.85, 0.12); k.at(0, 0, 0); }
      if (l > 1.6 && !st.bareWalls) trim(k, s, st, { l, yaw, mx, mz, n, bays, p, dx: dx / l, dz: dz / l, fl }, wallTop, house.small);
      if (l > 5) rough.push({ l, yaw, mx, mz, n, bays, p, dx: dx / l, dz: dz / l });
    }
    // Ways in: gates on sheds and warehouses, doors with a small roof elsewhere.
    rough.sort((a, b) => b.l - a.l);
    rough.slice(0, s.size > 700 ? 4 : 2).forEach((e, i) => {
      const big = !win && tall > 4.4 && e.l > 9, w = big ? Math.min(5, e.l * 0.4) : 1.5, h = big ? Math.min(4.6, tall * 0.72) : 2.3, at = (hash(e.mx, e.mz) - 0.5) * (e.l - w - 2.5) * 0.7, g = L.H(e.mx + e.dx * at + e.n[0], e.mz + e.dz * at + e.n[2]), y = Math.max(base - 0.3, Math.min(base + 1.4, g));
      k.at(e.mx + e.dx * at + e.n[0] * 0.05, y, e.mz + e.dz * at + e.n[2] * 0.05, e.yaw);
      k.mat("matte", "#3a3a35").box(0, 0, 0, w + 0.3, h + 0.15, 0.1); k.mat(big ? "corrugated" : st.wall === "curtain" || st.shop ? "shop" : "matte", big ? st.gate || "#6d6f69" : "#4a3f33").box(0, 0, 0, w, h, 0.2);
      if (!big && st.wall !== "curtain" && i < 3) k.mat("concrete", "#8b887c").box(0, h + 0.35, 0.7, w + 1.4, 0.18, 1.7, { under: true });
      k.at(0, 0, 0);
    });
    if (st.balcony && win && fl > 2) for (const e of rough.slice(0, 2)) for (let b = 1; b < e.bays - 1; b++) if (hash(b * 7.1, e.mx) < st.balcony) for (let f = 1; f < fl; f++) { const u = (b + 0.5) / e.bays * e.l; k.at(e.p[0] + e.dx * u + e.n[0] * 0.55, base + f * tall / fl, e.p[1] + e.dz * u + e.n[2] * 0.55, e.yaw); k.mat("concrete", "#a09d90").box(0, 0, 0, 2.7, 0.16, 1.1, { under: true }); k.mat("matte", pick(["#8c8a7e", "#7b8a86", "#a08e74", "#6f7f8c"], hash(f, u))).box(0, 0.16, 0.52, 2.7, 0.95, 0.06); for (const q of [-1.32, 1.32]) k.box(q, 0.16, 0, 0.06, 0.95, 1.06); k.at(0, 0, 0); }

    // The roof
    if (!gable && st.edge !== 0 && st.roof !== "hip" && s.size > 240 && tall > 7 && h1 < 0.45 && !house.small) { k.gone = 1; rail(k, walls, top + 0.12); }
    k.gone = 1; const rc = st.rc || "#6f6c62";
    if (gable) {
      const { l, w } = box, rise = st.rise; k.at(box.x, 0, box.z, box.yaw);
      if (st.roof === "gable") {
        const e = 0.5, y = wallTop - rise * e / (w / 2), b = w / 2 + e, a = l / 2 + e, sl = Math.hypot(b, rise + rise * e / (w / 2));
        for (const q of [-1, 1]) { const P = [[-a * q, y, b * q], [a * q, y, b * q], [a * q, wallTop + rise, 0], [-a * q, wallTop + rise, 0]]; k.mat(st.rm || "metalRoof", rc).quad(...P, 2 * a, sl); const U = P.map((v) => [v[0], v[1] - 0.22, v[2]]); k.mat("wood", "#4c4437"); k.quad(U[3], U[2], U[1], U[0]); k.quad(U[0], U[1], P[1], P[0]); k.quad(U[1], U[2], P[2], P[1]); k.quad(U[3], U[0], P[0], P[3]); k.mat(st.wall, c).tri([q * l / 2, wallTop, q * w / 2], [q * l / 2, wallTop, -q * w / 2], [q * l / 2, wallTop + rise, 0], [q, 0, 0], win ? [0.01, 0] : [0, tall], win ? [0.01, 0] : [w, tall], win ? [0.01, 0] : [w / 2, tall + rise]); }
        k.mat("metal", Kit.shade(Kit.hex(rc), 0.8)).box(0, wallTop + rise - 0.05, 0, 2 * a, 0.14, 0.5);
        for (const q of [-1, 1]) { k.mat("metal", "#7d7f78").box(0, y - 0.16, q * (b + 0.06), 2 * a, 0.13, 0.16, { under: true }); for (const u of [-a + 0.3, a - 0.3]) k.bar([u, y - 0.12, q * (b + 0.06)], [u, s.base + 0.2, q * (w / 2 + 0.1)], 0.09); } // gutters
        const slope = (u, v) => wallTop + rise * (1 - Math.abs(v) / (w / 2)), tiled = st.rm === "tiles", many = Math.min(10, Math.round(l / (tiled ? 7 : 9)));
        if (s.size > 45 && !house.small) for (let i = 0; i < many; i++) { const u = ((i + 0.5) / many - 0.5) * l * 0.88, g = hash(i * 3.3, s.cx); if (!tiled && w > 9) { k.mat("metal", "#85877f").cyl(u, wallTop + rise - 0.2, 0, 0.36, 0.36, 0.75, 10); k.cyl(u, wallTop + rise + 0.5, 0, 0.56, 0.14, 0.34, 10); } else if (g < 0.4) { const v = (g < 0.2 ? 1 : -1) * w * 0.16; k.mat(g < 0.25 ? "brickwork" : "concrete", g < 0.25 ? "#9a6a55" : "#99978b"); k.box(u, slope(u, v) - 0.6, v, 0.85, rise * 0.32 + 1.5, 0.6); k.mat("concrete", "#8f8c80").box(u, slope(u, v) + rise * 0.32 + 0.9, v, 1.05, 0.12, 0.8, { under: true }); } else if (tiled && g < 0.8) { const q = g < 0.6 ? 1 : -1, v0 = q * w * 0.30, v1 = q * w * 0.17, o = 0.09, P = [[u - 0.45 * q, slope(u, v0) + o, v0], [u + 0.45 * q, slope(u, v0) + o, v0], [u + 0.45 * q, slope(u, v1) + o, v1], [u - 0.45 * q, slope(u, v1) + o, v1]]; k.mat("glass", "#5b7075").quad(...P); k.mat("metal", "#6a6b64"); for (let e = 0; e < 4; e++) k.bar(P[e], P[(e + 1) % 4], 0.09); } }
      } else {
        const n = 12, a = l / 2 + 0.3, at = (i) => { const f = i / n * Math.PI; return [Math.cos(f) * (w / 2 + 0.2), Math.sin(f) * rise]; };
        for (let i = 0; i < n; i++) { const [z0, y0] = at(i), [z1, y1] = at(i + 1), f = (i + 0.5) / n * Math.PI; k.mat(st.rm || "metalRoof", rc).quad([-a, wallTop + y0, z0], [a, wallTop + y0, z0], [a, wallTop + y1, z1], [-a, wallTop + y1, z1], 2 * a, w * 0.13, [0, Math.sin(f), Math.cos(f)]); for (const q of [-1, 1]) k.mat(st.wall, c).tri([q * l / 2, wallTop, 0], q > 0 ? [q * l / 2, wallTop + y0, z0] : [q * l / 2, wallTop + y1, z1], q > 0 ? [q * l / 2, wallTop + y1, z1] : [q * l / 2, wallTop + y0, z0], [q, 0, 0], [0.01, 0], [0.01, 0], [0.01, 0]); }
      }
      k.at(0, 0, 0);
    } else if (st.roof === "hip" && [6, 4.6, 3.4, 2.4, 1.6].some((d) => { // sloping metal sheets round the edge, flat along the top
      const q = drawIn([r, ...holes], d); if (!q) return false; const rise = Math.min(st.riseTo || 3.4, d * 0.62), y = top + 0.05;
      [r, ...holes].forEach((g, n) => { const s1 = (Land.area(g) > 0) === (n === 0); g.forEach((p, i) => { const j = (i + 1) % g.length, [A, B, C, D] = s1 ? [p, g[j], q[n][j], q[n][i]] : [g[j], p, q[n][i], q[n][j]]; k.mat(st.rm || "metalRoof", rc).quad([A[0], y, A[1]], [B[0], y, B[1]], [C[0], y + rise, C[1]], [D[0], y + rise, D[1]], Math.hypot(B[0] - A[0], B[1] - A[1]), Math.hypot(d, rise)); }); });
      const t = Land.roof(q[0], q.slice(1)); k.mat("flat", Kit.shade(Kit.hex(rc), 0.86)); for (let i = 0; i + 2 < t.length; i += 3) { const [a, b, e] = [t[i], t[i + 1], t[i + 2]], up = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]) < 0, v = up ? [a, b, e] : [a, e, b]; k.tri([v[0][0], y + rise, v[0][1]], [v[1][0], y + rise, v[1][1]], [v[2][0], y + rise, v[2][1]], [0, 1, 0], v[0], v[1], v[2]); }
      if (s.size > 90 && st.top !== 0) topping(k, { ...s, r: q[0], holes: q.slice(1) }, st, y + rise, L); return true;
    })) { /* done */ } else if (st.roof !== "none") {
      const y = top - (st.edge === 0 ? 0 : 0.55), t = Land.roof(r, holes); k.mat(st.rm || "flat", rc);
      for (let i = 0; i + 2 < t.length; i += 3) { const [a, b, d] = [t[i], t[i + 1], t[i + 2]]; const up = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0; const v = up ? [a, b, d] : [a, d, b]; k.tri([v[0][0], y, v[0][1]], [v[1][0], y, v[1][1]], [v[2][0], y, v[2][1]], [0, 1, 0], v[0], v[1], v[2]); }
      if (s.size > 40 && st.top !== 0) topping(k, s, st, y, L);
    }
    // Towers: the same outline again, drawn in, stacked on the roof below. bands: pale balconies round every storey.
    let at = top; const mid = [box.x, box.z], ring = (f, t) => r.map((p) => [mid[0] + (t.x || 0) + (p[0] - mid[0]) * f, mid[1] + (t.z || 0) + (p[1] - mid[1]) * f]);
    const lid = (q, y, m, c2, down) => { const t = Land.roof(q, []); k.mat(m, c2); for (let i = 0; i + 2 < t.length; i += 3) { const [a, b, d] = [t[i], t[i + 1], t[i + 2]], up = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0, v = up !== !!down ? [a, b, d] : [a, d, b]; k.tri([v[0][0], y, v[0][1]], [v[1][0], y, v[1][1]], [v[2][0], y, v[2][1]], [0, down ? -1 : 1, 0], v[0], v[1], v[2]); } };
    const skirt = (q, y0, y1, m, c2, n) => q.forEach((p, i) => { let a = p, b = q[(i + 1) % q.length]; if (!(Land.area(q) > 0)) [a, b] = [b, a]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.05) return; const u = n ? Math.max(1, Math.round(l / (m === "curtain" ? 1.6 : 3.1))) : l; k.mat(m, c2).quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], u, n || y1 - y0); });
    for (const t of st.tower || []) {
      k.gone = 1; const q = ring(t.f, t), m = t.wall || "curtain", n = Math.max(1, Math.round(t.h / 3.7)), c2 = Kit.hex(t.c || st.c); skirt(q, at - 0.6, at + t.h, m, c2, n); lid(q, at + t.h - 0.4, "flat", st.rc || "#5d5e59"); if (t.bands) for (let i = 1; i <= n; i++) { const o = ring(t.f * 1.05, t), y = at + t.h * i / n - 0.5; skirt(o, y, y + 1.1, "concrete", Kit.hex(t.bands)); lid(o, y + 1.05, "concrete", Kit.hex(t.bands)); lid(o, y, "concrete", Kit.hex(t.bands), 1); }
      topping(k, { ...s, r: q, holes: [], size: s.size * t.f * t.f, hug: { ...box, l: box.l * t.f, w: box.w * t.f, x: box.x + (t.x || 0), z: box.z + (t.z || 0) } }, { ...st, wall: m }, at + t.h - 0.4, L); at += t.h;
    }
    k.gone = 0;
  }
  // --- what stands on roofs and hangs off walls, so buildings look lived in from above
  const shade = (c, f) => Kit.shade(typeof c === "string" ? Kit.hex(c) : c, f);
  const bits = {
    hut(k, st) { // the top of a staircase, with its door and a rung ladder up the back
      const w = st.wall === "brick" ? "brickwork" : st.wall === "corrugated" || st.wall === "curtain" ? "corrugated" : "plaster"; k.mat(w === "plaster" ? "concrete" : w, shade(st.c, 0.92));
      k.box(0, 0, 0, 4.4, 2.6, 3.2); k.mat("flat", "#66645c").box(0, 2.6, 0, 4.8, 0.16, 3.6, { under: true }); k.mat("metal", "#8e8f88"); for (const q of [-1.82, 1.82]) k.box(0, 2.74, q, 4.84, 0.1, 0.1);
      k.mat("paint", "#4c5a50").box(2.22, 0.12, 0.5, 0.08, 2.02, 0.95); k.mat("matte", "#2a2a27").box(2.27, 1.0, 0.86, 0.06, 0.14, 0.05); k.mat("concrete", "#8f8d82").box(2.75, 0, 0.5, 1.1, 0.14, 1.5); k.mat("metal", "#8a8b84").box(2.7, 2.28, 0.5, 1, 0.06, 1.5, { under: true }); k.mat("matte", "#d9cfa6").box(2.25, 2.36, -0.4, 0.12, 0.14, 0.26);
      k.mat("matte", "#7d7a70"); for (const q of [-0.22, 0.22]) k.bar([-2.3, 0, q], [-2.3, 3.3, q], 0.05); for (let y = 0.3; y < 3.2; y += 0.34) k.bar([-2.3, y, -0.22], [-2.3, y, 0.22], 0.04);
    },
    hatch(k) { k.mat("concrete", "#8d8b80").box(0, 0, 0, 1.25, 0.32, 1.25); k.mat("metal", "#85867e").box(0, 0.32, 0, 1.1, 0.07, 1.1); k.mat("matte", "#c79f35"); for (const [a, b] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) k.bar([a, 0, b], [a, 1.05, b], 0.05); for (const y of [0.55, 1.05]) { k.bar([-0.8, y, -0.8], [0.8, y, -0.8], 0.045); k.bar([0.8, y, -0.8], [0.8, y, 0.8], 0.045); k.bar([0.8, y, 0.8], [-0.8, y, 0.8], 0.045); } },
    cooler(k, n = 2) { // an air-conditioning unit with its fans
      const l = 1.25 * n + 0.2; k.mat("matte", "#5a5b55"); for (const q of [-l / 2 + 0.2, l / 2 - 0.2]) k.box(q, 0, 0, 0.12, 0.28, 1.2); k.mat("paint", "#b9b9ae").box(0, 0.28, 0, l, 1.15, 1.25); k.mat("matte", "#55574f"); for (const q of [-0.63, 0.63]) for (let y = 0.42; y < 1.3; y += 0.13) k.box(0, y, q, l - 0.24, 0.05, 0.03);
      for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 1.25; k.mat("metal", "#8b8c84").cyl(x, 1.43, 0, 0.54, 0.54, 0.17, 14, { open: true }); k.mat("matte", "#1b1d1c").cyl(x, 1.44, 0, 0.52, 0.52, 0.02, 14); k.mat("matte", "#6d6e67"); for (let a = 0; a < 3; a++) { const c = Math.cos(a * Math.PI / 3) * 0.5, q = Math.sin(a * Math.PI / 3) * 0.5; k.bar([-c + x, 1.57, -q], [c + x, 1.57, q], 0.05); } k.cyl(x, 1.5, 0, 0.13, 0.13, 0.1, 8); }
      k.mat("metal", "#a5a69c").bar([l / 2, 0.5, 0.3], [l / 2 + 0.7, 0.5, 0.3], 0.09); k.bar([l / 2 + 0.7, 0.5, 0.3], [l / 2 + 0.7, 0, 0.3], 0.09);
    },
    split(k) { k.mat("paint", "#c3c2b6").box(0, 0.16, 0, 0.95, 0.72, 0.36); k.mat("matte", "#3a3c39").box(0.14, 0.26, 0.19, 0.5, 0.5, 0.02); k.mat("matte", "#6c6d66"); for (const q of [-0.36, 0.36]) k.box(q, 0, 0, 0.08, 0.16, 0.42); },
    cowl(k, h = 1) { k.mat("metal", "#8f8f85").cyl(0, 0, 0, 0.34, 0.34, 0.12, 10); k.cyl(0, 0.1, 0, 0.2, 0.2, h, 10, { open: true }); k.mat("metal", "#7e7f77").cyl(0, h + 0.05, 0, 0.4, 0.1, 0.24, 10); k.cyl(0, h - 0.06, 0, 0.24, 0.24, 0.05, 10); },
    pipes(k, n = 4) { for (let i = 0; i < n; i++) { k.mat("matte", i % 3 ? "#5d5e57" : "#8a6552").cyl(i * 0.62 - (n - 1) * 0.31, 0, 0, 0.09, 0.09, 0.75 + (i % 2) * 0.35, 7); k.mat("metal", "#85867e").cyl(i * 0.62 - (n - 1) * 0.31, 0.78 + (i % 2) * 0.35, 0, 0.17, 0.04, 0.12, 7); } },
    duct(k, l = 6) { k.mat("metal", "#a3a499"); k.box(0, 0.42, 0, l, 0.62, 0.8, { under: true }); for (let x = -l / 2; x <= l / 2; x += 1.25) k.box(x, 0.39, 0, 0.07, 0.68, 0.86); k.box(-l / 2 - 0.1, 0, 0, 0.8, 1.04, 0.8); k.box(l / 2 + 0.1, 0.42, 0, 0.8, 1.2, 0.8); k.mat("matte", "#24272a").box(l / 2 + 0.52, 0.95, 0, 0.04, 0.55, 0.62); k.mat("matte", "#5c5d56"); for (let x = -l / 2 + 0.9; x < l / 2; x += 1.9) for (const q of [-0.4, 0.4]) k.box(x, 0, q, 0.07, 0.42, 0.07); },
    stackb(k, n = 3) { const l = 0.55 * n + 0.35; k.mat("brickwork", "#9a6a55").box(0, 0, 0, l, 1.55, 0.72); k.mat("concrete", "#8f8c80").box(0, 1.55, 0, l + 0.22, 0.14, 0.94, { under: true }); k.mat("tiles", "#8a5a43"); k.m = 0; for (let i = 0; i < n; i++) k.cyl((i - (n - 1) / 2) * 0.55, 1.69, 0, 0.17, 0.13, 0.42, 8); },
    aerial(k) { k.mat("matte", "#7b7d76").bar([0, 0, 0], [0, 4.4, 0], 0.06); for (const [y, w] of [[2.7, 0.55], [3.3, 0.8], [3.9, 0.65]]) { k.bar([-0.05, y, -0.75], [-0.05, y, 0.75], 0.035); for (let z = -0.7; z <= 0.7; z += 0.28) k.bar([-w * 0.5, y, z], [w * 0.5, y, z], 0.022); } for (const a of [0, 2.1, 4.2]) k.bar([0, 2.9, 0], [Math.cos(a) * 1.7, 0, Math.sin(a) * 1.7], 0.018); },
    dish(k, r = 0.5) { k.mat("matte", "#73746d").bar([0, 0, 0], [0, 0.9, 0], 0.07); const n = 12, f = (a, q) => { const x = Math.cos(a) * q, y = Math.sin(a) * q, z = q * q * 0.42 / r; return [x, 1 + y * 0.82 + z * 0.57, 0.12 - z * 0.82 + y * 0.57 + r * 0.3]; }; k.mat("paint", "#bfbfb4"); for (let i = 0; i < n; i++) for (const [q0, q1] of [[0, r * 0.55], [r * 0.55, r]]) { const a = i / n * TAU, b = (i + 1) / n * TAU, A = f(a, q0), B = f(b, q0), C = f(b, q1), D = f(a, q1); k.quad(D, C, B, A); k.quad(A, B, C, D); } k.mat("matte", "#55564f").bar(f(-1.57, r), [0, 1 + 0.35, 0.12 + r * 0.95], 0.03); },
    light(k) { k.mat("metal", "#8b8c84").box(0, 0, 0, 1.7, 0.4, 1.7); k.mat("glass", "#3f5052"); const h = 0.42, t = 0.95, a = 0.78; for (const [p, q] of [[[-a, a], [a, a]], [[a, a], [a, -a]], [[a, -a], [-a, -a]], [[-a, -a], [-a, a]]]) k.tri([p[0], h, p[1]], [q[0], h, q[1]], [0, t, 0]); },
    tank(k) { k.mat("matte", "#62635b"); for (const [a, b] of [[-0.9, -0.6], [0.9, -0.6], [0.9, 0.6], [-0.9, 0.6]]) k.bar([a, 0, b], [a, 1.3, b], 0.1); k.box(0, 1.25, 0, 2.3, 0.1, 1.6, { under: true }); k.mat("metal", "#96988e").drum(0, 2.0, 0, 0.7, 2.3, 14); k.mat("matte", "#6e6f68").bar([1.2, 1.7, 0.4], [1.2, 0, 0.4], 0.08); },
    boards(k, n = 5) { k.mat("wood", "#8c7a5d"); for (let i = 0; i < n; i++) k.box((i - (n - 1) / 2) * 1.32, 0.05, 0, 1.26, 0.06, 0.7); },
    louvre(k, w = 6, d = 4) { // a screened-off plant room, open to the sky
      k.mat("corrugated", "#8c9290"); for (const [x, z, a, b] of [[0, d / 2, w, 0.1], [0, -d / 2, w, 0.1], [w / 2, 0, 0.1, d], [-w / 2, 0, 0.1, d]]) k.box(x, 0.3, z, a, 2.1, b); k.mat("matte", "#54564f"); for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) k.box(x, 0, z, 0.16, 2.5, 0.16); const T = k.T.slice(); for (const x of [-w / 4, w / 4]) { const c = T[3], s = T[4]; k.T = [T[0] + x * c, T[1], T[2] - x * s, c, s, T[5]]; bits.cooler(k, 1); } k.T = T;
    },
  };
  function topping(k, s, st, y) {
    const { l, w, yaw, x, z } = s.hug, c = Math.cos(yaw), sn = Math.sin(yaw), spot = (u, v) => [x + u * c + v * sn, z - u * sn + v * c], taken = [], seed = hash(s.cx, s.cz);
    const ok = (u, v, a, b = a) => [[-a, -b], [a, -b], [a, b], [-a, b], [0, 0]].every(([p, q]) => { const t = spot(u + p, v + q); return Land.within(s.r, t[0], t[1]) && !s.holes.some((o) => Land.within(o, t[0], t[1])); }) && !taken.some(([p, q, e, f]) => Math.abs(p - u) < e + a && Math.abs(q - v) < f + b);
    const put = (u, v, a, b, turn, f) => { if (!ok(u, v, a, b)) return false; taken.push([u, v, a, b]); const p = spot(u, v); k.at(p[0], y, p[1], yaw + turn); f(k); k.at(0, 0, 0); return true; }, near = (i, a, b, turn, f, tries = 7) => { for (let t = 0; t < tries; t++) { const u = (hash(s.cx + i * 3.7 + t * 1.3, s.cz) - 0.5) * l * 0.92, v = (hash(s.cz + i * 5.3, s.cx + t * 2.9) - 0.5) * w * 0.9; if (put(u, v, a, b, turn, f)) return [u, v]; } return null; };
    const hall = s.size > 700 && !WINDOWED.has(st.wall), glassy = st.wall === "curtain", brick = st.wall === "brick", flats = !hall && !glassy && s.tall > 6, area = Math.min(s.size, 9000), many = (per, most) => Math.min(most, Math.round(area / per)); let id = 1;
    if (hall) { // long glazed strips light a big hall, with cowls along the middle
      const rows = Math.max(1, Math.round(w / 16)), long = Math.max(4, l * 0.7); for (let i = 0; i < rows; i++) { const v = ((i + 0.5) / rows - 0.5) * w; for (let u = -long / 2; u < long / 2; u += 7) put(u + 3, v, 3.1, 1.4, 0, () => { k.mat("metal", "#7f8079").box(0, 0, 0, 6, 0.55, 2.6); k.mat("glass", "#3b4a4c").quad([-2.8, 0.56, 1.2], [2.8, 0.56, 1.2], [2.8, 1.15, 0], [-2.8, 1.15, 0]); k.quad([2.8, 0.56, -1.2], [-2.8, 0.56, -1.2], [-2.8, 1.15, 0], [2.8, 1.15, 0]); k.mat("metal", "#8f9088"); for (let q = -2.8; q <= 2.81; q += 1.4) { k.bar([q, 0.57, 1.21], [q, 1.17, 0], 0.06); k.bar([q, 0.57, -1.21], [q, 1.17, 0], 0.06); } }); }
    }
    if (!hall && s.size > 130 && s.tall > 5.5) for (let i = 0; i < Math.min(5, 1 + Math.floor(s.size / 700)); i++) near(id++, 2.5, 1.9, hash(i, seed) < 0.5 ? 0 : Math.PI, (q) => bits.hut(q, st));
    if (glassy) for (let i = 0; i < Math.min(4, 1 + Math.floor(s.size / 900)); i++) near(id++, 3.4, 2.4, 0, (q) => bits.louvre(q));
    const hatch = near(id++, 1, 1, 0, bits.hatch);
    for (let i = 0; i < many(glassy ? 170 : hall ? 420 : 380, 14); i++) { const n = 1 + Math.floor(hash(i, seed * 9) * 3), at = near(id++, 0.65 * n + 0.8, 0.9, hash(seed, i) < 0.35 ? Math.PI : 0, (q) => bits.cooler(q, n)); if (at && hatch && i < 2) { const d = Math.hypot(at[0] - hatch[0], at[1] - hatch[1]), a = Math.atan2(-(at[1] - hatch[1]), at[0] - hatch[0]); if (d > 4 && d < 26) for (let t = 1.6; t < d - 2; t += 1.32) { const u = hatch[0] + (at[0] - hatch[0]) * t / d, v = hatch[1] + (at[1] - hatch[1]) * t / d; if (ok(u, v, 0.4)) { const p = spot(u, v); k.at(p[0], y, p[1], yaw + a); k.mat("wood", "#8c7a5d").box(0, 0.04, 0, 1.24, 0.06, 0.7); k.at(0, 0, 0); } } } }
    for (let i = 0; i < many(520, 9); i++) { const n = 4 + Math.floor(hash(i * 3, seed) * 5); near(id++, n / 2 + 0.8, 0.7, 0, (q) => bits.duct(q, n)) || near(id++, 0.7, n / 2 + 0.8, Math.PI / 2, (q) => bits.duct(q, n)); }
    if (flats || brick) for (let i = 0; i < many(brick ? 200 : 330, 16); i++) { const n = 2 + Math.floor(hash(i, seed * 5) * 3); near(id++, 0.3 * n + 0.4, 0.6, 0, (q) => bits.stackb(q, n)); }
    for (let i = 0; i < many(150, 26); i++) { const h = hash(i * 1.7, seed * 3); if (h < 0.5) near(id++, 0.5, 0.5, 0, (q) => bits.cowl(q, 0.6 + h)); else if (h < 0.8) near(id++, 1.4, 0.35, 0, (q) => bits.pipes(q, 3 + Math.floor(h * 4))); else near(id++, 1, 1, 0, bits.light); }
    if (flats) for (let i = 0; i < many(260, 12); i++) { const h = hash(i * 2.3, seed * 7); if (h < 0.45) near(id++, 0.6, 0.6, h * 9, (q) => bits.dish(q, 0.42 + h * 0.5)); else if (h < 0.8) near(id++, 1, 1, h * 9, bits.aerial); else near(id++, 1.4, 1, 0, bits.tank); }
  }
  // Downpipes, sills, bands of stone, wall units and ladders.
  function trim(k, s, st, e, top, small) {
    const { l, yaw, p, n, dx, dz, bays } = e, base = s.base, H = top - base, on = (u, o) => [p[0] + dx * u + n[0] * o, p[1] + dz * u + n[2] * o], win = WINDOWED.has(st.wall), go = (u, y, o, f) => { const q = on(u, o); k.at(q[0], y, q[1], yaw); f(); k.at(0, 0, 0); }, h = hash(e.mx, e.mz);
    k.gone = 1;
    if (H > 3.6 && st.wall !== "curtain") for (let u = 0.45; u < l; u += Math.max(9, l / Math.max(1, Math.round(l / 15)) - 0.01)) go(Math.min(u, l - 0.45), base, 0.12, () => { k.mat("metal", st.wall === "corrugated" ? "#7c7e77" : shade(st.c, 0.72)); k.bar([0, 0.25, 0], [0, H - 0.6, 0], 0.11); k.box(0, H - 0.75, 0, 0.26, 0.28, 0.2); for (let y = 1.2; y < H - 1; y += 2.4) k.box(0, y, 0, 0.18, 0.05, 0.15); k.bar([0, 0.28, 0], [0, 0.1, 0.22], 0.1); });
    if (win && st.wall !== "curtain" && H > 5) { k.mat("concrete", shade(st.c, 1.08)); go(l / 2, top - 0.62, 0.1, () => { k.box(0, 0, 0, l + 0.2, 0.2, 0.24, { under: true }); k.box(0, 0.2, 0.06, l + 0.3, 0.14, 0.36, { under: true }); }); if (st.wall !== "panel") go(l / 2, base + H / e.fl - 0.06, 0.05, () => k.box(0, 0, 0, l, 0.18, 0.13, { under: true })); }
    if (win && bays && st.wall !== "curtain" && !small && trim.left > 0) {
      const R = st.wall === "panel" ? [0.24, 0.76, 0.32] : st.wall === "brick" ? [0.27, 0.73, 0.30] : [0.31, 0.69, 0.24], b = l / bays, sh = H / e.fl, sw = (R[1] - R[0]) * b + 0.16;
      for (let f = 0; f < e.fl; f++) for (let i = 0; i < bays; i++) { const u = (i + (R[0] + R[1]) / 2) * b, y = base + (f + R[2]) * sh; trim.left--; k.mat("concrete", shade(st.c, 1.1)); go(u, y - 0.09, 0.09, () => { k.box(0, 0, 0, sw, 0.08, 0.22, { under: true }); }); const j = hash(i * 3.1 + e.mx, f * 7.7 + e.mz); if (s.tall > 7 && f && j < 0.055) go(u + b * 0.42, y - 0.35, 0.28, () => bits.split(k)); }
    }
    if (!win && H > 4.5 && l > 8 && h < 0.6) go(1.6 + h * 2, base, 0.22, () => { k.mat("matte", "#7a786c"); for (const q of [-0.24, 0.24]) k.bar([q, 0.3, 0], [q, H + 0.9, 0], 0.05); for (let y = 0.5; y < H + 0.8; y += 0.36) k.bar([-0.24, y, 0], [0.24, y, 0], 0.035); for (let y = 2.4; y < H + 0.8; y += 0.9) { const q = [[-0.36, 0.05], [-0.36, 0.5], [0, 0.72], [0.36, 0.5], [0.36, 0.05]]; for (let i = 0; i < 4; i++) k.bar([q[i][0], y, q[i][1]], [q[i + 1][0], y, q[i + 1][1]], 0.035); } });
    if (H > 3.4 && l > 9) for (let u = 4 + h * 3; u < l - 2; u += 15) go(u, base + Math.min(3.1, H * 0.7), 0.16, () => { k.mat("matte", "#4d4f49").box(0, 0, 0, 0.16, 0.1, 0.32); k.mat("matte", "#d8cfa8").box(0, -0.08, 0.1, 0.24, 0.09, 0.2, { under: true }); });
    k.gone = 0;
  }
  // A guard rail round a roof people work on.
  function rail(k, walls, y) { k.mat("matte", "#8d8a5c"); for (const [p, q] of walls) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1.5) continue; for (const e of [0.55, 1.02]) k.bar([p[0], y + e, p[1]], [q[0], y + e, q[1]], 0.05); const n = Math.max(1, Math.round(l / 2)); for (let i = 0; i < n; i++) { const t = i / n; k.bar([p[0] + (q[0] - p[0]) * t, y, p[1] + (q[1] - p[1]) * t], [p[0] + (q[0] - p[0]) * t, y + 1.02, p[1] + (q[1] - p[1]) * t], 0.05); } } }

  // What a building is made of when no landmark says otherwise.
  function plain(s, theme) {
    const h = hash(s.cx, s.cz), g = hash(s.cz * 1.3, s.cx), small = s.size < 34, round = s.r.length > 9 && Math.abs(s.hug.l / s.hug.w - 1) < 0.14 && s.size / s.hug.area < 0.83 && s.size / s.hug.area > 0.72, neat = s.size / s.hug.area > 0.88 && !s.holes.length;
    if (round) return { silo: 1 };
    if (small) return pick([{ wall: "concrete", c: "#a19e91" }, { wall: "corrugated", c: "#6d7a72" }, { wall: "wood", c: "#7e6a4e" }, { wall: "concrete", c: "#96928a" }], h);
    if (theme === "village" && s.size < 420 && neat) return { wall: "wood", c: pick(["#8a7450", "#7c5f45", "#7f8b83", "#93826a", "#6f7c86", "#a08a62"], h), roof: "gable", rm: g < 0.5 ? "tiles" : "metalRoof", rc: pick(["#6f4636", "#5a5c58", "#7c4a38", "#4f5b55"], g) };
    if (theme === "city") return s.size < 120 ? { wall: "plaster", c: pick(["#a99f8a", "#9c9484"], h), rc: "#66635a" } : { wall: s.tall > 17 ? pick(["panel", "plaster", "brick"], h) : pick(["plaster", "plaster", "brick"], h), c: pick(["#b3a586", "#a88f73", "#9d9a8c", "#b89a7a", "#8f9a92", "#a7765c", "#c0b69c"], g), roof: s.tall > 26 ? "flat" : "hip", rc: pick(["#6b655c", "#6e4a3e", "#53605a", "#7a5a48"], hash(s.cx * 1.7, s.cz)), balcony: s.tall > 11 ? 0.22 : 0, shop: 1 };
    if (theme === "tower") return s.size < 150 ? { wall: "concrete", c: "#a3a196" } : { wall: s.tall > 9 ? "curtain" : "shop", c: pick(["#6f8a94", "#7d8b8e", "#5f7d8c", "#8a8f8c"], h), rc: "#5d5e59", storey: 3.7 };
    if (theme === "chalet" && s.size < 900) return { wall: "plaster", c: pick(["#c9c1ad", "#bdb29b", "#cdc8ba"], h), roof: neat ? "gable" : "flat", rm: "tiles", rc: pick(["#5b4a40", "#6a4738", "#4a4a47"], g) };
    if (s.floors && s.tall > 5.5) return { wall: pick(["panel", "brick", "panel"], h), c: pick(["#b2a98f", "#9a6a52", "#a9a596", "#b8ae92"], g), rc: "#66645b" };
    return { wall: pick(["corrugated", "corrugated", "concrete", "brick"], h), c: pick(["#7d8d8c", "#8b9187", "#a39f92", "#8d5f4b"], h), roof: neat && s.hug.w < 34 && g < 0.6 ? "gable" : "flat", rc: pick(["#777a75", "#6d6b62", "#7a5c4c"], g) };
  }

  /* Everything that stands on the land, as one set of triangles, plus a small table about each building. */
  function build(L, slug, small) {
    trim.left = 24000; house.small = small; const k = new Kit(), site = Sites[slug] || {}, H = L.H, at = (p) => L.turn(p[0], p[1]);
    const spots = (site.make || []).map((m) => { const p = at(m.at); return { ...m, x: p[0], z: p[1] }; });
    // Landmarks first claim the buildings they stand for.
    for (const s of L.houses) s.hug = hug(s.r);
    const claim = new Map();
    for (const b of site.are || []) for (const g of b.at[0].length ? b.at : [b.at]) { const p = at(g); let best = null; for (const s of L.houses) { const d = Land.within(s.r, p[0], p[1]) ? (b.big ? 1e6 - s.size : s.size) / 1e6 : Math.hypot(s.cx - p[0], s.cz - p[1]) - (b.near || 4) > 0 ? Infinity : 1 + Math.hypot(s.cx - p[0], s.cz - p[1]); if (d < Infinity && (!best || d < best.d)) best = { s, d }; } if (best) claim.set(best.s, b); }
    L.houses.forEach((s, i) => {
      if (!s.hug) return; const b = claim.get(s) || {}; if (b.skip || site.own) { s.gone = true; return; } if (b.bare) { if (b.tall) s.tall = b.tall; return; }
      k.id = i + 1; k.gone = 0; if (b.up) s.base += b.up;
      if (s.mast) { s.gone = true; k.id = 0; k.at(s.cx, s.base - 0.5, s.cz, s.wire || 0); make.pylon(k, { h: site.pylon || 28 }); k.at(0, 0, 0); return; }
      if (b.tall) s.tall = b.tall; if (b.lift) s.tall += b.lift; if (!b.tall && s.size < 420) s.tall = Math.min(s.tall, Math.max(3, s.hug.w * 1.25)); // a small footprint is a hut, not a tower
      const st = { ...(b.wall || b.make ? {} : plain(s, site.theme)), ...b };
      if (st.silo) { k.at(s.hug.x, s.base - 0.4, s.hug.z); k.id = 0; s.gone = true; const r = s.hug.w / 2; if (r > 6 && !site.lowTanks) make.silo(k, { r, h: b.tall || Math.min(14, r * 1.2), c: b.c, turn: 1 }); else if (site.lowTanks && r > 4) make.basin(k, { r, h: 1.8, water: pick(["#26312d", "#2f362c", "#463d2d", "#222d2c"], hash(s.cx, s.cz)) }); else make.silo(k, { r, h: b.tall || Math.max(3, r * 2), c: b.c }); k.at(0, 0, 0); return; }
      if (st.make) { const y = s.base, o = { l: s.hug.l, w: s.hug.w, r: s.hug.w / 2, id: k.id, ...st }; if (!st.open) { s.gone = true; k.id = 0; } k.at(s.hug.x, y, s.hug.z, s.hug.yaw + (st.spin || 0)); make[st.make](k, o); k.at(0, 0, 0); k.gone = 0; return; }
      s.look = { wall: st.wall, c: st.c }; house(k, s, st, L);
    });
    k.id = 0; k.gone = 0;
    const who = (x, z) => L.houses.findIndex((s) => Math.hypot(s.cx - x, s.cz - z) < s.reach + 2 && Land.within(s.r, x, z)); // which building stands here

    // Fences: concrete panels between posts, or wire on poles.
    const wire = site.fence === "wire", hi = site.fenceHigh || 2.4;
    for (const f of L.fences) for (let i = 1; i < f.length; i++) {
      const [a, b] = [f[i - 1], f[i]], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (l < 0.3) continue; const n = Math.max(1, Math.round(l / 3)), yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      for (let j = 0; j < n; j++) { const t = (j + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, g = H(x, z); if (hash(x, z) > 0.985) continue; k.at(x, g - 0.5, z, yaw); if (wire) { k.mat("matte", "#6f7169"); for (const y of [0.9, 1.5, 2.1, 2.7]) k.box(0, y, 0, l / n, 0.045, 0.045); k.box(l / n / 2, 0, 0, 0.09, 2.9, 0.09); } else { k.mat("rubble", "#a6a294"); k.m = 5; k.box(0, 0, 0, l / n - 0.06, hi + 0.5, 0.14); k.mat("concrete", "#8f8c80").box(l / n / 2, 0, 0, 0.24, hi + 0.7, 0.26); } }
      k.at(0, 0, 0);
    }

    // Power lines sag from pylon to pylon.
    const posts = L.houses.filter((s) => s.mast), ph = site.pylon || 28; k.mat("matte", "#2e302d");
    if (posts.length > 1) { const left = new Set(posts), seen = []; let cur = posts.reduce((a, b) => (b.cx < a.cx ? b : a)); left.delete(cur); while (left.size) { let next = null, d = 1e9; for (const p of left) { const q = Math.hypot(p.cx - cur.cx, p.cz - cur.cz); if (q < d) { d = q; next = p; } } left.delete(next); if (d < 420) seen.push([cur, next]); cur = next; } for (const [a, b] of seen) { const l = Math.hypot(b.cx - a.cx, b.cz - a.cz), nx = -(b.cz - a.cz) / l, nz = (b.cx - a.cx) / l, y0 = a.base + ph, y1 = b.base + ph; for (const [y, r] of [[0.62, 5.2], [0.76, 4], [0.89, 2.9]]) for (const q of [-1, 1]) { let last = null; for (let i = 0; i <= 12; i++) { const t = i / 12, sag = 4 * t * (1 - t) * Math.min(7, l * 0.045), p = [a.cx + (b.cx - a.cx) * t + nx * r * q, (y0 + (y1 - y0) * t) - ph * (1 - y) - sag, a.cz + (b.cz - a.cz) * t + nz * r * q]; if (last) k.bar(last, p, 0.07); last = p; } } } }

    // Bridges: pavements and girders down both sides, piers, and shade underneath.
    for (const q of L.spans || []) if (q.y) {
      const dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1], l = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx), n = Math.ceil(l / 12), side = L.step * 1.05, nx = -dz / l, nz = dx / l;
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = q.a[0] + dx * t, z = q.a[1] + dz * t, y = q.y[0] + (q.y[1] - q.y[0]) * t, s = l / n;
        for (const e of [-1, 1]) { const w = q.w / 2 - side / 2; k.at(x + nx * w * e, y, z + nz * w * e, yaw); k.mat("concrete", "#aaa598").box(0, -1.5, 0, s + 0.02, 1.68, side, { under: true }); k.mat("matte", "#101617").box(0, -7, -e * 0.7, s + 0.02, 5.5, side - 1.4); k.mat("concrete", "#96917f").box(s * 0.3, -7, 0, 1.3, 5.6, side + 0.1); k.mat("matte", "#6c7069"); const o = side / 2 - 0.15; for (const v of [0.65, 1.15]) k.bar([-s / 2, v, o * e], [s / 2, v, o * e], 0.08); for (let u = -s / 2; u < s / 2; u += 2) k.bar([u, 0.15, o * e], [u, 1.15, o * e], 0.08); } }
      k.at(0, 0, 0);
    }

    // Landmarks, vehicles and everything else that was looked up for this map.
    for (const m of spots) { const f = make[m.is]; if (!f) continue; const o = { ...m }; if (m.p) o.p = m.p.map((q) => { const w = at(q); return [w[0] - m.x, w[1] - m.z, H(w[0], w[1]) - H(m.x, m.z)]; }); let y = m.is === "slab" ? H(m.x, m.z) : m.y ?? H(m.x, m.z); if (m.on) { const i = who(m.x, m.z), s = L.houses[i]; if (s) { y = s.base + s.tall - 0.5; k.id = i + 1; k.gone = 1; } } k.at(m.x, y + (m.up || 0), m.z, m.p ? 0 : (m.yaw || 0) * Math.PI / 180, m.s || 1); f(k, o); k.id = 0; k.gone = 0; }
    k.at(0, 0, 0);
    if (site.also) { site.also(k, L, at, make, (g) => { const p = at(g); return who(p[0], p[1]) + 1; }); k.id = 0; k.gone = 0; }
    // Mounted guns, and the UN's own things: sandbags and a flag where its guards stand, and what players have found at its camps.
    const M = window.Store && Store.db.map[slug], place = (p) => { const w = L.place(p); return [w[0], w[2]]; };
    if (M && !L.indoor) {
      for (const g of M.guns || []) { const w = L.place(g.p); if (L.houses.some((h) => !h.gone && h.upper && h.upper.length && g.p[1] < h.base + h.tall - 0.5 && Land.within(h.r, w[0], w[2]))) continue; k.at(w[0], Math.max(g.p[1] || -1e9, H(w[0], w[2])), w[2], hash(w[0], w[2]) * 6.28); k.mat("matte", "#33352f"); for (const a of [0, 2.1, 4.2]) k.bar([0, 1, 0], [Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75], 0.07); k.box(0, 1, 0, 0.8, 0.24, 0.2); k.bar([0.35, 1.13, 0], [1.75, 1.18, 0], 0.07); k.box(-0.05, 0.92, 0.24, 0.36, 0.26, 0.2); k.mat("matte", "#565a48").box(0.42, 0.92, 0, 0.05, 0.7, 0.95); make.sandbags(k, { r: 2 }); k.at(0, 0, 0); }
      const BLUE = "#3f74cf", pole = (x, z) => { k.at(x, H(x, z), z, 0.4); k.mat("metal", "#c9cbc4").cyl(0, 0, 0, 0.08, 0.05, 8, 8); k.mat("paint", BLUE).box(1.05, 6.5, 0, 2, 1.3, 0.05, { under: true }); k.mat("paint", "#eef1f4").box(1.05, 6.86, 0, 0.62, 0.56, 0.09, { under: true }); }, set = (is, x, z, yaw, o) => { k.at(x, H(x, z), z, yaw); make[is](k, o); spots.push({ is, x, z, keep: 5 }); };
      if (M.un) for (const a of M.un.areas) if (a.p && a.who.some((q) => q.k === "guards")) { const [x, z] = place(a.p); if (who(x, z) >= 0) continue; const t = hash(x, z) * 6.28; set("sandbags", x, z, t, { r: 2.7 }); set("sandbags", x + Math.cos(t) * 7, z - Math.sin(t) * 7, t + 2.4, { r: 2.2 }); pole(x - Math.cos(t) * 3.4, z + Math.sin(t) * 3.4); }
      if (M.un) for (const f of M.un.found) {
        const [ox, oz] = place(f.p); let x = ox, z = oz, t = hash(z, x) * 0.8; const near = /camp/i.test(f.n) ? [[0, 0], [5, 0], [-5, 0], [11.5, 3], [-9, -4]] : /truck/i.test(f.n) ? [[0, 0], [2, 5.5], [-9.5, 1], [-10, 7]] : /convoy/i.test(f.n) ? [[-2, 0], [2, 0], [-1, 5.5], [3, 5.5], [-9, 2], [-5, 2]] : [[0, 0]], clear = () => near.every((q) => { const p = off(...q); return who(p[0], p[1]) < 0 && [[2, 0], [-2, 0], [0, 2], [0, -2]].every((e) => who(p[0] + e[0], p[1] + e[1]) < 0); });
        const off = (u, v) => [x + u * Math.cos(t) + v * Math.sin(t), z - u * Math.sin(t) + v * Math.cos(t)];
        find: for (const r of [0, 4, 8, 12, 16]) for (let i = 0; i < (r ? 8 : 1); i++) for (let j = 0; j < 8; j++) { x = ox + Math.cos(i / 8 * 6.28) * r; z = oz + Math.sin(i / 8 * 6.28) * r; t = j / 8 * 6.28; if (clear()) break find; }
        if (/camp/i.test(f.n)) { set("tent", ...off(0, 0), t, { l: 14, w: 6, h: 3.4, c: "#5d6b4c" }); set("tent", ...off(11.5, 3), t + 1.57, { l: 6, w: 5, h: 3, c: "#cfd6dc" }); set("sandbags", ...off(-9, -4), t + 3, { r: 2.6 }); pole(...off(8, -4)); }
        else if (/truck|convoy/i.test(f.n)) { set("car", ...off(0, 0), t, { l: 4.8, c: "#e6e8e6", van: true }); set("car", ...off(1.5, 5.5), t + 0.5, { l: 4.8, c: "#e6e8e6", van: true }); if (/truck/i.test(f.n)) { set("truck", ...off(-9.5, 1), t + 0.1, { l: 9, c: "#e6e8e6", d: "#5a6a4a", load: "canvas" }); set("apc", ...off(-10, 7), t, { c: "#dfe2e0" }); } else set("container", ...off(-7, 2), t + 0.3, { l: 6.1, c: "#2f62b4" }); pole(...off(3.5, -4)); }
        else if (/cabin/i.test(f.n)) { k.at(x, H(x, z), z, t); k.mat("corrugated", "#cfd6dc").box(0, 0.15, 0, 5, 2.5, 2.5); k.mat("paint", BLUE).box(0, 2.1, 0, 5.04, 0.3, 2.54); k.mat("glass", "#26343c").box(0, 1.1, 1.26, 1.6, 0.8, 0.04); spots.push({ x, z, keep: 5 }); set("sandbags", ...off(5, 2), t + 5, { r: 2.4 }); pole(...off(-4, 2)); }
        else { set("shed", ...off(0, 0), t, { l: 4, w: 3.4, h: 2.6 }); set("sandbags", ...off(4, 1), t + 5.4, { r: 2.2 }); pole(...off(-3.4, 1)); }
      }
      k.at(0, 0, 0); k.id = 0; k.gone = 0;
    }
    return { ...k.arrays(), clear: spots };
  }

  // The table deep.js reads while drawing: where each building is, how high, and where it opens.
  function table(L, floor) {
    const w = 256, rows = Math.max(1, Math.ceil((L.houses.length + 1) * 2 / w)), d = new Float32Array(w * rows * 4);
    L.houses.forEach((s, i) => { const up = floor >= 0 ? s.upper.find(([f]) => f === floor) : null; d.set([s.cx, s.cz, s.reach, s.base, s.tall, (up ? up[1] - s.base : 0) + (L.indoor ? 2.5 : 2.3), s.open && !s.gone && (L.indoor || (L.inside && !(s.stack && s.stack.length > 1))) ? 1 : 0, up ? 1 : 0], (i + 1) * 8); });
    return { w, rows, d };
  }

  // --- plants and stones, one shape each, drawn many times over
  const mix = (a, b, t) => a + (b - a) * t, out = () => ({ p: [], n: [], c: [] });
  const tri = (o, a, b, c, na, nb, nc, ka, kb, kc) => { o.p.push(...a, ...b, ...c); o.n.push(...na, ...nb, ...nc); for (const k of [ka, kb, kc]) o.c.push(...(k.length ? k : [k, 0, 0])); };
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
  function trunk(o, r, h, n = 5) { for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU, A = [Math.cos(a), 0, -Math.sin(a)], B = [Math.cos(b), 0, -Math.sin(b)], P = (v, y, s) => [v[0] * r * s, y, v[2] * r * s]; tri(o, P(A, -0.06, 1.3), P(B, -0.06, 1.3), P(B, h, 0.45), A, B, B, -1, -1, -1); tri(o, P(A, -0.06, 1.3), P(B, h, 0.45), P(A, h, 0.45), A, B, A, -1, -1, -1); } }
  // Height 1, reach about 1. The third set says how light a corner is (-1: bark) and where on the leaf picture it sits.
  // The leaf picture has six sprays side by side, stems at the bottom: birch, oak, spruce, pine, grass, willow.
  const spray = (cell) => (k, across, along) => [k, (cell + 0.5 + 0.47 * across) / 6, 1 - along * 0.985];
  function spruce(tiers, boughs, cell, full = 1, low = 0.09, sag = 1) {
    const o = out(), K = spray(cell); trunk(o, 0.055, 0.9, 6);
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers, y = low + (0.95 - low) * f ** 0.94, R = ((1 - f) ** 0.86 * 0.99 + 0.05) * (0.86 + 0.2 * hash(t, 5)), m = Math.max(3, Math.round(boughs * (1 - f * 0.5)));
      for (let i = 0; i < m; i++) {
        const j = hash(t * 3.1, i * 7.7), a = (i + (t % 2) / 2 + (j - 0.5) * 0.7) / m * TAU, r = R * (0.78 + j * 0.4), w = Math.max(0.1, r * 0.46 * full), d = [Math.cos(a), -Math.sin(a)], sd = [d[1], -d[0]], at = (u, v, yy) => [d[0] * r * u + sd[0] * w * v, yy, d[1] * r * u + sd[1] * w * v], drop = (0.028 + 0.05 * j) * sag * (0.5 + 0.6 * (1 - f)), rise = 0.03 + 0.03 * f;
        const mid = (u) => y + rise * (1 - u) - drop * u * u, n0 = unit([d[0] * 0.5, 0.86, d[1] * 0.5]), nl = unit([n0[0] - sd[0] * 0.45, 0.72, n0[2] - sd[1] * 0.45]), nr = unit([n0[0] + sd[0] * 0.45, 0.72, n0[2] + sd[1] * 0.45]), dark = 0.22 + 0.2 * f;
        for (const [u0, u1, k0, k1] of [[0, 0.52, dark, 0.7], [0.52, 1, 0.7, 1]]) { const c0 = at(u0, 0, mid(u0)), c1 = at(u1, 0, mid(u1)); for (const [q, nn] of [[-1, nl], [1, nr]]) { const e0 = at(u0, q, mid(u0) - 0.022), e1 = at(u1, q, mid(u1) - 0.03), A = q < 0 ? [c0, e0, e1, c1] : [c0, c1, e1, e0]; const N = q < 0 ? [n0, nn, nn, n0] : [n0, n0, nn, nn], U = q < 0 ? [[k0, 0, u0], [k0, q, u0], [k1, q, u1], [k1, 0, u1]] : [[k0, 0, u0], [k1, 0, u1], [k1, q, u1], [k0, q, u0]]; const T = U.map((v) => K(...v)); tri(o, A[0], A[1], A[2], N[0], N[1], N[2], T[0], T[1], T[2]); tri(o, A[0], A[2], A[3], N[0], N[2], N[3], T[0], T[2], T[3]); } }
      }
    }
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI, c = [Math.cos(a), Math.sin(a)], w = 0.13, L = [-c[0] * w, 0.8, -c[1] * w], Q = [c[0] * w, 0.8, c[1] * w], T = [0, 1.04, 0]; tri(o, L, Q, T, [0, 1, 0], [0, 1, 0], [0, 1, 0], K(0.7, -0.55, 0.35), K(0.7, 0.55, 0.35), K(1, 0, 1)); }
    return o;
  }
  // A crown of sprays growing outwards from a few big branches. wide: how broad the tree is for its height, so sprays stay square.
  function leafy(cards, wide, low, size, seed, lobes, stem, cell) {
    const o = out(), K = spray(cell), half = (1 - low) / 2, h0 = (i, n) => hash(seed * 7 + i * 5.7, n * 1.9 + seed), L = [];
    for (let i = 0; i < lobes; i++) { const f = i / Math.max(1, lobes - 1), a = i * 2.39996 + h0(i, 1), r = i === lobes - 1 ? 0.06 : (0.56 - 0.36 * f) * (0.8 + 0.4 * h0(i, 2)); L.push([Math.cos(a) * r, mix(low + half * 0.36, 1 - half * 0.46, f) + (h0(i, 3) - 0.5) * 0.08, Math.sin(a) * r, (0.44 - 0.1 * f) * (0.85 + 0.3 * h0(i, 4))]); }
    if (stem) { trunk(o, 0.045, 0.82, 6); for (const l of L.slice(0, small3 ? 0 : 6)) { const y0 = Math.max(0.12, l[1] - 0.24), n = unit([l[0], 0.2, l[2]]), s = unit([-l[2], 0, l[0]]), a = 0.022, b = 0.008, A = (q, w, r) => [q[0] + s[0] * w * r, q[1], q[2] + s[2] * w * r], P0 = [0, y0, 0], P1 = [l[0] * 0.95, l[1], l[2] * 0.95]; for (const e of [-1, 1]) tri(o, A(P0, e, a), A(P1, e, b), [P0[0], P0[1] - 0.03, P0[2]], n, n, n, -1, -1, -1); tri(o, A(P0, -1, a), A(P0, 1, a), P1, n, n, n, -1, -1, -1); } }
    for (let i = 0; i < cards; i++) {
      const h = (n) => hash(seed + i * 3.31, n + seed), l = L[i % lobes], k = Math.floor(i / lobes), m = Math.ceil(cards / lobes), e = 1 - 1.7 * (k + 0.5) / m, g = k * 2.39996 + h(1) + i, R = Math.sqrt(Math.max(0, 1 - e * e)), dir = [Math.cos(g) * R, e, -Math.sin(g) * R], s = size * (0.78 + 0.44 * h(3));
      const b = unit([dir[0] + (h(4) - 0.5) * 0.6 + l[0] * 0.7, dir[1] * 0.85 + 0.22 + (h(5) - 0.5) * 0.4, dir[2] + (h(6) - 0.5) * 0.6 + l[2] * 0.7]), z = [h(7) - 0.5, 0.9, h(8) - 0.5]; let t = unit([b[1] * z[2] - b[2] * z[1], b[2] * z[0] - b[0] * z[2], b[0] * z[1] - b[1] * z[0]]); const root = 0.55 * l[3] * h(2), c = [l[0] + dir[0] * root, l[1] + dir[1] * root * wide, l[2] + dir[2] * root], P = (u, v) => [c[0] + (t[0] * u * 0.5 + b[0] * v) * s, c[1] + (t[1] * u * 0.5 + b[1] * v - 0.10 * v * v) * s * wide, c[2] + (t[2] * u * 0.5 + b[2] * v) * s];
      const n = (p) => unit([(p[0] - l[0]) / l[3] + p[0] * 0.5, (p[1] - l[1]) / (l[3] * wide) * 0.8 + 0.4, (p[2] - l[2]) / l[3] + p[2] * 0.5]), up = clamp1((c[1] - low) / (1 - low)), lit = (v) => Math.min(1, (0.16 + 0.34 * up + 0.2 * (dir[1] * 0.5 + 0.5)) * (0.55 + 0.75 * v) + 0.12 * h(9)), Q = [[-1, 0], [1, 0], [1, 0.55], [-1, 0.55], [1, 1], [-1, 1]], p = Q.map((q) => P(...q)), N = p.map(n), T = Q.map(([u, v]) => K(lit(v), u, v));
      for (const [x, y, w] of [[0, 1, 2], [0, 2, 3], [3, 2, 4], [3, 4, 5]]) tri(o, p[x], p[y], p[w], N[x], N[y], N[w], T[x], T[y], T[w]);
    }
    return o;
  }
  const clamp1 = (v) => Math.max(0, Math.min(1, v)); let small3 = false;
  const ICO = (() => { const t = (1 + Math.sqrt(5)) / 2, v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit), f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]; return { v, f }; })();
  function ball(sub) { let f = ICO.f.map((q) => q.map((i) => ICO.v[i])); for (let s = 0; s < sub; s++) f = f.flatMap(([a, b, c]) => { const m = (p, q) => unit([p[0] + q[0], p[1] + q[1], p[2] + q[2]]), x = m(a, b), y = m(b, c), z = m(c, a); return [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]; }); return f; }
  function boulder(seed) { // a ball with flat faces chopped off it
    const o = out(), cuts = []; for (let i = 0; i < 13; i++) { const y = 1 - 2 * (i + 0.5) / 13, a = i * 2.39996 + hash(seed, i) * 1.6, r = Math.sqrt(1 - y * y); cuts.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.62 + 0.3 * hash(i, seed * 3)]); }
    const at = (v) => { let k = 1.15; for (const c of cuts) { const d = v[0] * c[0] + v[1] * c[1] + v[2] * c[2]; if (d > 0.05) k = Math.min(k, c[3] / d); } k *= 0.97 + 0.06 * hash(v[0] * 9 + seed, v[2] * 7 + v[1]); return [v[0] * k, v[1] * k * 0.62 + 0.34, v[2] * k]; };
    for (const f of ball(2)) { const [p, q, r] = f.map(at), u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]], n = unit([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]), s = f.map((v) => unit([v[0], v[1] * 1.3, v[2]])).map((m) => unit([n[0] * 0.8 + m[0] * 0.2, n[1] * 0.8 + m[1] * 0.2, n[2] * 0.8 + m[2] * 0.2])); tri(o, p, q, r, ...s, 1, 1, 1); }
    return o;
  }
  const shapes = (small) => { small3 = small; return { spruce: spruce(small ? 7 : 13, small ? 5 : 8, 2), pine: small ? spruce(5, 5, 3, 1.2, 0.3) : spruce(8, 7, 3, 1.25, 0.34, 0.4), birch: leafy(small ? 20 : 76, 0.3, 0.24, small ? 0.95 : 0.72, 3, small ? 4 : 9, 1, 0), oak: leafy(small ? 24 : 104, 0.44, 0.17, small ? 0.9 : 0.62, 11, small ? 5 : 11, 1, 1), bush: leafy(small ? 8 : 26, 0.9, -0.08, small ? 1.1 : 0.85, 2, 4, 0, 5), rock1: boulder(1), rock2: boulder(5), rock3: boulder(9) }; };

  // Which plant stands where, and how big. Colours come from the photo.
  function plants(L, slug, small, clear) {
    const site = Sites[slug] || {}, mixof = site.trees || { spruce: 0.4, birch: 0.35, bush: 0.25 }, sets = {}, k = L.plain ? 1 : L.light * 0.92, far = clear.map((m) => [m.x, m.z, (m.keep ?? Math.max(m.l || 0, m.r || 0, m.w || 0) / 2 + 1.2)]), lim = (v, a, b) => Math.max(a, Math.min(b, v));
    const add = (name, ...v) => (sets[name] = sets[name] || { pos: [], col: [] }, sets[name].pos.push(v[0], v[1], v[2], v[3]), sets[name].col.push(v[4], v[5], v[6], v[7]));
    for (const [x, z, lift, r, g, b] of L.trees) {
      if (far.some(([a, c, d]) => Math.abs(a - x) < d && Math.abs(c - z) < d)) continue;
      const h = hash(x, z), h2 = hash(z, x * 1.7), c = [r, g, b].map((v) => v * k / 255), m = (c[0] + c[1]) / 2; let q = h, name = "bush"; for (const [n, share] of Object.entries(mixof)) { if (q < share) { name = n; break; } q -= share; }
      const big = site.treeSize || 1, t = { spruce: [7.5 + h2 * 6, 0.24], pine: [7 + h2 * 5, 0.29], birch: [6 + h2 * 4, 0.28 + 0.06 * h], oak: [5 + h2 * 3.4, 0.4 + 0.08 * h], bush: [1.3 + h2 * 1.5, 0.96] }[name], conif = name === "spruce" || name === "pine";
      if (c[1] - c[2] < 0.045 + m * 0.1) continue; // grey spots are rubble or concrete, not leaves
      const hue = conif ? [0.64, 0.82, 0.56] : [0.74, 0.88, 0.46], mixk = conif ? 0.8 : 0.6, v = lim(m, 0.16, 0.46), tint = site.leaf || [1, 1, 1], col = [0, 1, 2].map((i) => (c[i] / (m || 1) * (1 - mixk) + hue[i] * mixk) * v * (conif ? 0.8 : 0.84) * (0.74 + h2 * 0.52) * (conif ? 1 : tint[i]));
      add(name, x, L.H(x, z) - 0.15, z, t[0] * big, ...col, Math.floor(h * 63) + t[1] * 0.999);
    }
    for (const [x, z, s, r, g, b, y] of L.stones) { const h = hash(x, z); const m = (r + g + b) * k / 765, lit = (m * 0.45 + (L.plain ? m * 0.55 : 0.2)) / (m || 0.1) * (L.plain ? Math.max(1, 0.3 / (m || 0.1)) : 1), q = [r, g, b].map((v) => (v * k / 255 * 0.7 + m * 0.3) * lit); add(pick(["rock1", "rock2", "rock3"], h), x, (y ?? L.H(x, z)) - s * 0.22, z, s, ...q, Math.floor(h * 63) + 0.999); }
    return sets;
  }

  window.Raise = { build, table, shapes, plants, hug, hash };
})();

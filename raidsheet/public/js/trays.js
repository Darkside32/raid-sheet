/* The inside of a building, floor by floor: rooms, walls, stairs and what stands in them, taken from the photo of each floor
   and the room plans on the map drawing. deep.js draws them in place or lifted apart, and puts the pins on. Lengths are metres. */
(function () {
  "use strict";
  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
  const pen = (c) => c.getContext("2d", { willReadFrequently: true });
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const WALL = 1.5, SLAB = 0.42;

  // The rooms of one storey and nothing else: red for floor, green for stairs, blue for rooms that need a key.
  async function rooms(svg, art, f, sheet, r, w, h) {
    const id = f < 0 ? art.base : art.floors[f].svg; if (!svg || !id) return null;
    const s = svg.cloneNode(false), groups = [...svg.children].filter((g) => g.tagName === "g" && (g.id === id || g.dataset.keepWithGroup === id)), under = f >= 0 && Geo.floorRank(art.floors[f], f) < 0; let n = 0;
    s.removeAttribute("style"); s.removeAttribute("class"); for (const d of svg.children) if (d.tagName === "defs") s.append(d.cloneNode(true)); // stairs are drawn once and used on every floor they reach
    for (const g of groups) {
      const c = g.cloneNode(true); c.removeAttribute("style"); c.removeAttribute("class");
      for (const e of [...c.querySelectorAll("path,rect,polygon,circle,ellipse,polyline,line,text,image,use")]) {
        const k = (e.closest("[class]") || e).getAttribute("class") || "", col = /\bfloor\b/.test(k) || (under && /\b(cement|tarmac)\b/.test(k)) ? "#f00" : /\bstairs\b/.test(k) ? "#0f0" : /\blocked\b/.test(k) ? "#00f" : null;
        if (!col) { e.remove(); continue; } n++; e.removeAttribute("class"); e.setAttribute("style", `fill:${col};stroke:none;opacity:1`); e.dataset.o = col === "#f00" ? 0 : 1;
      }
      c.querySelectorAll("[class],[style]").forEach((e) => { if (!e.dataset.o) { e.removeAttribute("class"); e.removeAttribute("style"); } });
      s.append(c);
    }
    if (!n) return null;
    s.setAttribute("viewBox", [(r.x - sheet.x) / sheet.k, (r.z - sheet.z) / sheet.k, r.w / sheet.k, r.d / sheet.k].join(" ")); s.setAttribute("preserveAspectRatio", "none");
    s.setAttribute("width", w); s.setAttribute("height", h); s.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(s)], { type: "image/svg+xml" })), im = await Land.image(url); URL.revokeObjectURL(url);
    if (!im) return null; const c = canvas(w, h); pen(c).drawImage(im, 0, 0, w, h); return c;
  }

  // The outlines of whatever a picture holds, as closed rings of straight runs, in metres.
  function rings(c, r, step, slack) {
    const w = Math.max(4, Math.round(r.w / step)) + 2, h = Math.max(4, Math.round(r.d / step)) + 2, s = canvas(w, h), g = pen(s); g.imageSmoothingQuality = "high"; g.drawImage(c, 1, 1, w - 2, h - 2);
    const d = g.getImageData(0, 0, w, h).data, a = (i, j) => d[(j * w + i) * 4 + 3] - 127.5, X = (i) => r.x + (i - 0.5) * r.w / (w - 2), Z = (j) => r.z + (j - 0.5) * r.d / (h - 2), at = new Map(), link = new Map();
    const join = (p, q) => { for (const [u, v] of [[p, q], [q, p]]) { const l = link.get(u); l ? l.push(v) : link.set(u, [v]); } };
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const p = a(i, j), q = a(i + 1, j), t = a(i + 1, j + 1), u = a(i, j + 1), n = (p > 0) + (q > 0) + (t > 0) + (u > 0); if (!n || n === 4) continue; const cut = [], put = (k, x, z) => { if (!at.has(k)) at.set(k, [x, z]); cut.push(k); };
      if (p > 0 !== q > 0) put((j * w + i) * 2, X(i + p / (p - q)), Z(j)); if (q > 0 !== t > 0) put((j * w + i + 1) * 2 + 1, X(i + 1), Z(j + q / (q - t))); if (t > 0 !== u > 0) put(((j + 1) * w + i) * 2, X(i + u / (u - t)), Z(j + 1)); if (u > 0 !== p > 0) put((j * w + i) * 2 + 1, X(i), Z(j + p / (p - u)));
      if (cut.length === 4 && p > 0) { join(cut[0], cut[3]); join(cut[1], cut[2]); } else for (let k = 0; k + 1 < cut.length; k += 2) join(cut[k], cut[k + 1]);
    }
    const out = [];
    for (const first of link.keys()) {
      if (!link.get(first).length) continue; const run = [first]; let k = first;
      for (;;) { const l = link.get(k), next = l && l.pop(); if (next === undefined) break; const b = link.get(next), i = b.indexOf(k); if (i >= 0) b.splice(i, 1); if (next === first) break; run.push(next); k = next; }
      if (run.length < 6) continue; const line = run.map((q) => at.get(q)), n = line.length; let far = 0, best = 0; line.forEach((q, i) => { const e = (q[0] - line[0][0]) ** 2 + (q[1] - line[0][1]) ** 2; if (e > best) { best = e; far = i; } });
      const ring = [...thin(line.slice(0, far + 1), slack).slice(0, -1), ...thin(line.slice(far).concat([line[0]]), slack).slice(0, -1)]; if (n > 5 && ring.length > 2 && Math.abs(Land.area(ring)) > 0.12) out.push(ring);
    }
    return { rings: out, full: (x, z) => { const i = Math.round((x - r.x) / r.w * (w - 2) + 0.5), j = Math.round((z - r.z) / r.d * (h - 2) + 0.5); return i >= 0 && j >= 0 && i < w && j < h && a(i, j) > 0; } };
  }
  function thin(line, slack) { // keeps only the points a straight line would miss
    const keep = new Uint8Array(line.length), todo = [[0, line.length - 1]]; keep[0] = keep[line.length - 1] = 1;
    while (todo.length) { const [a, b] = todo.pop(), p = line[a], q = line[b], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1e-9; let far = -1, best = slack; for (let i = a + 1; i < b; i++) { const e = Math.abs((line[i][0] - p[0]) * dz - (line[i][1] - p[1]) * dx) / l; if (e > best) { best = e; far = i; } } if (far > 0) { keep[far] = 1; todo.push([a, far], [far, b]); } }
    return line.filter((_, i) => keep[i]);
  }
  // Grows a shape by so many pixels all round.
  function grow(c, px) { const o = canvas(c.width, c.height), g = pen(o); for (let i = 0; i < 16; i++) g.drawImage(c, Math.cos(i / 16 * 6.2832) * px, Math.sin(i / 16 * 6.2832) * px); g.drawImage(c, 0, 0); return o; }

  // With no photo of a floor, every room gets a finish of its own: boards, tiles or lino, so you can tell them apart.
  const FINISH = [[[128, 98, 64], 0], [[108, 82, 56], 0], [[118, 112, 96], 1], [[88, 100, 92], 1], [[112, 98, 74], 2], [[82, 92, 84], 2], [[104, 100, 84], 2]];
  function lay(plan, k) {
    const { width: w, height: h } = plan, d = pen(plan).getImageData(0, 0, w, h), px = d.data, q = 3, gw = Math.ceil(w / q), gh = Math.ceil(h / q), room = new Int32Array(gw * gh), info = [null];
    const kind = (i, j) => { const o = (Math.min(h - 1, j * q + 1) * w + Math.min(w - 1, i * q + 1)) * 4; return px[o + 3] < 128 ? 0 : px[o + 1] > 128 ? 2 : px[o + 2] > 128 ? 3 : 1; };
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { if (room[j * gw + i]) continue; const t = kind(i, j); if (!t) continue; const id = info.length, st = [j * gw + i]; let n = 0, x0 = i, x1 = i, y0 = j, y1 = j; room[st[0]] = id; while (st.length) { const c = st.pop(), x = c % gw, y = (c - x) / gw; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (a >= 0 && b >= 0 && a < gw && b < gh && !room[b * gw + a] && kind(a, b) === t) { room[b * gw + a] = id; st.push(b * gw + a); } } const m2 = n * q * q / k / k; info.push({ t, f: m2 > 60 ? FINISH[4 + id % 3] : FINISH[Math.floor(hash(i, j) * FINISH.length)], wide: x1 - x0 > y1 - y0, s: 0.92 + hash(j, i) * 0.16 }); }
    const at = (x, y) => info[room[Math.min(gh - 1, Math.floor(y / q)) * gw + Math.min(gw - 1, Math.floor(x / q))]];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4; if (px[o + 3] < 8) continue; const e = at(x, y), u = x / k, v = y / k; if (!e) { px[o] = 120; px[o + 1] = 116; px[o + 2] = 104; continue; }
      let c, m = e.s; const g = hash(x * 0.37, y * 0.91) * 0.07 + 0.965;
      if (e.t === 2) { const s = ((e.wide ? u : v) / 0.32) % 1; c = [214, 190, 120]; m = s < 0.24 ? 0.42 : 1.02; } else { c = e.f[0]; const p = e.f[1]; if (p === 0) { const a = e.wide ? v : u, b = e.wide ? u : v, n = Math.floor(a / 0.17); m *= (a / 0.17) % 1 < 0.1 ? 0.72 : 0.9 + hash(n, Math.floor(b / 1.9 + hash(n, 3))) * 0.2; } else if (p === 1) m *= (u / 0.42) % 1 < 0.06 || (v / 0.42) % 1 < 0.06 ? 0.74 : 0.95 + hash(Math.floor(u / 0.42), Math.floor(v / 0.42)) * 0.1; if (e.t === 3) c = [c[0] * 0.4 + 98, c[1] * 0.4 + 26, c[2] * 0.4 + 14]; }
      m *= g; px[o] = c[0] * m; px[o + 1] = c[1] * m; px[o + 2] = c[2] * m;
    }
    const o = canvas(w, h); pen(o).putImageData(d, 0, 0); return o;
  }

  // How far every cell lies from the nearest marked one, in cells.
  function far(on, w, h) {
    const BIG = 1e12, g = new Float64Array(w * h), n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let i = 0; i < g.length; i++) g[i] = on[i] ? 0 : BIG;
    const line = (at, step, len) => {
      for (let q = 0; q < len; q++) f[q] = g[at + q * step]; let k = 0; v[0] = 0; z[0] = -BIG; z[1] = BIG;
      for (let q = 1; q < len; q++) { let s; for (;;) { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); if (s <= z[k] && k > 0) k--; else break; } if (s <= z[k]) { v[k] = q; z[k + 1] = BIG; } else { k++; v[k] = q; z[k] = s; z[k + 1] = BIG; } }
      k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; g[at + q * step] = (q - v[k]) ** 2 + f[v[k]]; }
    };
    for (let x = 0; x < w; x++) line(x, w, h); for (let y = 0; y < h; y++) line(y * w, 1, w);
    const o = new Float32Array(w * h); for (let i = 0; i < o.length; i++) o[i] = Math.sqrt(g[i]); return o;
  }
  // The outlines of a set of cells. R: the ground they cover, k: cells to a metre.
  function outline(on, w, h, R, k, slack) {
    const c = canvas(w, h), g = pen(c), d = g.createImageData(w, h); for (let i = 0; i < on.length; i++) if (on[i]) d.data[i * 4 + 3] = 255; g.putImageData(d, 0, 0);
    const s = canvas(w, h), t = pen(s); t.filter = "blur(0.7px)"; t.drawImage(c, 0, 0); return rings(s, R, 1 / k, slack).rings;
  }
  const trace = (g, list, R, k) => { g.beginPath(); for (const q of list) { q.forEach((p, i) => g[i ? "lineTo" : "moveTo"]((p[0] - R.x) * k, (p[1] - R.z) * k)); g.closePath(); } };

  // --- stairs: where they are on a floor, which end you walk in at, and what they look like
  // The snuggest box round a handful of cells, whichever way it is turned.
  function snug(pts, lean) {
    let best = null; for (let d = 0; d < 90; d += 3) { const a = lean + d * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, z] of pts) { const u = x * c - z * s, v = x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const size = (u1 - u0) * (v1 - v0) * (d ? 1.04 : 1); if (!best || size < best.size) best = { size, a, u0, u1, v0, v1 }; }
    const { a, u0, u1, v0, v1 } = best, u = (u0 + u1) / 2, v = (v0 + v1) / 2; return { x: u * Math.cos(a) + v * Math.sin(a), z: -u * Math.sin(a) + v * Math.cos(a), a, w: u1 - u0, d: v1 - v0 };
  }
  // Stairs as the drawing has them. The same one is used again on every floor it reaches, so its name tells which floors it joins.
  const marks = new WeakMap();
  function drawnStairs(svg, art, L) {
    if (marks.has(svg)) return marks.get(svg); const all = new Map(), out = new Map(); marks.set(svg, out);
    const own = (e) => { const t = e.transform && e.transform.baseVal, m = t && t.numberOfItems ? new DOMMatrix([...Array(t.numberOfItems).keys()].reduce((q, i) => { const n = t.getItem(i).matrix; return q.multiply(new DOMMatrix([n.a, n.b, n.c, n.d, n.e, n.f])); }, new DOMMatrix())) : new DOMMatrix(); return e.tagName === "use" ? m.translate(+e.getAttribute("x") || 0, +e.getAttribute("y") || 0) : m; };
    const walk = (e, m, name, way, put) => {
      const q = m.multiply(own(e)), id = e.id || ""; way = /-up$/.test(id) ? "up" : /-down$/.test(id) ? "down" : way;
      if (e.tagName === "use") { const h = (e.getAttribute("href") || e.getAttribute("xlink:href") || "").slice(1), to = h && svg.querySelector("#" + CSS.escape(h)); if (to) walk(to, q, name + "/" + h, way, put); return; }
      if (e.tagName === "g") { for (const c of e.children) walk(c, q, name, way, put); return; }
      const d = Land.pathOf(e); if (!d) return; for (const r of Land.rings(d)) { const pts = r.map(([x, y]) => { const p = q.transformPoint(new DOMPoint(x, y)); return [p.x * L.sheet.k + L.sheet.x, p.y * L.sheet.k + L.sheet.z]; }); if (pts.length > 2) { put(pts, name + "/" + (e.id || ""), way); break; } }
    };
    for (const [f, id] of [[-1, art.base], ...art.floors.map((q, i) => [i, q.svg])]) { if (!id) continue; const list = []; for (const g of svg.children) if (g.tagName === "g" && (g.id === id || g.dataset.keepWithGroup === id)) { const top = own(g); g.querySelectorAll(".stairs").forEach((s) => { if (s.parentElement.closest(".stairs")) return; let m = new DOMMatrix(), p = s.parentElement; const up = []; while (p && p !== svg) { up.unshift(p); p = p.parentElement; } for (const e of up) m = m.multiply(own(e)); walk(s, m, "", null, (pts, name, way) => { const x = pts.reduce((a, p) => a + p[0], 0) / pts.length, z = pts.reduce((a, p) => a + p[1], 0) / pts.length; list.push({ pts, x, z, way }); }); }); } out.set(f, list); }
    return out;
  }
  // The same, but as flights you can walk: how wide, how long and which end you walk in at.
  function placed(p, list, house) {
    const { kind, w, h, R, k, lean } = p, floor = (x, z) => { const i = Math.floor((x - R.x) * k), j = Math.floor((z - R.z) * k); return i >= 0 && j >= 0 && i < w && j < h && (kind[j * w + i] & 1) === 1; }, out = [];
    for (const s of list) { if (!house.whole && !Land.within(house.r, s.x, s.z)) { let near = false; for (const q of s.pts) if (Land.within(house.r, q[0], q[1])) near = true; if (!near) continue; } const b = facing(snug(s.pts, lean), floor); b.way = s.way; b.pts = s.pts; if (b.wide * b.long < 0.5) continue; const twin = out.find((q) => Math.hypot(q.x - b.x, q.z - b.z) < 0.6); if (twin) { if (b.way && twin.way && b.way !== twin.way) twin.way = "both"; continue; } out.push(b); }
    return out;
  }
  // You walk in from the side with the most floor against it.
  function facing(b, floor) {
    const sides = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([u, v]) => { const long = u ? b.d : b.w, off = (u ? b.w : b.d) / 2; let hit = 0; for (let i = 0; i < 9; i++) { const t = ((i + 0.5) / 9 - 0.5) * long; for (const e of [0.35, 0.7]) { const p = u ? [u * (off + e), t] : [t, v * (off + e)]; if (floor(b.x + p[0] * Math.cos(b.a) + p[1] * Math.sin(b.a), b.z - p[0] * Math.sin(b.a) + p[1] * Math.cos(b.a))) hit++; } } return { u, v, hit: hit / 18, along: (u ? b.w : b.d), across: long }; });
    const worth = (s) => s.hit * (s.along > 2.2 ? 1 : 0.55) * (s.along / s.across > 1.9 ? 1.5 : s.across / s.along > 1.9 ? 0.5 : 1); sides.sort((p, q) => worth(q) - worth(p)); const e = sides[0];
    const dx = -(e.u * Math.cos(b.a) + e.v * Math.sin(b.a)), dz = -(-e.u * Math.sin(b.a) + e.v * Math.cos(b.a)); return { x: b.x, z: b.z, yaw: Math.atan2(dx, dz), wide: e.across, long: e.along };
  }
  const STEP = "#8f8a7c", EDGE = "#d9a83c", RAIL = "#4a4b43";
  function climb(k, x, z0, wide, run, y0, y1, way = 1) { // one flight, from z0 along +z (way 1) or back (-1)
    const n = Math.max(3, Math.round(run / 0.29)), t = run / n; for (let i = 0; i < n; i++) { const top = y0 + (y1 - y0) * (i + 1) / n, z = z0 + way * (i + 0.5) * t, low = Math.max(0, top - 0.55); k.mat("concrete", STEP).box(x, low, z, wide, top - low, t + 0.01); k.mat("flat", EDGE).box(x, top, z - way * (t / 2 - 0.03), wide * 0.98, 0.012, 0.055); }
    k.mat("metal", RAIL); for (const e of [-1, 1]) { const u = x + e * (wide / 2 - 0.04); k.bar([u, y0 + 0.95, z0], [u, y1 + 0.95, z0 + way * run], 0.06); for (let i = 0; i <= 2; i++) k.bar([u, y0 + (y1 - y0) * i / 2, z0 + way * run * i / 2], [u, y0 + (y1 - y0) * i / 2 + 0.95, z0 + way * run * i / 2], 0.045); }
  }
  // Steps going down are drawn on the floor, darker with every one.
  function descend(g, x, z0, wide, run, way = 1) {
    const n = Math.max(3, Math.round(run / 0.29)), t = run / n; for (let i = 0; i < n; i++) { const e = i / (n - 1), z = way > 0 ? z0 + i * t : z0 - (i + 1) * t; g.fillStyle = `rgb(${[118, 113, 100].map((v) => Math.round(v * (1 - e * 0.9)))})`; g.fillRect(x - wide / 2, z, wide, t + 0.01); g.fillStyle = `rgba(217,168,60,${(1 - e * 0.85).toFixed(2)})`; g.fillRect(x - wide / 2, way > 0 ? z : z + t - 0.05, wide, 0.05); }
  }
  function stairs(kit, paint, s) { // s: { x, z, yaw, wide, long, up, down, round, rise }
    const at = (fn) => { kit.at(s.x, 0, s.z, s.yaw); fn(kit); kit.at(0, 0, 0); }, ink = (fn) => paint((g) => { g.save(); g.translate(s.x, s.z); g.rotate(-s.yaw); fn(g); g.restore(); }), H = Math.min(3.4, s.rise || 3.2);
    if (s.round) return at((k) => { const n = 18, turn = 1.55 * Math.PI, r = s.wide / 2; for (let i = 0; i < n; i++) { const a = i / n * turn, b = (i + 1) / n * turn, y = (i + 1) / n * 2.7, p = (q, e) => [Math.sin(q) * e, 0, -Math.cos(q) * e], A = p(a, r * 0.32), B = p(a, r), C = p(b, r), D = p(b, r * 0.32), up = (v, e) => [v[0], e, v[2]]; k.mat("concrete", STEP).quad(up(A, y), up(B, y), up(C, y), up(D, y), r * 0.7, 0.5, [0, 1, 0]); k.quad(up(B, y - 0.22), up(A, y - 0.22), up(A, y), up(B, y), r * 0.7, 0.2); k.quad(up(C, y - 0.35), up(B, y - 0.35), up(B, y), up(C, y), 0.5, 0.35); k.quad(up(A, y - 0.35), up(D, y - 0.35), up(D, y), up(A, y), 0.2, 0.35); k.mat("flat", EDGE).quad(up(A, y + 0.01), up(B, y + 0.01), up(p(a + 0.03, r), y + 0.01), up(p(a + 0.03, r * 0.32), y + 0.01), r * 0.7, 0.05, [0, 1, 0]); } k.mat("metal", RAIL).cyl(0, 0, 0, r * 0.1, r * 0.1, 3.3, 10); });
    if (s.ramp) return; const L = s.long, W = s.wide, z = -L / 2;
    if (L * W < 1.5 || Math.min(L, W) < 0.75) return at((k) => { k.mat("metal", "#c08f35"); for (const e of [-0.24, 0.24]) k.box(e, 0, 0, 0.06, s.up ? 3 : 1.1, 0.06); for (let y = 0.25; y < (s.up ? 2.95 : 1.05); y += 0.3) k.box(0, y, 0, 0.46, 0.04, 0.04); }); // a ladder
    if (W >= 1.9 && L < W * 2.6 && L > 2) { // two flights side by side with a landing at the far end
      const land = Math.min(1.25, L * 0.3), run = L - land - 0.1, w = W / 2 - 0.08, x = W / 4;
      if (s.up) at((k) => { climb(k, -x, z + 0.1, w, run, 0, H / 2); k.mat("concrete", STEP).box(s.down ? -x : 0, H / 2 - 0.2, L / 2 - land / 2, s.down ? w : W - 0.1, 0.2, land); if (!s.down) climb(k, x, L / 2 - land, w, run, H / 2, Math.min(H, 2.9), -1); });
      if (s.down) ink((g) => { g.fillStyle = "#191a16"; g.fillRect(s.up ? 0.04 : -W / 2, z, s.up ? W / 2 - 0.04 : W, L); descend(g, x, z + 0.1, w, run); });
    } else {
      const both = s.up && s.down && W >= 1.7, w = both ? W / 2 - 0.06 : W - 0.06; if (s.up || !s.down) at((k) => climb(k, both ? -W / 4 : 0, z, w, L, 0, Math.min(H, L * 0.64)));
      if (s.down && (both || !s.up)) ink((g) => descend(g, both ? W / 4 : 0, z, w, L));
    }
  }

  // --- things whose exact spot is known: what Tarkov lets you search, drawn the size they are
  const THING = {
    "Duffle bag": (k) => { k.mat("matte", "#3d4a5c").box(0, 0, 0, 0.72, 0.3, 0.34, { taper: 0.84 }); k.mat("matte", "#1f252e"); for (const x of [-0.17, 0.17]) k.box(x, 0, 0, 0.05, 0.31, 0.36, { taper: 0.84 }); },
    Drawer: (k) => { k.mat("matte", "#7d8078").box(0, 0, 0, 0.46, 0.68, 0.5); for (let i = 0; i < 3; i++) { k.mat("matte", "#8f928a").box(0, 0.04 + i * 0.21, 0.255, 0.42, 0.18, 0.02); k.mat("metal", "#2c2d2a").box(0, 0.12 + i * 0.21, 0.272, 0.14, 0.02, 0.015); } },
    "PC block": (k) => { k.mat("matte", "#22241f").box(0, 0, 0, 0.2, 0.44, 0.44); k.mat("lamp", "#7fd08a").box(0, 0.36, 0.224, 0.03, 0.02, 0.01); },
    "Cash register": (k) => { k.mat("matte", "#2e302b").box(0, 0, 0, 0.42, 0.13, 0.42); k.mat("matte", "#45483f").box(0, 0.13, -0.08, 0.4, 0.16, 0.2, { taper: 0.8 }); },
    Jacket: (k) => { k.mat("metal", "#3a3b35").box(0, 0, -0.03, 0.06, 1.72, 0.05); k.mat("matte", "#54583c").box(0, 0.82, 0.06, 0.5, 0.78, 0.17, { taper: 0.72 }); },
    Safe: (k) => { k.mat("metal", "#4b5148").box(0, 0, 0, 0.56, 0.72, 0.54); k.mat("metal", "#5f665b").box(0, 0.06, 0.275, 0.46, 0.6, 0.02); k.mat("metal", "#c9b98a").box(0.1, 0.32, 0.292, 0.09, 0.09, 0.02); },
    "Weapon box": (k) => { k.mat("matte", "#4b5637").box(0, 0, 0, 1.25, 0.34, 0.42); k.mat("matte", "#3b452b").box(0, 0.27, 0, 1.28, 0.03, 0.45); k.mat("metal", "#24271e"); for (const x of [-0.42, 0.42]) k.box(x, 0.16, 0.215, 0.07, 0.14, 0.02); },
    "Grenade box": (k) => { k.mat("matte", "#55603c").box(0, 0, 0, 0.56, 0.26, 0.36); k.mat("matte", "#3b452b").box(0, 0.2, 0, 0.58, 0.025, 0.38); },
    "Wooden ammo box": (k) => { k.mat("wood", "#8c7a4f").box(0, 0, 0, 0.56, 0.24, 0.36); k.mat("wood", "#6f603d").box(0, 0.24, 0, 0.6, 0.03, 0.4); },
    Toolbox: (k) => { k.mat("paint", "#8f2f24").box(0, 0, 0, 0.5, 0.2, 0.24); k.box(0, 0.2, 0, 0.5, 0.06, 0.24, { taper: 0.7 }); k.mat("metal", "#24251f").box(0, 0.26, 0, 0.26, 0.03, 0.03); },
    "Wooden crate": (k) => { k.mat("wood", "#9a8257").box(0, 0, 0, 0.92, 0.62, 0.62); k.mat("wood", "#7b6744"); for (const x of [-0.36, 0.36]) k.box(x, 0, 0, 0.09, 0.635, 0.65); },
    Medbag: (k) => { k.mat("matte", "#97342b").box(0, 0, 0, 0.42, 0.28, 0.24, { taper: 0.9 }); k.mat("flat", "#e5e1d4").box(0, 0.1, 0.122, 0.13, 0.04, 0.01); k.box(0, 0.055, 0.122, 0.04, 0.13, 0.01); },
    Medcase: (k) => { k.mat("matte", "#d8d4c4").box(0, 0, 0, 0.44, 0.14, 0.32); k.mat("flat", "#a5342a").box(0, 0.141, 0, 0.15, 0.005, 0.045); k.box(0, 0.141, 0, 0.045, 0.005, 0.15); },
    "Plastic suitcase": (k) => { k.mat("matte", "#2c3038").box(0, 0, 0, 0.52, 0.18, 0.4); k.mat("metal", "#8b8d85").box(0, 0.08, 0.205, 0.16, 0.03, 0.02); },
    crate: (k) => { k.mat("matte", "#5d6650").box(0, 0, 0, 1.05, 0.62, 0.66); k.mat("metal", "#33382b"); for (const x of [-0.4, 0.4]) k.box(x, 0, 0, 0.07, 0.635, 0.69); k.mat("flat", "#d8d3bd").box(0, 0.24, 0.334, 0.3, 0.16, 0.005); },
    body: (k) => { k.mat("matte", "#3c4032").box(0, 0, 0.08, 0.44, 0.2, 0.62, { taper: 0.86 }); k.mat("matte", "#2f3228"); for (const x of [-0.12, 0.13]) k.box(x, 0, 0.8, 0.17, 0.15, 0.84, { taper: 0.9 }); k.mat("matte", "#8d6f56").dome(0, 0.1, -0.36, 0.12, 2, 10); },
  };
  THING["Mounted gun"] = (k) => { k.mat("matte", "#33352f"); for (const a of [0, 2.1, 4.2]) k.bar([0, 1, 0], [Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75], 0.07); k.box(0, 1, 0, 0.8, 0.24, 0.2); k.bar([0.35, 1.13, 0], [1.75, 1.18, 0], 0.07); k.box(-0.05, 0.92, 0.24, 0.36, 0.26, 0.2); k.mat("matte", "#565a48").box(0.42, 0.92, 0, 0.05, 0.7, 0.95); };
  const thingFor = (t) => THING[t] || (/body|scav/i.test(t) ? THING.body : /crate/i.test(t) ? THING.crate : /safe/i.test(t) ? THING.Safe : /register/i.test(t) ? THING["Cash register"] : null);

  /* What is known about one storey of one building, on a grid: 1 floor, 2 stairs, 4+1 a room that needs a key, 0 nothing.
     Where there's a photo of the floor it is the better witness: a wall shows in it as a gap. */
  async function read({ L, art, svg, house, f, small }) {
    if (!house.plans) house.plans = new Map(); if (house.plans.has(f)) return house.plans.get(f);
    const xs = house.r.map((p) => p[0]), zs = house.r.map((p) => p[1]), pad = 1.6, R = { x: Math.min(...xs) - pad, z: Math.min(...zs) - pad }; R.w = Math.max(...xs) + pad - R.x; R.d = Math.max(...zs) + pad - R.z;
    const k = Math.min(small ? 7 : 11, Math.sqrt((small ? 1.2e6 : 3.2e6) / (R.w * R.d))), w = Math.round(R.w * k), h = Math.round(R.d * k), fl = f < 0 ? null : art.floors[f], tiles = fl ? fl.tiles : art.tiles, under = fl && Geo.floorRank(fl, f) < 0;
    const photo = tiles ? canvas(w, h) : null, [plan, got] = await Promise.all([L.sheet ? rooms(svg, art, f, L.sheet, R, w, h) : null, photo ? Land.photo(art, tiles, R, photo, Math.max(0, Math.min(art.maxZoom, Math.round(Math.log2(k / Land.lens(art).s))))) : 0]);
    const foot = canvas(w, h), g = pen(foot); trace(g, [house.r, ...house.holes], R, k); g.fill("evenodd"); g.lineWidth = 2.2 * k; g.lineJoin = "round"; const tight = pen(foot).getImageData(0, 0, w, h).data; g.stroke(); const wide = g.getImageData(0, 0, w, h).data;
    const a = plan && pen(plan).getImageData(0, 0, w, h).data, b = photo && got ? pen(photo).getImageData(0, 0, w, h).data : null, kind = new Uint8Array(w * h), pic = new Uint8Array(w * h), home = new Uint8Array(w * h); let nf = 0, np = 0, both = 0;
    for (let i = 0; i < kind.length; i++) { const o = i * 4; home[i] = house.den !== undefined || tight[o + 3] > 127 ? 1 : 0; if (house.den === undefined && wide[o + 3] < 128) continue; if (a && a[o + 3] > 127) { kind[i] = a[o + 1] > 128 ? 2 : a[o + 2] > 128 ? 5 : 1; nf++; } if (b && b[o + 3] > 200) { pic[i] = 1; if (home[i]) np++; if (kind[i]) both++; } }
    const planned = nf / k / k > 9, seen = np / k / k > 9, p = { f, R, k, w, h, planned, seen, tiles: seen && tiles, kind, pic, home, under, lean: (house.hug && house.hug.yaw) || 0 };
    if (!planned && !seen) { house.plans.set(f, null); return null; }
    const trust = seen && (!planned || both / Math.max(1, nf) > 0.55) && !(planned && ((window.Insides.drawn || {})[L.slug] || []).includes(f));
    if (trust) for (let i = 0; i < kind.length; i++) if (kind[i]) { if (!pic[i] && kind[i] !== 2) kind[i] = 0; } else if (pic[i] && home[i] && (f >= 0 || !planned)) kind[i] = 1;
    crumbs(kind, w, h, k, a, trust); p.trust = trust;
    const own = (window.Insides || {})[L.slug];
    p.stairs = own ? own.filter((s) => { const o = s[5]; return !o || !o.on || o.on.includes(f); }).map((s) => hang(L, s)).filter((s) => (house.whole || Land.within(house.r, s.x, s.z)) && (s.on || shown(p, s))) : L.sheet && svg ? placed(p, drawnStairs(svg, art, L).get(f) || [], house) : [];
    for (const s of (window.Insides.more || {})[L.slug] || []) { const q = hang(L, s); if (q.on.includes(f) && (house.whole ? q.x > R.x && q.z > R.z && q.x < R.x + R.w && q.z < R.z + R.d : Land.within(house.r, q.x, q.z))) p.stairs.push(q); } house.plans.set(f, p); return p;
  }
  // Gratings and glass leave slivers missing from a photo. Slivers in the middle of a floor aren't walls.
  function crumbs(kind, w, h, k, plan, trust) {
    if (!trust) return; const seen = new Uint8Array(w * h), most = (plan ? 2.6 : 0.3) * k * k, list = new Int32Array(w * h);
    for (let s = 0; s < kind.length; s++) {
      if (kind[s] || seen[s]) continue; let n = 0, i = 0, out = false, on = 0; list[n++] = s; seen[s] = 1;
      while (i < n) { const c = list[i++], x = c % w; if (plan && plan[c * 4 + 3] > 127) on++; if (x === 0 || x === w - 1 || c < w || c >= w * (h - 1)) out = true; for (const q of [c - 1, c + 1, c - w, c + w]) if (q >= 0 && q < kind.length && Math.abs((q % w) - x) < 2 && !kind[q] && !seen[q]) { seen[q] = 1; list[n++] = q; } }
      if (!out && n < most && (!plan || on > n * 0.6)) for (let j = 0; j < n; j++) kind[list[j]] = 1;
    }
  }
  // From the numbers on a map to the same spot in 3D: [x, z, wide, long, degrees you face walking in]
  // Whether a floor's photo shows anything where these stairs stand.
  const shown = (p, s) => { let hit = 0; for (let i = 0; i < 25; i++) { const u = ((i % 5) / 4 - 0.5) * s.wide * 0.9, v = (Math.floor(i / 5) / 4 - 0.5) * s.long * 0.9, x = s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), z = s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw), a = Math.floor((x - p.R.x) * p.k), b = Math.floor((z - p.R.z) * p.k); if (a >= 0 && b >= 0 && a < p.w && b < p.h && p.kind[b * p.w + a]) hit++; } return hit >= 11; };
  const hang = (L, s) => { const c = L.place([s[0], 0, s[1]]), a = (s[4] || 0) * Math.PI / 180, t = L.place([s[0] + Math.sin(a), 0, s[1] + Math.cos(a)]); return { x: c[0], z: c[2], yaw: Math.atan2(t[0] - c[0], t[2] - c[2]), wide: s[2], long: s[3], ...(s[5] || {}) }; };

  // Which stairs carry on to the floors above and below.
  const link = (o) => o.house.linked || (o.house.linked = tieStairs(o)); // once, however many ask
  async function tieStairs(o) {
    const { house } = o; if (house.den !== undefined) { const p = await read({ ...o, f: house.den }); if (p) for (const s of p.stairs) Object.assign(s, { up: true, down: false, toUp: -1, rise: 3.2 }); return; }
    const all = []; for (const q of house.below ? [house.below, ...house.stack] : house.stack) { const p = await read({ ...o, f: q.f }); if (p) all.push([q, p]); }
    const meet = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < Math.max(1.6, (Math.min(a.wide, a.long) + Math.min(b.wide, b.long)) * 0.45);
    all.forEach(([q, p], i) => { const up = all[i + 1], down = all[i - 1]; for (const s of p.stairs) { if (s.way) { s.up = s.way !== "down"; s.down = s.way !== "up"; } else if (s.up === undefined && s.down === undefined) { s.up = !!up && up[1].stairs.some((t) => meet(s, t)); s.down = !!down && down[1].stairs.some((t) => meet(s, t)); if (!s.up && !s.down) { if (up) s.up = true; else s.down = true; s.guess = true; } } s.rise = up ? up[0].y - q.y : 3.2; s.toUp = up && up[0].f; s.toDown = down && down[0].f; if (!up) s.up = false; if (!down) s.down = false; } });
  }

  /* One storey of one building, ready to draw: its floor at height 0, walls cut off above your waist, stairs, and what stands
     in the rooms. Whatever part of the building you can't get into is left solid. Null if nothing is known about this floor. */
  async function make(o) {
    const { L, art, svg, house, f, small, things } = o; await link(o); const p = await read(o); if (!p) return null;
    const { R, k, w, h, kind, pic, home, seen, planned } = p, n = w * h, on = new Uint8Array(n); for (let i = 0; i < n; i++) on[i] = kind[i] ? 1 : 0;
    const d1 = far(on, w, h), wide = 0.55 * k, thick = 0.24 * k, apart = new Uint8Array(n); for (let i = 0; i < n; i++) apart[i] = d1[i] > wide ? 1 : 0; const d2 = far(apart, w, h);
    const wall = new Uint8Array(n), mass = new Uint8Array(n), sill = new Uint8Array(n), solid = new Uint8Array(n), slab = new Uint8Array(n), open = f < 0 && seen;
    for (let i = 0; i < n; i++) { const close = d2[i] > wide, by = d1[i] <= thick; if (on[i]) { slab[i] = 1; continue; } if (close || by) { slab[i] = 1; if (open && pic[i] && !close) sill[i] = 1; else wall[i] = solid[i] = 1; } else if (home[i] && !house.whole && !(open && pic[i])) mass[i] = solid[i] = 1; }
    const slack = 0.9 / k, S = outline(solid, w, h, R, k, slack), M = outline(mass, w, h, R, k, slack), F = outline(slab, w, h, R, k, slack), J = outline(sill, w, h, R, k, slack), kit = new Kit(), look = house.look || { wall: "plaster", c: "#a9a290" };
    const cell = (x, z) => { const i = Math.floor((x - R.x) * k), j = Math.floor((z - R.z) * k); return i >= 0 && j >= 0 && i < w && j < h ? j * w + i : -1; }, is = (a) => (x, z) => { const c = cell(x, z); return c >= 0 && a[c] > 0; };
    const run = (ring, y0, y1, test, mat) => ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.02) return; const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; let nx = dz / l, nz = -dx / l; if (test(mx + nx * 0.13, mz + nz * 0.13)) { nx = -nx; nz = -nz; } mat(mx + nx * 0.4, mz + nz * 0.4); kit.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], l, y1 - y0, [nx, 0, nz]); });
    const outer = Kit.hex(look.c || "#a9a290"), inside = is(slab); for (const q of S) run(q, 0, WALL, is(solid), (x, z) => (inside(x, z) ? kit.mat("matte", "#b9b29c") : kit.mat(look.wall === "brick" ? "brickwork" : "concrete", Kit.shade(outer, 1.02))));
    for (const q of F) run(q, -SLAB, 0.02, inside, () => kit.mat("concrete", "#c9c2ab")); for (const q of J) run(q, 0, 0.42, is(sill), () => kit.mat("metal", "#6a6d63"));
    // The cut: walls in bone, the part you can't get into dark and hatched, like a section on a drawing.
    const cap = canvas(w * (k < 8 ? 2 : 1.6), h * (k < 8 ? 2 : 1.6)), ck = cap.width / R.w, g = pen(cap); trace(g, S, R, ck); g.fillStyle = "#cfc8b2"; g.fill("evenodd");
    if (M.length) { g.save(); trace(g, M, R, ck); g.clip("evenodd"); g.globalCompositeOperation = "source-atop"; g.fillStyle = "#2c2d26"; g.fillRect(0, 0, cap.width, cap.height); g.strokeStyle = "#35362e"; g.lineWidth = Math.max(1, 0.1 * ck); const gap = 1.1 * ck; g.beginPath(); for (let i = -cap.height; i < cap.width; i += gap) { g.moveTo(i, cap.height); g.lineTo(i + cap.height, 0); } g.stroke(); g.restore(); }
    const ledge = J.length ? canvas(cap.width, cap.height) : null; if (ledge) { const e = pen(ledge); trace(e, J, R, ck); e.fillStyle = "#77796d"; e.fill("evenodd"); }
    // The floor: the photo at its sharpest, or a finish for each room where there isn't one.
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (slab[j * w + i]) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
    const r = { x: R.x + (x0 - 1) / k, z: R.z + (y0 - 1) / k, w: (x1 - x0 + 3) / k, d: (y1 - y0 + 3) / k }, s = p.tiles ? Land.lens(art).s * 2 ** art.maxZoom : 14, tk = Math.min(s * 1.1, small ? 14 : 30, (small ? 2048 : 4096) / Math.max(r.w, r.d), Math.sqrt((small ? 2.5e6 : 9e6) / (r.w * r.d))), tw = Math.round(r.w * tk), th = Math.round(r.d * tk);
    let light = 0; const Z = (m) => Math.max(0, Math.min(art.maxZoom, Math.round(Math.log2(m / Land.lens(art).s) + 0.1))), fetchTop = async (z) => { const c = canvas(tw, th); await Land.photo(art, p.tiles, r, c, z); return c; };
    async function finish(sheet, kit) {
      const top = canvas(tw, th), t = pen(top); if (!sheet) light = 1;
      if (sheet && !light) { const m = canvas(64, 64), q = pen(m); q.drawImage(sheet, 0, 0, 64, 64); const v = q.getImageData(0, 0, 64, 64).data; let sum = 0, c = 0; for (let i = 0; i < v.length; i += 4) if (v[i + 3] > 200) { sum += (v[i] * 0.3 + v[i + 1] * 0.59 + v[i + 2] * 0.11) / 255; c++; } light = Math.max(1, Math.min(2.6, 0.4 / (sum / (c || 1) || 0.2))); }
      trace(t, F, r, tk); t.fillStyle = `rgb(${[104, 101, 91].map((v) => Math.round(v / light))})`; t.fill("evenodd"); t.globalCompositeOperation = "source-atop";
      if (sheet) t.drawImage(sheet, 0, 0); else { const hi = await rooms(svg, art, f, L.sheet, r, tw, th); if (hi) t.drawImage(lay(hi, tk), 0, 0); }
      if (sheet && planned) { const lock = canvas(w, h), q = pen(lock), v = q.createImageData(w, h); let any = false; for (let i = 0; i < n; i++) if (kind[i] === 5) { any = true; v.data[i * 4] = 190 / light; v.data[i * 4 + 1] = 52 / light; v.data[i * 4 + 2] = 30 / light; v.data[i * 4 + 3] = 90; } if (any) { q.putImageData(v, 0, 0); t.drawImage(lock, (r.x - R.x) * k, (r.z - R.z) * k, r.w * k, r.d * k, 0, 0, tw, th); } }
      const paint = (fn) => { t.save(); t.setTransform(tk, 0, 0, tk, -r.x * tk, -r.z * tk); fn(t); t.restore(); }; for (const q of p.stairs) stairs(kit, paint, q);
      // A soft shadow where the floor meets a wall.
      t.save(); t.filter = `blur(${(0.16 * tk).toFixed(1)}px)`; trace(t, S, r, tk); t.lineWidth = 0.3 * tk; t.strokeStyle = "rgba(0,0,0,.5)"; t.stroke(); t.restore(); return top;
    }
    // The sharpest photo can take a while to arrive the first time, so the floor opens on the quick one and sharpens itself.
    let sheet = null, sharper = null; if (p.tiles) { const best = fetchTop(Z(tk)); sheet = await Promise.race([best, new Promise((ok) => setTimeout(ok, 450))]); if (!sheet) { sheet = await fetchTop(Math.min(Z(tk), Z(k))); sharper = best.then((c) => finish(c, new Kit())); } }
    const top = await finish(sheet, kit);
    const dz = far(solid, w, h); for (const q of things || []) stand(kit, q, { cell, dz, w, k, R, lean: p.lean });
    kit.at(0, 0, 0); return { f, r, R, top, sharper, cap, ledge, light, kit, stairs: p.stairs, wall: WALL, floor: is(on), high: (H) => { const l = []; for (let j = 0; j < h; j += 6) for (let i = 0; i < w; i += 6) if (slab[j * w + i]) l.push(H(R.x + i / k, R.z + j / k)); return l.length ? l.sort((a, b) => a - b)[Math.floor(l.length * 0.97)] : -1e9; }, rim: F.sort((a, b) => b.length - a.length).slice(0, 4).flat().filter((_, i, a) => a.length < 80 || i % Math.ceil(a.length / 80) === 0) };
  }
  // Puts a thing where it is, with its back to the nearest wall.
  function stand(kit, q, { cell, dz, w, k, R, lean }) {
    const fn = thingFor(q.t); if (!fn) return; const c = cell(q.x, q.z); if (c < 0) return; let yaw = lean + Math.floor(hash(q.x, q.z) * 4) * Math.PI / 2, x = q.x, z = q.z;
    if (dz[c] / k < 1.6) { let best = 1e9, a = 0; for (let i = 0; i < 24; i++) { const t = i / 24 * 6.2832, e = cell(x + Math.sin(t) * 0.45, z + Math.cos(t) * 0.45); if (e >= 0 && dz[e] < best) { best = dz[e]; a = t; } } const t = a + Math.PI, near = Math.round((t - lean) / (Math.PI / 2)) * Math.PI / 2 + lean; yaw = Math.abs(Math.atan2(Math.sin(t - near), Math.cos(t - near))) < 0.5 ? near : t; if (dz[c] < 0.28 * k) { x += Math.sin(t) * (0.3 - dz[c] / k); z += Math.cos(t) * (0.3 - dz[c] / k); } }
    const y = /drawer|jacket|safe|crate|weapon|bod|scav|gun/i.test(q.t) || !(q.up > 0.35 && q.up < 1.35) ? 0 : Math.min(0.8, q.up);
    if (y) { kit.at(x, 0, z, yaw).mat("matte", "#4f473a").box(0, y - 0.05, 0, 0.86, 0.045, 0.56); for (const e of [-0.39, 0.39]) kit.box(e, 0, 0, 0.04, y - 0.05, 0.5); } // on a desk or a shelf
    kit.at(x, y, z, yaw); fn(kit); kit.at(0, 0, 0);
  }

  /* Which storeys stand in which building, going by the plans. Done once, while the map is being put together. */
  async function tie({ L, art, svg, small }) {
    for (const h of L.houses) h.stack = [{ f: -1, y: h.base }, ...h.upper.filter(([f], i, a) => a.findIndex((q) => q[0] === f) === i).map(([f, y]) => ({ f, y }))];
    const b = L.box, k = (small ? 900 : 1500) / Math.max(b.w, b.d), w = Math.round(b.w * k), h = Math.round(b.d * k);
    await Promise.all(art.floors.map(async (fl, f) => {
      const under = Geo.floorRank(fl, f) < 0, list = L.storeys[f]; if (!list.length) return;
      let c = L.sheet && fl.svg ? await rooms(svg, art, f, L.sheet, b, w, h) : null;
      if (!c && under && fl.tiles) { c = canvas(w, h); if (!await Land.photo(art, fl.tiles, b, c, Math.max(0, Math.min(art.maxZoom, (art.minZoom || 0) + 2, Math.round(Math.log2(k / Land.lens(art).s)))))) c = null; } // only where the picture really shows a tunnel or cellar
      const d = c && pen(c).getImageData(0, 0, w, h).data, on = (x, z) => { const i = Math.floor((x - b.x) * k), j = Math.floor((z - b.z) * k); return i >= 0 && j >= 0 && i < w && j < h && d[(j * w + i) * 4 + 3] > 90; };
      if (!c && !under) return;
      let box = null; if (d) { let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[(j * w + i) * 4 + 3] > 90) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); } if (x1 >= 0) box = { x: b.x + x0 / k - 2, z: b.z + y0 / k - 2, w: (x1 - x0 + 1) / k + 4, d: (y1 - y0 + 1) / k + 4 }; }
      for (const s of L.houses) {
        if (s.stack.some((q) => q.f === f)) continue;
        const n = 14; let hit = 0, all = 0; for (let i = 0; i < n * n; i++) { const x = s.cx + ((i % n) / (n - 1) * 2 - 1) * s.reach, z = s.cz + (Math.floor(i / n) / (n - 1) * 2 - 1) * s.reach; if (!Land.within(s.r, x, z)) continue; all++; const at = list.find((q) => q.all || (x > q.r.x && x < q.r.x + q.r.w && z > q.r.z && z < q.r.z + q.r.d)); if (at && (d ? on(x, z) : 1)) hit++; }
        if (hit < 2 || hit * s.size / Math.max(1, all) < 14) continue; const q = list.find((e) => e.all || (s.cx > e.r.x - 6 && s.cx < e.r.x + e.r.w + 6 && s.cz > e.r.z - 6 && s.cz < e.r.z + e.r.d + 6)); if (!q || (!under && q.y < s.base - 1)) continue;
        s.stack.push({ f, y: q.y }); if (!under) { s.upper.push([f, q.y]); if (!L.indoor) s.tall = Math.max(s.tall, Math.min(60, q.y - s.base + 3)); }
      }
      for (const q of list) if (q.all && box) { q.all = false; q.r = box; }
    }));
    for (const s of L.houses) s.stack.sort((a, b) => a.y - b.y || Geo.floorRank(art.floors[a.f] || { n: "" }, a.f) - Geo.floorRank(art.floors[b.f] || { n: "" }, b.f));
    // Tunnels run on past the walls above them, so they open as a place of their own.
    for (const s of L.houses) { const deep = (q) => q.f >= 0 && Geo.floorRank(art.floors[q.f], q.f) < 0; s.below = s.stack.filter(deep).pop() || null; s.stack = s.stack.filter((q) => !deep(q)); }
  }
  window.Trays = { make, tie, read, link, far, WALL };
})();

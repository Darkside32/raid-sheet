/* Builds a map's 3D shape from what is known about it: exact heights of spawns and loot, the drawing's
   outlines, and the satellite photo. No game files are involved. deep.js draws the result. */
(function () {
  "use strict";
  const rest = () => new Promise((r) => setTimeout(r)); // lets the page breathe between steps
  const quant = (a, q) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : 0);
  const image = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

  // --- outlines. An SVG path as lists of corner points.
  function rings(d) {
    const out = []; let cur = null, i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0;
    const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
    const num = () => { skip(); const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(d.slice(i, i + 40)); if (!m) { i++; return 0; } i += m[0].length; return +m[0]; };
    const flag = () => { skip(); return +d[i++]; };
    const to = (a, b) => { x = a; y = b; if (!cur) { cur = [[sx, sy]]; out.push(cur); } cur.push([a, b]); };
    const bez = (...c) => { const a = x, b = y; for (let k = 1; k <= 6; k++) { const t = k / 6, u = 1 - t; if (c.length === 6) to(u * u * u * a + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t * t * t * c[4], u * u * u * b + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5]); else to(u * u * a + 2 * u * t * c[0] + t * t * c[2], u * u * b + 2 * u * t * c[1] + t * t * c[3]); } };
    function arc(rx, ry, rot, big, sweep, ex, ey) {
      if (!rx || !ry) return to(ex, ey);
      const f = rot * Math.PI / 180, c = Math.cos(f), s = Math.sin(f), dx = (x - ex) / 2, dy = (y - ey) / 2, X = c * dx + s * dy, Y = -s * dx + c * dy;
      rx = Math.abs(rx); ry = Math.abs(ry);
      const l = (X * X) / (rx * rx) + (Y * Y) / (ry * ry); if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
      const k = (big === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * Y * Y - ry * ry * X * X) / (rx * rx * Y * Y + ry * ry * X * X || 1)));
      const cx = k * rx * Y / ry, cy = -k * ry * X / rx, mx = c * cx - s * cy + (x + ex) / 2, my = s * cx + c * cy + (y + ey) / 2;
      const a0 = Math.atan2((Y - cy) / ry, (X - cx) / rx); let da = Math.atan2((-Y - cy) / ry, (-X - cx) / rx) - a0;
      if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(da) / 0.45));
      for (let q = 1; q <= n; q++) { const a = a0 + da * q / n, u = rx * Math.cos(a), v = ry * Math.sin(a); to(mx + c * u - s * v, my + s * u + c * v); }
    }
    while (skip(), i < d.length) {
      if (/[a-z]/i.test(d[i]) && !/e/i.test(d[i])) cmd = d[i++]; else if (!cmd) { i++; continue; }
      const r = cmd === cmd.toLowerCase(), ox = r ? x : 0, oy = r ? y : 0, C = cmd.toUpperCase(), before = [x, y];
      if (C === "Z") { if (cur) cur.closed = true; x = sx; y = sy; cur = null; cmd = ""; continue; }
      if (C === "M") { sx = x = ox + num(); sy = y = oy + num(); cur = null; cmd = r ? "l" : "L"; continue; }
      if (C === "L") to(ox + num(), oy + num());
      else if (C === "H") to(ox + num(), y); else if (C === "V") to(x, oy + num());
      else if (C === "C" || C === "S") { const a = C === "C" ? [ox + num(), oy + num()] : [2 * x - px, 2 * y - py], b = [ox + num(), oy + num()], e = [ox + num(), oy + num()]; bez(...a, ...b, ...e); [px, py] = b; continue; }
      else if (C === "Q" || C === "T") { const a = C === "Q" ? [ox + num(), oy + num()] : [2 * x - px, 2 * y - py], e = [ox + num(), oy + num()]; bez(...a, ...e); [px, py] = a; continue; }
      else if (C === "A") { const a = [num(), num(), num(), flag(), flag()]; arc(...a, ox + num(), oy + num()); } else { i++; continue; }
      if (x === before[0] && y === before[1]) { /* a step on the spot */ }
      px = x; py = y;
    }
    return out;
  }
  const shape = (e) => {
    const n = (k) => +(e.getAttribute(k) || 0);
    if (e.nodeName === "circle" || e.nodeName === "ellipse") { const a = n("r") || n("rx"), b = n("r") || n("ry"); return `M${n("cx") - a} ${n("cy")}a${a} ${b} 0 1 0 ${a * 2} 0a${a} ${b} 0 1 0 ${-a * 2} 0z`; }
    if (e.nodeName === "rect") return `M${n("x")} ${n("y")}h${n("width")}v${n("height")}h${-n("width")}z`;
    if (e.nodeName === "polygon") return "M" + (e.getAttribute("points") || "") + "z";
    return e.getAttribute("d") || "";
  };
  const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return s / 2; };
  function within(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }
  // Drops repeated corners and ones that sit on a straight wall.
  function tidy(r) {
    let o = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.12; });
    o = o.filter((p, i) => { const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length]; return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) > 0.02 * Math.hypot(b[0] - a[0], b[1] - a[1]); });
    return o.length > 2 ? o : null;
  }

  // Cuts a flat roof, courtyards included, into triangles.
  function roof(outer, holes) {
    let poly = area(outer) < 0 ? outer.slice().reverse() : outer.slice();
    for (const h of holes.slice().sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])))) {
      const ring = area(h) > 0 ? h.slice().reverse() : h.slice(), at = ring.reduce((b, p, i) => (p[0] > ring[b][0] ? i : b), 0), m = ring[at];
      let best = -1, far = Infinity;
      poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], d = Math.hypot(p[0] - m[0], p[1] - m[1]); if (d < far && p[0] >= m[0] - 0.01 && q) { far = d; best = i; } });
      if (best < 0) continue;
      poly = poly.slice(0, best + 1).concat(ring.slice(at), ring.slice(0, at + 1), poly.slice(best));
    }
    const out = [], idx = poly.map((_, i) => i), X = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), sign = area(poly) > 0 ? -1 : 1;
    let guard = idx.length * 3;
    while (idx.length > 3 && guard-- > 0) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const a = poly[idx[(i + idx.length - 1) % idx.length]], b = poly[idx[i]], c = poly[idx[(i + 1) % idx.length]];
        if (sign * X(a, b, c) <= 1e-9) continue;
        let clear = true;
        for (const k of idx) { const p = poly[k]; if (p === a || p === b || p === c || (p[0] === a[0] && p[1] === a[1]) || (p[0] === c[0] && p[1] === c[1]) || (p[0] === b[0] && p[1] === b[1])) continue; if (sign * X(a, b, p) >= 0 && sign * X(b, c, p) >= 0 && sign * X(c, a, p) >= 0) { clear = false; break; } }
        if (!clear) continue;
        out.push(a, b, c); idx.splice(i, 1); cut = true; break;
      }
      if (!cut) idx.splice(0, 1); // a tangled outline: give up on this corner, not the roof
    }
    if (idx.length === 3) out.push(poly[idx[0]], poly[idx[1]], poly[idx[2]]);
    return out;
  }

  // --- the ground. Loot upstairs and in cellars is mixed in, so the surface leans towards the lowest steady level.
  function relief(pts, box) {
    const long = Math.max(box.w, box.d), step = Math.max(3, long / 128), nx = Math.ceil(box.w / step) + 1, nz = Math.ceil(box.d / step) + 1;
    const at = (h, x, z) => { const u = Math.max(0, Math.min(nx - 1.001, (x - box.x) / step)), v = Math.max(0, Math.min(nz - 1.001, (z - box.z) / step)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * nx + i; return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + nx] * (1 - a) + h[k + nx + 1] * a) * b; };
    let h = new Float32Array(nx * nz).fill(quant(pts.map((p) => p[1]), 0.35));
    // First guess: the low side of whatever is close by, on a wide net.
    const wide = 44, net = new Map();
    for (const p of pts) { const k = Math.floor((p[0] - box.x) / wide) + "," + Math.floor((p[2] - box.z) / wide); (net.get(k) || net.set(k, []).get(k)).push(p); }
    // A place where even the lowest of many things sits high is a hill, not an upstairs.
    const hill = new Map([...net].filter(([, l]) => l.length > 7).map(([k, l]) => [k, quant(l.map((p) => p[1]), 0.12)])), hillAt = (p) => hill.get(Math.floor((p[0] - box.x) / wide) + "," + Math.floor((p[2] - box.z) / wide)) ?? -1e9;
    let data = [...net.values()].map((l) => [l.reduce((s, p) => s + p[0], 0) / l.length, quant(l.map((p) => p[1]), 0.22), l.reduce((s, p) => s + p[2], 0) / l.length, Math.min(2, l.length / 2)]);
    for (let round = 0; round < 5; round++) {
      const sum = new Float32Array(nx * nz), w = new Float32Array(nx * nz);
      for (const [x, y, z, k] of data) { const i = Math.round((x - box.x) / step), j = Math.round((z - box.z) / step); if (i < 0 || j < 0 || i >= nx || j >= nz) continue; sum[j * nx + i] += y * k; w[j * nx + i] += k; }
      // Coarse strides first carry heights across empty ground, fine ones settle the detail.
      for (const [stride, times] of round ? [[8, 10], [4, 14], [2, 20], [1, 40]] : [[16, 30], [8, 30], [4, 30], [2, 30], [1, 40]]) for (let t = 0; t < times; t++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, l = h[j * nx + Math.max(0, i - stride)], r = h[j * nx + Math.min(nx - 1, i + stride)], u = h[Math.max(0, j - stride) * nx + i], d = h[Math.min(nz - 1, j + stride) * nx + i];
        const pull = Math.min(3, w[k]) * (stride === 1 ? 0.9 : 1.6); h[k] = (((l + r + u + d) / 4) + (w[k] ? sum[k] / w[k] : 0) * pull) / (1 + pull);
      }
      data = pts.map((p) => { const r = p[1] - Math.max(at(h, p[0], p[2]), hillAt(p)); return [p[0], p[1], p[2], r > 0 ? 1 / (1 + (r / 0.7) ** 2) : 1 / (1 + (r / 2.6) ** 2)]; }).filter((p) => p[3] > 0.06);
    }
    return { step, nx, nz, h, at: (x, z) => at(h, x, z) };
  }

  // --- the photo, put together from its tiles
  function lens(art) { const [sx, mx, sy, my] = art.transform; return { u: (X) => sx * X + mx, v: (Z) => sy * Z + my, s: Math.abs(sx) }; }
  async function photo(art, url, r, c, z) { // r: the piece of ground {x,z,w,d}, drawn to fill canvas c
    const g = c.getContext("2d"), k = 2 ** z, ts = art.tileSize, q = lens(art), u0 = q.u(r.x) * k, v0 = q.v(r.z) * k, uw = r.w * q.s * k, vh = r.d * q.s * k, a = c.width / uw, b = c.height / vh, jobs = [];
    g.imageSmoothingQuality = "high";
    for (let ty = Math.floor(v0 / ts); ty * ts < v0 + vh; ty++) for (let tx = Math.floor(u0 / ts); tx * ts < u0 + uw; tx++) {
      if (tx < 0 || ty < 0) continue;
      jobs.push(image(url.replace("{z}", z).replace("{x}", tx).replace("{y}", ty)).then((i) => { if (!i) return 0; const x0 = Math.floor((tx * ts - u0) * a), y0 = Math.floor((ty * ts - v0) * b); g.drawImage(i, x0, y0, Math.ceil(((tx + 1) * ts - u0) * a) - x0, Math.ceil(((ty + 1) * ts - v0) * b) - y0); return 1; }));
    }
    return (await Promise.all(jobs)).reduce((s, n) => s + n, 0);
  }

  // Where a floor plan stops, there's a wall. Each piece: [x, z, x, z, and which way is indoors].
  function edges(c, r, most = 420) {
    const cell = Math.max(most > 420 ? 0.22 : 0.45, Math.max(r.w, r.d) / most), w = Math.max(3, Math.round(r.w / cell)), h = Math.max(3, Math.round(r.d / cell)), s = canvas(w, h), g = s.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, a = (i, j) => d[(j * w + i) * 4 + 3] - 127.5, out = [], X = (i) => r.x + (i + 0.5) * r.w / w, Z = (j) => r.z + (j + 0.5) * r.d / h;
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const p = a(i, j), q = a(i + 1, j), s1 = a(i + 1, j + 1), t = a(i, j + 1), n = (p > 0) + (q > 0) + (s1 > 0) + (t > 0); if (!n || n === 4) continue;
      const cut = []; if (p > 0 !== q > 0) cut.push([X(i + p / (p - q)), Z(j)]); if (q > 0 !== s1 > 0) cut.push([X(i + 1), Z(j + q / (q - s1))]); if (s1 > 0 !== t > 0) cut.push([X(i + t / (t - s1)), Z(j + 1)]); if (t > 0 !== p > 0) cut.push([X(i), Z(j + p / (p - t))]);
      const nx = q + s1 - p - t, nz = t + s1 - p - q, l = Math.hypot(nx, nz) || 1;
      for (let k = 0; k + 1 < cut.length; k += 2) out.push([...cut[k], ...cut[k + 1], nx / l, nz / l]);
    }
    return out;
  }

  // Treetops show in the photo as small bright blobs, brighter and yellower than the ground around them.
  function treetops(c, box, keep, most) {
    const scale = Math.min(c.width / box.w, 2, Math.sqrt(2.4e6 / (box.w * box.d))), w = Math.round(box.w * scale), h = Math.round(box.d * scale), s = canvas(w, h), g = s.getContext("2d", { willReadFrequently: true });
    g.drawImage(c, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, leaf = new Float32Array(w * h);
    for (let i = 0; i < leaf.length; i++) { const r = px[i * 4], gr = px[i * 4 + 1], b = px[i * 4 + 2]; leaf[i] = gr >= r * 0.92 && gr > b ? (gr + r * 0.6) / 1.6 - b * 0.8 : 0; }
    const blur = (src, r) => {
      const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1;
      for (let y = 0; y < h; y++) { let a = 0; for (let x = -r; x < w; x++) { a += x + r < w ? src[y * w + x + r] : 0; if (x - r - 1 >= 0) a -= src[y * w + x - r - 1]; if (x >= 0) t[y * w + x] = a / n; } }
      for (let x = 0; x < w; x++) { let a = 0; for (let y = -r; y < h; y++) { a += y + r < h ? t[(y + r) * w + x] : 0; if (y - r - 1 >= 0) a -= t[(y - r - 1) * w + x]; if (y >= 0) o[y * w + x] = a / n; } }
      return o;
    };
    const near = blur(leaf, Math.max(1, Math.round(scale))), wide = blur(leaf, Math.round(7 * scale)), R = Math.max(2, Math.round(1.7 * scale)), found = [];
    let mean = 0; for (let i = 0; i < wide.length; i += 97) mean += wide[i]; mean /= wide.length / 97;
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
      const i = y * w + x, v = near[i], lift = v - wide[i];
      if (lift < Math.max(5, mean * 0.42) || v < near[i - 1] || v < near[i + 1] || v < near[i - w] || v < near[i + w]) continue;
      let top = true;
      for (let b = -R; b <= R && top; b++) for (let a = -R; a <= R; a++) if (near[i + b * w + a] > v) { top = false; break; }
      if (!top) continue;
      const X = box.x + x / scale, Z = box.z + y / scale;
      if (keep(X, Z)) found.push([X, Z, lift, px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
    }
    return found.sort((a, b) => b[2] - a[2]).slice(0, most);
  }

  // --- a drawn map, painted as real ground: grass, dirt, tarmac, concrete and rock in place of flat colours
  function grain(tone, spread, marks) {
    const c = canvas(256, 256), g = c.getContext("2d"), d = g.createImageData(256, 256), r = (x, y, s) => { const v = Math.sin((x & 255) * 12.9898 + (y & 255) * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); }, f = (t) => t * t * (3 - 2 * t);
    const n = (x, y, p, s) => { const u = x * p / 256, v = y * p / 256, i = Math.floor(u), j = Math.floor(v), a = f(u - i), b = f(v - j), q = (k, l) => r(k % p, l % p, s); return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const v = (n(x, y, 4, 1) * 0.4 + n(x, y, 11, 2) * 0.3 + n(x, y, 37, 3) * 0.18 + r(x, y, 4) * 0.12 - 0.5) * 2, w = n(x, y, 6, 9) - 0.5, i = (y * 256 + x) * 4; d.data[i] = tone[0] + v * spread[0] + w * spread[0] * 0.7; d.data[i + 1] = tone[1] + v * spread[1]; d.data[i + 2] = tone[2] + v * spread[2] - w * spread[2] * 0.5; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0); if (marks) marks(g); return c;
  }
  const cracks = (g) => { g.strokeStyle = "rgba(0,0,0,.16)"; g.lineWidth = 0.8; for (let i = 0; i < 9; i++) { let x = (i * 97) % 256, y = (i * 53) % 256; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += Math.sin(i * 7 + k * 3) * 14; y += Math.cos(i * 5 + k * 4) * 14; g.lineTo(x, y); } g.stroke(); } };
  const slabs = (g) => { cracks(g); g.strokeStyle = "rgba(0,0,0,.2)"; g.lineWidth = 1.2; for (let i = 0; i <= 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); } };
  function paint(g, base, k) {
    const rk = k.rock || [112, 104, 91];
    const u = 1 / k.s; // one metre in the drawing's own units
    const make = { grass: grain([82, 92, 52], [26, 24, 16]), wood: grain([60, 72, 40], [22, 22, 13]), dirt: grain([118, 104, 78], [24, 22, 18]), tar: grain([82, 82, 79], [13, 13, 13], cracks), stone: grain([134, 131, 121], [18, 18, 17], slabs), rock: grain(rk, [34, 31, 27], cracks), water: grain([34, 58, 62], [6, 8, 8]), plank: grain([116, 98, 72], [22, 19, 14]) }, fill = {};
    for (const n in make) { const p = g.createPattern(make[n], "repeat"), m = (n === "stone" ? 12 : n === "tar" ? 22 : 34) / 256 / k.s; p.setTransform(new DOMMatrix([m, 0, 0, m, 0, 0])); fill[n] = p; }
    const says = { land: "grass", trees: "wood", water: "water", rock: "rock", cement: "stone", gravel: "dirt", tarmac: "tar", wood: "plank", misc: "stone" };
    for (const e of base.querySelectorAll("path, circle, ellipse, rect, polygon")) {
      let c = ""; for (let n = e; n && n !== base; n = n.parentNode) if (n.getAttribute("class")) { c = n.getAttribute("class"); break; }
      const p = new Path2D(shape(e)), w = /road_large/.test(c) ? 12 : /road_medium/.test(c) ? 8 : /road_/.test(c) ? 5 : 0;
      if (w) { const dirt = /gravel/.test(c); g.lineJoin = g.lineCap = "round"; g.strokeStyle = dirt ? fill.dirt : "rgba(120,114,96,.7)"; g.lineWidth = u * w * (dirt ? 0.72 : 1.16); g.stroke(p); if (!dirt) { g.strokeStyle = fill.tar; g.lineWidth = u * w; g.stroke(p); if (w > 6) { g.lineCap = "butt"; g.strokeStyle = "rgba(214,208,186,.6)"; g.lineWidth = u * 0.2; g.setLineDash([u * 3.5, u * 4.5]); g.stroke(p); g.setLineDash([]); } } continue; }
      if (/railroad/.test(c)) { g.lineCap = "butt"; g.strokeStyle = fill.stone; g.lineWidth = u * 4.2; g.stroke(p); g.strokeStyle = "rgba(62,50,40,.9)"; g.lineWidth = u * 2.5; g.setLineDash([u * 0.35, u * 0.45]); g.stroke(p); g.setLineDash([]); g.strokeStyle = "#a39d8f"; g.lineWidth = u * 1.7; g.stroke(p); g.strokeStyle = "#5c544a"; g.lineWidth = u * 1.45; g.setLineDash([u * 0.35, u * 0.45]); g.stroke(p); g.setLineDash([]); continue; }
      const f = says[c.split(" ")[0]]; if (!f) continue; g.fillStyle = fill[f]; if (f === "water") { g.strokeStyle = "rgba(146,130,98,.8)"; g.lineWidth = u * 7; g.stroke(p); } g.fill(p); if (f === "stone" || f === "tar") { g.strokeStyle = "rgba(0,0,0,.22)"; g.lineWidth = u * 0.35; g.stroke(p); }
    }
  }

  /* Everything about one map, in metres on the sheet: x to the right, z down the sheet, y up. */
  async function build(o) {
    const { art, M, svg, small, alive } = o, turn = (x, z) => { const [a, b] = Geo.rotate(x, z, art.rot); return [a, -b]; };
    const [b0, b1] = art.bounds.map((p) => turn(p[0], p[1])), box = { x: Math.min(b0[0], b1[0]), z: Math.min(b0[1], b1[1]), w: Math.abs(b0[0] - b1[0]), d: Math.abs(b0[1] - b1[1]) };
    const place = (p) => { const [x, z] = turn(p[0], p[p.length - 1]); return [x, p.length > 2 ? p[1] : 0, z]; };
    const all = [...M.pmc, ...M.start, ...M.scav, ...Object.values(M.boxes).flat(), ...((M.loose && M.loose.p) || []), ...M.guns.map((g) => g.p)].filter((p) => p && p.length === 3 && isFinite(p[1]));
    const spots = all.map((p) => Object.assign(place(p), { f: Geo.floorOf(art, p) })).filter((p) => p[0] > box.x - 20 && p[0] < box.x + box.w + 20 && p[2] > box.z - 20 && p[2] < box.z + box.d + 20);
    const site = (window.Sites || {})[o.slug] || {}, drawn = svg && [...svg.children].find((g) => g.id === art.base), base = drawn && site.draw ? drawn.cloneNode(true) : drawn, indoor = !art.blank && !(base && base.querySelector(".land"));
    const low = spots.filter((p) => p.f < 0), ground = low.length > 5 ? low : spots;

    // Where the drawing's own units land on the sheet.
    let sheet = null;
    if (svg) {
      const [s0, s1] = (art.svgBounds || art.bounds).map((p) => turn(p[0], p[1])), r = { x: Math.min(s0[0], s1[0]), z: Math.min(s0[1], s1[1]), w: Math.abs(s0[0] - s1[0]), d: Math.abs(s0[1] - s1[1]) };
      const [vx, vy, vw, vh] = svg.getAttribute("viewBox").split(/[ ,]+/).map(Number), k = Math.min(r.w / vw, r.d / vh);
      sheet = { r, k, x: r.x + (r.w - vw * k) / 2 - vx * k, z: r.z + (r.d - vh * k) / 2 - vy * k, vb: [vx, vy, vw, vh] };
    }
    // Ground the drawing stops short of, added underneath it.
    if (base && site.draw) for (const d of site.draw.slice().reverse()) { const e = document.createElementNS("http://www.w3.org/2000/svg", "path"); e.setAttribute("class", d.as); e.setAttribute("d", "M" + d.p.map((q) => { const [x, z] = turn(q[0], q[1]); return ((x - sheet.x) / sheet.k).toFixed(2) + " " + ((z - sheet.z) / sheet.k).toFixed(2); }).join("L") + "z"); base.prepend(e); }
    const of = (name) => (base ? [...base.querySelectorAll("path, circle, ellipse, rect, polygon")].filter((e) => { for (let n = e; n && n !== base; n = n.parentNode) if (n.classList && n.classList.contains(name)) return true; return false; }) : []);
    const outlines = (e) => rings(shape(e)).map((r) => Object.assign(r.map(([x, y]) => [x * sheet.k + sheet.x, y * sheet.k + sheet.z]), { closed: r.closed }));

    // Coarse yes/no pictures of the map: is this square water, road, forest?
    const cell = Math.max(2.2, Math.max(box.w, box.d) / 480), gx = Math.ceil(box.w / cell), gz = Math.ceil(box.d / cell), pad = canvas(gx, gz), pen = pad.getContext("2d", { willReadFrequently: true });
    const read = () => { const d = pen.getImageData(0, 0, gx, gz).data, m = new Uint8Array(gx * gz); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 100 ? 1 : 0; pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, gx, gz); return m; };
    const onPad = () => pen.setTransform(sheet.k / cell, 0, 0, sheet.k / cell, (sheet.x - box.x) / cell, (sheet.z - box.z) / cell);
    const mask = (names, line) => { if (sheet) { onPad(); for (const n of names) for (const e of of(n)) { const p = new Path2D(shape(e)); if (line) { pen.lineWidth = Math.max(line / sheet.k, cell * 1.05 / sheet.k); pen.stroke(p); } else pen.fill(p); } } return read(); };
    const hit = (m, x, z) => { const i = Math.floor((x - box.x) / cell), j = Math.floor((z - box.z) / cell); return i >= 0 && j >= 0 && i < gx && j < gz && !!m[j * gx + i]; };
    // Water, less whatever land is drawn on top of it.
    const kind = (e) => { for (let n = e; n && n.getAttribute; n = n.parentNode) { const c = n.getAttribute("class"); if (c) return c.split(" ")[0]; if (n === base) break; } return ""; };
    const wet = (p, col) => { let any = 0; if (base) for (const e of base.querySelectorAll("path, circle, ellipse, rect, polygon")) { const c = kind(e); if (c === "water") { any = 1; p.globalCompositeOperation = "source-over"; p.fillStyle = col; } else if (any && (c === "land" || c === "rock")) p.globalCompositeOperation = "destination-out"; else continue; p.fill(new Path2D(shape(e))); } p.globalCompositeOperation = "source-over"; };
    if (sheet) { onPad(); pen.save(); wet(pen, "#000"); pen.restore(); }
    const water = read(), green = site.scatter ? mask(["land"]) : null, rock = mask(["rock"]), housed = mask(["building", "structure"]), hard = mask(["tarmac", "cement"]), lanes = mask(["road_small", "road_medium", "road_large", "road_tarmac", "road_gravel"], 5), wood = mask(["trees", "wood"]);
    await rest(); if (!alive()) return null;

    const spans = (site.spans || []).map((q) => ({ a: turn(q.a[0], q.a[1]), b: turn(q.b[0], q.b[1]), w: q.w })), along = (q, x, z) => { const dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1], l = dx * dx + dz * dz, t = ((x - q.a[0]) * dx + (z - q.a[1]) * dz) / l; return [t, Math.abs((x - q.a[0]) * dz - (z - q.a[1]) * dx) / Math.sqrt(l)]; };
    // --- ground
    const flat = quant(ground.map((p) => p[1]), indoor ? 0.18 : 0.35), rough = indoor || ground.length < 12 ? null : relief(ground, box);
    const step = indoor ? Math.max(box.w, box.d) / 8 : Math.max(small ? 5 : 2.6, Math.max(box.w, box.d) / (small ? 200 : 380)), nx = Math.ceil(box.w / step) + 1, nz = Math.ceil(box.d / step) + 1, h = new Float32Array(nx * nz);
    const H = (x, z) => { const u = Math.max(0, Math.min(nx - 1.001, (x - box.x) / step)), v = Math.max(0, Math.min(nz - 1.001, (z - box.z) / step)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * nx + i; return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + nx] * (1 - a) + h[k + nx + 1] * a) * b; };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = rough ? rough.at(box.x + i * step, box.z + j * step) : flat;
    if (rough) {
      for (let t = 0; t < 2; t++) { const s = h.slice(); for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; h[k] = (s[k] * 4 + (s[k - 1] + s[k + 1] + s[k - nx] + s[k + nx]) * 2 + s[k - nx - 1] + s[k - nx + 1] + s[k + nx - 1] + s[k + nx + 1]) / 16; } }
      // Rocks swell up towards their middle; how far in you are decides how high.
      const deep = new Float32Array(gx * gz), crag = site.crag || 9, top = crag / cell;
      for (let k = 0; k < deep.length; k++) deep[k] = rock[k] ? top : 0;
      for (let j = 1; j < gz; j++) for (let i = 1; i < gx; i++) { const k = j * gx + i; deep[k] = Math.min(deep[k], deep[k - 1] + 1, deep[k - gx] + 1); }
      for (let j = gz - 2; j >= 0; j--) for (let i = gx - 2; i >= 0; i--) { const k = j * gx + i; deep[k] = Math.min(deep[k], deep[k + 1] + 1, deep[k + gx] + 1); }
      // Each stretch of water lies flat, just under its lowest bank.
      const pool = new Int32Array(gx * gz), level = [0], falls = new Set(); let n = 0;
      for (let k = 0; k < pool.length; k++) if (water[k] && !pool[k]) {
        const id = ++n, stack = [k], bank = []; pool[k] = id;
        while (stack.length) { const c = stack.pop(), i = c % gx, j = (c / gx) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = i + a, q = j + b, m = q * gx + p; if (p < 0 || q < 0 || p >= gx || q >= gz) continue; if (water[m]) { if (!pool[m]) { pool[m] = id; stack.push(m); } } else bank.push(H(box.x + p * cell, box.z + q * cell)); } }
        level[id] = quant(bank, 0.12) - 0.9; if (quant(bank, 0.92) - quant(bank, 0.08) > 6) falls.add(id);
      }
      // A stream that comes down a hill follows its banks; the lake or sea it runs into stays flat.
      const river = new Float32Array(gx * gz).fill(NaN);
      if (falls.size) {
        const far = (seed) => { const d = new Float32Array(gx * gz); for (let k = 0; k < d.length; k++) d[k] = seed(k) ? 0 : 1e6; for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) { const k = j * gx + i; if (i) d[k] = Math.min(d[k], d[k - 1] + 1); if (j) d[k] = Math.min(d[k], d[k - gx] + 1); } for (let j = gz - 1; j >= 0; j--) for (let i = gx - 1; i >= 0; i--) { const k = j * gx + i; if (i < gx - 1) d[k] = Math.min(d[k], d[k + 1] + 1); if (j < gz - 1) d[k] = Math.min(d[k], d[k + gx] + 1); } return d; };
        const shore = far((k) => !water[k]), wide = 20 / cell, open = far((k) => water[k] && shore[k] >= wide), run = [];
        for (let k = 0; k < river.length; k++) if (falls.has(pool[k])) { if (open[k] <= wide * 1.3) river[k] = level[pool[k]]; else { const x = box.x + (k % gx) * cell, z = box.z + ((k / gx) | 0) * cell; let low = Infinity; for (const [a, b] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]]) low = Math.min(low, H(x + a, z + b)); river[k] = Math.max(level[pool[k]], low - 1.2); run.push(k); } }
        for (let t = 0; t < 30; t++) for (const k of t % 2 ? run : run.slice().reverse()) { let s = river[k] * 2, w = 2; for (const q of [k - 1, k + 1, k - gx, k + gx]) if (river[q] === river[q] && river[q] !== undefined) { s += river[q]; w++; } river[k] = s / w; }
      }
      const raw = h.slice();
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = Math.min(gx - 1, Math.floor(i * step / cell)), z = Math.min(gz - 1, Math.floor(j * step / cell)), c = z * gx + x, k = j * nx + i;
        if (pool[c]) h[k] = river[c] === river[c] ? river[c] : level[pool[c]]; else if (deep[c]) h[k] = raw[k] + Math.pow(deep[c] * cell, 0.8) * (crag > 30 ? 0.72 + 0.28 * Math.sin(i * 0.31 + Math.sin(j * 0.23) * 2) * Math.sin(j * 0.37 + Math.sin(i * 0.19) * 2) + 0.12 * Math.sin(i * 1.7 + j * 2.9) : 0.55 + 0.5 * Math.abs(Math.sin(i * 1.7 + j * 2.9)));
      }
      // Knolls that the drawing doesn't show but the loot and switches on top of them do.
      for (const q of site.hill || []) { const [x, z] = turn(q.at[0], q.at[1]), R = q.r * 2.1; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const d = Math.hypot(box.x + i * step - x, box.z + j * step - z); if (d < R) { const k = j * nx + i, t = Math.max(0, Math.min(1, (R - d) / (R - q.r))), e = t * t * (3 - 2 * t); h[k] = Math.max(h[k], h[k] * (1 - e) + q.y * e); } } }
    }
    // Banks slope down into the water; quays and roads keep their edge.
    if (rough) {
      const n = nx * nz, D = new Float32Array(n).fill(1e9), Y = new Float32Array(n), cellOf = (i, j) => Math.min(gz - 1, Math.floor(j * step / cell)) * gx + Math.min(gx - 1, Math.floor(i * step / cell));
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (water[cellOf(i, j)]) { D[j * nx + i] = 0; Y[j * nx + i] = h[j * nx + i]; }
      const pull = (k, q, d) => { if (D[q] + d < D[k]) { D[k] = D[q] + d; Y[k] = Y[q]; } }, dg = step * 1.414;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (i) pull(k, k - 1, step); if (j) { pull(k, k - nx, step); if (i) pull(k, k - nx - 1, dg); if (i < nx - 1) pull(k, k - nx + 1, dg); } }
      for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (i < nx - 1) pull(k, k + 1, step); if (j < nz - 1) { pull(k, k + nx, step); if (i < nx - 1) pull(k, k + nx + 1, dg); if (i) pull(k, k + nx - 1, dg); } }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, c = cellOf(i, j); if (D[k] > 0 && D[k] < 60 && !hard[c] && !lanes[c] && !housed[c]) h[k] = Math.min(h[k], Y[k] + (rock[c] ? 1.5 : 0.5) + (D[k] - step * 0.5) * (rock[c] ? 1.15 : 0.6)); }
    }
    // A bridge you can stand on: the road carries on level from bank to bank.
    if (rough) for (const q of spans) { const ya = H(q.a[0], q.a[1]), yb = H(q.b[0], q.b[1]); q.y = [ya, yb]; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const [t, d] = along(q, box.x + i * step, box.z + j * step); if (t >= 0 && t <= 1 && d < q.w / 2 - step * 0.9) h[j * nx + i] = ya + (yb - ya) * t; } }
    await rest(); if (!alive()) return null;

    // --- buildings: how tall comes from the highest thing known to be inside
    const city = /streets|ground-zero/.test(o.slug), houses = [];
    const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
    for (const e of [...of("building"), ...of("structure"), ...(indoor ? of("wall") : [])].filter((x, i, a) => a.indexOf(x) === i)) {
      const mast = /powerline/i.test((e.closest("g[id]") || {}).id || ""), rs = outlines(e).map(tidy).filter(Boolean).filter((r) => Math.abs(area(r)) > (indoor ? 0.15 : 1.5));
      const inOthers = rs.map((r) => rs.filter((q) => q !== r && Math.abs(area(q)) > Math.abs(area(r)) && within(q, r[0][0], r[0][1])).length);
      rs.forEach((r, i) => {
        if (inOthers[i] % 2) return;
        const holes = rs.filter((q, j) => inOthers[j] === inOthers[i] + 1 && within(r, q[0][0], q[0][1])), xs = r.map((p) => p[0]), zs = r.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), size = Math.abs(area(r)) - holes.reduce((s, q) => s + Math.abs(area(q)), 0);
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; if (cx < box.x || cz < box.z || cx > box.x + box.w || cz > box.z + box.d) return;
        const foot = r.map((p) => H(p[0], p[1])).concat(H(cx, cz)), low = quant(foot, 0.2);
        const inn = indoor ? [] : spots.filter((p) => p[0] > x0 && p[0] < x1 && p[2] > z0 && p[2] < z1 && within(r, p[0], p[2]) && p[1] > low - 2), tops = inn.map((p) => p[1]);
        const guess = mast ? 21 : city ? (size < 60 ? 3.5 : size < 260 ? 8 : 13 + hash(cx, cz) * 10) : size < 30 ? 2.7 : size < 120 ? 3.4 : size < 500 ? 5 : size < 2200 ? 7 : 9;
        let tall = indoor ? 2.5 : tops.length ? Math.max(3.3, quant(tops, 0.985) - low + 2.7) : guess;
        if (city && size > 260) tall = Math.max(tall, guess);
        const upper = [];
        art.floors.forEach((f, k) => (f.ext || []).forEach((x) => { if (!x.bounds || Geo.floorRank(f, k) < 0) return; for (const [a, b] of x.bounds) { const p = turn(a[0], a[1]), q = turn(b[0], b[1]); if (cx > Math.min(p[0], q[0]) - 3 && cx < Math.max(p[0], q[0]) + 3 && cz > Math.min(p[1], q[1]) - 3 && cz < Math.max(p[1], q[1]) + 3 && x.height[0] > low - 1 && x.height[0] < low + 45) { upper.push([k, x.height[0]]); if (!indoor) tall = Math.max(tall, x.height[0] - low + 3); } } }));
        houses.push({ r, holes, base: low, tall: Math.min(tall, 60), cx, cz, reach: Math.hypot(x1 - x0, z1 - z0) / 2, size, open: tops.length > 0, floors: upper.length || (tops.length > 3 && tops.filter((y) => y > low + 2.6).length > 2) || (city && size > 60) ? 1 : 0, mast, upper, tone: hash(cz, cx) });
      });
    }
    const fences = indoor ? [] : of("fence").flatMap(outlines).filter((r) => r.length > 1);
    await rest(); if (!alive()) return null;

    // --- what's painted on the ground
    const most = small ? 1536 : 2560, k = Math.min(most / Math.max(box.w, box.d), 30), skin = canvas(box.w * k, box.d * k), g = skin.getContext("2d");
    const usePhoto = art.tiles && (o.look !== "drawing" || !svg);
    if (!indoor) { g.fillStyle = art.blank ? "#2f3529" : usePhoto ? "#55534b" : "#262b1f"; g.fillRect(0, 0, skin.width, skin.height); }
    let light = 1, got = 0;
    if (usePhoto) {
      const z = Math.max(art.minZoom > 2 ? 2 : 0, Math.min(art.maxZoom, Math.ceil(Math.log2(k / lens(art).s) - 0.15)));
      got = await photo(art, art.tiles, box, skin, z);
      if (!alive()) return null;
      const wash = site.wash; if (wash) { g.save(); g.globalCompositeOperation = "multiply"; g.fillStyle = wash; g.fillRect(0, 0, skin.width, skin.height); g.restore(); } // some photos are blown out
      const t = canvas(64, 64), q = t.getContext("2d", { willReadFrequently: true }); q.drawImage(skin, 0, 0, 64, 64);
      const d = q.getImageData(0, 0, 64, 64).data, on = []; for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255; if (d[i + 3] > 200 && y > 0.04) on.push(y); }
      light = Math.max(0.9, Math.min(3, 0.44 / (on.reduce((a, b) => a + b, 0) / (on.length || 1) || 0.2)));
    }
    if (svg && base && !indoor && (!usePhoto || !got)) { g.setTransform(sheet.k * k, 0, 0, sheet.k * k, (sheet.x - box.x) * k, (sheet.z - box.z) * k); g.save(); const edge = svg.querySelector(".ground"); if (edge) g.clip(new Path2D(edge.getAttribute("d"))); g.fillStyle = "#4b5138"; g.fillRect(-1e5, -1e5, 2e5, 2e5); paint(g, base, { s: sheet.k, rock: site.rock }); g.restore(); g.setTransform(1, 0, 0, 1, 0, 0); } else if (svg && (!usePhoto || !got)) { const i = await o.drawing(-1, sheet.r, sheet.r.w * k, sheet.r.d * k); if (i) g.drawImage(i, (sheet.r.x - box.x) * k, (sheet.r.z - box.z) * k, sheet.r.w * k, sheet.r.d * k); }
    if (!alive()) return null;
    if (svg && !indoor && (!usePhoto || !got)) { // wide soft patches of light and dark, so the ground doesn't look tiled
      const n = canvas(48, 48), q = n.getContext("2d"), d = q.createImageData(48, 48); for (let i = 0; i < 48 * 48; i++) { const v = Math.sin(i * 12.9898 + (i % 48) * 78.233) * 43758.5453; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = 255 * (v - Math.floor(v)); d.data[i * 4 + 3] = 255; } q.putImageData(d, 0, 0);
      g.save(); g.imageSmoothingQuality = "high"; g.globalCompositeOperation = "soft-light"; for (const [w, a, t] of [[1100, 0.4, 0.3], [430, 0.3, 1.1], [160, 0.24, 2]]) { g.globalAlpha = a; g.setTransform(1, 0, 0, 1, skin.width / 2, skin.height / 2); g.rotate(t); const z = w * k, R = Math.hypot(skin.width, skin.height) / 2; for (let x = -Math.ceil(R / z); x < R / z; x++) for (let y = -Math.ceil(R / z); y < R / z; y++) g.drawImage(n, x * z, y * z, z + 1, z + 1); } g.restore();
    }
    // Paint on the roads: lane lines, and the bars of a crossing where bars is set.
    if (!indoor && (!usePhoto || !got)) for (const q of site.lines || []) { const p = q.p.map((v) => { const [x, z] = turn(v[0], v[1]); return [(x - box.x) * k, (z - box.z) * k]; }); g.save(); g.strokeStyle = q.c || "rgba(222,216,196,.62)"; g.lineWidth = (q.w || 0.3) * k; if (q.dash) g.setLineDash(q.dash.map((v) => v * k)); g.beginPath(); p.forEach((v, i) => g[i ? "lineTo" : "moveTo"](v[0], v[1])); g.stroke(); g.restore(); }
    const plain = !usePhoto || !got, walls = indoor ? edges(skin, box) : [];
    if (site.cut) { g.save(); g.globalCompositeOperation = "destination-in"; g.fillStyle = "#000"; g.beginPath(); site.cut.forEach((v, i) => { const [x, z] = turn(v[0], v[1]); g[i ? "lineTo" : "moveTo"]((x - box.x) * k, (z - box.z) * k); }); g.closePath(); g.fill(); g.restore(); }
    // Trees: read off the photo, or scattered through the drawn woods where there's no photo.
    let trees = [];
    const dry = (x, z) => !hit(housed, x, z) && !hit(water, x, z) && !hit(hard, x, z) && !hit(lanes, x, z);
    if (!indoor && !plain) trees = treetops(skin, box, dry, small ? 2500 : 9000);
    else if (green) { const gap = site.gap || 9, cl = (x, z) => 0.5 + 0.5 * Math.sin(x * 0.021 + Math.sin(z * 0.013) * 2.4) * Math.sin(z * 0.027 + Math.sin(x * 0.017) * 2); for (let z = box.z; z < box.z + box.d; z += gap) for (let x = box.x; x < box.x + box.w; x += gap) { const a = x + hash(x, z) * gap, b = z + hash(z, x) * gap; if (hash(a, b) < site.scatter * (0.35 + 1.3 * cl(a, b)) * (hit(rock, a, b) ? 0.75 : 1) && hit(green, a, b) && dry(a, b) && dry(a + 2, b) && dry(a - 2, b) && dry(a, b + 2) && dry(a, b - 2)) trees.push([a, b, 1, 74, 92, 52]); } }
    else if (!indoor && svg) for (let z = box.z; z < box.z + box.d; z += 7) for (let x = box.x; x < box.x + box.w; x += 7) { const a = x + hash(x, z) * 6, b = z + hash(z, x) * 6; if (hit(wood, a, b) && dry(a, b)) trees.push([a, b, 1, 74, 92, 52]); }
    if (sheet && !indoor) {
      g.setTransform(sheet.k * k, 0, 0, sheet.k * k, (sheet.x - box.x) * k, (sheet.z - box.z) * k);
      g.strokeStyle = "rgba(0,0,0,.4)"; g.lineWidth = 1.6 / sheet.k; g.filter = `blur(${Math.max(1, k * 0.8)}px)`; of("building").forEach((e) => g.stroke(new Path2D(shape(e)))); g.filter = "none"; // buildings settle into the ground
      const lim = svg.querySelector(".beyond"); if (lim) { g.fillStyle = "rgba(9,11,7,.34)"; g.fill(new Path2D(lim.getAttribute("d")), "evenodd"); }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    await rest(); if (!alive()) return null;

    // What the ground is, for the light to play on: red is water, green is rock, blue is anything paved.
    const kinds = canvas(small ? 512 : 1536, (small ? 512 : 1536) * box.d / box.w), kg = kinds.getContext("2d"); kg.fillStyle = "#000"; kg.fillRect(0, 0, kinds.width, kinds.height);
    if (sheet && !indoor) {
      const q = kinds.width / box.w; kg.setTransform(sheet.k * q, 0, 0, sheet.k * q, (sheet.x - box.x) * q, (sheet.z - box.z) * q); kg.filter = "blur(1px)";
      kg.save(); wet(kg, "#f00"); kg.restore(); for (const [names, col, line] of [[["rock"], "#0f0"], [["tarmac", "cement"], "#00f"], [["road_small", "road_medium", "road_large", "road_tarmac"], "#00f", 6]]) for (const n of names) for (const e of of(n)) { const d = new Path2D(shape(e)); if (line) { kg.strokeStyle = col; kg.lineWidth = line / sheet.k; kg.stroke(d); } else { kg.fillStyle = col; kg.fill(d); } }
      kg.filter = "none"; kg.setTransform(q, 0, 0, q, -box.x * q, -box.z * q);
      for (const s of spans) { kg.strokeStyle = "#00f"; kg.lineWidth = s.w; kg.beginPath(); kg.moveTo(s.a[0], s.a[1]); kg.lineTo(s.b[0], s.b[1]); kg.stroke(); }
      kg.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Boulders, spread through whatever is drawn as rock and coloured from the photo.
    const inside = (x, z) => { let n = 0; for (const d of [5, 11, 19, 30]) { if (![[d, 0], [-d, 0], [0, d], [0, -d]].every(([a, b]) => hit(rock, x + a, z + b))) break; n++; } return n; };
    const stones = [];
    if (sheet && !indoor) {
      const t = canvas(512, 512 * box.d / box.w), tg = t.getContext("2d", { willReadFrequently: true }); tg.drawImage(skin, 0, 0, t.width, t.height); const px = tg.getImageData(0, 0, t.width, t.height).data, col = (x, z) => { const i = (Math.min(t.height - 1, Math.max(0, Math.floor((z - box.z) / box.d * t.height))) * t.width + Math.min(t.width - 1, Math.max(0, Math.floor((x - box.x) / box.w * t.width)))) * 4, m = (px[i] + px[i + 1] + px[i + 2]) / 3, f = plain ? 1 : 1 / light, w = site.rock ? 1 : plain ? 0.3 : 0.55; return [0, 1, 2].map((j) => (px[i + j] * w + m * (1 - w)) * 0.8 + [27, 24, 20][j] * f); };
      const most2 = small ? 900 : 4200, all2 = of("rock").flatMap(outlines).filter((r) => r.length > 2 && Math.abs(area(r)) > 2), total = all2.reduce((a, r) => a + Math.abs(area(r)), 0), per = Math.max(11, total / most2);
      for (const r of all2) { const A = Math.abs(area(r)), xs = r.map((p) => p[0]), zs = r.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), n = Math.max(1, Math.round(A / per)), big = Math.min(per > 20 ? 7.5 : 5.2, Math.sqrt(A) * 0.42); for (let i = 0, got2 = 0; i < n * 6 && got2 < n; i++) { const a = hash(x0 + i * 1.37, z0), b = hash(z0 + i * 2.11, x1), x = n === 1 ? (x0 + x1) / 2 : x0 + (x1 - x0) * a, z = n === 1 ? (z0 + z1) / 2 : z0 + (z1 - z0) * b; if ((n > 1 && !within(r, x, z)) || hit(housed, x, z) || hit(lanes, x, z) || x < box.x || z < box.z || x > box.x + box.w || z > box.z + box.d) continue; got2++; const deep = per > 20 && n > 1 ? inside(x, z) : 0; if (deep && hash(a * 13, b * 29) < deep * 0.16) continue; stones.push([x, z, Math.max(0.7, big * (0.4 + 0.6 * hash(a * 31, b * 17)) * (1 + deep * 0.24)), ...col(x, z)]); } }
    }

    // --- how hard each square is to walk through, for laying the route on the ground
    let walk = null;
    if (!indoor && svg) {
      const fence = mask(["fence"], 0.6);
      const lim = svg.querySelector(".beyond"); let out = new Uint8Array(gx * gz);
      if (lim) { onPad(); pen.fill(new Path2D(lim.getAttribute("d")), "evenodd"); out = read(); }
      for (const z of M.hazards) if (z.o) { pen.beginPath(); z.o.forEach((p, i) => { const [x, y] = turn(p[0], p[p.length - 1]); pen[i ? "lineTo" : "moveTo"]((x - box.x) / cell, (y - box.z) / cell); }); pen.closePath(); pen.fill(); }
      const halls = houses.filter((s) => s.open && !city && s.size > 9000); // a shopping centre is somewhere you walk through
      const bad = read(); for (const s of halls) { pen.beginPath(); s.r.forEach((p, i) => pen[i ? "lineTo" : "moveTo"]((p[0] - box.x) / cell, (p[1] - box.z) / cell)); pen.closePath(); pen.fill(); }
      const hall = read(), cost = new Float32Array(gx * gz);
      for (let i = 0; i < cost.length; i++) cost[i] = bad[i] ? 90 : hall[i] ? 1.3 : housed[i] ? 14 : lanes[i] ? 0.8 : water[i] ? 26 : out[i] ? 30 : fence[i] ? 12 : rock[i] ? 4 : hard[i] ? 0.9 : wood[i] ? 1.25 : 1.05;
      walk = { cost, nx: gx, nz: gz, cell, x: box.x, z: box.z };
    }
    // Storeys you can pick: where each one's floor lies and which part of the sheet it covers.
    const storeys = art.floors.map((f, i) => (f.ext || []).flatMap((x) => (x.bounds || [null]).map((b) => {
      const p = b && turn(b[0][0], b[0][1]), q = b && turn(b[1][0], b[1][1]), r = b ? { x: Math.min(p[0], q[0]) - 1.5, z: Math.min(p[1], q[1]) - 1.5, w: Math.abs(p[0] - q[0]) + 3, d: Math.abs(p[1] - q[1]) + 3 } : box;
      const ys = spots.filter((s) => s.f === i && s[1] >= x.height[0] && s[1] <= x.height[1] && s[0] > r.x && s[0] < r.x + r.w && s[2] > r.z && s[2] < r.z + r.d).map((s) => s[1]);
      return { r, all: !b, y: ys.length > 2 ? quant(ys, 0.15) : x.height[0] > -500 ? x.height[0] : x.height[1] - 3 };
    })));
    return { box, turn, place, H, h, nx, nz, step, houses, fences, walls, trees, stones, kinds, skin, light, plain, indoor, flat, walk, storeys, sheet, spans, blank: !!art.blank, inside: !!usePhoto && !site.closed };
  }

  // --- a walking line between two spots: round buildings, fences, water and minefields, along roads where it can
  function way(w, a, b) {
    const N = w.nx * w.nz, cell = (p) => Math.max(0, Math.min(w.nz - 1, Math.floor((p[1] - w.z) / w.cell))) * w.nx + Math.max(0, Math.min(w.nx - 1, Math.floor((p[0] - w.x) / w.cell))), s = cell(a), e = cell(b);
    if (s === e) return [a, b];
    const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), shut = new Uint8Array(N), ex = e % w.nx, ez = (e / w.nx) | 0, heap = [], key = [];
    const est = (k) => { const x = Math.abs((k % w.nx) - ex), z = Math.abs(((k / w.nx) | 0) - ez); return 0.8 * (Math.max(x, z) + 0.414 * Math.min(x, z)); };
    const push = (k, f) => { let i = heap.length; heap.push(k); key.push(f); while (i) { const p = (i - 1) >> 1; if (key[p] <= f) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = k; key[i] = f; };
    const pop = () => { const r = heap[0], k = heap.pop(), f = key.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && key[c + 1] < key[c]) c++; if (key[c] >= f) break; heap[i] = heap[c]; key[i] = key[c]; i = c; } heap[i] = k; key[i] = f; } return r; };
    g[s] = 0; push(s, est(s));
    while (heap.length) {
      const k = pop(); if (shut[k]) continue; shut[k] = 1; if (k === e) break;
      const x = k % w.nx, z = (k / w.nx) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const p = x + dx, q = z + dz; if ((!dx && !dz) || p < 0 || q < 0 || p >= w.nx || q >= w.nz) continue;
        const m = q * w.nx + p; if (shut[m]) continue;
        const f = g[k] + (dx && dz ? 1.414 : 1) * (w.cost[k] + w.cost[m]) / 2; if (f < g[m]) { g[m] = f; from[m] = k; push(m, f + est(m)); }
      }
    }
    if (from[e] < 0) return [a, b];
    const cells = []; for (let k = e; k !== -1; k = from[k]) cells.push(k); cells.reverse();
    const at = (k) => [w.x + ((k % w.nx) + 0.5) * w.cell, w.z + (((k / w.nx) | 0) + 0.5) * w.cell];
    // Pull the staircase of squares tight wherever a straight line is no worse.
    const line = (i, j) => { const p = at(cells[i]), q = at(cells[j]), d = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.ceil(d / (w.cell * 0.6)); let c = 0; for (let t = 0; t <= n; t++) c += w.cost[cell([p[0] + (q[0] - p[0]) * t / n, p[1] + (q[1] - p[1]) * t / n])]; return (c / (n + 1)) * d / w.cell; };
    const out = [a]; let i = 0;
    while (i < cells.length - 1) { let j = i + 1; for (let hop = Math.min(cells.length - 1 - i, 64); hop > 1; hop = Math.floor(hop * 0.7)) if (line(i, i + hop) <= (g[cells[i + hop]] - g[cells[i]]) * 1.04 + 0.15) { j = i + hop; break; } if (j < cells.length - 1) out.push(at(cells[j])); i = j; }
    out.push(b);
    let r = out; // round the corners off
    for (let t = 0; t < 2; t++) { const n = [r[0]]; for (let q = 0; q < r.length - 1; q++) { const p = r[q], v = r[q + 1]; if (q) n.push([p[0] * 0.78 + v[0] * 0.22, p[1] * 0.78 + v[1] * 0.22]); if (q < r.length - 2) n.push([p[0] * 0.22 + v[0] * 0.78, p[1] * 0.22 + v[1] * 0.78]); } n.push(r[r.length - 1]); r = n; }
    return r;
  }

  window.Land = { build, way, roof, area, grain, photo, edges, within, lens, canvas, image, rings, pathOf: shape };
})();

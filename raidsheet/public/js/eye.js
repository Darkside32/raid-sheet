/* Finds the items in a stash picture. The name printed on each item says what it could be, and the item's own
   picture settles which one it is. Everything happens on this PC. */
(function () {
  "use strict";
  const U = 32; // pictures are compared at this many pixels to a stash square
  const mid = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

  // --- names, with the letters a text reader mixes up folded together
  const FOLD = { o: "0", q: "0", "ø": "0", l: "1", i: "1", "|": "1", "!": "1", s: "5", b: "8", g: "6", z: "2" };
  const fold = (s) => s.normalize("NFD").toLowerCase().replace(/[oqøli|!sbgz]/g, (c) => FOLD[c]).replace(/[^a-z0-9\u0400-\u04ff]/g, "");
  function apart(a, b, most) { // edit distance, giving up past "most"
    if (Math.abs(a.length - b.length) > most) return most + 1;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) { next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (next[j] < low) low = next[j]; }
      if (low > most) return most + 1;
      row = next;
    }
    return row[b.length];
  }
  let book = { from: null, names: new Map() };
  function names(items) {
    if (book.from === items) return book.names;
    const m = new Map();
    items.forEach((it, n) => { const k = fold(it[2]); if (k) { if (!m.has(k)) m.set(k, []); m.get(k).push(n); } });
    book = { from: items, names: m };
    return m;
  }

  // --- how big a stash square is: names sit at the same place on every item, so the steps between them are whole
  // squares. Steps are used, not positions, because a rig or an open case has a grid of its own.
  function pitch(words, start) {
    let best = { p: start, z: 0 };
    const small = words.filter((w) => w.h < 40).slice(0, 260);
    for (let p = 30; p < 170; p *= 1.004) {
      const some = small.filter((w) => w.h > p * 0.1 && w.h < p * 0.23);
      if (some.length < 5) continue;
      let v = 0, n = 0;
      for (let i = 0; i < some.length; i++) for (let j = i + 1; j < some.length; j++) {
        const dx = some[i].x + some[i].w - some[j].x - some[j].w, dy = some[i].y - some[j].y;
        if (Math.abs(dx) > p * 5 || Math.abs(dy) > p * 5) continue;
        v += Math.cos((dx / p) * 2 * Math.PI) + Math.cos((dy / p) * 2 * Math.PI); n++;
      }
      if (n && v / Math.sqrt(n) > best.z) best = { p, z: v / Math.sqrt(n) };
    }
    return best.p;
  }
  function sharpen(words, p) { // the same thing by least squares, trusting longer steps as the fit gets better
    for (const far of [3, 6, 12, 20]) {
      let top = 0, low = 0;
      for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) for (const d of [Math.abs(words[i].x + words[i].w - words[j].x - words[j].w), Math.abs(words[i].y - words[j].y)]) {
        const n = Math.round(d / p);
        if (n && n <= far && Math.abs(d - n * p) < p * 0.06) { top += n * d; low += n * n; }
      }
      if (low) p = top / low;
    }
    return p;
  }

  // --- pictures
  function pixels(img, w, h) {
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
    return x.getImageData(0, 0, c.width, c.height);
  }
  const icons = new Map();
  function icon(id, w, h, turn) {
    const key = `${id}/${w}/${h}/${turn || 0}`;
    if (!icons.has(key)) icons.set(key, (async () => {
      const r = await fetch(`/a/${id}-grid-image.webp`);
      if (!r.ok) return null;
      const img = await createImageBitmap(await r.blob());
      if (!turn) return pixels(img, w * U, h * U);
      const c = document.createElement("canvas"); c.width = w * U; c.height = h * U;
      const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 2); x.drawImage(img, -h * U / 2, -w * U / 2, h * U, w * U);
      return pixels(c, c.width, c.height);
    })().catch(() => null));
    return icons.get(key);
  }
  // How alike a spot in the picture and an item's own picture are, 1 being the same. The bottom right is left out:
  // the game writes counts and marks there. A turned item also loses its name strip, which the game keeps upright.
  function alike(pic, ic, x0, y0, step, turned) {
    const W = ic.width, H = ic.height, a = ic.data, b = pic.data;
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = turned ? 9 : 1; y < H - 1; y += step) {
      const py = y0 + y; if (py < 0 || py >= pic.height) return -1;
      for (let x = 1; x < W - 1; x += step) {
        if (y > H - 10 && x > W - 24) break;
        if (turned && x > W - 10 && y > H - 10) break;
        const px = x0 + x; if (px < 0 || px >= pic.width) return -1;
        const i = (y * W + x) * 4, j = (py * pic.width + px) * 4;
        for (let c = 0; c < 3; c++) { const u = a[i + c], v = b[j + c]; sa += u; sb += v; saa += u * u; sbb += v * v; sab += u * v; }
        n += 3;
      }
    }
    const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
    return va < 1 || vb < 1 ? 0 : (sab - (sa * sb) / n) / Math.sqrt(va * vb);
  }
  function match(pic, ic, x, y, reach, turned) {
    let best = { s: -1, x, y };
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) { const s = alike(pic, ic, x + dx, y + dy, 2, turned); if (s > best.s) best = { s, x: x + dx, y: y + dy }; }
    if (best.s > 0.3) best.s = alike(pic, ic, best.x, best.y, 1, turned);
    return best;
  }

  // Only the lettering from a strip of the picture, black on white. The game outlines its text in black, so letters
  // are the bright shapes with dark all round them. x and w say where the lettering starts and how wide it is.
  function letters(img, s, big) {
    const c = document.createElement("canvas"); c.width = Math.round(s.w * big); c.height = Math.round(s.h * big);
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(img, s.x, s.y, s.w, s.h, 0, 0, c.width, c.height);
    const im = g.getImageData(0, 0, c.width, c.height), d = im.data, W = c.width, H = c.height, lum = new Uint8Array(W * H), seen = new Uint8Array(W * H), keep = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) lum[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
    const ring = 6; let lo = W, hi = -1;
    for (let i = 0; i < W * H; i++) {
      if (seen[i] || lum[i] <= 105) continue;
      const px = [i]; seen[i] = 1; let y0 = H, y1 = 0, x0 = W, x1 = 0;
      for (let k = 0; k < px.length; k++) {
        const q = px[k], x = q % W, y = (q / W) | 0;
        if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x;
        for (const n of [x ? q - 1 : -1, x < W - 1 ? q + 1 : -1, y ? q - W : -1, y < H - 1 ? q + W : -1]) if (n >= 0 && !seen[n] && lum[n] > 105) { seen[n] = 1; px.push(n); }
      }
      if (px.length < 40 || y1 - y0 > H * 0.86 || y1 - y0 < 3) continue;
      const mine = new Set(px), edge = [];
      for (const q of px) { const x = q % W, y = (q / W) | 0; for (const [nx, ny] of [[x + ring, y], [x - ring, y], [x, y + ring], [x, y - ring]]) if (nx >= 0 && nx < W && ny >= 0 && ny < H && !mine.has(ny * W + nx)) edge.push(lum[ny * W + nx]); }
      if (edge.length && mid(edge) < 70) { for (const q of px) keep[q] = 1; if (x0 < lo) lo = x0; if (x1 > hi) hi = x1; }
    }
    for (let i = 0; i < W * H; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = keep[i] ? 0 : 255; d[i * 4 + 3] = 255; }
    return hi < lo ? { img: im, x: 0, w: 0 } : { img: im, x: lo, w: hi - lo + 1 };
  }
  // Every way an item can be drawn: [picture, wide, high, quarter turn]
  function looks(it) {
    const out = [[it[0], it[3], it[4], 0]];
    if (it[9]) out.unshift([it[9][0], it[9][1], it[9][2], 0]);
    if (out[0][1] !== out[0][2]) for (const t of [1, 3]) out.push([out[0][0], out[0][2], out[0][1], t]);
    return out;
  }

  // ocr(canvas) gives back the words in a picture and where they are: [text, x, y, wide, high]
  // known: what's already worked out, the words in the picture and the size of a square, and which items to favour
  // when several share a name, like the magazines for the gun you carry.
  async function read(img, items, ocr, known = {}) {
    const k = Math.max(1, Math.min(3, 3300 / img.height, 9600 / img.width));
    const c0 = document.createElement("canvas"); c0.width = Math.round(img.width * k); c0.height = Math.round(img.height * k);
    const x0 = c0.getContext("2d"); x0.imageSmoothingQuality = "high"; x0.drawImage(img, 0, 0, c0.width, c0.height);
    const got = known.words || (await ocr(c0)).map(([t, x, y, w, h]) => ({ t, x: x / k, y: y / k, w: w / k, h: h / k }));
    let p = known.p || pitch(got, (63 * img.height) / 1080), f, pic, words, kept;
    const all = names(items);

    // A name can be several words, and the next item's name can start right after it, so try each length.
    function sayings(w, among) {
      const out = [w.t]; let at = w, text = w.t;
      for (let n = 0; n < 5; n++) {
        const b = among.filter((o) => o !== at && Math.abs(o.y + o.h / 2 - at.y - at.h / 2) < p * 0.07 && o.x < at.x && at.x - o.x - o.w < p * 0.16 && at.x - o.x - o.w > -p * 0.08).sort((a, c) => c.x - a.x)[0];
        if (!b) break;
        text = b.t + " " + text; out.push(text); at = b;
      }
      return { texts: out };
    }
    function could(texts) {
      const said = [...new Set(texts.map(fold).filter(Boolean))], hits = new Map();
      for (const s of said) {
        if (all.has(s)) hits.set(s, 1);
        const most = Math.max(1, Math.floor(s.length * 0.4));
        if (s.length > 1) for (const n of all.keys()) { const d = apart(s, n, most); if (d && d <= most) { const v = 1 - d / Math.max(s.length, n.length); if (v >= 0.5 && v > (hits.get(n) || 0)) hits.set(n, v); } else if (s.length > 3 && n.length > s.length && (n.startsWith(s) || n.endsWith(s)) && !hits.has(n)) hits.set(n, 0.71); } // long names get cut off on small items
      }
      return [...hits].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
    }
    const lean = known.lean || new Set(), rank = (m) => m.s + m.v * 0.15 + (lean.has(m.i) ? 0.25 : 0);
    async function settle(list, right, top, reach) {
      const tries = list.flatMap(([n, v]) => all.get(n).flatMap((i) => looks(items[i]).map((l) => ({ i, v, l }))));
      const res = await Promise.all(tries.map(async (t) => {
        const [id, wd, hi, turn] = t.l, ic = await icon(id, wd, hi, turn);
        if (!ic) return null;
        const m = match(pic, ic, Math.round((right - wd * p) * f), Math.round(top * f), reach, !!turn);
        return { i: t.i, v: t.v, s: m.s - (turn ? 0.03 : 0), x: m.x / f, y: m.y / f, w: wd, h: hi, turn, l: t.l };
      }));
      return res.filter(Boolean).sort((a, b) => rank(b) - rank(a));
    }
    // texts run from the last word on its own to the longest reading. "safe" must not win over "M. off. safe" on a key
    // that looks the same, so a name that leaves words over inside its own item counts for less.
    async function best(texts, right, top, reach, rest = []) {
      const list = could(texts), sure = list.filter((x) => x[1] === 1);
      const fair = (ms) => { for (const m of ms) if (rest.some((w) => w.x > m.x && /[a-z\d]{2}/i.test(w.t) && w.x + w.w < right - items[m.i][2].length * p * 0.075)) m.v -= 0.3; return ms; };
      let out = sure.length ? fair(await settle(sure, right, top, reach)) : [];
      out.sort((a, b) => rank(b) - rank(a));
      if (!out.length || out[0].s < 0.8 || out[0].v < 1) out = out.concat(fair(await settle(list.filter((x) => x[1] < 1).slice(0, 12), right, top, reach))).sort((a, b) => rank(b) - rank(a));
      // Some items share both name and picture, like the five keys called "Safe". Say so rather than guess.
      const lead = out[0];
      if (lead) lead.same = [...new Set(out.filter((m) => m.i !== lead.i && m.v === lead.v && m.w === lead.w && m.h === lead.h && lead.s - m.s < 0.012).map((m) => m.i))];
      if (lead && lead.same.length) { const [i, ...rest] = lead.same.concat(lead.i).sort((a, b) => a - b); lead.i = i; lead.same = rest; } // the same pick every time
      return out.slice(0, 3);
    }
    const over = (a, b) => Math.min(a.x + a.w * p, b.x + b.w * p) - Math.max(a.x, b.x) > p * 0.3 && Math.min(a.y + a.h * p, b.y + b.h * p) - Math.max(a.y, b.y) > p * 0.3;
    // A name read letter for letter, that only one item has, needs less from the picture.
    const good = (m) => m.s > (lean.has(m.i) ? 0.45 : m.v >= 1 && all.get(fold(items[m.i][2])).length === 1 ? 0.55 : m.v > 0.7 ? 0.7 : 0.8);
    const take = (list) => list.filter(good).sort((a, b) => rank(b) - rank(a)).forEach((m) => { if (!kept.some((o) => over(m, o))) kept.push(m); });
    for (let go = 0; go < 3; go++) {
      f = U / p; pic = pixels(img, img.width * f, img.height * f); kept = [];
      words = got.filter((w) => w.h > p * 0.09 && w.h < p * 0.3);
      take((await Promise.all(words.map(async (w) => {
        const line = words.filter((o) => o !== w && Math.abs(o.y + o.h / 2 - w.y - w.h / 2) < p * 0.07 && o.x < w.x);
        return (await best(sayings(w, words).texts, w.x + w.w + p * 0.027, w.y - p * 0.063, 2, line)).map((m) => ({ ...m, word: w }));
      }))).flat());
      const now = kept.length < 4 || known.p ? p : sharpen(kept.map((m) => m.word), p), off = Math.abs(now / p - 1);
      if (off < 0.002) break;
      p = now;
    }

    // --- items share a grid, so what's found so far shows where the rest must be
    const grids = [], gap = (a, b) => { const d = Math.abs(a - b) % p; return Math.min(d, p - d); };
    for (const m of kept) { // one item can join up what looked like two grids
      const mine = grids.filter((g) => gap(g.x, m.x) < p * 0.07 && gap(g.y, m.y) < p * 0.07 && g.list.some((o) => Math.hypot(o.x - m.x, o.y - m.y) < p * 6));
      if (!mine.length) { grids.push({ x: m.x, y: m.y, list: [m] }); continue; }
      mine[0].list.push(m);
      for (const g of mine.slice(1)) { mine[0].list.push(...g.list); grids.splice(grids.indexOf(g), 1); }
    }
    const cells = [];
    for (const g of grids) {
      if (g.list.length < 3) continue;
      const near = (v, o) => { const n = Math.round((v - o) / p); return v - n * p; };
      const ox = mid(g.list.map((m) => near(m.x, g.x))), oy = mid(g.list.map((m) => near(m.y, g.y)));
      for (const m of g.list) { m.c = Math.round((m.x - ox) / p); m.r = Math.round((m.y - oy) / p); m.x = ox + m.c * p; m.y = oy + m.r * p; m.g = g; }
      const lo = (k) => Math.min(...g.list.map((m) => m[k])), hi = (k, s) => Math.max(...g.list.map((m) => m[k] + m[s])) - 1;
      Object.assign(g, { ox, oy, c0: lo("c"), r0: lo("r"), c1: hi("c", "w"), r1: hi("r", "h") });
      for (let r = g.r0 - 1; r <= g.r1 + 1; r++) for (let c = g.c0 - 1; c <= g.c1 + 1; c++) {
        const cell = { g, c, r, x: ox + c * p, y: oy + r * p, w: 1, h: 1, edge: r < g.r0 || r > g.r1 || c < g.c0 || c > g.c1 };
        if (cell.x < -2 || cell.y < -2 || cell.x + p > img.width + 2 || cell.y + p > img.height + 2 || kept.some((o) => over(cell, o)) || bare(cell)) continue;
        cells.push(cell);
      }
    }
    function bare(c) { // nothing in this square
      const x1 = Math.round(c.x * f), y1 = Math.round(c.y * f); let n = 0, s = 0, ss = 0;
      for (let y = 3; y < U - 3; y++) for (let x = 3; x < U - 3; x++) { const j = ((y1 + y) * pic.width + x1 + x) * 4, v = pic.data[j] + pic.data[j + 1] + pic.data[j + 2]; if (Number.isNaN(v)) continue; n++; s += v; ss += v * v; }
      return !n || Math.sqrt(Math.max(0, ss / n - (s / n) ** 2)) < 14;
    }

    // --- second look: the names on leftover squares and the counts on stacks, letters only, set out like a line of text.
    // The Windows reader skips a short word standing alone but reads it fine in a row of others.
    const inside = (w, a) => w.x + w.w / 2 > a.x && w.x + w.w / 2 < a.x + a.w && w.y + w.h / 2 > a.y && w.y + w.h / 2 < a.y + a.h;
    const digits = (t) => { const d = t.replace(/[oOØø]/g, "0").replace(/[lI|]/g, "1").replace(/[^0-9]/g, ""); return d && d.length < 8 ? +d : null; };
    const countAt = (m) => ({ x: m.x + (m.w - 0.82) * p, y: m.y + (m.h - 0.29) * p, w: p * 0.8, h: p * 0.25 });
    for (const m of kept) if (items[m.i][8] > 1) { const ws = got.filter((w) => inside(w, countAt(m))).sort((x, y) => x.x - y.x); m.n = ws.length ? digits(ws.map((w) => w.t).join("")) : null; }
    for (const [zoom, per, word] of [[5, 4, ""], [4, 6, "x"], [6, 3, ""]]) {
      const left = cells.filter((c) => !kept.some((o) => over(c, o)));
      const slips = left.map((c) => { const more = left.some((o) => o.g === c.g && o.r === c.r && o.c === c.c - 1) ? 1 : 0; return { cell: c, x: c.x + (0.016 - more) * p, y: c.y + p * 0.016, w: (1 + more - 0.03) * p, h: p * 0.21 }; })
        .concat(kept.filter((m) => items[m.i][8] > 1 && !m.n).map((m) => ({ item: m, ...countAt(m) })));
      if (!slips.length) break;
      const big = (zoom * 63) / p, high = Math.round(p * 0.25 * big), c = document.createElement("canvas"), x = c.getContext("2d");
      const cuts = slips.map((s) => ({ s, ...letters(img, s, big) })).filter((q) => q.w);
      const type = `${Math.round(zoom * 12.4)}px Bahnschrift, "Segoe UI", sans-serif`; x.font = type;
      const lead = word ? x.measureText(word).width + zoom * 5 : 0; let cx = 40, cy = 30, wide = 0;
      cuts.forEach((q, n) => { if (n && n % per === 0) { cx = 40; cy += high + 30; } q.at = { x: cx + lead, y: cy, w: q.w, h: high }; q.word = cx; cx += lead + q.w + zoom * 5; wide = Math.max(wide, cx); });
      if (!cuts.length) break;
      c.width = Math.max(400, wide + 40); c.height = cy + high + 40;
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#000"; x.font = type; x.textBaseline = "alphabetic";
      for (const q of cuts) { if (word) x.fillText(word, q.word, q.at.y + zoom * 12); x.putImageData(q.img, q.at.x - q.x, q.at.y, q.x, 0, q.w, q.img.height); }
      const again = (await ocr(c)).map(([t, x, y, w, h]) => ({ t, x, y, w, h }));
      const more = await Promise.all(cuts.map(async (q) => {
        const ws = again.filter((w) => inside(w, { x: q.at.x - 6, y: q.at.y - 20, w: q.w + 12, h: high + 40 })).sort((a, b) => a.x - b.x);
        if (!ws.length) return [];
        if (q.s.item) { q.s.item.n = digits(ws.map((w) => w.t).join("")); return []; }
        const texts = ws.map((_, i) => ws.slice(i).map((w) => w.t).join(" ")); q.s.cell.said = texts[0];
        return best(texts, q.s.cell.x + p, q.s.cell.y, 1);
      }));
      take(more.flat());
      for (const m of kept) if (!m.g) { const c = cells.find((c) => over(c, m)); if (c) { m.g = c.g; m.c = Math.round((m.x - c.g.ox) / p); m.r = Math.round((m.y - c.g.oy) / p); } }
    }
    for (const m of kept) if (m.n > items[m.i][8]) m.n = null; // more than a stack holds is a misread
    // The found in raid mark: something small and bright in the corner that the item's own picture doesn't have.
    for (const m of kept) {
      const ic = items[m.i][8] > 1 ? null : await icon(...m.l);
      if (!ic) continue;
      const x1 = Math.round(m.x * f), y1 = Math.round(m.y * f), W = ic.width, H = ic.height, lum = (d, i) => (d[i] + d[i + 1] + d[i + 2]) / 3;
      const lit = (from, to) => { let n = 0; for (let y = H - 10; y < H - 1; y++) for (let x = from; x < to; x++) { const v = lum(pic.data, ((y1 + y) * pic.width + x1 + x) * 4); if (v > 120 && v - lum(ic.data, (y * W + x) * 4) > 40) n++; } return n; };
      m.mark = lit(W - 11, W - 1) >= 7 && lit(W - 24, W - 12) <= 5;
    }
    // Unread squares that touch are shown as one piece.
    const loose = cells.filter((c) => !c.edge && !kept.some((o) => over(c, o))), missed = [];
    while (loose.length) {
      const set = [loose.pop()];
      for (let i = 0; i < set.length; i++) for (let j = loose.length - 1; j >= 0; j--) if (loose[j].g === set[i].g && Math.abs(loose[j].c - set[i].c) + Math.abs(loose[j].r - set[i].r) === 1) set.push(...loose.splice(j, 1));
      const x = Math.min(...set.map((c) => c.x)), y = Math.min(...set.map((c) => c.y));
      missed.push({ x, y, w: Math.round((Math.max(...set.map((c) => c.x)) - x) / p) + 1, h: Math.round((Math.max(...set.map((c) => c.y)) - y) / p) + 1 });
    }
    return { p, words, found: kept, missed, grids, img };
  }

  window.Eye = { read, pixels, icon, match, alike, looks, fold, names, pitch, apart, letters, U };
})();

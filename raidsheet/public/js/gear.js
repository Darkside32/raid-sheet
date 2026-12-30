/* Reads a picture of Tarkov's Gear screen and works out what's missing, what to leave behind and what better gear
   your traders will sell you right now. Everything happens on this PC. */
(function () {
  "use strict";
  let D = null, from = null, waiting = null, at = new Map();
  async function load(mode, stamp) {
    if (from === mode + stamp) return D;
    waiting = waiting || fetch("/api/gear/" + mode).then((r) => { if (!r.ok) throw new Error("no gear data"); return r.json(); })
      .then((d) => use(d, mode + stamp)).finally(() => { waiting = null; });
    return waiting;
  }
  function use(d, key) { D = d; from = key; at = new Map(d.items.filter((i) => !i.bare).map((i) => [i.id, i])); return D; }
  const item = (id) => at.get(id);

  // --- where things are on that screen, measured on a 1440p picture: [heading, x, y, box wide, box high]
  const FIXED = { ear: ["earpiece", 93, 201], head: ["headwear", 338, 201], face: ["facecover", 583, 201], arm: ["armband", 92, 423, 170, 62], body: ["bodyarmor", 338, 422], eyes: ["eyewear", 583, 422], tag: ["dogtag", 93, 529, 170, 62],
    sling: ["onsling", 93, 646, 416, 168], holster: ["holster", 583, 646], back: ["onback", 93, 873, 416, 168], knife: ["sheath", 583, 873] };
  const MOVES = { rig: ["tacticalrig", 880, 201], pockets: ["pockets", 880, 696], special: ["specialslots", 1268, 697], bag: ["backpack", 880, 926], pouch: ["pouch|securecontainer|securedcontainer", 880, 1290] };
  const CELL = 84, GUNS = ["sling", "back", "holster"], NAMED = ["ear", "head", "face", "body", "eyes", "knife", "rig", "bag"];
  const mid = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

  function headings(words) {
    const out = {}, plain = words.map((w) => ({ ...w, f: Eye.fold(w.t) }));
    for (const [k, [text]] of [...Object.entries(FIXED), ...Object.entries(MOVES)]) {
      const fits = [];
      for (const want of text.split("|").map(Eye.fold)) for (const w of plain) {
        if (!w.f || w.f.length < 2) continue;
        const next = plain.filter((o) => o !== w && Math.abs(o.y - w.y) < w.h * 0.5 && o.x > w.x && o.x - w.x - w.w < w.h * 1.4).sort((a, b) => a.x - b.x)[0];
        for (const s of [w.f, next && w.f + next.f]) if (s && Math.abs(s.length - want.length) < 2 && Eye.apart(s, want, 1) <= (want.length > 5 ? 1 : 0)) { fits.push(w); break; }
      }
      if (fits.length) out[k] = fits;
    }
    return out;
  }
  // The screen is drawn at one scale, so two headings give the scale and the rest have to agree.
  function layout(words) {
    const heads = headings(words), pts = Object.keys(FIXED).flatMap((k) => (heads[k] || []).map((w) => ({ k, cx: FIXED[k][1], cy: FIXED[k][2], x: w.x, y: w.y })));
    let best = null;
    for (const a of pts) for (const b of pts) {
      const far = Math.hypot(b.cx - a.cx, b.cy - a.cy); if (a.k >= b.k || far < 200) continue;
      const s = Math.hypot(b.x - a.x, b.y - a.y) / far, ox = a.x - a.cx * s, oy = a.y - a.cy * s;
      if (s < 0.25 || s > 5) continue;
      const ok = pts.filter((p) => Math.hypot(p.x - ox - p.cx * s, p.y - oy - p.cy * s) < 9 * s);
      if (!best || ok.length > best.ok.length) best = { s, ox, oy, ok };
    }
    if (!best || new Set(best.ok.map((p) => p.k)).size < 5) return null;
    const { ok } = best, mean = (f) => ok.reduce((t, p) => t + f(p), 0) / ok.length, mx = mean((p) => p.x), my = mean((p) => p.y), nx = mean((p) => p.cx), ny = mean((p) => p.cy);
    const s = ok.reduce((t, p) => t + (p.x - mx) * (p.cx - nx) + (p.y - my) * (p.cy - ny), 0) / ok.reduce((t, p) => t + (p.cx - nx) ** 2 + (p.cy - ny) ** 2, 0);
    const box = ([, x, y, w = 170, h = 169], px, py) => ({ x: px - 5 * s, y: py + 22 * s, w: w * s, h: h * s });
    const boxes = {}, spots = {};
    for (const k in FIXED) boxes[k] = box(FIXED[k], mx + (FIXED[k][1] - nx) * s, my + (FIXED[k][2] - ny) * s);
    // The right half scrolls and changes with the rig, so each heading there stands for itself.
    for (const k in MOVES) { const w = (heads[k] || []).find((v) => v.x > boxes.face.x + boxes.face.w); if (w) { spots[k] = w; if (k === "rig" || k === "bag" || k === "pouch") boxes[k] = box(MOVES[k], w.x, w.y); } }
    return { s, boxes, spots };
  }
  const looksLike = (words) => !!layout(words);
  // Your stash sits to the right of the rig and bags when it's in the picture.
  const showsStash = (words, wide) => { const L = layout(words), at = L && (L.spots.rig || L.spots.pockets || L.spots.bag); return !!at && wide - at.x > 1000 * L.s; };

  const inside = (w, b) => w.x + w.w / 2 > b.x && w.x + w.w / 2 < b.x + b.w && w.y + w.h / 2 > b.y && w.y + w.h / 2 < b.y + b.h;
  const say = (ws) => ws.slice().sort((a, b) => a.x - b.x).map((w) => w.t).join(" ");
  // The best few names for some lettering: [item, how alike]
  function named(text, list) {
    const t = Eye.fold(text); if (t.length < 2) return [];
    return list.map((i) => { const n = Eye.fold(i.s), most = Math.floor(Math.max(t.length, n.length) * 0.35), d = Eye.apart(t, n, most); return [i, d <= most ? 1 - d / Math.max(t.length, n.length) : t.length > 4 && n.length > t.length && (n.startsWith(t) || n.endsWith(t)) ? 0.7 : 0]; })
      .filter((x) => x[1] >= 0.62).sort((a, b) => b[1] - a[1]);
  }
  const colour = (px, x0, y0, x1, y1) => { const c = [0, 0, 0]; let n = 0; for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) { const j = (y * px.width + x) * 4; for (let q = 0; q < 3; q++) c[q] += px.data[j + q]; n++; } return c.map((v) => v / n); };

  // Water and energy stand in large figures along the bottom of the screen, like "098" over a small "/100". A figure as
  // wide as it should be for its length has been read whole; anything else is left out.
  async function levels(img, boxes, s, ocr) {
    const y = boxes.ear.y + 947 * s, h = 70 * s, out = {}, k = 2 / s; if (y + h > img.height + 8 * s) return null;
    // The reader sometimes skips a figure in one cut and finds it in another, so there are two goes.
    for (const [from, wide] of [[440, 366], [20, 800]]) {
      const x = boxes.ear.x + (from - 88) * s, w = Math.min(wide * s, img.width - x); if (x < 0 || ("wet" in out && "e" in out)) continue;
      const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
      for (const [t, a, , across, high] of await ocr(c)) {
        const n = t.split("/")[0].replace(/[oOØø]/g, "0"), at = from + a / 2; if (high < 46 || !/^\d{1,3}$/.test(n) || +n > 160 || (!t.includes("/") && Math.abs(across / 2 / n.length - 21) > 5)) continue;
        if (at > 455 && at < 530 && !("wet" in out)) out.wet = +n; else if (at > 653 && at < 730 && !("e" in out)) out.e = +n;
      }
    }
    return Object.keys(out).length ? out : null;
  }

  // guns: every gun as { id, s }. magsFor(id) lists the magazines that fit one. stash: every item, as the stash check has them.
  async function read(img, words, ocr, guns, stash, magsFor) {
    const L = layout(words); if (!L) return null;
    const { s, boxes, spots } = L, strip = (b) => ({ x: b.x + 2 * s, y: b.y, w: b.w - 4 * s, h: 21 * s }), slots = {}, unsure = [];
    const listFor = (k) => (GUNS.includes(k) ? guns : D.items.filter((i) => i.k === k));
    const heard = {}, todo = [];
    for (const k of [...NAMED, ...GUNS]) if (boxes[k] && boxes[k].y + 21 * s < img.height) {
      heard[k] = say(words.filter((w) => inside(w, strip(boxes[k])))); const m = named(heard[k], listFor(k))[0];
      if (!m || m[1] < 0.99) todo.push(k);
    }
    // Second look at names that didn't come out clean: the lettering alone, enlarged, all on one sheet.
    if (todo.length) {
      const big = (5 * 63) / (CELL * s), cuts = todo.map((k) => ({ k, ...Eye.letters(img, strip(boxes[k]), big) })), c = document.createElement("canvas"), g = c.getContext("2d");
      cuts.forEach((q) => { q.none = !q.w; }); const some = cuts.filter((q) => q.w); let y = 30;
      some.forEach((q) => { q.y = y; y += q.img.height + 34; });
      if (some.length) {
        c.width = Math.max(...some.map((q) => q.w)) + 420; c.height = y + 20; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#000"; g.font = '62px Bahnschrift, "Segoe UI", sans-serif';
        for (const q of some) { g.fillText("Name", 40, q.y + 62); g.putImageData(q.img, 260 - q.x, q.y, q.x, 0, q.w, q.img.height); }
        const again = (await ocr(c)).map(([t, x, yy, w, h]) => ({ t, x, y: yy, w, h }));
        for (const q of some) { const t = say(again.filter((w) => w.x > 230 && w.y + w.h / 2 > q.y - 12 && w.y + w.h / 2 < q.y + q.img.height + 14)), was = named(heard[q.k], listFor(q.k))[0], now = named(t, listFor(q.k))[0]; if (now && (!was || now[1] > was[1])) heard[q.k] = t; else if (!heard[q.k]) heard[q.k] = t; }
      }
      for (const q of cuts) if (q.none && !named(heard[q.k], listFor(q.k)).length) heard[q.k] = "";
    }
    const pic = Eye.pixels(img, img.width, img.height);
    for (const k in heard) {
      const b = boxes[k], hits = named(heard[k], listFor(k)), nums = (say(words.filter((w) => inside(w, { x: b.x, y: b.y + b.h - 30 * s, w: b.w, h: 32 * s }))).replace(/[oOØø]/g, "0").match(/(\d+)\s*\/\s*(\d+)/) || []).slice(1).map(Number);
      if (!hits.length) { slots[k] = heard[k] ? { text: heard[k] } : { empty: 1 }; if (heard[k]) unsure.push(k); continue; }
      let same = hits.filter((h) => h[1] > hits[0][1] - 0.001).map((h) => h[0]);
      if (same.length > 1 && nums[1]) { const by = same.filter((i) => Math.abs((i.d || 0) - nums[1]) < 6); if (by.length) same = by; }
      // Several colours share a name. The one closest in colour is the one that's worn.
      if (same.length > 1 && !GUNS.includes(k)) {
        const mine = colour(pic, b.x + b.w * 0.32, b.y + b.h * 0.34, b.x + b.w * 0.68, b.y + b.h * 0.7);
        const marks = await Promise.all(same.map(async (i) => { const ic = await Eye.icon(i.id, i.w, i.h); if (!ic) return [i, 999]; const c = colour(ic, ic.width * 0.32, ic.height * 0.34, ic.width * 0.68, ic.height * 0.7); return [i, Math.hypot(...c.map((v, n) => v - mine[n]))]; }));
        same = marks.sort((a, z) => a[1] - z[1]).map((m) => m[0]);
      }
      slots[k] = { id: same[0].id, ...(nums.length ? { now: nums[0], max: nums[1] } : {}) };
    }
    // What's inside the rig, pockets and bags is a grid of squares, the same as a stash.
    const edge = spots.rig || spots.pockets || spots.bag, bags = {}, numbers = (b) => say(words.filter((w) => inside(w, b))).replace(/[oOØø]/g, "0").replace(/[lI|]/g, "1");
    const leftOf = (b, full) => { const m = numbers(b).match(/(\d+)\s*\/\s*(\d+)/); return m && +m[2] === full && +m[1] <= full ? { now: +m[1], max: full } : null; };
    const vitals = await levels(img, boxes, s, ocr);
    if (edge) {
      const X = Math.max(0, edge.x - 8 * s), w = Math.min(img.width - X, 705 * s), c = document.createElement("canvas"); c.width = Math.round(w); c.height = img.height; c.getContext("2d").drawImage(img, X, 0, w, img.height, 0, 0, c.width, c.height);
      const mags = new Set(GUNS.flatMap((k) => (slots[k] && slots[k].id ? magsFor(slots[k].id) : []))), lean = new Set(); stash.forEach((i, n) => { if (mags.has(i[0])) lean.add(n); });
      const r = await Eye.read(c, stash, ocr, { p: CELL * s, lean, words: words.filter((v) => v.x > X && v.x + v.w < X + w).map((v) => ({ ...v, x: v.x - X })) });
      const thing = (n) => ({ id: stash[n][0], s: stash[n][2], name: stash[n][1], kind: stash[n][5] }), rows = Object.entries(spots).sort((a, b) => a[1].y - b[1].y);
      for (const [k] of rows) bags[k] = [];
      for (const m of r.found) {
        const at = { x: m.x + X, y: m.y, w: m.w * r.p, h: m.h * r.p };
        if ([boxes.rig, boxes.bag, boxes.pouch].some((b) => b && inside({ x: at.x, y: at.y, w: at.w, h: at.h }, b))) continue;
        const top = at.y + CELL * s * 0.4, sp = spots.special, below = rows.filter(([k, v]) => k !== "special" && v.y < top).map(([k]) => k).pop();
        // The special slots stand beside the pockets, not under them.
        // Magazines, medkits and packs have "12/30" along the bottom. It only counts when the second number is what that thing holds.
        const i = item(stash[m.i][0]), full = i && (i.k === "mag" ? i.cap : i.k === "heal" ? i.hp || i.use : i.k === "box" ? i.cnt : i.k === "food" ? i.use : 0), left = full > 1 && leftOf({ x: at.x, y: at.y + at.h - 27 * s, w: at.w, h: 30 * s }, full);
        const place = sp && at.x > sp.x - 14 * s && top > sp.y && (!below || !["bag", "pouch"].includes(below)) ? "special" : below;
        if (place && bags[place]) bags[place].push({ ...thing(m.i), n: m.n || 1, ...(m.n === null ? { vague: 1 } : {}), ...(left || {}), ...(m.mark ? { mark: 1 } : {}) });
      }
      // Anything in a special slot is drawn on one square, whatever its real size, so there the name decides.
      if (spots.special) {
        const sp = spots.special, all = Eye.names(stash); bags.special = [];
        for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
          const t = say(words.filter((v) => inside(v, { x: sp.x + (col * 98.5 - 6) * s, y: sp.y + (20 + row * 99) * s, w: 90 * s, h: 22 * s }))), n = all.get(Eye.fold(t));
          if (n) bags.special.push({ ...thing(n.find((q) => stash[q][2].toLowerCase() === t.toLowerCase()) ?? n[0]), n: 1 });
        }
      }
    }
    return { slots, bags, unsure, ...(vitals ? { vitals } : {}) };
  }

  // --- what to change
  const open = (o, c) => o[3] <= (c.ll[o[0]] || 1) && (!o[4] || c.done.has(o[4]));
  // What it costs right now. Trades only count when asked for: with no flea, the items for one have to be found.
  function deal(i, c) { const o = ((c.swap ? i.b : i.o) || []).filter((x) => open(x, c)).sort((x, y) => x[1] - y[1])[0]; return o ? { o } : null; }
  const anyDeal = (i, c) => deal(i, c) || deal(i, { ...c, swap: 1 });
  const armour = (i) => (i.c || 0) * 30 + Math.min(i.d || 0, 400) * 0.08 - i.kg * 1.5;
  // How good a thing is, how many roubles one point is worth, and how much better it must be to bother.
  const RATE = {
    head: [(i) => (i.c || 0) * 30 + Math.min(i.d || 0, 120) * 0.15 + (i.z || 0) * 5 - [0, 5, 14][i.hush || 0] - i.kg * 2, 4500, 6],
    ear: [(i) => i.snd, 40e3, 4], bag: [(i) => i.cap * 4, 4e3, 10], rig: [(i) => i.cap * 4, 4e3, 10],
  };
  function best(list, k, c, mine) {
    const [val, rub, gap] = RATE[k], from = mine ? val(mine) + gap : -Infinity;
    return list.map((i) => ({ i, d: deal(i, c) })).filter((x) => x.d && (!mine || x.i.id !== mine.id)).map((x) => ({ ...x, pts: val(x.i) - x.d.o[1] / rub })).filter((x) => x.pts >= from).sort((a, b) => b.pts - a.pts)[0] || null;
  }
  // Armour comes as a vest over a plain rig or as a rig with armour built in, so whole outfits are compared.
  function outfit(c, now) {
    const kind = (k) => D.items.filter((i) => i.k === k).map((i) => ({ i, d: deal(i, c) })).filter((x) => x.d), out = [], pts = (list, cap) => list.reduce((s, x) => s + (x.i.c ? armour(x.i) : 0) - x.d.o[1] / 6e3, 0) + cap;
    for (const r of kind("rig")) if (r.i.c) out.push({ buy: [r], pts: pts([r], r.i.cap) });
    const rig = now.rig && !now.rig.c ? null : (best(D.items.filter((i) => i.k === "rig" && !i.c), "rig", c) || null);
    for (const b of kind("body")) if (!rig && now.rig) out.push({ buy: [b], pts: pts([b], now.rig.cap) }); else if (rig) out.push({ buy: [b, rig], pts: pts([b, rig], rig.i.cap) });
    return out.sort((a, b) => b.pts - a.pts)[0] || null;
  }
  // The first trader level that would change the answer, soonest first. Anything many levels away is no use yet.
  function later(c, find) {
    const tries = D.traders.flatMap((t, i) => t.levels.filter((l) => l[0] > (c.ll[i] || 1) && l[1] <= Math.max(20, (c.me || 1) + 12)).map((l) => [l[1], i, l[0], l[2]])).sort((a, b) => a[0] - b[0]);
    for (const [lv, i, ll, rep] of tries) { const r = find({ ...c, ll: D.traders.map((_, k) => (k === i ? ll : c.ll[k] || 1)) }); if (r) return { ...r, need: { t: D.traders[i].id, ll, lv, rep } }; }
    return null;
  }
  const r1 = (n) => Math.round(n * 10) / 10;
  function why(to, mine) { // what you gain, then what it costs you
    if (!mine) return [];
    const out = [], says = (ok, t) => out.push([ok, t]);
    if ((to.c || 0) !== (mine.c || 0)) says((to.c || 0) > (mine.c || 0), `class ${to.c || 0}, yours is ${mine.c || 0}`);
    if (to.cap !== undefined && mine.cap !== undefined && to.cap !== mine.cap) says(to.cap > mine.cap, `${to.cap} slots, yours has ${mine.cap}`);
    if (to.d && mine.d && Math.abs(to.d / mine.d - 1) > 0.15) says(to.d > mine.d, `${to.d} durability, yours has ${mine.d}`);
    if (to.k === "head" && (to.hush || 0) !== (mine.hush || 0)) says((to.hush || 0) < (mine.hush || 0), (to.hush || 0) < (mine.hush || 0) ? "you hear better in it" : "it muffles sound more");
    if (to.k === "ear") says(to.snd > mine.snd, "hears further");
    if (Math.abs(to.kg - mine.kg) >= 0.8) says(to.kg < mine.kg, `${r1(Math.abs(to.kg - mine.kg))} kg ${to.kg < mine.kg ? "lighter" : "heavier"}`);
    return out.sort((a, b) => b[0] - a[0]);
  }

  const list = (a, and = "and") => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} ${and} ${a[a.length - 1]}`), same = (rows, f) => { const m = new Map(); rows.forEach((r) => m.set(f(r), (m.get(f(r)) || []).concat(r))); return [...m.values()]; };
  const HP = 200, SPARE = 2, DRAIN = 3, SLACK = 15; // enough healing, enough spare magazines, energy and water lost a minute (an estimate: guides disagree), and how far short is still fine
  const bite = (a) => a.pen * 1.6 + Math.min(a.dmg, 130) * 0.35;

  /* What to change, sorted into the five things to check before a raid. A group with no rows is good enough as it is, and "ok" says why.
     A row: { do: "swap" | "add" | "drop" | "fix", buy: [{ i, d }], qty, out: what it replaces, why: [[better, words]], t: words }
     kit: what was read. c: { me: your level, ll: [trader levels], done: Set, magsFor, ammoFor(gun id) -> the best round you can buy, calOf, autoOf, shortOf, nameOf,
     map: { n, mins }, bring: [{ any, n, q }] for quests here, needs: [{ any, for }] wanted found in raid } */
  function advise(kit, c) {
    const S = kit.slots, B = kit.bags, worn = (k) => (S[k] && S[k].id && item(S[k].id)) || null, inBag = Object.entries(B).flatMap(([k, l]) => (Array.isArray(l) ? l.map((m) => ({ ...m, in: k, i: item(m.id) })) : [])), all = Object.values(S).filter((s) => s.id).map((s) => s.id).concat(inBag.map((m) => m.id));
    const empty = (k) => S[k] && S[k].empty, guns = GUNS.map((k) => S[k] && S[k].id).filter(Boolean), nameOf = (id) => (item(id) || {}).n || (inBag.find((m) => m.id === id) || {}).name || c.nameOf(id), kinds = (k) => D.items.filter((i) => i.k === k);
    const G = Object.fromEntries(["med", "food", "ammo", "mag", "gear"].map((k) => [k, { k, rows: [], miss: [], ok: "", note: "" }])), leave = [], next = [], trade = [];
    const add = (g, x, t, qty = 1) => G[g].rows.push({ do: "add", buy: [x], qty, t }), swap = (g, out, x, why, o = {}) => G[g].rows.push({ do: "swap", out, buy: [x], qty: 1, why, ...o }), fix = (g, i, t, qty = 1) => G[g].rows.push({ do: "fix", id: i.id, n: i.n, qty, t }), drop = (g, id, n, t, qty = 1) => G[g].rows.push({ do: "drop", id, n, qty, t });
    const barter = (x) => (x.d.o[2].includes("×") ? 1 : 0), low = (a, b) => barter(a) - barter(b) || a.d.o[1] - b.d.o[1], sold = (l) => l.map((i) => ({ i, d: deal(i, c) })).filter((x) => x.d), part = (m) => (m.max ? m.now / m.max : 1);

    // Something you carry with the found in raid tick, that a quest or the hideout wants, belongs in your stash. So it doesn't count as part of your kit.
    const wantedFor = (id) => (c.bring.some((b) => b.any.includes(id)) ? null : c.needs.find((x) => x.any.includes(id))), safe = (m) => !!m.mark && !!wantedFor(m.id);

    // Medical: enough healing, both kinds of bleeding, pain and broken bones
    const M = G.med, stock = kinds("heal").filter((i) => !i.stim).map((i) => ({ i, d: anyDeal(i, c) })).filter((x) => x.d), hpOf = (m) => (m.i.hp ? (m.max ? m.now : m.i.hp) : 0);
    let meds = inBag.filter((m) => m.i && m.i.k === "heal" && !(m.max && !m.now) && !safe(m)); const mine = meds, hp = () => meds.reduce((s, m) => s + hpOf(m), 0), has = (f) => meds.some((m) => m.i.fix.includes(f));
    if (hp() < HP) {
      const worst = meds.filter((m) => m.i.hp).sort((a, b) => hpOf(a) - hpOf(b))[0], rest = meds.filter((m) => m !== worst), lacks = (f) => !rest.some((m) => m.i.fix.includes(f)), stops = (i) => (i.fix.includes("HeavyBleeding") ? "stops any bleeding" : i.fix.includes("LightBleeding") ? "stops light bleeding" : "");
      const x = stock.filter((h) => h.i.hp && !barter(h) && h.i.hp >= (worst ? hpOf(worst) + 80 : 1)).map((h) => ({ ...h, pts: Math.min(h.i.hp, 400) + (h.i.fix.includes("LightBleeding") && lacks("LightBleeding") ? 60 : 0) + (h.i.fix.includes("HeavyBleeding") && lacks("HeavyBleeding") ? 80 : 0) - h.d.o[1] / 250 })).sort((a, b) => b.pts - a.pts)[0];
      if (x) {
        const qty = !worst && x.i.hp < HP && x.d.o[1] < 15e3 ? 2 : 1, also = stops(x.i);
        if (worst) swap("med", worst, x, [[true, `heals ${x.i.hp}, yours ${worst.max && worst.now < worst.max ? "has" : "heals"} ${hpOf(worst)}${worst.max && worst.now < worst.max ? ` of ${worst.max} left` : ""}`], ...(also && !worst.i.fix.includes("LightBleeding") ? [[true, also]] : [])]);
        else add("med", x, `Nothing here heals you. This heals ${x.i.hp}${also ? ` and ${also}` : ""}.`, qty);
        meds = rest.concat(Array(qty).fill({ id: x.i.id, i: x.i }));
      } else if (!worst) M.miss.push("a medkit");
    }
    const cheap = (f) => stock.filter((x) => (f === "Pain" ? x.i.pain : x.i.fix.includes(f) && !x.i.hp)).sort(low)[0];
    for (const [f, what, t] of [["LightBleeding", "a bandage", "Nothing here stops light bleeding."], ["HeavyBleeding", "a tourniquet", "Nothing here stops heavy bleeding."], ["Pain", "painkillers", "Nothing here kills pain. With it you can still run on a broken leg."], ["Fracture", "a splint", "Nothing here fixes a broken arm or leg."]]) {
      if (has(f) || (f === "Pain" && meds.some((m) => m.i.pain))) continue;
      const x = cheap(f); if (x) add("med", x, t); else M.miss.push(what);
    }
    // Things in a backpack can't be put on a key.
    const room = Array.isArray(B.pockets) ? 4 - B.pockets.length : 0;
    mine.filter((m) => m.in === "bag" && m.i.w * m.i.h === 1).slice(0, Math.max(0, room)).forEach((m) => fix("med", m.i, "Put it in a pocket. You can't use it from a key while it's in your backpack."));
    M.ok = `${hp() < HP ? `Heals only ${hp()}, but your traders sell nothing better yet. It also` : `Heals ${hp()},`} stops both kinds of bleeding, kills pain and fixes broken bones${has("LostLimb") ? ", destroyed limbs too" : ""}.`;
    const kitX = !has("LostLimb") && stock.filter((x) => x.i.fix.includes("LostLimb") && !barter(x) && x.d.o[1] < 160e3).sort(low)[0]; if (kitX) M.nice = kitX;

    // Food and drink: only what the length of a raid on this map calls for
    const F = G.food, foods = kinds("food"), mins = (c.map && c.map.mins) || 0, now = { e: 100, wet: 100, ...kit.vitals };
    if (foods.length && mins) {
      let eat = inBag.filter((m) => m.i && m.i.k === "food" && !safe(m)); const shelf = sold(foods.filter((i) => !i.drunk && (i.e > 0 || i.wet > 0))), start = (k) => (now[k] < 70 ? 100 : now[k]);
      const short = (k, l) => Math.max(0, mins * DRAIN - start(k) - l.reduce((s, m) => s + m.i[k] * part(m), 0) - SLACK), lack = (l) => short("e", l) + short("wet", l);
      const gives = (i) => [["wet", "water"], ["e", "energy"]].filter(([k]) => i[k]).map(([k, w]) => [i[k] > 0, `${i[k] > 0 ? "+" : "−"}${Math.abs(i[k])} ${w}`]);
      // Going in hungry or thirsty comes first.
      for (const [k, w, verb] of [["e", "energy", "Eat"], ["wet", "water", "Drink"]]) if (now[k] < 70) { const x = shelf.filter((h) => h.i[k] >= 25).sort(low)[0]; if (x) add("food", x, `You're at ${now[k]} ${w}. ${verb} one before you go in.`); else F.miss.push(k === "e" ? "food" : "a drink"); }
      const need = lack(eat), bare = lack([]);
      if (need) {
        const bad = eat.filter((m) => (m.i.wet < -20 && short("wet", eat)) || (m.i.e < -20 && short("e", eat)))[0]; if (bad) eat = eat.filter((m) => m !== bad);
        let best = { l: [], pts: lack(eat) * 1500 }; // the cheapest one to three things that cover it, counting the space they take
        const go = (l, from) => { const pts = lack(eat.concat(l)) * 1500 + l.reduce((s, x) => s + x.d.o[1] + 2500 * x.i.w * x.i.h, 0); if (pts < best.pts) best = { l, pts }; if (l.length < 3) for (let n = from; n < shelf.length; n++) go(l.concat(shelf[n]), n); };
        go([], 0);
        same(best.l, (x) => x.i.id).forEach((l, n) => { if (bad && !n) swap("food", bad, l[0], gives(l[0].i), { qty: l.length, t: `Your ${bad.i.s} ${bad.i.wet < -20 ? "makes you thirsty" : "makes you hungry"}.` }); else G.food.rows.push({ do: "add", buy: [l[0]], qty: l.length, why: gives(l[0].i) }); });
        if (best.l.length) F.lead = `A raid on ${c.map.n} lasts ${mins} minutes. ${inBag.some((m) => m.i && m.i.k === "food") ? "What you have won't last" : "You'd run low"} if you stay to the end.`; else F.miss.push("food");
      }
      if (!bare && !F.rows.length && !inBag.some((m) => m.i && m.i.k === "food")) F.skip = 1;
      const seen = [["wet", "water"], ["e", "energy"]].filter(([k]) => kit.vitals && k in kit.vitals).map(([k, w]) => `${now[k]} ${w}`), at = seen.length ? `You're at ${list(seen)}. ` : "";
      F.ok = bare ? `${at}What you're carrying lasts the ${mins} minutes on ${c.map.n}.` : `${at}${c.map.n} is a ${mins}-minute raid, so you don't need to bring any.`;
    } else delete G.food;

    // Ammo and magazines
    const cals = new Set(guns.map(c.calOf)), fit = new Set(guns.flatMap(c.magsFor)), called = (cal) => D.calibers[cal] || "that";
    if (!guns.length) { delete G.ammo; delete G.mag; }
    guns.forEach((gun, n) => {
      const A = G.ammo, Z = G.mag, cal = c.calOf(gun), gs = c.shortOf(gun), fits = c.magsFor(gun).map(item).filter(Boolean), clips = fits.filter((i) => !i.stays), ids = new Set(clips.map((i) => i.id)), spare = inBag.filter((m) => ids.has(m.id)), first = n === 0, single = !clips.length || (!spare.length && fits.some((i) => i.stays)); // single: loaded a round at a time
      const packs = inBag.filter((m) => m.i && (m.i.k === "ammo" || m.i.k === "box") && m.i.cal === cal).map((m) => ({ r: m.i.k === "box" ? item(m.i.of) : m.i, n: m.i.k === "box" ? (m.max ? m.now : m.i.cnt || 0) : m.n, vague: m.vague })).filter((p) => p.r);
      const top = c.ammoFor(gun), to = top && item(top.id) && { i: item(top.id), d: top.deal };
      if (first || cal !== c.calOf(guns[0])) {
        for (const l of same(packs, (p) => p.r.id)) {
          const r = l[0].r; if (!to || bite(to.i) <= bite(r) + 6) continue;
          swap("ammo", { i: r }, to, [[to.i.pen >= r.pen, `${to.i.pen} penetration, yours has ${r.pen}`], ...(Math.abs(to.i.dmg - r.dmg) > 2 ? [[to.i.dmg > r.dmg, `${to.i.dmg} damage, yours does ${r.dmg}`]] : [])], { qty: l.some((p) => p.vague) ? 0 : l.reduce((s, p) => s + p.n, 0), each: 1 });
        }
      }
      if (!first) return;
      const size = spare.length ? spare[0].i.cap : Math.min(30, Math.max(0, ...fits.map((i) => i.cap))), total = size + spare.reduce((s, m) => s + (m.max ? m.now : m.i.cap), 0) + packs.reduce((s, p) => s + p.n, 0), want = c.autoOf(gun) && size >= 20 ? 90 : 40;
      if (total < want && !packs.some((p) => p.vague)) { const more = Math.ceil((want - total) / 10) * 10; if (to) add("ammo", to, `You have about ${total} rounds in all. Around ${want} is safer.`, more), (A.rows[A.rows.length - 1].each = 1); else A.miss.push(`ammo for your ${gs}`); }
      const good = packs.map((p) => p.r).sort((a, b) => bite(b) - bite(a))[0], loaded = `This screen doesn't show which rounds are loaded in your ${single ? "gun" : "magazines"}`;
      A.ok = good ? `${good.s} is ${!to || bite(good) > bite(to.i) + 0.1 ? "better than anything" : good.id === to.i.id ? "the best" : "close to the best"} your traders sell you for your ${gs}, and you have about ${total} rounds.` : `You have about ${total} rounds for your ${gs}.`;
      if (good && spare.length) A.note = `${loaded}, so check it's ${(A.rows.some((r) => r.do === "swap") && to ? to.i : good).s} in there too.`; else if (!good && to) { const t = `${loaded}. If it isn't ${to.i.s} or better, change it.`; if (A.rows.some((r) => r.buy)) A.note = t; else A.best = { ...to, t }; }

      if (single) { Z.ok = `Your ${gs} is loaded a round at a time, so there are none to bring.`; Z.skip = 1; return; }
      const score = (x) => Math.min(x.i.cap, 45) - x.d.o[1] / 1500, big = sold(clips).sort((a, b) => score(b) - score(a))[0], holds = spare.reduce((s, m) => s + m.i.cap, 0);
      for (const l of same(spare.filter((m) => m.i.cap < 25 && big && big.i.cap >= m.i.cap * 1.4 && big.d.o[1] <= 30e3), (m) => m.id)) swap("mag", l[0], big, [[true, `${big.i.cap} rounds, yours holds ${l[0].i.cap}`]], { qty: l.length });
      if (spare.length < SPARE && holds < 60) { const more = SPARE - spare.length; if (big) add("mag", big, spare.length ? "You only have one spare." : `You have no spare for your ${gs}.`, more); else Z.miss.push(`spare magazines for your ${gs}`); }
      for (const l of same(spare.filter((m) => m.max && m.now < m.max * 0.9), (m) => m.id)) fix("mag", l[0].i, l.length > 1 ? `Load them. They have ${list(l.map((m) => String(m.now)))} of ${l[0].max} rounds.` : `Load it. It has ${l[0].now} of ${l[0].max} rounds.`, l.length);
      const stuck = spare.filter((m) => m.in === "bag" || m.in === "pouch"); if (stuck.length && spare.length - stuck.length < SPARE) fix("mag", stuck[0].i, `Move ${stuck.length > 1 ? "them" : "it"} to your rig or pockets. You can't reload from your ${stuck[0].in === "bag" ? "backpack" : "secure container"}.`, stuck.length);
      Z.ok = `${spare.length} spare for your ${gs}, ${same(spare, (m) => m.i.cap).length > 1 ? `${holds} rounds in all` : `${spare.length ? spare[0].i.cap : 0} rounds each`}${spare.length && spare.every((m) => m.max && m.now === m.max) ? ", and all full" : ""}.`;
    });
    for (const l of same(inBag, (m) => m.id)) {
      const m = l[0], i = m.i, loose = guns.length && i && /^(ammo|box|mag)$/.test(i.k) && i.cal;
      if (loose && (i.k === "mag" ? !fit.has(m.id) : !cals.has(i.cal))) drop(i.k === "mag" ? "mag" : "ammo", m.id, m.name, `${i.k === "mag" ? `It doesn't fit your ${c.shortOf(guns[0])}` : `It's ${called(i.cal)}, and your ${c.shortOf(guns[0])} takes ${called(c.calOf(guns[0]))}`}.`, i.k === "ammo" ? 1 : l.length);
      else if (m.kind === "loot" && !l.every((x) => x.in === "pouch" || x.in === "special") && !/flare|rangefinder|compass|\bmap\b|binocular/i.test(m.name) && !c.bring.some((b) => b.any.includes(m.id))) leave.push({ id: m.id, n: m.name, t: "You don't need it in a raid." });
    }
    const stow = (id, t) => { const had = leave.find((d) => d.id === id); if (had) had.t = t; else leave.push({ id, n: nameOf(id), t }); };
    for (const l of same(inBag.filter(safe), (m) => m.id)) stow(l[0].id, `${wantedFor(l[0].id).for} needs one found in raid, and yours is. Keep it in your stash.`);
    // The tick can't be read on what you're wearing, so there it's only a reminder.
    for (const k in S) { const q = S[k].id && wantedFor(S[k].id); if (q) stow(S[k].id, `${q.for} needs one found in raid. If yours has the tick, keep it in your stash.`); }

    // Gear: what you wear. Anything that isn't clearly beaten for the money stays.
    const W = G.gear, kept = [], sort = (what, was, find, noTrade) => {
      const got = find(c), strip = (i) => (what === "Armour" ? { ...i, cap: undefined } : i), line = (x) => ({ do: "swap", what, out: { i: was }, buy: x.buy, qty: 1, why: why(strip(x.buy[0].i), was) });
      if (got) W.rows.push(line(got)); else { kept.push(was); const l = later(c, find); if (l) next.push({ what, mine: was, next: l }); }
      const x = !got && !noTrade && find({ ...c, swap: 1 }); if (x) trade.push(line(x));
    };
    const put = (what, x, t) => { if (x) W.rows.push({ do: "add", what, buy: [x], qty: 1, t }); else W.miss.push(what.toLowerCase()); };
    const head = worn("head"), ear = worn("ear"), helmets = kinds("head").filter((i) => i.c && !(i.shut && (ear || empty("ear"))));
    for (const [k, l, what, t] of [["head", helmets, "Helmet", "You're not wearing one."], ["ear", kinds("ear"), "Headset", "You hear footsteps much sooner with one on."], ["bag", kinds("bag"), "Backpack", "You have nowhere to put loot."]]) {
      const was = worn(k); if (was) sort(what, was, (cc) => { const x = best(l, k, cc, was); return x && { buy: [x] }; }); else if (empty(k)) put(what, best(l, k, c), t);
    }
    const rig = worn("rig"), body = worn("body"), vest = rig && rig.c ? rig : body, on = S[rig && rig.c ? "rig" : "body"], bare = vest && vest.front && on.max && on.max <= vest.soft + 2, plain = kinds("rig").filter((i) => !i.c);
    if (vest) {
      const was = bare ? { ...vest, c: 2, d: on.max } : vest, pts = armour(was) + (rig ? rig.cap : 0), plate = bare && sold(D.items.filter((i) => i.k === "plate" && vest.front.includes(i.id))).sort((a, b) => b.i.c - a.i.c || a.d.o[1] - b.d.o[1])[0];
      if (plate) W.rows.push({ do: "add", what: "Plate", buy: [plate], qty: 1, t: `There are no plates in your ${vest.s}, so it only stops weak rounds.` }); else sort("Armour", was, (cc) => { const x = outfit(cc, { rig }); return x && x.pts >= pts + 12 ? x : null; });
      if (on.max && on.now < on.max * 0.7) fix("gear", vest, `Repair it. It's down to ${on.now} of ${on.max}.`);
    } else if (empty("body") && (rig || empty("rig"))) { const x = outfit(c, { rig }); if (x) x.buy.forEach((b) => put(b.i.k === "rig" && !b.i.c ? "Rig" : "Armour", b, b.i.c ? `You have no armour on. This is class ${b.i.c}.` : "For your magazines.")); else W.miss.push("armour"); }
    if (rig && !rig.c) sort("Rig", rig, (cc) => { const x = best(plain, "rig", cc, rig); return x && { buy: [x] }; }, 1); else if (empty("rig") && body) put("Rig", best(plain, "rig", c), "You have nowhere to reload from.");
    if (head && S.head.max && S.head.now < S.head.max * 0.6) fix("gear", head, `Repair it. It's down to ${S.head.now} of ${S.head.max}.`);
    W.ok = kept.length ? `Keep your ${list(kept.map((i) => i.s))}. Nothing your traders sell you now is worth swapping ${kept.length > 1 ? "them" : "it"} for.` : "";

    if (!guns.length) W.note = "There's no gun in this picture, so ammo and magazines aren't checked.";

    const quest = c.bring.filter((b) => !b.any.some((id) => all.includes(id))), groups = Object.values(G), order = { swap: 0, add: 1, fix: 2, drop: 3 };
    groups.forEach((g) => g.rows.sort((a, b) => order[a.do] - order[b.do]));
    const cost = groups.flatMap((g) => g.rows).reduce((s, r) => s + (r.buy || []).filter((x) => !barter(x)).reduce((t, x) => t + x.d.o[1] * (r.qty || 1), 0), 0);
    return { groups, leave, quest, next, trade, guns, unsure: kit.unsure || [], hidden: !B.pouch, cost, stats: { body: vest ? (bare ? 2 : vest.c || 0) : 0, head: (head && head.c) || 0, room: ["rig", "bag"].reduce((s, k) => s + ((worn(k) && worn(k).cap) || 0), 0) } };
  }

  window.Gear = { advise, deal, why, ready: (mode, stamp) => from === mode + stamp, load, use, item, layout, looksLike, showsStash, read, named, get data() { return D; } };
})();

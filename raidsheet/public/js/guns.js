/* Works out what to put on a gun: the parts, sights and ammo your traders will sell you right now. */
(function () {
  "use strict";
  let D = null, P = [], near = null, from = null, waiting = null;
  const clashes = [], touchy = new Set(); // parts that rule out others, both ways round

  async function load(mode, stamp) {
    if (from === mode + stamp) return D;
    waiting = waiting || fetch("/api/guns/" + mode).then((r) => { if (!r.ok) throw new Error("no gun data"); return r.json(); })
      .then((d) => use(d, mode + stamp)).finally(() => { waiting = null; });
    return waiting;
  }
  function use(d, key) { D = d; P = d.parts; from = key; clashes.length = 0; touchy.clear(); P.forEach((p, i) => { clashes[i] = p.x ? new Set(p.x) : null; if (p.x) { touchy.add(i); p.x.forEach((x) => touchy.add(x)); } }); near = null; return D; }

  // --- what you can buy
  const open = (o, c) => o[3] <= (c.ll[o[0]] || 1) && (!o[4] || c.done.has(o[4]));
  const cash = (n, c) => ((!c.none && P[n].o) || []).find((o) => open(o, c)) || null;
  // For sights a trade counts too, priced at what the items are worth.
  function deal(p, c) {
    const a = (p.o || []).find((o) => open(o, c)), b = (p.b || []).filter((o) => open(o, c)).sort((x, y) => x[1] - y[1])[0];
    return a && (!b || a[1] <= b[1]) ? { o: a } : b ? { o: b, trade: 1 } : null;
  }
  // The lowest trader level that sells it, for "you can get this once…"
  const soonest = (p) => (p.o || []).concat(p.b || []).slice().sort((a, b) => needs(a).lv - needs(b).lv || !!a[4] - !!b[4] || trade(a) - trade(b) || a[1] - b[1])[0] || null;
  const trade = (o) => (o[2].includes("×") ? 1 : 0);
  function needs(o) { const l = D.traders[o[0]].levels.find((x) => x[0] === o[3]) || [o[3], 99, 0]; return { t: D.traders[o[0]].id, i: o[0], ll: o[3], lv: l[1], rep: l[2], quest: o[4] || null }; }

  // --- picking parts
  const LEAVE = /scope|sight|tactical|flashlight|laser|launcher|nvg|bipod|equipment|magazine|camora/;
  const GOALS = { // points per 1% recoil, per point of ergonomics, per 1,000 roubles
    recoil: [1, 0.1, 0.05], value: [1, 0.2, 0.3],
  };
  const clash = (a, b) => {
    for (const i of a.set) {
      const x = clashes[i], xs = P[i].xs;
      if (x) for (const j of b.set) if (x.has(j)) return true;
      if (xs) for (const s of b.filled) if (xs.includes(s)) return true;
    }
    return false;
  };
  const meets = (a, b) => clash(a, b) || clash(b, a);

  /* Tried a few ways, since a part that rules out others can hide a better build: anything goes, then only what gets
     along with the gun as it is, then only what gets along with the best build so far. */
  function solve(g, c, force) {
    const own = c.own || g.own;
    let top = search(g, c, force, null);
    if (c.none) return top;
    for (const base of [[g.p].concat(own), null, null]) {
      const next = search(g, c, force, base || (top && top.set) || own);
      if (next && (!top || next.pts > top.pts)) top = next;
    }
    return top;
  }
  function search(g, c, force, friends) {
    const w = GOALS[c.goal] || GOALS.value, own = new Set(c.own || g.own), memo = new Map();
    const score = (v) => -v.r * 100 * w[0] + v.e * w[1] - (v.rub / 1000) * w[2];
    // The best few, with room for runners-up that don't rule out the same other parts.
    const best = (list, n) => {
      const groups = new Map(), out = [];
      for (const v of list.sort((a, b) => b.pts - a.pts)) {
        const key = v.set.filter((i) => touchy.has(i)).sort().join(), had = groups.get(key) || 0;
        if (had < 3) { groups.set(key, had + 1); out.push(v); }
        if (out.length >= n) break;
      }
      return out;
    };
    // Halfway through, keep the leaders among builds that shut out the same slots. Otherwise a grip that is half a stock
    // looks great early on and crowds out every build with a real stock. A build that shuts out a slot the gun needs is dropped.
    function leaders(list, rest, n) {
      list.sort((a, b) => b.pts - a.pts);
      const groups = new Map(), out = [];
      for (const v of list) {
        if (out.length >= n * 2) break;
        let key = "", dead = false;
        for (const [must, subs] of rest) { const shut = subs.every((x) => meets(v, x)); if (shut && must) { dead = true; break; } key += shut ? 1 : 0; }
        const had = groups.get(key) || 0;
        if (dead || had >= n) continue;
        groups.set(key, had + 1); out.push(v);
      }
      return out;
    }
    function choices(i, [name, must, f]) {
      const fits = D.filters[f], mine = fits.filter((x) => own.has(x));
      if (force !== undefined && fits.includes(force)) return [force];
      const iron = force === undefined ? mine.filter((x) => P[x].iron) : [];
      if (iron.length) return iron; // never sell the sights you aim with
      if (LEAVE.test(name)) return mine.length ? mine.slice(0, 1) : must ? fits.filter((x) => cash(x, c)).sort((a, b) => cash(a, c)[1] - cash(b, c)[1]).slice(0, 1) : [-1];
      const list = fits.filter((x) => own.has(x) || (cash(x, c) && !P[x].z && (!friends || !friends.some((i) => (clashes[i] && clashes[i].has(x)) || (clashes[x] && clashes[x].has(i))))));
      return must ? list : list.concat(-1);
    }
    function builds(i, depth) {
      if (memo.has(i)) return memo.get(i);
      memo.set(i, []); // a part can't end up inside itself
      let acc = [{ e: 0, r: 0, rub: 0, set: [], filled: [], kids: [], pts: 0 }];
      const slots = (P[i].sl || []).map((s) => [s, choices(i, s).flatMap((x) => (x < 0 ? [null] : depth < 7 ? builds(x, depth + 1) : []))]);
      for (const [k, [s, subs]] of slots.entries()) {
        const next = [];
        for (const a of acc) {
          for (const b of subs) {
            if (!b) { next.push(a); continue; }
            const slot = { set: [], filled: [s[3]] }, joined = { set: b.set, filled: b.filled.concat(s[3]) };
            if (meets(a, joined) || clash({ set: b.set, filled: [] }, slot)) continue;
            const v = { e: a.e + b.e, r: a.r + b.r, rub: a.rub + b.rub, set: a.set.concat(b.set), filled: a.filled.concat(joined.filled), kids: a.kids.concat([[s[0], b]]) };
            v.pts = score(v); next.push(v);
          }
        }
        acc = leaders(next, slots.slice(k + 1).map(([q, l]) => [q[1], l.filter(Boolean)]).filter(([, l]) => l.length), 24);
        if (!acc.length) break;
      }
      const p = P[i], self = { set: [i], filled: [] }, rub = depth === 0 || own.has(i) ? 0 : cash(i, c)[1];
      const out = [];
      for (const a of acc) {
        if (meets(self, a)) continue;
        const v = { n: i, e: a.e + p.e, r: a.r + p.r, rub: a.rub + rub, set: a.set.concat(i), filled: a.filled, kids: a.kids };
        v.pts = score(v); out.push(v);
      }
      const res = best(out, 18);
      // The bare part as well, for when something else gets in the way of whatever would go on it.
      if (depth && P[i].sl && !P[i].sl.some((q) => q[1]) && !res.some((v) => v.set.length === 1)) { const v = { n: i, e: p.e, r: p.r, rub, set: [i], filled: [], kids: [] }; v.pts = score(v); res.push(v); }
      memo.set(i, res);
      return res;
    }
    return builds(g.p, 0)[0] || null;
  }

  // The gun as it stands: each part put in the first place it fits.
  function asIs(g, own) {
    const left = own.slice();
    const put = (i) => {
      const kids = [];
      for (const s of P[i].sl || []) { const k = left.findIndex((x) => D.filters[s[2]].includes(x)); if (k >= 0) { const [x] = left.splice(k, 1); kids.push([s[0], put(x)]); } }
      return { n: i, kids };
    };
    const tree = put(g.p), set = [], walk = (t) => { set.push(t.n); t.kids.forEach(([, k]) => walk(k)); };
    walk(tree);
    return { ...tree, set, filled: [], e: set.reduce((s, x) => s + P[x].e, 0), r: set.reduce((s, x) => s + P[x].r, 0), rub: 0 };
  }

  const LABEL = [[/pistol_grip/, "Pistol grip"], [/charge/, "Charging handle"], [/reciever|receiver/, "Upper"], [/muzzle/, "Muzzle"], [/gas_block/, "Gas block"], [/barrel/, "Barrel"], [/handguard/, "Handguard"], [/foregrip/, "Foregrip"], [/stock/, "Stock"], [/magazine/, "Magazine"], [/mount/, "Rail"], [/trigger/, "Trigger"], [/hammer/, "Hammer"]];
  const label = (s, n) => (/fore ?grip/i.test(P[n].n) ? "Foregrip" : (LABEL.find(([r]) => r.test(s)) || [0, "Part"])[1]);

  // What to buy: everything in the new build that isn't on the gun, and what it takes the place of.
  function shopping(was, now, c) {
    const rows = [], had = new Set(was.set);
    const all = (t) => [t.n].concat(t.kids.flatMap(([, k]) => all(k))), total = (list, k) => list.reduce((s, n) => s + P[n][k], 0);
    const walk = (a, b) => {
      for (const [s, k] of b.kids) {
        const old = a && a.kids.find(([x]) => x === s);
        if (had.has(k.n)) { walk(old && old[1], k); continue; }
        // A new part and whatever sits on it count as one change, against all that stood there before.
        const mine = all(k), theirs = old ? all(old[1]) : [];
        rows.push({ slot: label(s, k.n), parts: mine.filter((n) => !had.has(n)).map((n) => ({ n, o: cash(n, c) })), was: theirs.filter((n) => !mine.includes(n)), e: total(mine, "e") - total(theirs, "e"), r: total(mine, "r") - total(theirs, "r") });
      }
    };
    walk(was, now);
    const left = [], slotOf = new Map();
    (function look(t) { for (const [s, k] of t.kids) { slotOf.set(k.n, P[t.n].sl.find((x) => x[0] === s)[3]); look(k); } })(was);
    for (const n of was.set) {
      if (now.set.includes(n) || rows.some((r) => r.was.includes(n))) continue;
      const by = rows.find((r) => r.parts.some(({ n: x }) => (clashes[x] && clashes[x].has(n)) || (clashes[n] && clashes[n].has(x)) || (P[x].xs || []).includes(slotOf.get(n))));
      if (by) { by.was.push(n); by.e -= P[n].e; by.r -= P[n].r; } else left.push(n);
    }
    if (left.length) rows.push({ slot: "Take off", parts: [], was: left, e: -total(left, "e"), r: -total(left, "r") });
    return rows;
  }

  // The best single swaps each trader sells: every part is tried on the gun as it stands, with nothing else bought.
  function perTrader(g, was, c, found, rounds) {
    const own = c.own || g.own, w = GOALS[c.goal] || GOALS.value, out = D.traders.map(() => ({ parts: [], sight: null, ammo: null })), tried = new Set(own);
    const gain = (v, rub) => -(v.r - was.r) * 100 * w[0] + (v.e - was.e) * w[1] - (rub / 1000) * w[2] * 0.3; // here price only breaks ties
    for (const n of was.set) for (const s of P[n].sl || []) {
      if (LEAVE.test(s[0])) continue;
      for (const x of D.filters[s[2]]) {
        if (tried.has(x) || P[x].z || P[x].iron) continue;
        tried.add(x);
        const offers = (P[x].o || []).filter((o) => open(o, c));
        if (!offers.length) continue;
        const v = solve(g, { ...c, own: own.concat(x), none: 1 });
        if (!v || !v.set.includes(x)) continue;
        for (const o of offers) { const pts = gain(v, o[1]); if (pts > 0.3) out[o[0]].parts.push({ slot: label(s[0], x), n: x, o, r: v.r - was.r, e: v.e - was.e, pts }); }
      }
    }
    for (const t of out) { const had = new Set(); t.parts = t.parts.sort((a, b) => b.pts - a.pts).filter((p) => !had.has(p.slot) && had.add(p.slot)).slice(0, 4); }
    for (const s of [...found.close, ...found.mid].sort((a, b) => rank(a) - rank(b))) { const t = out[s.chain[s.chain.length - 1].o[0]]; t.sight = t.sight || s; }
    rounds.forEach((a) => (a.o || []).concat(a.b || []).filter((o) => open(o, c)).forEach((o) => { const t = out[o[0]]; if (!t.ammo || bite(a) > bite(t.ammo.a)) t.ammo = { a, o }; }));
    return out;
  }
  const bite = (a) => a.pen * 1.6 + Math.min(a.dmg * a.shot, 130) * 0.35;

  // --- sights
  const GOOD = /PK-06|Walther MRS|EKP-8-18|HS401|EXPS|XPS|\b55[238]\b|UH-1|ROMEO|Micro (T|H)|FastFire|SRS|RMR|TA01|TA11|HAMR|Specter|Compact prism/i, POOR = /TargetRing|Rusak|PK1 Obzor|PK-AA|P1x42/i;
  const range = (p) => (p.night ? "night" : p.z[1] < 1.5 ? "close" : p.z[1] <= 4.5 ? "mid" : "far");
  function mountable(build, c) {
    const found = new Map(), slotsLeft = [], all = (t) => [t.n].concat(t.kids.flatMap(([, k]) => all(k)));
    let set = { set: build.set, filled: build.filled }, off = null;
    (function walk(t) {
      for (const s of P[t.n].sl || []) { const k = t.kids.find(([x]) => x === s[0]); if (!k || P[k[1].n].iron || P[k[1].n].z) slotsLeft.push([s, k && k[1]]); }
      t.kids.forEach(([, k]) => walk(k));
    })(build);
    const look = (s, chain, rub, e) => {
      for (const x of D.filters[s[2]]) {
        const p = P[x], d = deal(p, c);
        if (!d || p.iron || chain.some((q) => q.n === x)) continue;
        const add = { set: [x], filled: [s[3]] };
        if (meets(set, add) || chain.some((q) => meets({ set: [q.n], filled: [] }, add))) continue;
        const cost = rub + d.o[1], step = chain.concat({ n: x, ...d });
        if (p.z) { const have = found.get(x); if (!have || cost < have.rub) found.set(x, { n: x, chain: step, rub: cost, e: e + p.e, off }); }
        else if (chain.length < 2 && p.sl) for (const q of p.sl) if (/scope|mount|sight/.test(q[0])) look(q, step, cost, e + p.e);
      }
    };
    for (const [s, k] of slotsLeft) {
      if (!/scope|mount/.test(s[0])) continue;
      const without = k ? all(k) : [];
      off = k ? k.n : null; set = { set: build.set.filter((n) => !without.includes(n)), filled: build.filled };
      look(s, [], 0, 0);
    }
    return found;
  }
  const rank = (s) => s.rub / 1000 - s.e * 1.5 - (GOOD.test(P[s.n].n) ? 9 : POOR.test(P[s.n].n) ? -14 : 0);
  function sights(g, build, c, cache) {
    const all = mountable(build, c), mine = (c.own || g.own).concat(build.set), seats = [];
    (function walk(t) { for (const s of P[t.n].sl || []) seats.push(s); t.kids.forEach(([, k]) => walk(k)); })(build);
    // Another part can open up a proper rail. It has to be bought first, so its price counts.
    const swap = (where) => {
      for (const s of seats) if (where.test(s[0])) for (const u of D.filters[s[2]]) {
        const o = !build.set.includes(u) && cash(u, c);
        if (!o || !(P[u].sl || []).some((q) => /scope|mount/.test(q[0]))) continue;
        if (!cache.has(u)) cache.set(u, solve(g, { ...c, own: mine.concat(u), none: 1 }, u));
        const b = cache.get(u);
        if (!b || !b.set.includes(u)) continue;
        for (const [x, f] of mountable(b, c)) { const have = all.get(x), rub = f.rub + o[1]; if (!have || rub < have.rub) all.set(x, { ...f, rub, chain: [{ n: u, o, swap: 1 }].concat(f.chain) }); }
      }
    };
    swap(/reciever|receiver/);
    if (![...all.values()].some((x) => range(P[x.n]) === "close")) swap(/gas_block|handguard/);
    const out = { close: [], mid: [], far: [], night: [] };
    [...all.values()].forEach((s) => out[range(P[s.n])].push(s));
    // The same sight in another colour isn't another choice.
    for (const k in out) { const seen = new Set(); out[k] = out[k].sort((a, b) => rank(a) - rank(b)).filter((s) => { const t = P[s.n].n.replace(/\s*\((?!dovetail)[^)]*\)\s*$/i, ""); return !seen.has(t) && seen.add(t); }); }
    return out;
  }

  function magazines(g, c, own) {
    const s = (P[g.p].sl || []).find((x) => /magazine/.test(x[0]));
    if (!s) return null;
    const pts = (n, rub) => Math.min(P[n].cap || 0, 45) * 0.6 + P[n].e - rub / 6000, list = D.filters[s[2]].filter((n) => P[n].cap);
    const mine = list.find((n) => own.includes(n)), now = list.filter((n) => cash(n, c)).sort((a, b) => pts(b, cash(b, c)[1]) - pts(a, cash(a, c)[1]))[0];
    const have = mine === undefined ? 0 : P[mine].cap, better = now !== undefined && P[now].cap > have ? now : null, top = Math.max(have, better === null ? 0 : P[better].cap);
    const later = top < 30 ? list.filter((n) => P[n].cap >= 30 && P[n].cap <= 45 && soonest(P[n])).sort((a, b) => needs(soonest(P[a])).lv - needs(soonest(P[b])).lv || pts(b, soonest(P[b])[1]) - pts(a, soonest(P[a])[1]))[0] : undefined;
    return { mine, buy: better === null ? null : { n: better, o: cash(better, c) }, later: later === undefined ? null : { n: later, o: soonest(P[later]) } };
  }

  function ammo(g, c) {
    const list = (D.ammo[g.cal] || []).map((a) => { const d = deal(a, c), s = soonest(a); return { ...a, deal: d, next: d || !s ? null : s, full: a.dmg * a.shot }; });
    const now = list.filter((a) => a.deal), pts = bite;
    const main = now.slice().sort((a, b) => pts(b) - pts(a))[0] || null;
    const soft = now.filter((a) => a !== main && main && a.full > main.full * 1.12).sort((a, b) => b.full - a.full)[0] || null;
    const next = list.filter((a) => a.next && (!main || a.pen >= main.pen + 4)).sort((a, b) => needs(a.next).lv - needs(b.next).lv || b.pen - a.pen)[0] || null;
    return { list, main, soft, next };
  }

  const ammoFor = (gi, c) => ammo(D.guns[gi], c).main; // the best round your traders sell you for it

  /* Everything the page shows for one gun. c: { ll: [trader levels], done: Set of finished quests, goal, own } */
  function plan(gi, c) {
    const g = D.guns[gi], own = c.own || g.own, was = asIs(g, own), now = solve(g, c) || was, cache = new Map();
    // If the best build is no better than what's there, leave the gun alone.
    const better = -(now.r - was.r) * 100 > 0.4 || now.e - was.e > 1.5, build = better ? now : was;
    const stats = (b) => ({ v: Math.round(g.v * (1 + b.r)), h: Math.round(g.h * (1 + b.r)), e: Math.round(Math.min(100, b.e) * 10) / 10 });
    const s = sights(g, build, c, cache), later = {}, rounds = ammo(g, c);
    for (const kind of ["close", "mid"]) {
      if (s[kind].length) continue;
      const tries = [];
      D.traders.forEach((t, i) => t.levels.filter((l) => l[0] > (c.ll[i] || 1)).forEach((l) => tries.push([l[1], i, l[0]])));
      for (const [, i, ll] of tries.sort((a, b) => a[0] - b[0])) {
        const c2 = { ...c, ll: c.ll.map((v, k) => (k === i ? ll : v || 1)) }, list = sights(g, build, c2, cache)[kind];
        if (list.length) { later[kind] = { ...list[0], need: needs([i, 0, "", ll, 0]) }; break; }
      }
    }
    return { g, was: stats(was), now: stats(build), rub: better ? now.rub : 0, buy: better ? shopping(was, now, c) : [], keep: was.set.slice(1), sights: s, later, mags: magazines(g, c, own), ammo: rounds, traders: perTrader(g, was, c, s, rounds.list), tree: was };
  }

  // --- reading a screenshot: the words come back from the server, the gun is matched here
  const LOOKS = { i: "1", l: "1", "|": "1", o: "0", q: "0", s: "5", "×": "x", "<": "x" };
  const norm = (t) => t.toLowerCase().replace(/[ilo|qs×<]/g, (ch) => LOOKS[ch]).replace(/[^a-z0-9]/g, "");
  function alike(a, b) { // 1 when equal, by how many letters differ
    if (Math.abs(a.length - b.length) > Math.max(a.length, b.length) * 0.35) return 0;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
    return 1 - row[b.length] / Math.max(a.length, b.length, 1);
  }
  // Of the names found whole, the longest wins, so "M4A1 (FDE)" isn't taken for a plain M4A1.
  function recognise(lines) {
    const seen = lines.map(norm).filter((t) => t.length > 1);
    let best = { at: -1, s: 0 };
    D.guns.forEach((g, at) => { const n = norm(P[g.p].n); for (const t of seen) { if (t.length < 8) continue; const s = t.includes(n) ? 1 + n.length / 1000 : alike(t, n); if (s > best.s) best = { at, s }; } });
    if (best.s < 0.74) return null;
    // Parts: the standard ones, unless the picture plainly names something else for that place.
    const g = D.guns[best.at], words = new Set(seen), own = g.own.slice(), usual = own.map((x) => norm(P[x].s)).concat(norm(P[g.p].n));
    let swapped = 0;
    (function walk(t) {
      for (const [s, k] of t.kids) {
        const slot = P[t.n].sl.find((x) => x[0] === s), here = norm(P[k.n].s);
        if (!words.has(here) && !/magazine/.test(s)) {
          const others = D.filters[slot[2]].filter((x) => { const n = norm(P[x].s); return n.length > 3 && words.has(n) && !usual.some((u) => u.includes(n)); }); // "AR-15" on its own is just the start of a longer name
          if (others.length === 1 && !own.includes(others[0])) { own[own.indexOf(k.n)] = others[0]; swapped++; }
        }
        walk(k);
      }
    })(asIs(g, own));
    return { gun: P[g.p].id, own: swapped ? own.map((x) => P[x].id) : null, swapped };
  }
  // The slots on the gun as it stands, for putting a wrong guess right.
  function slotsOf(g, own) {
    const out = [];
    (function walk(t) {
      for (const s of P[t.n].sl || []) {
        const k = t.kids.find(([x]) => x === s[0]);
        if (!k && !/muzzle|stock|grip|handguard|scope|magazine|barrel/.test(s[0])) continue;
        out.push({ slot: k ? label(s[0], k[1].n) : /scope/.test(s[0]) ? "Sight" : (LABEL.find(([r]) => r.test(s[0])) || [0, "Part"])[1], n: k ? k[1].n : null, fits: D.filters[s[2]] });
        if (k) walk(k[1]);
      }
    })(asIs(g, own));
    return out;
  }
  const find = (id) => D.guns.findIndex((g) => P[g.p].id === id), indexes = (ids) => { near = near || new Map(P.map((p, i) => [p.id, i])); return ids.map((i) => near.get(i)).filter((x) => x !== undefined); };

  window.Guns = { ready: (mode, stamp) => from === mode + stamp, load, use, plan, ammoFor, recognise, find, indexes, needs, soonest, slotsOf, part: (n) => P[n], get data() { return D; } };
})();

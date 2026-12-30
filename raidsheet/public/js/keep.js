/* Keep list: every item your quests and hideout still need, and how many of each you've put aside. */
(function () {
  "use strict";
  const { state, db, set } = Store;
  // 0 active quests, 1 next hideout levels, 2 quests you can pick up, 3 everything after that
  const TIER = { tracked: 0, open: 2, locked: 3 };
  // Quests held back by something the game hides or you can't just walk up and take count as later.
  const heldBack = (q) => q.gate || q.prestige || (q.rep || []).length || (q.ll || []).some((x) => x[1] > 1) || (q.req || []).some(([, s]) => s.length === 1 && s[0] === "failed");
  const setKey = (ids) => ids.slice().sort().join();

  // A skipped station keeps its level: -1 is "skipped at 0", -3 is "skipped at 2".
  const level = (s) => { const v = state.hide[s.id] || 0; return v < 0 ? -v - 1 : v; };
  const skipped = (s) => (state.hide[s.id] || 0) < 0;
  const station = (id) => db.hideout.find((s) => s.id === id);
  const waitsFor = (l) => l.st.map(([id, n]) => [station(id), n]).filter(([s, n]) => s && level(s) < n);

  let memo = { sig: null, val: [] };
  function needs() {
    const sig = [db.stamp, state.mode, state.level, state.faction, state.tracked.join(), state.done.join(), state.failed.join(), state.objDone.join(), JSON.stringify(state.hide)].join("|");
    if (memo.sig === sig) return memo.val;
    const out = [];
    for (const q of db.quests) {
      let tier = Store.mine(q) ? TIER[Store.status(q)] : undefined;
      if (tier === undefined) continue; // finished, failed or the other side's
      if (tier === 2 && heldBack(q)) tier = 3;
      const keys = new Set();
      for (const o of q.obj) {
        if (o.opt || Store.objDone(q, o)) continue;
        // A key opens the door for every quest that needs it, so it's counted once under its own id.
        for (const any of o.k || []) {
          const k = setKey(any);
          if (!keys.has(k)) out.push({ id: any.slice().sort()[0], any, all: any, k, n: 1, key: true, q, o, tier });
          keys.add(k);
        }
        if (!o.keep) continue;
        const any = o.mark ? [o.mark] : o.items, all = o.every || any;
        out.push({ id: o.id, any, all, k: setKey(all), n: o.c || 1, fir: !!o.fir, q, o, tier });
      }
    }
    for (const s of db.hideout) {
      if (skipped(s)) continue;
      const at = level(s);
      for (const l of s.levels) {
        if (l.l <= at) continue;
        const tier = l.l === at + 1 && !waitsFor(l).length ? 1 : 3;
        for (const [id, n, fir] of l.it) out.push({ id: `${s.id}-${l.l}-${id}`, any: [id], all: [id], k: id, n, fir: !!fir, h: s, l: l.l, tier });
      }
    }
    out.sort((a, b) => a.tier - b.tier);
    memo = { sig, val: out };
    return out;
  }

  const have = (n) => Math.min(n.n, state.got[n.id] || 0);
  // One line per item. Found-in-raid ones stay apart, because a bought one won't do.
  function groups(list) {
    const by = new Map();
    for (const n of list) {
      const id = (n.key ? "key:" : n.fir ? "fir:" : "") + n.k;
      if (!by.has(id)) by.set(id, { id, any: n.any, all: n.all, fir: n.fir, key: n.key, needs: [] });
      by.get(id).needs.push(n);
    }
    return [...by.values()].map((g) => {
      const n = g.key ? 1 : g.needs.reduce((s, x) => s + x.n, 0), got = g.key ? have(g.needs[0]) : g.needs.reduce((s, x) => s + have(x), 0);
      return { ...g, n, got, left: n - got, tier: g.needs[0].tier, name: title(g) };
    });
  }
  function title(g) {
    if (g.all.length === 1) return Store.itemName(g.all[0]);
    if (g.all.length <= 3) return [...new Set(g.all.map(Store.itemShort))].join(" or ");
    const o = g.needs[0].o, d = o ? o.d.replace(/^Hand over |^Stash /, "").replace(/\bfound in raid /, "").replace(/^the (?=items? from|\w+ (electronic|component))/, "any ").replace(/ from the (.+) category$/, " from $1") : "";
    return d && !/^(the )?items?\b(?! from)/.test(d) ? d[0].toUpperCase() + d.slice(1) : `${Store.itemName(g.all[0])} or ${g.all.length - 1} others`;
  }

  // Counts fill the most urgent need first, and come back off the least urgent.
  function add(g, by) {
    const got = { ...state.got };
    let rest = Math.abs(by);
    for (const n of by > 0 ? g.needs : g.needs.slice().reverse()) {
      const now = Math.min(n.n, got[n.id] || 0), move = Math.min(rest, by > 0 ? n.n - now : now), to = by > 0 ? now + move : now - move;
      if (to) got[n.id] = to; else delete got[n.id];
      rest -= move;
      if (!rest) break;
    }
    set({ got });
  }

  const ofKind = (kind) => needs().filter((n) => (kind === "quests" ? n.q : kind === "hideout" ? n.h : true));
  function sections(kind) {
    const list = ofKind(kind);
    return [0, 1, 2, 3].map((t) => {
      const rows = groups(list.filter((n) => n.tier === t));
      for (const g of rows) if (!g.key) g.more = list.filter((n) => n.tier > t && !n.key && n.k === g.needs[0].k).reduce((s, n) => s + n.n - have(n), 0);
      return rows;
    });
  }
  const missing = (kind) => groups(ofKind(kind).filter((n) => n.tier < 2)).filter((g) => g.left).length;
  function search(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const says = (n) => (n.all.map((i) => (db.items[i] || []).slice(0, 2).join(" ")).join(" ") + " " + (n.q ? n.q.n : n.h.n)).toLowerCase();
    return groups(needs().filter((n) => { const t = says(n); return words.every((w) => t.includes(w)); }));
  }
  // The most urgent thing that still wants this item, for marking it elsewhere in the app.
  // Broad ones like "any medicine" don't count: something cheap will do for those.
  const wants = (id) => needs().find((n) => n.all.length <= 12 && have(n) < n.n && n.all.includes(id)) || null;
  const lacks = (n) => have(n) < n.n;
  const forStep = (o) => groups(needs().filter((n) => n.o === o && !n.key))[0] || null;
  const forLevel = (s, l) => groups(needs().filter((n) => n.h === s && n.l === l));

  // Building a level means the stations it depends on are built too, so fill those in.
  function build(s, l) {
    const hide = { ...state.hide }, also = [];
    const at = (x) => { const v = hide[x.id] || 0; return v < 0 ? -v - 1 : v; };
    const raise = (x, to) => {
      if (x !== s && at(x) >= to) return;
      hide[x.id] = to;
      if (x !== s) also.push(`${x.n} ${to}`);
      for (const y of x.levels) if (y.l <= to) for (const [id, n] of y.st) { const z = station(id); if (z) raise(z, n); }
    };
    if (level(s) === l && !skipped(s)) hide[s.id] = l - 1; else raise(s, l);
    // Those items went into the build, so they're not put aside any more.
    const got = Object.fromEntries(Object.entries(state.got).filter(([k]) => { const m = /^(\w{24})-(\d+)-/.exec(k), x = m && station(m[1]); return !x || +m[2] > at(x); }));
    set({ hide, got });
    return also;
  }
  const skip = (s) => set({ hide: { ...state.hide, [s.id]: skipped(s) ? level(s) : -level(s) - 1 } });
  const isSet = () => Object.keys(state.hide).length > 0;
  const startFresh = () => set({ hide: Object.fromEntries(db.hideout.map((s) => [s.id, 0])) });

  window.Keep = { lacks, needs, groups, sections, search, add, missing, wants, forStep, forLevel, level, skipped, waitsFor, build, skip, isSet, startFresh };
})();

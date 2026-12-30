/* Map drill: name a place, click where it is, see how far off you were. */
(function () {
  "use strict";
  const { state, db, set } = Store;
  const ROUNDS = 8;

  function pool(kind) {
    const m = db.map[state.map], art = MapView.art, out = [];
    if (kind !== "places") for (const e of m.extracts) {
      if (e.f === "scav" || e.only || !MapView.inside(e.p) || out.some((x) => x.n === e.n)) continue;
      out.push({ n: e.n, p: e.p, kind: "exit" });
    }
    if (kind !== "exits") {
      const seen = {};
      (art.labels || []).forEach((l) => (seen[l.t] = (seen[l.t] || 0) + 1));
      for (const l of art.labels || []) if (seen[l.t] === 1 && l.t.length > 2) out.push({ n: l.t, p: [l.p[0], 0, l.p[1]], kind: "place" });
    }
    return out;
  }
  function start(kind) {
    const all = pool(kind);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    set({ drill: { kind, map: state.map, list: all.slice(0, ROUNDS), at: 0, guess: null, off: [] }, floor: null, quest: null });
    MapView.fit();
    MapView.onPick(answer);
  }
  function answer(p) {
    const d = state.drill;
    if (!d || d.guess) return;
    const off = Geo.dist(p, d.list[d.at].p);
    set({ drill: { ...d, guess: p, off: d.off.concat(off) } });
    MapView.onPick(null);
  }
  function next() {
    const d = state.drill;
    if (d.at + 1 < d.list.length) {
      set({ drill: { ...d, at: d.at + 1, guess: null } });
      MapView.onPick(answer);
      return MapView.fit();
    }
    const avg = d.off.reduce((a, b) => a + b, 0) / d.off.length, key = d.map + "/" + d.kind;
    const old = state.best[key];
    set({ drill: null, drillResult: { ...d, avg, old, record: old === undefined || avg < old }, best: { ...state.best, [key]: old === undefined ? avg : Math.min(old, avg) } });
    MapView.onPick(null);
  }
  function stop() { MapView.onPick(null); set({ drill: null }); }
  // How good a guess is depends on the size of the map.
  function grade(m) { const g = MapView.grid; return m < g * 0.35 ? "Spot on" : m < g ? "Close" : m < g * 2.5 ? "Off" : "Lost"; }

  window.Drill = { pool, start, next, stop, grade };
})();

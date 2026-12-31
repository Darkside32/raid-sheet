/* Keeps this page in step with the server: your progress, the raid you're in, and where you are. */
(function () {
  "use strict";
  const { state, set } = Store;
  const me = Math.random().toString(36).slice(2);
  const post = (path, body) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }).then((r) => r.json());

  let waiting = {}, timer = null;
  Store.onProgress((patch) => {
    Object.assign(waiting, patch);
    clearTimeout(timer);
    timer = setTimeout(flush, 200);
  });
  function flush() {
    const patch = waiting; waiting = {};
    post("/api/progress", { mode: state.mode, patch, from: me }).catch(() => { waiting = { ...patch, ...waiting }; timer = setTimeout(flush, 2000); });
  }

  async function load(mode) {
    const r = await fetch("/api/data/" + mode);
    if (!r.ok) throw new Error("no data");
    Store.load(await r.json());
  }
  let where = "";
  function live(l) {
    const was = state.ready && state.live && state.live.app;
    if (was && l.app && l.app.v !== was.v) return renewed();
    if (was && state.getting && l.app && !l.app.getting) { // it's back, or it gave up
      set({ getting: false });
      if (l.app.back) window.App.toast({ long: true, title: `Version ${l.app.back} didn't start`, text: `You're back on version ${l.app.v}` });
    }
    l.skew = Date.now() - l.now;
    const at = l.raid ? l.raid.map : l.loading ? l.loading.map : null, sig = at + (l.raid ? l.raid.start : "");
    const patch = { live: l };
    if (!l.me) patch.me = null;
    set(patch);
    if (l.raid && at && sig !== where) set({ runAs: l.raid.scav ? "scav" : "pmc" });
    // Loading into a raid brings its map up by itself.
    if (l.raid && !l.raid.scav) requestAnimationFrame(Plan.lock); // the raid you planned is the one you're on
    if (at && sig !== where && state.follow && Store.db.map && Store.db.map[at]) {
      if (at !== state.map) window.App.go(at);
      // Straight to the plan if there's one to follow: a Scav run, or one raid out of several here.
      const planned = (l.raid && l.raid.scav) || state.tab === "plan" || (state.raidMin && Plan.current().raids.length > 1);
      set({ tab: planned ? "plan" : "quests", quest: null, filter: "tracked", ruler: null, layers: { ...state.layers, exits: !(l.raid && l.raid.scav), scavExits: !!(l.raid && l.raid.scav) } });
    }
    where = at ? sig : "";
  }
  function here(p, quiet) {
    const map = p.map || state.map;
    if (map !== state.map && Store.db.map[map]) window.App.go(map);
    set({ me: { ...p, map } });
    const raid = state.live && state.live.raid; // the first screenshot of a PMC raid is where its route starts
    if (raid && !raid.scav && raid.map === map && !(state.plan[map] || {}).start) Plan.setStart(p.p);
    requestAnimationFrame(() => {
      const f = MapView.floorOf(p.p);
      set({ floor: f < 0 ? null : f });
      if (quiet || !state.follow) return;
      if (Run.live()) set({ tab: "plan", quest: null, objective: null, open: null }); // a Scav run: bring up the route
      MapView.keep(p.p);
    });
    if (!quiet) setTimeout(Voice.here, 60); // once the route has caught up
  }

  function listen() {
    const es = new EventSource("/api/events"), on = (n, f) => es.addEventListener(n, (e) => f(JSON.parse(e.data)));
    es.onopen = () => set({ offline: false });
    es.onerror = () => set({ offline: true });
    on("live", live);
    on("me", (p) => here(p));
    on("progress", (p) => { if (p.mode === state.mode && p.from !== me) Store.adopt(p); });
    on("mode", async (m) => { if (m.mode !== state.mode) await boot(); });
    on("data", async (m) => { if (m.mode === state.mode) { await load(m.mode); MapView.refresh(); } });
    on("quest", (q) => window.App.questNews(q));
    on("mate", (m) => window.App.mateNews(m));
    on("ping", (x) => window.App.pingNews(x));
    on("ask", (x) => window.App.askNews(x));
  }
  // Says once what a new version brought. The message that there's a newer one to get is Newer, in app.js.
  function news(a) {
    if (!a || !a.v) return;
    let last = null; try { last = localStorage.getItem("raidsheet.version"); localStorage.setItem("raidsheet.version", a.v); } catch { return; }
    if (a.fresh && last !== String(a.v)) window.App.toast({ long: true, title: `Updated to version ${a.v}`, text: a.note || "You have the newest version" });
  }
  // The app has come back as another version, so this page needs its new files too. Anything you'd just ticked is saved first.
  async function renewed() {
    if (Object.keys(waiting).length) { clearTimeout(timer); await post("/api/progress", { mode: state.mode, patch: waiting, from: me }).catch(() => {}); waiting = {}; }
    location.reload();
  }
  let seen = false;
  async function boot() {
    const b = await fetch("/api/boot").then((r) => r.json());
    state.mode = b.progress.mode;
    await load(state.mode);
    Store.adopt(b.progress);
    b.live.skew = Date.now() - b.live.now;
    set({ ready: true, owner: b.owner, live: b.live, code: b.code || null });
    if (seen) MapView.refresh(); // the first time round, the screen opens the map itself once its panels are up
    seen = true;
    if (b.live.me) here(b.live.me, true);
    news(b.live.app);
  }
  const start = async () => { try { await boot(); listen(); } catch { set({ stuck: true }); setTimeout(start, 4000); } };
  window.Sync = { start, post, here };
})();

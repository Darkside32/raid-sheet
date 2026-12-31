/* The map itself: satellite, drawing, floors, heat, markers, route. Reads the store and redraws only what changed. */
(function () {
  "use strict";
  const { state, db, set } = Store;
  const face = (t) => `<img src="/a/${t}.webp" alt="">`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let map, slug, art, M, layers = {}, fitZoom = 2, home = null, svgEl = null, gridStep = 100;
  let version = 0, lifted = false; // for the 3D view: how many times something was redrawn, and whether it has taken over
  let artJob = 0, tilesOk = false, listeners = { pick: null };
  const drawn = {}, busy = { quests: [], exits: [], poi: [], route: [], hot: [], un: [], said: new Set() }; // busy: screen boxes that names have to keep clear of

  // Rotating here rather than in the projection keeps the sheet's axes square to the screen.
  const ll = (p) => { const [x, y] = Geo.rotate(p[0], p[p.length - 1], art ? art.rot : 180); return L.latLng(y, x); };
  const unll = (q) => Geo.rotate(q.lng, q.lat, -(art ? art.rot : 180));
  const boundsOf = (b) => L.latLngBounds(ll([b[0][0], b[0][1]]), ll([b[1][0], b[1][1]]));

  const whole = () => (art.svgBounds && !tilesOn() ? boundsOf(art.bounds).extend(boundsOf(art.svgBounds)) : boundsOf(art.bounds));

  // Maps with no published artwork still get a sheet: a grid sized to the places we know about.
  function artFor(s) {
    if (db.art[s]) return db.art[s];
    const m = db.map[s];
    const pts = [...m.pmc, ...m.scav, ...m.extracts.map((e) => e.p)];
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[2]), pad = 40;
    return {
      transform: [0.4, 0, 0.4, 0], rot: m.cardinal || 180, floors: [], labels: [], blank: true, minZoom: 0, maxZoom: 6,
      bounds: [[Math.max(...xs) + pad, Math.min(...zs) - pad], [Math.min(...xs) - pad, Math.max(...zs) + pad]],
    };
  }

  // Always measured on the map you've chosen, even in the moment before it's drawn.
  let edges = {};
  const inside = (p) => {
    const key = state.map + db.stamp, now = slug === state.map && art ? art : edges.key === key ? edges.art : (edges = { key, art: artFor(state.map) }).art;
    const [a, b] = now.bounds, m = 60;
    return p[0] >= Math.min(a[0], b[0]) - m && p[0] <= Math.max(a[0], b[0]) + m && p[2] >= Math.min(a[1], b[1]) - m && p[2] <= Math.max(a[1], b[1]) + m;
  };

  function open(next) {
    if (map) { map.stop().remove(); map = null; }
    if (!L.Canvas.prototype.kept) { const again = L.Canvas.prototype._redraw; L.Canvas.prototype.kept = true; L.Canvas.prototype._redraw = function () { if (this._ctx) again.call(this); }; } // a redraw can still be waiting after its map has gone
    lifted = false;
    slug = next; M = db.map[slug]; art = artFor(slug); svgEl = null; layers = {};
    for (const k in drawn) delete drawn[k];
    const [sx, mx, sy, my] = art.transform;
    const crs = L.extend({}, L.CRS.Simple, { transformation: new L.Transformation(sx, mx, -sy, my) });
    const el = document.getElementById("map");
    map = L.map(el, {
      crs, zoomSnap: 0.25, zoomDelta: 0.75, wheelPxPerZoomLevel: 90, zoomControl: false, attributionControl: false,
      minZoom: -2, maxZoom: (art.maxZoom || 6) + 1, zoomAnimation: !matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
    for (const [name, z] of [["grid", 180], ["photo", 190], ["frame", 195], ["art", 200], ["heat", 330], ["areas", 350], ["dots", 380], ["names", 450], ["route", 460], ["marks", 600], ["top", 650]]) {
      map.createPane(name).style.zIndex = z;
    }
    map.getPane("names").style.pointerEvents = "none";
    map.getPane("route").style.pointerEvents = "none";
    const b = boundsOf(art.bounds);
    map.fitBounds(b, { animate: false, padding: [12, 12] });
    fitZoom = map.getZoom();
    map.setMinZoom(fitZoom - 0.75);
    map.setMaxBounds(b.pad(0.6));
    for (const k of ["art", "grid", "heat", "names", "hot", "ruler", "hazards", "un", "zones", "dots", "poi", "unmk", "exits", "quests", "route", "mates", "pings", "door", "me", "drill"]) layers[k] = L.layerGroup().addTo(map);
    layers.canvas = L.canvas({ pane: "dots", padding: 0.3 });
    map.on("zoomend", () => { delete drawn.names; delete drawn.quests; delete drawn.exits; delete drawn.unmk; delete drawn.poi; delete drawn.hot; draw(); });
    map.on("click", (e) => tap(e.latlng));
    map.on("contextmenu", (e) => { const o = e.originalEvent; o.preventDefault(); const [x, z] = unll(e.latlng); window.App.pointAt([x, heightOn(x, z), z], o.clientX, o.clientY); });
    drawGrid();
    drawArt();
    draw();
  }

  // A height that belongs to the floor you're looking at, for a spot clicked on a flat map. 0 means the ground.
  function heightOn(x, z, f = state.floor) {
    for (const e of (f != null && art.floors[f] && art.floors[f].ext) || []) {
      const [lo, hi] = e.height, y = lo < -400 ? hi - 1 : lo + Math.min(1, (hi - lo) / 2);
      if (Geo.floorOf(art, [x, y, z]) === f) return y || 0.1;
    }
    return 0;
  }
  function tap(q) {
    const [x, z] = unll(q);
    if (state.ruler) return set({ ruler: state.ruler.concat([[x, 0, z]]) });
    if (listeners.pick) listeners.pick([x, 0, z]);
  }

  // --- artwork. "both" lays the drawing over the satellite photo; maps with only one of the two show that one.
  const drawings = {};
  function loadSvg(url) {
    return (drawings[url] = drawings[url] || fetch(url).then((r) => { if (!r.ok) throw new Error("missing drawing"); return r.text(); }).catch((e) => { delete drawings[url]; throw e; }));
  }
  const tilesOn = () => art.tiles && (!art.svg || state.base !== "drawing");
  const drawingOn = () => art.svg && (!art.tiles || state.base !== "satellite");

  function drawArt() {
    const job = ++artJob, el = document.getElementById("map");
    layers.art.clearLayers(); svgEl = null; tilesOk = false;
    el.classList.toggle("satellite", !!tilesOn());
    el.classList.toggle("both", !!(tilesOn() && drawingOn()));
    el.classList.toggle("blank", !!art.blank);
    el.classList.remove("tiles-failed");
    drawFloor();
    if (!drawingOn() || lifted) return;
    sheetOf(art).then((sheet) => {
      if (job !== artJob) return;
      svgEl = sheet;
      L.svgOverlay(svgEl, boundsOf(art.svgBounds || art.bounds), { pane: "art", className: "sheet" }).addTo(layers.art);
      drawFloor();
    }).catch(() => { if (job === artJob) document.getElementById("map").classList.add("tiles-failed"); });
  }
  // The drawing, cleaned up and cut to the playable area.
  function sheetOf(art) {
    return loadSvg(art.svg).then((text) => {
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      let node = doc.documentElement;
      if (node.nodeName !== "svg") node = new DOMParser().parseFromString(text, "text/html").querySelector("svg");
      node.querySelectorAll("script, foreignObject, #style_common").forEach((n) => n.remove());
      node.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((a) => /^on/i.test(a.name) && n.removeAttribute(a.name)));
      const out = document.importNode(node, true);
      out.removeAttribute("width"); out.removeAttribute("height");
      out.classList.add("sheet");
      cutOut(out);
      return out;
    });
  }
  // Where a drawing marks the playable area, cut the map to that shape. Otherwise edge the whole drawing.
  function cutOut(svg) {
    const make = (n, a) => { const e = document.createElementNS("http://www.w3.org/2000/svg", n); for (const k in a) e.setAttribute(k, a[k]); return e; };
    const lim = svg.querySelector(".map_border"), base = [...svg.children].find((g) => g.id === art.base);
    const ref = lim && (lim.querySelector("#border_path") || (lim.querySelector("use") && svg.querySelector("#the_ground")));
    const [x, y, w, h] = svg.getAttribute("viewBox").split(/[ ,]+/).map(Number);
    const d = ref ? ref.getAttribute("d") : `M${x} ${y}h${w}v${h}h${-w}z`;
    if (!base) return;
    svg.classList.toggle("indoor", !svg.querySelector(".land"));
    const clip = make("clipPath", { id: "cut" });
    clip.append(make("path", { d }));
    svg.prepend(clip);
    base.setAttribute("clip-path", "url(#cut)");
    base.before(make("path", { d, class: "rim under" }), make("path", { d, class: "ground" }));
    // Everything past the edge of the playable area fades back. The outline goes first: some start with a relative move.
    if (ref) base.before(make("path", { d: `${d} M${x - w * 2} ${y - h * 2}h${w * 5}v${h * 5}h${-w * 5}z`, class: "beyond", "fill-rule": "evenodd" }));
    base.after(make("path", { d, class: "rim" }));
  }
  function tiles(url, cls) {
    return L.tileLayer(url, {
      pane: "photo", tileSize: art.tileSize, bounds: boundsOf(art.bounds), minNativeZoom: art.minZoom, maxNativeZoom: art.maxZoom,
      minZoom: -3, maxZoom: 9, className: cls,
    // Maps have gaps where no tile exists, so only complain if nothing at all arrives.
    }).on("tileerror", () => { if (!tilesOk) document.getElementById("map").classList.add("tiles-failed"); })
      .on("tileload", () => { tilesOk = true; document.getElementById("map").classList.remove("tiles-failed"); });
  }
  // The photos range from near-black to midday, so each map's brightness is set from its own overview tile.
  const light = {};
  function expose() {
    const el = document.getElementById("map"), url = art.tiles.replace("{z}/{x}/{y}", "0/0/0");
    const use = (v) => el.style.setProperty("--light", v);
    if (light[url]) return use(light[url]);
    use(1.7);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 64, 64);
      const d = g.getImageData(0, 0, 64, 64).data, on = [];
      for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255; if (d[i + 3] > 200 && y > 0.04) on.push(y); }
      const mean = on.reduce((a, b) => a + b, 0) / (on.length || 1);
      light[url] = Math.max(0.85, Math.min(3, 0.46 / (mean || 0.2))).toFixed(2);
      if (art.tiles && url.startsWith(art.tiles.split("{")[0])) use(light[url]);
    };
    img.src = url;
  }
  const side = (id, x1, y1, x2, y2, r) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop stop-color="#0d0f0b"/><stop offset="1" stop-color="#0d0f0b" stop-opacity="0"/></linearGradient><rect ${r} fill="url(#${id})"/>`;
  const FRAME = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 100 100" preserveAspectRatio="none">${side("a", 0, 0, 1, 0, 'width="8" height="100"')}${side("b", 1, 0, 0, 0, 'x="92" width="8" height="100"')}${side("c", 0, 0, 0, 1, 'width="100" height="8"')}${side("d", 0, 1, 0, 0, 'y="92" width="100" height="8"')}</svg>`);
  function drawFloor() {
    const f = state.floor == null ? -1 : state.floor;
    const el = document.getElementById("map");
    el.classList.toggle("upstairs", f >= 0);
    layers.art.eachLayer((l) => { if (l instanceof L.TileLayer) layers.art.removeLayer(l); });
    if (lifted) return;
    if (tilesOn()) {
      expose();
      tiles(art.tiles, "tile-base").addTo(layers.art);
      if (!layers.art._frame || !layers.art.hasLayer(layers.art._frame)) layers.art._frame = L.imageOverlay(FRAME, boundsOf(art.bounds), { pane: "frame", interactive: false }).addTo(layers.art);
      if (f >= 0 && art.floors[f].tiles && !(drawingOn() && art.floors[f].svg)) tiles(art.floors[f].tiles, "tile-floor").addTo(layers.art);
    }
    if (!svgEl) return;
    const want = f >= 0 ? art.floors[f].svg : null;
    for (const g of svgEl.children) {
      if (g.nodeName !== "g" || !g.id) continue;
      const base = g.id === art.base || g.dataset.keepWithGroup === art.base;
      const on = want && (g.id === want || g.dataset.keepWithGroup === want);
      g.classList.toggle("f-base", base);
      g.classList.toggle("f-on", !!on);
      g.classList.toggle("f-off", !base && !on);
    }
    if (!tilesOn() && f >= 0 && !want && art.floors[f].tiles) tiles(art.floors[f].tiles, "tile-floor").addTo(layers.art);
  }

  // --- measured grid
  function drawGrid() {
    layers.grid.clearLayers();
    const [a, b] = art.bounds;
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
    const span = Math.max(x1 - x0, z1 - z0);
    gridStep = span > 650 ? 100 : span > 260 ? 50 : span > 120 ? 20 : 10;
    const o = { pane: "grid", className: "gridline", interactive: false, weight: 1 };
    // Runs well past the map, so the empty space around it still tells you distance.
    const X0 = Math.floor((x0 - span * 1.2) / gridStep) * gridStep, X1 = x1 + span * 1.2, Z0 = Math.floor((z0 - span * 1.2) / gridStep) * gridStep, Z1 = z1 + span * 1.2, lines = [];
    for (let x = X0; x <= X1; x += gridStep) lines.push([ll([x, Z0]), ll([x, Z1])]);
    for (let z = Z0; z <= Z1; z += gridStep) lines.push([ll([X0, z]), ll([X1, z])]);
    L.polyline(lines, o).addTo(layers.grid);
  }

  // --- helpers for markers
  function mark(p, html, cls, opts = {}) {
    const m = L.marker(ll(p), {
      pane: opts.pane || "marks", interactive: !!(opts.tip || opts.click), keyboard: !!opts.click, title: "", alt: opts.alt || "",
      zIndexOffset: opts.z || 0, icon: L.divIcon({ className: "mk " + cls, html, iconSize: null }),
    });
    m._spot = { p, html, cls, dir: opts.dir, tip: opts.tip, click: !!opts.click, alt: opts.alt, z: opts.z };
    if (opts.tip) m.bindTooltip(opts.tip, { direction: "top", offset: [0, opts.lift || -14], className: "tip", opacity: 1 });
    if (opts.click) m.on("click", (e) => { L.DomEvent.stop(e); state.ruler ? set({ ruler: state.ruler.concat([p]) }) : listeners.pick ? listeners.pick(p) : opts.click(e); });
    return m;
  }
  const once = (key, sig, fn) => { if (drawn[key] === sig) return; drawn[key] = sig; version++; fn(); };
  const tag = (p) => { const f = Geo.floorOf(art, p), cur = state.floor == null ? -1 : state.floor; return f === cur ? "" : `<b class="fl">${Geo.floorTag(art, f)}</b>`; };
  const floorNote = (p) => (art.floors.length ? `<small>${esc(Geo.floorName(art, Geo.floorOf(art, p)))}</small>` : "");
  const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

  const around = (q, r = 13) => { const at = map.latLngToContainerPoint(q); return [at.x - r, at.y - r, at.x + r, at.y + r]; };
  function drawNames() {
    layers.names.clearLayers();
    if (state.drill) return;
    const z = map.getZoom() - fitZoom, taken = [...busy.quests, ...busy.exits, ...busy.poi, ...busy.route, ...busy.hot, ...busy.un];
    const f = state.floor == null ? -1 : state.floor;
    const range = f < 0 ? art.height || [-1000, 1000] : (art.floors[f].ext || [])[0]?.height || [-1000, 1000];
    for (const l of art.labels.slice().sort((a, b) => (b.s || 100) - (a.s || 100))) {
      if (l.lo !== undefined || l.hi !== undefined) {
        const lo = l.lo ?? -1000, hi = l.hi ?? 1000;
        if (hi < range[0] || lo >= range[1]) continue;
      }
      const fs = Math.min(21, Math.max(9, ((l.s || 100) / 100) * (12 + z * 2.6)));
      if (((l.s || 100) < 60 && z < 1) || busy.said.has(l.t)) continue;
      const at = map.latLngToContainerPoint(ll([l.p[0], l.p[1]]));
      const wide = l.t.length * fs * 0.56, tall = fs * 1.1, turned = Math.abs(l.r || 0) > 45;
      const w = turned ? tall : wide, h = turned ? wide : tall;
      // Step aside for a marker or an exit name; if there's no clear spot close by, wait for more zoom.
      const box = [0, h / 2 + 15, -h / 2 - 15, h + 20, -h - 20].map((dy) => [at.x - w / 2, at.y - h / 2 + dy, at.x + w / 2, at.y + h / 2 + dy, dy]).find((b) => !taken.some((t) => overlap(t, b)));
      if (!box) continue;
      taken.push(box);
      mark([l.p[0], l.p[1]], `<span style="font-size:${fs.toFixed(1)}px;top:${box[4].toFixed(0)}px;transform:translate(-50%,-50%) rotate(${l.r || 0}deg)">${esc(l.t)}</span>`, "place", { pane: "names" }).addTo(layers.names);
    }
  }

  function drawHazards() {
    layers.hazards.clearLayers();
    if (!state.layers.hazards || state.drill) return;
    for (const h of M.hazards) {
      if (!inside(h.p)) continue;
      const sniper = h.t === "sniper";
      const tip = sniper ? "Sniper zone. You get shot for crossing it." : h.t === "minefield" ? "Minefield" : "Hazard";
      if (h.o) L.polygon(h.o.map((q) => ll(q)), { pane: "areas", className: sniper ? "hz sniper" : "hz mines", weight: 1.5 }).bindTooltip(tip, { sticky: true, className: "tip", opacity: 1 }).addTo(layers.hazards);
    }
  }

  function drawDots() {
    layers.dots.clearLayers();
    if (state.drill) return;
    const dot = (p, color, r, tip) => Object.assign(L.circleMarker(ll(p), { renderer: layers.canvas, radius: r, color: "#0b0c0e", weight: 1.5, fillColor: color, fillOpacity: 0.95 }), { _spot: Object.assign(p.slice(), { tip }) })
      .bindTooltip(tip, { className: "tip", opacity: 1, direction: "top", offset: [0, -4] }).on("click", (e) => { if (listeners.pick) { L.DomEvent.stop(e); listeners.pick(p); } }).addTo(layers.dots);
    if (scavStart()) M.start.filter(inside).forEach((p) => dot(p, "#ff9d5c", 6.5, `<b>Scav spawn</b><span>Click if you started here</span>${floorNote(p)}`).on("click", (e) => { L.DomEvent.stop(e); if (!listeners.pick) Run.startAt(p); }));
    else if (state.layers.scavs) M.scav.forEach((p) => dot(p, "#e08a56", 4, "Scavs spawn here"));
    state.loot.forEach((k) => (M.boxes[k] || []).forEach((p) => dot(p, Store.boxColor(k), 5.5, `<b>${esc(k)}</b>${floorNote(p)}`)));
    if (state.item && M.loose.i[state.item]) {
      M.loose.i[state.item].forEach((i) => dot(M.loose.p[i], "#58b4ff", 6, `<b>${esc(Store.itemName(state.item))}</b><span>Can spawn here</span>${floorNote(M.loose.p[i])}`));
    }
  }

  // --- the UN: where its soldiers stand in the season
  const scavPlan = () => state.tab === "plan" && Run.on() && !state.drill;
  const scavStart = () => scavPlan() && !Run.blocked(M) && (state.picking || !Run.current().start); // time to say where you spawned
  const unOn = () => (state.layers.un || scavPlan()) && !state.drill && !!M.un;
  const some = (w, one, many) => (w.x > 1 ? `${w.x} ${many}` : one);
  const count = (w) => (w.size[0] === w.size[1] ? w.size[0] : `${w.size[0]} to ${w.size[1]}`);
  const odds = (w) => (w.c < 1 ? `, in ${pct(w.c)} of raids` : "");
  const unWho = (w) => ({
    guards: `${count(w)} guards${odds(w)}`, snipers: `${count(w)} snipers${odds(w)}`, patrol: `Patrol of ${count(w)}${odds(w)}`,
    squad: `${some(w, "Squad", "squads")} of ${count(w)}. ${w.x > 1 ? "They come" : "Comes"} in later`,
  })[w.k];
  const headcount = (a) => { const n = [0, 1].map((i) => a.who.reduce((s, w) => s + w.size[i] * (w.x || 1), 0)); return n[0] === n[1] ? n[0] : `${n[0]} to ${n[1]}`; };
  const unName = (a) => "UN " + a.who.slice(0, 2).map((w) => w.k).join(" and ");
  function drawUn() {
    layers.un.clearLayers();
    if (!unOn()) return;
    for (const a of M.un.areas) if (a.o) L.polygon(a.o.map((q) => ll(q)), { pane: "areas", className: `un un-${a.who[0].k}${Plan.hostile() ? " angry" : ""}`, weight: 2, interactive: false }).addTo(layers.un);
  }
  // The soldiers can be anywhere in their area, so the marker sits wherever an exit or quest doesn't cover it.
  function clearSpot(a) {
    const c = [0, 1].map((i) => a.o.reduce((s, q) => s + q[i], 0) / a.o.length), taken = [...busy.exits, ...busy.quests];
    const spots = [a.p, [c[0], a.p[1], c[1]], ...a.o.filter((_, i) => i % 3 === 0).map((q) => [(c[0] + q[0]) / 2, a.p[1], (c[1] + q[1]) / 2])];
    return spots.find((p) => { const b = around(ll(p), 12); return !taken.some((t) => overlap(t, b)); }) || a.p;
  }
  // Drawn after exits and quests, so their names can keep clear of both.
  function drawUnMarks() {
    layers.unmk.clearLayers(); busy.un = [];
    if (!unOn()) return;
    const roomy = map.getSize().x > 700 || map.getZoom() > fitZoom + 0.7, angry = Plan.hostile();
    const all = M.un.areas.filter((a) => a.p).map((a, k) => ({ k, note: headcount(a), p: clearSpot(a), n: unName(a), short: "UN " + a.who[0].k, icon: "un", cls: angry ? " angry" : "",
      tip: `<b>UN, ${esc(a.n)}</b>${a.who.map((w) => `<span>${unWho(w)}</span>`).join("")}<span>${angry ? "Hostile to you this raid" : "Walk, and keep your gun down"}</span>${a.who.some((w) => w.k === "patrol") ? "<small>They walk around in this area. Nobody has published the exact path</small>" : ""}` }))
      .concat((Run.on() ? [] : M.un.found).map((f) => ({ p: f.p, n: f.n, icon: "flag", cls: " found", tip: `<b>${esc(f.n)}</b><span>${esc(f.d)}</span><span>${esc(f.q)}: ${esc(f.o)}</span><small>About here, going by player guides</small>` })));
    all.forEach((u) => busy.un.push(around(ll(u.p), 14)));
    all.forEach((u, i) => {
      const at = map.latLngToContainerPoint(ll(u.p)), own = busy.un[i];
      const taken = [...busy.quests, ...busy.exits, ...busy.route, ...busy.un.filter((b) => b !== own)];
      const fit = (n, w = 8 + n.length * 7 + (u.note ? 12 + String(u.note).length * 6.5 : 0)) => [["", at.x + 14, at.y - 11, at.x + 16 + w, at.y + 11], [" flip", at.x - 16 - w, at.y - 11, at.x - 14, at.y + 11], [" under", at.x - w / 2, at.y + 13, at.x + w / 2, at.y + 33]].find(([, ...b]) => !taken.some((t) => overlap(t, b)));
      let box = roomy && fit(u.n), name = u.n;
      if (roomy && !box && u.short) { name = u.short; box = fit(name); }
      if (box) busy.un.push(box.slice(1));
      const m = mark(u.p, `${Icon(u.icon)}${box ? `<i>${esc(name)}${u.note ? `<u>${u.note}</u>` : ""}</i>` : ""}`, `poi unmark${u.cls}${box ? box[0] : ""}`, { tip: u.tip }); m._spot.un = u.k; m.addTo(layers.unmk);
    });
  }

  function drawPoi() {
    layers.poi.clearLayers(); busy.poi = [];
    if (state.drill) return;
    const on = state.layers, add = (m) => { m.addTo(layers.poi); busy.poi.push(around(m.getLatLng())); };
    if (!scavPlan() && (on.spawns || state.picking)) M.pmc.filter(inside).forEach((p) => add(mark(p, Icon("spawn"), "poi spawn", { tip: `<b>PMC spawn</b><span>${state.picking ? "Click to start here" : "Players can start here"}</span>${floorNote(p)}`, click: () => startAt(p) })));
    M.sniper.length && on.scavs && M.sniper.forEach((p) => add(mark(p, Icon("cross"), "poi sniperscav", { tip: "<b>Sniper Scav</b>" })));
    const named = [];
    const nameFits = (p, text) => {
      const at = map.latLngToContainerPoint(ll(p)), box = [at.x - 13, at.y - 10, at.x + 24 + text.length * 7.6, at.y + 10];
      if (named.some((t) => overlap(t, box))) return false;
      return named.push(box) > 0;
    };
    if (on.bosses) for (const b of M.bosses) for (const s of b.spots) add(mark(s.p, `${b.img ? `<img src="${esc(b.img)}" alt="">` : Icon("boss")}${nameFits(s.p, b.n) ? `<i>${esc(b.n)}</i>` : ""}`, "poi boss", { tip: `<b>${esc(b.n)}</b><span>${bossOdds(b)}</span><span>${esc(s.n)}</span>`, lift: -20 }));
    if (on.locks) for (const l of M.locks) add(mark(l.p, Icon("key") + tag(l.p), "poi lockd" + (neededKeys().has(l.k) ? " need" : ""), { tip: `<b>${esc(Store.itemName(l.k))}</b>${l.w ? "<span>Needs the power on</span>" : ""}${floorNote(l.p)}` }));
    if (on.switches) for (const s of M.switches) add(mark(s.p, Icon("bolt") + tag(s.p), "poi switch", { tip: `<b>${esc(s.n)}</b>${floorNote(s.p)}` }));
    if (on.guns) for (const g of M.guns) add(mark(g.p, Icon("gun"), "poi", { tip: `<b>${esc(g.n)}</b><span>Mounted gun</span>` }));
    if (on.btr) for (const g of M.btr) add(mark(g.p, Icon("truck"), "poi", { tip: `<b>${esc(g.n)}</b><span>BTR stop</span>` }));
    if (on.transits) for (const t of M.transits) if (inside(t.p)) add(mark(t.p, `${Icon("transit")}<i>${esc(t.n)}</i>`, "poi transit", { tip: `<b>${esc(t.n)}</b>`, click: () => window.App.go(t.to) }));
  }
  const pct = (n) => Math.round(n * 100) + "%";
  function bossOdds(b) {
    let s = `${pct(b.c)} chance`;
    if (b.only) s += `, ${b.only.toLowerCase()} only`;
    if (b.alt) s += `, ${pct(b.alt[1])} in ${b.alt[0].toLowerCase()}`;
    return s;
  }
  function neededKeys() {
    const out = new Set();
    for (const id of state.tracked) { const q = db.quest[id]; if (q) for (const k of Store.keysFor(q, slug, true)) k.any.forEach((i) => out.add(i)); }
    return out;
  }

  function drawExits() {
    layers.exits.clearLayers(); busy.exits = []; busy.said = new Set();
    if (state.drill) return;
    const taken = [], scav = scavPlan(), plan = scav ? Run.current() : state.tab === "plan" && Plan.current();
    const pad = room(), limit = map.getSize().x - pad.paddingBottomRight[0], edge = pad.paddingTopLeft[0] - 10;
    // On a phone showing the whole map there's no room for names; zooming in brings them back.
    const roomy = map.getSize().x > 700 || map.getZoom() > fitZoom + 0.7;
    const show = M.extracts.filter((e) => inside(e.p) && (scav ? e.f !== "pmc" : (state.layers.exits && e.f !== "scav") || (state.layers.scavExits && e.f !== "pmc") || (plan && plan.exit === e)));
    // On a Scav run, the exits you've probably not been given fade back and leave the room to the others.
    const yours = scav && plan.start ? (plan.ticked ? plan.mine : plan.likely) : null, faint = (e) => yours && !yours.includes(e.n);
    show.sort((x, y) => (faint(x) ? 1 : 0) - (faint(y) ? 1 : 0) || x.sure - y.sure);
    for (const e of show) {
      const at = map.latLngToContainerPoint(ll(e.p));
      const note = e.eur ? `€${e.eur}` : e.tag || "", no = !scav && Plan.lacks(e), closed = no || Plan.shut(e);
      const wide = 30 + e.n.length * 6.9 + (closed ? (no ? 62 : 38) : note ? 8 + note.length * 6 : 0);
      const right = [at.x + 14, at.y - 10, at.x + wide, at.y + 10], left = [at.x - wide, at.y - 10, at.x - 14, at.y + 10];
      const hits = (b) => busy.quests.filter((t) => overlap(t, b)).length + ((b === right ? b[2] > limit : b[0] < edge) ? 50 : 0) + (taken.some((t) => overlap(t, b)) ? 900 : 0);
      const flip = hits(left) < hits(right), box = flip ? left : right;
      const room = roomy && hits(box) < 900 && !faint(e);
      if (room) taken.push(box);
      busy.exits.push([at.x - 12, at.y - 12, at.x + 12, at.y + 12]);
      if (room) { busy.exits.push(box); busy.said.add(e.n); }
      const chosen = plan && plan.exit === e;
      const who = { pmc: "PMCs only", scav: "Scavs only", shared: "PMCs and Scavs" }[e.f];
      const hint = exitHint(e);
      mark(e.p, `${Icon("exit")}${room || chosen ? `<i>${esc(e.n)}${closed ? `<u>${no ? "not yours" : "shut"}</u>` : note ? `<u>${esc(note)}</u>` : ""}</i>` : ""}${tag(e.p)}`, `exit by-${e.f}${e.un ? " un-run" : ""}${closed ? " shut" : ""}${chosen ? " chosen" : ""}${e.sure > 3 ? " asks" : ""}${faint(e) ? " faint" : ""}${flip ? " flip" : ""}`, {
        tip: `<b>${esc(e.n)}</b><span>${who}${e.only ? ". " + esc(e.only) + " only" : ""}</span>${hint ? `<span>${hint}</span>` : ""}${floorNote(e.p)}`,
        click: () => { if (scav) Run.pickExit(e.n); else if (state.tab === "plan" && e.f !== "scav") Plan.setExit(e.n); }, z: chosen ? 300 : 100,
      }).addTo(layers.exits);
    }
  }
  function exitHint(e) {
    if (/flare/i.test(e.n)) return e.need || "Fire a green flare first, or you get shot";
    if (/co-?op/i.test(e.n)) return "Needs a PMC and a Scav leaving together";
    const un = e.un ? (Plan.shut(e) ? "Run by the UN, so it's shut to you this raid." : "Run by the UN. Shut to you if they turn hostile.") : "";
    if (/v-ex/i.test(e.n)) return un ? `Car. Costs ${e.eur ? `€${e.eur}` : "euros"} in cash and leaves once. ${un}` : "Car. Costs roubles and leaves once";
    if (e.give) return `Costs ${e.give[1] > 1 ? e.give[1] + " × " : ""}${esc(Store.itemName(e.give[0]))}`;
    const ran = e.sure <= 2 && e.opens ? Plan.clock() : null;
    if (ran !== null) return ran >= e.opens ? "Should be open by now." : `Shut until about ${e.opens} minutes in, so ${Math.ceil(e.opens - ran)} more to go.`;
    return un || e.need || "";
  }

  // --- quests
  function questPoints() {
    const focus = state.quest || state.hover;
    let list = Store.questsOn(slug);
    if (state.tab === "loot") list = Store.questsOn(slug, "tracked");
    if (state.search.trim()) { const hit = new Set(Store.search(state.search).map((q) => q.id)); list = Store.questsOn(slug, "all").filter((q) => hit.has(q.id)); }
    if (state.tab === "plan") list = Run.on() ? [] : Plan.quests();
    for (const id of [state.quest, state.hover]) if (id && !list.some((q) => q.id === id) && db.quest[id]) list = list.concat(db.quest[id]);
    const out = [], other = new Map(); // in Plan: the other places a stop's step could be done
    if (state.tab === "plan" && !Run.on()) Plan.current().order.forEach((s, i) => s.jobs.forEach((j) => Plan.choices(j, s.p).others.forEach((c) => other.set(j.o.id + c.p.join(), { id: j.o.id, n: i + 1, p: c.p }))));
    for (const q of list) {
      const st = Store.status(q);
      for (const o of q.obj) {
        if (!o.pts || !o.pts[slug] || (o.opt && state.tab === "plan")) continue;
        const duo = state.tab === "plan" && state.duo ? Plan.who(q, o) : null;
        if ((duo ? !duo.me && !duo.pals.length : Store.objDone(q, o)) && focus !== q.id) continue;
        for (const s of o.pts[slug]) out.push({ q, o, or: other.get(o.id + s.p.join()), p: s.p, ring: s.o, pal: duo && !duo.me && duo.pals[0], st: duo ? "tracked" : st, on: focus === q.id, dim: focus && focus !== q.id });
      }
    }
    return out;
  }
  function drawQuests() {
    layers.quests.clearLayers(); layers.zones.clearLayers(); busy.quests = [];
    if (state.drill) return;
    const pts = questPoints(), groups = [];
    const plan = state.tab === "plan";
    // A quest right on an exit sits just above it, so both stay readable.
    const exitSpots = M.extracts.filter((e) => (state.layers.exits && e.f !== "scav") || (state.layers.scavExits && e.f !== "pmc")).map((e) => map.latLngToContainerPoint(ll(e.p)));
    pts.forEach((p) => { p.lift = p.p[1]; });
    pts.sort((a, b) => (b.on - a.on) || ((b.st === "tracked") - (a.st === "tracked")));
    for (const p of pts) {
      if (p.on && p.ring) L.polygon(p.ring.map((q) => ll(q)), { pane: "areas", className: "zone" + (state.objective === p.o.id ? " hot" : ""), weight: 2, interactive: false }).addTo(layers.zones);
      const at = map.latLngToContainerPoint(ll(p.p));
      if (!p.on && exitSpots.some((e) => Math.hypot(e.x - at.x, e.y - at.y) < 17)) { at.y -= 25; p.p = [...unll(map.containerPointToLatLng(at))]; p.p.splice(1, 0, p.lift); }
      const near = groups.find((g) => g.dim === p.dim && g.on === p.on && Math.hypot(g.at.x - at.x, g.at.y - at.y) < (p.on ? 16 : 25));
      if (near) near.items.push(p); else groups.push({ at, p: p.p, items: [p], on: p.on, dim: p.dim });
    }
    busy.quests = groups.map((g) => [g.at.x - 17, g.at.y - 17, g.at.x + 17, g.at.y + 17]);
    for (const g of groups) {
      const lead = g.items[0], quests = [...new Map(g.items.map((i) => [i.q.id, i.q])).values()];
      const mine = g.items.some((i) => i.st === "tracked") || g.on;
      const hot = g.items.some((i) => i.o.id === state.objective);
      const cls = `quest ${mine ? "mine" : "other"}${g.dim || (plan && !hot) ? " dim" : ""}${hot ? " hot" : ""}${!g.items.some((i) => i.pal) && g.items.every((i) => Store.objDone(i.q, i.o)) ? " ticked" : ""}${g.items.every((i) => i.pal) ? ` pal p${lead.pal.c}` : ""}`;
      const or = plan && !g.on && quests.length === 1 && lead.or; // somewhere else to do a stop you already have
      const inner = or ? `<span class="pin">${face(lead.q.t)}</span><i>${esc(lead.q.n)}<u>or here</u></i>` : mine
        ? `<span class="pin">${face(lead.q.t)}</span><span class="act">${quests.length > 1 ? quests.length : Icon(Store.GLYPH[lead.o.t] || "dot")}</span>`
        : `<span class="bang">${quests.length > 1 ? quests.length : "!"}</span>`;
      mark(lead.p, `${inner}${tag(lead.p)}`, cls + (or ? " orhere" : ""), {
        tip: questTip(g.items, lead, or), lift: mine ? -24 : -14, z: g.on ? 500 : mine ? 400 : 200, alt: quests.map((q) => q.n).join(", "),
        click: () => (or ? Plan.goTo(or.id, or.p) : window.App.pickFromMap(quests, lead)),
      }).addTo(layers.quests);
    }
  }
  function questTip(items, lead, or) {
    const shown = [...new Map(items.map((i) => [i.o.id, i])).values()], q = lead.q;
    const keys = Store.keysFor(q, slug).map((k) => Store.itemShort(k.any[0]));
    const far = state.me && state.me.map === slug ? `, ${Math.round(Geo.dist(state.me.p, lead.p))} m from you` : "";
    const where = art.floors.length ? Geo.floorName(art, Geo.floorOf(art, lead.p)) : "Here";
    return `<div class="qtip"><div class="qart" style="background-image:url(/a/${q.id}.webp)">${face(q.t)}<b>${esc(q.n)}</b></div>
      <p>${esc(lead.o.d)}${lead.o.c ? ` ×${lead.o.c}` : ""}</p><small>${esc(where)}${far}</small>${keys.length ? `<small class="k">${Icon("key")}${esc(keys.slice(0, 2).join(" or "))}</small>` : ""}
      ${or ? `<small>Stop ${or.n} already does this. Press to go here instead.</small>` : ""}${shown.slice(1, 4).map((i) => `<p class="also"><b>${esc(i.q.n)}</b> ${esc(i.o.d)}</p>`).join("")}${shown.length > 4 ? `<small>and ${shown.length - 4} more here</small>` : ""}</div>`;
  }

  // The way between stops, through doors and up stairs where that's been worked out; straight until then.
  const legsOf = (stops) => stops.slice(1).map((p, i) => [stops[i], p]);
  const course = (legs, stops) => (stops.length ? [ll(stops[0]), ...legs.flatMap(([a, b]) => { const w = Paths.leg(a, b); return w && w.parts.length ? Paths.flat(w).map(([x, z]) => L.latLng(-z, x)) : [ll(b)]; })] : []);
  // --- route
  function drawRoute() {
    layers.route.clearLayers(); busy.route = [];
    if (scavPlan()) return drawRun();
    const plan = state.tab === "plan" && !state.drill && Plan.current();
    if (!plan) return;
    const stops = [plan.start, ...plan.order.map((s) => s.p), plan.exit && plan.exit.p].filter(Boolean), legs = legsOf(stops), line = course(legs, stops);
    if (line.length > 1) {
      L.polyline(line, { pane: "route", className: "route-under", weight: 7, interactive: false }).addTo(layers.route);
      L.polyline(line, { pane: "route", className: "route", weight: 3.5, interactive: false, legs }).addTo(layers.route);
    }
    if (plan.start && !plan.me) mark(plan.start, Icon("spawn"), "start", { tip: "<b>Your start</b>", z: 600 }).addTo(layers.route);
    plan.order.forEach((s, i) => mark(s.p, `<em>${i + 1}</em>${s.jobs.length > 1 ? `<s>+${s.jobs.length - 1}</s>` : ""}${tag(s.p)}`, "stop" + (state.hoverStop === i ? " hot" : "") + (s.jobs.some((j) => j.me) ? "" : ` pal p${s.jobs[0].pals[0].c}`), {
      tip: s.jobs.map((j) => `<b>${esc(j.q.n)}</b><span>${esc(j.o.d)}</span>${j.pals.length ? `<span>${j.me ? "For you and " : "For "}${esc(Mates.list(j.pals.map((m) => m.name)))}</span>` : ""}`).join("") + floorNote(s.p), z: 700, lift: -16,
      click: () => { const quests = [...new Set(s.jobs.map((j) => j.q))]; if (quests.length > 1) window.App.pickFromMap(quests, s.jobs[0]); else set({ quest: quests[0].id, objective: s.jobs[0].o.id, tab: "quests" }); },
    }).addTo(layers.route));
    busy.route = [plan.start, ...plan.order.map((s) => s.p)].filter(Boolean).map((p) => around(ll(p), 17));
    if (plan.start) plan.rivals.forEach((r) => { const b = around(ll(r.p)); busy.route.push([b[0], b[1], b[2] + 50, b[3]]); });
    if (plan.start) plan.rivals.forEach((r) => mark(r.p, `${Icon("spawn")}<i>${Math.round(r.d)} m</i>`, "rival", { tip: `<b>Another PMC can start here</b><span>${Math.round(r.d)} m ${r.w} of you</span>`, z: 50 }).addTo(layers.route));
  }

  function drawRun() {
    const r = Run.current(), legs = legsOf(r.full), line = course(legs, r.full); // round the bends that keep it clear of the UN
    if (line.length > 1) {
      L.polyline(line, { pane: "route", className: "route-under", weight: 7, interactive: false }).addTo(layers.route);
      L.polyline(line, { pane: "route", className: "route", weight: 3.5, interactive: false, legs }).addTo(layers.route);
    }
    if (r.start && !state.me) mark(r.start, Icon("spawn"), "start", { tip: "<b>Your start</b>", z: 600 }).addTo(layers.route);
    // Two floors of one building would cover each other, so a number steps to the side of the ones before it.
    const put = [];
    const clear = (p) => {
      const at = map.latLngToContainerPoint(ll(p));
      const free = [[0, 0], [28, 0], [-28, 0], [0, 28], [0, -28], [28, 28], [-28, -28], [56, 0], [-56, 0]].map(([x, y]) => L.point(at.x + x, at.y + y)).find((q) => !put.some((o) => o.distanceTo(q) < 26)) || at;
      put.push(free);
      const [x, z] = unll(map.containerPointToLatLng(free));
      return free.equals(at) ? p : [x, p[1], z];
    };
    r.order.forEach((s, i) => mark(clear(s.p), `<em>${i + 1}</em>${tag(s.p)}`, "stop" + (state.hoverStop === i ? " hot" : ""), {
      tip: `<b>${esc(s.n)}</b><span>${s.boxes.slice(0, 4).map(([n, c]) => esc(Store.boxes(c, n))).join(", ")}</span>${s.loose ? `<span>${s.loose} loose loot spots</span>` : ""}${floorNote(s.p)}`, z: 700, lift: -16,
      click: () => { const f = Geo.floorOf(art, s.p); set({ floor: f < 0 ? null : f }); focus([s.p]); },
    }).addTo(layers.route));
    busy.route = [r.start, ...r.order.map((s) => s.p)].filter(Boolean).map((p) => around(ll(p), 17));
  }

  const facing = (p, d) => { if (!d) return 0; const a = map.latLngToContainerPoint(ll(p)), b = map.latLngToContainerPoint(ll([p[0] + d[0] * 50, 0, p[2] + d[1] * 50])); return Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI; };
  function drawMates() {
    layers.mates.clearLayers();
    if (state.drill) return;
    for (const m of Mates.on(slug)) {
      const c = Mates.colour(m), old = Mates.since(m.me.at), other = Mates.apart(m), r = `style="transform:rotate(${facing(m.me.p, m.me.dir).toFixed(0)}deg)"`;
      if (m.trail.length > 1) L.polyline(m.trail.map((p) => ll(p)), { pane: "route", className: `trail pal p${m.c}`, color: c, weight: 3, interactive: false }).addTo(layers.mates);
      mark(m.me.p, `${m.me.dir ? `<span class="look" ${r}></span>` : ""}<span class="arrow" ${r}>${Icon("here")}</span><i>${esc(m.name)}${old > 2 ? `, ${old} min` : ""}</i>${tag(m.me.p)}`, `me pal p${m.c}${old > 9 || other ? " old" : ""}`, { pane: "top", z: 850, dir: m.me.dir,
        tip: `<b>${esc(m.name)}</b><span>${Mates.ago(m.me.at)}</span>${other ? "<span>In a different raid from yours</span>" : ""}${floorNote(m.me.p)}` }).addTo(layers.mates);
    }
  }

  function drawPings() {
    layers.pings.clearLayers();
    if (state.drill) return;
    for (const x of Mates.pings(slug)) {
      const [icon, what] = Mates.PINGS[x.k], old = Mates.since(x.at), fresh = Date.now() - x.at < 9e3;
      mark(x.p, `<span class="pip${fresh ? " new" : ""}">${Icon(icon)}</span><i>${esc(x.me ? what : `${x.name}: ${what}`)}${old ? `, ${old} min` : ""}</i>${x.p[1] ? tag(x.p) : ""}`, `ping k-${x.k}${x.me ? "" : ` pal p${x.c}`}`, { pane: "top", z: 900, alt: x.me ? `${what}. Take it off the map` : `${x.name}: ${what}`,
        tip: `<b>${esc(x.me ? what : `${x.name}: ${what}`)}</b><span>${Mates.ago(x.at)}</span>${x.me ? "<span>Click to take it off</span>" : ""}`, click: () => (x.me ? window.App.unping(x.i) : focus([x.p], { out: 1 })) }).addTo(layers.pings);
    }
  }

  // The door you asked to be shown, so it stands out from every other lock.
  function drawDoor() {
    layers.door.clearLayers();
    if (state.drill || !state.door || state.door.map !== slug) return;
    const fresh = Date.now() - state.door.at < 5e3, off = () => window.Store.set({ door: null });
    for (const p of state.door.pts) mark(p, `<span class="pip${fresh ? " new" : ""}">${Icon("key")}</span><i>${esc(state.door.name)}</i>${tag(p)}`, "ping k-door", { pane: "top", z: 950, alt: `${state.door.name}. Take it off the map`, tip: `<b>${esc(state.door.name)}</b><span>Click to take it off</span>`, click: off }).addTo(layers.door);
  }

  function drawMe() {
    layers.me.clearLayers();
    if (!state.me || state.me.map !== slug || state.drill) return;
    const a = map.latLngToContainerPoint(ll(state.me.p)), d = state.me.dir;
    let deg = 0;
    if (d) { const b = map.latLngToContainerPoint(ll([state.me.p[0] + d[0] * 50, 0, state.me.p[2] + d[1] * 50])); deg = Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI; }
    const trail = (state.live && state.live.trail) || [];
    if (trail.length > 1) L.polyline(trail.map((p) => ll(p)), { pane: "route", className: "trail", weight: 3, interactive: false }).addTo(layers.me);
    const next = Plan.next();
    const way = next && state.tab !== "plan" && course([[state.me.p, next.p]], [state.me.p]); if (way) L.polyline(way, { pane: "route", className: "lead-under", weight: 6, interactive: false }).addTo(layers.me);
    if (way) L.polyline(way, { pane: "route", className: "lead", weight: 2.5, interactive: false, legs: [[state.me.p, next.p]] }).addTo(layers.me);
    mark(state.me.p, `<span class="look" style="transform:rotate(${deg.toFixed(0)}deg)"></span><span class="arrow" style="transform:rotate(${deg.toFixed(0)}deg)">${Icon("here")}</span>${tag(state.me.p)}`, "me", { pane: "top", tip: `<b>You are here</b>${floorNote(state.me.p)}`, z: 900 }).addTo(layers.me);
  }

  // --- where the loot is
  const heatOn = () => (state.layers.heat || state.tab === "loot") && !state.drill && db.hot[slug];
  function heatImage(h) {
    const b = whole(), w = b.getWest(), n = b.getNorth(), wide = b.getEast() - w, tall = n - b.getSouth();
    const k = Math.min(3, 640 / Math.max(wide, tall)), W = Math.ceil(wide * k), H = Math.ceil(tall * k), r = h.reach * 0.62 * k, R = Math.ceil(r * 2.6);
    const sum = new Float32Array(W * H);
    for (const [x, z, v] of h.heat) {
      const q = ll([x, 0, z]), cx = (q.lng - w) * k, cy = (n - q.lat) * k;
      for (let j = Math.max(0, Math.floor(cy - R)); j < Math.min(H, cy + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i < Math.min(W, cx + R); i++) {
        sum[j * W + i] += v * Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / (2 * r * r));
      }
    }
    const top = Float32Array.from(sum).sort()[Math.floor(sum.length * 0.996)] || 1;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), px = g.createImageData(W, H);
    const ramp = [[0.1, 110, 26, 96, 0], [0.3, 158, 32, 92, 0.42], [0.6, 236, 84, 38, 0.6], [1, 255, 224, 120, 0.82]];
    for (let i = 0; i < sum.length; i++) {
      const t = Math.min(1, Math.pow(sum[i] / top, 0.8));
      if (t <= 0.1) continue;
      let a = 0; while (a < 2 && t > ramp[a + 1][0]) a++;
      const A = ramp[a], B = ramp[a + 1], f = (t - A[0]) / (B[0] - A[0]), m = (q) => A[q] + (B[q] - A[q]) * f;
      px.data.set([m(1), m(2), m(3), m(4) * 255], i * 4);
    }
    g.putImageData(px, 0, 0);
    return L.imageOverlay(c.toDataURL(), b, { pane: "heat", className: "heat", interactive: false });
  }
  function drawHeat() {
    layers.heat.clearLayers();
    if (heatOn()) heatImage(db.hot[slug]).addTo(layers.heat);
  }
  function drawHot() {
    layers.hot.clearLayers(); busy.hot = [];
    // Close up, the heat thins out so the rooms underneath stay readable.
    map.getPane("heat").style.opacity = Math.max(0.38, Math.min(1, 1 - (map.getZoom() - fitZoom) * 0.27));
    if (!heatOn()) return;
    const taken = [], box = (at, x0, x1) => [at.x + x0, at.y - 13, at.x + x1, at.y + 13];
    db.hot[slug].spots.forEach((s) => taken.push(box(map.latLngToContainerPoint(ll(s.p)), -14, 14)));
    db.hot[slug].spots.forEach((s, i) => {
      const on = state.spot === i, at = map.latLngToContainerPoint(ll(s.p)), w = 30 + s.n.length * 8;
      const place = [["", box(at, 15, w)], ["flip", box(at, -w, -15)]].find(([, b]) => !taken.some((t) => overlap(t, b)));
      if (place) taken.push(place[1]);
      busy.hot.push(taken[i], ...(place ? [place[1]] : [])); busy.said.add(s.n);
      if (on) L.circle(ll(s.p), { pane: "areas", radius: s.r, className: "hotring", weight: 2, interactive: false }).addTo(layers.hot);
      mark(s.p, `<em>${i + 1}</em>${place || on ? `<i>${esc(s.n)}</i>` : ""}`, `hotspot ${on ? "on " : ""}${place ? place[0] : ""}`, { z: on ? 20000 : (10 - i) * 1000, lift: -18,
        tip: `<b>${esc(s.n)}</b><span>${s.boxes.slice(0, 3).map(([n, c]) => esc(Store.boxes(c, n))).join(", ")}</span><span>${s.loose} loose loot spots</span>`,
        click: () => window.App.openSpot(i) }).addTo(layers.hot);
    });
  }

  // --- ruler
  function drawRuler() {
    layers.ruler.clearLayers();
    const r = state.ruler;
    if (!r || !r.length) return;
    if (r.length > 1) L.polyline(r.map((p) => ll(p)), { pane: "route", className: "rule", weight: 2.5, interactive: false }).addTo(layers.ruler);
    let sum = 0;
    r.forEach((p, i) => { if (i) sum += Geo.dist(r[i - 1], p); mark(p, i ? `<i>${Math.round(sum)} m</i>` : "", "ruled", { z: 950 }).addTo(layers.ruler); });
  }

  function drawDrill() {
    layers.drill.clearLayers();
    const d = state.drill;
    if (!d || !d.guess) return;
    const q = d.list[d.at];
    L.polyline([ll(d.guess), ll(q.p)], { pane: "route", className: "miss", weight: 2, interactive: false }).addTo(layers.drill);
    mark(d.guess, Icon("close"), "guess", {}).addTo(layers.drill);
    mark(q.p, `${Icon(q.kind === "exit" ? "exit" : "flag")}<i>${esc(q.n)}</i>`, "answer", { z: 500 }).addTo(layers.drill);
  }

  function draw() {
    if (!map) return;
    const s = state, f = s.floor, on = JSON.stringify(s.layers), z = map.getZoom(), dr = !!s.drill;
    const quests = [s.quest, s.hover, s.objective, s.filter, s.kappa, s.search, s.tab, JSON.stringify(s.me), s.level, s.faction, s.tracked.length, s.done.length, s.objDone.length, f, dr, z, s.runAs].join("|") + s.tracked.join() + (s.without || []).join() + Plan.duoSig();
    const planSig = s.tab + JSON.stringify(s.plan[slug] || 0) + (s.without || []).join() + s.tracked.join() + s.objDone.length + s.done.length + (s.hoverStop ?? "") + f + dr + JSON.stringify(s.me) + s.runAs + s.runMin + JSON.stringify(s.got).length + Plan.duoSig() + ((s.live && s.live.raid && s.live.raid.start) || "") + db.stamp + (s.ready && !dr ? "n" + Plan.current().n : "");
    const wayTick = s.wayTick || 0;
    once("art", s.base, drawArt);
    once("floor", String(f), drawFloor);
    once("hazards", on + dr, drawHazards);
    once("dots", [on, s.loot.join(), s.item, dr, scavStart()].join("|"), drawDots);
    once("un", on + dr + Plan.hostile() + unOn(), drawUn);
    once("poi", on + f + dr + s.picking + s.tracked.join() + scavPlan(), drawPoi);
    once("quests", (s.tab === "plan" ? planSig + s.raidMin : "") + quests + s.layers.exits + s.layers.scavExits, drawQuests);
    once("exits", [on, z, dr, planSig, s.filter, s.search, s.quest].join(), drawExits);
    once("route", [planSig, scavPlan() ? z : "", wayTick].join(), drawRoute);
    once("unmk", [on, z, dr, planSig, quests].join(), drawUnMarks);
    once("hot", String(!!heatOn()) + s.spot + db.stamp + z, drawHot);
    once("names", [f, z, dr, on, !!heatOn(), planSig, s.filter, s.search, s.quest].join(), drawNames);
    once("me", [JSON.stringify(s.me), dr, s.tab, s.tracked.join(), s.objDone.length, s.done.length, JSON.stringify(s.plan[slug] || 0), z, s.runAs, s.runMin, wayTick, planSig].join(), drawMe);
    once("mates", JSON.stringify(Mates.on(slug).map((m) => [m.id, m.name, m.me, m.trail.length, Mates.since(m.me.at), Mates.apart(m)])) + f + dr + z, drawMates);
    once("pings", JSON.stringify(Mates.pings(slug).map((x) => [x.i, x.name, x.c, Mates.since(x.at)])) + f + dr, drawPings);
    once("door", JSON.stringify(state.door) + f + dr, drawDoor);
    once("heat", String(!!heatOn()) + db.stamp, drawHeat);
    once("ruler", JSON.stringify(s.ruler || 0), drawRuler);
    once("drill", JSON.stringify(s.drill), drawDrill);
    document.getElementById("map").classList.toggle("aim", !!(listeners.pick || s.ruler));
  }

  function startAt(p) { Plan.setStart(p); }

  function focus(points, opts = {}) {
    if (!map || !points.length) return;
    if (lifted) return Deep.focus(points, opts);
    const b = L.latLngBounds(points.map((p) => ll(p))), pad = room();
    const cap = Math.min(fitZoom + 2.75, (art.maxZoom || 6) + 0.5) - (opts.out || 0);
    const z = points.length === 1 ? cap : Math.min(cap, map.getBoundsZoom(b.pad(0.35), false, L.point(pad.paddingTopLeft).add(pad.paddingBottomRight)));
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shift = L.point(pad.paddingBottomRight).subtract(pad.paddingTopLeft).divideBy(2);
    const c = map.unproject(map.project(b.getCenter(), z).add(shift), z);
    map.flyTo(c, z, { animate: !calm, duration: opts.quick ? 0.35 : 0.6 });
  }

  // A new screenshot never changes the zoom. If the spot has gone off screen, the map slides over to it.
  function keep(p) {
    if (!map) return;
    if (lifted) return Deep.keep(p);
    const at = map.latLngToContainerPoint(ll(p)), size = map.getSize(), pad = room();
    if (clear(at.x, at.y, size.x, size.y)) return;
    const mid = L.point(pad.paddingTopLeft).add(size.subtract(pad.paddingBottomRight)).divideBy(2);
    map.panBy(at.subtract(mid), { animate: !matchMedia("(prefers-reduced-motion: reduce)").matches, duration: 0.35 });
  }
  // Is this point on screen, clear of the panels and the very edge?
  function clear(x, y, w, h) { const { paddingTopLeft: a, paddingBottomRight: b } = room(); return x > a[0] + 24 && x < w - b[0] - 24 && y > a[1] + 24 && y < h - b[1] - 24; }

  // Returns true when a different map was opened, so the page can settle its size afterwards.
  function sync() {
    if (state.map !== slug) { open(state.map); return true; }
    draw();
    Deep.follow();
    return false;
  }
  // Leave space for the panels that float over the map's right edge.
  function room() {
    const side = document.querySelector(".side"), rail = document.querySelector(".rail"), wide = innerWidth > 760, clear = state.bare;
    return wide ? { paddingTopLeft: [(side && !clear ? side.offsetWidth : 0) + 28, 30], paddingBottomRight: [(rail && !clear ? Math.max(rail.offsetWidth, art && art.floors.length ? 104 : 0) : 0) + 24, 96] } : { paddingTopLeft: [10, 14], paddingBottomRight: [art && art.floors.length ? 98 : 56, 70] };
  }
  function settle() {
    map.invalidateSize({ animate: false });
    map.setMinZoom(-3);
    const snap = map.options.zoomSnap;
    map.options.zoomSnap = 0; // fill the space exactly instead of rounding down to a zoom step
    map.fitBounds(whole(), { animate: false, ...room() });
    map.options.zoomSnap = snap;
    home = map.getCenter();
    fitZoom = map.getZoom();
    map.setMinZoom(fitZoom - 0.75);
    delete drawn.names; delete drawn.quests; delete drawn.exits; delete drawn.unmk; delete drawn.poi; delete drawn.hot;
    if (lifted) map.setView(home, fitZoom + 3, { animate: false });
    draw();
    Deep.follow();
  }
  // In 3D the flat map carries on out of sight, zoomed right in so every marker is worked out on its own.
  function lift(on, back) {
    if (!map || lifted === on) return;
    lifted = on; delete drawn.art; delete drawn.floor;
    if (on) { artJob++; layers.art.clearLayers(); map.setView(map.getCenter(), fitZoom + 3, { animate: false }); }
    else if (!back || back.whole) settle();
    else { settle(); const [x, z] = back.at, free = map.getSize().x - room().paddingTopLeft[0] - room().paddingBottomRight[0]; map.setView(L.latLng(-z, x), Math.max(fitZoom, Math.log2(free / back.wide / Math.abs(art.transform[0]))), { animate: false }); }
    draw();
  }
  const parts = () => ({
    art, layers, version, room, lift, taking: () => !!(listeners.pick || state.ruler), sheet: () => sheetOf(art), tap: (x, z) => tap(L.latLng(-z, x)),
    view: () => { const c = map.getCenter(), free = map.getSize().x - room().paddingTopLeft[0] - room().paddingBottomRight[0]; return { at: [c.lng, -c.lat], wide: free / 2 ** map.getZoom() / Math.abs(art.transform[0]) }; },
  });

  window.MapView = {
    sync, settle, draw, focus, keep, clear, parts, exitHint, bossOdds, unWho, inside: (p) => inside(p),
    // New data for the same map: redraw everything but keep the view where it is.
    refresh: () => { if (!map || state.map !== slug) return sync(); M = db.map[slug]; for (const k in drawn) if (k !== "art" && k !== "floor") delete drawn[k]; draw(); Deep.follow(); },
    zoom: (d) => (lifted ? Deep.zoom(d) : map && map.setZoom(map.getZoom() + d)),
    fit: () => { if (!map) return; if (lifted) return Deep.fit(); const snap = map.options.zoomSnap; map.options.zoomSnap = 0; map.flyToBounds(whole(), { ...room(), duration: 0.5 }); map.options.zoomSnap = snap; },
    heightOn: (x, z, f) => heightOn(x, z, f),
    onPick: (fn) => { listeners.pick = fn; draw(); },
    get art() { return art; }, get grid() { return gridStep; },
    floorOf: (p) => Geo.floorOf(art, p),
    // How many quest spots are on each floor.
    questFloors: () => { const n = {}; if (map && state.map === slug && art && art.floors.length) for (const k of new Set(questPoints().filter((q) => !q.dim && (!state.deep || state.apart == null || Deep.holds(q.p))).map((q) => q.o.id + "|" + Geo.floorOf(art, q.p)))) { const f = k.split("|")[1]; n[f] = (n[f] || 0) + 1; } return n; },
    north: () => M.cardinal - art.rot,
    // If the whole map was showing, keep it that way at the new size. Otherwise leave the view alone.
    resize: () => {
      if (!map) return;
      if (lifted) { map.invalidateSize({ animate: false }); return Deep.resize(); }
      const still = home && Math.abs(map.getZoom() - fitZoom) < 0.01 && map.latLngToContainerPoint(home).distanceTo(map.getSize().divideBy(2)) < 4;
      if (still) settle(); else map.invalidateSize();
    },
  };
})();

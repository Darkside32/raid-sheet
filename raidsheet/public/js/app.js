/* Interface: quest panel, tool rail, raid strip and the map picker. */
(function () {
  "use strict";
  const { html, render, useState, useEffect, useRef, useReducer } = htmPreact;
  const { state, db, set } = Store;

  const SHORT = { "streets-of-tarkov": "Streets", "the-lab": "Labs", "the-labyrinth": "Labyrinth" };
  const MODE = { "pvp-season": "Season", regular: "Regular", pve: "PvE" };
  const short = (m) => (m ? SHORT[m.slug] || m.name : "");
  const num = (n) => Math.round(n).toLocaleString("en-GB");
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const I = ({ n }) => html`<span class="i" dangerouslySetInnerHTML=${{ __html: Icon(n) }} />`;
  const gone = (e) => { e.target.style.visibility = "hidden"; };
  const Face = ({ t, s }) => html`<img class="face" src=${`/a/${t}.webp`} width=${s} height=${s} alt="" onError=${gone} />`;
  const Cell = ({ id, n, on, note, want }) => html`<span class=${"cell" + (on ? " on" : "") + (want ? " want" : "")} title=${Store.itemName(id) + (want ? `. Keep it for ${want.q ? want.q.n : `${want.h.n} ${want.l}`}${want.tier === 3 ? ", later on" : ""}` : "")}><img src=${`/a/${id}-grid-image.webp`} alt=${Store.itemName(id)} loading="lazy" onError=${gone} />${n > 1 ? html`<b>${num(n)}</b>` : null}${note ? html`<i>${note}</i>` : null}</span>`;
  const here = () => db.map[state.map];
  const { GunTab } = Bench({ I, Face, num });
  const { StashAsk, StashBoard } = Stash.screen({ I, Face, num, plural, openQuest: (id) => openQuest(id), toast: (t) => toast(t) });
  const { Ways, Lookup, PalList, ForPal, Crafts } = Finder.screen({ I, Cell, num, plural, short: (m) => short(m), openQuest: (id) => openQuest(id), showDoor: (...a) => showDoor(...a) });
  const layer = (k) => set({ layers: { ...state.layers, [k]: !state.layers[k] } });
  const Pals = MatesUI({ I, short, plural, go: (s) => go(s), toast: (t) => toast(t), askFor: (s) => askFor(s) });
  function useTick(ms) { const [, t] = useReducer((x) => x + 1, 0); useEffect(() => { const i = setInterval(t, ms); return () => clearInterval(i); }, []); }

  // --- actions shared with the map
  function go(slug, keepQuest) {
    if (!db.map[slug]) return;
    const q = state.quest && db.quest[state.quest];
    if (state.drill) Drill.stop();
    MapView.onPick(null);
    set({ map: slug, floor: null, objective: null, hover: null, picking: false, aiming: false, pinging: null, drillResult: null, item: null, stack: null, spot: null, ruler: null, open: null,
      loot: state.loot.filter((k) => db.map[slug].boxes[k]), quest: keepQuest || (q && q.maps.includes(slug)) ? state.quest : null });
    if (state.quest) requestAnimationFrame(() => showQuest(db.quest[state.quest]));
  }
  const spotsOf = (q, o) => (o ? [o] : q.obj.filter((o) => !Store.objDone(q, o))).flatMap((o) => ((o.pts && o.pts[state.map]) || []).map((s) => s.p));
  function showSpots(pts) {
    if (!pts.length) return;
    const floors = [...new Set(pts.map(MapView.floorOf))];
    if (floors.length === 1) set({ floor: floors[0] < 0 ? null : floors[0] });
    MapView.focus(pts);
  }
  function showDoor(slug, pts, name) { if (slug !== state.map) go(slug); set({ layers: { ...state.layers, locks: true }, door: { map: slug, pts, name, at: Date.now() } }); requestAnimationFrame(() => showSpots(pts)); }
  const showQuest = (q) => showSpots(spotsOf(q));
  function openQuest(id, objective) {
    const q = db.quest[id];
    if (!q) return;
    set({ quest: id, objective: objective || null, hover: null, tab: "quests", item: null, open: null, bare: false });
    if (q.maps.length && !q.maps.includes(state.map)) return; // stay put; the detail offers the switch
    if (!objective) showQuest(q);
  }
  const leave = () => { set({ quest: null, objective: null, item: null, floor: null }); MapView.fit(); };
  function pickFromMap(quests, lead) {
    if (quests.length === 1) return openQuest(quests[0].id, lead.o.id);
    set({ stack: quests.map((q) => q.id), quest: null, tab: "quests", search: "", bare: false });
  }
  function openSpot(i) {
    set({ spot: state.spot === i ? null : i, tab: "loot", bare: false });
    if (state.spot === i) { MapView.focus([db.hot[state.map].spots[i].p], { out: 0.9 }); requestAnimationFrame(() => document.getElementById("spot" + i)?.scrollIntoView({ block: "nearest", behavior: "smooth" })); }
  }
  function toast(t) {
    const id = Math.random();
    set({ toasts: state.toasts.concat({ id, ...t }).slice(-3) });
    setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== id) }), t.long ? 9000 : 5000);
  }
  function questNews(e) {
    const q = db.quest[e.id];
    toast({ long: true, id2: e.id, art: q ? e.id : null, title: { started: "New quest", finished: "Quest finished", failed: "Quest failed" }[e.what], text: q ? q.n : "A quest that isn't in the quest data yet", open: q ? e.id : null });
  }
  function mateNews(m) {
    if (m.new) toast({ title: "Linked", text: `You and ${m.name} can see each other` });
    else if (m.map && m.map !== m.was && db.map[m.map]) toast({ title: m.name, text: `Going into ${short(db.map[m.map])}` });
  }
  const withMe = (id) => { const l = Mates.having(id); return l.length ? html`<span class="also">${Mates.list(l.map((m) => m.name))} ${l.length > 1 ? "have" : "has"} it too</span>` : null; };
  function trackIt(q) {
    const n = Store.track(q.id);
    if (n) toast({ title: `Added ${q.n}`, text: `Marked ${plural(n, "earlier quest")} as done.` });
  }
  // A screenshot file you hand over yourself. Its name says where you stood; the picture itself isn't opened.
  function place(file) {
    const hit = Geo.readScreenshot(file.name || "");
    if (hit) Sync.here({ ...hit, map: state.map, at: Date.now() });
    else toast({ long: true, title: "No position in that picture", text: "Take it with Tarkov's own screenshot key and choose the file it saves" });
    return true;
  }
  window.App = { mateNews, pingNews, askNews, pointAt, unping, say: toast, toast, go, pickFromMap, openSpot, questNews, place };

  // --- raid clock and raid state
  const raidTime = (h) => new Date((Date.now() * 7 + h * 36e5) % 864e5);
  function Clock() {
    useTick(1000);
    if (state.map === "factory" || state.map === "the-lab") return null; // these ignore the clock
    return html`<div class="clock" title="The two raid times on offer right now">${[0, 12].map((h) => { const d = raidTime(h), hr = d.getUTCHours(), day = hr >= 6 && hr < 21; return html`<span class=${day ? "day" : "night"}><${I} n=${day ? "sun" : "moon"} />${d.toISOString().slice(11, 16)}</span>`; })}</div>`;
  }
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function raidLeft() {
    const l = state.live;
    if (!l || !l.raid || !db.map[l.raid.map]) return null;
    const gone = Date.now() - l.skew - l.raid.start, all = db.map[l.raid.map].minutes * 60e3;
    return { gone, all, left: all - gone };
  }

  function MapHead() {
    const m = here(), l = state.live, inRaid = l && l.raid && l.raid.map === state.map;
    useTick(1000);
    const r = inRaid && raidLeft();
    return html`<header class=${"maphead" + (inRaid ? " live" : "")}>
      <button class="mapname" aria-expanded=${state.open === "maps"} onClick=${() => set({ open: state.open === "maps" ? null : "maps" })}><span>${short(m)}</span><${I} n="open" /></button>
      ${inRaid && r ? html`<div class="raid"><b>${mmss(l.raid.scav ? r.gone : r.left)}</b><span>${l.raid.scav ? "into this Scav run" : "left in this raid"}</span><i style=${{ width: Math.max(0, Math.min(100, (l.raid.scav ? r.gone / (state.runMin * 60e3) : r.left / r.all) * 100)) + "%" }}></i></div>`
        : html`<div class="mapfacts"><${Clock} /><span>${m.minutes} min, ${m.players} players</span></div>`}
    </header>`;
  }

  // --- choosing a map
  function Thumb({ s }) {
    const a = db.art[s];
    if (!a) return html`<span class="thumb none"></span>`;
    return a.tiles ? html`<img class="thumb" src=${a.tiles.replace("{z}/{x}/{y}", "0/0/0")} alt="" onError=${gone} />` : html`<img class="thumb drawn" src=${a.svg} alt="" onError=${gone} />`;
  }
  function Maps() {
    const work = Object.fromEntries(Store.workByMap().map((r) => [r.m.slug, r])), on = !!state.tracked.length;
    const raids = {}; ((state.live && state.live.raids) || []).filter((r) => r.mode === state.mode).forEach((r) => (raids[r.map] = (raids[r.map] || 0) + 1));
    const best = on && Store.workByMap()[0];
    const both = Mates.together(), duo = Object.fromEntries(both.map((r) => [r.m.slug, r])), pair = both[0];
    return html`<section class="sheet-over maps" role="dialog" aria-label="Choose a map">
      <div class="over-head"><h2>Pick a map</h2>${best ? html`<p>Most of your active quests are on <button class="link" onClick=${() => go(best.m.slug)}>${short(best.m)}</button>.${pair && pair.m === best.m ? ` It's also the best one with ${Mates.list(Mates.pals().map((x) => x.name))}.` : pair ? html` With ${Mates.list(Mates.pals().map((x) => x.name))}, <button class="link" onClick=${() => go(pair.m.slug)}>${short(pair.m)}</button> gets the most done.` : null}</p>` : null}<button class="x" aria-label="Close" onClick=${() => set({ open: null })}><${I} n="close" /></button></div>
      <div class="mapgrid">${db.maps.map((m) => {
        const w = on && work[m.slug], boss = m.bosses.filter((b) => b.img && !/UNTAR|Raider|Rogue|Black Div|Guard|guards|unknown/i.test(b.n + b.img))[0];
        return html`<button key=${m.slug} class=${"mapcard" + (m.slug === state.map ? " on" : "")} onClick=${() => go(m.slug)}>
          <${Thumb} s=${m.slug} /><span class="mc-name">${short(m)}</span>
          <span class="mc-facts">${boss ? html`<span>${boss.n} ${Math.round(boss.c * 100)}%</span>` : null}${raids[m.slug] ? html`<span>${plural(raids[m.slug], "raid")}</span>` : null}</span>
          ${w ? html`<span class="mc-quests"><b>${w.quests}</b> ${w.quests === 1 ? "quest" : "quests"}</span>` : null}${duo[m.slug] && duo[m.slug].theirs ? html`<span class="mc-pal" style=${{ "--c": Mates.colour(Mates.pals()[0]) }}><b>${duo[m.slug].theirs}</b> for ${Mates.list(Mates.pals().map((x) => x.name))}</span>` : null}</button>`;
      })}</div></section>`;
  }

  // --- quest list
  function questLine(q) {
    const mine = q.obj.filter((o) => o.maps.includes(state.map) && !Store.HAND_IN.has(o.t) && !o.opt), left = mine.filter((o) => !Store.objDone(q, o));
    return { mine, left, next: left[0] || mine[0] };
  }
  function awayFrom(q) {
    if (!state.me || state.me.map !== state.map) return null;
    const p = spotsOf(q);
    return p.length ? Math.min(...p.map((x) => Geo.dist(x, state.me.p))) : null;
  }
  const hoverable = (id) => ({ onMouseEnter: () => set({ hover: id }), onMouseLeave: () => state.hover === id && set({ hover: null }), onFocus: () => set({ hover: id }), onBlur: () => state.hover === id && set({ hover: null }) });

  function Card({ q }) {
    const { mine, left, next } = questLine(q), far = awayFrom(q), keys = Store.keysFor(q, state.map, true);
    return html`<li class="card"><button class="card-open" onClick=${() => openQuest(q.id)} ...${hoverable(q.id)}>
      <span class="art" style=${{ backgroundImage: `url(/a/${q.id}.webp)` }}></span><${Face} t=${q.t} s="40" />
      <span class="card-text"><b class="qn">${q.n}</b><span class="what">${next ? next.d : "Hand in to " + db.traders[q.t]}</span>${withMe(q.id)}
        <span class="tags">${mine.length > 1 ? html`<span>${mine.length - left.length} of ${mine.length} done</span>` : null}${keys.length ? html`<span class="k"><${I} n="key" />${Store.itemShort(keys[0].any[0])}</span>` : null}${far !== null ? html`<span class="far">${num(far)} m away</span>` : null}${Store.opens(q.id) ? html`<span>Opens ${Store.opens(q.id)} more</span>` : null}</span></span>
    </button></li>`;
  }
  function Row({ q, where }) {
    const st = Store.status(q), lock = st === "locked" ? Store.blockers(q) : [], lv = lock.find((b) => b.level), { next } = questLine(q);
    return html`<li class=${"row q-" + st}><button class="row-open" onClick=${() => openQuest(q.id)} ...${hoverable(q.id)}>
        <span class="mini" style=${{ backgroundImage: `url(/a/${q.id}.webp)` }}><${Face} t=${q.t} s="22" /></span>
        <span class="row-text"><b class="qn">${q.n}</b><span class="what">${st === "done" ? "Done" : st === "failed" ? "Failed" : lv ? `Opens at level ${lv.level}` : lock.length ? `After ${db.quest[lock[0].quest].n}${lock.length > 1 ? ` and ${lock.length - 1} more` : ""}` : where ? (q.maps.length ? q.maps.slice(0, 3).map((s) => short(db.map[s])).join(", ") : "Any map") : next ? next.d : db.traders[q.t]}</span>${st === "open" && Store.opens(q.id) > 1 ? html`<span class="opens">Opens ${Store.opens(q.id)} more</span>` : null}${withMe(q.id)}</span>
      </button>
      <button class="add" aria-pressed=${st === "tracked"} aria-label=${(st === "tracked" ? "Remove " : "I have ") + q.n} title=${st === "tracked" ? "Active. Click to remove." : "I have this quest"} onClick=${() => trackIt(q)}><${I} n=${st === "tracked" ? "check" : "plus"} /></button></li>`;
  }

  function Quests() {
    const text = state.search.trim(), m = here();
    const lists = { tracked: Store.questsOn(state.map, "tracked"), open: Store.questsOn(state.map, "open").filter((q) => Store.status(q) === "open"), all: Store.questsOn(state.map, "all") };
    lists.open.sort((a, b) => Store.opens(b.id) - Store.opens(a.id) || a.lv - b.lv); // the ones that get you furthest first
    const byFar = (a, b) => (awayFrom(a) ?? 1e9) - (awayFrom(b) ?? 1e9);
    const stack = state.stack && state.stack.map((id) => db.quest[id]).filter(Boolean);
    const hits = text ? Store.search(text) : null;
    let body;
    if (stack) body = html`<div class="over-head small"><h2>${plural(stack.length, "quest")} at this spot</h2><button class="link" onClick=${() => set({ stack: null })}>Back to all</button></div><ul>${stack.map((q) => html`<${Row} key=${q.id} q=${q} />`)}</ul>`;
    else if (text) body = hits.length ? html`<ul>${hits.slice(0, 60).map((q) => html`<${Row} key=${q.id} q=${q} where=${true} />`)}</ul>` : html`<p class="empty">Nothing matches “${text}”.</p>`;
    else if (state.filter === "tracked") body = lists.tracked.length ? html`<ul class="cards">${lists.tracked.slice().sort(byFar).map((q) => html`<${Card} key=${q.id} q=${q} />`)}</ul>${lists.open.length ? html`<h3 class="then">You could also pick up</h3><p class="fine keep-note">The ones that open the most quests come first.</p><ul>${lists.open.slice(0, 6).map((q) => html`<${Row} key=${q.id} q=${q} />`)}</ul>${lists.open.length > 6 ? html`<button class="more" onClick=${() => set({ filter: "open" })}>All ${lists.open.length} available here</button>` : null}` : null}` : html`<${Elsewhere} open=${lists.open} />`;
    else body = lists[state.filter].length ? html`<ul>${lists[state.filter].map((q) => html`<${Row} key=${q.id} q=${q} />`)}</ul>` : html`<p class="empty">${m.name} has no quests ${state.filter === "open" ? "open to you right now" : "in the data yet"}.</p>`;
    return html`<div class="find"><${I} n="find" /><input id="search" type="search" placeholder="Search quests, items or traders" aria-label="Search" value=${state.search} onInput=${(e) => set({ search: e.target.value, stack: null })} /><kbd>/</kbd></div>
      ${!text && !stack ? html`<div class="pick" role="group" aria-label="Which quests">${[["tracked", "Active"], ["open", "Available"], ["all", "All"]].map(([k, l]) => html`<button aria-pressed=${state.filter === k} onClick=${() => set({ filter: k })}>${l}<i>${lists[k].length}</i></button>`)}<button class="kappa" aria-pressed=${state.kappa} title="Only quests needed for Kappa" onClick=${() => set({ kappa: !state.kappa })}>Kappa</button></div>` : null}
      <div class="scroll" key=${state.map + state.filter + !!stack}>${body}</div>`;
  }
  // Nothing active here: say where the active quests are instead.
  function Elsewhere({ open }) {
    const work = Store.workByMap().filter((r) => r.m.slug !== state.map), any = state.tracked.length;
    const lost = state.tracked.filter((id) => !db.quest[id]).length;
    return html`<div class="elsewhere"><h3>${any ? `No active quests on ${short(here())}` : "No active quests yet"}</h3>
      ${any && work.length ? html`<p>Yours are here:</p><ul class="gos">${work.slice(0, 6).map((r) => html`<li><button onClick=${() => go(r.m.slug)}><${Thumb} s=${r.m.slug} /><b>${short(r.m)}</b><span>${plural(r.quests, "quest")}</span></button></li>`)}</ul>` : html`<p>${state.live && state.live.logs ? "Accept a quest in Tarkov and it shows up here by itself." : "Press + on the quests you have, or connect Tarkov from the top right."}</p>`}
      ${lost ? html`<p class="fine">${plural(lost, "active quest")} ${lost === 1 ? "isn't" : "aren't"} in tarkov.dev's data yet, so ${lost === 1 ? "it can't" : "they can't"} be placed on a map.</p>` : null}</div>
      ${open.length ? html`<h3 class="then">Available on ${short(here())}</h3><ul>${open.slice(0, 8).map((q) => html`<${Row} key=${q.id} q=${q} />`)}</ul>${open.length > 8 ? html`<button class="more" onClick=${() => set({ filter: "open" })}>All ${open.length} available here</button>` : null}` : null}`;
  }

  // How many you've put aside: a tick for a single item, a counter for more.
  const Count = ({ g }) => (g.n === 1
    ? html`<span class="count-by"><button class="got" aria-pressed=${!g.left} aria-label=${(g.left ? "Got " : "Don't have ") + g.name} onClick=${() => Keep.add(g, g.left ? 1 : -1)}><${I} n="check" /></button></span>`
    : html`<span class="count-by">${g.got ? html`<button class="less" aria-label=${"One fewer " + g.name} onClick=${() => Keep.add(g, -1)}><${I} n="minus" /></button>` : null}<b>${num(g.got)}<i>/${num(g.n)}</i></b><button class="got" aria-pressed=${!g.left} disabled=${!g.left} aria-label=${"One more " + g.name} onClick=${() => Keep.add(g, 1)}><${I} n=${g.left ? "plus" : "check"} /></button></span>`);

  // --- one quest
  const AnyOf = ({ ids }) => html`${ids.slice(0, 3).map((i, n) => html`${n ? " or " : ""}<b>${Store.itemName(i)}</b>`)}${ids.length > 3 ? ` or ${ids.length - 3} others` : ""}`;
  function Objective({ q, o }) {
    const at = o.pts && o.pts[state.map], other = o.maps.filter((s) => s !== state.map), raid = !Store.HAND_IN.has(o.t), m = here(), done = Store.objDone(q, o);
    const spawn = ["findItem", "giveItem", "plantItem"].includes(o.t) && !at && (o.items || []).length <= 8 ? (o.items || []).filter((i) => m.loose.i[i]) : [];
    const show = (o.items || []).length && (o.items || []).length <= 5 ? o.items : o.mark ? [o.mark] : [];
    const far = at && state.me && state.me.map === state.map ? Math.min(...at.map((s) => Geo.dist(s.p, state.me.p))) : null;
    const put = o.keep ? Keep.forStep(o) : null;
    return html`<li class=${"ob" + (done ? " done" : "") + (state.objective === o.id ? " hot" : "")}>
      <button class="tick" role="checkbox" aria-checked=${done} disabled=${Store.isDone(q.id)} aria-label=${"Done: " + o.d} onClick=${() => Store.tickObjective(o.id)}><${I} n=${done ? "check" : Store.GLYPH[o.t] || "dot"} /></button>
      <div><p>${o.d}${o.c ? html` <b class="count">×${num(o.c)}</b>` : null}</p>
        ${o.opt || o.fir ? html`<p class="fine">${[o.opt && "Optional", o.fir && "Must be found in raid"].filter(Boolean).join(". ")}</p>` : null}
        ${show.length ? html`<div class="cells">${show.map((i) => html`<${Cell} id=${i} />`)}</div>` : null}
        ${put ? html`<div class="putby"><span>${put.left ? "Put aside" : "Got it. Don't sell."}</span><${Count} g=${put} /></div>` : null}
        ${(o.k || []).map((g) => html`<div class="needkey"><${Cell} id=${g[0]} /><span>Needs <${AnyOf} ids=${g} /></span></div>`)}
        <div class="acts">
          ${at ? html`<button class="btn sm" onClick=${() => { set({ objective: o.id }); showSpots(spotsOf(q, o)); }}><${I} n="flag" />${at.length > 1 ? `${at.length} possible spots` : "Show me"}${far !== null ? html`<small>${num(far)} m</small>` : null}</button>` : null}
          ${raid ? other.map((s) => html`<button class="btn sm" onClick=${() => { set({ objective: o.id }); go(s, true); }}>${short(db.map[s])}</button>`) : null}
          ${spawn.map((i) => html`<button class="btn sm" aria-pressed=${state.item === i} onClick=${() => set({ item: state.item === i ? null : i })}>${state.item === i ? "Hide" : "Show"} ${plural(m.loose.i[i].length, "place")} ${Store.itemShort(i)} spawns</button>`)}
        </div>
        ${raid && !at && !o.pts && o.maps.includes(state.map) && !["shoot", "extract"].includes(o.t) ? html`<p class="fine">No exact spot published yet. The wiki may have a photo.</p>` : null}
      </div></li>`;
  }
  function Detail() {
    const q = db.quest[state.quest], st = Store.status(q), block = st === "locked" ? Store.blockers(q) : [];
    const next = (db.next[q.id] || []).map((id) => db.quest[id]).filter(Store.mine), failed = (q.req || []).filter(([, s]) => s.length === 1 && s[0] === "failed").map(([id]) => db.quest[id]).filter(Boolean);
    const head = useRef();
    useEffect(() => { head.current?.focus({ preventScroll: true }); }, [q.id]);
    const facts = [q.lv > 1 && `Level ${q.lv}`, q.f && `${q.f} only`, q.kappa && "Kappa", q.lk && "Lightkeeper"].filter(Boolean);
    return html`<div class="scroll detail" key=${q.id}>
      <header class="hero" style=${{ backgroundImage: `url(/a/${q.id}.webp)` }}>
        <button class="back" onClick=${leave}><${I} n="back" />Quests</button>
        <div class="hero-text"><${Face} t=${q.t} s="56" /><div><h2 tabindex="-1" ref=${head}>${q.n}</h2><p>${db.traders[q.t]}${facts.length ? html`${facts.map((f) => html`<span>${f}</span>`)}` : null}</p></div></div>
      </header>
      <div class="bar">
        ${st === "done" ? html`<button class="btn" onClick=${() => Store.finish(q.id)}>Not done after all</button>`
          : st === "tracked" ? html`<button class="btn main" onClick=${() => Store.finish(q.id)}><${I} n="check" />Finished</button><button class="btn" onClick=${() => trackIt(q)}>Remove</button>`
          : html`<button class="btn main" onClick=${() => trackIt(q)}><${I} n="plus" />I have this quest</button><button class="btn" onClick=${() => Store.finish(q.id)}>Already done</button>`}
        ${q.w ? html`<a class="btn" href=${q.w} target="_blank" rel="noopener">Wiki</a>` : null}
      </div>
      ${(block.length || q.gate || q.ll || q.rep || failed.length || q.prestige) && !["done", "tracked"].includes(st) ? html`<section class="needs"><h3>Before you can take it</h3><ul>
        ${block.map((b) => (b.level ? html`<li>Reach level ${b.level}</li>` : html`<li>${b.active ? "Start" : "Finish"} <button class="link" onClick=${() => openQuest(b.quest)}>${db.quest[b.quest].n}</button></li>`))}
        ${(q.ll || []).map(([t, n]) => html`<li>${db.traders[t]} at loyalty level ${n}</li>`)}
        ${(q.rep || []).map(([t, c, v]) => html`<li>${db.traders[t]} reputation ${c === ">=" ? "at least" : c === "<=" ? "at most" : c} ${v}</li>`)}
        ${failed.map((f) => html`<li>Only appears if you fail <button class="link" onClick=${() => openQuest(f.id)}>${f.n}</button></li>`)}
        ${q.gate ? html`<li>More progress with ${db.traders[q.t]}, which the game doesn't show</li>` : null}${q.prestige ? html`<li>A prestige rank</li>` : null}</ul></section>` : null}
      <ol class="obs">${q.obj.map((o) => html`<${Objective} key=${o.id} q=${q} o=${o} />`)}</ol>
      ${q.pay || q.xp || q.st ? html`<section class="pay"><h3>You get</h3><div class="cells">${(q.pay || []).map(([i, n]) => html`<${Cell} id=${i} n=${n} />`)}</div>
        <p>${[q.xp && `${num(q.xp)} XP`, ...(q.st || []).map(([t, v]) => `${db.traders[t]} ${v > 0 ? "+" : ""}${v}`)].filter(Boolean).join(", ")}</p>${q.opens ? html`<p class="fine">Unlocks buying ${q.opens.map(Store.itemShort).join(", ")}</p>` : null}</section>` : null}
      ${next.length ? html`<section><h3>Leads to${Store.opens(q.id) > next.length ? html`<small>${Store.opens(q.id)} quests in all</small>` : null}</h3><ul class="chain">${next.map((n) => html`<${Row} key=${n.id} q=${n} where=${true} />`)}</ul></section>` : null}
    </div>`;
  }

  // --- raid plan
  const asScav = (scav) => { MapView.onPick(null); set({ runAs: scav ? "scav" : "pmc", picking: false, hoverStop: null, layers: { ...state.layers, exits: !scav, scavExits: scav } }); };
  function PlanTab() {
    return html`<div class="pick">${[["pmc", "PMC raid"], ["scav", "Scav run"]].map(([k, n]) => html`<button aria-pressed=${state.runAs === k} onClick=${() => asScav(k === "scav")}>${n}</button>`)}</div>${Run.on() ? html`<${ScavPlan} />` : html`<${PmcPlan} />`}`;
  }
  const inside = (s) => [...s.boxes.slice(0, 3).map(([n, c]) => Store.boxes(c, n)), s.loose ? plural(s.loose, "loose spot") : ""].filter(Boolean).join(", ");
  function ScavPlan() {
    const m = here(), r = Run.current(), live = Run.live(), un = m.un && m.un.areas.filter((a) => a.p), tall = MapView.art.floors.length;
    if (r.why) return html`<div class="scroll plan"><p class="empty">${r.why}</p></div>`;
    const names = [...new Set(r.open.map((e) => e.n))], chip = (n) => html`<button aria-pressed=${r.mine.includes(n)} onClick=${() => Run.pickExit(n)}>${n}</button>`;
    return html`<div class="scroll plan run" key=${"scav" + state.map}>
      <section><h3>${r.start ? "How long to stay" : "Your loot route"}</h3>
        ${r.start ? null : html`<p>${live ? "Take a screenshot in Tarkov now. Your route starts where you're standing, and every new one updates it." : "Load into a Scav raid and take a screenshot, or click where you spawned. The orange dots are Scav spawns."}</p>`}
        <div class="pick mins" role="group" aria-label="Minutes to stay">${Run.LENGTHS.map((n) => html`<button aria-pressed=${state.runMin === n} onClick=${() => set({ runMin: n })}>${n} min</button>`)}</div>
        ${state.me && state.me.map === state.map ? null : html`<div class="bar flat"><button class="btn" aria-pressed=${state.picking} onClick=${Run.pickStart}>${state.picking ? "Now click your spawn" : r.start ? "Change spawn" : "Pick my spawn"}</button>${r.start ? html`<button class="btn" onClick=${() => Run.patch({ start: null, at: null, gone: [] })}>Clear</button>` : null}</div>`}</section>
      ${r.start ? html`<section><h3>Route<small>${num(r.total)} m, about ${Math.max(1, Math.round(r.secs / 60))} min</small></h3>
        ${r.order.length ? null : html`<p class="warn">${r.late ? "Your time's up, so this goes straight to an exit." : "Nothing worth the walk is left in the time you've got, so this goes straight to an exit."}</p>`}
        <ol class="stops">${r.order.map((s, i) => html`<li key=${s.p.join()} onMouseEnter=${() => set({ hoverStop: i })} onMouseLeave=${() => set({ hoverStop: null })}><button class="go" aria-label=${"Show stop " + (i + 1)} onClick=${() => showSpots([s.p])}>${i + 1}</button><div>
          <p><b>${s.n}</b><span>${inside(s)}</span></p>
          ${s.want.length ? html`<div class="cells" aria-label="On your keep list">${s.want.slice(0, 5).map((w) => html`<${Cell} id=${w.id} want=${w.need} />`)}</div>` : null}
          ${s.un ? html`<p class="warn">UN soldiers sometimes come through here.</p>` : null}
          <div class="acts"><span>${s.here ? "You're here" : `${num(s.leg)} m`}</span>${tall ? html`<span>${Geo.floorName(MapView.art, MapView.floorOf(s.p))}</span>` : null}<button class="link" onClick=${() => Run.gone(s, true)}>Looted</button><button class="link" onClick=${() => Run.gone(s)}>Skip</button></div></div></li>`)}
        <li class="out"><button class="go" aria-label="Show exit" onClick=${() => showSpots([r.exit.p])}><${I} n="exit" /></button><div><p><b>${r.exit.n}</b><span>${r.ticked ? "The closest of the exits you ticked." : r.likely.includes(r.exit.n) ? "Likely one of yours from this spawn. Double-tap O to check." : "Your likeliest exits are by UN posts, so this is the next one out. Double-tap O to check."} ${MapView.exitHint(r.exit)}</span></p>${r.exitUn ? html`<p class="warn">There's a UN post right by this one.</p>` : null}<div class="acts"><span>${num(r.exitLeg)} m</span></div></div></li></ol>
        ${r.gone ? html`<p class="fine">${plural(r.gone, "place")} looted or skipped. <button class="link" onClick=${Run.back}>Put back</button></p>` : null}
        ${r.order.some((s) => s.want.length) ? html`<p class="fine">The items shown are on your keep list and can turn up there.</p>` : null}</section>
      <section><h3>Your exits</h3><p>${r.ticked ? "The route ends at the closest one you've ticked." : `You get about ${r.likely.length}, set by where you spawned. These are the likeliest. Double-tap O in Tarkov and tick the ones it lists.`}</p>
        <div class="chips">${r.likely.map(chip)}</div><p class="fine others">Others on this map</p><div class="chips">${names.filter((n) => !r.likely.includes(n)).map(chip)}</div></section>` : null}
      ${un && un.length ? html`<section class="unbox"><h3>The UN shoots Scavs</h3><p>They open fire on sight, so the route goes around their posts. Patrols move, so stay sharp near these.</p>
        <ul class="bosses">${un.map((a) => html`<li><img src=${a.who[0].img} alt="" width="52" height="52" loading="lazy" onError=${gone} /><div><button class="link" onClick=${() => showSpots([a.p])}>${a.n}</button>${a.who.map((w) => html`<span>${MapView.unWho(w)}</span>`)}</div></li>`)}</ul></section>` : null}
      <section><p class="fine">Stops are picked by how much there is to search close together and what it sells for to traders. Loot by locked doors and by PMC spawns counts for less. Distances are straight lines, so walk around walls.</p></section>
    </div>`;
  }
  // Whose step or item it is, when it isn't only yours.
  const forPal = (x, note) => (x.pals && x.pals.length ? html`<span class="for" style=${{ "--c": Mates.colour(x.pals[0]) }}><i></i>${note === "needs the same" ? `${Mates.list(x.pals.map((m) => m.name))} ${x.pals.length > 1 ? "need" : "needs"} the same` : x.me ? `You and ${Mates.list(x.pals.map((m) => m.name))}${note ? `. ${note}` : ""}` : `For ${Mates.list(x.pals.map((m) => m.name))}`}</span>` : null);
  function Together() {
    const pals = Mates.pals(); if (!pals.length) return null;
    const names = Mates.list(pals.map((m) => m.name)), all = Mates.together(), at = all.find((r) => r.m.slug === state.map), top = all[0];
    return html`<section class="duo"><button class="duo-switch" role="switch" aria-checked=${state.duo} onClick=${() => set({ duo: !state.duo })}><span class="dots">${pals.map((m) => html`<i style=${{ "--c": Mates.colour(m) }}></i>`)}</span><b>Plan with ${names}</b><em></em></button>
      <p>${at ? `${short(at.m)} has ${plural(at.mine, "quest")} for you and ${at.theirs} for ${names}${at.both ? `, ${at.both} of them shared` : ""}.` : `Neither of you has a quest on ${short(here())}.`}${top && top.m.slug !== state.map && (!at || top.score > at.score) ? html` You'd both get more done on <button class="link" onClick=${() => go(top.m.slug)}>${short(top.m)}</button>.` : at && top === at ? " That's the best map for you both right now." : ""}</p></section>`;
  }
  const sureText = (e) => (e.sure <= 2 ? "Nearest exit that should let you out." : e.sure === 3 ? "Nearest exit you can open yourself." : "No sure exit here, so check your list early.");
  const some = (a, n = 2) => (a.length > n + 1 ? `${a.slice(0, n).join(", ")} and ${a.length - n} more` : Mates.list(a));
  // One raid: where it is, what it gets you, and how long it takes.
  function RaidCard({ r, n, on, act }) {
    const names = Mates.list(Mates.pals().map((m) => m.name)), opens = r.opens.length;
    return html`<li><button class="raid-go" aria-pressed=${on} onClick=${act}><em>${n}</em><span><b>${r.name}</b>
      <span>${r.done.length ? html`Finishes ${some(r.done.map((q) => q.n), on ? 99 : 2)}${opens ? `, which opens ${plural(opens, "quest")}` : ""}${r.theirs.length ? `, plus ${r.theirs.length} for ${names}` : ""}.` : r.theirs.length ? `Finishes ${some(r.theirs.map((q) => q.n))} for ${names}.` : `Gets you further with ${some(r.quests.map((q) => q.n))}.`}</span>
      <small>${[r.stops.length ? plural(r.stops.length, "stop") : null, r.exit ? `out by ${r.exit}` : null].filter(Boolean).join(", ")}, about ${r.mins} min</small></span></button></li>`;
  }
  function Raids({ plan }) {
    const [all, setAll] = useState(false), held = Plan.kept(), list = plan.raids;
    if (held) return null;
    const show = all || list.length < 6 ? list : list.slice(0, Math.max(4, plan.at + 1));
    return html`<section class="split"><h3>How long to stay</h3>
      <div class="pick mins" role="group" aria-label="Minutes to stay">${Split.LENGTHS.concat(0).map((n) => html`<button aria-pressed=${state.raidMin === n} onClick=${() => set({ raidMin: n })}>${n ? `${n} min` : "All"}</button>`)}</div>
      ${!state.raidMin ? html`<p class="fine">Every quest here in one route, however long it takes.</p>` : list.length > 1 ? html`<h3>Your raids here<small>${list.length}</small></h3>
        <ol class="raidlist">${show.map((r, i) => html`<${RaidCard} key=${r.ids[0]} r=${r} n=${i + 1} on=${i === plan.at} act=${() => { Plan.pick(r.ids); if (r.path.length) showSpots(r.path); }} />`)}</ol>
        ${show.length < list.length ? html`<button class="link" onClick=${() => setAll(true)}>Show all ${list.length}</button>` : null}
        <p class="fine">The one that gets you furthest is first. Times are a guess from an average spawn, without fights.${state.duo && Mates.pals().length ? " Choose the same time and leave out the same things as your friend, and you'll both see the same raids." : ""}</p>` : null}</section>`;
  }
  // In a raid: a closer one to do instead, something to carry on with, and the rest for later.
  function Later({ plan, m, now }) {
    const held = Plan.kept(); if (!held || !plan.others.length) return null;
    const need = (r) => { const l = Plan.asks(r); return l.length ? ` and needs ${some([...new Set(l.map(Store.itemShort))])}` : ""; }, by = plan.others.filter((x) => x.d !== null).sort((a, b) => a.d - b.d)[0], first = plan.order[0], ran = Plan.clock(), r = raidLeft();
    const closer = by && first && ran !== null && ran < 8 && first.leg - by.d > 250;
    if (now) return closer ? html`<section class="split"><h3>A closer one</h3><p>${by.r.name} starts ${num(by.d)} m from you${need(by.r)}. The raid you're on starts ${num(first.leg)} m away.</p><button class="btn" onClick=${() => Plan.pick(by.r.ids)}>Do ${by.r.name} instead</button></section>` : null;
    return html`${by && !first && plan.me && r && r.left > (by.r.mins + 3) * 60e3 ? html`<section class="split"><h3>Got time for more?</h3><p>${by.r.name} is ${num(by.d)} m from you, takes about ${by.r.mins} min${need(by.r)}.</p><button class="btn" onClick=${() => Plan.pick(held.concat(by.r.ids))}>Add it to this raid</button></section>` : null}
      <section class="split"><details><summary>Next raids on ${short(m)}<small>${plan.others.length}</small></summary><ol class="raidlist">${plan.others.map((x, i) => html`<${RaidCard} key=${x.r.ids[0]} r=${x.r} n=${i + 1} on=${false} act=${() => Plan.pick(x.r.ids)} />`)}</ol><p class="fine">Press one to do it now instead.</p></details></section>`;
  }
  // Where else a step can be done, one press each.
  function OtherPlaces({ j, at }) {
    const c = Plan.choices(j, at); if (!c.others.length) return null;
    const say = j.o.t === "findQuestItem" ? `It's in one of these places. Starting with ${c.here}, or go to` : j.o.c > 1 && j.o.t !== "shoot" ? `You need ${j.o.c} of these. Starting with ${c.here}, or go to` : `Any one counts. This is ${c.here}, or go to`;
    return html`<p class="places">${say} ${c.others.map((x, i) => html`${i ? (i === c.others.length - 1 ? " or " : ", ") : ""}<button class="link" onClick=${() => Plan.goTo(j.o.id, x.p)}>${x.n}</button>`)}.</p>`;
  }
  function PmcPlan() {
    const m = here(), plan = Plan.current(), any = Plan.quests().length, lost = state.tracked.filter((id) => !db.quest[id]).length, skipped = plan.placed.filter((j) => j.skipped);
    const bring = (any ? plan.keys.map((k) => ({ ...k, n: 1, key: true })).concat(plan.gear) : []).sort((a, b) => b.me - a.me), names = (k) => [...new Set(k.any.map(Store.itemShort))].slice(0, 2).join(" or ");
    const packing = bring.length || plan.out.length ? html`<section><h3>Bring</h3>${bring.length ? html`<ul class="bring">${bring.map((k) => html`<li key=${k.id}><${Cell} id=${k.any[0]} n=${k.n} /><div><b>${names(k)}</b><small>${k.q.join(", ")}${k.fir ? ". Found in raid" : ""}</small>${forPal(k, k.key ? "One of you is enough" : k.me ? "needs the same" : null)}
        ${k.door ? null : html`<div class="acts"><button class="link" title=${`Takes ${Mates.list(k.q)} out of the plan`} onClick=${() => Plan.leaveOut(k.id)}>Leave out</button></div>`}</div></li>`)}</ul>` : null}
      ${plan.out.length ? html`<h4 class="left">Left out</h4><ul class="bring left-out">${plan.out.map((k) => html`<li key=${k.id}><${Cell} id=${k.any[0]} on=${true} /><div><b>${names(k)}</b><small>${Mates.list(k.q)} ${k.q.length > 1 ? "aren't" : "isn't"} in the plan.</small><div class="acts"><button class="link" onClick=${() => Plan.takeBack(k.id)}>Put back</button></div></div></li>`)}</ul>` : null}</section>` : null;
    const inside = Plan.clock() !== null; // no use for a packing list at the top once you're in
    return html`<div class="scroll plan" key=${state.map}><${Together} />${any && plan.placed.length ? html`<${Raids} plan=${plan} />` : null}
      ${!any ? html`<${Elsewhere} open=${[]} />` : null}
      ${inside ? null : packing}
      ${plan.me ? (plan.rivals.length ? html`<section><h3>Who starts near you</h3><p>Closest other spawns: ${plan.rivals.slice(0, 3).map((r, i) => html`${i ? ", " : ""}<b>${num(r.d)} m</b> ${r.w}`)}. Watch those first.</p></section>` : null) : html`<section><h3>Your start</h3>
        ${plan.start ? html`<p>${plan.rivals.length ? html`Closest other spawns: ${plan.rivals.slice(0, 3).map((r, i) => html`${i ? ", " : ""}<b>${num(r.d)} m</b> ${r.w}`)}. Watch those first.` : "No other PMC spawns close by."}</p>` : html`<p>Set your spawn to see who starts near you and get the shortest route. A screenshot in raid sets it for you.</p>`}
        <div class="bar flat"><button class=${"btn" + (plan.start ? "" : " main")} aria-pressed=${state.picking} onClick=${Plan.pickStart}>${state.picking ? "Now click the map" : plan.start ? "Move start" : "Pick my spawn"}</button>${plan.start ? html`<button class="btn" onClick=${() => Plan.patch({ start: null })}>Clear</button>` : null}</div></section>`}
      <${Later} plan=${plan} m=${m} now />
      ${any && plan.order.length ? html`<section><h3>${Plan.kept() ? "This raid" : "Route"}<small>${num(plan.total)} m, about ${plan.mins} min</small></h3>${plan.me ? html`<p class="fine">The best way round from where you are. Every screenshot updates it.</p>` : null}<ol class="stops">
        ${plan.order.flatMap((s, i) => s.jobs.map((j, k) => html`<li key=${j.o.id} onMouseEnter=${() => set({ hoverStop: i })} onMouseLeave=${() => set({ hoverStop: null })}><button class="go" style=${j.me ? null : { background: Mates.colour(j.pals[0]) }} aria-label=${"Show stop " + (i + 1)} onClick=${() => showSpots([s.p])}>${i + 1}</button><div>
          <p><button class="link" onClick=${() => openQuest(j.q.id, j.o.id)}>${j.q.n}</button><span>${j.o.d}${j.o.c ? ` ×${j.o.c}` : ""}</span>${forPal(j)}</p><${OtherPlaces} j=${j} at=${s.p} />
          <div class="acts">${k ? html`<span>Same stop</span>` : s.leg ? html`<span>${num(s.leg)} m</span>` : null}${!k && MapView.art.floors.length ? html`<span>${Geo.floorName(MapView.art, MapView.floorOf(s.p))}</span>` : null}${j.me ? html`<button class="link" onClick=${() => Store.tickObjective(j.o.id)}>Done</button>` : null}<button class="link" onClick=${() => Plan.skip([j.o.id])}>Skip</button></div></div></li>`))}
        ${plan.exit ? html`<li class="out"><button class="go" aria-label="Show exit" onClick=${() => showSpots([plan.exit.p])}><${I} n="exit" /></button><div><p><b>${plan.exit.n}</b><span>${plan.exitWhy === "quest" ? "Your quest needs this exit." : plan.exitWhy === "yours" ? "The exit you picked." : sureText(plan.exit)} ${MapView.exitHint(plan.exit)}</span></p>
          ${plan.backup ? html`<p class="alt"><span>If it lets you down: <button class="link" onClick=${() => showSpots([plan.backup.p])}>${plan.backup.n}</button>. ${MapView.exitHint(plan.backup)}</span></p>` : null}
          <select aria-label="Exit" value=${plan.exitWhy === "yours" ? plan.exit.n : ""} onChange=${(e) => Plan.patch({ exit: e.target.value || null })}><option value="">Pick for me</option>${plan.open.slice().sort((a, b) => a.sure - b.sure).map((e) => html`<option value=${e.n} disabled=${Plan.shut(e)}>${e.n}${Plan.shut(e) ? " (shut)" : e.eur ? ` (€${e.eur})` : e.tag ? ` (${e.tag})` : ""}</option>`)}</select>
          <div class="acts"><button class="link" onClick=${() => Plan.notMine(plan.exit.n)}>Not on my list</button></div></div></li>` : null}</ol>
        <p class="fine">Straight lines, so walk around walls. Tarkov doesn't give everyone the same exits, so double-tap O early and press Not on my list if this one is missing.</p></section>` : null}
      ${any && plan.me && !plan.order.length && plan.exit ? html`<section><h3>Way out<small>${num(plan.total)} m</small></h3><p>Nothing left on your route, so head for <button class="link" onClick=${() => showSpots([plan.exit.p])}>${plan.exit.n}</button>.</p></section>` : null}
      <${Later} plan=${plan} m=${m} />
      ${inside ? packing : null}
      ${plan.been.length ? html`<section><h3>Been there</h3><p>You've stood at these, so they're off your route. Tick off what you finished.</p><ul class="loose">${plan.been.map((j) => html`<li key=${j.o.id}><button class="tick" role="checkbox" aria-checked="false" disabled=${!j.me} aria-label=${"Done: " + j.o.d} onClick=${() => Store.tickObjective(j.o.id)}><${I} n=${Store.GLYPH[j.o.t] || "dot"} /></button><p><button class="link" onClick=${() => openQuest(j.q.id, j.o.id)}>${j.q.n}</button><span>${j.o.d}</span>${forPal(j)}<button class="link" onClick=${() => Plan.putBack(j.o.id)}>Put back on the route</button></p></li>`)}</ul></section>` : null}
      ${plan.loose.length ? html`<section><h3>Along the way</h3><ul class="loose">${plan.loose.map((j) => html`<li><button class="tick" role="checkbox" aria-checked="false" disabled=${!j.me} aria-label=${"Done: " + j.o.d} onClick=${() => Store.tickObjective(j.o.id)}><${I} n=${Store.GLYPH[j.o.t] || "dot"} /></button><p><button class="link" onClick=${() => openQuest(j.q.id, j.o.id)}>${j.q.n}</button><span>${j.o.d}${j.o.c ? ` ×${j.o.c}` : ""}</span>${forPal(j)}</p></li>`)}</ul></section>` : null}
      ${any && lost ? html`<p class="fine lost">${plural(lost, "more active quest")} ${lost === 1 ? "isn't" : "aren't"} in tarkov.dev's data yet, so Plan can't place ${lost === 1 ? "it" : "them"}.</p>` : null}
      ${plan.no.length ? html`<p class="fine pad">Not on your exit list: ${plan.no.join(", ")}. <button class="link" onClick=${() => Plan.patch({ no: [] })}>Put back</button></p>` : null}
      ${skipped.length ? html`<p class="fine pad">${plural(skipped.length, "task")} skipped. <button class="link" onClick=${() => Plan.patch({ skip: [] })}>Put back</button></p>` : null}
      <${Un} m=${m} />
      <${Danger} m=${m} />
    </div>`;
  }
  // Season 2: who the UN has here, how to stay on their good side, and what to do when that fails.
  function Un({ m }) {
    if (!m.un) return null;
    const angry = Plan.hostile(), exits = m.extracts.filter((e) => e.un && MapView.inside(e.p));
    return html`<section class="unbox"><h3>The UN on this map</h3>
      ${m.un.areas.length ? html`<ul class="bosses">${m.un.areas.map((a) => html`<li><img src=${a.who[0].img} alt="" width="52" height="52" loading="lazy" onError=${gone} /><div>${a.p ? html`<button class="link" onClick=${() => { if (!state.layers.un) layer("un"); showSpots([a.p]); }}>${a.n}</button>` : html`<b>${a.n}</b>`}${a.who.map((w) => html`<span>${MapView.unWho(w)}</span>`)}${a.only ? html`<span>${a.only} only</span>` : null}</div></li>`)}</ul>` : null}
      ${angry ? html`<p class="warn">They're after you until this raid ends. ${exits.length ? `Shut to you: ${exits.map((e) => e.n).join(", ")}.` : ""} Your route now ends at another exit.</p>
        <button class="btn" onClick=${() => Plan.patch({ hostile: undefined })}>They're friendly again</button>` : html`<h4>Staying friendly</h4><ul class="rules">
        <li>Wear the UN radio in a special slot. Peacekeeper sells it for €91 once you take Peace Begins with Me. Without it, one kill, even a Scav, makes them hostile.</li>
        <li>Near them, walk with your gun down and keep moving. Do as they say if they warn you.</li>
        <li>Stay out of rooms with barrier tape or “Sealed by UNTAR” signs, and leave UN crates and airdrops shut.</li>
        <li>After a kill, keep away for half a minute while they check it. Their exits stay shut until you're cleared.</li></ul>
        <button class="btn" onClick=${() => Plan.patch({ hostile: true })}>They've turned hostile</button>`}
      ${m.un.found.length ? html`<h4>Their quest spots</h4><ul class="rules">${m.un.found.map((f) => html`<li><button class="link" onClick=${() => { if (!state.layers.un) layer("un"); showSpots([f.p]); }}>${f.n}</button> ${f.d} <b>${f.q}:</b> ${f.o}</li>`)}</ul>` : null}
      <p class="fine">Nobody has published where the sealed rooms and UN crates are yet, so they aren't on the map.</p></section>`;
  }
  function Danger({ m }) {
    const g = db.goons && db.goons.map === m.slug && Date.now() - db.goons.t < 6 * 36e5 ? db.goons : null;
    return m.bosses.length ? html`<section><h3>Who's about</h3>${g ? html`<p class="warn">The Goons were reported here ${Math.max(1, Math.round((Date.now() - g.t) / 36e5))} h ago.</p>` : null}
      <ul class="bosses">${m.bosses.map((b) => html`<li>${b.img ? html`<img src=${b.img} alt="" width="52" height="52" loading="lazy" onError=${gone} />` : html`<span class="noface"><${I} n="boss" /></span>`}<div><b>${b.n}</b><span>${b.spots.length ? [...new Set(b.spots.map((s) => s.n))].slice(0, 4).join(", ") : "Roams the map"}${b.g ? `. ${b.g[0] === b.g[1] ? b.g[0] : b.g[0] + "–" + b.g[1]} guards` : ""}</span></div><em>${Math.round(b.c * 100)}%</em></li>`)}</ul>
      <button class="btn" aria-pressed=${state.layers.bosses} onClick=${() => layer("bosses")}>${state.layers.bosses ? "Hide them on the map" : "Show them on the map"}</button></section>` : null;
  }

  // --- loot
  function Loot() {
    const m = here(), h = db.hot[state.map], boxes = Object.entries(m.boxes).sort((a, b) => b[1].length - a[1].length);
    return html`<div class="scroll loot" key=${state.map}>
      ${h ? html`<section><h3>Best places to loot</h3><ol class="spots">${h.spots.map((s, i) => html`<li key=${i} id=${"spot" + i} class=${state.spot === i ? "on" : ""}><button class="spot-open" aria-expanded=${state.spot === i} onClick=${() => openSpot(i)}>
          <em>${i + 1}</em><span><b>${s.n}</b><small>${s.boxes.slice(0, 2).map(([n, c]) => Store.boxes(c, n)).join(", ")}${s.loose ? `${s.boxes.length ? ", " : ""}${s.loose} loose spots` : ""}</small></span><i class="heatbar"><i style=${{ width: s.hot + "%" }}></i></i></button>
          ${state.spot === i ? html`<div class="spot-more">
            ${s.finds.length ? html`<p>Can spawn here${s.finds.some(Keep.wants) ? html`. <span class="wanted">Outlined ones are on your keep list.</span>` : ""}</p><div class="cells">${s.finds.map((x) => html`<${Cell} id=${x} want=${Keep.wants(x)} />`)}</div>` : null}
            ${s.keys.length ? html`<p>Locked rooms need</p><div class="cells">${s.keys.map((x) => html`<${Cell} id=${x} />`)}</div>` : null}
            <p>${s.boxes.map(([n, c]) => Store.boxes(c, n)).join(", ")}</p>
            <p class=${s.rush > 2 || s.boss.length ? "warn" : ""}>${s.boss.length ? `${s.boss.join(" and ")} can spawn here. ` : ""}${s.spawn !== null ? `Nearest PMC spawn is ${s.spawn} m away${s.rush > 2 ? `, and ${s.rush} are close enough to rush it` : ""}.` : ""}</p></div>` : null}</li>`)}</ol>
        <p class="fine">Ranked from how many containers and loose spawns are close together and what those items sell for today. Tarkov doesn't publish drop odds, so it's a guide, not a promise.</p></section>` : html`<p class="empty">There's no loot data for ${m.name} yet.</p>`}
      ${boxes.length ? html`<section><h3>Show containers</h3><div class="chips">${boxes.map(([n, p]) => { const on = state.loot.includes(n); return html`<button aria-pressed=${on} onClick=${() => set({ loot: on ? state.loot.filter((x) => x !== n) : state.loot.concat(n) })}><i style=${{ background: Store.boxColor(n) }}></i>${n}<b>${p.length}</b></button>`; })}</div></section>` : null}
    </div>`;
  }

  // --- keep list
  const names = (list, n = 2) => list.slice(0, n).join(", ") + (list.length > n ? ` and ${list.length - n} more` : "");
  const spotsFor = (g, m) => g.all.reduce((s, i) => s + (m.loose.i[i] || []).length, 0);
  function KeepRow({ g }) {
    const m = here(), open = state.keepOpen === g.id, spawns = spotsFor(g, m), one = g.all.length === 1 ? g.all[0] : null;
    const why = [...new Set(g.needs.map((n) => (n.q ? n.q.n : `${n.h.n} ${n.l}`)))];
    const look = () => { const on = !open; set({ keepOpen: on ? g.id : null, item: on && one && spawns ? one : null }); if (on && one && spawns) MapView.fit(); };
    const away = open && one ? db.maps.filter((x) => x !== m && x.loose.i[one]).sort((a, b) => b.loose.i[one].length - a.loose.i[one].length).slice(0, 4) : [];
    return html`<li class=${"keep" + (g.left ? "" : " full") + (open ? " open" : "")}>
      <button class="keep-open" aria-expanded=${open} onClick=${look}><${Cell} id=${g.any[0]} /><span><b>${g.name}</b><small>${names(why)}</small>
        <small class="keep-tags">${g.fir ? html`<i class="fir">Found in raid</i>` : null}${g.key ? html`<i class="k">Key</i>` : null}${spawns ? html`<i class="near">${plural(spawns, "spot")} here</i>` : null}${g.more ? html`<i>${num(g.more)} more later</i>` : null}${g.tier === 3 && state.keepFind ? html`<i>Not needed yet</i>` : null}</small></span></button>
      <${Count} g=${g} />
      ${open ? html`<div class="keep-more">
        ${g.all.length > 1 ? html`<p>Any of these count:</p><div class="cells">${g.all.slice(0, 18).map((i) => html`<${Cell} id=${i} />`)}</div>${g.all.length > 18 ? html`<p class="fine">And ${g.all.length - 18} others.</p>` : null}` : null}
        <ul>${g.needs.slice(0, 8).map((n) => html`<li>${n.q ? html`<button class="link" onClick=${() => openQuest(n.q.id)}>${n.q.n}</button>` : html`<button class="link" onClick=${() => set({ keep: "hideout", station: n.h.id, keepFind: "" })}>${n.h.n} level ${n.l}</button>`}<span>${n.key ? "opens a door" : `${num(n.n)}${n.tier === 3 ? ", later" : ""}`}</span></li>`)}</ul>
        ${one && db.items[one] && db.items[one][2] ? html`<p class="fine">Worth about ₽${num(db.items[one][2])} each today.</p>` : null}
        ${one ? html`<${Ways} id=${one} fir=${g.fir} />` : null}
        <div class="acts">${g.left > 1 ? html`<button class="btn sm" onClick=${() => Keep.add(g, g.left)}><${I} n="check" />Got all ${num(g.n)}</button>` : null}${away.map((x) => html`<button class="btn sm" onClick=${() => { go(x.slug); set({ item: one }); }}>${short(x)}<small>${plural(x.loose.i[one].length, "spot")}</small></button>`)}</div>
        ${one && spawns ? html`<p class="fine">Blue dots on the map are where it can lie loose on ${short(m)}.</p>` : one && !g.key && !away.length ? html`<p class="fine">Nobody has published loose spots for this one, so check containers.</p>` : null}</div>` : null}
    </li>`;
  }
  // Ticked-off rows stay where they are until you come back, so nothing jumps under your finger.
  function KeepRows({ rows }) {
    const was = useRef({}).current;
    rows.forEach((g) => { if (!(g.id in was)) was[g.id] = g.left ? 0 : 1; });
    return html`<ul class="keeps">${rows.slice().sort((a, b) => was[a.id] - was[b.id] || !!a.loose - !!b.loose || a.tier - b.tier || !!b.fir - !!a.fir || a.name.localeCompare(b.name)).map((g) => html`<${KeepRow} key=${g.id} g=${g} />`)}</ul>`;
  }
  function Station({ s }) {
    const at = Keep.level(s), next = s.levels.find((l) => l.l === at + 1), off = Keep.skipped(s), open = state.station === s.id, rows = next && !off ? Keep.forLevel(s, next.l) : [], wait = next ? Keep.waitsFor(next) : [];
    const also = next ? [...wait.map(([x, n]) => `${x.n} ${n}`), ...next.tr.map(([t, n]) => `${db.traders[t]} at loyalty ${n}`), ...next.sk.map(([k, n]) => `${k} skill ${n}`), ...(next.cash || []).map(([i, n]) => `${{ "5449016a4bdc2d6f028b456f": "₽", "5696686a4bdc2da3298b456a": "$", "569668774bdc2da2298b4568": "€" }[i]}${num(n)}`)] : [];
    const built = (l) => { const more = Keep.build(s, l); if (more.length) toast({ title: `${s.n} ${l} built`, text: `Also marked ${names(more, 3)}.` }); };
    return html`<li class=${"station" + (open ? " open" : "") + (off || !next ? " off" : "")}>
      <button class="st-open" aria-expanded=${open} onClick=${() => set({ station: open ? null : s.id })}><img src=${s.img} alt="" width="42" height="42" loading="lazy" onError=${gone} /><span><b>${s.n}</b><small>${off ? "Skipped" : !next ? "Finished" : !rows.length ? `Level ${next.l}: no items needed` : wait.length ? `Level ${next.l} needs ${wait[0][0].n} ${wait[0][1]} first` : `Level ${next.l}: ${rows.filter((g) => !g.left).length} of ${plural(rows.length, "item")}`}</small></span></button>
      <span class="pips" role="group" aria-label=${s.n + " level"}>${s.levels.map((l) => html`<button aria-pressed=${at >= l.l} aria-label=${`Level ${l.l} built`} onClick=${() => built(l.l)}>${l.l}</button>`)}</span>
      ${open ? html`<div class="st-more">${rows.length ? html`<${KeepRows} key=${next.l} rows=${rows} />` : null}${also.length && !off ? html`<p class="fine">Level ${next.l} also needs ${also.join(", ")}.</p>` : null}${next ? html`<button class="link" onClick=${() => Keep.skip(s)}>${off ? "Put it back on the list" : "I'm not building this"}</button>` : null}</div>` : null}
    </li>`;
  }
  function KeepTab() {
    const text = state.keepFind.trim(), kind = state.keep, hits = text ? Keep.search(text).map((g) => ({ ...g, loose: g.all.length > 4 })) : null, /* one item by name before "any of these" */ [now, soon, open, later] = hits ? [] : Keep.sections(kind);
    const part = (title, rows, note) => (rows.length ? html`<h3 class="then">${title}</h3>${note || null}<${KeepRows} rows=${rows} />` : null);
    let body;
    if (hits) body = html`${hits.length ? html`<h3 class="then">On your list</h3><${KeepRows} key=${text} rows=${hits.slice(0, 40)} />` : null}<${Lookup} text=${text} skip=${new Set(hits.flatMap((g) => (g.all.length <= 12 ? g.all : [])))} />`;
    else if (kind === "crafts") body = html`<${Crafts} />`;
    else if (kind === "hideout") body = html`<p class="fine keep-note">Tap the level you've built at each station. What you've finished leaves the list.</p>${db.hideout.length ? html`<ul class="stations">${db.hideout.map((s) => html`<${Station} key=${s.id} s=${s} />`)}</ul>` : html`<p class="empty">Hideout data is still loading.</p>`}`;
    else body = html`
      ${now.length ? part("For your active quests", now) : html`<h3 class="then">For your active quests</h3><p class="fine keep-note">${state.tracked.length ? "None of your active quests need an item." : "No active quests yet."}</p>`}
      ${kind === "all" ? (Keep.isSet() ? part("For your next hideout levels", soon) : html`<h3 class="then">For your hideout</h3><div class="keep-ask"><p>Tarkov doesn't log your hideout, so tell the list what you've built.</p><button class="btn sm main" onClick=${() => set({ keep: "hideout" })}>Set my hideout</button><button class="btn sm" onClick=${Keep.startFresh}>Nothing built yet</button></div>`) : null}
      ${part("For quests you can pick up", open)}
      ${later.length && (Keep.isSet() || kind !== "all" || later.some((g) => g.needs[0].q)) ? (state.keepLater ? part("Later", Keep.isSet() ? later : later.filter((g) => g.needs[0].q)) : html`<button class="more" onClick=${() => set({ keepLater: true })}>Show what you'll need later</button>`) : null}`;
    const list = html`<div class="find"><${I} n="find" /><input id="keepfind" type="search" placeholder="Should I keep it? Type any item" aria-label="Look up an item" value=${state.keepFind} onInput=${(e) => set({ keepFind: e.target.value })} /><kbd>/</kbd></div>
      ${text ? null : html`<div class="pick" role="group" aria-label="What for">${[["all", "All"], ["quests", "Quests"], ["hideout", "Hideout"], ["crafts", "Crafts"]].map(([k, l]) => html`<button aria-pressed=${kind === k} onClick=${() => set({ keep: k, keepOpen: null, item: null })}>${l}${k !== "all" && k !== "crafts" && (k !== "hideout" || Keep.isSet()) ? html`<i>${Keep.missing(k)}</i>` : null}</button>`)}</div>`}
      <div class="scroll keeplist" key=${kind + !!text}>${text || kind === "crafts" ? null : html`<${StashAsk} />`}${body}${!text && kind !== "crafts" && kind !== "hideout" ? html`<${PalList} />` : null}</div>`;
    return state.stashOpen ? html`<div class="guns stash">${list}<${StashBoard} /></div>` : list;
  }

  // --- pointing spots out: right-click the map, or hold a finger on it
  function pointAt(p, x, y) {
    if (state.drill || state.ruler || !p) return;
    set({ pinging: { p, map: state.map, x: x ?? innerWidth / 2, y: y ?? innerHeight / 2 } });
  }
  const pingPost = async (b) => { try { const r = await Sync.post("/api/point", b); if (r.live) { r.live.skew = Date.now() - r.live.now; set({ live: r.live }); } } catch { toast({ title: "Didn't go through", text: "Raid Sheet isn't running on your PC" }); } };
  const ping = (k) => { const g = state.pinging; set({ pinging: null }); if (g) pingPost({ map: g.map, p: g.p, k }); };
  function unping(i) { pingPost({ do: "clear", i }); }
  const askFor = (slug) => { pingPost({ do: "ask", map: slug }); toast({ title: `Suggested to ${Mates.list(Mates.all().map((m) => m.name))}`, text: short(db.map[slug]) }); };
  const pickPoint = () => { if (state.pinging) return set({ pinging: null }); MapView.onPick(state.aiming ? null : (p) => { MapView.onPick(null); set({ aiming: false }); pointAt(p, last[0], last[1]); }); set({ aiming: !state.aiming }); };
  let last = [innerWidth / 2, innerHeight / 2]; addEventListener("pointerdown", (e) => { last = [e.clientX, e.clientY]; }, true);
  function PingMenu() {
    const g = state.pinging, l = Mates.all(), first = useRef();
    useEffect(() => { first.current?.focus({ preventScroll: true }); }, [g.p]);
    const slim = innerWidth <= 760, w = slim ? 200 : 184, h = slim ? 236 : 226, x = Math.max(8, Math.min(innerWidth - w - 8, g.x + 10)), y = Math.max(8, Math.min(innerHeight - h - 8, g.y - 20));
    return html`<div class="pingmenu" role="menu" aria-label="Point out this spot" style=${{ left: x + "px", top: y + "px" }}><p>${l.length ? `Show ${Mates.list(l.map((m) => m.name))}` : "Mark this spot"}</p>
      ${Object.entries(Mates.PINGS).map(([k, [icon, , say]], i) => html`<button role="menuitem" ref=${i ? null : first} class=${"k-" + k} onClick=${() => ping(k)}><${I} n=${icon} />${say}</button>`)}</div>`;
  }
  function pingNews(x) {
    Voice.ping(x);
    toast({ title: x.name, text: `${Mates.PINGS[x.k][1]}${x.map === state.map ? "" : ` on ${short(db.map[x.map])}`}`, act: () => { if (x.map !== state.map) go(x.map); requestAnimationFrame(() => showSpots([x.p])); } });
  }
  function askNews(x) { if (db.map[x.map]) toast({ long: true, title: `${x.name} wants to run`, text: short(db.map[x.map]), act: () => go(x.map) }); }

  // --- map drill
  function DrillTab() {
    const m = here(), d = state.drill, r = state.drillResult;
    if (d) {
      const q = d.list[d.at], off = d.off[d.at];
      return html`<div class="scroll drill"><section><p class="fine">${d.at + 1} of ${d.list.length}</p><h2>${q.n}</h2>${d.guess ? html`<p><b class="big">${Drill.grade(off)}</b>${num(off)} m off</p><button class="btn main" onClick=${Drill.next}>${d.at + 1 < d.list.length ? "Next" : "See how I did"}</button>` : html`<p>Click where it is. Names and markers are hidden.</p>`}<button class="link" onClick=${Drill.stop}>Stop</button></section></div>`;
    }
    const kinds = [["exits", "Exits", "Know your way out before you need it."], ["places", "Places", "For callouts and quest directions."], ["mix", "Both", ""]].filter(([k]) => Drill.pool(k).length >= 4);
    return html`<div class="scroll drill"><section>${r && r.map === state.map ? html`<h2>${num(r.avg)} m off on average</h2><p>${r.record ? (r.old === undefined ? "That's your score to beat." : `New best. It was ${num(r.old)} m.`) : `Your best here is ${num(r.old)} m.`}</p>` : html`<h2>How well do you know ${short(m)}?</h2><p>Eight names, one click each. The closer, the better.</p>`}
      ${kinds.length ? kinds.map(([k, l, t]) => html`<button class="drill-pick" onClick=${() => { set({ drillResult: null }); Drill.start(k); }}><b>${l}</b><span>${state.best[state.map + "/" + k] !== undefined ? `Best: ${num(state.best[state.map + "/" + k])} m` : t}</span></button>`) : html`<p>This map doesn't have enough named places yet.</p>`}</section></div>`;
  }

  function Side() {
    const tabs = [["quests", "Quests"], ["plan", "Plan"], ["keep", "Keep"], ["guns", "Gear"], ["loot", "Loot"], ["drill", "Drill"]];
    const goTab = (k) => { if (state.drill && k !== "drill") Drill.stop(); MapView.onPick(null); set({ tab: k, picking: false, aiming: false, hoverStop: null, floor: null, keepFind: "", keepOpen: null, item: null, ...(k !== "quests" ? { quest: null, objective: null } : {}), ...(k !== "loot" ? { spot: null } : {}) }); };
    return html`<aside class="side"><${MapHead} />
      <nav class="tabs" aria-label="Sections">${tabs.map(([k, l]) => html`<button aria-current=${state.tab === k ? "page" : null} onClick=${() => goTab(k)}>${l}</button>`)}</nav>
      ${state.tab === "quests" ? (state.quest && db.quest[state.quest] ? html`<${Detail} />` : html`<${Quests} />`) : state.tab === "plan" ? html`<${PlanTab} />` : state.tab === "keep" ? html`<${KeepTab} />` : state.tab === "guns" ? html`<${GunTab} />` : state.tab === "loot" ? html`<${Loot} />` : html`<${DrillTab} />`}
    </aside>`;
  }

  // --- tool rail
  function Rail() {
    const art = MapView.art || { floors: [] }, tool = (n, label, on, act, k) => html`<button class="tool" aria-pressed=${on} aria-label=${label} data-tip=${label + (k ? ` (${k})` : "")} onClick=${act}><${I} n=${n} /></button>`;
    const own = storeys(), levels = art.floors.map((f, i) => ({ i, n: f.n, r: Geo.floorRank(f, i) })).concat({ i: -1, n: Geo.floorName(art, -1), r: 0 }).filter((f) => !own || own.includes(f.i)).sort((a, b) => b.r - a.r);
    const cur = state.floor == null ? -1 : state.floor, jobs = levels.length > 1 ? MapView.questFloors() : {};
    return html`<div class="rail">
      <div class="tools">${tool("cube", state.deepBusy ? "Building the 3D map" : state.deep ? "Back to the flat map" : "3D map", state.deep, () => deep(), "3")}${state.deep ? html`<button class="tool" aria-label="Turn to north" data-tip="Turn to north (N)" onClick=${Deep.north}><span class="i needle" dangerouslySetInnerHTML=${{ __html: Icon("needle") }} /></button>` : null}
        ${tool("layers", "What's on the map", state.open === "layers", () => set({ open: state.open === "layers" ? null : "layers" }))}
        ${db.hot[state.map] ? tool("fire", "Loot heat", state.layers.heat || state.tab === "loot", () => layer("heat"), "L") : null}
        ${here().un && here().un.areas.some((a) => a.p) ? tool("un", "UN areas", state.layers.un, () => layer("un"), "U") : null}
        ${art.tiles && art.svg ? tool("photo", { both: "Photo and drawing", satellite: "Satellite photo", drawing: "Drawing only" }[state.base], state.base !== "drawing", () => set({ base: { both: "satellite", satellite: "drawing", drawing: "both" }[state.base] }), "B") : null}
        ${tool("ruler", "Ruler", !!state.ruler, () => set({ ruler: state.ruler ? null : [] }), "R")}
        ${tool("point", state.aiming ? "Now click the spot" : "Point out a spot", !!state.aiming, pickPoint, "P")}
        ${Voice.can ? tool("voice", state.voice ? "Directions out loud: on" : "Say directions out loud", state.voice, Voice.toggle, "V") : null}</div>
      <div class="tools">${tool("plus", "Zoom in", false, () => MapView.zoom(1))}${tool("minus", "Zoom out", false, () => MapView.zoom(-1))}${tool("fit", "Whole map", false, MapView.fit)}${tool("side", "Hide panels", state.bare, () => bare(), "H")}</div>
      ${levels.length > 1 && !state.drill ? html`<div class="floors" role="group" aria-label="Floor" title="Alt and scroll also changes floor">${state.deep && !state.deepBusy ? html`<button aria-pressed=${state.apart === "all"} aria-label="All floors, lifted apart" onClick=${() => (state.apart === "all" ? Deep.solo(-1) : state.apart != null ? Deep.solo(null) : Deep.unfold())}>${innerWidth > 760 ? "All floors" : "All"}</button>` : null}${levels.map((f) => html`<button aria-pressed=${state.apart != null ? state.apart === f.i : cur === f.i} aria-label=${f.n + (jobs[f.i] ? `, ${jobs[f.i]} quest spots` : "")} onClick=${() => pickLevel(f.i)}>${jobs[f.i] ? html`<i>${jobs[f.i]}</i>` : null}${state.deep && state.apart != null && Deep.mine() === f.i ? html`<em>You</em>` : null}${innerWidth > 760 ? f.n : f.i < 0 ? "G" : Geo.floorTag(MapView.art, f.i)}</button>`)}</div>` : null}
    </div>`;
  }
  const pickLevel = (i) => (state.apart != null ? Deep.solo(i) : set({ floor: i < 0 ? null : i }));
  // Inside a building, only the floors it has.
  const storeys = () => (state.deep && state.apart != null && window.Deep.on && Deep.storeys()) || null;
  const deep = () => set({ deep: !state.deep, open: null });
  const bare = () => { set({ bare: !state.bare, open: null }); requestAnimationFrame(MapView.resize); };
  function stepFloor(d) {
    const art = MapView.art; if (!art || !art.floors.length) return;
    const l = art.floors.map((f, i) => ({ i, r: Geo.floorRank(f, i) })).concat({ i: -1, r: 0 }).filter((f) => { const s = storeys(); return !s || s.includes(f.i); }).sort((a, b) => a.r - b.r), at = l.findIndex((f) => f.i === (state.apart != null && state.apart !== "all" ? state.apart : state.floor == null ? -1 : state.floor));
    const n = l[Math.max(0, Math.min(l.length - 1, at + d))]; if (state.apart != null) { if (n.i !== state.apart) Deep.solo(n.i); } else set({ floor: n.i < 0 ? null : n.i });
  }

  function Layers() {
    const m = here(), ex = (f) => new Set(m.extracts.filter((e) => MapView.inside(e.p) && f(e)).map((e) => e.n)).size;
    const groups = [["Getting out", [["exits", "PMC exits", "exit", ex((e) => e.f !== "scav"), "#7fe06a"], ["scavExits", "Scav exits", "exit", ex((e) => e.f !== "pmc"), "#c3cf6a"], ["transits", "To other maps", "transit", m.transits.length, "#ff93c4"]]],
      ["Who's here", [["spawns", "PMC spawns", "spawn", m.pmc.length, "#5fb7ff"], ["scavs", "Scav spawns", "scav", m.scav.length, "#e08a56"], ["bosses", "Bosses", "boss", m.bosses.filter((b) => b.spots.length).length, "#ff5d4a"], ["un", "UN areas", "un", m.un ? m.un.areas.filter((a) => a.p).length + m.un.found.length : 0, "#86a8ff"]]],
      ["Worth knowing", [["locks", "Locked doors", "key", m.locks.length, "#c9a4ff"], ["switches", "Switches", "bolt", m.switches.length, "#4fe3d2"], ["hazards", "Mines and snipers", "mine", m.hazards.length, "#ff5d4a"], ["guns", "Mounted guns", "gun", m.guns.length, "#d8d3c0"], ["btr", "BTR stops", "truck", m.btr.length, "#d8d3c0"]]]];
    return html`<section class="flyout layers" role="dialog" aria-label="What's on the map">${groups.map(([t, list]) => { const l = list.filter((x) => x[3]); return l.length ? html`<h3>${t}</h3><div class="lgrid">${l.map(([k, n, ic, c, col]) => html`<button aria-pressed=${!!state.layers[k]} style=${{ "--c": col }} onClick=${() => layer(k)}><${I} n=${ic} /><span>${n}</span><b>${c}</b></button>`)}</div>` : null; })}</section>`;
  }

  // --- link with Tarkov
  // A newer version: what's in it, and a button that gets it. It's only offered between raids. Later leaves a small button at the top.
  const getIt = async () => {
    set({ getting: true, later: 0 });
    const r = await Sync.post("/api/version", { do: "get" }).catch(() => ({}));
    if (!r.ok) { set({ getting: false }); toast({ long: true, title: "Not updated yet", text: r.why === "raid" ? "Try again once your raid is over" : "Close the Raid Sheet window and open it again" }); }
  };
  function Newer() {
    const a = (state.live && state.live.app) || {}, n = a.newer;
    const going = state.getting || a.getting;
    if (!state.owner || (!n && !going) || (n && state.later === n.v && !going)) return null;
    if (going) return html`<section class="newer" role="status"><h3>${n ? `Getting version ${n.v}` : "Getting the new version"}</h3><p>Raid Sheet will restart by itself in a moment.</p></section>`;
    if (a.failed) return html`<section class="newer" role="status"><h3>Couldn't get version ${n.v}</h3><p>You still have version ${a.v}. Check your internet, then try again.</p><div><button class="btn main" onClick=${getIt}>Try again</button><button class="btn" onClick=${() => set({ later: n.v })}>Later</button></div></section>`;
    return html`<section class="newer" role="status"><h3>Version ${n.v} is out</h3>${n.note ? html`<p>${n.note}</p>` : null}<div><button class="btn main" onClick=${getIt}>Update now</button><button class="btn" onClick=${() => set({ later: n.v })}>Later</button></div></section>`;
  }
  const NewerButton = () => { const n = state.live && state.live.app && state.live.app.newer; return state.owner && n && state.later === n.v && !state.getting ? html`<button class="chip up" title=${`Version ${n.v} is out`} onClick=${() => set({ later: 0, open: null })}>Update</button>` : null; };
  function Chip() {
    const l = state.live || {}, r = l.raid, on = l.logs && !state.offline;
    return html`<button class=${"chip" + (on ? " on" : "")} aria-expanded=${state.open === "sync"} onClick=${() => set({ open: state.open === "sync" ? null : "sync" })}><i></i><span>${state.getting ? "Updating" : state.offline ? "Server stopped" : r ? `In raid: ${short(db.map[r.map]) || "unknown map"}` : l.loading ? "Loading into raid" : l.logs ? "Tarkov linked" : l.off && l.off.logs ? "Tarkov link off" : "Link Tarkov"}</span><b>${MODE[state.mode]}</b></button>`;
  }
  function Qr({ url }) {
    const ref = useRef();
    useEffect(() => { const q = qrcode(0, "M"); q.addData(url); q.make(); ref.current.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }, [url]);
    return html`<div class="qr" ref=${ref} role="img" aria-label="Link for your phone"></div>`;
  }
  function SyncPanel() {
    const l = state.live || {}, [path, setPath] = useState(""), [msg, setMsg] = useState(""), [ver, setVer] = useState("");
    const newest = async () => { setVer("Checking"); const r = await Sync.post("/api/version", { do: "look" }).catch(() => ({})); setVer(!r.ok ? "Couldn't reach GitHub. Try again in a bit." : !r.newer ? "You have the newest version." : l.raid || l.loading ? `Version ${r.newer.v} is out. You can get it after this raid.` : ""); };
    const raids = (l.raids || []).filter((r) => r.mode === state.mode).slice(-4).reverse(), active = state.tracked.length;
    const connect = async () => { const r = await Sync.post("/api/paths", { install: path }); setMsg(r.ok ? "Found it." : "There's no Logs folder in there. Choose the folder that holds EscapeFromTarkov.exe."); };
    const phone = async (on) => { const r = await Sync.post("/api/phone", { on }); if (on && !r.live.phone) setMsg("Couldn't open the phone link. Check this PC is on your home network."); };
    const off = l.off || {}, flip = (k, name) => (state.owner ? html`<button class="btn sm" aria-label=${(off[k] ? "Turn on " : "Turn off ") + name} onClick=${() => Sync.post("/api/read", { [k]: !!off[k] })}>${off[k] ? "Turn on" : "Turn off"}</button>` : null);
    return html`<section class="flyout sync" role="dialog" aria-label="Tarkov link">
      <h3>Character</h3><div class="pick">${Object.entries(MODE).map(([k, n]) => html`<button aria-pressed=${state.mode === k} onClick=${() => Sync.post("/api/character", { mode: k })}>${n}</button>`)}</div>
      <p class="fine">Follows the character you load in Tarkov. Each one keeps its own progress.</p>
      <div class="me-row"><label for="level">Level</label><input id="level" type="number" min="1" max="79" inputmode="numeric" value=${state.level ?? ""} onChange=${(e) => { const n = parseInt(e.target.value, 10); set({ level: n >= 1 && n <= 79 ? n : null }); }} />
        <div class="pick">${["BEAR", "USEC"].map((f) => html`<button aria-pressed=${state.faction === f} onClick=${() => set({ faction: state.faction === f ? null : f })}>${f}</button>`)}</div></div>
      <h3>From Tarkov</h3>
      <ul class="links"><li class=${l.logs ? "ok" : ""}><${I} n=${l.logs ? "check" : "close"} /><div><b>Quests and raids</b><span>${l.logs ? `${plural(active, "active quest")}, ${state.done.length} done` : off.logs ? "Off. Add and finish quests yourself." : "Tarkov's folder wasn't found"}</span></div>${flip("logs", "quests and raids")}</li>
        <li class=${l.shots ? "ok" : ""}><${I} n=${l.shots ? "check" : "close"} /><div><b>Where you are</b><span>${l.shots ? "Take a screenshot in raid and you appear on the map" : off.shots ? "Off. Screenshots don't move you." : "Shows up after your first screenshot in Tarkov"}</span></div>${flip("shots", "where you are")}</li></ul>
      ${state.owner && !off.shots ? html`<label class="switch"><input type="checkbox" checked=${!!(l.tidy && l.tidy.on)} onChange=${(e) => Sync.post("/api/tidy", { on: e.target.checked })} />Clear screenshots after each raid</label>
      <p class="fine">A minute after a raid ends, the screenshots you took in it go to the Recycle Bin. Your other pictures stay.${l.tidy && l.tidy.last ? ` Last time it cleared ${l.tidy.last.n}.` : ""}${l.logs ? "" : " This needs Quests and raids switched on, so it knows when a raid ends."}</p>
      <details class="easy"><summary>Take them without thinking about it</summary><ol><li>In Tarkov, open Settings, then Controls, and find the screenshot key.</li><li>Set it to a key you use all the time, like the one that opens your inventory.</li><li>Change its press type to Release, so the key still does its usual job when you press it.</li></ol>
        <p class="fine">Now you update the map every time you let go of that key. If the game stutters, try Double click instead. Don't use a macro or a program that presses the key for you: anti-cheat can treat that as cheating.</p></details>` : null}
      <p class="fine">Both only read files Tarkov saves on this PC. Battlestate hasn't approved tools that do this. With both off, this is just a website.</p>
      ${!l.logs && !off.logs && state.owner ? html`<div class="me-row"><input aria-label="Tarkov folder" placeholder="C:\\Battlestate Games\\Escape from Tarkov" value=${path} onInput=${(e) => setPath(e.target.value)} /><button class="btn" disabled=${!path} onClick=${connect}>Link</button></div>` : null}
      <label class="switch"><input type="checkbox" checked=${state.follow} onChange=${(e) => set({ follow: e.target.checked })} />Follow me: open the map I load into and keep me on screen</label>
      ${Voice.can ? html`<label class="switch"><input type="checkbox" checked=${state.voice} onChange=${Voice.toggle} />Say directions out loud after each screenshot</label>${state.voice ? html`<div class="me-row vol"><label for="vol">Volume</label><input id="vol" type="range" min="0.1" max="1" step="0.1" value=${state.voiceVol} onChange=${(e) => { set({ voiceVol: +e.target.value }); Voice.say("This loud.", true); }} /></div>` : null}` : null}
      ${raids.length ? html`<h3>Last raids</h3><ul class="raids">${raids.map((r) => html`<li><b>${short(db.map[r.map])}</b><span>${r.scav ? "Scav" : "PMC"}${r.end ? `, ${Math.round((r.end - r.start) / 6e4)} min` : ""}</span><small>${new Date(r.start).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</small></li>`)}</ul>` : null}
      ${state.owner ? html`<h3>On your phone</h3>${l.phone ? html`<div class="phone"><${Qr} url=${l.phone} /><div><p>Scan this on the same Wi-Fi. It shows the same map, quests and position.</p><button class="btn sm" onClick=${() => phone(false)}>Turn off</button></div></div>` : html`<button class="btn" onClick=${() => phone(true)}><${I} n="phone" />Use as a second screen</button><p class="fine">Lets devices on your home network open this with a private link. Windows may ask for permission.</p>`}` : null}
      ${msg ? html`<p role="status">${msg}</p>` : null}
      <h3>Quest data</h3><div class="me-row"><p>${new Date(db.stamp).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${l.updateFailed ? ". tarkov.dev couldn't be reached." : ""}</p><button class="btn sm" disabled=${l.updating} onClick=${() => Sync.post("/api/update")}>${l.updating ? "Updating" : "Update"}</button></div>
      ${l.app && l.app.v ? html`<h3>This app</h3><p>Version ${l.app.v}${l.app.at ? `, ${new Date(l.app.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}. ${l.app.note}</p>
        ${state.owner ? html`<div class="me-row">${l.app.newer ? html`<p>Version ${l.app.newer.v} is out.</p><button class="btn sm main" disabled=${state.getting} onClick=${() => { set({ open: null }); getIt(); }}>Update now</button>` : html`<p role="status">${ver}</p><button class="btn sm" onClick=${newest}>Check for updates</button>`}</div>` : null}` : null}
      <p class="credit">Quest data, prices and satellite images from <a href="https://tarkov.dev" target="_blank" rel="noopener">tarkov.dev</a>. Drawings by Shebuka, <a href="https://github.com/the-hideout/tarkov-dev-svg-maps" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>, recoloured. Game artwork belongs to Battlestate Games. <a href="/licenses.txt" target="_blank" rel="noopener">Licences</a>.</p>
    </section>`;
  }

  // Doors and stairs on the way to what's next, from where your last screenshot was.
  function WayThere() { const w = Paths.now(); return w && w.text ? html`<p class="strip-way">${innerWidth <= 760 && !state.bare && w.next ? w.next : w.text}</p>` : null; } // half a phone screen has room for the next step only
  // --- what's next, along the bottom of the map
  const lead = (at, what, spin, act) => html`<div class="strip"><button class="strip-go" onClick=${act}>
        ${at.here ? html`<span class="strip-far"><b>You're here</b></span>` : html`<span class="compass" style=${{ transform: `rotate(${at.angle.toFixed(0)}deg)` }}><${I} n="here" /></span><span class="strip-far"><b>${num(at.d)} m</b><span>${at.wind}${at.side ? `, ${at.side}` : ""}</span></span>`}
        ${what}</button>${spin}${at.here ? null : html`<${WayThere} />`}</div>`;
  function ScavStrip() {
    const r = Run.current(), n = r.start && Run.next(), me = state.me && state.me.map === state.map ? state.me : null;
    if (!n) return Run.live() && !r.why ? html`<div class="strip hint"><${I} n="here" /><p>Take a screenshot in Tarkov and your loot route starts from there.</p></div>` : null;
    const at = Plan.aim({ p: r.start, dir: me && me.p === r.start ? me.dir : null }, n.p);
    if (n.exit) return lead(at, html`<span class="strip-exit"><${I} n="exit" /></span><span class="strip-what"><b>${n.exit.n}</b><span>${r.ticked ? "Time to leave." : "Time to leave. Double-tap O to check it's one of yours."}</span></span>`, null, () => showSpots([n.p]));
    return lead({ ...at, here: n.stop.here }, html`<span class="strip-num">1</span><span class="strip-what"><b>${n.stop.n}</b><span>${inside(n.stop)}</span></span>`,
      html`<button class="btn sm main" onClick=${() => Run.gone(n.stop, true)}><${I} n="check" />Looted</button><button class="btn sm" onClick=${() => Run.gone(n.stop)}>Skip</button>`, () => showSpots([n.p]));
  }
  function Strip() {
    if (state.ruler) return html`<div class="strip hint"><${I} n="ruler" /><p>${state.ruler.length < 2 ? "Click two points to measure between them. Keep clicking to add more." : "Keep clicking to add to the line."}</p>${state.ruler.length ? html`<button class="btn sm" onClick=${() => set({ ruler: [] })}>Start again</button>` : null}<button class="btn sm" onClick=${() => set({ ruler: null })}>Close ruler</button></div>`;
    if (state.drill || state.quest || !["quests", "plan"].includes(state.tab)) return null;
    if (Run.on()) return html`<${ScavStrip} />`;
    const j = Plan.goal(), l = state.live || {}, known = state.me && state.me.map === state.map;
    if (!j) {
      const w = Plan.wayOut(), back = Plan.skipped().length;
      return w ? lead(w, html`<span class="strip-exit"><${I} n="exit" /></span><span class="strip-what"><b>${w.exit.n}</b><span>${w.wait ? `Shut for about ${w.wait} more min.` : w.exit.un ? "Open while the UN is friendly." : (w.exit.sure > 2 && MapView.exitHint(w.exit)) || "Double-tap O to check it."}</span>${w.backup ? html`<span>Backup: ${w.backup.n}</span>` : null}</span>`,
        html`${w.backup ? html`<button class="btn sm" title="Tarkov didn't give you this exit" onClick=${() => Plan.notMine(w.exit.n)}>Not on my list</button>` : null}${back ? html`<button class="btn sm" onClick=${() => Plan.patch({ skip: [] })}>Undo skip</button>` : null}`, () => showSpots([w.p])) : null;
    }
    if (!known) return l.shots && l.raid && l.raid.map === state.map ? html`<div class="strip hint"><${I} n="here" /><p>Take a screenshot in Tarkov and you'll appear here, with the way to your best next stop.</p></div>` : null;
    return lead(j, html`<${Face} t=${j.q.t} s="38" /><span class="strip-what"><b>${j.q.n}</b><span>${j.me ? "" : `For ${Mates.list(j.pals.map((m) => m.name))}. `}${j.o.d}</span>${j.also.length ? html`<span>Also here: ${Mates.list(j.also)}</span>` : null}</span>`,
      html`${j.me ? html`<button class="btn sm main" onClick=${() => Store.tickObjective(j.o.id)}><${I} n="check" />Done</button>` : null}<button class="btn sm" title="Skip for this raid" onClick=${() => Plan.skip([j.o.id])}>Skip</button>`,
      () => { set({ objective: j.o.id }); showSpots([j.p]); });
  }

  const Toasts = () => html`<div class="toasts" role="status">${state.toasts.map((t) => html`<button key=${t.id} class="toast" onClick=${() => { if (t.open) openQuest(t.open); if (t.act) { t.act(); set({ toasts: state.toasts.filter((x) => x.id !== t.id) }); } }}>${t.art ? html`<span class="art" style=${{ backgroundImage: `url(/a/${t.art}.webp)` }}></span>` : null}<span><small>${t.title}</small><b>${t.text}</b></span></button>`)}</div>`;

  function App() {
    useEffect(() => { const s = document.querySelector(".strip"); document.documentElement.style.setProperty("--strip", `${s ? s.offsetHeight : 48}px`); });
    if (!state.ready) return html`<div class="boot"><img src="icon.svg" width="72" height="72" alt="" /><h1>Raid Sheet</h1><p>${state.stuck ? "Can't get the quest data. Check your internet connection; this page keeps trying." : "Getting today's quests and maps"}</p></div>`;
    return html`<div class=${"hud" + (state.bare ? " bare" : "")}>
      ${state.bare ? null : html`<${Side} />`}
      <div class="stage"><div class="corner"><${NewerButton} /><${Pals.Button} /><${Chip} /></div><${Rail} />
        ${state.open === "layers" ? html`<${Layers} />` : state.open === "sync" ? html`<${SyncPanel} />` : state.open === "friends" ? html`<${Pals.Panel} />` : null}
        ${state.deepBusy ? html`<div class="building" role="status"><i></i>Building ${short(here())} in 3D</div>` : null}
        <${Strip} /><div class="topleft"><${Newer} /><${Pals.Strip} /><${Toasts} /></div></div>
      ${state.pinging ? html`<${PingMenu} />` : null}${state.open === "maps" ? html`<${Maps} />` : null}
    </div>`;
  }

  // --- keys, wheel, size
  addEventListener("keydown", (e) => {
    if (!state.ready || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") return state.pinging ? set({ pinging: null }) : state.aiming ? pickPoint() : state.open ? set({ open: null }) : state.apart != null && !(Deep.scene && Deep.scene.whole) ? Deep.fold() : state.ruler ? set({ ruler: null }) : state.quest ? leave() : state.search ? set({ search: "" }) : null;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "/" && state.tab === "keep") { e.preventDefault(); set({ bare: false }); requestAnimationFrame(() => document.getElementById("keepfind")?.focus()); }
    else if (k === "g") set({ tab: "guns", quest: null, objective: null, open: null, bare: false });
    else if (k === "k") set({ tab: "keep", quest: null, objective: null, open: null, bare: false });
    else if (k === "/") { e.preventDefault(); set({ tab: "quests", quest: null, bare: false }); requestAnimationFrame(() => document.getElementById("search")?.focus()); }
    else if (k === "h") bare(); else if (k === "3") deep(); else if (k === "n" && state.deep) Deep.north(); else if (k === "l") layer("heat"); else if (k === "u" && here().un) layer("un"); else if (k === "p") pickPoint(); else if (k === "v" && Voice.can) Voice.toggle(); else if (k === "r") set({ ruler: state.ruler ? null : [] }); else if (k === "m") set({ open: state.open === "maps" ? null : "maps" });
    else if (k === "b" && MapView.art.tiles && MapView.art.svg) set({ base: { both: "satellite", satellite: "drawing", drawing: "both" }[state.base] });
  });
  addEventListener("pointerdown", (e) => { if (state.pinging && !e.target.closest(".pingmenu")) set({ pinging: null }); if (state.open && !e.target.closest(".flyout, .sheet-over, .chip, .tool, .mapname")) set({ open: null }); });
  for (const id of ["map", "deep"]) document.getElementById(id).addEventListener("wheel", (e) => { if (!e.altKey) return; e.preventDefault(); e.stopPropagation(); stepFloor(e.deltaY < 0 ? 1 : -1); }, { capture: true, passive: false });
  addEventListener("resize", () => state.ready && MapView.resize());
  new ResizeObserver(() => state.ready && MapView.resize()).observe(document.getElementById("map")); // on a phone the map grows when the panels are hidden

  // Listening starts before the first request goes out, so nothing that arrives early is missed.
  // The map opens first, because the panels ask it what's on it. It's fitted once the panels are up, to know how much room they leave.
  const paint = () => {
    const opened = state.ready && MapView.sync();
    render(html`<${App} />`, document.getElementById("ui"));
    if (opened) MapView.settle();
  };
  Store.subscribe(paint);
  paint();
  Sync.start();
})();

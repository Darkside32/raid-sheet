/* Stash check: paste a picture of your stash and see what to keep, what to sell and which trader pays most. */
(function () {
  "use strict";
  const { html, useEffect, useReducer, useRef } = htmPreact;
  const { state, db, set } = Store;
  const JAEGER = "5c0647fdd443bc2504c2d371";

  let D = null, from = "", at = new Map(), busy = null;
  const fresh = () => D && from === state.mode + db.stamp;
  function load() {
    const key = state.mode + db.stamp;
    if (D && from === key) return Promise.resolve();
    busy = busy || fetch("/api/stash/" + state.mode).then((r) => { if (!r.ok) throw new Error("no data"); return r.json(); }).then((d) => { D = d; from = key; at = new Map(d.items.map((it, i) => [it[0], i])); }).finally(() => { busy = null; });
    return busy;
  }
  const words = async (canvas) => {
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
    return (await (await fetch("/api/picture", { method: "POST", headers: { "content-type": "image/jpeg" }, body: blob })).json()).words || [];
  };

  // --- reading, and adding a second picture to the first
  let scraps = []; // cut-outs of what couldn't be read; only for this visit
  const cutout = (img, c, p) => { const k = document.createElement("canvas"); k.width = c.w * 64; k.height = c.h * 64; const x = k.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, c.x, c.y, c.w * p, c.h * p, 0, 0, k.width, k.height); return k.toDataURL("image/jpeg", 0.85); };
  // Two pictures of one stash usually overlap, scrolled by some amount. The same items one step apart give it away.
  // What's new is moved into the first picture's place in the stash, so a third picture lines up with both.
  function overlap(old, now, pics) {
    const votes = new Map(), twin = (a, b) => a.id === b.id && a.w === b.w && Math.abs(a.x - b.x) < 0.2;
    for (const a of now) if (a.main) for (const b of old) if (b.main && twin(a, b)) { const d = Math.round((b.y - a.y) * 10); for (const k of [d - 1, d, d + 1]) votes.set(k, (votes.get(k) || 0) + 1); }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0], shift = best && best[1] >= 3 ? best[0] / 10 : pics * 100;
    return now.map((a) => (a.main ? { ...a, y: Math.round((a.y + shift) * 100) / 100 } : a)).filter((a) => !old.some((b) => a.main === b.main && twin(a, b) && Math.abs(a.y - b.y) < 0.35));
  }
  async function read(file, quiet) {
    if (!quiet) set({ stashSays: { busy: true } });
    try {
      const [img] = await Promise.all([createImageBitmap(file), load()]);
      if (!quiet && window.kitOnly && (await window.kitOnly(img))) return set({ stashSays: null });
      const r = await Eye.read(img, D.items, words);
      if (r.found.length < (quiet ? 8 : 1)) {
        if (!quiet) set({ stashSays: { miss: "I couldn't find any items in that picture. Take it with your stash open and the item names showing." } });
        return false;
      }
      const main = r.grids.slice().sort((a, b) => b.list.length - a.list.length)[0], r2 = (n) => Math.round(n * 100) / 100;
      const now = r.found.map((m) => ({ id: D.items[m.i][0], n: D.items[m.i][8] > 1 ? m.n || 0 : 1, x: r2(m.x / r.p), y: r2(m.y / r.p), w: m.w, h: m.h, main: m.g === main ? 1 : 0, mark: m.mark ? 1 : 0, ...(m.same && m.same.length ? { same: m.same.map((i) => D.items[i][0]) } : {}) }));
      const had = state.stash && state.stash.mode === state.mode ? state.stash : null, add = had ? overlap(had.list, now, had.pics) : now;
      if (!had) scraps = [];
      const again = had && !add.length;
      if (!again) scraps = scraps.concat(r.missed.map((c) => cutout(img, c, r.p))).slice(0, 60);
      set({
        tab: "keep", keepFind: "", quest: null, objective: null, open: null, bare: false, stashOpen: true,
        stash: { mode: state.mode, pics: had ? had.pics + (again ? 0 : 1) : 1, list: had ? had.list.concat(add) : now, ticked: null },
        stashSays: { ok: again ? "That's the same screenshot again, so nothing was added." : had ? `Added ${add.length} more${add.length < now.length ? `. ${now.length - add.length} were already counted` : ""}.` : null },
      });
      requestAnimationFrame(() => { const b = document.querySelector(".bench"); if (b && !had) { b.scrollTop = 0; if (innerWidth <= 760) b.scrollIntoView(); } });
      return true;
    } catch { if (!quiet) set({ stashSays: { miss: "That picture wouldn't open. Try a PNG or JPG screenshot." } }); return false; }
  }
  const picture = (list) => [...(list || [])].find((f) => /^image\//.test(f.type));
  addEventListener("paste", (e) => { const f = state.ready && state.tab === "keep" && picture(e.clipboardData && e.clipboardData.files); if (f) { e.preventDefault(); read(f); } });
  addEventListener("dragover", (e) => { if (state.tab === "keep") { e.preventDefault(); document.body.classList.add("dropping"); } });
  addEventListener("drop", (e) => { if (state.tab !== "keep") return; e.preventDefault(); const f = picture(e.dataTransfer.files); if (f) read(f); });

  // --- what it all means
  const NAME = 1, SHORT = 2, KIND = 5, BASE = 6, WHO = 7, STACK = 8, BUILT = 9;
  function pays(it) { // [roubles for one, trader id]
    const base = it[BUILT] ? it[BUILT][3] : it[BASE];
    let best = [0, null];
    for (const i of it[WHO]) { const t = D.traders[i], l = state.ll[t.id] || 1, row = t.pay.find((x) => x[0] === l) || t.pay[0], rub = Math.floor(base * row[1]); if (rub > best[0]) best = [rub, t.id]; }
    return best;
  }
  // Parts in the stash that would do your gun some good.
  function forGun() {
    const out = new Map();
    if (!state.gun || !Guns.ready(state.mode, db.stamp)) return out;
    const gi = Guns.find(state.gun); if (gi < 0) return out;
    const g = Guns.data.guns[gi], own = state.gunOwn[state.gun] ? Guns.indexes(state.gunOwn[state.gun]) : g.own;
    for (const s of Guns.slotsOf(g, own)) for (const n of s.fits) {
      const p = Guns.part(n), was = s.n === null ? { r: 0, z: null } : Guns.part(s.n);
      if (n === s.n || own.includes(n)) continue;
      if (p.z && !was.z) out.set(p.id, "sight"); else if (p.r < was.r) out.set(p.id, Math.round((was.r - p.r) * 1000) / 10);
    }
    return out;
  }
  function advice() {
    const piles = new Map();
    for (const e of state.stash.list) {
      const it = D.items[at.get(e.id)]; if (!it) continue;
      const p = piles.get(e.id) || { id: e.id, it, n: 0, marked: 0, squares: 0, unread: false, same: null, keep: [] };
      p.n += e.n || 1; p.marked += e.mark; p.squares += e.w * e.h; p.unread = p.unread || (it[STACK] > 1 && !e.n); p.same = e.same || p.same;
      piles.set(e.id, p);
    }
    const all = [...piles.values()], keysDone = new Set(), got = {};
    all.forEach((p) => { p.free = p.n; p.markedFree = p.marked; });
    const which = (ids) => all.filter((p) => p.free && (ids.includes(p.id) || (p.same && p.same.some((x) => ids.includes(x)))));
    // What needs an item soonest gets it first. Broad asks like "any medicine" come last, only for active quests, and
    // take the cheapest things that count.
    const needs = Keep.needs(), broad = (n) => n.all.length > 12;
    for (const n of needs.filter((n) => !broad(n)).concat(needs.filter((n) => broad(n) && n.tier === 0))) {
      if (n.key) { if (keysDone.has(n.k)) continue; const p = which(n.any)[0]; if (p) { keysDone.add(n.k); p.free--; p.keep.push({ need: n, n: 1 }); if (!p.same) got[n.id] = 1; } continue; }
      let left = n.n;
      const some = broad(n) ? which(n.all).filter((p) => !n.fir || p.markedFree).sort((a, b) => pays(a.it)[0] - pays(b.it)[0]) : which(n.all);
      for (const p of some) {
        const take = Math.min(broad(n) && n.fir ? p.markedFree : p.free, left), sure = n.fir ? Math.min(take, p.markedFree) : take;
        if (!take) break;
        p.free -= take; left -= take; if (n.fir) p.markedFree -= sure;
        p.keep.push({ need: n, n: take, sure }); if (sure && !p.same) got[n.id] = (got[n.id] || 0) + sure;
      }
    }
    const gun = forGun(), keep = [], later = [], yours = [], none = [], sell = new Map();
    let rub = 0, squares = 0;
    for (const p of all) {
      const [one, t] = pays(p.it); p.one = one; p.t = t; p.fits = gun.get(p.id);
      p.each = p.squares / p.n; // squares for one
      if (p.keep.length) (p.keep.some((k) => k.need.tier < 3) ? keep : later).push(p);
      if (!p.free || p.it[KIND] === "money") continue;
      if (p.fits || p.it[KIND] !== "loot") { yours.push(p); continue; }
      if (!t) { none.push(p); continue; }
      if (!sell.has(t)) sell.set(t, { t, list: [], rub: 0 });
      const s = sell.get(t), worth = one * p.free; s.list.push(p); s.rub += worth; rub += worth; squares += p.each * p.free;
    }
    const cheap = (a, b) => b.one * b.free - a.one * a.free, soon = (p) => Math.min(...p.keep.map((k) => k.need.tier));
    keep.sort((a, b) => soon(a) - soon(b) || a.it[NAME].localeCompare(b.it[NAME])); later.sort((a, b) => a.it[NAME].localeCompare(b.it[NAME]));
    sell.forEach((s) => s.list.sort(cheap)); yours.sort((a, b) => !!b.fits - !!a.fits || (b.it[KIND] === "key") - (a.it[KIND] === "key") || cheap(a, b));
    return { keep, later, yours, none, sell: [...sell.values()].sort((a, b) => b.rub - a.rub), rub, squares: Math.round(squares), got };
  }
  const doors = (id) => db.maps.filter((m) => (m.locks || []).some((k) => k.k === id)).map((m) => m.name);

  function screen({ I, Face, num, plural, openQuest, toast }) {
    const hide = (e) => { e.target.style.visibility = "hidden"; };
    const Pic = ({ p, n }) => html`<span class="cell"><img src=${`/a/${p.it[BUILT] ? p.it[BUILT][0] : p.id}-grid-image.webp`} alt="" loading="lazy" onError=${hide} />${n > 1 ? html`<b>${num(n)}</b>` : null}</span>`;
    const mineOnly = () => state.stash && state.stash.mode === state.mode;

    function StashAsk() {
      const file = useRef(null), says = state.stashSays || {}, has = mineOnly();
      return html`<section class="stash-ask">
        <div><button class="btn main" disabled=${says.busy} onClick=${() => file.current.click()}><${I} n="photo" />${says.busy ? "Reading your stash…" : has ? "Add another screenshot" : "Check my stash"}</button>
          ${has && !state.stashOpen ? html`<button class="btn" onClick=${() => set({ stashOpen: true })}>Show it</button>` : state.stashOpen ? html`<button class="btn" onClick=${() => set({ stashOpen: false, stashSays: null })}>Back to the map</button>` : null}</div>
        <input ref=${file} type="file" accept="image/*" hidden onChange=${(e) => { const f = picture(e.target.files); e.target.value = ""; if (f) read(f); }} />
        <p class=${says.miss ? "warn" : "fine"} role="status">${says.miss || says.ok || (innerWidth > 760 ? (has ? "Scrolled down? Paste the next one with Ctrl+V. " : "Or copy a screenshot of it and press Ctrl+V. ") : "") + (has ? "Anything in both screenshots is counted once." : "It tells you what to keep and what to sell.")}</p>
      </section>`;
    }

    const why = (p) => {
      const seen = new Set();
      return p.keep.filter((k) => { const id = k.need.q ? k.need.q.id : k.need.h.id + k.need.l; if (seen.has(id)) return false; seen.add(id); return true; }).slice(0, 3)
        .map((k) => (k.need.q ? html`<button class="link" onClick=${() => { set({ stashOpen: false }); openQuest(k.need.q.id); }}>${k.need.q.n}</button>` : html`<span>${k.need.h.n} ${k.need.l}</span>`));
    };
    const Pal = ({ p }) => { const l = Mates.wanting(p.id); return l.length ? html`<small class="for" style=${{ "--c": Mates.colour(l[0].m) }}><i></i>${l[0].m.name} needs ${l[0].key ? "this key" : l[0].n > 1 ? num(l[0].n) : "one"} for ${l[0].q.n}${l[0].fir ? ", found in raid" : ""}</small>` : null; };
    function KeepRow({ p, late }) {
      const n = p.n - p.free, fir = p.keep.some((k) => k.need.fir), sure = p.keep.every((k) => !k.need.fir || k.sure === k.n);
      return html`<li class="pile"><${Pic} p=${p} n=${n} /><div><b>${p.it[NAME]}</b><p class="whys">${why(p)}</p>${late || p.free ? html`<${Pal} p=${p} />` : null}
        ${fir ? html`<small class=${sure ? "good" : "wanted"}>${sure ? "Found in raid" : "Only counts with the found in raid tick"}</small>` : null}
        ${p.same ? html`<small>${p.same.length + 1} items look exactly like this. Check its full name in game.</small>` : null}
        ${late && p.t ? html`<small>${num(p.one * n)} ₽ from ${db.traders[p.t]}</small>` : null}${p.free ? html`<small>Keep ${num(n)} of ${num(p.n)}</small>` : null}</div></li>`;
    }
    const SellRow = ({ p }) => html`<li class="pile"><${Pic} p=${p} n=${p.free} /><div><b>${p.it[NAME]}</b><${Pal} p=${p} />${p.keep.length ? html`<small>${num(p.n - p.free)} more to keep</small>` : p.unread ? html`<small>I couldn't read how many, so this is for one</small>` : null}${p.same ? html`<small>One of ${p.same.length + 1} that look the same, so check the name</small>` : null}</div><span class="rub">${num(p.one * p.free)} ₽</span></li>`;
    function YourRow({ p }) {
      const open = p.it[KIND] === "key" ? doors(p.id) : [];
      return html`<li class="pile"><${Pic} p=${p} n=${p.free} /><div><b>${p.it[NAME]}</b><${Pal} p=${p} />
        ${p.fits ? html`<small class="good">${p.fits === "sight" ? "A sight that fits" : `${p.fits}% less recoil on`} your ${Guns.part(Guns.data.guns[Guns.find(state.gun)].p).s}</small>` : null}
        ${p.it[KIND] === "key" ? html`<small>${p.same ? `One of ${p.same.length + 1} keys that look the same` : open.length ? `Opens a door on ${open.slice(0, 2).join(" and ")}` : "A key"}</small>` : null}
        ${p.t ? html`<small>${num(p.one * p.free)} ₽ from ${db.traders[p.t]}${p.it[BUILT] ? " with standard parts" : p.unread ? ", if it's just one" : ""}</small>` : null}</div></li>`;
    }

    function StashBoard() {
      const [, again] = useReducer((x) => x + 1, 0), wrong = useRef(false), more = useRef(false);
      useEffect(() => {
        let on = true;
        const get = () => Promise.all([load(), state.gun ? Guns.load(state.mode, db.stamp).catch(() => {}) : null]).then(() => { wrong.current = false; if (on) again(); }, () => { wrong.current = true; if (on) { again(); setTimeout(() => on && get(), 5000); } });
        get();
        return () => { on = false; };
      }, [state.mode, db.stamp, state.gun]);
      if (!mineOnly()) return html`<div class="bench bench-empty"><div><${I} n="photo" /><h2>Paste a screenshot of your stash</h2><p>Open your stash in Tarkov, take a screenshot, then press Ctrl+V here or drop the picture in.</p></div></div>`;
      if (!fresh()) return html`<div class="bench"><p class="empty">${wrong.current ? "The item list isn't here yet. It downloads with the next data update, so check your internet connection." : "Getting the item list…"}</p></div>`;
      const s = state.stash, a = advice(), count = s.list.length, up = Object.entries(a.got).filter(([id, n]) => (state.got[id] || 0) < n);
      const tick = () => set({ got: { ...state.got, ...Object.fromEntries(up) }, stash: { ...s, ticked: Object.fromEntries(up.map(([id]) => [id, state.got[id] || 0])) } });
      const undo = () => { const got = { ...state.got }; for (const [id, n] of Object.entries(s.ticked)) if (n) got[id] = n; else delete got[id]; set({ got, stash: { ...s, ticked: null } }); };
      const shown = more.current ? a.yours : a.yours.slice(0, 12);
      return html`<div class="bench">
        <header class="stash-top"><div><h2>Your stash</h2><p>${plural(count, "item")} read from ${plural(s.pics, "screenshot")}. Trader prices only, no flea market.</p>
            <button class="btn sm" onClick=${() => { scraps = []; set({ stash: null, stashSays: null }); }}>Start again</button></div>
          <div class="gstats"><div class="gstat"><b>${num(a.rub)} ₽</b><span>from selling</span><small>${plural(a.sell.reduce((n, x) => n + x.list.length, 0), "kind")} of item</small></div><div class="gstat"><b>${a.squares}</b><span>squares freed</span><small>if you sell it all</small></div></div></header>

        <section><h3>Keep these</h3>
          ${a.keep.length ? html`<ul class="piles">${a.keep.map((p) => html`<${KeepRow} key=${p.id} p=${p} />`)}</ul>` : html`<p class="empty flat">Nothing here is needed for your active quests, your next hideout levels or quests you can pick up.</p>`}
          ${s.ticked ? html`<p class="tickoff"><span class="good">Your keep list is up to date.</span><button class="link" onClick=${undo}>Undo</button></p>`
            : up.length ? html`<p class="tickoff"><button class="btn sm" onClick=${tick}><${I} n="check" />Tick what I have off my keep list</button></p>` : null}</section>

        <section><h3>Sell these</h3>
          ${a.sell.length ? html`<div class="buyers">${a.sell.map((x) => html`<div key=${x.t} class="buyer"><header><${Face} t=${x.t} s="44" /><b>${db.traders[x.t]}</b><span class="rub">${num(x.rub)} ₽</span></header>
              ${x.t === JAEGER && !state.done.some((id) => db.quest[id] && db.quest[id].n === "Introduction") ? html`<p class="fine">If Jaeger isn't trading with you yet, hold on to these. The quest Introduction opens the shop.</p>` : null}
              <ul class="piles one">${x.list.map((p) => html`<${SellRow} key=${p.id} p=${p} />`)}</ul></div>`)}</div>` : html`<p class="empty flat">There's nothing here I'd sell.</p>`}
          ${a.none.length ? html`<p class="fine">No trader buys ${a.none.map((p) => p.it[SHORT]).join(", ")}.</p>` : null}</section>

        ${a.yours.length ? html`<section><h3>Yours to use</h3><p class="fine">Guns, ammo, gear, meds and keys. Sell only what you won't take into a raid.</p><ul class="piles">${shown.map((p) => html`<${YourRow} key=${p.id} p=${p} />`)}</ul>
          ${shown.length < a.yours.length ? html`<button class="btn sm" onClick=${() => { more.current = true; again(); }}>Show ${a.yours.length - shown.length} more</button>` : null}</section>` : null}
        ${a.later.length ? html`<section><h3>Needed later</h3><p class="fine">For quests or hideout levels you can't start yet. Keep them if you have room.</p><ul class="piles">${a.later.map((p) => html`<${KeepRow} key=${p.id} p=${p} late=${true} />`)}</ul></section>` : null}
        ${scraps.length ? html`<section><h3>I couldn't read these</h3><p class="fine">Check them yourself before you sell anything.</p><div class="scraps">${scraps.map((u) => html`<img src=${u} alt="" />`)}</div></section>` : null}
      </div>`;
    }
    return { StashAsk, StashBoard };
  }

  window.Stash = { read, load, advice, overlap, screen, get data() { return D; } };
})();

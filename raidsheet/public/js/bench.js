/* The Gear tab: paste a screenshot of your Gear screen or a gun, and see what to change and what to buy. */
(function () {
  "use strict";
  const { html, useEffect, useReducer, useRef } = htmPreact;
  const { state, db, set } = Store;

  window.Bench = function ({ I, Face, num }) {
    const P = (n) => Guns.part(n), hide = (e) => { e.target.style.visibility = "hidden"; };
    const Pic = ({ id, name }) => html`<span class="cell"><img src=${`/a/${id}-grid-image.webp`} alt="" title=${name} loading="lazy" onError=${hide} /></span>`;
    const pct = (r) => Math.abs(Math.round(r * 1000) / 10), one = (n) => Math.round(Math.abs(n) * 10) / 10;
    const trader = (i) => Guns.data.traders[i].id;
    // Names lose what the page already says: the calibre and the gun family.
    const tidy = (n) => n.replace(/\s\d+(\.\d+)?x\d+(mm)?(?= )/g, "").replace(/^(AR-15|AK|AKM\/AK-74|AK-74) (?=\S+ \S+)/, "");

    // --- what the maths needs to know
    const cap = (i) => { const l = Guns.data.traders[i].levels.filter((x) => !state.level || x[1] <= state.level); return l.length ? l[l.length - 1][0] : 1; };
    const level = (i) => Math.min(state.ll[trader(i)] || 1, cap(i));
    const gunNow = () => (Guns.data && state.gun ? Guns.find(state.gun) : -1);
    const fitted = (gi) => { const own = state.gunOwn[P(Guns.data.guns[gi].p).id]; return own ? Guns.indexes(own) : Guns.data.guns[gi].own; };
    let memo = { key: "" };
    function planFor(gi) {
      const ll = Guns.data.traders.map((_, i) => level(i)), own = fitted(gi), key = [db.stamp, state.mode, gi, ll, own, state.gunGoal, state.done.length].join("|");
      if (memo.key !== key) memo = { key, plan: Guns.plan(gi, { ll, own, goal: state.gunGoal, done: new Set(state.done) }) };
      return memo.plan;
    }
    const setOwn = (list) => set({ gunOwn: { ...state.gunOwn, [state.gun]: list && list.map((n) => P(n).id) } });
    function choose(id, own) {
      const gunOwn = { ...state.gunOwn };
      if (own !== undefined) { if (own) gunOwn[id] = own; else delete gunOwn[id]; }
      set({ gun: id, gunOwn, gunFind: "", gunRecent: [id].concat(state.gunRecent.filter((x) => x !== id)).slice(0, 5) });
      requestAnimationFrame(() => { const b = document.querySelector(".bench"); if (b) { b.scrollTop = 0; if (innerWidth <= 760) b.scrollIntoView(); } });
    }

    // --- a picture: drawn larger so small print survives, then read by the app on this PC
    const shot = (img, top, wide) => new Promise((ok) => {
      const h = Math.round(img.height * top), k = Math.min(wide / img.width, 3), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(h * k);
      const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, img.width, h, 0, 0, c.width, c.height);
      c.toBlob(ok, "image/png");
    });
    const look = async (blob) => ({ lines: [], words: [], ...(await (await fetch("/api/picture", { method: "POST", headers: { "content-type": "image/png" }, body: blob })).json()) });
    const sheet = async (c) => (await look(await new Promise((ok) => c.toBlob(ok, "image/png")))).words;
    const scan = async (img) => { const { words, lines } = await look(await shot(img, 1, 4000)), k = Math.min(4000 / img.width, 3); return { lines, words: words.map(([t, x, y, w, h]) => ({ t, x: x / k, y: y / k, w: w / k, h: h / k })) }; };
    // A Gear screen pasted on the Keep tab still belongs here, unless your stash is in the picture as well.
    async function kitOnly(img) {
      const { words } = await scan(img); if (!Gear.looksLike(words) || Gear.showsStash(words, img.width)) return false;
      if (!(await Kit.take(img, words, sheet))) return false;
      set({ tab: "guns" }); return true;
    }
    async function read(file) {
      set({ tab: "guns", quest: null, objective: null, open: null, bare: false, gunSays: { busy: true } });
      let img; try { img = await createImageBitmap(file); } catch { return set({ gunSays: { miss: "That picture wouldn't open. Try a PNG or JPG screenshot, or pick the gun below." } }); }
      try {
        await Guns.load(state.mode, db.stamp);
        const { lines: seen, words } = await scan(img);
        if (Gear.looksLike(words) && (await Kit.take(img, words, sheet))) return;
        const lines = seen.concat((await look(await shot(img, 0.14, 6000))).lines);
        const hit = Guns.recognise(lines);
        if (!hit && lines.length > 5 && (await window.Stash.read(file, true))) return set({ gunSays: null }); // it was the stash, not a gun
        if (!hit) return set({ gunSays: { miss: lines.length ? "I couldn't find a gun's name in that picture. Take it on your Gear screen, or on the gun's modding screen with the title at the top showing." : "I couldn't read any text in that picture. Pick the gun below instead." } });
        const kept = !hit.own && state.gunOwn[hit.gun];
        choose(hit.gun, hit.own || kept || null); set({ gunView: "gun" });
        set({ gunSays: { ok: hit.swapped ? `Read from your picture, with ${hit.swapped === 1 ? "one part that isn't" : `${hit.swapped} parts that aren't`} standard.` : kept ? "Read from your picture, with the parts you've set for it." : "Read from your picture. I've taken its parts as standard." } });
      } catch (e) { console.error(e); set({ gunSays: { miss: "Something went wrong while reading that. Check the app is still running on your PC, then try again." } }); }
    }
    const picture = (list) => [...(list || [])].find((f) => /^image\//.test(f.type));
    const onRoute = () => state.tab === "plan" && Run.on(); // there, a screenshot says where you are
    addEventListener("paste", (e) => { const f = state.ready && state.tab !== "keep" && picture(e.clipboardData && e.clipboardData.files); if (f) { e.preventDefault(); if (!onRoute() || !window.App.place(f)) read(f); } });
    addEventListener("dragover", (e) => { if (state.tab === "guns" || onRoute()) { e.preventDefault(); document.body.classList.add("dropping"); } });
    addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
    addEventListener("drop", (e) => { document.body.classList.remove("dropping"); if (state.tab !== "guns" && !onRoute()) return; e.preventDefault(); const f = picture(e.dataTransfer.files); if (f && (!onRoute() || !window.App.place(f))) read(f); });

    // --- small pieces
    const Effect = ({ r, e }) => html`<span class="fx">${pct(r) ? html`<span class=${r < 0 ? "good" : "bad"}>${r < 0 ? "−" : "+"}${pct(r)}% recoil</span>` : null}${one(e) ? html`<span class=${e > 0 ? "good" : "bad"}>${e > 0 ? "+" : "−"}${one(e)} ergo</span>` : null}</span>`;
    const isTrade = (o) => o[2].includes("×");
    const From = ({ o }) => html`<span class="from" title=${`${db.traders[trader(o[0])]}, level ${o[3]}`}><${Face} t=${trader(o[0])} s="26" /><span><b>${isTrade(o) ? "Trade" : o[2]}</b><small>${db.traders[trader(o[0])]}</small></span></span>`;
    const when = (o) => { const n = Guns.needs(o), q = n.quest && db.quest[n.quest], up = n.ll > level(n.i); return `${db.traders[n.t]}${up ? ` level ${n.ll}, which needs you at level ${n.lv}${n.rep ? ` with ${n.rep} standing` : ""}` : ""}${q && !state.done.includes(n.quest) ? `${up ? " and" : ","} the quest ${q.n}` : ""}`; };
    const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

    const Kit = Loadout({ I, num, Pic, From, tidy, level, isTrade, planFor, choose }), pick = (id) => { choose(id); set({ gunView: "gun" }); };

    // --- left: which gun, and what your traders are at
    function Picker() {
      const file = useRef(null), says = state.gunSays || {}, text = state.gunFind.trim().toLowerCase();
      const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ""), parts = text.split(/\s+/).map(squash).filter(Boolean);
      const hits = parts.length ? Guns.data.guns.filter((g) => { const n = squash(P(g.p).n); return parts.every((w) => n.includes(w)); }).slice(0, 12) : [];
      const recent = state.gunRecent.filter((id) => id !== state.gun && Guns.find(id) >= 0);
      return html`<section class="gun-pick">
        <button class="btn main wide" disabled=${says.busy} onClick=${() => file.current.click()}><${I} n="photo" />${says.busy ? "Reading your picture…" : "Choose a screenshot"}</button>
        <input ref=${file} type="file" accept="image/*" hidden onChange=${(e) => { const f = picture(e.target.files); e.target.value = ""; if (f) read(f); }} />
        <p class=${says.miss ? "warn" : "fine"} role="status">${says.miss || says.ok || (innerWidth > 760 ? "Or copy one and press Ctrl+V. " : "") + "Use your Gear screen, or a gun's modding screen."}</p>
        <label class="find"><${I} n="find" /><input id="gunfind" value=${state.gunFind} placeholder="Or type a gun, like M4 or AKM" autocomplete="off" onInput=${(e) => set({ gunFind: e.target.value })} onKeyDown=${(e) => { if (e.key === "Enter" && hits.length) pick(P(hits[0].p).id); if (e.key === "Escape") { e.stopPropagation(); set({ gunFind: "" }); } }} /></label>
        ${parts.length ? html`<ul class="gun-hits">${hits.map((g) => html`<li key=${g.p}><button onClick=${() => pick(P(g.p).id)}>${P(g.p).n}</button></li>`)}${hits.length ? null : html`<li class="fine">No gun by that name.</li>`}</ul>`
          : recent.length ? html`<div class="chips gun-recent">${recent.map((id) => html`<button key=${id} onClick=${() => pick(id)}>${P(Guns.data.guns[Guns.find(id)].p).s}</button>`)}</div>` : null}
      </section>`;
    }
    function Levels() {
      const put = (i, l) => set({ ll: { ...state.ll, [trader(i)]: l } });
      return html`<section class="gun-levels"><h3>Your trader levels${state.level ? html`<small>You're level ${state.level}</small>` : null}</h3>
        <ul>${Guns.data.traders.map((t, i) => { const top = cap(i), at = level(i); return html`<li key=${t.id}><${Face} t=${t.id} s="30" /><span>${db.traders[t.id]}</span>
          <span class="pick" role="group" aria-label=${`${db.traders[t.id]}'s level`}>${t.levels.map(([l, need]) => html`<button aria-pressed=${at === l} disabled=${l > top} title=${l > top ? `Opens when you're level ${need}` : null} onClick=${() => put(i, l)}>${l}</button>`)}</span></li>`; })}</ul>
        ${state.level ? null : html`<p class="fine">Set your own level in the sync panel and levels you can't have yet are greyed out.</p>`}
      </section>`;
    }
    function Fitted({ gi }) {
      const g = Guns.data.guns[gi], own = fitted(gi);
      const swap = (was, to) => { const list = own.filter((n) => n !== was); if (to >= 0) list.push(to); setOwn(list); };
      return html`<details class="gun-fitted"><summary>What's on it now</summary>
        <p class="fine">Change anything that's wrong and the advice follows.</p>
        ${Guns.slotsOf(g, own).map((s, k) => html`<label key=${k + s.slot}><span>${s.slot}</span><select onChange=${(e) => swap(s.n, +e.target.value)}>
          <option value="-1" selected=${s.n === null}>Nothing</option>${s.fits.slice().sort((a, b) => P(a).n.localeCompare(P(b).n)).map((n) => html`<option key=${n} value=${n} selected=${n === s.n}>${tidy(P(n).n)}</option>`)}</select></label>`)}
        ${state.gunOwn[state.gun] ? html`<button class="btn sm" onClick=${() => choose(state.gun, null)}>Back to standard parts</button>` : null}
      </details>`;
    }

    // --- right: the advice
    const Stat = ({ name, was, now, better }) => html`<div class="gstat"><b>${now}</b><span>${name}</span><small class=${was === now ? "" : better ? "good" : "bad"}>${was === now ? "No change" : `Was ${was}`}</small></div>`;
    function Buy({ p, gi }) {
      const own = fitted(gi);
      const fit = (b) => { const list = own.slice(); b.was.forEach((n) => { const k = list.indexOf(n); if (k >= 0) list.splice(k, 1); }); setOwn(list.concat(b.parts.map((x) => x.n))); };
      return html`<section class="b-buy"><h3>Buy these${p.rub ? html`<small>${num(p.rub)} ₽ in all</small>` : null}</h3>
        <div class="pick" role="group" aria-label="What matters most">${[["recoil", "Lowest recoil"], ["value", "Best value"]].map(([k, l]) => html`<button aria-pressed=${state.gunGoal === k} onClick=${() => set({ gunGoal: k })}>${l}</button>`)}</div>
        ${p.buy.length ? html`<ul class="buys">${p.buy.map((b) => html`<li key=${b.slot + b.parts.map((x) => x.n)}>
          ${b.parts.map((x) => html`<div class="part"><${Pic} id=${P(x.n).id} name=${P(x.n).n} /><b>${tidy(P(x.n).n)}</b><${From} o=${x.o} /></div>`)}
          <div class="after"><${Effect} r=${b.r} e=${b.e} /><small>${b.parts.length ? `${b.slot}${b.was.length ? `, instead of ${b.was.map((n) => P(n).s).join(" and ")}` : ", empty now"}` : `Take off ${b.was.map((n) => P(n).s).join(" and ")}`}</small><button class="link" onClick=${() => fit(b)}>I've fitted it</button></div></li>`)}</ul>`
          : html`<p class="empty flat">${state.gunGoal === "value" ? "Nothing your traders sell is worth the money on this gun yet." : "Your traders sell nothing that beats what's on it."}</p>`}
        ${p.mags && p.mags.buy ? html`<h4>Magazine</h4><div class="part"><${Pic} id=${P(p.mags.buy.n).id} name=${P(p.mags.buy.n).n} /><b>${tidy(P(p.mags.buy.n).n)}</b><${From} o=${p.mags.buy.o} /></div>`
          : p.mags && p.mags.later ? html`<h4>Magazine</h4><p class="fine">No bigger one yet. ${P(p.mags.later.n).cap} rounds comes from ${when(p.mags.later.o)}.</p>` : null}
      </section>`;
    }
    const zoom = (p) => (p.z[0] === p.z[1] ? `${p.z[0]}x` : `${p.z[0]}–${p.z[1]}x`);
    function Sight({ s, lead }) {
      const end = s.chain[s.chain.length - 1], first = s.chain.slice(0, -1);
      return html`<li class=${lead ? "lead" : ""}><div class="part"><${Pic} id=${P(s.n).id} name=${P(s.n).n} /><b>${tidy(P(s.n).n)}<em>${zoom(P(s.n))}</em></b><${From} o=${end.o} /></div>
        ${first.map((c) => html`<p class="with">${c.swap ? "Swap in the" : "Needs the"} ${tidy(P(c.n).n)}, ${isTrade(c.o) ? `a trade for ${c.o[2]}` : c.o[2]} from ${db.traders[trader(c.o[0])]}</p>`)}
        ${isTrade(end.o) ? html`<p class="with">Trade ${end.o[2]}</p>` : null}${s.chain.length > 1 || isTrade(end.o) ? html`<p class="with">About <b>${num(s.rub)} ₽</b> in all</p>` : null}${s.off !== null ? html`<p class="with">Goes where the ${P(s.off).s} is now</p>` : null}</li>`;
    }
    function Sights({ p }) {
      const block = (k, title, most) => {
        const list = p.sights[k], late = p.later[k];
        if (!list.length && !late) return null;
        const cheap = list.slice().sort((a, b) => a.rub - b.rub)[0], some = list.slice(0, most);
        if (cheap && !some.includes(cheap)) some[some.length - 1] = cheap;
        return html`<h4>${title}</h4>${some.length ? html`<ul class="sights">${some.map((s, i) => html`<${Sight} key=${s.n} s=${s} lead=${i === 0} />`)}</ul>`
          : html`<div class="locked"><${I} n="key" /><p>Nothing fits this gun yet. First up is the <b>${tidy(P(late.n).n)}</b>${late.chain.length > 1 ? ` on the ${tidy(P(late.chain[0].n).n)}` : ""}, about ${num(late.rub)} ₽. It opens with ${db.traders[late.need.t]} level ${late.need.ll}, once you're level ${late.need.lv}${late.need.rep ? ` with ${late.need.rep} standing` : ""}.</p></div>`}`;
      };
      const any = ["close", "mid", "far"].some((k) => p.sights[k].length || p.later[k]);
      return html`<section class="b-sights"><h3>Sights</h3>${any ? html`${block("close", "Close range", 3)}${block("mid", "Mid range", 3)}${block("far", "Long range", 2)}` : html`<p class="empty flat">No trader sight fits this gun. Use the iron sights.</p>`}</section>`;
    }
    const armour = (pen) => Math.max(0, Math.min(6, Math.round(pen / 10)));
    const Round = ({ a, o, say }) => html`<div class="round"><${Pic} id=${a.id} name=${a.n} /><div><b>${a.s}</b><p>${say}</p></div>${o ? html`<${From} o=${o} />` : null}</div>`;
    function Ammo({ p }) {
      const { main, soft, next, list: every } = p.ammo, can = every.filter((a) => a.deal), stops = (a) => (armour(a.pen) ? `Good up to class ${armour(a.pen)} armour` : "Not for armour");
      const hit = (a) => (a.shot > 1 ? `${a.shot} × ${a.dmg}` : a.dmg);
      return html`<section class="b-ammo"><h3>Ammo</h3>
        ${main ? html`<${Round} a=${main} o=${main.deal.o} say=${`${stops(main)}. Load this.`} />` : html`<p class="empty flat">Your traders don't sell ammo for this gun yet.</p>`}
        ${soft ? html`<${Round} a=${soft} o=${soft.deal.o} say="More damage where there's no armour: Scavs and legs." />` : null}
        ${next ? html`<div class="locked"><${I} n="key" /><p>Next up is <b>${next.s}</b>, ${armour(next.pen) > (main ? armour(main.pen) : 0) ? `good up to class ${armour(next.pen)}` : `${next.pen} penetration`}. ${isTrade(next.next) ? "It's a trade with" : "It comes from"} ${when(next.next)}.</p></div>` : null}
        ${can.length ? html`<table class="rounds"><thead><tr><th>You can get</th><th>Damage</th><th>Pen</th><th>Each</th></tr></thead><tbody>${can.map((a) => html`<tr key=${a.id} class=${a === main ? "on" : ""}><td>${a.s}</td><td>${hit(a)}</td><td>${a.pen}</td><td>${isTrade(a.deal.o) ? "Trade" : a.deal.o[2]}</td></tr>`)}</tbody></table>` : null}
      </section>`;
    }
    function ByTrader({ p }) {
      const has = (t) => t.parts.length || t.sight || t.ammo, none = p.traders.map((t, i) => (has(t) ? null : db.traders[trader(i)])).filter(Boolean);
      return html`<section class="b-traders"><h3>Best from each trader</h3><ul>${p.traders.map((t, i) => {
        if (!has(t)) return null;
        return html`<li key=${i}><header><${Face} t=${trader(i)} s="44" /><div><b>${db.traders[trader(i)]}</b><small>Level ${level(i)}</small></div></header>
          <dl>
            ${t.parts.map((x) => html`<div><dt>${x.slot}</dt><dd>${tidy(P(x.n).n)}<span>${x.o[2]}<${Effect} r=${x.r} e=${x.e} /></span></dd></div>`)}
            ${t.sight ? html`<div><dt>Sight</dt><dd>${tidy(P(t.sight.n).n)}<span>${t.sight.chain[t.sight.chain.length - 1].o[2]}${t.sight.chain.length > 1 ? html`<span>needs a mount</span>` : null}</span></dd></div>` : null}
            ${t.ammo ? html`<div><dt>Ammo</dt><dd>${t.ammo.a.s}<span>${t.ammo.o[2]}</span></dd></div>` : null}</dl></li>`; })}</ul>
        ${none.length ? html`<p class="fine">${list(none)} ${none.length === 1 ? "has" : "have"} nothing better for this gun at ${none.length === 1 ? "that level" : "their levels"} yet.</p>` : null}</section>`;
    }
    function Board({ gi }) {
      const g = Guns.data.guns[gi], p = planFor(gi), me = P(g.p);
      return html`<div class="bench" key=${me.id}>
        <header class="gun-top"><img key=${g.img} src=${`/a/${g.img}-8x.webp`} alt="" onError=${hide} /><div class="gun-name"><h2>${me.n}</h2><p>Trader prices only, no flea market.</p></div>
          <div class="gstats"><${Stat} name="Vertical recoil" was=${p.was.v} now=${p.now.v} better=${p.now.v < p.was.v} /><${Stat} name="Horizontal recoil" was=${p.was.h} now=${p.now.h} better=${p.now.h < p.was.h} /><${Stat} name="Ergonomics" was=${p.was.e} now=${p.now.e} better=${p.now.e > p.was.e} /></div></header>
        <div class="b-cols"><${Buy} p=${p} gi=${gi} /><${Sights} p=${p} /><${Ammo} p=${p} /></div>
        <${ByTrader} p=${p} />
      </div>`;
    }

    function GunTab() {
      const [, again] = useReducer((x) => x + 1, 0), wrong = useRef(false);
      useEffect(() => {
        let on = true;
        const get = () => Promise.all([Guns.load(state.mode, db.stamp), Gear.load(state.mode, db.stamp)]).then(() => { wrong.current = false; if (on) again(); }, () => { wrong.current = true; if (on) { again(); setTimeout(() => on && get(), 5000); } });
        get();
        return () => { on = false; };
      }, [state.mode, db.stamp]);
      if (!Guns.ready(state.mode, db.stamp) || !Gear.ready(state.mode, db.stamp)) return html`<div class="guns"><p class="empty">${wrong.current ? "The part lists aren't here yet. They download with the next data update, so check your internet connection." : "Getting the part lists…"}</p></div>`;
      const gi = gunNow(), kit = Kit.shown();
      return html`<div class="guns"><div class="scroll gun-side"><${Picker} /><${Kit.Switch} />${kit ? html`<${Kit.KitSide} />` : gi >= 0 ? html`<${Fitted} gi=${gi} />` : null}<${Levels} /></div>
        ${kit ? html`<${Kit.KitBoard} />` : gi >= 0 ? html`<${Board} gi=${gi} />` : html`<div class="bench bench-empty"><div><${I} n="photo" /><h2>Paste a screenshot of your Gear screen</h2><p>Press Ctrl+V here or drop the picture in. You'll see which meds, food, ammo, magazines and gear to swap, and which are good enough already. A gun's modding screen works too, for its attachments.</p></div></div>`}
      </div>`;
    }
    window.kitOnly = kitOnly;
    return { GunTab };
  };
})();

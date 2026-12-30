/* Your kit: paste a picture of Tarkov's Gear screen and see what to swap, what to add and what's already good enough. */
(function () {
  "use strict";
  const { html } = htmPreact;
  const { state, db, set } = Store;

  // Shared pieces come from the Guns page, so both look and price things the same way.
  window.Loadout = function ({ I, num, Pic, From, tidy, level, isTrade, planFor, choose }) {
    const gunOf = (id) => { const n = Guns.find(id); return n < 0 ? null : Guns.data.guns[n]; }, partOf = (id) => { const g = gunOf(id); return g && Guns.part(g.p); };
    const magsFor = (id) => { const g = gunOf(id); return g ? (Guns.part(g.p).sl || []).filter((s) => /magazine/.test(s[0])).flatMap((s) => Guns.data.filters[s[2]]).map((n) => Guns.part(n).id) : []; };
    const kit = () => (state.kit && state.kit.mode === state.mode ? state.kit : null), SLOT = { head: "Helmet", ear: "Headset", body: "Body armour", rig: "Rig", bag: "Backpack", eyes: "Eyewear", face: "Face cover", sling: "On sling", back: "On back", holster: "Holster" };
    const shown = () => !!kit() && state.gunView === "kit";

    // --- a picture of the Gear screen
    async function take(img, words, ocr) {
      await Promise.all([Guns.load(state.mode, db.stamp), Gear.load(state.mode, db.stamp), Stash.load()]);
      const got = await Gear.read(img, words, ocr, Guns.data.guns.map((g) => Guns.part(g.p)), Stash.data.items, magsFor);
      if (!got) return false;
      // The same kit scrolled further down adds to the last picture instead of replacing it.
      // Only the right half scrolls, so the left half says whether it's the same kit. The rig may be out of view by then.
      const was = kit(), left = ["head", "ear", "body", "eyes", "sling", "back", "holster"], same = was && Date.now() - was.at < 18e5 && left.every((s) => ((was.slots[s] || {}).id || "") === ((got.slots[s] || {}).id || ""));
      const more = same && Object.keys(was.bags).some((k) => !got.bags[k]) && Object.keys(got.bags).some((k) => !was.bags[k]);
      const gun = ["sling", "back", "holster"].map((k) => got.slots[k] && got.slots[k].id).find(Boolean), lost = got.unsure.map((k) => SLOT[k]).filter(Boolean);
      if (gun) choose(gun); // its own advice follows the gun you're carrying
      set({ kit: { mode: state.mode, at: Date.now(), slots: same ? { ...was.slots, ...got.slots } : got.slots, bags: same ? { ...was.bags, ...got.bags } : got.bags, ...(got.vitals || (same && was.vitals) ? { vitals: got.vitals || was.vitals } : {}) }, gunView: "kit",
        gunSays: { ok: lost.length ? `Read from your picture, but I couldn't make out your ${lost.join(" and ").toLowerCase()}. Set ${lost.length > 1 ? "them" : "it"} below.` : more ? "Added what's further down in this picture." : "Read from your picture." } });
      return true;
    }

    let memo = { key: "" };
    function advice() {
      const k = kit(), ll = Gear.data.traders.map((_, i) => level(i)), key = [db.stamp, state.mode, state.level, state.map, ll, JSON.stringify(k), state.done.length, state.tracked.join(), state.objDone.length, JSON.stringify(state.gunOwn), state.gunGoal].join("|");
      if (memo.key !== key) {
        const done = new Set(state.done), m = db.map[state.map], plan = Plan.current(), bring = plan.keys.filter((x) => x.me).map((x) => ({ any: x.any, n: 1, q: x.q })).concat(plan.gear.filter((x) => x.me).map((x) => ({ any: x.any, n: x.n, q: x.q, fir: x.fir })));
        const needs = Keep.needs().filter((n) => n.fir && n.tier <= 2 && (state.got[n.id] || 0) < n.n).map((n) => ({ any: n.any, for: n.q ? n.q.n : `${n.h.n} level ${n.l}` }));
        memo = { key, a: Gear.advise(k, { me: state.level, ll, done, bring, needs, magsFor, map: { n: m.name, mins: m.minutes }, calOf: (id) => (gunOf(id) || {}).cal, autoOf: (id) => (gunOf(id) || {}).auto, shortOf: (id) => (partOf(id) || {}).s, nameOf: (id) => (partOf(id) || {}).n || Store.itemName(id), ammoFor: (id) => (gunOf(id) ? Guns.ammoFor(Guns.find(id), { ll, done }) : null) }) };
      }
      return memo.a;
    }

    // --- the page
    const price = (d) => (isTrade(d.o) ? html`<p class="with">Trade ${d.o[2]}</p>` : null);
    const Row = ({ id, n, d, small }) => html`<li><div class="part"><${Pic} id=${id} name=${n} /><b>${tidy(n)}</b>${d ? html`<${From} o=${d.o} />` : null}</div>${d ? price(d) : null}<div class="after">${small}</div></li>`;
    const pros = (list) => html`<span class="fx">${list.map(([ok, t]) => html`<span class=${ok ? "good" : "bad"}>${t[0].toUpperCase() + t.slice(1)}</span>`)}</span>`;
    const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

    const full = (i) => tidy(i.n) + (i.bare ? ", without plates" : ""), rub = (x, n = 1) => x.d.o[1] * n;
    // One thing to do. The mark on its picture says which: swap it in, add it, sort it out or take it out.
    const ICON = { swap: "swap", add: "plus", fix: "tool", drop: "minus" }, SAYS = { swap: "Swap", add: "Add", fix: "Sort out", drop: "Take out" };
    const Mark = ({ how, id, name }) => html`<span class=${`act a-${how}`} role="img" aria-label=${SAYS[how]}><${Pic} id=${id} name=${name} /><${I} n=${ICON[how]} /></span>`;
    function Line({ r }) {
      if (!r.buy) return html`<li><div class="part"><${Mark} how=${r.do} id=${r.id} name=${r.n} /><b>${tidy(r.n)}${r.qty > 1 ? html`<em>×${r.qty}</em>` : null}</b></div><div class="after"><small>${r.t}</small></div></li>`;
      const out = r.out && r.out.i;
      return html`<li>${r.buy.map((x) => html`<div class="part"><${Mark} how=${r.do} id=${x.i.id} name=${x.i.n} /><b>${full(x.i)}${r.qty > 1 ? html`<em>×${r.qty}</em>` : null}</b><${From} o=${x.d.o} /></div>${price(x.d)}`)}
        <div class="after">${out ? html`<p class="out"><${Pic} id=${out.id} name=${out.n} />Swap out your ${r.what === "Ammo" ? out.s : tidy(out.s)}</p>` : null}${r.why ? pros(r.why) : null}${r.t ? html`<small>${r.t}</small>` : null}${r.qty > 1 && !isTrade(r.buy[0].d.o) ? html`<small>About ${num(rub(r.buy[0], r.qty))} ₽ for ${r.qty}</small>` : null}</div></li>`;
    }
    const TITLE = { med: "Medical", food: "Food and drink", ammo: "Ammo", mag: "Magazines", gear: "Gear" }, TODO = { swap: "to swap", add: "to add", fix: "to sort out", drop: "to take out" };
    const fine = (g) => !g.rows.length && !g.miss.length, enough = (g) => !g.miss.length && !g.rows.some((r) => r.buy); // enough: nothing to buy, though something may need moving
    const verdict = (g) => (g.skip && fine(g) ? html`<span class="ok"><${I} n="check" />None needed</span>` : fine(g) ? html`<span class="ok"><${I} n="check" />Good enough</span>` : html`<span>${Object.keys(TODO).map((k) => [k, g.rows.filter((r) => r.do === k).length]).filter((x) => x[1]).map(([k, n]) => `${n} ${TODO[k]}`).join(", ") || "Nothing sold yet"}</span>`);
    function Group({ g, children }) {
      return html`<section class=${`k-group${fine(g) ? " fine-as-is" : ""}`}><h3>${TITLE[g.k]}${verdict(g)}</h3>
        ${enough(g) ? (g.ok ? html`<p class="say">${g.ok}</p>` : null) : g.lead ? html`<p class="say">${g.lead}</p>` : null}
        ${g.rows.length ? html`<ul class="buys">${g.rows.map((r, i) => html`<${Line} key=${r.do + (r.id || r.buy[0].i.id) + i} r=${r} />`)}</ul>` : null}
        ${g.miss.length ? html`<p class="say">You have no ${list(g.miss).replace(/\ban? /g, "")}, and your traders don't sell any yet.</p>` : null}
        ${g.best ? html`<p class="say">${g.best.t}</p><div class="part"><${Pic} id=${g.best.i.id} name=${g.best.i.n} /><b>${full(g.best.i)}</b><${From} o=${g.best.d.o} /></div>` : null}
        ${g.note ? html`<p class="fine">${g.note}</p>` : null}
        ${g.nice ? html`<p class="fine">When you have the money, a ${g.nice.i.s} also fixes destroyed arms and legs. It's ${g.nice.d.o[2]} from ${db.traders[Gear.data.traders[g.nice.d.o[0]].id]}.</p>` : null}
        ${children}</section>`;
    }
    // Under your gear: what you could trade for, and the next thing worth saving for.
    const Later = ({ a }) => html`${a.trade.length ? html`<h4>By trade, if you have the items</h4><ul class="buys">${a.trade.map((r) => html`<${Line} key=${r.what} r=${r} />`)}</ul>` : null}
      ${a.next.length ? html`<h4>What to save for</h4><ul class="k-next">${a.next.map((k) => html`<li key=${k.what} class="locked"><${I} n="key" /><div><p><b>${list(k.next.buy.map((x) => full(x.i)))}</b>, about ${num(k.next.buy.reduce((s, x) => s + rub(x), 0))} ₽</p>
        <p>${db.traders[k.next.need.t]} level ${k.next.need.ll}, once you're level ${k.next.need.lv}${k.next.need.rep ? ` with ${k.next.need.rep} standing` : ""}.</p>${pros(Gear.why({ ...k.next.buy[0].i, ...(k.what === "Armour" ? { cap: undefined } : {}) }, k.mine))}</div></li>`)}</ul>` : null}`;
    const Bring = ({ a }) => html`${a.quest.length ? html`<section><h3>For your quests on ${db.map[state.map].name}</h3><ul class="buys">${a.quest.map((q) => { const n = Store.itemName(q.any[0]); return html`<${Row} key=${q.any[0]} id=${q.any[0]} n=${n + (q.n > 1 ? ` ×${q.n}` : "")} small=${html`<small>${list(q.q)}${q.fir ? ". Found in raid" : ""}</small>`} />`; })}</ul></section>` : null}
      ${a.leave.length ? html`<section><h3>Leave behind</h3><ul class="buys">${a.leave.map((x, i) => html`<${Line} key=${x.id + i} r=${{ do: "drop", ...x }} />`)}</ul></section>` : null}`;
    function Gun({ id }) {
      const gi = Guns.find(id); if (gi < 0) return null;
      const p = planFor(gi), me = partOf(id), sight = p.sights.close[0] || p.sights.mid[0], own = state.gunOwn[id];
      return html`<section class="k-gun"><h3>${me.s} attachments</h3>
        ${p.buy.length || sight ? html`<ul class="buys">${p.buy.slice(0, 3).map((b) => html`<li key=${b.slot}>${b.parts.map((x) => html`<div class="part"><${Pic} id=${Guns.part(x.n).id} name=${Guns.part(x.n).n} /><b>${tidy(Guns.part(x.n).n)}</b><${From} o=${x.o} /></div>`)}
            <div class="after"><small>${b.slot}${b.was.length ? `, instead of ${b.was.map((n) => Guns.part(n).s).join(" and ")}` : ""}</small></div></li>`)}
          ${sight ? html`<li key="sight"><div class="part"><${Pic} id=${Guns.part(sight.n).id} name=${Guns.part(sight.n).n} /><b>${tidy(Guns.part(sight.n).n)}</b><${From} o=${sight.chain[sight.chain.length - 1].o} /></div><div class="after"><small>Sight, if yours has none${sight.chain.length > 1 ? `. Needs the ${tidy(Guns.part(sight.chain[0].n).n)}, so about ${num(sight.chain.reduce((s, x) => s + x.o[1], 0))} ₽ in all` : ""}</small></div></li>` : null}</ul>`
          : html`<p class="empty flat">Nothing your traders sell improves it yet.</p>`}
        ${own ? null : html`<p class="fine">The Gear screen doesn't list what's on your gun, so this starts from its standard parts. Open the gun's modding screen, paste that too, and I'll go by what's really on it.</p>`}
        <button class="btn" onClick=${() => { choose(id); set({ gunView: "gun" }); }}>All advice for the ${me.s}</button></section>`;
    }
    const CALL = { med: "meds", food: "food", ammo: "ammo", mag: "magazines", gear: "gear" };
    function KitBoard() {
      const a = advice(), unset = !Object.keys(state.ll).length, g = Object.fromEntries(a.groups.map((x) => [x.k, x])), names = (ok) => a.groups.filter((x) => fine(x) === ok && !(x.skip && fine(x))).map((x) => CALL[x.k]), bad = names(false), good = names(true);
      return html`<div class="bench kit"><header class="stash-top"><div><h2>Your kit</h2>
          <p class="sum">${bad.length ? `Sort out your ${list(bad)}${a.cost ? `, about ${num(a.cost)} ₽ in all` : ""}.${good.length ? ` Your ${list(good)} ${good.length > 1 || good[0] === "meds" || good[0] === "magazines" ? "are" : "is"} good enough.` : ""}` : "All of it is good enough. You're set."}</p>
          <p>For ${db.map[state.map].name}. Trader prices only, no flea market.${unset ? " All your traders are set to level 1. Change any that are higher under Your trader levels." : ""}</p></div>
          <div class="gstats"><div class="gstat"><b>${a.stats.body || "None"}</b><span>Body armour class</span></div><div class="gstat"><b>${a.stats.head || "None"}</b><span>Helmet class</span></div><div class="gstat"><b>${a.stats.room}</b><span>Slots in rig and bag</span></div></div></header>
        <div class="b-cols"><div class="k-side">${a.hidden ? html`<p class="k-hidden"><${I} n="photo" /><span>Your secure container isn't in this picture, so nothing in it is counted. Scroll down in Tarkov and paste another to add it.</span></p>` : null}
            ${["med", "food", "ammo", "mag"].map((k) => (g[k] ? html`<${Group} key=${k} g=${g[k]} />` : null))}<${Bring} a=${a} /></div>
          <div class="k-side"><${Group} g=${g.gear}><${Later} a=${a} /></${Group}>${a.guns.length ? html`<${Gun} id=${a.guns[0]} />` : null}</div></div></div>`;
    }

    // --- left: what was read, to put right
    function KitSide() {
      const k = kit(), slots = Object.keys(SLOT), gunsList = Guns.data.guns.map((g) => Guns.part(g.p)), inside = Object.values(k.bags).filter(Array.isArray).flat();
      const put = (s, id) => { set({ kit: { ...k, slots: { ...k.slots, [s]: id ? { id } : { empty: 1 } } } }); if (id && ["sling", "back", "holster"].includes(s)) choose(id); };
      return html`<details class="gun-fitted" open=${slots.some((s) => k.slots[s] && k.slots[s].text)}><summary>What I read</summary><p class="fine">Change anything that's wrong and the advice follows.</p>
        ${slots.map((s) => { const at = k.slots[s] || { empty: 1 }, from = ["sling", "back", "holster"].includes(s) ? gunsList : Gear.data.items.filter((i) => i.k === s); return html`<label key=${s}><span>${SLOT[s]}</span><select onChange=${(e) => put(s, e.target.value)}>
          <option value="" selected=${!at.id}>${at.text ? `Couldn't read "${at.text}"` : "Nothing"}</option>${from.slice().sort((a, b) => a.n.localeCompare(b.n)).map((i) => html`<option key=${i.id} value=${i.id} selected=${i.id === at.id}>${tidy(i.n)}</option>`)}</select></label>`; })}
        ${inside.length ? html`<div class="cells">${inside.map((m, i) => html`<span key=${i} class="cell"><img src=${`/a/${m.id}-grid-image.webp`} alt=${m.s} title=${m.s} loading="lazy" onError=${(e) => { e.target.style.visibility = "hidden"; e.target.parentNode.dataset.name = m.s; }} />${m.n > 1 ? html`<b>${m.n}</b>` : null}</span>`)}</div>` : null}
      </details>`;
    }
    const Switch = () => (kit() ? html`<div class="pick kit-pick" role="group" aria-label="What to show"><button aria-pressed=${shown()} onClick=${() => set({ gunView: "kit" })}>Your kit</button><button aria-pressed=${!shown()} disabled=${!state.gun} onClick=${() => set({ gunView: "gun" })}>${(state.gun && (partOf(state.gun) || {}).s) || "Gun"}</button></div>` : null);
    return { take, shown, KitBoard, KitSide, Switch };
  };
})();

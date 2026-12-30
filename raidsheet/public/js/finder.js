/* Look anything up: what it's worth, where to get one, what it opens, who needs it. And which hideout crafts are worth
   the wait when the flea market isn't an option. */
(function () {
  "use strict";
  const { html, useState } = htmPreact;
  const { state, db, set } = Store;
  const N = 0, SHORT = 1, SLOTS = 2, SELL = 3, BUY = 4, SWAP = 5, KEY = 6;
  let D = null, have = null, waiting = null, tryAt = 0;

  // Asked for the first time something needs it, and again when the prices have changed.
  function data() {
    const want = state.mode + "|" + db.stamp;
    if (have !== want && !waiting && Date.now() > tryAt) {
      const mode = state.mode;
      waiting = fetch("/api/source/" + mode).then((r) => { if (!r.ok) throw new Error("not here yet"); return r.json(); })
        .then((d) => { if (mode === state.mode) { D = d; have = want; memo = {}; } set({}); }, () => { tryAt = Date.now() + 5000; setTimeout(() => set({}), 5200); }).finally(() => { waiting = null; });
    }
    return D && have && have.split("|")[0] === state.mode ? D : null;
  }
  let memo = {};
  const item = (id) => (D && D.items[id]) || null;
  const name = (id, short) => { const i = item(id); return i ? i[short ? SHORT : N] : null; };
  const trader = (i) => D.traders[i], level = (i) => state.ll[trader(i)] || 1, done = (q) => !q || state.done.includes(q);
  const sells = (id) => { const i = item(id); return i && i[SELL] ? { t: trader(i[SELL][0]), rub: i[SELL][1] } : null; };
  const station = (id) => db.hideout.find((s) => s.id === id);
  const built = (c) => { const s = station(c.s); return !!s && Keep.level(s) >= c.l; };
  const time = (s) => { const m = Math.round(s / 60), h = Math.floor(m / 60); return h ? `${h} h${m % 60 && h < 10 ? ` ${m % 60} min` : ""}` : `${m} min`; };
  // The cheapest offer you can take right now.
  const offer = (id) => ((item(id) || [])[BUY] || []).filter((o) => o[1] <= level(o[0]) && done(o[2])).sort((a, b) => a[3] - b[3])[0] || null;

  // Every way to get one, the ones open to you first.
  function ways(id) {
    const i = item(id); if (!i) return [];
    const out = [], who = (o) => `${db.traders[trader(o[0])]}, level ${o[1]}`, not = (o) => [o[1] > level(o[0]) && `${db.traders[trader(o[0])]} level ${o[1]}`, !done(o[2]) && db.quest[o[2]] && `the quest ${db.quest[o[2]].n}`].filter(Boolean).join(" and ");
    for (const o of i[BUY] || []) out.push({ k: "buy", ok: !not(o), t: trader(o[0]), title: `Buy from ${who(o)}`, side: o[4], rub: o[3], why: not(o) });
    for (const o of i[SWAP] || []) out.push({ k: "swap", ok: !not(o), t: trader(o[0]), title: `Trade with ${who(o)}`, need: o[3], n: o[4], why: not(o) });
    for (const c of D.crafts) if (c.out === id && station(c.s)) out.push({ k: "craft", ok: built(c) && done(c.q), s: station(c.s), title: `Make at the ${station(c.s).n}, level ${c.l}`, side: time(c.t), need: c.need, n: c.n, why: [!built(c) && `${station(c.s).n} ${c.l}`, !done(c.q) && db.quest[c.q] && `the quest ${db.quest[c.q].n}`].filter(Boolean).join(" and ") });
    return out.sort((a, b) => b.ok - a.ok || (a.rub || 1e9) - (b.rub || 1e9));
  }

  // What a craft costs and earns at today's trader prices. A part you can't buy yet counts at what you'd have sold it for.
  function sum(c) {
    let cost = 0, sure = true;
    const need = c.need.map(([id, n, tool]) => {
      if (tool) return { id, n, tool: true };
      const o = offer(id), s = sells(id), each = o ? o[3] : s ? s.rub : 0; if (!each) sure = false; cost += each * n;
      return { id, n, each, from: o ? trader(o[0]) : null };
    });
    const to = sells(c.out), worth = to ? to.rub * c.n : 0, gain = worth - cost;
    return { c, need, cost, worth, gain, hour: gain / (c.t / 3600), to: to && to.t, sure, ok: built(c) && done(c.q) };
  }
  function crafts() {
    const sig = [have, JSON.stringify(state.hide), JSON.stringify(state.ll), state.done.length].join("|");
    if (memo.sig !== sig) memo = { sig, val: D.crafts.filter((c) => station(c.s)).map(sum) };
    return memo.val;
  }
  const doors = (id) => db.maps.map((m) => ({ m, p: (m.locks || []).filter((k) => k.k === id).map((k) => k.p) })).filter((x) => x.p.length);
  function find(text, skip) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean), w = words.join(" "); if (w.length < 2) return [];
    return Object.entries(D.items).filter(([id, i]) => !skip.has(id) && words.every((x) => (i[N] + " " + i[SHORT]).toLowerCase().includes(x)))
      .map(([id, i]) => [id, i[SHORT].toLowerCase() === w ? 0 : i[N].toLowerCase().startsWith(w) || i[SHORT].toLowerCase().startsWith(w) ? 1 : 2, i[N].length]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, 25).map((x) => x[0]);
  }

  function screen({ I, Cell, num, plural, short, openQuest, showDoor }) {
    const rub = (n) => `₽${num(n)}`;
    const Parts = ({ need }) => html`<span class="parts">${need.map((x) => { const [id, n, tool] = Array.isArray(x) ? x : [x.id, x.n, x.tool]; return html`<span title=${tool ? "A tool. You get it back" : null}><${Cell} id=${id} n=${n} />${tool ? html`<em>Tool</em>` : null}</span>`; })}</span>`;
    function Ways({ id, fir }) {
      const [all, more] = useState(false); if (!data()) return html`<p class="fine">Looking up where to get it.</p>`;
      const list = ways(id).filter((w) => !fir || w.k === "craft"), shown = all ? list : list.slice(0, 3);
      if (!list.length) return html`<p class="fine">${fir ? "It has to be found in raid, and the hideout can't make one." : "No trader sells it and the hideout can't make one, so it has to come from a raid."}</p>`;
      return html`<div class="ways"><h4>${fir ? "Make one instead" : "Where to get it"}</h4><ul>${shown.map((w) => html`<li class=${w.ok ? "" : "shut"}><p><b>${w.title}</b>${w.side ? html`<span>${w.side}</span>` : null}</p>${w.need ? html`<${Parts} need=${w.need} />` : null}${w.n > 1 ? html`<small>Gives you ${num(w.n)}</small>` : null}${w.ok ? null : html`<small class="wanted">Needs ${w.why} first</small>`}</li>`)}</ul>
        ${list.length > shown.length ? html`<button class="link" onClick=${() => more(true)}>${plural(list.length - shown.length, "more way")}</button>` : null}${fir ? html`<p class="fine">Crafted items count as found in raid. Bought ones don't.</p>` : null}</div>`;
    }
    // One thing that isn't on your list: is it worth anything to you?
    function Look({ id }) {
      const i = item(id), open = state.keepOpen === "look:" + id, s = sells(id), pals = Mates.wanting(id), lock = i[KEY] ? doors(id) : [], into = open ? D.crafts.filter((c) => station(c.s) && c.need.some((x) => x[0] === id)).slice(0, 4) : [];
      return html`<li class=${"keep look" + (open ? " open" : "")}><button class="keep-open" aria-expanded=${open} onClick=${() => set({ keepOpen: open ? null : "look:" + id })}><${Cell} id=${id} /><span><b>${i[N]}</b>
          <small>${s ? `${db.traders[s.t]} pays ${rub(s.rub)}${i[SLOTS] > 1 ? `, ${rub(s.rub / i[SLOTS])} a square` : ""}` : "No trader buys it"}</small>${pals.length ? html`<${ForPal} l=${pals} />` : null}${lock.length ? html`<small class="keep-tags"><i class="k">Opens a door on ${lock.map((x) => short(x.m)).slice(0, 2).join(" and ")}</i></small>` : null}</span></button>
        ${open ? html`<div class="keep-more"><p>${pals.length ? "Your own quests and hideout don't need it." : "None of the quests or hideout levels you have left need it."}</p>
          ${lock.length ? html`<div class="acts">${lock.map((x) => html`<button class="btn sm" onClick=${() => showDoor(x.m.slug, x.p, i[SHORT])}><${I} n="key" />Show the ${x.p.length > 1 ? "doors" : "door"} on ${short(x.m)}</button>`)}</div>` : null}
          ${into.length ? html`<p>Goes into ${into.map((c, n) => html`${n ? ", " : ""}<b>${name(c.out)}</b> (${station(c.s).n} ${c.l})`)}</p>` : null}<${Ways} id=${id} /></div>` : null}</li>`;
    }
    const ForPal = ({ l }) => html`<small class="for" style=${{ "--c": Mates.colour(l[0].m) }}><i></i>${Mates.list([...new Set(l.map((x) => x.m.name))])} needs ${l[0].key ? "this key" : l[0].n > 1 ? num(l[0].n) : "one"} for ${l[0].q.n}${l[0].fir ? ", found in raid" : ""}</small>`;
    function Lookup({ text, skip }) {
      if (!data()) return html`<p class="fine keep-note">Getting the item list.</p>`;
      const l = find(text, skip); return l.length ? html`<h3 class="then">Not on your list</h3><ul class="keeps">${l.map((id) => html`<${Look} key=${id} id=${id} />`)}</ul>` : skip.size ? null : html`<p class="empty">There's no item called “${text}”. Check the spelling before you sell it.</p>`;
    }
    // What your friend is after, so you can bring it back for them.
    function PalList() {
      return Mates.pals().map((m) => { const l = Mates.shopping(m); return l.length ? html`<h3 class="then">${m.name} is looking for</h3><ul class="pal-wants" style=${{ "--c": Mates.colour(m) }}>${l.slice(0, 12).map((w) => html`<li><${Cell} id=${w.ids[0]} n=${w.n} /><span><b>${w.ids.length > 3 ? `Any of ${w.ids.length} items` : [...new Set(w.ids.map(Store.itemShort))].join(" or ")}</b><small>${w.key ? "Key for " : ""}${w.qs.join(", ")}${w.fir ? ", found in raid" : ""}</small></span></li>`)}</ul>` : null; });
    }

    function Craft({ x, need }) {
      const id = "craft:" + x.c.out + x.c.s + x.c.l + x.c.t, open = state.keepOpen === id, s = station(x.c.s), asks = Keep.wants(x.c.out), want = asks && asks.tier < 3 ? asks : null, miss = [!built(x.c) && `${s.n} ${x.c.l}`, !done(x.c.q) && db.quest[x.c.q] && `the quest ${db.quest[x.c.q].n}`].filter(Boolean).join(" and ");
      return html`<li class=${"keep craft" + (open ? " open" : "")}><button class="keep-open" aria-expanded=${open} onClick=${() => set({ keepOpen: open ? null : id })}><${Cell} id=${x.c.out} n=${x.c.n} want=${want} /><span><b>${name(x.c.out)}</b><small>${s.n} ${x.c.l}, ${time(x.c.t)}</small>${want ? html`<small class="keep-tags"><i class="near">On your keep list</i></small>` : null}${miss ? html`<small class="wanted">Needs ${miss}</small>` : null}</span></button>
        ${need ? html`<span class="earn cost"><b>${rub(x.cost)}</b><small>in parts</small></span>` : html`<span class="earn"><b>+${rub(x.gain)}</b><small>${rub(x.hour)} an hour</small></span>`}
        ${open ? html`<div class="keep-more"><ul class="need">${x.need.map((p) => html`<li><${Cell} id=${p.id} n=${p.n} /><span><b>${name(p.id)}</b><small>${p.tool ? "A tool. You get it back" : p.from ? `${rub(p.each * p.n)} from ${db.traders[p.from]}` : p.each ? `Bring your own. It would sell for ${rub(p.each * p.n)}` : "Bring your own. No trader buys it"}</small></span></li>`)}</ul>
          <p>${x.to ? `The parts come to ${rub(x.cost)}, and ${db.traders[x.to]} pays ${rub(x.worth)} for what you make.` : "No trader buys what this makes."}</p></div>` : null}</li>`;
    }
    function Crafts() {
      const [by, sort] = useState("hour"), [more, all] = useState(false);
      if (!Keep.isSet()) return html`<div class="keep-ask"><p>Tell the app what you've built and it works out which crafts earn the most from traders, with no flea market.</p><button class="btn sm main" onClick=${() => set({ keep: "hideout" })}>Set my hideout</button></div>`;
      if (!data()) return html`<p class="fine keep-note">Getting today's prices.</p>`;
      const list = crafts().slice().sort((a, b) => b[by] - a[by]), need = list.filter((x) => x.ok && (Keep.wants(x.c.out) || {}).tier < 3), pay = list.filter((x) => x.ok && x.to && x.sure && x.gain > 0), later = list.filter((x) => !x.ok && station(x.c.s).n !== "Christmas Tree" && x.to && x.sure && x.gain > 0 && (!pay[2] || x[by] > pay[2][by])).slice(0, 6), row = (x) => html`<${Craft} key=${x.c.out + x.c.s + x.c.l + x.c.t} x=${x} />`;
      return html`${need.length ? html`<h3 class="then">Makes something you need</h3><ul class="keeps">${need.sort((a, b) => a.c.t - b.c.t).slice(0, 8).map((x) => html`<${Craft} key=${x.c.out + x.c.s + x.c.l + x.c.t} x=${x} need=${true} />`)}</ul>` : null}
        <h3 class="then">Earns the most</h3><div class="pick by" role="group" aria-label="Sort by">${[["hour", "Per hour"], ["gain", "Per craft"]].map(([k, l]) => html`<button aria-pressed=${by === k} onClick=${() => sort(k)}>${l}</button>`)}</div>
        ${pay.length ? html`<ul class="keeps">${(more ? pay : pay.slice(0, 10)).map(row)}</ul>${!more && pay.length > 10 ? html`<button class="more" onClick=${() => all(true)}>Show ${pay.length - 10} more</button>` : null}` : html`<p class="fine keep-note">${list.some((x) => x.ok) ? "Nothing your stations can make earns money from traders at today's prices." : "Nothing you've built can craft yet. The list below shows what pays off first."}</p>`}
        ${later.length ? html`<h3 class="then">Worth building towards</h3><ul class="keeps">${later.map(row)}</ul>` : null}
        <p class="fine keep-note">Bought at ${Object.keys(state.ll).length ? "your trader levels" : "trader level 1, because you haven't set yours in Gear yet"} and sold to whoever pays most. Generator fuel isn't counted.</p>`;
    }
    return { Ways, Lookup, PalList, ForPal, Crafts };
  }
  window.Finder = { data, name, ways, crafts, find, sells, doors, screen };
})();

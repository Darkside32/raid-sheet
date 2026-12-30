/* Friends you're linked with: where they are, what quests you share, what you've pointed out to each other, and the panel that links you. */
(function () {
  "use strict";
  const { html, useState } = htmPreact;
  const { state, db, set } = Store;
  const COLOURS = ["#ff6fd0", "#c8ff4d", "#ffa03c", "#45e0ff"];

  const all = () => (state.live && state.live.friends) || [];
  const colour = (m) => COLOURS[m.c % COLOURS.length];
  const since = (t) => Math.max(0, Math.floor((Date.now() - ((state.live && state.live.skew) || 0) - t) / 6e4));
  const ago = (t) => { const n = since(t); return n < 1 ? "just now" : n < 60 ? `${n} min ago` : `${Math.floor(n / 60)} h ago`; };
  // On the same map isn't always in the same raid: raids that began minutes apart are different ones.
  const apart = (m) => { const a = state.live && state.live.raid, b = m.raid; return !!(a && b && !b.loading && a.map === b.map && b.start && Math.abs(a.start - b.start) > 4 * 6e4); };
  const on = (slug) => all().filter((m) => m.me && m.me.map === slug);
  const having = (id) => all().filter((m) => m.q.includes(id));
  const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
  // Friends playing the same character as you, whose quests can be planned together with yours.
  const pals = () => all().filter((m) => m.mode === state.mode && m.q.length);
  const needs = (m, q, o) => m.q.includes(q.id) && !(m.o || []).includes(o.id.slice(-8));

  // Items and keys a friend's active quests still ask for. Broad asks like "any medicine" are left out.
  function wants(m) {
    const out = [], keys = new Set(); if (m.mode !== state.mode) return out;
    for (const id of m.q) { const q = db.quest[id]; if (q) for (const o of q.obj) {
      if (o.opt || !needs(m, q, o)) continue;
      for (const any of o.k || []) { const k = any.slice().sort().join(); if (!keys.has(k)) out.push({ m, q, ids: any, n: 1, key: true }); keys.add(k); }
      if (o.keep) { const ids = o.every || (o.mark ? [o.mark] : o.items) || []; if (ids.length && ids.length <= 12) out.push({ m, q, ids, n: o.c || 1, fir: !!o.fir }); }
    } }
    return out;
  }
  // The same item asked for twice is one line.
  function shopping(m) {
    const by = new Map();
    for (const w of wants(m)) { const k = (w.key ? "k" : w.fir ? "f" : "") + w.ids.slice().sort().join(), x = by.get(k); if (!x) by.set(k, { ...w, qs: [w.q.n] }); else { if (!w.key) x.n += w.n; if (!x.qs.includes(w.q.n)) x.qs.push(w.q.n); } }
    return [...by.values()];
  }
  const wanting = (id) => pals().flatMap((m) => wants(m).filter((w) => w.ids.includes(id)));

  // Which map moves you both on: your quests there, theirs, and the ones you share. A map that only helps one of you counts for less.
  function together() {
    const p = pals(); if (!p.length) return [];
    const ids = [...new Set(state.tracked.concat(...p.map((m) => m.q)))].filter((id) => db.quest[id]);
    const work = (q, slug, left) => q.obj.some((o) => !o.opt && !Store.HAND_IN.has(o.t) && o.maps.includes(slug) && left(o));
    return db.maps.map((m) => {
      let mine = 0, theirs = 0, both = 0;
      for (const id of ids) {
        const q = db.quest[id], a = state.tracked.includes(id) && work(q, m.slug, (o) => !Store.objDone(q, o)), b = p.some((x) => work(q, m.slug, (o) => needs(x, q, o)));
        if (a) mine++; if (b) theirs++; if (a && b) both++;
      }
      return { m, mine, theirs, both, score: mine + theirs + Math.min(mine, theirs) };
    }).filter((r) => r.score).sort((a, b) => b.score - a.score || b.both - a.both);
  }

  // Spots pointed out on a map: icon, what the map calls it, what the button says.
  const PINGS = { go: ["flag", "Go here", "Go here"], foe: ["cross", "Enemy", "Enemy here"], loot: ["bag", "Loot", "Loot here"], meet: ["mates", "Meet here", "Meet here"] };
  const pings = (slug) => ((state.live && state.live.pings) || []).map((x) => ({ ...x, me: true })).concat(all().flatMap((m) => (m.pings || []).map((x) => ({ ...x, name: m.name, c: m.c })))).filter((x) => x.map === slug && since(x.at) < (x.k === "foe" ? 3 : 20));

  setInterval(() => { if (all().length || ((state.live && state.live.pings) || []).length) set({}); }, 30e3); // keeps "3 min ago" honest

  window.Mates = { all, on, colour, ago, since, apart, having, list, pals, needs, together, wants, wanting, shopping, pings, PINGS };

  window.MatesUI = function ({ I, short, plural, go, toast, askFor }) {
    const post = async (b) => { const r = await Sync.post("/api/friends", b); if (r.live) { r.live.skew = Date.now() - r.live.now; set({ code: r.code, live: r.live }); } return r; };
    const linked = () => !!(state.live && state.live.link && state.live.link.on);
    function show(m) {
      if (!m.me) { const s = m.raid && m.raid.map; if (s && s !== state.map) go(s); return; }
      if (m.me.map !== state.map) go(m.me.map);
      requestAnimationFrame(() => { const f = MapView.floorOf(m.me.p); set({ floor: f < 0 ? null : f }); MapView.focus([m.me.p], { quick: true, out: 1 }); });
    }
    const place = (m) => { const s = (m.me && m.me.map) || (m.raid && m.raid.map); return s && db.map[s] ? short(db.map[s]) : null; };
    const doing = (m) => (m.raid && m.raid.loading ? `Loading into ${place(m)}` : m.me ? `${place(m)}, ${ago(m.me.at)}` : m.raid ? `${place(m)}, no screenshot yet` : "Not in a raid");

    const Button = () => { const n = all().length; return html`<button class="chip pal" aria-label="Play with a friend" aria-expanded=${state.open === "friends"} data-tip="Play with a friend" onClick=${() => set({ open: state.open === "friends" ? null : "friends" })}><${I} n="mates" />${n ? html`<b>${n}</b>` : null}</button>`; };
    const Strip = () => { const l = all().filter((m) => m.raid || m.me), asks = all().filter((m) => m.ask && db.map[m.ask.map] && !m.raid && !(state.live.raid || state.live.loading)); return l.length || asks.length ? html`<div class="mates">${asks.map((m) => html`<button key=${m.id + "ask"} class="mate" style=${{ "--c": colour(m) }} onClick=${() => go(m.ask.map)}><i></i><b>${m.name}</b><span>wants to run ${short(db.map[m.ask.map])}</span></button>`)}${l.map((m) => html`<button key=${m.id} class="mate" style=${{ "--c": colour(m) }} onClick=${() => show(m)}><i></i><b>${m.name}</b><span>${doing(m)}</span></button>`)}</div>` : null; };

    function Shared({ m }) {
      const both = m.q.filter((id) => state.tracked.includes(id) && db.quest[id]), per = {};
      both.forEach((id) => db.quest[id].maps.forEach((s) => { per[s] = (per[s] || 0) + 1; }));
      const maps = Object.entries(per).filter(([s]) => db.map[s]).sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (!m.q.length) return null;
      return html`<p>${both.length ? `You share ${plural(both.length, "quest")}` : "No quests in common"}${maps.length ? `: ${list(maps.map(([s, n]) => `${n} on ${short(db.map[s])}`))}` : ""}</p>`;
    }
    // The maps that get the most done for everyone, with a way to suggest one.
    function Next() {
      const p = pals(), l = together().slice(0, 4); if (!l.length) return null;
      const names = list(p.map((m) => m.name)), asked = state.live && state.live.ask && state.live.ask.map;
      return html`<h3>Best maps to run together</h3><ul class="best">${l.map((r) => html`<li key=${r.m.slug}><button class="best-go" onClick=${() => { set({ duo: true, tab: "plan", runAs: "pmc", quest: null, objective: null }); go(r.m.slug); }}><b>${short(r.m)}</b><span>${r.mine ? `${plural(r.mine, "quest")} for you` : "Nothing for you"}, ${r.theirs || "none"} for ${names}${r.both ? `. ${r.both} shared` : ""}</span></button>
        <button class="btn sm" aria-pressed=${asked === r.m.slug} onClick=${() => askFor(r.m.slug)}>${asked === r.m.slug ? "Suggested" : "Suggest"}</button></li>`)}</ul>
        <p class="fine">Pick one to open the map with a route that covers both of you.</p>`;
    }
    function Panel() {
      const l = (state.live && state.live.link) || {}, [name, setName] = useState(l.name || ""), [code, setCode] = useState(""), [msg, setMsg] = useState("");
      const ok = name.trim().length > 0, own = state.owner, friends = all();
      const run = async (b, bad) => { setMsg(""); try { const r = await post(b); if (!r.ok) setMsg(bad); return r.ok; } catch { setMsg("Raid Sheet isn't running on your PC."); } };
      const copy = async () => { try { await navigator.clipboard.writeText(state.code); toast({ title: "Copied", text: "Now send the code to your friend" }); } catch { setMsg("Select the code and copy it by hand."); } };
      const Name = html`<div class="me-row"><label for="matename">Your name</label><input id="matename" maxlength="18" placeholder="What your friend sees" autocomplete="off" value=${name} onInput=${(e) => setName(e.target.value)} onChange=${(e) => { if (linked()) run({ name: e.target.value }); }} /></div>`;
      return html`<section class="flyout friends" role="dialog" aria-label="Play with a friend">
        <h3>Play with a friend</h3>
        ${linked() ? html`<p>${{ linking: "Connecting.", lost: "Connection lost. Trying again.", full: "The message service has reached its limit for today, so your friend won't see you move until tomorrow." }[l.state] || (friends.length ? "Linked. A Tarkov screenshot in a raid shows the others where you are." : "Waiting for your friend to join with your code.")}</p>
          ${friends.length ? html`<ul class="pals">${friends.map((m) => html`<li key=${m.id} style=${{ "--c": colour(m) }}><i></i><div><b>${m.name}</b><span>${doing(m)}</span><${Shared} m=${m} /></div>${m.me || m.raid ? html`<button class="btn sm" onClick=${() => { set({ open: null }); show(m); }}>Show</button>` : null}</li>`)}</ul>` : null}
          <${Next} />
          ${friends.length ? html`<p class="fine">Right-click the map to point a spot out to them. On a phone, hold your finger on it.</p>` : null}
          ${own ? html`<h3>Your code</h3><div class="me-row"><input readonly aria-label="Your code" value=${state.code || ""} onFocus=${(e) => e.target.select()} /><button class="btn main" onClick=${copy}>Copy</button></div>
            <p class="fine">Send it to your friend privately. Anyone who has it can see where you are.</p>
            <h3>What they see</h3>${Name}
            <label class="switch"><input type="checkbox" checked=${l.where} onChange=${(e) => run({ where: e.target.checked })} />Where I am in a raid</label>
            <label class="switch"><input type="checkbox" checked=${l.quests} onChange=${(e) => run({ quests: e.target.checked })} />My active quests, and which steps I've ticked</label>` : null}`
          : own ? html`<p>See each other on the map. When one of you takes a Tarkov screenshot in a raid, the other sees where they are.</p>${Name}
            <div class="me-row"><button class="btn main wide" disabled=${!ok} onClick=${() => run({ name, do: "invite" })}>Make a code for my friend</button></div>
            <h3>Got a code from them?</h3><div class="me-row"><input aria-label="Your friend's code" placeholder="raid-..." autocomplete="off" value=${code} onInput=${(e) => setCode(e.target.value)} /><button class="btn" disabled=${!ok || !code.trim()} onClick=${() => run({ name, do: "join", code }, "That isn't a whole code. It starts with raid- and has 22 characters after it.")}>Join</button></div>`
          : html`<p>Set this up on your PC. Your friend shows up here as well.</p>`}
        ${msg ? html`<p class="warn" role="status">${msg}</p>` : null}
        ${own ? html`<h3>They need the app too</h3><p>Send them this file. They unzip it, open Raid Sheet and join with your code.</p><a class="btn" href="/api/copy" download="Raid Sheet.zip">Save a copy for them</a>
          <p class="fine">It has none of your progress or your code in it.${state.live && state.live.app && state.live.app.v ? " It tells them when there's a new version, and gets it when they press Update now." : ""} Each copy reads its own PC's Tarkov files, and Battlestate hasn't approved tools that do this.</p>
          <p class="fine">Messages go through ntfy.sh, a free service. They're locked with your code, so it can't read them.</p>` : null}
        ${linked() && own ? html`<button class="btn" onClick=${() => run({ do: "leave" })}>Stop sharing</button>` : null}
      </section>`;
    }
    return { Button, Strip, Panel };
  };
})();

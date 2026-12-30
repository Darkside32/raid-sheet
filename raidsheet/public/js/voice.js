/* Directions out loud, so you can stay in the game: after each screenshot it says what's next, how far and which way,
   and where your friend is. The voice is one Windows already has; nothing is sent anywhere. */
(function () {
  "use strict";
  const { state, db, set } = Store;
  const synth = window.speechSynthesis || null;
  let voices = [], stuck = false;
  const load = () => { voices = synth ? synth.getVoices() : []; };
  if (synth) { load(); synth.addEventListener && synth.addEventListener("voiceschanged", load); }
  // One that works without the internet, British if there is one.
  const pick = () => { const l = voices.filter((v) => v.localService && /^en/i.test(v.lang)); return l.find((v) => /natural/i.test(v.name) && /GB/i.test(v.lang)) || l.find((v) => /GB/i.test(v.lang)) || l.find((v) => /natural/i.test(v.name)) || l[0] || null; };

  function talk(text, first) {
    if (first) synth.cancel(); // the newest directions are the only ones worth hearing
    const u = new SpeechSynthesisUtterance(text), v = pick();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-GB";
    u.rate = 1.08; u.volume = Math.max(0, Math.min(1, state.voiceVol));
    // A page that hasn't been clicked since it opened isn't allowed to speak yet.
    u.onerror = (e) => { if (e.error === "not-allowed" && !stuck) { stuck = true; window.App.toast({ long: true, title: "The voice is waiting", text: "Click this page once and it can speak" }); addEventListener("pointerdown", () => { stuck = false; say(text, true); }, { once: true }); } };
    synth.speak(u);
  }
  // With Raid Sheet open in two tabs, only one of them talks.
  let talking = false;
  function say(text, first) {
    if (!synth || !state.voice || !text) return;
    if (talking || !navigator.locks) return talk(text, first);
    navigator.locks.request("raidsheet-voice", { ifAvailable: true }, (free) => {
      if (!free) return;
      talking = true; talk(text, first);
      return new Promise((over) => { const t = setInterval(() => { if (synth.speaking || synth.pending) return; clearInterval(t); talking = false; over(); }, 700); });
    });
  }

  const far = (d) => { const n = d < 100 ? Math.max(5, Math.round(d / 5) * 5) : Math.round(d / 10) * 10; return `${n} metres`; };
  const way = (at) => (at.d < 9 ? "right here" : `${far(at.d)}, ${at.side || at.wind}`);
  // "Two floors up" only makes sense where the map has floors and you're close enough for it to matter.
  function level(p) {
    const art = MapView.art; if (!art || !art.floors.length || !state.me) return "";
    const a = MapView.floorOf(state.me.p), b = MapView.floorOf(p); if (a === b) return "";
    const n = Geo.floorName(art, b).replace(/\s*\([^)]*\)/g, "").toLowerCase();
    return `, ${/^(ground|main)/.test(n) ? "on the ground floor" : n === "technical" ? "on the technical level" : /floor|level|roof|helipad|deck/.test(n) ? `on the ${n}` : /^(under|out)/.test(n) ? n : `in the ${n}`}`;
  }
  // Step texts are written to be read. Out loud, the map's name and the brackets only get in the way.
  function plain(o) {
    const m = db.map[state.map];
    let s = o.d.replace(/\([^)]*\)/g, "").replace(new RegExp(` (on|at|in) (the )?${m.name.replace(/[^\w ]/g, ".")}\\b`, "i"), "").replace(/\s+/g, " ").trim();
    if (s.length > 95) s = s.slice(0, 95).replace(/\s+\S*$/, "");
    return s;
  }
  // Indoors, the doors and stairs say more than a distance as the crow flies.
  const inside = (n) => { const w = n.d < 5 && !level(n.p) ? null : Paths.now("metres"); return w && w.text && w.n.p === n.p ? w.text : ""; };
  function next() {
    const n = Plan.next(); if (!n || !(n.d >= 0)) return ""; const go = inside(n);
    if (n.exit) return Run.on() ? `Time to leave. ${n.exit.n}${go ? `. ${go}` : `, ${way(n)}.`}` : `Nothing left to do here. Exit: ${n.exit.n}${go ? `. ${go}` : `, ${way(n)}.`}${n.wait ? ` Shut for about ${n.wait} more ${n.wait === 1 ? "minute" : "minutes"}.` : ""}`;
    if (n.stop) return n.stop.here ? `Loot here: ${n.stop.n}.` : `Next loot: ${n.stop.n}${go ? `. ${go}` : `, ${way(n)}${level(n.p)}.`}`;
    return `${n.me ? "" : `For ${Mates.list(n.pals.map((m) => m.name))}: `}${plain(n.o)}. ${go || `${way(n)[0].toUpperCase() + way(n).slice(1)}${level(n.p)}.`}`;
  }
  function friends() {
    if (!state.me) return "";
    return Mates.on(state.map).filter((m) => !Mates.apart(m) && Mates.since(m.me.at) < 10).map((m) => { const at = Plan.aim(state.me, m.me.p), old = Mates.since(m.me.at); return `${m.name} ${old > 1 ? `was ${way(at)}, ${old} minutes ago` : `is ${way(at)}`}.`; }).join(" ");
  }
  // After a screenshot.
  async function here() { const at = state.me; if (state.voice) await Paths.wait(3000); if (state.me !== at) return; if (state.voice && state.me && state.me.map === state.map && !state.drill) say([next(), friends()].filter(Boolean).join(" "), true); }
  const KIND = { go: "says go here", foe: "saw an enemy", loot: "found loot", meet: "wants to meet" };
  function ping(x) {
    const me = state.me && state.me.map === x.map ? state.me : null;
    say(`${x.name} ${KIND[x.k]}${me ? `, ${way(Plan.aim(me, x.p))}` : db.map[x.map] ? ` on ${db.map[x.map].name}` : ""}.`, x.k === "foe");
  }
  function toggle() { const on = !state.voice; if (!on && synth) synth.cancel(); set({ voice: on }); if (on) { const t = state.me && state.me.map === state.map ? next() : ""; say(t || "Directions are on. Take a screenshot in a raid and I'll tell you where to go.", true); } }

  window.Voice = { can: !!synth, say, here, ping, toggle, text: () => [next(), friends()].filter(Boolean).join(" ") };
})();

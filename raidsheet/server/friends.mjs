// Shares where you are with friends who have your code, and shows you where they are.
// Messages go through ntfy.sh, a free message service, so nobody has to open their router. They are locked on this PC
// with a key only your code holds: the service sees that something was sent, never what. Without a code, nothing is sent.
import { EventEmitter } from "node:events";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { AGENT } from "./gamedata.mjs";
import { SCENES } from "./tarkov.mjs";

const RELAY = process.env.SHEET_RELAY || "https://ntfy.sh", CODE = /raid-([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/;
const DAY = 230; // the service allows 250 messages a day
const SQUAD = 4, STALE = 45 * 60e3, GONE = 6 * 36e5, MAPS = new Set(Object.values(SCENES)), HOW = ["regular", "pve", "pvp-season"];
// Spots you point out to each other, and how many minutes each kind stays up. Seen enemies move on, so those go first.
export const PINGS = { go: 20, foe: 3, loot: 20, meet: 20 };
const ASK = 30 * 60e3, tail = (id) => id.slice(-8); // a map you've suggested; the end of a step's id is enough to tell it apart
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tidy = (s) => (typeof s === "string" ? s.replace(/[\p{C}<>]/gu, "").replace(/\s+/g, " ").trim().slice(0, 18) : "");

// Whatever arrives is checked piece by piece; anything that isn't what it should be is dropped.
const num = (v, most) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= most;
const spot = (p) => (Array.isArray(p) && p.length === 3 && p.every((v) => num(v, 5000)) ? p.map((v) => Math.round(v * 10) / 10) : null);
function check(m) {
  if (!m || m.v !== 1 || !/^[0-9a-f]{12}$/.test(m.id) || !num(m.t, 1e14)) return null;
  const map = (s) => (MAPS.has(s) ? s : null), out = { id: m.id, t: m.t, name: tidy(m.name) || "Friend", mode: HOW.includes(m.mode) ? m.mode : "regular", hi: !!m.hi, bye: !!m.bye, raid: null, me: null, trail: [], q: [], o: [], pings: [], ask: null };
  if (m.raid && map(m.raid.map)) out.raid = { map: map(m.raid.map), scav: !!m.raid.scav, start: num(m.raid.start, 1e14) ? m.raid.start : 0, loading: !!m.raid.loading };
  const p = m.me && spot(m.me.p);
  if (p && map(m.me.map)) out.me = { p, map: map(m.me.map), ago: num(m.me.ago, 1e9) ? Math.max(0, m.me.ago) : 0, dir: Array.isArray(m.me.dir) && m.me.dir.length === 2 && m.me.dir.every((v) => num(v, 2)) ? m.me.dir : null };
  if (Array.isArray(m.trail)) out.trail = m.trail.slice(-12).map(spot).filter(Boolean);
  if (Array.isArray(m.q)) out.q = m.q.filter((x) => typeof x === "string" && /^[0-9a-f]{24}$/.test(x)).slice(0, 60);
  if (Array.isArray(m.o)) out.o = m.o.filter((x) => typeof x === "string" && /^[0-9a-f]{8}$/.test(x)).slice(0, 120);
  if (Array.isArray(m.pings)) out.pings = m.pings.slice(-4).map((x) => { const p = x && spot(x.p); return p && map(x.map) && Object.hasOwn(PINGS, x.k) && /^[0-9a-z]{4,12}$/.test(x.i) && num(x.ago, 1e9) ? { i: x.i, k: x.k, map: x.map, p, ago: Math.max(0, x.ago) } : null; }).filter(Boolean);
  if (m.ask && map(m.ask.map) && num(m.ask.ago, 1e9)) out.ask = { map: m.ask.map, ago: Math.max(0, m.ask.ago) };
  return out;
}

export class Friends extends EventEmitter {
  // mine: what's saved, { id, code, name, where, quests }. now(): { mode, raid, loading, me, trail, quests } as things stand.
  constructor(mine, now) {
    super(); this.mine = mine; this.now = now; this.run = 0; this.mates = new Map(); this.state = "off"; this.sent = []; this.last = null; this.before = ""; this.lastAt = 0; this.heard = 0; this.pings = []; this.ask = null;
  }
  start() {
    this.stop();
    const m = CODE.exec(this.mine.code || ""); if (!m) return;
    const key = Buffer.from(m[1], "base64url"), from = (what, n) => Buffer.from(hkdfSync("sha256", key, "raid-sheet", what, n));
    this.box = from("box", 32); this.topic = "rs" + from("place", 16).toString("hex"); this.last = null; this.before = "";
    this.listen(this.run); this.tell({ hi: true });
  }
  stop() { this.run++; clearTimeout(this.timer); this.timer = null; if (this.line) this.line.abort(); this.mates.clear(); this.heard = 0; this.set("off"); }
  set(s) { if (this.state !== s) { this.state = s; this.emit("change"); } }

  invite() { return this.join("raid-" + randomBytes(16).toString("base64url")); }
  join(text) { const m = CODE.exec(String(text || "")); if (!m) return false; this.mine.code = m[0]; this.start(); return true; }
  async leave() { if (this.mine.code) await Promise.race([this.post({ bye: true }), wait(3000)]).catch(() => {}); this.mine.code = null; this.stop(); }

  lock(o) { const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", this.box, iv); c.setAAD(Buffer.from(this.topic)); return Buffer.concat([iv, c.update(JSON.stringify(o), "utf8"), c.final(), c.getAuthTag()]).toString("base64"); }
  unlock(s) {
    try {
      const b = Buffer.from(s, "base64"), d = createDecipheriv("aes-256-gcm", this.box, b.subarray(0, 12)); d.setAAD(Buffer.from(this.topic)); d.setAuthTag(b.subarray(-16));
      return check(JSON.parse(d.update(b.subarray(12, -16), undefined, "utf8") + d.final("utf8")));
    } catch { return null; } // not from anyone with the code
  }

  // The day's messages are limited, so the more have gone the further apart the next ones are.
  gap() { const now = Date.now(); this.sent = this.sent.filter((t) => now - t < 864e5); const n = this.sent.length; return n > 200 ? 30e3 : n > 140 ? 10e3 : 2500; }

  // --- sending: only when something changed, a moment later so that things that happen together go together
  tell(extra = {}) {
    if (!this.mine.code) return;
    this.extra = { ...this.extra, ...extra };
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; const e = this.extra; this.extra = {}; this.post(e).catch(() => {}); }, Math.max(250, this.lastAt + this.gap() - Date.now()));
  }
  // --- pointing things out
  live() { const now = Date.now(); this.pings = this.pings.filter((x) => now - x.at < PINGS[x.k] * 60e3); if (this.ask && now - this.ask.at > ASK) this.ask = null; return this.pings; }
  ping(map, p, k) {
    const at = spot(p); if (!at || !MAPS.has(map) || !Object.hasOwn(PINGS, k)) return false;
    this.pings = this.live().concat({ i: randomBytes(4).toString("hex"), k, map, p: at, at: Date.now() }).slice(-4); this.tell(); return true;
  }
  unping(i) { this.pings = i ? this.live().filter((x) => x.i !== i) : []; this.tell(); }
  suggest(map) { this.ask = MAPS.has(map) ? { map, at: Date.now() } : null; this.tell(); }

  body() {
    const n = this.now(), raid = n.raid || (n.loading && { ...n.loading, loading: true }), on = this.mine.where;
    return {
      name: this.mine.name, mode: n.mode, raid: on && raid && raid.map ? { map: raid.map, scav: !!raid.scav, start: raid.start || 0, ...(raid.loading ? { loading: true } : {}) } : null,
      me: on && n.me && n.me.map ? { p: n.me.p, dir: n.me.dir, map: n.me.map, at: n.me.at } : null, trail: on && n.me ? n.trail.slice(-12) : [], q: this.mine.quests ? n.quests.slice(0, 60) : [],
      o: this.mine.quests ? n.steps.map(tail).slice(0, 120) : [], pings: this.live().map((x) => ({ ...x })), ask: this.ask && { ...this.ask },
    };
  }
  async post(extra) {
    const b = this.body(), same = JSON.stringify(b);
    if (same === this.before && !extra.hi && !extra.bye && !extra.again) return;
    const now = Date.now();
    if (now - this.heard > 864e5 && !extra.hi && !extra.bye) return; // nobody there yet; whoever turns up says hi and gets an answer
    if (this.sent.length >= DAY) return this.set("full");
    for (const x of [b.me, b.ask, ...b.pings]) if (x) { x.ago = now - x.at; delete x.at; }
    while (b.o.length && JSON.stringify(b).length > 2700) b.o.length = Math.max(0, b.o.length - 10); // the service takes 4 KB a message
    this.sent.push(now); this.lastAt = now; const run = this.run;
    try {
      const r = await fetch(`${RELAY}/${this.topic}`, { method: "POST", body: this.lock({ v: 1, id: this.mine.id, t: now, ...b, ...(extra.hi ? { hi: 1 } : {}), ...(extra.bye ? { bye: 1 } : {}) }), headers: { ...AGENT, firebase: "no" }, signal: AbortSignal.timeout(15e3) });
      if (run !== this.run) return;
      if (r.status === 429) return this.set("full");
      if (!r.ok) throw new Error(String(r.status));
      this.before = same; if (this.state === "full") this.set("linked");
    } catch { if (run === this.run && !extra.bye && !this.timer) this.timer = setTimeout(() => { this.timer = null; this.tell(extra); }, 15e3); } // the next try sends how things are by then
  }

  // --- listening: one open line, taken up again wherever it broke off
  async listen(run) {
    for (let pause = 2000; run === this.run; pause = Math.min(pause * 2, 60e3)) {
      this.set(this.state === "off" ? "linking" : this.state === "linked" ? "lost" : this.state);
      const line = (this.line = new AbortController()); let quiet;
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => line.abort(), 150e3); };
      try {
        alive();
        const r = await fetch(`${RELAY}/${this.topic}/json?since=${this.last || "3h"}`, { headers: AGENT, signal: line.signal });
        if (!r.ok) throw new Error(String(r.status));
        const skew = Date.now() - (Date.parse(r.headers.get("date")) || Date.now()); let rest = "";
        this.set("linked"); pause = 1000;
        const dec = new TextDecoder();
        for await (const c of r.body) {
          if (run !== this.run) return;
          alive(); rest += dec.decode(c, { stream: true }); if (rest.length > 1e6) throw new Error("too much");
          const lines = rest.split("\n"); rest = lines.pop();
          for (const l of lines) this.hear(l, skew);
        }
      } catch { /* the line dropped; try again below */ } finally { clearTimeout(quiet); line.abort(); }
      if (run === this.run) { if (this.state === "linked") this.set("lost"); await wait(pause); }
    }
  }
  hear(l, skew) {
    let e; try { e = JSON.parse(l); } catch { return; }
    if (!e || e.event !== "message" || !num(e.time, 1e11)) return;
    if (/^\w{4,20}$/.test(e.id)) this.last = e.id;
    const m = typeof e.message === "string" && this.unlock(e.message);
    if (!m || m.id === this.mine.id) return;
    const was = this.mates.get(m.id); this.heard = m.bye ? this.heard : Date.now(); const at = Math.min(Date.now(), e.time * 1000 + skew);
    if ((was && m.t <= was.t) || Date.now() - at > GONE) return; // old news
    if (m.bye) { if (this.mates.delete(m.id)) this.emit("change"); if (!this.mates.size) this.heard = 0; return; }
    if (!was && this.mates.size >= SQUAD) return;
    for (const x of [m.me, m.ask, ...m.pings]) if (x) { x.at = at - x.ago; delete x.ago; }
    if (m.raid && m.raid.start) m.raid.start = at - (m.t - m.raid.start); // their clock may differ from this one
    this.mates.set(m.id, { ...m, at });
    if (m.hi && Date.now() - at < 60e3) this.tell({ again: true }); // they've just arrived, so show them where things are
    for (const x of m.pings) if (Date.now() - x.at < 60e3 && !(was && was.pings.some((y) => y.i === x.i))) this.emit("ping", { id: m.id, name: m.name, ...x });
    if (m.ask && Date.now() - m.ask.at < 10 * 60e3 && !(was && was.ask && Math.abs(was.ask.at - m.ask.at) < 15e3 && was.ask.map === m.ask.map)) this.emit("ask", { id: m.id, name: m.name, map: m.ask.map });
    this.emit("change"); this.emit("mate", { id: m.id, name: m.name, new: !was, map: m.raid && m.raid.map, was: was && was.raid && was.raid.map });
  }

  // What the pages get. The code itself only goes to this PC's own page.
  view() {
    const now = Date.now();
    for (const [id, m] of this.mates) if (now - m.at > GONE) this.mates.delete(id);
    return [...this.mates.values()].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, name, mode, raid, me, trail, q, o, pings, ask, at }, i) => {
      const here = me && now - me.at < STALE;
      return { id, name, mode, c: i, raid: raid && now - at < 90 * 60e3 ? raid : null, me: here ? me : null, trail: here ? trail : [], q, o, pings: pings.filter((x) => now - x.at < PINGS[x.k] * 60e3), ask: ask && now - ask.at < ASK ? ask : null, at };
    });
  }
  link() { return { on: !!this.mine.code, state: this.state, name: this.mine.name, where: this.mine.where, quests: this.mine.quests }; }
}

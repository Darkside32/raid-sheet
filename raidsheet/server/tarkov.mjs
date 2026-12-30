// Watches Tarkov from the outside: the log files it writes and the names of your screenshots.
// Nothing here touches the running game. What it finds stays on this computer unless you link with a friend (friends.mjs).
import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const MODES = { regular: "regular", pve: "pve", pvpseason: "pvp-season" };
export const SCENES = {
  factory_day: "factory", factory_night: "factory", customs: "customs", woods: "woods", lighthouse: "lighthouse", shoreline: "shoreline",
  rezerv_base: "reserve", shopping_mall: "interchange", city: "streets-of-tarkov", laboratory: "the-lab", laboratory_dark: "the-lab",
  sandbox: "ground-zero", sandbox_high: "ground-zero", sandbox_start: "ground-zero", terminal: "terminal", labyrinth: "the-labyrinth",
  icebreaker: "icebreaker", end_of_line: "end-of-the-line",
};
const STAMP = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d+)\|/;
const time = (line) => { const m = STAMP.exec(line); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7].slice(0, 3)).getTime() : 0; };

// Tarkov writes your position and view direction into each screenshot's file name.
export function readScreenshot(name) {
  const n = "(-?\\d+(?:\\.\\d+)?)", m = new RegExp(`\\]_?\\s*${n}, ?${n}, ?${n}_ ?${n}, ?${n}, ?${n}, ?${n}`).exec(name);
  if (!m) return null;
  const [x, y, z, qx, qy, qz, qw] = m.slice(1).map(Number);
  return { p: [x, y, z], dir: [2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy)] };
}

const reg = (key, value) => new Promise((ok) => execFile("reg", ["query", key, "/v", value], { windowsHide: true }, (err, out) => {
  const m = !err && /REG_\w+\s+(.+?)\s*$/m.exec(out);
  ok(m ? m[1].replace(/%([^%]+)%/g, (_, v) => process.env[v] || _) : null);
}));

async function findInstall() {
  const un = "Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov";
  const tries = [await reg(`HKLM\\SOFTWARE\\WOW6432Node\\${un}`, "InstallLocation"), await reg(`HKLM\\SOFTWARE\\${un}`, "InstallLocation")];
  const steam = await reg("HKCU\\Software\\Valve\\Steam", "SteamPath");
  if (steam) {
    const libs = [steam];
    try { for (const m of (await fs.readFile(path.join(steam, "steamapps/libraryfolders.vdf"), "utf8")).matchAll(/"path"\s+"([^"]+)"/g)) libs.push(m[1].replace(/\\\\/g, "\\")); } catch { /* no Steam libraries */ }
    libs.forEach((l) => tries.push(path.join(l, "steamapps/common/Escape from Tarkov")));
  }
  for (const d of "CDEFGH") tries.push(`${d}:\\Battlestate Games\\Escape from Tarkov`, `${d}:\\Battlestate Games\\EFT`, `${d}:\\Games\\Escape from Tarkov`);
  return tries.find((t) => t && logsIn(t)) || null;
}
const logsIn = (dir) => [path.join(dir, "Logs"), path.join(dir, "build", "Logs"), dir].find((d) => /logs$/i.test(d) && existsSync(d)) || null;

let docs = null; // asked once at startup, so no helper program is ever started while you play
async function findShots() {
  docs = docs || (await reg("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders", "Personal")) || path.join(os.homedir(), "Documents");
  const dir = path.join(docs, "Escape from Tarkov", "Screenshots");
  return existsSync(dir) ? dir : null;
}

// Reads a growing file from wherever it left off and hands over whole lines.
class Tail {
  constructor(file, onLine) { this.file = file; this.at = 0; this.rest = Buffer.alloc(0); this.onLine = onLine; }
  async read() {
    const { size } = await fs.stat(this.file);
    if (size <= this.at) return;
    const h = await fs.open(this.file, "r");
    try {
      const buf = Buffer.alloc(size - this.at);
      const { bytesRead } = await h.read(buf, 0, buf.length, this.at);
      this.at += bytesRead;
      const all = Buffer.concat([this.rest, buf.subarray(0, bytesRead)]), cut = all.lastIndexOf(10) + 1;
      this.rest = all.subarray(cut);
      for (const l of all.subarray(0, cut).toString("utf8").split("\n")) this.onLine(l.replace(/\r$/, ""));
    } finally { await h.close(); }
  }
}

export class Tarkov extends EventEmitter {
  constructor(paths = {}, off = {}) {
    super();
    this.off = off; // { logs, shots }: what you've told it not to read
    this.run = 0;
    this.custom = paths; this.logs = null; this.shots = null;
    this.mode = null; this.raid = null; this.loading = null; this.me = null; this.trail = [];
    this.folder = null; this.tails = new Map(); this.live = false; this.seen = new Set(); this.passes = 0; this.selected = null; this.seenAt = 0; this.taken = []; // this raid's screenshots, by name
  }

  async start() {
    this.stop();
    const run = this.run;
    this.raid = null; this.loading = null; this.me = null; this.trail = [];
    const install = this.off.logs ? null : this.custom.install || (await findInstall());
    this.logs = install && logsIn(install);
    this.shots = this.off.shots ? null : (this.custom.shots && existsSync(this.custom.shots) && this.custom.shots) || (await findShots());
    this.live = false; this.folder = null; this.tails.clear();
    if (this.logs) await this.history();
    if (this.shots) this.seen = new Set(await this.shotNames());
    this.live = true;
    this.emit("ready");
    this.poll(run);
  }
  stop() { this.run++; clearTimeout(this.timer); }

  async folders() {
    const all = await fs.readdir(this.logs, { withFileTypes: true });
    return all.filter((d) => d.isDirectory() && /^log_/.test(d.name)).map((d) => d.name)
      .sort((a, b) => key(a).localeCompare(key(b)));
  }

  async history() {
    const list = await this.folders(), out = [];
    for (const f of list) {
      const events = [];
      this.sink = (e) => events.push(e);
      this.open(f);
      await this.readAll();
      events.sort((a, b) => a.t - b.t);
      this.sink = null;
      this.reset();
      for (const e of events) this.take(e, out);
    }
    this.emit("history", out);
    // A raid from hours ago isn't still running, whatever the last line says.
    const { mtimeMs } = list.length ? await this.newestWrite() : { mtimeMs: 0 };
    if (this.raid && Date.now() - Math.max(mtimeMs, this.raid.start) > 20 * 60e3) this.endRaid(mtimeMs);
  }
  async newestWrite() {
    let top = { mtimeMs: 0 };
    for (const t of this.tails.values()) { const s = await fs.stat(t.file).catch(() => top); if (s.mtimeMs > top.mtimeMs) top = s; }
    return top;
  }
  reset() { this.endRaid(0); this.loading = null; this.selected = null; }

  open(folder) { this.folder = folder; this.tails.clear(); }
  async readAll() {
    const dir = path.join(this.logs, this.folder);
    for (const f of await fs.readdir(dir)) {
      const m = / (application|push-notifications)(?:_\d+)?\.log$/.exec(f);
      if (m && !this.tails.has(f)) this.tails.set(f, new Tail(path.join(dir, f), m[1] === "application" ? (l) => this.appLine(l) : this.pushReader()));
    }
    for (const t of this.tails.values()) await t.read();
  }
  give(e) { if (this.sink) this.sink(e); else this.take(e); }

  appLine(l) {
    let m;
    if ((m = /\|Session mode: (\w+)/.exec(l))) this.give({ t: time(l), k: "mode", mode: MODES[m[1].toLowerCase()] || "regular" });
    else if ((m = /scene preset path:maps\/(\w+?)(?:_preset)?\.bundle/.exec(l))) this.give({ t: time(l), k: "load", map: SCENES[m[1]] || null });
    else if ((m = /SelectedProfile\w* ProfileId:([0-9a-f]{24})/.exec(l))) this.give({ t: time(l), k: "menu", id: m[1] });
    else if ((m = /profileStatus: 'Profileid: ([0-9a-f]{24})/.exec(l))) this.give({ t: time(l), k: "server", id: m[1] });
    else if (/\|GameStarted:/.test(l)) this.give({ t: time(l), k: "start" });
  }
  // Quest messages arrive as a header line followed by a block of JSON.
  pushReader() {
    let block = null, at = 0;
    return (l) => {
      if (STAMP.test(l)) { block = /Got notification \| ChatMessageReceived/.test(l) ? [] : null; at = time(l); return; }
      if (!block) return;
      block.push(l);
      if (l !== "}") return;
      try {
        const msg = JSON.parse(block.join("\n")).message || {};
        const what = { 10: "started", 11: "failed", 12: "finished" }[msg.type], id = /^[0-9a-f]{24}/.exec(msg.templateId || "");
        // Repeatable daily and weekly tasks use a generic template with extra parts after it.
        if (what && id) this.give({ t: at, k: "quest", what, id: id[0], daily: (msg.templateId.match(/\S+/g) || []).length > 2 });
      } catch { /* a half-written or unrelated message */ }
      block = null;
    };
  }

  take(e, out) {
    if (e.t < this.seenAt - 60e3 && this.live) return;
    this.seenAt = Math.max(this.seenAt, e.t);
    if (e.k === "mode") { this.mode = e.mode; if (this.live) this.emit("mode", e.mode); }
    else if (e.k === "load") { this.endRaid(e.t); this.loading = { map: e.map, t: e.t }; this.trail = []; this.taken = []; this.me = null; if (this.live) this.emit("live"); }
    else if (e.k === "server") { if (this.loading) this.loading.scav = !!this.selected && this.selected !== e.id; }
    else if (e.k === "start") {
      if (!this.loading) return;
      this.raid = { map: this.loading.map, scav: !!this.loading.scav, start: e.t, mode: this.mode || "regular" };
      this.loading = null;
      if (this.live) { this.emit("raid", this.raid); this.emit("live"); }
    } else if (e.k === "menu") { this.selected = e.id; if (this.raid) this.endRaid(e.t); }
    else if (e.k === "quest") {
      if (e.daily) return;
      const ev = { t: e.t, what: e.what, id: e.id, mode: this.mode || "regular" };
      if (out) out.push(ev); else this.emit("quest", ev);
    }
  }
  endRaid(t) {
    if (!this.raid) return;
    const r = { ...this.raid, end: t || null };
    const taken = this.taken; this.raid = null; this.me = null; this.trail = []; this.taken = [];
    this.emit("raided", r, taken);
    if (this.live) this.emit("live");
  }

  async shotNames() { return (await fs.readdir(this.shots)).filter((f) => /\.png$/i.test(f)); }
  // Only screenshots saved just now count, so old ones copied or synced into the folder never move you.
  // Names only go down to the minute, so several from one minute are put in order by when they were saved.
  async newShots() {
    const fresh = [];
    for (const f of await this.shotNames()) {
      if (this.seen.has(f)) continue;
      const s = await fs.stat(path.join(this.shots, f)).catch(() => null);
      if (!s) continue; // still being written; the next pass gets it
      this.seen.add(f);
      if (Math.abs(Date.now() - s.mtimeMs) < 2 * 60e3) fresh.push([s.mtimeMs, f]);
    }
    return fresh.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }
  // The only thing that ever moves you on the map: a new screenshot, taken in a raid.
  see(name) {
    const hit = readScreenshot(name);
    if (!hit || (this.logs && !this.raid && !this.loading)) return;
    this.me = { ...hit, map: (this.raid && this.raid.map) || (this.loading && this.loading.map) || null, at: Date.now() };
    this.trail.push(hit.p); if (this.raid || this.loading) this.taken.push(name);
    this.emit("live"); this.emit("me", this.me);
  }

  async poll(run) {
    if (run !== this.run) return; // switched off or restarted
    try {
      if (this.logs) {
        const last = (await this.folders()).pop();
        if (last && last !== this.folder) { this.reset(); this.open(last); }
        if (this.folder) await this.readAll();
      }
      if (this.shots) {
        for (const f of await this.newShots()) this.see(f);
      } else if (!this.off.shots && ++this.passes % 15 === 0 && (this.shots = await findShots())) { this.seen = new Set(); this.emit("live"); } // Tarkov makes the folder with your first screenshot
    } catch { /* a file can vanish or be locked for a moment; the next pass picks it up */ }
    if (run === this.run) this.timer = setTimeout(() => this.poll(run), 1000);
  }

  status() {
    return {
      logs: !!this.logs, shots: !!this.shots, off: { logs: !!this.off.logs, shots: !!this.off.shots }, mode: this.mode,
      raid: this.raid, loading: this.loading && Date.now() - this.loading.t < 10 * 60e3 ? { map: this.loading.map } : null,
      me: this.me, trail: this.trail.slice(-60),
    };
  }
}
const key = (f) => (/log_(\d{4}\.\d\d\.\d\d)_(\d{1,2})-(\d\d)-(\d\d)/.exec(f) || []).slice(1).map((x) => x.padStart(2, "0")).join("_");

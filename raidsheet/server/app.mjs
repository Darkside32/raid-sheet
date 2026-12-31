// Raid Sheet's server. main.mjs starts it: use "Raid Sheet.cmd", or  node server/main.mjs
import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Tarkov } from "./tarkov.mjs";
import { readText } from "./shot.mjs";
import { clearShots } from "./tidy.mjs";
import { GameData, MODES, AGENT } from "./gamedata.mjs";
import { Friends } from "./friends.mjs";
import { pack } from "./pack.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "..");
const PUBLIC = path.join(root, "public"), CACHE = path.join(root, ".cache"), MINE = path.join(root, "my-data");
const PORT = Number(process.env.PORT) || 4173, PHONE = PORT + 1, URL_HERE = `http://localhost:${PORT}`;
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

// --- your progress, one set per character, in my-data/progress.json
const FIELDS = { level: "num", faction: "str", tracked: "ids", done: "ids", failed: "ids", objDone: "ids", plan: "obj", packed: "list", without: "list", got: "counts", hide: "counts", ll: "counts" };
const blank = () => ({ level: null, faction: null, tracked: [], done: [], failed: [], objDone: [], plan: {}, packed: [], without: [], got: {}, hide: {}, ll: {}, cursor: 0 });
let saved = { v: 1, mode: null, phone: false, key: randomBytes(5).toString("hex"), paths: {}, off: {}, modes: {}, raids: [] };
try { saved = { ...saved, ...JSON.parse(await fs.readFile(path.join(MINE, "progress.json"), "utf8")) }; } catch { /* first run */ }
saved.tidy = { on: false, n: 0, ...saved.tidy };
saved.friends = { id: randomBytes(6).toString("hex"), code: null, name: "", where: true, quests: true, ...saved.friends };
MODES.forEach((m) => { saved.modes[m] = { ...blank(), ...saved.modes[m] }; });
let writing = null;
async function write() {
  writing = null;
  await fs.mkdir(MINE, { recursive: true });
  const f = path.join(MINE, "progress.json");
  await fs.writeFile(f + ".new", JSON.stringify(saved, null, 1));
  await fs.rename(f + ".new", f); // never leaves a half-written file behind
}
function save() { if (!writing) writing = setTimeout(write, 250); }

// Which version this is, and what main.mjs has found: a newer one, or that it's fetching it now.
const sheet = { v: 0, at: "", note: "", fresh: false, ...JSON.parse(process.env.SHEET_APP || "{}") }; let newer = null, getting = false, failed = false, quiet = 0;
const boss = (what) => process.connected && process.send({ do: what });
// Not in a raid, and not in the minute after one while its screenshots are being cleared.
const idle = () => { const s = tarkov.status(); return !s.raid && !s.loading && Date.now() > quiet; };
const game = new GameData(CACHE), tarkov = new Tarkov(saved.paths, saved.off);
const uniq = (a) => [...new Set(a)];
const mode = () => saved.mode || "regular";

function before(db, id, seen = new Set()) {
  for (const [r, st] of (db.quest[id] && db.quest[id].req) || []) {
    if (seen.has(r) || !st.includes("complete")) continue;
    seen.add(r); before(db, r, seen);
  }
  return seen;
}
// Having a quest means everything ahead of it is finished, so the log fills in what came earlier too.
function applyQuest(ev) {
  const p = saved.modes[ev.mode], db = game.db[ev.mode];
  if (!p || ev.t <= p.cursor) return null;
  p.cursor = ev.t;
  const old = db ? [...before(db, ev.id)] : [];
  p.done = uniq(p.done.filter((x) => x !== ev.id).concat(old, ev.what === "finished" ? [ev.id] : []));
  p.failed = uniq(p.failed.filter((x) => x !== ev.id && !old.includes(x)).concat(ev.what === "failed" ? [ev.id] : []));
  p.tracked = uniq(p.tracked.filter((x) => x !== ev.id && !old.includes(x)).concat(ev.what === "started" ? [ev.id] : []));
  const q = db && db.quest[ev.id];
  if (q && ev.what === "finished") for (const i of Object.keys(p.got)) if (q.obj.includes(i) || i.startsWith(ev.id)) delete p.got[i]; // handed in
  if (q && q.lv > (p.level || 0)) p.level = q.lv;
  save();
  return q;
}

// --- live updates to every open page
const clients = new Set();
const send = (type, body) => { const s = `event: ${type}\ndata: ${JSON.stringify(body)}\n\n`; clients.forEach((c) => c.write(s)); };
const progress = (m) => { const { cursor, ...p } = saved.modes[m]; return { mode: m, ...p }; };
const phoneLink = () => {
  if (!saved.phone) return null;
  const nets = Object.values(os.networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal && !/^169\.254/.test(n.address));
  const best = nets.find((n) => /^192\.168\./.test(n.address)) || nets.find((n) => /^10\./.test(n.address)) || nets[0];
  return best ? `http://${best.address}:${PHONE}/?k=${saved.key}` : null;
};
// The steps you've ticked off in quests you still have, so a friend's plan leaves them out.
const steps = () => { const p = saved.modes[mode()], db = game.db[mode()], own = new Set(db ? p.tracked.flatMap((id) => (db.quest[id] ? db.quest[id].obj : [])) : []); return p.objDone.filter((id) => own.has(id)); };
const friends = new Friends(saved.friends, () => { const s = tarkov.status(); return { mode: mode(), raid: s.raid, loading: s.loading, me: s.me, trail: s.trail, quests: saved.modes[mode()].tracked, steps: steps() }; });
friends.on("change", () => send("live", live()));
friends.on("ping", (x) => send("ping", x));
friends.on("ask", (x) => send("ask", x));
friends.on("mate", (m) => { if (m.new) log(`Linked with ${m.name}`); send("mate", m); });
const live = () => ({ ...tarkov.status(), tidy: { on: saved.tidy.on, last: saved.tidy.last || null }, friends: friends.view(), link: friends.link(), pings: friends.live(), ask: friends.ask, now: Date.now(), character: mode(), raids: saved.raids.slice(-40), phone: phoneLink(), updating: !!game.busy[mode()], updateFailed: !!game.failed[mode()], app: { ...sheet, newer: idle() || getting ? newer : null, getting, failed } });

async function ensure(m) {
  await game.open(m);
  if (game.stale(m)) {
    const first = !game.packed[m];
    const job = game.update(m).then(() => { log(`Quest data updated (${m})`); send("data", { mode: m }); send("live", live()); }, (e) => { log(`Couldn't update quest data: ${e.message}`); send("live", live()); if (first) throw e; });
    if (first) await job;
  }
}

tarkov.on("history", (events) => { tarkov.past = events; });
tarkov.on("raided", (r) => { if (!r.map || (r.end && r.end - r.start < 60e3) || saved.raids.some((x) => x.start === r.start)) return; saved.raids.push(r); saved.raids.sort((a, b) => a.start - b.start); saved.raids = saved.raids.slice(-200); save(); });
tarkov.on("live", () => { if (tarkov.loading || tarkov.raid) friends.ask = null; send("live", live()); friends.tell(); });
tarkov.on("raided", (r) => { if (r.end && Date.now() - r.end < 60e3) { quiet = Date.now() + (saved.tidy.on ? (Number(process.env.SHEET_TIDY) || 60e3) + 6e3 : 3e3); setTimeout(() => send("live", live()), quiet - Date.now() + 50); } });
tarkov.on("raided", (r) => { if (r.end) friends.unping(); }); // what you pointed out belongs to that raid
tarkov.on("me", (me) => { log("Position from screenshot"); send("me", me); });
// A minute after a raid its screenshots go to the Recycle Bin, if you've asked for that.
tarkov.on("raided", (r, taken) => {
  if (!saved.tidy.on || !r.end || !taken || !taken.length) return;
  const dir = tarkov.shots;
  setTimeout(async () => { if (!saved.tidy.on) return; const n = await clearShots(dir, taken); if (!n) return; saved.tidy.n += n; saved.tidy.last = { n, at: Date.now() }; save(); log(`Moved ${n} screenshots from your last raid to the Recycle Bin.`); send("live", live()); }, Number(process.env.SHEET_TIDY) || 60e3);
});
// Skips, your spawn, a Scav run and an angry UN belong to one raid, so they go when it ends.
tarkov.on("raided", (r) => {
  const m = r.mode || mode(), plan = saved.modes[m] && saved.modes[m].plan && saved.modes[m].plan[r.map];
  if (!plan || !r.end || Date.now() - r.end > 60e3) return;
  delete plan.skip; delete plan.start; delete plan.hostile; delete plan.no; delete plan.run; delete plan.pick; delete plan.again; save();
  if (m === mode()) send("progress", progress(m));
});
tarkov.on("raid", (r) => { log(`Raid started: ${r.map}`); });
tarkov.on("mode", async (m) => { if (m === saved.mode) return; saved.mode = m; save(); log(`Character: ${m}`); await ensure(m).catch(() => {}); send("mode", { mode: m }); send("live", live()); friends.tell(); });
tarkov.on("quest", async (ev) => {
  await ensure(ev.mode).catch(() => {});
  const q = applyQuest(ev);
  if (q === null) return;
  log(`Quest ${ev.what}: ${q ? q.n : ev.id}`);
  send("progress", progress(ev.mode)); friends.tell();
  send("quest", { ...ev, n: q ? q.n : null });
});

// --- pictures and satellite tiles: fetched once, then served from disk
const HOSTS = { a: "https://assets.tarkov.dev/", m: "https://maps.tarkov.dev/" };
const TYPES = { ".html": "text/html; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const waiting = [], going = new Map(), missing = new Map();
let active = 0;
const slot = () => new Promise((ok) => { if (active < 10) { active++; ok(); } else waiting.push(ok); });
const free = () => { const n = waiting.pop(); /* newest first: that is what is on screen now */ if (n) n(); else active--; };
async function picture(host, rest) {
  const file = path.join(CACHE, host, ...rest.split("/"));
  try { return await fs.readFile(file); } catch { /* not here yet */ }
  if ((missing.get(file) || 0) > Date.now()) return null;
  if (!going.has(file)) going.set(file, (async () => {
    await slot();
    try {
      const r = await fetch(HOSTS[host] + rest, { headers: AGENT, signal: AbortSignal.timeout(25e3) });
      if (!r.ok || /html/.test(r.headers.get("content-type") || "")) { missing.set(file, Date.now() + (r.status === 404 ? 36e5 : 60e3)); return null; }
      const buf = Buffer.from(await r.arrayBuffer());
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, buf);
      return buf;
    } catch { missing.set(file, Date.now() + 15e3); return null; } finally { free(); going.delete(file); }
  })());
  return going.get(file);
}

const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const reply = (res, code, type, body, extra = {}) => { res.writeHead(code, { "content-type": type, "x-content-type-options": "nosniff", ...extra }); res.end(body); };
const json = (res, body, code = 200) => reply(res, code, TYPES[".json"], JSON.stringify(body), { "cache-control": "no-store" });
const body = (req) => new Promise((ok, no) => { let s = ""; req.on("data", (d) => { s += d; if (s.length > 2e6) { no(new Error("too big")); req.destroy(); } }); req.on("end", () => { try { ok(JSON.parse(s)); } catch (e) { no(e); } }); });

function clean(patch) {
  const out = {};
  for (const [k, kind] of Object.entries(FIELDS)) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (kind === "num") out[k] = Number.isInteger(v) && v > 0 && v < 100 ? v : null;
    else if (kind === "str") out[k] = ["BEAR", "USEC"].includes(v) ? v : null;
    else if (kind === "ids") out[k] = Array.isArray(v) ? uniq(v.filter((x) => typeof x === "string" && /^[0-9a-f]{24}$/.test(x))) : [];
    else if (kind === "counts") out[k] = Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([i, n]) => /^[0-9a-f]{24}(-\w{1,24}){0,2}$/.test(i) && Number.isInteger(n) && Math.abs(n) < 1e5).slice(0, 4000));
    else if (kind === "list") out[k] = Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 500) : [];
    else out[k] = v && typeof v === "object" && !Array.isArray(v) ? v : {};
  }
  return out;
}

async function handle(req, res, owner) {
  const url = new URL(req.url, "http://x"), p = decodeURIComponent(url.pathname);
  const img = /^\/([am])\/([\w./@+-]+)$/.exec(p);
  if (img && !p.includes("..")) {
    const buf = await picture(img[1], img[2]);
    return buf ? reply(res, 200, TYPES[path.extname(p).toLowerCase()] || "application/octet-stream", buf, { "cache-control": "public, max-age=604800" }) : reply(res, 404, "text/plain", "", { "cache-control": "no-store" });
  }
  if (p === "/api/ping") return json(res, { app: "raidsheet" });
  if (p === "/api/boot") return json(res, { progress: progress(mode()), live: live(), owner, ...(owner ? { code: saved.friends.code } : {}) });
  if (p === "/api/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write(`retry: 1500\nevent: live\ndata: ${JSON.stringify(live())}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  const d = /^\/api\/data\/([\w-]+)$/.exec(p);
  if (d && MODES.includes(d[1])) {
    try { await ensure(d[1]); } catch { return json(res, { error: "offline" }, 503); }
    return reply(res, 200, TYPES[".json"], game.packed[d[1]], { "content-encoding": "gzip", "cache-control": "no-store" });
  }
  const g = /^\/api\/(guns|stash|gear|source)\/([\w-]+)$/.exec(p);
  if (g && MODES.includes(g[2])) {
    try { await ensure(g[2]); return reply(res, 200, TYPES[".json"], await game.extra(g[2], g[1]), { "content-encoding": "gzip", "cache-control": "no-store" }); } catch { return json(res, { error: "offline" }, 503); }
  }
  if (owner && p === "/api/copy") { // the app on its own, for a friend: no progress, no code, nothing of yours
    return reply(res, 200, "application/zip", await pack(root), { "content-disposition": 'attachment; filename="Raid Sheet.zip"', "cache-control": "no-store" });
  }
  if (p === "/api/picture" && req.method === "POST") { // a screenshot you pasted: read the words in it, keep nothing
    const from = req.headers.origin;
    if (!/^image\/(png|jpeg)$/.test(req.headers["content-type"] || "") || (from && new URL(from).host !== req.headers.host)) return json(res, { error: "refused" }, 403);
    const got = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 40e6) { req.destroy(); return; } got.push(c); }
    try { return json(res, await readText(Buffer.concat(got))); } catch (e) { log(`Couldn't read the picture: ${String(e.message).split("\n")[0]}`); return json(res, { lines: [], words: [] }); }
  }
  if (req.method === "POST") {
    // Only this app's own pages may change anything.
    const from = req.headers.origin;
    if (!/^application\/json/.test(req.headers["content-type"] || "") || (from && new URL(from).host !== req.headers.host)) return json(res, { error: "refused" }, 403);
    const b = await body(req);
    if (p === "/api/progress" && MODES.includes(b.mode)) {
      Object.assign(saved.modes[b.mode], clean(b.patch || {})); save();
      send("progress", { ...progress(b.mode), from: b.from }); if ("tracked" in (b.patch || {}) || "objDone" in (b.patch || {})) friends.tell();
      return json(res, { ok: true });
    }
    if (p === "/api/point") { // point a spot out, take one back, or suggest a map
      const ok = b.do === "clear" ? (friends.unping(b.i), true) : b.do === "ask" ? (friends.suggest(b.map), true) : friends.ping(b.map, b.p, b.k);
      send("live", live()); return json(res, { ok, live: live() });
    }
    if (p === "/api/character" && MODES.includes(b.mode)) {
      saved.mode = b.mode; save(); send("mode", { mode: b.mode }); send("live", live());
      return json(res, { ok: true });
    }
    if (p === "/api/rescan") { // read the logs again from the beginning for this character
      const m = mode(); await ensure(m).catch(() => {});
      saved.modes[m].cursor = 0; (tarkov.past || []).filter((e) => e.mode === m).forEach(applyQuest);
      send("progress", progress(m));
      return json(res, { ok: true });
    }
    if (p === "/api/update") { game.update(mode()).then(() => send("data", { mode: mode() }), () => {}).finally(() => send("live", live())); send("live", live()); return json(res, { ok: true }); }
    if (owner && p === "/api/phone") { saved.phone = !!b.on; save(); await phones(); send("live", live()); return json(res, { ok: true, live: live() }); }
    if (owner && p === "/api/friends") {
      const f = saved.friends; let ok = true;
      if (typeof b.name === "string") f.name = b.name.replace(/[\p{C}<>]/gu, "").replace(/\s+/g, " ").trim().slice(0, 18);
      for (const k of ["where", "quests"]) if (typeof b[k] === "boolean") f[k] = b[k];
      if (b.do === "invite") friends.invite(); else if (b.do === "join") ok = friends.join(b.code); else if (b.do === "leave") await friends.leave(); else friends.tell();
      save(); send("live", live());
      return json(res, { ok, code: f.code, live: live() });
    }
    if (owner && p === "/api/read") { // what the app may read from Tarkov's folders
      for (const k of ["logs", "shots"]) if (k in b) saved.off[k] = !b[k];
      save(); await tarkov.start(); send("live", live());
      return json(res, { ok: true });
    }
    if (owner && p === "/api/version") { // look for a new version, or get it
      if (!process.connected) return json(res, { ok: false });
      if (b.do === "get") { if (!idle()) return json(res, { ok: false, why: "raid" }); failed = false; boss("update"); return json(res, { ok: true }); }
      const said = await new Promise((ok) => { looks.push(ok); setTimeout(ok, 7000, "failed"); boss("look"); }); return json(res, { ok: said === "ok", newer });
    }
    if (owner && p === "/api/tidy") { saved.tidy.on = !!b.on; save(); send("live", live()); return json(res, { ok: true, live: live() }); }
    if (owner && p === "/api/paths") {
      const install = typeof b.install === "string" ? b.install.trim().replace(/^"|"$/g, "") : "";
      saved.paths = install ? { ...saved.paths, install } : {}; tarkov.stop(); tarkov.custom = saved.paths; save();
      await tarkov.start(); send("live", live());
      return json(res, { ok: tarkov.logs !== null });
    }
    return json(res, { error: "unknown" }, 404);
  }
  const file = path.join(PUBLIC, p === "/" ? "index.html" : p);
  if (!file.startsWith(PUBLIC + path.sep)) return reply(res, 404, "text/plain", "Not found");
  try {
    const type = TYPES[path.extname(file)] || "application/octet-stream";
    reply(res, 200, type, await fs.readFile(file), { "cache-control": /woff2/.test(type) ? "public, max-age=604800" : "no-cache", ...(p === "/" ? { "content-security-policy": CSP } : {}) });
  } catch { reply(res, 404, "text/plain", "Not found"); }
}
const safe = (owner) => (req, res) => handle(req, res, owner).catch(() => { if (!res.headersSent) json(res, { error: "failed" }, 500); });

// This computer: loopback only, and only when addressed as localhost.
const main = http.createServer((req, res) => (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "") ? safe(true)(req, res) : reply(res, 403, "text/plain", "")));

// Phones on the same Wi-Fi: off unless switched on, and they need the key from the link.
let guest = null;
async function phones() {
  if (!saved.phone) { if (guest) { guest.closeAllConnections(); guest.close(); guest = null; } return; }
  if (guest) return;
  guest = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.searchParams.get("k") === saved.key) return reply(res, 302, "text/plain", "", { location: "/", "set-cookie": `rs=${saved.key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000` });
    if (!(req.headers.cookie || "").split(/; */).includes(`rs=${saved.key}`)) return reply(res, 403, "text/html; charset=utf-8", "<p>Open the link shown in Raid Sheet on your PC.</p>");
    safe(false)(req, res);
  });
  await new Promise((ok) => { guest.once("error", () => { guest = null; saved.phone = false; ok(); }); guest.listen(PHONE, "0.0.0.0", ok); });
}

const looks = [];
process.on("message", async (m) => {
  if (m.do === "stop" && !idle()) { boss("wait"); return; } // you've gone into a raid since
  if (m.do === "stop") { if (writing) { clearTimeout(writing); await write(); } process.exit(0); }
  if ("newer" in m) newer = m.newer; if ("getting" in m) getting = m.getting; if (m.failed) failed = true;
  if (m.looked) looks.splice(0).forEach((ok) => ok(m.looked));
  send("live", live());
});
process.on("disconnect", () => process.exit(0)); if (process.channel) process.channel.unref();
const show = () => { if (process.argv.includes("--open")) spawn("cmd", ["/c", "start", "", URL_HERE], { detached: true, stdio: "ignore", windowsHide: true }).unref(); };
main.once("error", async (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  const twin = await fetch(`${URL_HERE}/api/ping`).then((r) => r.json()).catch(() => ({}));
  if (twin.app === "raidsheet") { log("Raid Sheet is already running. Opening it."); show(); setTimeout(() => process.exit(0), 600); } else { log(`Something else is using port ${PORT}. Close it, or set PORT to another number.`); process.exitCode = 1; }
});
main.listen(PORT, "127.0.0.1", async () => {
  log(`Raid Sheet is running at ${URL_HERE}`); boss("up");
  setInterval(() => clients.forEach((c) => c.write(": still here\n\n")), 25e3);
  setInterval(() => ensure(mode()).catch(() => {}), 30 * 60e3);
  tarkov.on("ready", async () => {
    log(saved.off.logs ? "Not reading Tarkov's logs: switched off." : tarkov.logs ? `Reading Tarkov's logs in ${tarkov.logs}` : "Tarkov's logs weren't found. Set the folder in the app.");
    log(saved.off.shots ? "Not looking at screenshots: switched off." : tarkov.shots ? `Watching ${tarkov.shots}` : "No screenshots folder yet.");
    if (tarkov.mode) saved.mode = tarkov.mode;
    for (const m of uniq([mode(), ...(tarkov.past || []).map((e) => e.mode)])) {
      await ensure(m).catch(() => {});
      (tarkov.past || []).filter((e) => e.mode === m).forEach(applyQuest);
    }
    save(); send("mode", { mode: mode() }); send("progress", progress(mode())); send("live", live());
  });
  await phones();
  friends.start();
  show();
  await tarkov.start().catch((e) => log(`Couldn't read Tarkov's files: ${e.message}`));
});

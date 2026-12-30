// Starts Raid Sheet and keeps it up to date. The app itself is app.mjs, which runs as a second process, so this one can swap in
// a new version and start it again while your window and your browser tab stay open.
import path from "node:path";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { look, take, about } from "./update.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, ".."), log = (t) => console.log(new Date().toTimeString().slice(0, 8), t);
const EVERY = Number(process.env.SHEET_EVERY) || 10 * 60e3; // how often to look while it's open
const why = (e) => (/fetch failed|timeout|aborted/i.test(e.message) ? "Couldn't reach GitHub to look for a new version." : `Couldn't get the new version. (${e.message})`);
let app = null, next = null, busy = false, leaving = false;
const tell = (m) => { if (app && app.connected) app.send(m); };

// undo: how to put the version before this one back, if this one has only just arrived.
async function start(args, undo, back) {
  const c = fork(path.join(here, "app.mjs"), args, { env: { ...process.env, SHEET_APP: JSON.stringify({ ...(await about(root)), fresh: !!undo, back: back || 0 }) } });
  const mine = (await about(root)).v; let up = false; app = c;
  c.on("message", (m) => { if (m.do === "up") up = true; else if (m.do === "look") check(true); else if (m.do === "update") renew(); });
  c.on("exit", async (code) => {
    if (c.swapping) return;
    if (undo && !up && !leaving) { await undo(); log("The new version didn't start, so the old one is back."); return start(args, null, mine); }
    process.exit(code || 0);
  });
}
// Is there a newer one? The app shows what's new and a button.
async function check(asked) {
  if (busy) return;
  try { const n = await look(root); if (n && (!next || n.v !== next.v)) log(`Version ${n.v} is out. Press Update now in Raid Sheet to get it.`); next = n; tell({ newer: n && { v: n.v, note: n.note }, looked: asked ? "ok" : null }); } catch { if (asked) tell({ looked: "failed" }); }
}
// Pressed Update now. Everything is fetched and checked first, so the app is only away while the files are swapped.
async function renew() {
  if (busy) return; busy = true; tell({ getting: true });
  try {
    next = await look(root); if (!next) { tell({ getting: false, newer: null }); return; }
    const got = await take(root, next, log), was = app; was.swapping = true;
    let slow = null; const stopped = await new Promise((ok) => { was.once("exit", () => ok(true)); was.on("message", (m) => m.do === "wait" && ok(false)); was.send({ do: "stop" }); slow = setTimeout(() => was.kill(), 6000); });
    clearTimeout(slow);
    if (!stopped) { was.swapping = false; tell({ getting: false }); return; } // a raid has started: it can wait
    let undo = null; try { undo = await got.swap(); } catch (e) { log(why(e)); }
    next = null; await start(process.argv.slice(2).filter((a) => a !== "--open"), undo); // your tab is already open
  } catch (e) { log(why(e)); tell({ getting: false, failed: true }); } finally { busy = false; }
}

process.on("SIGINT", () => { leaving = true; }); // Ctrl+C reaches the app too, and this ends when it does
// Files can't be swapped under a copy that's already open.
const open = await fetch(`http://localhost:${Number(process.env.PORT) || 4173}/api/ping`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).then((r) => r.app === "raidsheet").catch(() => false);
let undo = null;
if (!open) try { const n = await look(root); if (n) undo = await (await take(root, n, log)).swap(); } catch (e) { log(`${why(e)} Opening the one you have.`); }
await start(process.argv.slice(2), undo);
if (!open) setInterval(check, EVERY).unref();

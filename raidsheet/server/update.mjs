// Keeps this copy up to date. It asks GitHub which version is newest. If that's newer than this one, it fetches the files that changed, checks each against its fingerprint, and swaps them in only once all of them are right.
// It touches the app's own files and nothing else: never my-data or the cache. Nothing about you is sent.
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const HOME = "Darkside32/raid-sheet"; // the project on GitHub, as "owner/name". Empty means this copy never looks.
const FROM = process.env.SHEET_SOURCE || (HOME && `https://raw.githubusercontent.com/${HOME}`);
const OURS = /^(README\.md|(public|server)(\/[\w-][\w.-]*)+)$/;
export const print = (b) => createHash("sha256").update(b).digest("hex");

async function get(url, ms) {
  const r = await fetch(url, { headers: { "user-agent": "RaidSheet/1.0" }, cache: "no-store", signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
// A version's list: its number, its date, what's new, and a fingerprint for every file.
function list(text) {
  const l = JSON.parse(text), files = Object.entries(l.files || {});
  if (!Number.isInteger(l.v) || l.v < 1 || !files.length || files.length > 600 || files.some(([n, h]) => !OURS.test(n) || n.includes("..") || !/^[0-9a-f]{64}$/.test(h))) throw new Error("the list of files isn't right");
  return { v: l.v, at: String(l.at || "").slice(0, 10), note: String(l.note || "").slice(0, 300), files: l.files };
}
const have = async (root) => { try { return list(await fs.readFile(path.join(root, "version.json"), "utf8")); } catch { return { v: 0, at: "", note: "", files: {} }; } };
const there = (f) => fs.access(f).then(() => true, () => false);
const ours = async (root) => !FROM || (await there(path.join(root, "..", ".git"))); // the copy new versions are made from

export async function about(root) { const { v, at, note } = await have(root); return { v, at, note }; }
// The newest version, if it's newer than this one. A version that wouldn't start here is skipped.
export async function look(root) {
  if (await ours(root)) return null;
  const raw = await get(`${FROM}/main/raidsheet/version.json`, 5000), next = { ...list(raw.toString("utf8")), raw };
  if (next.v <= (await have(root)).v || (await fs.readFile(path.join(root, ".update", "bad.txt"), "utf8").catch(() => "")) === String(next.v)) return null;
  return next;
}

// Fetches what changed and checks it. Nothing is replaced until swap() is called, so the app can stay open meanwhile.
export async function take(root, next, log) {
  const now = await have(root), desk = path.join(root, ".update"), fresh = path.join(desk, "new"), old = path.join(desk, "old");
  await fs.rm(fresh, { recursive: true, force: true }); await fs.mkdir(fresh, { recursive: true });
  const wanted = [];
  for (const [n, h] of Object.entries(next.files)) { const b = await fs.readFile(path.join(root, n)).catch(() => null); if (!b || print(b) !== h) wanted.push([n, h]); }
  log(`Getting version ${next.v}. ${wanted.length === 1 ? "1 file has" : `${wanted.length} files have`} changed.`);
  const queue = wanted.slice();
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let q; (q = queue.shift()); ) {
      const b = await get(`${FROM}/v${next.v}/raidsheet/${q[0]}`, 60000), f = path.join(fresh, q[0]);
      if (print(b) !== q[1]) throw new Error(`${q[0]} didn't arrive whole`);
      await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, b);
    }
  }));
  await fs.writeFile(path.join(fresh, "version.json"), next.raw);

  // Each old file is kept until the next update, so undo() can put it all back.
  async function swap() {
    const gone = Object.keys(now.files).filter((n) => !(n in next.files)), names = [...wanted.map(([n]) => n), ...gone, "version.json"], done = [];
    const undo = async () => {
      for (const n of done.reverse()) { const f = path.join(root, n), o = path.join(old, n); if (await there(o)) await fs.copyFile(o, f); else await fs.rm(f, { force: true }); }
      await fs.writeFile(path.join(desk, "bad.txt"), String(next.v)); // skip this version, and take the one after it
    };
    try {
      await fs.rm(old, { recursive: true, force: true });
      for (const n of names) { const f = path.join(root, n), o = path.join(old, n); if (await there(f)) { await fs.mkdir(path.dirname(o), { recursive: true }); await fs.copyFile(f, o); } }
      for (const n of names) { const f = path.join(root, n); done.push(n); if (gone.includes(n)) await fs.rm(f, { force: true }); else { await fs.mkdir(path.dirname(f), { recursive: true }); await fs.copyFile(path.join(fresh, n), f); } }
    } catch (e) { await undo(); throw e; }
    await fs.rm(fresh, { recursive: true, force: true });
    log(`Raid Sheet is now version ${next.v}.${next.note ? ` ${next.note}` : ""}`);
    return undo;
  }
  return { v: next.v, swap };
}

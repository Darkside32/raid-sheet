// Makes a new version for everyone's copy:  node release.mjs "What's new in a sentence"
// It writes the list of files each copy checks itself against. Then commit, tag it v<number> and push both.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { own, START } from "./raidsheet/server/pack.mjs";
import { print } from "./raidsheet/server/update.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), app = path.join(here, "raidsheet"), list = path.join(app, "version.json");
const was = JSON.parse(await fs.readFile(list, "utf8").catch(() => "{}")), files = await own(app), note = (process.argv[2] || "").trim();

// Nothing of yours may go out: your Windows name, an email address, a friend code or a folder of yours.
const me = os.userInfo().username, private_ = new RegExp(`\\b${me.replace(/[^\w]/g, "\\$&")}\\b|[\\w.+-]+@[\\w-]+\\.(com|net|org|co)\\b|raid-[A-Za-z0-9_-]{22}|[A-Z]:[\\\\/]+Users[\\\\/]`, "i");
const text = /\.(m?js|cjs|css|html|md|json|svg|webmanifest|txt)$/, odd = files.filter(([n, b]) => text.test(n) && !n.includes("/vendor/") && private_.test(b.toString("utf8"))).map(([n]) => n);
if (odd.length) { console.error(`Stopped: something private may be in ${odd.join(", ")}`); process.exit(1); }

const prints = Object.fromEntries(files.map(([n, b]) => [n, print(b)]));
if (JSON.stringify(prints) === JSON.stringify(was.files)) { console.log(`Nothing has changed since version ${was.v}.`); process.exit(0); }
const v = (was.v || 0) + 1;
await fs.writeFile(list, JSON.stringify({ v, at: new Date().toISOString().slice(0, 10), note, files: prints }, null, 1) + "\n");
await fs.writeFile(path.join(here, "Raid Sheet.cmd"), START);
console.log(`Version ${v}: ${files.length} files.`);

// Packs the app into a zip to give to a friend. Only the app's own files go in: never my-data or the picture cache.
import { promises as fs } from "node:fs";
import path from "node:path";
import * as zlib from "node:zlib";

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = zlib.crc32 || ((b) => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; });

async function walk(dir) {
  const out = [];
  for (const d of await fs.readdir(dir, { withFileTypes: true })) { const f = path.join(dir, d.name); if (d.isDirectory()) out.push(...(await walk(f))); else if (d.isFile() && !/^[._]/.test(d.name)) out.push(f); }
  return out;
}
export const START = `@echo off
title Raid Sheet
cd /d "%~dp0raidsheet"
set "NODE=node"
where node >nul 2>nul && goto run
if exist "%ProgramFiles%\\nodejs\\node.exe" set "NODE=%ProgramFiles%\\nodejs\\node.exe" & goto run
echo Raid Sheet needs Node.js, a free program from nodejs.org.
choice /m "Install it now"
if errorlevel 2 goto byhand
winget install --id OpenJS.NodeJS.LTS -e --source winget
if exist "%ProgramFiles%\\nodejs\\node.exe" set "NODE=%ProgramFiles%\\nodejs\\node.exe" & goto run
:byhand
echo.
echo Get Node.js from https://nodejs.org, install it, then open this again.
pause
exit /b 1
:run
echo Keep this window open while you play. Close it to stop Raid Sheet.
echo.
"%NODE%" server\\main.mjs --open
if errorlevel 1 pause
`.replace(/\n/g, "\r\n");

// The app's own files, by name.
export async function own(root) {
  const out = [["README.md", await fs.readFile(path.join(root, "README.md"))]];
  for (const d of ["public", "server"]) for (const f of await walk(path.join(root, d))) out.push([path.relative(root, f).split(path.sep).join("/"), await fs.readFile(f)]);
  return out;
}
export async function pack(root) {
  const files = [["Raid Sheet.cmd", Buffer.from(START)], ...(await own(root)).map(([n, b]) => ["raidsheet/" + n, b])], v = await fs.readFile(path.join(root, "version.json")).catch(() => null);
  if (v) files.push(["raidsheet/version.json", v]);
  const parts = [], index = [], day = new Date(), stamp = ((day.getHours() << 11) | (day.getMinutes() << 5) | (day.getSeconds() >> 1)) >>> 0, date = (((day.getFullYear() - 1980) << 9) | ((day.getMonth() + 1) << 5) | day.getDate()) >>> 0;
  let at = 0;
  for (const [name, raw] of files) {
    const n = Buffer.from("Raid Sheet/" + name), body = zlib.deflateRawSync(raw, { level: 9 }), h = Buffer.alloc(30), c = Buffer.alloc(46), sum = crc(raw);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(stamp, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(sum, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    parts.push(h, n, body); index.push(c, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

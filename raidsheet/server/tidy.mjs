// Clears a finished raid's screenshots, if you've switched that on. They go to the Recycle Bin, so you can still get one back.
// Only the ones that moved you on the map in that raid are touched. Any other picture in the folder is left alone.
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";

const SHELL = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const NAME = /^\d{4}-\d\d-\d\d\[\d\d-\d\d\][^\\/:*?"<>|]*\.png$/i; // how Tarkov names them
// A drive with no Recycle Bin would delete for good, so there the pictures stay.
const SCRIPT = `
$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName Microsoft.VisualBasic
$list = [Console]::In.ReadToEnd() | ConvertFrom-Json; $n = 0
foreach ($f in $list) {
  if ((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($f))).DriveType -ne 'Fixed') { continue }
  try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin', 'DoNothing'); $n++ } catch {}
}
"cleared $n"`;

export async function clearShots(dir, names) {
  if (process.platform !== "win32" || !dir) return 0;
  const files = [];
  for (const n of new Set(names)) {
    if (!NAME.test(n) || path.basename(n) !== n) continue;
    const f = path.join(dir, n), s = await fs.lstat(f).catch(() => null);
    if (s && s.isFile()) files.push(f);
  }
  if (!files.length) return 0;
  return new Promise((ok) => {
    const p = execFile(SHELL, ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], { windowsHide: true, timeout: 60e3 }, (err, out) => ok(Number((/cleared (\d+)/.exec(out) || [])[1]) || 0));
    p.stdin.on("error", () => {}); p.stdin.end(Buffer.from(JSON.stringify(files).replace(/[\u0080-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))));
  });
}

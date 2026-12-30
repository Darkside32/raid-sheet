// Reads the text in a picture you hand to the app, with the text reader built into Windows. The picture goes to a
// temporary file, is read on this PC and is deleted straight after. Nothing here looks for pictures by itself.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(); $t.Result }
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:SHEET_PICTURE)) ([Windows.Storage.StorageFile])
$stream = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$res = Wait-Op ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$stream.Dispose()
$words = New-Object System.Collections.ArrayList
foreach ($l in $res.Lines) { foreach ($w in $l.Words) { $b = $w.BoundingRect; [void]$words.Add(@([string]$w.Text, [int]$b.X, [int]$b.Y, [int]$b.Width, [int]$b.Height)) } }
ConvertTo-Json -Compress -Depth 4 @{ lines = @($res.Lines | ForEach-Object { [string]$_.Text }); words = @($words) }
`;
const SHELL = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const isPicture = (b) => (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8);

let last = Promise.resolve();
export function readText(buf) {
  if (process.platform !== "win32" || !isPicture(buf)) return Promise.resolve({ lines: [], words: [] });
  const run = async () => {
    const file = path.join(os.tmpdir(), `raidsheet-${randomBytes(8).toString("hex")}.${buf[0] === 0x89 ? "png" : "jpg"}`);
    try {
      await fs.writeFile(file, buf);
      const out = await new Promise((ok, no) => execFile(SHELL, ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], { env: { ...process.env, SHEET_PICTURE: file }, timeout: 20e3, windowsHide: true, maxBuffer: 4e6 }, (e, so) => (e ? no(e) : ok(so))));
      const { lines, words } = JSON.parse(out.trim() || "{}"); // each word comes with where it is: [text, x, y, wide, high]
      return { lines: [].concat(lines || []).filter((t) => typeof t === "string").slice(0, 400), words: [].concat(words || []).filter((w) => Array.isArray(w) && w.length === 5).slice(0, 3000) };
    } finally { fs.unlink(file).catch(() => {}); }
  };
  return (last = last.catch(() => {}).then(run));
}

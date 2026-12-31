// Quest, map and price data from tarkov.dev, one set per character type, kept on disk between runs.
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { isMainThread, Worker, workerData } from "node:worker_threads";
import { gzip as gz, gunzip as gun } from "node:zlib";
import { hotspots, pricer, stops } from "./loot.mjs";
const need = createRequire(import.meta.url), { normalize, nameItems } = need("./normalize.cjs"), { guns } = need("./guns.cjs"), { stash } = need("./stash.cjs"), { gear } = need("./gear.cjs"), { source } = need("./source.cjs");
const gzip = promisify(gz), gunzip = promisify(gun);

export const MODES = ["pvp-season", "regular", "pve"];
export const AGENT = { "user-agent": "RaidSheet/1.0" };
const API = "https://json.tarkov.dev/";
const ART = "https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json";
const HOURS = 6;
const SHAPE = 11; // goes up when the app needs something older saved data lacks

const get = async (url) => {
  const r = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(90e3) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.json();
};
// Images go through this server, so they load on every device and stay on disk once seen.
const local = (u) => u && u.replace("https://assets.tarkov.dev/", "/a/").replace("https://maps.tarkov.dev/", "/m/");

function artIndex(groups) {
  const art = {};
  for (const g of groups) {
    const i = g.maps.find((m) => m.projection === "interactive");
    if (!i) continue;
    art[g.normalizedName] = {
      transform: i.transform, rot: i.coordinateRotation || 0, bounds: i.bounds, svgBounds: i.svgBounds, svg: local(i.svgPath),
      base: i.svgLayer, height: i.heightRange, baseName: i.layerLabel, tiles: local(i.tilePath), tileSize: i.tileSize || 256,
      minZoom: i.minZoom, maxZoom: i.maxZoom, author: i.author,
      floors: (i.layers || []).map((l) => ({ n: l.name, svg: l.svgLayer, tiles: local(l.tilePath), ext: l.extents })),
      labels: (i.labels || []).map((l) => ({ t: l.text, p: l.position, r: l.rotation, s: l.size, lo: l.bottom, hi: l.top })),
    };
  }
  return art;
}

// What sort of container an item is usually searched for in: toolboxes, medical bags, computers or food crates.
const KINDS = { "building-materials": "tool", tools: "tool", medication: "med", "medical-supplies": "med", electronics: "tech", provisions: "food" };
function kind(data, id) {
  for (const c of (data.items[id] && data.items[id].handbookCategories) || []) { const k = KINDS[(data.handbookCategories[c] || {}).normalizedName]; if (k) return k; }
  return null;
}

export class GameData {
  constructor(dir) { this.dir = dir; this.packed = {}; this.db = {}; this.busy = {}; this.failed = {}; }
  file(mode, what = "game") { return path.join(this.dir, `${what}-${mode}.json.gz`); }
  extra(mode, what) { return fs.readFile(this.file(mode, what)); }

  async open(mode) {
    if (this.packed[mode]) return true;
    try { this.keep(mode, await fs.readFile(this.file(mode))); await this.unpack(mode); return true; } catch { return false; }
  }
  keep(mode, buf) { this.packed[mode] = buf; delete this.db[mode]; }
  async unpack(mode) {
    if (!this.db[mode]) {
      const d = JSON.parse(await gunzip(this.packed[mode]));
      this.db[mode] = { shape: d.shape, stamp: d.stamp, quest: Object.fromEntries(d.quests.map((q) => [q.id, { n: q.n, lv: q.lv, req: q.req, obj: q.obj.map((o) => o.id) }])) };
    }
    return this.db[mode];
  }
  stale(mode) { return !this.db[mode] || this.db[mode].shape !== SHAPE || Date.now() - new Date(this.db[mode].stamp) > HOURS * 36e5; }

  update(mode) {
    return (this.busy[mode] = this.busy[mode] || this.fresh(mode).then(() => { this.failed[mode] = false; }, (e) => { this.failed[mode] = true; throw e; }).finally(() => { delete this.busy[mode]; }));
  }
  // Working through the new data takes a few seconds, so another thread does it and the app keeps answering meanwhile.
  async fresh(mode) {
    await new Promise((ok, no) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { refresh: mode, dir: this.dir } });
      w.on("error", no).on("exit", (code) => (code ? no(new Error("The data refresh stopped early")) : ok()));
    });
    this.keep(mode, await fs.readFile(this.file(mode)));
    await this.unpack(mode);
  }
  async pull(mode) {
    const names = ["tasks", "tasks_en", "maps", "maps_en", "traders", "traders_en", "items", "items_en", "hideout", "hideout_en", "barters", "crafts"];
    const [groups, ...raw] = await Promise.all([get(ART), ...names.map((n) => get(`${API}${mode}/${n}`))]);
    const [tasks, tasksEn, maps, mapsEn, traders, tradersEn, items, itemsEn, hideout, hideoutEn, barters, crafts] = raw;
    const art = artIndex(groups), price = pricer(items.data.items);
    const d = normalize({ tasks, tasksEn, maps, mapsEn, traders, tradersEn, hideout, hideoutEn, art, price, hotspots, stops, mode, stamp: new Date().toISOString() });
    if (d.quests.length < 100 || d.maps.length < 5) throw new Error("tarkov.dev sent something unexpected");
    d.items = nameItems(d.itemIds, itemsEn, {}, price); delete d.itemIds;
    for (const id in d.items) { const k = kind(items.data, id); if (k) d.items[id][3] = k; }
    d.shape = SHAPE;
    d.hideout.forEach((s) => { s.img = local(s.img); });
    d.maps.forEach((m) => [...m.bosses, ...((m.un && m.un.areas) || []).flatMap((a) => a.who)].forEach((b) => { b.img = local(b.img); }));
    d.art = art;
    const buf = await gzip(JSON.stringify(d), { level: 7 });
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(mode, "guns"), await gzip(JSON.stringify({ stamp: d.stamp, ...guns({ items, itemsEn, traders, barters }, price) }), { level: 7 }));
    await fs.writeFile(this.file(mode, "source"), await gzip(JSON.stringify({ stamp: d.stamp, ...source({ items, itemsEn, traders, barters, crafts }) }), { level: 7 }));
    await fs.writeFile(this.file(mode, "stash"), await gzip(JSON.stringify({ stamp: d.stamp, ...stash({ items, itemsEn, traders }) }), { level: 7 }));
    await fs.writeFile(this.file(mode, "gear"), await gzip(JSON.stringify({ stamp: d.stamp, ...gear({ items, itemsEn, traders, barters }, price) }), { level: 7 }));
    await fs.writeFile(this.file(mode), buf);
  }
}
if (!isMainThread && workerData && workerData.refresh) await new GameData(workerData.dir).pull(workerData.refresh);

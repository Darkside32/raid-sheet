/* Season 2, UNTAR Control: where the UN stands and which exits it runs. What the exits ask for is in exits.cjs.
   Squads and their spawn points come from tarkov.dev, the named places from player guides (see the README). */
"use strict";
const { CHANGED } = require("./exits.cjs");

const EURO = "569668774bdc2da2298b4568";
const KIND = { untarSecurity: "guards", untarSniper: "snipers", untarPatrolman: "patrol", untarQRF: "squad" };
const RANK = ["guards", "snipers", "patrol", "squad"];

// The game's own zone names mean little on a map, so say what they're next to.
const PLACE = {
  ZoneCrossRoad: "By Dorms", ZoneCustoms: "Big Red", ZoneDormitory: "Dorms", ZoneScavBase: "Fortress", ZoneWade: "Warehouse 17",
  ZoneClearVill: "Scav Town", ZoneBigRocks: "The mountain", ZoneRedHouse: "Old Railway Depot", ZoneRoad: "Military Camp",
  Zone_Bridge: "The bridge by the convenience store", Zone_TreatmentBeach: "Plant 1", Zone_Containers: "Train Yard",
  Zone_LongRoad: "Main road by Dead Tree", Zone_DestroyedHouse: "Destroyed house in the south", Zone_Village: "Hillside cottages",
  ZoneBusStation: "Bus Stop", ZoneMeteoStation: "Weather Station", ZoneSanatorium1: "Resort, west wing", ZoneSanatorium2: "Resort, east wing",
  ZonePowerStation: "Power Station", ZonePassClose: "Road to the UN Checkpoint", ZoneTunnel: "Tunnel side of the coast",
  ZoneIDEAPark: "Parking garage under IDEA", ZoneBearCamp: "By Path to River", ZoneCenter: "Middle of the mall", ZoneTrucks: "Trucks by the ramps",
  ZoneFactory: "Abandoned factory", ZoneSW00: "School and Zmejskij Alley", ZoneHotel_2: "Pinewood Hotel", ZoneConcordia_1: "Concordia", ZoneCard1: "Cardinal Bank",
  ZoneSandbox: "Anywhere",
};

// Places players have found. Positions are read off guides, so they're good to a few dozen metres.
const FOUND = {
  customs: [
    { n: "UN observation post", p: [488, 6, 74], d: "Dark metal shack with a snowman outside, on the wooded hill above new gas station.", q: "Lay the Cable", o: "Stash an electronics or energy item on the floor beside the tall cabinet." },
    { n: "UN Checkpoint cabin", p: [-300, 2, -79], d: "Metal cabin on the left as you walk into the checkpoint.", q: "Lay the Cable", o: "Stash an electronics or energy item at the filing cabinets." },
  ],
  interchange: [
    { n: "UN camp", p: [-292, 22, 244], d: "Long green tent behind sandbags, on the road south of the mall.", q: "Lay the Cable", o: "Stash an electronics or energy item at the white tables behind the tent." },
    { n: "UN trucks", p: [276, 23, 424], d: "A covered UN truck and an open Ural, under the overpass at the Customs transit.", q: "Lay the Cable", o: "Stash an electronics or energy item at the tables beside the open truck." },
  ],
  woods: [{ n: "Lost UN convoy", at: "Scav Bunker", d: "Two white UN cars by the scav bunker with the red radio tower.", q: "Rerouting…", o: "Search the ground, seats and boots for the reports, then get out with them." }],
};

const r1 = (n) => Math.round(n * 10) / 10;
const mid = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const away = (p, x, z) => Math.hypot(p.x - x, p.z - z);

// The outline around a group's spawn points, with some room to walk. A few points sit right across the map; those are left out.
function outline(all) {
  const x = mid(all.map((p) => p.x)), z = mid(all.map((p) => p.z));
  const reach = Math.max(60, 2.2 * mid(all.map((p) => away(p, x, z))));
  const kept = all.filter((p) => away(p, x, z) <= reach), pts = [];
  for (const p of kept) for (let i = 0; i < 16; i++) pts.push([p.x + 20 * Math.cos((i * Math.PI) / 8), p.z + 20 * Math.sin((i * Math.PI) / 8)]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const best = kept.reduce((a, b) => (away(a, x, z) <= away(b, x, z) ? a : b));
  return { o: half(pts).concat(half(pts.slice().reverse())).map((p) => p.map(r1)), p: [r1(best.x), r1(best.y), r1(best.z)] };
}

/* maps: the app's sheets. rows: [raw map, sheet slug, variant label or undefined]. text: translated names. */
function addSeason(maps, rows, mobs, text) {
  for (const [raw, slug, only] of rows) {
    const m = maps[slug];
    for (const b of raw.bosses) {
      const k = KIND[b.mob];
      if (!k) continue;
      m.un = m.un || { areas: [], found: [] };
      const extra = (pick) => (b.escorts || []).reduce((s, x) => s + pick(...x.amount.map((a) => a.count)), 0);
      for (const l of b.spawnLocations) {
        if (!l.positions || !l.positions.length) continue;
        let a = m.un.areas.find((x) => x.z === l.name);
        if (!a) {
          // Spread over the whole map is not an area worth drawing.
          const n = PLACE[l.name] || text[l.name] || l.name;
          m.un.areas.push(a = { z: l.name, n, who: [], only, ...(n === "Anywhere" ? {} : outline(l.positions)) });
        }
        const have = a.who.find((w) => w.k === k);
        if (have) { have.x++; continue; }
        a.who.push({ k, x: 1, c: r1(b.spawnChance * (l.chance ?? 1) * 100) / 100, size: [1 + extra(Math.min), 1 + extra(Math.max)], img: mobs[b.mob] && mobs[b.mob].imagePortraitLink });
      }
    }
    for (const e of raw.extracts) {
      const mine = e.transferItem && m.extracts.find((x) => x.k === e.name || x.k2 === e.name);
      if (mine && e.transferItem.item === EURO) mine.eur = e.transferItem.count;
    }
  }
  for (const [slug, m] of Object.entries(maps)) {
    if (!m.un && !CHANGED.includes(slug)) continue;
    m.un = m.un || { areas: [], found: [] };
    m.un.areas.forEach((a) => { delete a.z; a.who.sort((x, y) => RANK.indexOf(x.k) - RANK.indexOf(y.k)); });
    m.un.areas.sort((a, b) => RANK.indexOf(a.who[0].k) - RANK.indexOf(b.who[0].k));
    for (const e of m.extracts) {
      if (/_UN$/.test(e.k) || /_UN$/.test(e.k2 || "")) e.n = text[/_UN$/.test(e.k) ? e.k : e.k2] || e.n;
      if (/^UN /.test(e.n) && e.f !== "scav") e.un = 1;
    }
    for (const f of FOUND[slug] || []) {
      const { at, ...rest } = f;
      const spot = f.p ? null : m.extracts.find((e) => e.n === at) || m.transits.find((t) => t.to === at);
      if (f.p || spot) m.un.found.push({ ...rest, p: f.p || spot.p });
    }
  }
}

module.exports = { addSeason, isUn: (mob) => !!KIND[mob] };

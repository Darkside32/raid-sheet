/* Turns the raw json.tarkov.dev responses into the compact shape the app uses. */
(function () {
  "use strict";
  const { addSeason, isUn } = require("./season.cjs"), { addExits } = require("./exits.cjs");

  // Variants of one place share a sheet. The label says which variant a thing is limited to.
  const VARIANTS = {
    "ground-zero-21": ["ground-zero", "Level 21+ raids"],
    "night-factory": ["factory", "Night raids"],
    "the-lab-dark": ["the-lab", "Dark raids"],
  };
  const BASE_LABEL = { "ground-zero": "Raids up to level 20", factory: "Day raids", "the-lab": "Normal raids" };
  const SKIP = new Set(["ground-zero-tutorial"]);
  const ORDER = [
    "ground-zero", "factory", "customs", "woods", "interchange", "shoreline", "reserve",
    "lighthouse", "streets-of-tarkov", "the-lab", "the-labyrinth", "terminal", "icebreaker", "end-of-the-line",
  ];
  const NOT_A_THREAT = new Set(["gifter"]);
  const MONEY = new Set(["5449016a4bdc2d6f028b456f", "5696686a4bdc2da3298b456a", "569668774bdc2da2298b4568"]);
  const setKey = (a) => (a || []).slice().sort().join();

  const r1 = (n) => Math.round(n * 10) / 10;
  const xyz = (p) => [r1(p.x), r1(p.y), r1(p.z)];
  const ring = (o) => (o && o.length > 2 ? o.map((p) => [r1(p.x), r1(p.z)]) : undefined);
  const near = (a, b, d) => Math.hypot(a[0] - b[0], a[2] - b[2]) < d && Math.abs(a[1] - b[1]) < 4;

  function pushUnique(list, p, d) {
    if (!list.some((q) => near(p, q, d))) list.push(p);
  }

  // Spawn points sit in tight groups of five to ten. One marker per group is what a player needs.
  function clusterSpawns(points, radius) {
    const groups = [];
    for (const p of points) {
      const g = groups.find((g) => Math.hypot(g.c[0] - p[0], g.c[2] - p[2]) < radius);
      if (g) {
        g.pts.push(p);
        g.c = [0, 1, 2].map((i) => g.pts.reduce((s, q) => s + q[i], 0) / g.pts.length);
      } else groups.push({ pts: [p], c: p.slice() });
    }
    return groups.map((g) => {
      // Use the real point nearest the middle, so the marker never lands inside a wall.
      const best = g.pts.reduce((a, b) =>
        Math.hypot(a[0] - g.c[0], a[2] - g.c[2]) <= Math.hypot(b[0] - g.c[0], b[2] - g.c[2]) ? a : b);
      return best.map(r1);
    });
  }

  function normalize(raw) {
    const T = raw.tasks.data, Ten = raw.tasksEn.data;
    const Mraw = raw.maps.data, Men = raw.mapsEn.data;
    const Tr = raw.traders.data.traders || raw.traders.data, TrEn = raw.tradersEn.data;
    const usedItems = new Set();
    const season = raw.mode === "pvp-season";
    const slugOf = {};   // raw map id -> sheet slug
    const variantOf = {};
    const maps = {};

    for (const m of Object.values(Mraw.maps)) {
      if (SKIP.has(m.normalizedName)) continue;
      const v = VARIANTS[m.normalizedName];
      slugOf[m.id] = v ? v[0] : m.normalizedName;
      variantOf[m.id] = v ? v[1] : BASE_LABEL[m.normalizedName];
    }

    // --- which items do quests need found? Used to keep only useful loose-loot spots.
    const wanted = new Set();
    for (const t of Object.values(T.tasks)) {
      for (const o of t.objectives) {
        if (["findItem", "giveItem", "plantItem", "sellItem"].includes(o.type) && o.items && o.items.length <= 8) {
          o.items.forEach((i) => wanted.add(i));
        }
      }
    }
    const stations = raw.hideout ? Object.values(raw.hideout.data) : [];
    for (const s of stations) for (const l of s.levels) for (const r of l.itemRequirements) if (!MONEY.has(r.item)) wanted.add(r.item);

    // --- maps
    const rawMaps = Object.values(Mraw.maps).filter((m) => slugOf[m.id]);
    rawMaps.sort((a, b) => (VARIANTS[a.normalizedName] ? 1 : 0) - (VARIANTS[b.normalizedName] ? 1 : 0));
    const tidyName = (s) => s.replace(/^boss([A-Z])/, "$1").replace(/ Guard$/, " guards").replace(/^untarQRF$/, "UNTAR squad").replace(/^untarPatrolman$/, "UNTAR patrol").replace(/^untar(\w)/, "UNTAR $1");

    for (const m of rawMaps) {
      const slug = slugOf[m.id];
      const first = !maps[slug];
      const out = maps[slug] || (maps[slug] = {
        slug, name: (Men[m.name] || m.normalizedName), minutes: m.raidDuration, players: m.players,
        cardinal: m.coordinateToCardinalRotation || 0, wiki: m.wiki, minLevel: m.minPlayerLevel || 0,
        extracts: [], transits: [], pmc: [], scav: [], start: [], sniper: [], bosses: [], locks: [], hazards: [],
        switches: [], guns: [], btr: [], boxes: {}, loose: { p: [], i: {} }, access: [],
      });
      const only = variantOf[m.id];

      for (const e of m.extracts) {
        const name = Men[e.name] || e.name, p = xyz(e.position);
        // Variant maps often omit the faction, so match those on name alone.
        const same = out.extracts.filter((x) => x.n === name && (!e.faction || x.f === e.faction));
        if (same.length) { same.forEach((x) => delete x.only); continue; }
        // "UN Dorms V-Ex" and "Dorms V-Ex" are one car in one place.
        const twin = out.extracts.find((x) => x.f === e.faction && near(x.p, p, 2));
        if (twin) { if (name.length < twin.n.length) { twin.n = name; twin.k2 = twin.k; twin.k = e.name; } else twin.k2 = e.name; continue; }
        out.extracts.push({ n: name, k: e.name, f: e.faction || "shared", p, o: ring(e.outline), only });
      }
      for (const t of m.transits) {
        const to = slugOf[t.map];
        if (!to || out.transits.some((x) => x.to === to)) continue;
        out.transits.push({ to, n: Men[t.description] || t.description, p: xyz(t.position) });
      }
      const pmc = [];
      for (const s of m.spawns) {
        const c = s.categories, p = xyz(s.position);
        if (c.some((x) => /season/.test(x))) continue;
        if (c.includes("sniper")) pushUnique(out.sniper, p, 3);
        else if (c.includes("player") && (s.sides.includes("pmc") || s.sides.includes("all"))) pmc.push(p);
        else if (s.sides.includes("scav") && c.includes("bot")) pushUnique(out.scav, p, 3);
        if (s.sides.includes("scav") && (c.includes("player") || c.includes("all"))) pushUnique(out.start, p, 3); // where you can start as a Scav
      }
      out._pmc = (out._pmc || []).concat(pmc);

      for (const b of m.bosses) {
        if (NOT_A_THREAT.has(b.mob) || (season && isUn(b.mob))) continue;
        const mob = Mraw.mobs[b.mob];
        const n = tidyName((mob && Men[mob.name]) || b.mob);
        let entry = out.bosses.find((x) => x.n === n);
        if (!entry) {
          entry = { n, c: 0, groups: 0, spots: [], only: first ? undefined : only, img: mob && mob.imagePortraitLink };
          out.bosses.push(entry);
        }
        entry._seen = true;
        // Odds can differ between variants of a map (Tagilla is likelier at night), so keep both.
        if (first || entry.only) entry.c = Math.max(entry.c, b.spawnChance);
        else entry.alt = [only, Math.max(entry.alt ? entry.alt[1] : 0, b.spawnChance)];
        if (first || entry.only) entry.groups++;
        const esc = (b.escorts || []).flatMap((x) => x.amount.map((a) => a.count));
        if (esc.length) {
          const lo = (b.escorts || []).reduce((s, x) => s + Math.min(...x.amount.map((a) => a.count)), 0);
          const hi = (b.escorts || []).reduce((s, x) => s + Math.max(...x.amount.map((a) => a.count)), 0);
          entry.g = [Math.min(entry.g ? entry.g[0] : lo, lo), Math.max(entry.g ? entry.g[1] : hi, hi)];
        }
        if (b.spawnTime > 0) entry.late = Math.min(entry.late || Infinity, Math.round(b.spawnTime / 60));
        if (b.spawnTime <= 0 && !b.spawnTrigger) entry.start = 1;
        if (b.spawnTrigger) entry.trig = 1;
        for (const l of b.spawnLocations) {
          if (!l.positions || !l.positions.length) continue;
          const c = [0, 1, 2].map((i) => l.positions.reduce((s, p) => s + [p.x, p.y, p.z][i], 0) / l.positions.length);
          const pts = l.positions.map(xyz);
          const p = pts.reduce((a, q) => Math.hypot(a[0] - c[0], a[2] - c[2]) <= Math.hypot(q[0] - c[0], q[2] - c[2]) ? a : q);
          const label = Men[l.name] || l.name;
          if (!entry.spots.some((s) => s.n === label || near(s.p, p, 12))) entry.spots.push({ n: label, p, c: l.chance });
        }
      }
      for (const l of m.locks) {
        if (!l.key) continue;
        const p = xyz(l.position);
        if (out.locks.some((x) => x.k === l.key && near(x.p, p, 2))) continue;
        usedItems.add(l.key);
        out.locks.push({ k: l.key, p, w: l.needsPower ? 1 : undefined });
      }
      for (const h of m.hazards) {
        const p = xyz(h.position);
        if (out.hazards.some((x) => near(x.p, p, 2))) continue;
        out.hazards.push({ t: h.hazardType, p, o: ring(h.outline) });
      }
      for (const s of m.switches) {
        const p = xyz(s.position);
        if (!out.switches.some((x) => near(x.p, p, 1))) out.switches.push({ n: Men[s.name] || "Switch", p });
      }
      for (const g of m.stationaryWeapons) {
        const w = Mraw.stationaryWeapons[g.stationaryWeapon], p = xyz(g.position);
        if (!out.guns.some((x) => near(x.p, p, 2))) out.guns.push({ n: (w && Men[w.shortName]) || "Mounted gun", p });
      }
      for (const b of m.btrStops) {
        const p = [r1(b.x ?? b.position?.x), r1(b.y ?? b.position?.y), r1(b.z ?? b.position?.z)];
        if (p.every(Number.isFinite)) out.btr.push({ n: Men[b.name] || "BTR stop", p });
      }
      if (first) {
        for (const c of m.lootContainers) {
          const def = Mraw.lootContainers[c.lootContainer];
          const n = (def && Men[def.name]) || "Container";
          (out.boxes[n] = out.boxes[n] || []).push(xyz(c.position));
        }
        for (const l of m.lootLoose) {
          const hits = [...new Set(l.items.filter((i) => wanted.has(i)))];
          if (!hits.length) continue;
          const idx = out.loose.p.push(xyz(l.position)) - 1;
          for (const i of hits) (out.loose.i[i] = out.loose.i[i] || []).push(idx);
        }
      }
      for (const k of m.accessKeys || []) {
        const id = k.id || k;
        usedItems.add(id);
        if (!out.access.includes(id)) out.access.push(id);
      }
    }
    for (const m of Object.values(maps)) {
      const xs = m._pmc.map((p) => p[0]), zs = m._pmc.map((p) => p[2]);
      const span = m._pmc.length ? Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) : 0;
      m.pmc = clusterSpawns(m._pmc, Math.max(7, Math.min(32, span / 28)));
      delete m._pmc;
      m.bosses.forEach((b) => { delete b._seen; if (b.start) delete b.late; if (b.alt && b.alt[1] === b.c) delete b.alt; });
      m.bosses.sort((a, b) => b.c - a.c);
      // A variant label only means something when the other variant lacks the thing.
      const variants = rawMaps.filter((r) => VARIANTS[r.normalizedName] && slugOf[r.id] === m.slug);
      if (!variants.some((r) => r.extracts.length)) m.extracts.forEach((e) => delete e.only);
    }
    const rows = rawMaps.map((m) => [m, slugOf[m.id], VARIANTS[m.normalizedName] && variantOf[m.id]]);
    addExits(maps, rows, season, (i) => usedItems.add(i));
    if (season) addSeason(maps, rows, Mraw.mobs, Men);

    // --- quests
    const quests = [];
    for (const t of Object.values(T.tasks)) {
      if (raw.mode === "regular" && t.gameMode && t.gameMode.length && !t.gameMode.includes("regular")) continue;
      // Which steps use up an item you have to hold on to. "Find X" followed by "hand over X" is one item, not two.
      const used = new Set(t.objectives.flatMap((o) => (["giveItem", "plantItem"].includes(o.type) ? [setKey(o.items)] : [])
        .concat((o.requiredKeys || []).map((g) => setKey((Array.isArray(g) ? g : [g]).map((x) => x.id || x))))));
      const keeps = (o) => {
        const all = o.items || [];
        if (o.markerItem) return true;
        if (!all.length || all.some((i) => MONEY.has(i))) return false;
        return ["giveItem", "plantItem"].includes(o.type) || (o.type === "findItem" && !used.has(setKey(all))) || (o.type === "sellItem" && all.length <= 12);
      };
      const obj = t.objectives.map((o) => {
        const pts = {};
        const add = (rawMap, p, outline) => {
          const slug = slugOf[rawMap];
          if (!slug) return;
          const list = (pts[slug] = pts[slug] || []);
          const at = xyz(p);
          if (!list.some((q) => near(q.p, at, 1.5))) list.push({ p: at, o: ring(outline) });
        };
        (o.zones || []).forEach((z) => z.position && add(z.map, z.position, z.outline));
        (o.possibleLocations || []).forEach((l) => l.positions.forEach((p) => add(l.map, p)));
        const oMaps = [...new Set((o.maps || []).map((m) => slugOf[m]).filter(Boolean))];
        let exit;
        if (o.exitName) {
          for (const m of Object.values(maps)) {
            const e = m.extracts.find((x) => { const k = o.exitName.trim(); return x.k === k || x.k2 === k || x.k === k + "_UN"; }); // one name has a stray space
            if (e && (!oMaps.length || oMaps.includes(m.slug))) {
              (pts[m.slug] = pts[m.slug] || []).push({ p: e.p, o: e.o });
              exit = e.n;
            }
          }
          exit = exit || Ten[o.exitName] || o.exitName;
        }
        const items = (o.items || []).slice(0, 12);
        const keep = keeps(o), every = keep && (o.items || []).length > 12 ? o.items : undefined;
        items.concat(every || []).forEach((i) => usedItems.add(i));
        if (o.markerItem) usedItems.add(o.markerItem);
        const keys = (o.requiredKeys || []).map((g) => (Array.isArray(g) ? g : [g]).map((x) => x.id || x)).filter((g) => g.length);
        keys.forEach((g) => g.forEach((i) => usedItems.add(i)));
        const q = o.questItem && T.questItems[o.questItem.id || o.questItem];
        return {
          id: o.id, d: Ten[o.description] || o.type, t: o.type, opt: o.optional ? 1 : undefined,
          c: o.count > 1 ? o.count : undefined, maps: [...new Set(oMaps.concat(Object.keys(pts)))],
          pts: Object.keys(pts).length ? pts : undefined,
          items: items.length ? items : undefined, many: (o.items || []).length > 12 ? o.items.length : undefined,
          keep: keep ? 1 : undefined, every, fir: o.foundInRaid ? 1 : undefined, mark: o.markerItem || undefined,
          qi: q ? Ten[q.name] : undefined, exit, k: keys.length ? keys : undefined, // each entry of k is a set of keys, any one of which works
        };
      });

      const req = t.taskRequirements.map((r) => [r.task.id || r.task, r.status]);
      const ll = t.traderRequirements.filter((r) => r.requirementType === "level").map((r) => [r.trader, r.value]);
      const rep = t.traderRequirements.filter((r) => r.requirementType === "reputation").map((r) => [r.trader, r.compareMethod, r.value]);
      const gate = (t.otherRequirements || []).filter((r) => r.type === "globalVariable").reduce((a, r) => Math.max(a, r.value), 0);
      const home = slugOf[t.map], fr = t.finishRewards || {};
      const pay = (fr.items || []).map((i) => [i.item, i.count]).slice(0, 8);
      const opens = (fr.offerUnlock || []).map((o) => o.item).filter(Boolean).slice(0, 6);
      pay.forEach((x) => usedItems.add(x[0])); opens.forEach((x) => usedItems.add(x));
      const rep2 = (fr.traderStanding || []).filter((x) => x.standing).map((x) => [x.trader, x.standing]);
      quests.push({
        id: t.id, n: Ten[t.name] || t.normalizedName, t: t.trader, lv: t.minPlayerLevel || 0,
        f: t.factionName === "Any" ? undefined : t.factionName, w: t.wikiLink, xp: t.experience || undefined,
        kappa: t.kappaRequired ? 1 : undefined, lk: t.lightkeeperRequired ? 1 : undefined,
        req: req.length ? req : undefined, ll: ll.length ? ll : undefined, rep: rep.length ? rep : undefined,
        pay: pay.length ? pay : undefined, opens: opens.length ? opens : undefined, st: rep2.length ? rep2 : undefined,
        gate: gate || undefined, prestige: t.requiredPrestige ? 1 : undefined,
        maps: [...new Set((home ? [home] : []).concat(obj.flatMap((o) => o.maps)))],
        obj,
      });
    }
    const known = new Set(quests.map((q) => q.id));
    quests.forEach((q) => { if (q.req) { q.req = q.req.filter((r) => known.has(r[0])); if (!q.req.length) delete q.req; } });
    quests.sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));

    const traders = {};
    for (const t of Object.values(Tr)) traders[t.id] = TrEn[t.name] || t.normalizedName;

    const list = Object.values(maps).sort((a, b) => {
      const i = ORDER.indexOf(a.slug), j = ORDER.indexOf(b.slug);
      return (i < 0 ? 99 : i) - (j < 0 ? 99 : j);
    });
    const hot = {};
    for (const m of rawMaps) {
      const slug = slugOf[m.id];
      if (hot[slug] || !raw.price) continue;
      const box = (id) => { const d = Mraw.lootContainers[id] || {}; return { slug: d.normalizedName, name: Men[d.name] || "Container" }; };
      hot[slug] = raw.hotspots(maps[slug], m, raw.art[slug], box, raw.price);
      if (hot[slug]) hot[slug].run = raw.stops(maps[slug], m, raw.art[slug], box, raw.price, wanted);
      if (hot[slug]) hot[slug].spots.forEach((s) => { s.finds.forEach((i) => usedItems.add(i)); });
    }
    const goons = (Mraw.goonReports || []).map((g) => ({ map: slugOf[g.map], t: +g.timestamp })).filter((g) => g.map).sort((a, b) => b.t - a.t)[0];
    const loose = new Set(list.flatMap((m) => Object.keys(m.loose.i)));
    loose.forEach((i) => usedItems.add(i));

    // --- hideout: what each level still takes
    const hideout = stations.map((s) => ({
      id: s.id, n: (raw.hideoutEn && raw.hideoutEn.data[s.name]) || s.normalizedName, img: s.imageLink,
      levels: s.levels.map((l) => {
        const things = l.itemRequirements.filter((r) => !MONEY.has(r.item)), cash = l.itemRequirements.filter((r) => MONEY.has(r.item));
        things.forEach((r) => usedItems.add(r.item));
        return {
          l: l.level, it: things.map((r) => [r.item, r.count, r.attributes && r.attributes.foundInRaid ? 1 : 0]), cash: cash.length ? cash.map((r) => [r.item, r.count]) : undefined,
          st: l.stationLevelRequirements.map((r) => [r.station, r.level]).filter((r) => r[0] !== s.id),
          tr: l.traderRequirements.map((r) => [r.trader, r.value ?? r.level]), sk: l.skillRequirements.map((r) => [r.skill, r.level]),
        };
      }),
    })).filter((s) => s.levels.length).sort((a, b) => a.n.localeCompare(b.n));

    return { stamp: raw.stamp, mode: raw.mode, traders, maps: list, quests, hideout, hot, goons, itemIds: [...usedItems] };
  }

  function nameItems(ids, itemsEn, into, price) {
    const E = itemsEn.data;
    for (const id of ids) {
      const n = E[id + " Name"], s = E[id + " ShortName"];
      if (n) into[id] = [n, s || n, price ? price(id) : 0];
    }
    return into;
  }

  module.exports = { normalize, nameItems };
})();

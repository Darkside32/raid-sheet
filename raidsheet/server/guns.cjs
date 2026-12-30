/* Every gun, the parts that fit it, what each part does and who sells it. Kept apart from the quest data
   because it's only needed once the Guns tab is opened. */
"use strict";

const MAIN = ["prapor", "therapist", "skier", "peacekeeper", "mechanic", "ragman", "jaeger"]; // Ref only takes GP coins
const SIGN = { RUB: "₽", EUR: "€", USD: "$" };
const IRON = /\b(front|rear) sight\b|carry handle|sight mount/i;
const BUILT_IN = /^M16A\w* .*upper receiver/i; // uppers with the rear sight cast into the handle

function guns(raw, price) {
  const items = raw.items.data.items, text = raw.itemsEn.data, list = Array.isArray(items) ? items : Object.values(items);
  const byId = Object.fromEntries(list.map((i) => [i.id, i]));
  const cats = raw.items.data.itemCategories, cat = (id) => { const c = cats[id] || (Array.isArray(cats) && cats.find((x) => x.id === id)); return c ? String(c.normalizedName || text[c.name] || "") : ""; };
  const tr = raw.traders.data.traders || raw.traders.data;
  const traders = MAIN.map((n) => Object.values(tr).find((t) => t.normalizedName === n)).filter(Boolean);
  const seat = new Map(traders.map((t, i) => [t.id, i]));
  const trades = {};
  for (const b of Object.values(raw.barters.data)) if (seat.has(b.trader)) (trades[b.offeredItem.item] = trades[b.offeredItem.item] || []).push(b);

  const parts = [], at = new Map(), filters = [], filterAt = new Map(), slotAt = new Map();
  const slotNo = (id) => { if (!slotAt.has(id)) slotAt.set(id, slotAt.size); return slotAt.get(id); };
  const name = (i) => text[i.name] || i.normalizedName, short = (i) => text[i.shortName] || name(i);
  const offers = (i) => (i.buyFromTrader || []).filter((o) => seat.has(o.trader))
    .map((o) => [seat.get(o.trader), Math.round(o.priceRUB), o.currency === "RUB" ? `${o.price.toLocaleString("en-GB")} ₽` : (SIGN[o.currency] || "") + o.price.toLocaleString("en-GB"), o.minTraderLevel, o.taskUnlock || 0]).sort((a, b) => a[1] - b[1]);
  const swaps = (i) => (trades[i.id] || []).map((b) => [seat.get(b.trader), Math.round(b.requiredItems.reduce((s, r) => s + (price(r.item) || (byId[r.item] || {}).basePrice || 0) * r.count, 0)),
    b.requiredItems.map((r) => `${Math.ceil(r.count)} × ${byId[r.item] ? name(byId[r.item]) : "item"}`).join(" + "), b.minTraderLevel, b.taskUnlock || 0]);

  function part(id) {
    if (at.has(id)) return at.get(id);
    const i = byId[id];
    if (!i || !i.properties) return -1;
    const n = parts.length, p = i.properties, full = name(i);
    at.set(id, n);
    const o = { id, n: full, s: short(i), e: p.ergonomics || 0, r: p.propertiesType === "ItemPropertiesWeapon" ? 0 : p.recoilModifier || 0 };
    parts.push(o);
    const off = offers(i), sw = swaps(i);
    if (off.length) o.o = off;
    if (sw.length) o.b = sw;
    const kinds = (i.categories || []).map(cat).join(" ");
    if (IRON.test(full) || BUILT_IN.test(full) || /iron-?sight/i.test(kinds)) o.iron = 1;
    else if (p.propertiesType === "ItemPropertiesScope") {
      const z = p.zoomLevels.flat();
      o.z = [Math.min(...z), Math.max(...z)]; o.dots = Math.max(...p.zoomLevels.map((x) => x.length));
      if (/night|thermal/i.test(kinds + " " + full)) o.night = 1;
    }
    if (p.capacity) o.cap = p.capacity;
    if (i.conflictingItems && i.conflictingItems.length) o._x = i.conflictingItems;
    if (i.conflictingSlotIds && i.conflictingSlotIds.length) o.xs = i.conflictingSlotIds.map(slotNo);
    const slots = p.slots || [];
    if (slots.length) o.sl = slots.map((s) => {
      const ids = s.filters.allowedItems, key = ids.join();
      if (!filterAt.has(key)) { const f = filters.push(null) - 1; filterAt.set(key, f); filters[f] = ids.map(part).filter((x) => x >= 0); }
      return [s.nameId, s.required ? 1 : 0, filterAt.get(key), slotNo(s.id)];
    });
    return n;
  }

  const out = [], calibers = {};
  for (const g of list) {
    const p = g.properties;
    if (!p || p.propertiesType !== "ItemPropertiesWeapon" || !(g.types || []).includes("gun") || !(p.slots || []).length || !p.recoilVertical) continue;
    const root = part(g.id);
    out.push({ p: root, v: p.recoilVertical, h: p.recoilHorizontal, rpm: p.fireRate, auto: (p.fireModes || []).includes("fullauto") ? 1 : 0, cal: p.caliber, own: (g.containsItems || []).map((x) => part(x.item)).filter((x) => x >= 0), img: p.defaultPreset || g.id });
    for (const a of p.allowedAmmo || []) {
      const i = byId[a], q = i && i.properties, cal = (calibers[p.caliber] = calibers[p.caliber] || {});
      if (!q || cal[a]) continue;
      cal[a] = { id: a, n: name(i), s: short(i), dmg: q.damage, shot: q.projectileCount || 1, pen: q.penetrationPower, r: q.recoilModifier || 0, o: offers(i), b: swaps(i) };
    }
  }
  for (const o of parts) if (o._x) { const x = o._x.map((id) => at.get(id)).filter((n) => n !== undefined); if (x.length) o.x = x; delete o._x; }
  out.sort((a, b) => parts[a.p].n.localeCompare(parts[b.p].n));
  return { traders: traders.map((t) => ({ id: t.id, levels: t.levels.map((l) => [l.level, l.requiredPlayerLevel, l.requiredReputation]) })), parts, filters, guns: out, ammo: Object.fromEntries(Object.entries(calibers).map(([k, v]) => [k, Object.values(v).sort((a, b) => b.pen - a.pen)])) };
}
module.exports = { guns };

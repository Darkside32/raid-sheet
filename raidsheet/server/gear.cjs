/* Everything you can wear or carry into a raid: how well it protects, how much it holds and who sells it.
   Kept apart from the quest data because it's only needed once a picture of your Gear screen is read. */
"use strict";

const MAIN = ["prapor", "therapist", "skier", "peacekeeper", "mechanic", "ragman", "jaeger"]; // Ref only takes GP coins
const SIGN = { RUB: "₽", EUR: "€", USD: "$" };
const WEAR = { ItemPropertiesHeadphone: "ear", ItemPropertiesHelmet: "head", ItemPropertiesArmor: "body", ItemPropertiesChestRig: "rig", ItemPropertiesBackpack: "bag", ItemPropertiesGlasses: "eyes", ItemPropertiesMelee: "knife", ItemPropertiesFoodDrink: "food" };
const HEAL = /^ItemProperties(MedKit|MedicalItem|Painkiller|SurgicalKit|Stim)$/;
// Tubes, cylinders and built-in boxes are loaded a round at a time, so a spare one is no use in a raid.
const STAYS = /-shell magazine|cylinder|\binternal\b|^Mosin Rifle 7\.62x54R 5-round/i;

function gear(raw, price) {
  const data = raw.items.data, text = raw.itemsEn.data, all = data.items, list = Array.isArray(all) ? all : Object.values(all), byId = Object.fromEntries(list.map((i) => [i.id, i]));
  const slugs = (i) => (i.handbookCategories || []).map((c) => (data.handbookCategories[c] || {}).normalizedName);
  const tr = Object.values(raw.traders.data.traders || raw.traders.data), traders = MAIN.map((n) => tr.find((t) => t.normalizedName === n)).filter(Boolean), seat = new Map(traders.map((t, i) => [t.id, i]));
  const name = (i) => text[i.name] || i.normalizedName, short = (i) => text[i.shortName] || name(i), trades = {};
  for (const b of Object.values(raw.barters.data)) if (seat.has(b.trader)) (trades[b.offeredItem.item] = trades[b.offeredItem.item] || []).push(b);
  const offers = (i) => (i.buyFromTrader || []).filter((o) => seat.has(o.trader))
    .map((o) => [seat.get(o.trader), Math.round(o.priceRUB), o.currency === "RUB" ? `${o.price.toLocaleString("en-GB")} ₽` : (SIGN[o.currency] || "") + o.price.toLocaleString("en-GB"), o.minTraderLevel, o.taskUnlock || 0]).sort((a, b) => a[1] - b[1]);
  const swaps = (i) => (trades[i.id] || []).map((b) => [seat.get(b.trader), Math.round(b.requiredItems.reduce((s, r) => s + (price(r.item) || (byId[r.item] || {}).basePrice || 0) * r.count, 0)),
    b.requiredItems.map((r) => `${Math.ceil(r.count)} × ${byId[r.item] ? name(byId[r.item]) : "item"}`).join(" + "), b.minTraderLevel, b.taskUnlock || 0]);

  // Armour is mostly sold as a set with its plates in, listed as its own item.
  const sets = {}; for (const i of list) if ((i.types || []).includes("preset") && i.properties && i.properties.baseItem && / Default$/.test(text[i.name] || "")) sets[i.properties.baseItem] = i;

  const items = [];
  for (const i of list) {
    if ((i.types || []).includes("preset") || !text[i.name]) continue;
    const p = i.properties || {}, t = p.propertiesType, cats = slugs(i);
    let k = WEAR[t] || (HEAL.test(t) ? "heal" : t === "ItemPropertiesAmmo" ? "ammo" : t === "ItemPropertiesMagazine" ? "mag" : t === "ItemPropertiesGrenade" ? "nade" : null);
    if (!k) k = (i.types || []).includes("ammoBox") ? "box" : cats.includes("facecovers") ? "face" : /^Armband/.test(name(i)) ? "arm" : (i.types || []).includes("armorPlate") ? "plate" : null;
    if (!k) continue;
    const o = { id: i.id, k, n: name(i), s: short(i), w: i.width, h: i.height, kg: i.weight || 0 };
    if (k === "head" || k === "body" || k === "rig" || k === "plate" || k === "eyes") { if (p.class) { o.c = p.class; o.d = p.durability || 0; } if (p.zones) o.z = p.zones.length; }
    if (k === "head") { if (p.zones && p.zones.some((z) => /Ears/i.test(z))) o.ears = 1; if (p.blocksHeadset) o.shut = 1; if (p.deafening && p.deafening !== "None") o.hush = p.deafening === "High" ? 2 : 1; }
    if (k === "rig" || k === "bag") o.cap = p.capacity || 0;
    if (p.armorSlots && (k === "rig" || k === "body")) { // what it stops with no plates in, and which plates go where
      o.soft = p.armorSlots.filter((s) => !s.allowedPlates).reduce((a, s) => a + (s.durability || 0), 0);
      const front = p.armorSlots.find((s) => s.allowedPlates && /front/i.test(s.nameId)); if (front) o.front = front.allowedPlates;
    }
    if (k === "ear") o.snd = Math.round(((p.distanceModifier || 1) * 100 - (p.distortion || 0) * 30) * 10) / 10;
    if (k === "heal") { o.hp = p.hitpoints || 0; o.use = p.uses || 0; o.t = p.useTime || 0; o.fix = p.cures || []; if (t === "ItemPropertiesPainkiller") o.pain = 1; if (t === "ItemPropertiesStim") o.stim = 1; }
    if (k === "food") { o.e = p.energy || 0; o.wet = p.hydration || 0; o.use = p.units || 1; if ((p.stimEffects || []).some((e) => /tremor/i.test(text[e.type] || e.type || ""))) o.drunk = 1; }
    if (k === "ammo") { o.cal = p.caliber; o.pen = p.penetrationPower; o.dmg = p.damage * (p.projectileCount || 1); }
    if (k === "mag") { const a = byId[(p.allowedAmmo || [])[0]]; o.cap = p.capacity || 0; if (a && a.properties) o.cal = a.properties.caliber; if (STAYS.test(o.n)) o.stays = 1; }
    if (k === "box") { const a = byId[((i.containsItems || [])[0] || {}).item]; if (!a || !a.properties || !a.properties.caliber) continue; o.cal = a.properties.caliber; o.of = a.id; o.cnt = i.containsItems[0].count || 0; }
    const set = /^(head|body|rig)$/.test(k) && sets[i.id], sell = (to, from) => { const off = from.flatMap(offers).sort((a, b) => a[1] - b[1]), sw = from.flatMap(swaps); if (off.length) to.o = off; if (sw.length) to.b = sw; return off.length || sw.length; };
    if (o.front) { // sold on its own, a carrier has nothing in its plate pockets
      const b = { ...o, bare: 1, c: Math.max(0, ...p.armorSlots.filter((s) => !s.allowedPlates && /front/i.test(s.nameId)).map((s) => s.class || 0)), d: o.soft }; delete b.front;
      if (sell(b, [i])) items.push(b);
      if (set) o.kg = set.weight || o.kg;
      sell(o, set ? [set] : []);
    } else sell(o, set ? [i, set] : [i]);
    items.push(o);
  }
  const calibers = {}; // "Caliber9x19PARA" the way the game writes it on ammo
  for (const o of items) if (o.k === "ammo" && !calibers[o.cal]) calibers[o.cal] = (o.n.match(/^(\S+(?:mm)?(?: (?:TKM|ACP|AE|Win Mag|Lapua Magnum|Blackout|Magnum|TT|PM|PARA))?)/) || [0, o.n])[1].replace(/mm\b/, "");
  return { traders: traders.map((t) => ({ id: t.id, levels: t.levels.map((l) => [l.level, l.requiredPlayerLevel, l.requiredReputation]) })), calibers, items };
}
module.exports = { gear };

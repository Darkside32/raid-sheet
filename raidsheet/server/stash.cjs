/* Every item that can lie in a stash: how it looks there, and what each trader pays for it. Kept apart from the
   quest data because it's only needed once a stash picture is read. */
"use strict";

const BUYERS = ["prapor", "therapist", "skier", "peacekeeper", "mechanic", "ragman", "jaeger", "fence"]; // Ref isn't open to everyone
// Things you'd want for your next raid. They're priced, but never called loot to sell.
const USE = /^(weapons|ammo|ammo-packs|rounds|medication|throwables|magazines|provisions|armor-plates|special-equipment|storage-containers|secure-containers|maps|backpacks|headsets|armored-rigs|tactical-rigs|body-armor|headgear|facecovers|eyewear)$/;

function stash(raw) {
  const data = raw.items.data, text = raw.itemsEn.data, all = data.items, list = Array.isArray(all) ? all : Object.values(all);
  const byId = Array.isArray(all) ? Object.fromEntries(list.map((i) => [i.id, i])) : all;
  const book = data.handbookCategories, slug = (c) => (book[c] && book[c].normalizedName) || "";
  const tr = Object.values(raw.traders.data.traders || raw.traders.data);
  const traders = BUYERS.map((n) => tr.find((t) => t.normalizedName === n)).filter(Boolean), seat = new Map(traders.map((t, i) => [t.id, i]));
  const items = [];
  for (const i of list) {
    const types = i.types || [], cats = (i.handbookCategories || []).map(slug);
    const name = text[i.name], short = text[i.shortName];
    if (types.includes("preset") || !name || !short || (cats.includes("task-items") && !(i.sellToTrader || []).length)) continue;
    const kind = cats.includes("money") ? "money" : cats.includes("keys") ? "key" : cats.some((c) => USE.test(c)) ? "use" : "loot";
    const o = [i.id, name, short, i.width, i.height, kind, i.basePrice || 0, (i.sellToTrader || []).map((s) => seat.get(s.trader)).filter((x) => x !== undefined), i.stackMaxSize || 1];
    // A gun in the stash looks like its finished build, not like the bare receiver.
    const built = types.includes("gun") && i.properties && byId[i.properties.defaultPreset];
    if (built) o.push([built.id, built.width, built.height, built.basePrice || 0]);
    items.push(o);
  }
  return { traders: traders.map((t) => ({ id: t.id, pay: t.levels.map((l) => [l.level, l.payRate]) })), items };
}
module.exports = { stash };

/* For every item: what the best trader pays, where you can get one, and what the hideout can make.
   Kept apart from the quest data because it's only needed once you look something up. */
"use strict";

const MAIN = ["prapor", "therapist", "skier", "peacekeeper", "mechanic", "ragman", "jaeger", "fence"]; // Ref only takes GP coins
const SIGN = { RUB: "₽", EUR: "€", USD: "$" };

function source(raw) {
  const all = raw.items.data.items, list = Array.isArray(all) ? all : Object.values(all), byId = Object.fromEntries(list.map((i) => [i.id, i])), text = raw.itemsEn.data;
  const tr = Object.values(raw.traders.data.traders || raw.traders.data), traders = MAIN.map((n) => tr.find((t) => t.normalizedName === n)).filter(Boolean), seat = new Map(traders.map((t, i) => [t.id, i]));
  const items = {}, parts = (l) => l.map((r) => [r.item, Math.ceil(r.count), ...((r.attributes || {}).tool ? [1] : [])]), known = (l) => l.every((r) => byId[r.item]);
  const swaps = {}; for (const b of Object.values(raw.barters.data)) if (seat.has(b.trader) && known(b.requiredItems)) (swaps[b.offeredItem.item] = swaps[b.offeredItem.item] || []).push([seat.get(b.trader), b.minTraderLevel || 1, b.taskUnlock || 0, parts(b.requiredItems), b.offeredItem.count || 1]);
  for (const i of list) {
    const name = text[i.name], short = text[i.shortName]; if (!name || (i.types || []).includes("preset")) continue;
    const sell = (i.sellToTrader || []).filter((s) => seat.has(s.trader)).map((s) => [seat.get(s.trader), Math.round(s.priceRUB)]).sort((a, b) => b[1] - a[1])[0] || 0;
    const buy = (i.buyFromTrader || []).filter((o) => seat.has(o.trader)).map((o) => [seat.get(o.trader), o.minTraderLevel || 1, o.taskUnlock || 0, Math.round(o.priceRUB), (SIGN[o.currency] || "") + o.price.toLocaleString("en-GB")]).sort((a, b) => a[1] - b[1] || a[3] - b[3]);
    items[i.id] = [name, short || name, (i.width || 1) * (i.height || 1), sell, buy.length ? buy : 0, swaps[i.id] || 0, (i.types || []).includes("keys") ? 1 : 0];
  }
  // Special editions' own crafts are left out, and so are ones that use up a quest item.
  const crafts = Object.values(raw.crafts.data).filter((c) => !(c.gameEditions || []).length && !(c.requiredQuestItems || []).length && items[c.productItem.item] && known(c.requiredItems))
    .map((c) => ({ s: c.station, l: c.level || 1, t: c.duration, q: c.taskUnlock || 0, need: parts(c.requiredItems), out: c.productItem.item, n: c.productItem.count || 1 }));
  return { traders: traders.map((t) => t.id), items, crafts };
}
module.exports = { source };

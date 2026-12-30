/* What every exit asks for. tarkov.dev gives positions but not rules, and still lists some exits the game no longer has,
   so each one here was checked against player guides and the wiki on 28 December 2026 (see the README).

   [how sure, short tag for the map, full rule, minutes into the raid it opens]
     1  works for anyone, from the start
     2  works, once it opens or as long as the UN is friendly
     3  works if you do something there: drop your backpack, pull a lever
     4  might not work: solo only, open in some raids only, or nobody has confirmed what it asks for
     5  needs something you may well not have: a skill level, a key, an item, a flare, a partner, cash
   Anything missing from the list counts as 4, so a gap here can never send you to an exit that turns you away. */
"use strict";

const FREE = [1];
const UN = [2];
const BAG = [3, "no backpack", "Refuses any backpack. Drop yours first."];
const COOP = [5, "co-op"];
const CAR = [5];
const FLARE = [5];
const NOTE = [5, "costs an item"];
const GPS = [5, "GPS", "Needs a GPS in a special slot. Ragman sells it."];
const CLIMB = [5, "climbing gear", "Needs a Red Rebel ice pick, a paracord and no body armour."];
const LATER = [2, "later", "Shut at first. Opens later in the raid."];
const at = (min, extra = "") => [2, `after ${min} min`, `Shut at first. Opens about ${min} minutes in.${extra}`, min];
const some = (extra = "") => [4, "some raids", `Only open in some raids. Green flares or smoke mean it's open.${extra}`];
const skill = (name, n) => [5, `${name} ${n}`, `Needs ${name} level ${n}.`];
const key = (name) => [5, "key", `Locked. Needs the ${name}.`];
const UNSURE = [4, "not confirmed", "No guide has confirmed what this one asks for. Have a second exit ready."];
const power = (where) => [3, "power", `Switch its power on first, ${where}.`];

const RULES = {
  customs: {
    ex_customs_pmc_crossroads: UN, ex_customs_pmc_auto: CAR, ex_customs_pmc_zb1011: FREE, ex_customs_pmc_rail_milbase: FREE, ex_customs_pmc_trailerpark: FREE,
    ex_customs_pmc_gasstation: some(), ex_customs_pmc_flare: FLARE, ex_customs_coop_boiler: COOP, ex_customs_secret_voron_boat: NOTE, ex_customs_secret_voron_bunker: NOTE,
    ex_customs_pmc_zb1013: [5, "key", "Needs the ZB-1013 key, and its power switched on at Warehouse 4."],
    ex_customs_scav_gasstation: FREE, ex_customs_scav_admin: FREE, ex_customs_scav_crossroads: FREE, ex_customs_scav_rail_milbase: FREE, ex_customs_scav_rail_port: FREE,
    ex_customs_scav_medgate: FREE, ex_customs_scav_rail_tarkov: FREE, ex_customs_scav_milbase_cp: FREE, ex_customs_scav_zb1011: FREE, ex_customs_scav_trailerpark: FREE,
  },
  woods: {
    "UN Roadblock:pmc": UN, "South V-Ex": CAR, "un-sec": FREE, "Outskirts:pmc": FREE, "ZB-016": some(), "RUAF Gate": some(), "ZB-014": [5, "key", "Needs the ZB-014 key, and it's only open in some raids."],
    wood_sniper_exit: FLARE, "Factory Gate": COOP, woods_secret_minefield: NOTE, "un-sec_vent": BAG,
    "UN Roadblock:scav": FREE, "Old Station": FREE, "Scav House": FREE, "West Border": FREE, "Mountain Stash": FREE, "East Gate": FREE, "RUAF Roadblock": FREE,
    "Outskirts:scav": FREE, "Dead Man's Place": FREE, "The Boat": FREE,
  },
  interchange: {
    ex_interchange_pmc_emercom: UN, ex_interchange_pmc_auto: CAR, ex_interchange_pmc_railway: FREE, ex_interchange_pmc_sniper: FLARE, ex_interchange_coop_basement: COOP,
    ex_interchange_pmc_saferoom: [5, "keycard", "Needs the Object #11SR keycard, the mall's power on and the urinal flushed in Burger Spot. Then shut the door behind you."],
    ex_interchange_scav_railway: FREE, ex_interchange_scav_emercom: FREE,
  },
  shoreline: {
    "Road to Customs": UN, "Shorl_V-Ex": CAR, Lighthouse_pass: FREE, Road_at_railbridge: FREE, Tunnel: FREE, RedRebel_alp: CLIMB, Smugglers_Trail_coop: COOP, shoreline_secret_heartbeat: NOTE,
    "Pier Boat": [4, "some raids", "Only there in some raids, and it can turn up late. A green flare means it's there."],
    "Adm Basement": FREE, Lighthouse: FREE, "Wrecked Road": FREE, "Scav Road to Customs": FREE, "RWing Gym Entrance": FREE,
  },
  reserve: {
    EXFIL_Train: [4, "train", "Comes with 16 to 12 minutes left and stays about 7. Be inside when it goes."],
    EXFIL_Bunker: [3, "lever", "Pull the lever in the shack by the white pawn barracks. It stays open 4 minutes and can bring Raiders."],
    EXFIL_Bunker_D2: [3, "power", "Switch the bunker's power on, then press the button by the door. It can bring Raiders."],
    EXFIL_vent: BAG, Alpinist: CLIMB, EXFIL_ScavCooperation: COOP, reserve_secret_minefield: NOTE, Exit1: FREE, Exit2: FREE, Exit3: FREE, Exit4: FREE,
  },
  lighthouse: {
    Nothern_Checkpoint: UN, Shorl_free: FREE, Coastal_South_Road: FREE, Alpinist_light: CLIMB, tunnel_shared: COOP, lighthouse_secret_minefield: NOTE,
    EXFIL_Train: [4, "train", "Comes with 20 to 15 minutes left and stays about 7. Be inside when it goes."],
    Scav_Coastal_South: FREE, Shorl_free_scav: FREE, Scav_Underboat_Hideout: FREE, Scav_Hideout_at_the_grotto: FREE, Scav_Industrial_zone: FREE,
  },
  "streets-of-tarkov": {
    E7: UN, E7_car: CAR, E1: FREE, E2: FREE, E3: FREE, E4: FREE, E5: FREE, E8_yard: some(), E9_sniper: FLARE, Exit_E10_coop: COOP, streets_secret_onyx: NOTE,
    scav_e2: FREE, scav_e3: FREE, scav_e4: FREE, scav_e5: FREE, scav_e6: FREE, scav_e7: FREE, scav_e8: FREE,
  },
  "ground-zero": {
    Unity_free_exit: FREE, Nakatani_stairs_free_exit: FREE, Sandbox_VExit: CAR, Scav_coop_exit: COOP, groundzero_secret_adaptation: NOTE,
    Sniper_exit: [4, "", "Fire a green flare there first. The dead Scav by the yellow bus usually has one."],
  },
  factory: {
    Gate_o: FREE, "Gate 3": FREE, "Gate 0": [4, "may need a key", "Guides disagree on whether this one is locked."],
    Cellars: key("Factory emergency exit key"), "Gate m": key("Factory emergency exit key"), factory_secret_ark: NOTE, "Camera Bunker Door": FREE, "Office Window": FREE,
  },
  "the-lab": {
    lab_Elevator_Cargo: power("in the basement, room G1"), lab_Elevator_Main: power("in the basement, opposite room R4"), lab_Elevator_Med: power("in the basement, room G6"),
    lab_Hangar_Gate: [4, "some raids", "Only works in some raids. Open it from cabin B24, up in the hangar."], lab_Parking_Gate: [4, "some raids", "Only works in some raids. Open it from room Y21, upstairs."],
    lab_Under_Storage_Collector: [3, "drain it", "Drain the water with the switch on the left of room B1. It takes about 80 seconds."], lab_Vent: BAG,
  },
  "the-labyrinth": { labir_exit: at(15), labyrinth_secret_tagilla_key: [5, "key", "Needs the Ariadne symbol key."] },
  icebreaker: { Heli: [5, "flare", "Fire a green flare first, then wait for the helicopter."] },
  "end-of-the-line": { eol_water_exit: [3, "drain it, no backpack", "Drain the water from the station control room, and drop your backpack."], secret_note_povod: NOTE },
};

// Season 2 changed the rules on seven maps. These win over the ones above on a season character.
const SEASON = {
  customs: { ex_customs_pmc_trailerpark: GPS, ex_customs_pmc_zb1011: at(10), ex_customs_pmc_rail_milbase: [4, "solo", "Only if you're alone. Opens 10 minutes in.", 10] },
  woods: {
    "Outskirts:pmc": GPS, "ZB-016": at(15), "RUAF Gate": [4, "solo, later", "Opens later in the raid, and probably only if you're alone."], woods_swimmer_exit: UNSURE,
  },
  interchange: {
    ex_interchange_pmc_railway: at(15, " If you're already standing there, step out and back in."), ex_interchange_pmc_southwest: skill("Strength", 7),
    ex_interchange_pmc_north_vent: [4, "solo, no backpack", "Only if you're alone, and without a backpack."],
  },
  shoreline: { Tunnel: skill("Intellect", 7), Road_at_railbridge: [4, "solo", "Opens 10 minutes in, and probably only if you're alone.", 10] },
  lighthouse: { Shorl_free_vent: BAG, Coastal_South_Road: LATER },
  "streets-of-tarkov": { E2_vent: BAG, E1: LATER, E4: LATER, E3: UNSURE, E5: UNSURE },
  "ground-zero": {
    Nakatani_stairs_free_exit: skill("Endurance", 5), Unity_free_exit: at(15), ex_groundzero_pmc_underground_vent: [4, "no backpack", "Refuses any backpack, and probably only works if you're alone."],
  },
};

// Not in the game any more, or listed on the wrong map: at least two of the wiki, Norvinsk and tarkov.help leave each of these out.
const GONE = {
  customs: ["RUAF Roadblock", "RUAF Roadblock_scav", "Sniper Roadblock", "Factory Shacks", "Warehouse 4", "Beyond Fuel Tank"],
  interchange: ["Hole Exfill"],
  shoreline: ["Rock Passage", "CCP Temporary", "Alpinist", "Svetliy Dead End", "Ruined House Fence"],
  factory: ["Gate 2"],
  "ground-zero": ["Exit_E10_coop", "UN Roadblock", "East Gate"], // these belong to Streets and Woods
};
// The season swaps some exits for a stricter one in the same spot.
const SWAPPED = { woods: ["un-sec"], lighthouse: ["Shorl_free"], "streets-of-tarkov": ["E2"] };
const ONLY_SEASON = {
  woods: ["un-sec_vent", "woods_swimmer_exit"], interchange: ["ex_interchange_pmc_north_vent", "ex_interchange_pmc_southwest"], lighthouse: ["Shorl_free_vent"],
  "streets-of-tarkov": ["E2_vent"], "ground-zero": ["ex_groundzero_pmc_underground_vent"],
};
const NAMES = { "streets-of-tarkov": { scav_e2: "Entrance to Catacombs", scav_e6: "Entrance to Catacombs" } };
const CASH = new Set(["5449016a4bdc2d6f028b456f", "5696686a4bdc2da3298b456a", "569668774bdc2da2298b4568"]);

function addExits(maps, rows, season, useItem) {
  for (const [slug, m] of Object.entries(maps)) {
    const out = new Set([...(GONE[slug] || []), ...((season ? SWAPPED : ONLY_SEASON)[slug] || [])]);
    m.extracts = m.extracts.filter((e) => !out.has(e.k));
    for (const e of m.extracts) {
      const find = (list) => [e.k, e.k2].filter(Boolean).flatMap((k) => [`${k}:${e.f}`, k, k.replace(/_UN$/, "")]).map((k) => (list[slug] || {})[k]).find(Boolean);
      const [sure, tag, need, opens] = (season && find(SEASON)) || find(RULES) || UNSURE;
      e.sure = sure;
      if (tag) e.tag = tag;
      if (need) e.need = need;
      if (opens) e.opens = opens;
      const n = NAMES[slug] && (NAMES[slug][e.k] || NAMES[slug][e.k2]);
      if (n) e.n = n;
    }
  }
  // What you hand over at the hidden exits.
  for (const [raw, slug] of rows) for (const e of raw.extracts) {
    const mine = e.transferItem && !CASH.has(e.transferItem.item) && maps[slug].extracts.find((x) => x.k === e.name);
    if (mine) { mine.give = [e.transferItem.item, e.transferItem.count]; useItem(e.transferItem.item); }
  }
}

module.exports = { addExits, CHANGED: Object.keys(SEASON) };

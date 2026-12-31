# Raid Sheet

Tarkov maps, quests and loot that keep themselves up to date with your game.

## Start it

Double-click `Raid Sheet.cmd` (next to this folder). It opens http://localhost:4173.
Leave its window open while you play. It needs Node.js 20 or newer and has nothing to install.

## What it reads from Tarkov

Only files Tarkov writes to your disk. It never touches the game itself.

- **Logs**: quests you accept, finish or fail, which character you loaded, which map you are loading into, and when a raid starts and ends.
- **Screenshot names**: Tarkov puts your position and facing in the file name, so each screenshot in raid puts you on the map. Nothing else moves you: you stay where your last screenshot was until you take another or the raid ends. The map keeps the zoom you set, and only slides over if you've gone off screen.

Single steps inside a quest are not in the logs. Tick those yourself, with **Done** in the bar at the bottom or in the quest.

Folders are found automatically. If that fails, set them from the Tarkov button at the top right.

### Screenshots without the bother

Both of these are under the Tarkov button at the top right.

- **Clear screenshots after each raid** moves the screenshots from that raid to the Recycle Bin, a minute after it ends. Older screenshots and other pictures stay where they are. It's off until you switch it on.
- **Take them without thinking about it** explains how to put Tarkov's screenshot key on a key you already press all the time, using Tarkov's own settings. Tarkov lets two actions share a key, but this hasn't been confirmed for the screenshot key, so try it in an offline raid first.

There's no way to get your position from the picture on screen, because Tarkov only writes it into the screenshot's file name. A program that takes the screenshots for you would have to press keys or watch the game, which anti-cheat can treat as cheating, so Raid Sheet doesn't do that.

### Directions out loud

Press the speaker button or V. After each screenshot a voice says what's next, how far it is and which way to turn, and where your friend is. For something inside a building it names the doors and stairs. It uses a voice already in Windows. It's off until you switch it on.

## Anti-cheat

Raid Sheet is a web page and a small file reader. It runs without administrator rights and stays outside the game.

- It reads two of Tarkov's log files, and the names of your screenshots. It never opens the pictures by itself. The Gear tab and the stash check read one only when you paste, drop or choose it there.
- It never reads the game's memory, loads anything into it, changes its files, draws over it, presses keys or watches its network traffic.
- You take every screenshot yourself with Tarkov's own key.
- The only Tarkov files it ever moves are your own screenshots, after the raid has ended, and only if you switch that on.
- What it finds stays on your PC, unless you link with a friend.

BattlEye says it generally bans only for cheats and parts of cheats. Battlestate's licence agreement (version of 30 October 2026, clause 4.3.4) is stricter: it forbids outside software that retrieves information the game stores, and reading the logs can fall under that. Battlestate has not approved tools like this one, so nobody can promise it is allowed.

To run it with no link to Tarkov at all, open the Tarkov button at the top right and turn off **Quests and raids** and **Where you are**. Maps, quests, loot and the keep list still work; you mark your quests by hand.

Keep it in a browser on a second screen or your phone, not in an overlay, and don't use a macro to take screenshots.

## 3D map

The cube button at the top of the map tools, or the 3 key, switches the map to 3D and back. It remembers your choice.

Everything on the flat map is there too: quests, exits, the UN, your route, loot heat, floors, the ruler, the drill and your position. The route follows the ground and finds a way round buildings, fences, water and minefields.

Zoom in on a building, or click it, and the roof comes off. You see one floor at a time, with its walls, doorways, stairs, loot containers and mounted guns. Zoom out, press Escape or press **Close** to put the roof back.

- **Your floor.** After a screenshot inside a building, the floor you're standing on opens when you zoom in, with a blue "You" on its button. The bar at the top says what to do next to reach your objective, or how far the nearest stairs are if you don't have one. If you take the next screenshot on another floor, the view changes floor and nothing else moves.
- **Stairs.** Each staircase has a sign saying which floors it goes to. Click the sign to go up or down.
- **Underground.** Bunkers, tunnels and cellars open the same way, from a staircase or the floor buttons.
- **All floors** lifts the floors apart, for planning before a raid.

**Show me** on a quest that's upstairs or in a basement opens the right floor for you. Small tags such as 2F and B say which floor a quest or exit is on, and the floor buttons count your quest spots on each floor of that building.

### Directions indoors

The line to your next objective goes in through doors, along corridors and up or down stairs, all the way to the room. The box at the bottom says it in words, such as "In by the door, then up the stairs to the 3rd floor, then third door on your left (needs the Dorm room 303 key)". With the voice on, you hear the same thing. The staircase to take has a pale blue sign.

It works out a new way only when you take a screenshot. The plan and Scav routes go through buildings too. The flat map shows the same line once that map has been opened in 3D.

Where it falls short:

- Woods, Lighthouse, Terminal and the Labyrinth have no floor plans, so there it stops at the building, and in the Labyrinth it's a straight line.
- Where no stairs are marked it takes you to the building or the floor below and tells you which floor to look for. That's the third floor of Interchange's mall, every deck on Icebreaker, and a few places on Customs, Reserve and Factory.
- Some plans leave out a door, mostly on Streets and Factory. The line then goes through the wall and the box says so.
- It can't know which doors are already open, or whether a door it calls locked has been opened by someone else.

What the 3D map can't show: the map data has no floor plans for Woods, Lighthouse or Terminal, so buildings there stay shut. Stairs aren't marked on Icebreaker or the Labyrinth, or inside Interchange's mall above the garage. Furniture is part of the floor photo, so it lies flat. A dark striped area is a part of the building with no plan, which usually means you can't go in.

Soldiers on the map show the UN, bosses and snipers. They're drawn larger from far away so you can find them. UN patrols walk around inside their area, but that walk is only an example: nobody has published their real path.

| | PC | Phone |
| --- | --- | --- |
| Move | Drag, or W A S D | One finger |
| Turn and tilt | Right-drag, or Q and E | Two fingers |
| Zoom | Scroll | Pinch |
| Change floor | Alt and scroll | Floor buttons |
| Face north | N, or the needle button | Needle button |

The ground comes from the same map drawings and photos as the flat map, plus the known heights of spawns and loot. The landmarks, vehicles, trees and rocks were modelled for this app from pictures of each place, and the surfaces, leaves and soldiers were made for it in Blender. Roof details, sandbags and flags are added to fill the scene. None of it comes from the game's files. That means some heights and small details are estimates, and outdoors the walking line can't know about gaps in a wall. The Lab and The Labyrinth have plain walls and no landmarks yet. Lighthouse and Streets have no photo, so they use the drawing. End of the Line has no map yet, so it's a bare grid.

Walking soldiers and the arrows on your route stop after a minute without touching the page, and during a raid whenever the game is in front. Apart from that it only draws when something moves, so it does no work while you play. The first time you open a map in 3D it downloads sharper pictures, which can take around ten seconds.

## Splitting quests into raids

Under **Plan**, say how long you want to stay: 10, 15, 20 or 30 minutes. If you have more quests on the map than fit, they're split into raids you can walk round in that time, and the one that finishes the most quests comes first. Press a raid to pick it. **Bring**, the route and the exit are then only for that raid. **All** puts everything in one route.

- Some steps can be done at any one of several places, like the fuel trucks in Oil Run. The route takes the one that suits it, and the others are marked **or here** on the map. Press one, there or in the route list, to go to it instead.
- Quests you can do on any map, like grenade kills, are listed under **Along the way** on every map.
- **Bring** lists what a raid needs, and the app assumes you've packed it all. Press **Leave out** on anything you don't have or won't risk: every quest that needs it goes out of the plan, on every map, until you press **Put back**.
- Once you load in, you stay on that raid until it ends, and quests from the others stay out of your route. If another raid's stops are much closer to where you spawned, or you finish with time to spare, Plan offers to swap or add it.
- After the raid, whatever is left is split again. The app only knows a step is done if you press **Done** or Tarkov finishes the quest, so tick things off as you go.
- A step that plants an item always comes in the same raid as the one that finds it, or a later one.
- Planning with a friend: choose the same time and leave out the same things, and you both get the same raids.
- The minutes are an estimate from an average spawn, walking in straight lines at a careful pace. Fights aren't in it.

## PMC routes and Scav runs

In a PMC raid, the route in **Plan** starts from your last screenshot. Every new one works out the best way round what's left, ending at an exit, and the bar at the bottom shows the first stop on it. Stand at a stop, take a screenshot there, move on and take another, and it comes off the route and goes under **Been there**. Tick it off if you finished it, or put it back. If you didn't take one at the stop, press **Done** or **Skip** yourself.

Load in as a Scav and **Plan** switches to **Scav run**. Take a screenshot with Tarkov's own key and you get a loot route from where you're standing to a Scav exit. Every new screenshot updates it. You can also switch to it by hand and click the Scav spawn you started at (the orange dots).

- **How long to stay** sizes the route. Time you've already spent in the raid comes off it.
- Press **Looted** when you've emptied a stop, or **Skip** if you don't fancy it. The rest of the route stays put unless a clearly better one turns up. **Put back** undoes both.
- Tarkov gives you a few exits based on where you spawned and your Fence reputation: 3 of them between 0 and 1. It doesn't publish how it picks, so the app goes with the 3 furthest from your spawn (your first screenshot of the raid) and fades the rest. Double-tap O in Tarkov and tick the ones it lists, and the route ends at the closest of those instead. Exits that ask for something are never guessed for you.
- Stops with something on your keep list count for more and show which items.
- The route goes around fixed UN posts, minefields and border snipers. UN patrols move, so a stop where they sometimes walk says so.

Stops are worked out from where containers and loose loot sit, what they tend to hold and what traders pay, all from tarkov.dev. Loot by locked doors and by PMC spawns counts for less. It can't know what has already been taken, and the distances in the list don't count walls you have to walk around.

## The UN in Season 2

On a season character, **UN areas** (the helmet button, or U) shows where UN soldiers stand, which exits they run and what the car exits cost in euros. **Plan** lists who is on the map and how to stay on their good side. If they turn on you, press **They've turned hostile** there: their exits are marked shut and your route ends somewhere else. It resets when the raid ends.

## Exits

Every exit on every map has a rating, and routes only end at the surest kind there is: ones that open for anyone, then ones you can open yourself (drop your backpack, pull a lever). An exit that needs a skill level, a key, an item, a flare, a partner or cash is drawn hollow with the reason next to its name, and is only picked when a map has nothing better. So is one that nobody has confirmed. You can still choose any of them yourself.

- The route and the way out always name a backup. If the UN runs your exit, the backup is one they don't.
- Exits that open later count the wait, using the clock of the raid you're in.
- Tarkov doesn't give everyone the same exits and nobody publishes the full rule. Double-tap O early and press **Not on my list** if yours is missing. It moves you to the next surest one, and resets when the raid ends.

The rules were checked on 28 December 2026 against [the wiki](https://escapefromtarkov.miraheze.org/wiki/Interchange), [Norvinsk](https://norvinsk.net/maps/interchange/extracts/), [tarkov.help](https://tarkov.help/en/map/interchange/extractions), [Output Lag](https://outputlag.com/guides/tarkov-season-2-extracts-gps/) and [cixgaming](https://cixgaming.com/articles/tarkov-untar-rules-radio/). They live in `server/exits.cjs`. Sixteen exits that tarkov.dev still lists are left out, because most of those guides no longer have them or they belong to another map.

Soldier positions and euro prices come from tarkov.dev. The UN quest spots come from player guides ([Output Lag](https://outputlag.com/guides/tarkov-season-2-extracts-gps/), [cixgaming](https://cixgaming.com/articles/tarkov-untar-rules-radio/), [tarkov.help](https://tarkov.help/en/quest/lay-the-cable-untar-control)), checked on 27 December 2026. They live in `server/season.cjs`. Sealed rooms, UN crates and blocked doors have no published positions yet.

## Gear

Open **Gear** and paste a screenshot with Ctrl+V, drop it in, or choose the file. It takes two kinds:

- Your **Gear screen** in Tarkov, for everything you're wearing and carrying.
- A gun's **modding screen**, for its attachments. You can type the gun's name instead.

### Your kit

Five things are checked, and each says what to swap, add, sort out or take out, or that it's good enough:

- **Medical**: good enough with 200 health of healing, something for light and heavy bleeding, painkillers and a splint. A nearly empty medkit gets swapped.
- **Food and drink**: depends on how long a raid is on the chosen map. Short raids need none. It reads your water and energy from the bottom of the screen. Guides disagree on how fast they drain, so it assumes about 3 a minute.
- **Ammo**: good enough when it's close to the best round your traders sell you and you have enough of it: about 90 rounds for an automatic, 40 for anything else. Rounds that don't fit your gun are pointed out. The screen doesn't show what's loaded in your magazines.
- **Magazines**: good enough with two full spares in your rig or pockets, or 60 spare rounds. Small ones get swapped when a bigger one is cheap.
- **Gear**: helmet, headset, armour, rig and backpack. It weighs protection, hearing, space and weight against the price, so a small gain for a lot of money doesn't show. Trades are listed apart from cash prices, and **What to save for** shows the next thing worth having and the trader level that opens it.

Only what your traders sell you at the levels you set is suggested. Below that is what your quests on the chosen map need, and what to leave behind.

Your secure container is further down that screen. Scroll to it in Tarkov and paste a second picture, and it's added to the first. Fix anything misread under **What I read**.

Tarkov doesn't show a gun's attachments on the Gear screen, so they start from its standard parts until you paste the modding screen too. The order of gear is a judgement from the game's numbers, not a measurement.

### Your gun

You get the parts that lower recoil most, the sights that fit, the ammo to load, and the best each trader sells for that gun. It only counts what your traders sell at the levels you set, never the flea market. Levels your character can't have yet are greyed out. When nothing fits yet, it says which trader level opens the first one.

- **Lowest recoil** spends more. **Best value** leaves out parts that do little for their price.
- Press **I've fitted it** once a part is on, and the advice moves to the next one.
- Parts are taken as standard unless the picture clearly shows others. Check them under **What's on it now**.

The picture is read on your PC by the text reader built into Windows and deleted straight after. On other systems, type the gun's name.

"Good up to class" is a rule of thumb of about 10 penetration for each armour class. The order of sights puts well-liked ones ahead of others at a similar price, which is a judgement, not a measurement.

## Keep list

**Keep** lists every item your quests and hideout still need: active quests first, then your next hideout levels, then quests you can pick up, then the rest of the season. Tap + as you put items aside. Type any item in the box at the top to find out whether you need it, who pays most, where to get one and, for keys, which door it opens.

Open an item on the list and **Where to get it** shows who sells it, who swaps for it and whether your hideout can make it. If it has to be found in raid, only crafts are shown, because crafted items count and bought ones don't.

**Crafts** shows what your hideout can make that you need, then what earns the most at trader prices. Parts you can't buy count at what a trader would have paid you for them. Generator fuel isn't counted.

If you're linked with a friend, the end of the list shows what they're looking for, and the stash check tells you before you sell something they need.

Tarkov does not write your stash or hideout to its logs, so the counts and station levels are the ones you set. When a quest finishes in game, its items leave the list by themselves.

## Stash check

In **Keep**, press **Check my stash** and choose a screenshot, or paste one with Ctrl+V. Take it on your own stash or character screen, not with a trader open, and with item names showing. If your stash scrolls, add a screenshot for each part and let them overlap by a few rows. Items in both are counted once.

- **Keep these**: needed for your active quests, your next hideout levels or quests you can pick up. One press ticks them off your keep list, and Undo puts it back.
- **Sell these**: grouped by the trader who pays most at the trader levels you set in **Gear**. Prices are for full condition and leave out the flea market.
- **Yours to use**: guns, ammo, gear, meds and keys. It never tells you to sell these, but shows what they'd fetch, which map a key is for, and parts that suit your gun.
- **Needed later**: for quests and hideout levels you can't start yet.
- **I couldn't read these**: check them yourself before you sell anything.

A few keys and dogtags share one name and picture, so it can't tell them apart and says so. It looks for the found in raid tick in the corner of each item; check it in game before you hand something in.

The picture is read on your PC and deleted straight after. This needs Windows.

## Keys

| Key | Does |
| --- | --- |
| M | Pick a map |
| K | Keep list |
| G | Gear |
| L | Loot heat |
| U | UN areas |
| B | Switch satellite, drawing or both |
| R | Ruler |
| 3 | 3D map on or off |
| N | Face north, in 3D |
| P | Point out a spot |
| V | Directions out loud |
| H | Hide or show the side panel |
| Alt + wheel | Change floor |
| / | Search |
| Esc | Back |

## On your phone

Tarkov button, then **On your phone**, and scan the code on the same Wi-Fi. It is off until you switch it on, and only the link in the code gets in.

## Play with a friend

The people button at the top right links you with up to four friends. Each of you runs your own copy.

1. Press **Save a copy for them** and send your friend the zip. They unzip it and open `Raid Sheet.cmd`. After that, their copy tells them when there's a new version and gets it for them. If they don't have Node.js, it offers to install it.
2. Type your name, press **Make a code for my friend** and send them the code. They paste it under **Got a code from them?**

When one of you takes a Tarkov screenshot in a raid, the others get an arrow with your name on the map, in 2D and 3D. You also see which map each friend is loading into, and which of your quests they have too. An arrow fades after ten minutes, or if they look to be in a different raid from yours, and goes when their raid ends.

**Plan with your friend**, in Plan, makes one route that covers both of your quests, with the keys and items each of you should bring. The people button lists the best maps to run together, and **Suggest** tells your friend which one you want.

**Point out a spot** by right-clicking the map, or holding a finger on it: go here, enemy, loot or meet here. It shows up on their map in 2D and 3D. An enemy mark goes after 3 minutes and the others after 20. Both of you need this version for joint plans, spots and suggestions. With an older copy you still see each other on the map.

- **What is shared:** your name, map, raid start time, position, last few positions, active quests and which steps you've ticked, the spots you point out and the map you suggest. You can switch off your position or your quests. Your screenshots, stash, kit, level and account are never sent.
- **How it travels:** through [ntfy.sh](https://ntfy.sh), a free message service, so nobody has to open their router. Each message is locked on your PC with a key made from the code. The service can see your internet address and when you send something, but not what it says.
- **The code is the key.** Anyone who has it can see where you are. If it gets out, press **Stop sharing** and make a new one.
- **Limits:** the service allows 250 messages a day per person. Raid Sheet sends one when something changes, never on a timer, and none while no friend is connected. After 140 in a day it spaces them out.

Without a code, nothing is sent. The anti-cheat notes above apply to your friend's copy as well.

## New versions

Raid Sheet asks GitHub whether there's a newer version when it starts, and every ten minutes while it's open.

- **While it's open:** a message says what's new, with an **Update now** button. Raid Sheet fetches the new version, restarts itself and reloads the page, which takes a few seconds. **Later** leaves a small **Update** button at the top right. You're never asked during a raid.
- **When you open it:** it gets the newest version first, then opens.

It fetches only the files that changed and checks that they arrived whole before it swaps them in. With no internet you keep the version you have. If a new version won't start, the old one goes back.

- It only replaces the app's own files. Your progress, friend code and settings aren't touched.
- GitHub can see your internet address, as any website can. Nothing about you or your game is sent.
- The Tarkov button at the top right shows which version you have, with a button to check for a newer one.

## Your data

`my-data/progress.json` holds your progress, one set per character. `.cache` holds downloaded quest, item and gun data and pictures and can be deleted at any time.

Quest, map and price data and pictures come from [tarkov.dev](https://tarkov.dev), refreshed every six hours. Loot rankings are worked out here from container counts and current prices, because Tarkov does not publish drop odds.

Map viewer: Leaflet (BSD-2). Interface: Preact and htm. QR code: qrcode-generator (MIT). Fonts: Barlow (OFL).

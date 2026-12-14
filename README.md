# Neighbourhood — shared engine

This folder splits the game into a reusable core (`shared/`), one folder per
world (`worlds/`), and a small relay server (`server/`) so two PCs on the
same home network can visit each other's worlds.

```
shared/
  inventory.js        coins, wardrobe, squishie bag — travels between worlds
  player-movement.js  turns keys/gamepad into a move direction + speed
  network.js          talks to the relay server (optional, never blocks play)
  chat.js             the Private / Public chat toggle
worlds/
  margot/
    index.html         the page you open to play
    world.js            Margot's neighbourhood: buildings, NPCs, shops, story...
server/
  relay.js             the Node + Socket.IO relay for two-PC play
  package.json
```

## Playing solo

Just open `worlds/margot/index.html` in a browser (double-click it, or drag
it in). You'll land on a title screen first — pick a save slot to play.

## Save slots

There's a title screen now, shown every time the game is opened. It lists 4
save slots:

- An **empty slot** has a name box and a "Start New Game" button — type a
  name (e.g. a sibling's name, or a second save for Margot herself) and
  start fresh. Each slot is a completely separate save: its own coins,
  inventory, day/time, friendships, everything.
- An **occupied slot** shows the name it was given plus a quick summary
  (day, time, Girlblox), with **Play** and **Delete** buttons. Delete asks
  you to click twice ("Really delete?") before it actually erases that
  slot, so it's hard to do by accident.

The game still autosaves itself to whichever slot you're playing (on pause,
and periodically), and the "New Game" button inside the in-game pause menu
still erases progress the same way as before — it just now erases the
current slot specifically and drops you back on the title screen, rather
than wiping the only save there used to be.

## Playing across two PCs on your home network

1. **On one PC** (the "host" for this session — doesn't have to be the same
   PC every time):
   ```
   cd server
   npm install
   npm start
   ```
   It'll print something like:
   ```
   Relay server running on port 3000
   On the OTHER PC, set window.RELAY_URL in index.html to one of:
     http://192.168.1.42:3000
   ```
2. **On that same PC**, open a browser to
   `http://localhost:3000/worlds/margot/index.html` — it auto-detects the
   relay (no editing needed) and you'll see a toast saying you're connected.
3. **On the other PC**, open a browser to
   `http://192.168.1.42:3000/worlds/margot/index.html` (using the address
   the server printed). It's served straight from the host PC, so there's
   nothing to install on the second PC.

Both players will see each other walking around, with a name tag over each
visitor. Position updates are relayed about 12 times a second, which is
plenty for a home LAN.

### Visiting a different world

Add `?world=<name>` to the URL to join a specific world's "room" on the
relay, e.g. `...index.html?world=son`. Everyone with the same `world` value
sees each other; different worlds don't see each other's avatars. (Each
world is still its own separate HTML/JS, simulated locally by each player's
own browser — the relay only passes along position, wardrobe and chat, not
the world's NPCs or day/night cycle.)

### Chat: Private vs Public

There's now a small toggle button next to the microphone button:

- **💬 Private** (default) — exactly as before: talking to whoever's
  standing near you in the game.
- **🌍 Public** — broadcasts to every connected player, in every world, not
  just people near you or in your world. Click the button to switch; it's
  remembered per message, so you can send one public "hello" and go back to
  private chat for talking to the neighbours.

## The town layout

The neighbourhood is now a proper little grid instead of one long road.
There are two named streets:

- **High Street** — the original main road, now home to a proper shopping
  district all clustered together in the middle (Squish Squish, Coco's
  Café, Pandota, the supermarket, Primarny and H&B Home, one after
  another), with the school, the concert hall, the police station and
  Coco's house further along it, and Olivia, Dotty and Poppy's houses too.
- **Bramble Row** — a brand new second street, running parallel to High
  Street a little way back from it. Freya, Megan and Eve all live here now,
  in the same style of houses, just facing their own street instead of the
  main one.
- **Acorn Walk** — a short connecting street joining the two together, so
  you can actually walk or drive between them rather than them being
  separate islands.

Each street has its own name sign on a little post where it's easiest to
spot it. Houses and shops have all been reshuffled to new spots as part of
this (so if you had directions memorised, they've changed again), and the
two speed-limit signs have been scattered to new, less predictable spots
along High Street — a 40mph zone and a 50mph zone, each well away from the
shops this time. Walking, NPC routines (including Freya, Megan and Eve's
garden/inside routines, which needed their own fix to point at Bramble Row
instead of High Street), the speed trap, shops, school and jail were all
re-tested against the new layout and work the same as before, just in new
spots.

The speed camera's physical sign and the actual trigger point used to sit
about 30 units apart, so getting "caught" could feel like it happened
nowhere near the sign. The sign and camera now share the exact same spot on
the road, and the camera also checks that you're actually on the High
Street (not just at the same distance-along-the-road on Bramble Row), so a
car crossing the same point on the other street can no longer set it off by
mistake.

The car is a bit quicker now too, and the speed trap has been split into
two separate, easier zones spread along the road instead of one strict
20mph zone: a 40mph zone nearer the café, then a 50mph zone further up
towards the school. Each has just one sign and its own camera. The
speedometer (top of the screen while driving) shows your current mph the
whole time.

Getting caught speeding no longer sends you straight to the cell. Fat
Daddy gives you five strikes first, GTA-style: a row of stars under the
speedometer fills up by one star each time a camera catches you over the
limit, with a telling-off toast and a warning line from Fat Daddy each
time. Only the 5th strike actually locks you up — and once you've served
your time (or paid the fine), the strikes reset back to zero. Rude words
are unrelated and still send you straight to the cell as before.

## The Arcade

There's a new neon Arcade building right next to the shopping district,
with a Penny Falls coin-pusher machine inside. Press E near the machine to
play — it opens right there, no loading screen.

- The 50p drops and any coin/note/squishie wins you make inside the
  machine use your **real** coins: a drop really costs you 50 coins, and a
  win really pays out to your actual balance. Squishies you win land
  straight in your Bag, same as any other squishie.
- If you don't have 50 coins, the drop button just flashes and tells you
  so, rather than letting you go into the red.
- There's no separate "collection box" screen for squishies — your
  existing **Bag** button already shows everything you've collected,
  arcade squishies included.

## Random town events

Every few minutes (while you're free to notice — not mid-conversation, not
in a shop, not driving somewhere that would be rude to interrupt), one of
three harmless things happens around the neighbourhood:

- **Squishie Rain** — coins fall from the sky; run underneath to collect
  them.
- **Disco** — the town square lights up and every nearby NPC starts
  dancing on the spot.
- **Beach Ball** — a giant striped beach ball bounces its way down the
  High Street.

They're purely for fun (aside from the free coins in Squishie Rain) and
never repeat back-to-back.

## The Obby

A little jump course ("Obby") now sits just behind the Arcade: six
colourful platforms zig-zagging upward, each one needing a real jump (not
just a walk-on) to reach. The first time you make it to the top you win a
Trophy squishie; after that, every return trip pays out a small coin
bonus instead.

## Daily Spin Wheel

A big, bright prize wheel stands just outside the house. Press E once a
day for a free spin — it lands on free coins, a funny party hat for the
wardrobe, or a mystery squishie. It resets the next in-game day, and tells
you to come back tomorrow if you've already had today's spin.

## Adding a second world (e.g. for your son)

1. Copy `worlds/margot/` to `worlds/<newname>/`.
2. In the new `index.html`, change `window.WORLD_ID = "margot"` to your new
   world's name (or just rely on the `?world=` URL parameter).
3. Edit `world.js` to change the layout, NPCs, shops, etc. — it's a normal
   copy of the game, so anything you'd normally change in a single-file
   version still works the same way.
4. Both worlds share the same `shared/` folder, so a player's coins,
   wardrobe and squishie collection carry over automatically when they visit
   the new world (their appearance and Girlblox balance travel; what's
   actually in each house, shop or NPC roster is still specific to that
   world).

## The family

Margot's house now has a bedroom for everyone: Dad, Holly and Mabel each
have their own room at the back of the house (carved out of the old empty
"Great Room"), alongside Margot's own bedroom. Dad, Holly and Mabel are all
sized just a little smaller than the other characters now, so they fit
through doors properly (Mabel used to be a giant who couldn't fit through
any door — that joke's gone, she lives at home like everyone else now).

There's also a new character, **Wilfred** — Margot's little brother, who
was previously only mentioned in dialogue. He runs around the whole
neighbourhood all day, and talks to Margot (and pipes up on his own,
unprompted, wherever he happens to be) about space and planet facts, things
he's picked up from YouTube Shorts, and a steady stream of dad jokes. He
can't be asked to come along as a companion — he's always off on his own
circuit — but talking to him directly always gets you a fact or a joke,
whatever you actually say to him.

## What's genuinely shared vs. what's still per-world

- **Shared and reused by every world:** the player's coins/wardrobe/squishie
  data (`shared/inventory.js`), the keyboard/gamepad → movement-direction
  logic (`shared/player-movement.js`), the networking client
  (`shared/network.js`), and the Private/Public chat toggle
  (`shared/chat.js`).
- **Still specific to each world's `world.js`:** gravity/ground collision,
  the 3D buildings and NPCs, shops, the day/night cycle, dialogue, voice
  chat (speech recognition/synthesis), the economy's item catalogues, and
  anything else that's really "this neighbourhood's own content." Splitting
  those out further is a reasonable next step if you want it, but moving
  them wouldn't be safe to do blind — they're woven through a lot of the
  game's logic, so it'd need the same careful, tested, one-piece-at-a-time
  approach used for everything else in this game.

## A couple of things to know

- Networking is best-effort: if the relay server isn't running or can't be
  reached, the game just plays solo — nothing will hang or error.
- This gives you **shared appearance, position and chat** between two PCs.
  It does **not** yet synchronise a world's actual simulation (NPCs, shops,
  day/night, saved progress) between two people playing the *same* world at
  the same time — each PC still runs and saves its own copy of that world's
  state. If you want two people to see the *same* NPCs, shop stock, and
  save file live, that's a bigger follow-on project (one PC would need to
  become the authoritative simulation and the other would mirror it), and
  I'd want to scope that with you before building it.

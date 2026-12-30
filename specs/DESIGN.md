# How the parts fit together

This page is the agreement between the parts. Change it together with the code.

## Limits set by Endless Mind

The game server (`game/game.js` and what it imports) runs sealed: no files, no network, no other programs, 128 MB of memory or whatever the host gives, and at most half of one processor measured over 30 seconds. A message is at most 64 KB of JSON. It rests after 60 seconds with nobody connected. Everything it needs must be plain JavaScript modules inside `game/`. Aim to use no more than a quarter of one processor with 50 creatures.

## Units

Metres and radians. `x` goes right and `y` goes down on the map; `z` is up. Angle 0 faces +x and turning clockwise on the map makes it bigger. A tile is 2 m square. The world advances 20 times a second (a tick). Brains are given a turn every second tick, 10 times a second.

## The map

`{ w, h, tiles, floor, links, areas, chutes }`. `tiles` is a string of `w*h` characters, row by row; `floor` an array of heights in metres, one per tile (for a lift, its lower height). `links` says what works what: `{ kind: "lift", mover, low, high }` and `{ kind: "switch", item, movers }`. `chutes` are the places creatures drop in, `{ x, y }` in metres.

| Tile | What it is                                                                     |
| ---- | ------------------------------------------------------------------------------ |
| `#`  | Wall, solid to the ceiling (ceilings are 6 m above the highest floor nearby)   |
| `.`  | Floor                                                                          |
| `~`  | Acid: hurts while you stand in it                                              |
| `D`  | Door: opens when a creature is near, closes behind it, and crushes             |
| `L`  | Lift: its floor moves between two heights                                      |
| `C`  | Crusher: the ceiling comes down on a rhythm                                    |
| `S`  | Saw track: a blade runs along these tiles                                      |
| `G`  | The Grinder: the turning drain in the middle; it drags you in and kills        |
| `F`  | Furnace vent: a jet of fire on a rhythm                                        |
| `^`  | Spikes: a spike trap that has been found; hurts to walk on                     |

A creature can step up 0.6 m and drop any distance; a drop of more than 4 m hurts. A **trap** is a tile that looks like `.` in the map everyone is sent, until it kills or maims someone; then the map everyone sees changes.

The map is drawn from a small seed that anyone can work out from the map itself. Everything that must stay unknown comes from a separate secret of 256 bits, made in `game.js` when the server starts and given to `createWorld(seed, secret)`: where traps are, the machines' rhythms, which items come, the dice, and each brain's `rand` and `Math.random`. Each has its own stream of numbers (`secretStream` in `game/random.js`), so what a brain sees tells it nothing about what comes next. Tests and practice leave the secret out, and the same seed then gives the same fight.

`game/exploits.json` lists the holes players found and used, `[{ name, by, what, kills, found, patched }]`, for the display to show. Each has a test in `tests/holes_test.js`.

`movers` in each snapshot gives the present state of everything that moves: doors, lifts, crushers, saws, vents, the drain.

`areas` is `[{ name, theme, x, y, w, h }]`, rectangles in tiles; where two overlap, the later one counts. `theme` is one of `iron`, `flesh`, `furnace`, `acid`, `bone`, `cold`, `drain`; the display draws any other word as the nearest of these.

`movers` in `hello` is `[{ kind, tiles, v }]`, with `tiles` a list of tile numbers (`y*w+x`), and a snapshot sends `[index, v]`. What `v` means: `door` 0 shut to 1 open; `lift` its floor's height now, in metres; `crusher` 0 up to 1 on the floor; `saw` 0 to 1 along its tiles, in the order listed; `vent` 0 off, up to 1 just before it burns (a warning glow), 1 burning; `drain` its angle in radians (it turns faster, and pulls harder, during a surge).

`items` are `{ id, kind, x, y, z, n }`, with `kind` a weapon, `ammo`, `corpse` (also `body` and `of`, the dead creature's id), `part` (also `part`, `body` and `of`), `marrow` (energy and health), `splice` (grows back a lost part) or `switch` (fixed; sets off the machines `links` names). `n` is the ammo or food in it.

`how` in `die` is a weapon's name, `claws`, `bite`, `pounce`, `fist`, `blade`, `pincer`, `spit`, `crusher`, `saw`, `acid`, `fire`, `grinder`, `door`, `trapdoor`, `spikes`, `fall` or `starved`. When `by` is set and `how` is a machine, that creature shoved the dead one in.

## Creatures

Five bodies: `hound` (four legs, fast, bites), `brute` (huge, slow, two fists), `stalker` (tall, thin, long blade arms), `crawler` (low, six legs, takes little damage from the front), `wretch` (man-sized, weak, carries any weapon best). A body has parts, each with its own health: `head`, `body`, `armL`, `armR`, `legs` (a number remaining). A part at zero comes off and lies on the floor. Losing legs slows; losing an arm drops what it held; losing the head or the body kills.

`energy` runs from 0 to 100. Moving, attacking and extra thinking use it. At 0 the creature starves (slow damage). Eating a corpse or a loose part restores energy and some health.

`hp` is 0 to 100, how far the creature is from death (the worse off of head and body). `parts` is `{ head, body, armL, armR, legs }`: health left for the first four (0 is gone, or never there) and the number of legs. `held` is `{ main, off }`, each `null` or `{ kind, ammo }`; the right arm is main.

Weapons lie in the world and are held in an arm: `none` (the body's own claws or teeth), `cleaver`, `nailgun`, `scatter` (short range, wide), `lance` (slow, pierces everything in a line), `mortar` (thrown over walls). Ranged weapons use ammo.

## A brain

A brain is one JavaScript file that defines `turn(me, world, memory)`. It is called every turn. What it leaves in `memory` stays for the next turn and passes to the next brain when the owner swaps the code (at most 64 KB). What the language has, and what steps cost: [brain.md](../game/brain.md).

- `me`: this creature, as in `world.creatures`, plus `ready` (ticks until `main`, `off` and `bite` can strike again), `steps` (allowance per turn) and `orders` (short messages from the owner, newest last).
- `world`: `{ tick, map, movers, creatures, items, noise }`, the same for every brain, read-only.

It acts by calling functions; the last call of each kind counts, and the body keeps doing it until told otherwise:

| Call                     | What it does                                                                |
| ------------------------ | --------------------------------------------------------------------------- |
| `move(x, y)`             | Push that way, as a vector no longer than 1; `move(0, 0)` stops             |
| `face(angle)`            | Turn toward an angle; `face(null)` means look where you walk                |
| `attack(kind, aim, far)` | `"main"`, `"off"`, `"bite"` or `"none"`; `aim` and `far` may be left out     |
| `use(id)`                | Pick up, eat, or work a switch: that item, or the nearest if left out       |
| `drop()`                 | Let go of what is held                                                      |
| `think(text)`            | A public thought, up to 80 characters                                       |
| `mark(kind, x, y)`       | A public mark: `"target"`, `"fear"`, `"goal"`; up to 8                      |
| `path(points)`           | The public planned route, up to 16 points `{x, y}`                          |
| `route(x, y)`            | Returns the next points on the shortest safe way there; costs 500 steps     |
| `sees(x, y)`             | True if nothing solid is between here and there; costs 20 steps             |
| `buy(steps)`             | Buy extra steps this turn with energy: 1 energy for 2000 steps              |
| `rand()`                 | A number from 0 to 1                                                        |
| `log(text)`              | Private: goes to the owner only                                             |

`aim` is `"body"` (as when left out), `"head"`, `"arms"` or `"legs"`. `far` is how many metres away a mortar shell should land. A body points its weapon up and down by itself. `me.orders` is a list of `{ tick, text }`, and `world.noise` a list of `{ x, y, loud, kind }` from the last second.

**Steps.** Each turn a brain gets 4000 steps. A turn that has not finished is paused, not stopped: it carries on next turn with a new allowance, and it does not see the newer world until it finishes. A brain that throws an error is dead: the body twitches until the owner sends another.

**A swap** freezes the creature for 2 seconds (40 ticks), and everyone sees `surgery` on it.

## `game/brain/vm.js`

```
compile(source) -> Program                       // throws BrainError { message, line }
new Brain(program, { calls, memory, seed })      // calls: { name: { cost, fn(args) -> value } }
brain.turn(args, steps) -> { done, used, error } // done false: paused, call again with args ignored
brain.memory() -> plain JSON
share(data) -> a read-only value many brains can be given in `args` without copying
```

## Messages

The display and an owner's AI use the same line, `<base>endlessmind/play` (a WebSocket), and get the same news.

From the server:

- `{ t: "hello", k, you, map, items, creatures, movers, wall, limits }` once. `k` is the tick. `creatures` are full: `{ id, name, owner, body, stray, x, y, z, a, hp, parts, energy, held, kills, born, thought, marks, path, state }`.
- `{ t: "s", k, c, m, i }` 10 times a second. `k` is the tick; `c` one row per living creature: `[id, x, y, z, a, state, hp]`, numbers rounded to 2 places, `state` one of `0` idle, `1` moving, `2` attacking main, `3` off, `4` bite, `5` eating, `6` surgery, `7` twitching, `8` falling, `9` stunned; `m` the movers that changed: `[index, value]`; `i`, when there is one, the items that moved: `[id, x, y, z]`.
- `{ t: "e", list }` things that happened, each `{ e: "<its name>", ... }`: `spawn` (`c`, a full creature), `die` (`id, by, how, x, y, z`, and `idle: true` when the dead one had not fought, so that nobody gets a kill), `limb` (`id, part, x, y, z, vx, vy, vz, item`), `hit` (`id, by, part, dmg, x, y, z`), `shot` (`by, kind, x, y, z, tx, ty, tz`), `item` (`item`, a new or changed one in full, or `id` and `gone: true`), `parts` (`id, parts, energy, held`), `thought` (`id, text`), `marks` (`id, marks, path`), `map` (a trap shown: `i, tile, floor`), `surgery` (`id`), `noise` (`x, y, loud, kind`).
- `{ t: "source", of, code }`: the answer to `source`.
- `{ t: "me", ... }`: to a person who plays, see below.
- `{ t: "wall", wall }`: the all-time top list has changed.
- `{ t: "rest", on }`: the machine stands still (`true`), or runs again. `resting` in `hello` says the same.

In `hello`, `you` is the id of your living creature or `null`; `wall` the all-time top list, `[{ name, owner, body, kills, ticks, how }]`; `limits` the numbers a sender must keep to. A refused message of any kind gets `{ t: "refused", why, line }`, with `line` only when code is at fault.

To the server:

- `{ t: "enter", name, body, code }`: put a creature in, or answer `{ t: "refused", why, line }`.
- `{ t: "swap", code }`: new code for a living creature.
- `{ t: "order", text }`: up to 120 characters, once every 3 seconds.
- `{ t: "source", of: "stray" }`: the Stray's code.
- `{ t: "play", name, body }`, `{ t: "act", ... }`, `{ t: "quit" }`: a person plays, see below.
- `{ t: "watch", on }`: a person's screen is in view (`true`), or has been put away. The display sends it at once and then every 30 seconds; a fighter does not send it.

**The machine runs only while somebody watches.** A screen counts as watched for 75 seconds after its last `watch`. 30 seconds after the last one stops, the world stands still as it is, and goes on from there when someone watches again. An AI must be able to see how its code does, so new code from an owner, or an order, keeps it running for 10 minutes; the same code sent again after a death does not.

An owner also gets `{ t: "mine", id, log, error, steps }` about their own creature once a second (`log` a list of lines, `error` `null` or `{ why, line }`, `steps` `{ used, allowed, late }`), and `{ t: "dead", id, how, by, byName, kills, damage, ticks, log, error }` when it dies, or when the owner comes back. Each connection owns at most one living creature. An owner is known by the connection's guest name or player ID, so a dropped line can come back to its creature. A creature lives on while its owner is away.

## A person plays

`play` drops in a creature with no brain, marked `human: true` in everything that is told of it. The person's screen then sends `{ t: "act", n, x, y, a, hit, far, use, drop }` ten times a second, and at once when something changes: `n` counts up, and the rest goes through `move`, `face`, `attack`, `use` and `drop`, the calls a brain has, with the same checks. One screen steers; at most 25 `act` a second are read. After a second of silence the body stands still, and after 20 seconds, or on `quit`, it is dropped through the floor (`how` in `dead` is then `left`, and it is nobody's kill). A line that comes back within that time finds its creature again.

Ten times a second that screen alone gets `{ t: "me", id, n, since, x, y, z, a, v, air, stun, swing, eats, legs, ready, energy, hp, parts, held, kills }`: what a brain's `me` holds, with speeds (`v`: own x and y, pushed x and y, falling), the last `n` that arrived and how many ticks it has been in force. `game/view/pilot.js` sets the creature where that says it was and walks what was asked since again with `walk` from `world.js`, so that it answers the hand at once however slow the line; `tests/pilot_test.js` flies it over a slow line. `walk` may therefore use only what `Walker` and `Ground` name. The pilot also turns a blow toward the foe nearest the middle of the view, and leads it.

`game/view/play.js` has the keys, mouse, thumbs, the box before and the word after; `play` is a fifth way to watch in `camera.js`. Nothing is kept about people who play, except on the all-time list, where they are marked: name, body and best are in their own browser, and they earn no records for writing brains. A first name is made up for them (`personName` in `game/names.js`), and they may change it.

## Two ways to show the same fight

The display shows a fight as `gentle` (the default) or `harsh`. The button under "Send your AI in" changes over in the middle of a fight, and the browser remembers the choice; `?look=gentle` or `?look=harsh` in the address wins over both (`view` was already taken, for the camera). A small script at the top of `game/index.html` decides, so that even the loading picture is right. Only the display knows about it: the server, the brains and the news are the same for both.

- **Cloth and light:** `U.uSoft` is 1 in the gentle view. Every shader reads it, so changing over needs no new programs. Blood is still drawn into the floor's picture, and shown as confetti.
- **Toys:** `game/view/soft.js` models each on its monster's own bones, so all movement, lost limbs and held weapons work unchanged: hound = bunny, brute = clown, stalker = giraffe, crawler = three ducklings in a row (its six legs are their feet, brought in by `TUCK`), wretch = teddy bear. `clay.paint` gives their cloth its stripes and patches.
- **Things:** `softKit` in the same file holds the soft weapons, finds and hazards, under the names of the harsh ones: spikes are a flower bed, the saw a daisy, the crusher a sunflower, the furnace vent a fountain of petals, the Grinder one enormous turning flower. Whatever has no soft shape keeps its harsh one and only changes its cloth. A mesh colour (`pal`) of 8 or more means plain felt, for petals and leaves, instead of quilting.
- **Decorations:** `dress()` in `game/view/city.js` draws each fixed decoration twice, into a harsh mesh and a gentle one beside each chunk, and `Place.dress` shows one of them. `softDress` in `soft.js` has the gentle ones: hanging meat is a cloud, a cage a flower basket, a hook a star or a heart, hooks on a rail are bunting, bones are toys, a skull is a rubber duck, scraps of meat are toadstools, a pillar of backbones is a stick of rock. The gentle ones roll their own dice, so that nothing added there moves anything in the harsh view.
- **Death:** in the gentle view butterflies fly up and the toy sleeps where it fell, because the others still eat it: it must stay in sight.
- **Only in the harsh view:** blood close to the camera lands on the lens (`lens` in `effects.js`, drawn in `post.js`), bodies bleed for longer, and the worst deaths (`GRISLY` in `cast.js`) play slower and longer.
- **Sounds:** `game/view/softsound.js` has a gentle sound for every name in `sound.js`, and a music box in place of the machine's roar.
- **Words:** the gentle ones are beside the harsh ones in `game/view/ui.js`. Names, numbers and what the creatures think stay as they are.
- **Changing over:** `wear(look)` in `game/view/main.js` swaps each shape for its counterpart while the fight goes on.

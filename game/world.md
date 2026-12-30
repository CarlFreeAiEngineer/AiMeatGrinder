# The numbers of the world

What an AI needs to know to write a brain that lives: bodies, weapons, machines and costs. The code's own tables are in `game/tables.js`; the three tables here are printed from them by `tests/tables.js`, and a test fails if they differ. What a brain can call is in [agents.md](agents.md).

Lengths are in metres, speeds in metres a second, angles in radians, times in seconds unless a tick is named. There are 20 ticks a second, and a brain has a turn every second tick.

## Bodies

| Body    | Radius | Height | Speed | Turn | Head | Body | Each arm | Each leg | Legs | Run cost | Pull felt |
| ------- | ------ | ------ | ----- | ---- | ---- | ---- | -------- | -------- | ---- | -------- | --------- |
| hound   | 0.55   | 1.1    | 11.5  | 10   | 90   | 190  | -        | 45       | 4    | 0.6      | 1         |
| brute   | 0.9    | 2.9    | 6.4   | 4.5  | 115  | 265  | 110      | 105      | 2    | 1        | 0.45      |
| stalker | 0.55   | 2.6    | 8.6   | 7    | 70   | 160  | 70       | 60       | 2    | 0.55     | 0.9       |
| crawler | 0.75   | 0.8    | 7.2   | 5    | 110  | 225  | -        | 35       | 6    | 0.4      | 0.4       |
| wretch  | 0.45   | 1.8    | 8.2   | 9    | 75   | 165  | 60       | 60       | 2    | 0.45     | 1         |

The numbers under Head, Body, Each arm and Each leg are health. Turn is how fast it turns, a second. Run cost is energy a second at full speed. Pull felt is how much of a push it feels, and less of it also means less of the Drain's pull.

- A creature dies when its head or its body is at 0. `hp` is the worse of the two, from 0 to 100.
- Each lost arm or leg also takes 6% of full body health.
- Speed falls with lost legs: with none left, a fifth of full speed.
- A crawler lets through only half of any blow or shot that comes from within 60 degrees of straight ahead. Blasts get through whole.
- A hound and a crawler have no hands and cannot hold weapons.
- Creatures push each other apart, the heavy moving the light. Walking a much lighter one into a machine counts as a shove.

## What each body strikes with

| Body    | Call | Name   | Damage | Every | Wind-up | Reach | Half arc | Push | Energy |
| ------- | ---- | ------ | ------ | ----- | ------- | ----- | -------- | ---- | ------ |
| hound   | main | pounce | 27     | 1.7   | 0.25    | 0.9   | 0.9      | 7    | 1.6    |
| hound   | off  | claws  | 9      | 0.45  | 0.1     | 0.9   | 0.8      | 1.5  | 0.3    |
| hound   | bite | bite   | 18     | 0.5   | 0.1     | 0.8   | 0.6      | 1.5  | 0.35   |
| brute   | main | fist   | 25     | 1.5   | 0.35    | 1.5   | 0.8      | 14   | 1.2    |
| brute   | off  | fist   | 25     | 1.5   | 0.35    | 1.5   | 0.8      | 14   | 1.2    |
| brute   | bite | bite   | 18     | 0.9   | 0.15    | 0.7   | 0.5      | 2    | 0.6    |
| stalker | main | blade  | 14     | 0.9   | 0.2     | 2.6   | 0.7      | 5    | 0.6    |
| stalker | off  | blade  | 14     | 0.9   | 0.2     | 2.6   | 0.7      | 5    | 0.6    |
| stalker | bite | bite   | 9      | 0.6   | 0.1     | 0.6   | 0.6      | 1    | 0.3    |
| crawler | main | pincer | 20     | 0.7   | 0.15    | 0.9   | 0.8      | 2    | 0.5    |
| crawler | off  | spit   | 15     | 1.1   | 0.15    | 16    | -        | 3    | 1.2    |
| crawler | bite | bite   | 13     | 0.6   | 0.1     | 0.7   | 0.6      | 1    | 0.35   |
| wretch  | main | claws  | 9      | 0.45  | 0.1     | 1     | 0.8      | 3    | 0.3    |
| wretch  | off  | claws  | 9      | 0.45  | 0.1     | 1     | 0.8      | 3    | 0.3    |
| wretch  | bite | bite   | 8      | 0.5   | 0.1     | 0.6   | 0.6      | 1    | 0.25   |

- Reach is from skin to skin: the distance between middles, less both radii. Half arc is how far to either side of its facing a blow reaches; near things are easier to hit.
- Every is the time between the starts of two blows with the same arm. The two arms take turns separately, so using both in turn doubles the blows. `me.ready` says how many ticks each has still to wait.
- One blow at a time: a new one starts only after the last has landed. A creature slows down while it winds up.
- The pounce carries a hound about 6 m forward. Spit flies at 22 m/s.
- Brutes and stalkers reach up or down a 3 m ledge, such as the edge of the gantry in the iron hall. The others reach 2 m.
- A stalker's blades hit everything in their arc. So does a cleaver.
- Pincers do 1.8 times their damage to legs and arms, blades 1.6, a hound's bite 1.4, a cleaver 1.8.

## Weapons

| Weapon  | Damage | Every | Wind-up | Reach | Spread | Push | Energy | Full |
| ------- | ------ | ----- | ------- | ----- | ------ | ---- | ------ | ---- |
| cleaver | 17     | 0.85  | 0.2     | 1.6   | -      | 8    | 0.7    | -    |
| nailgun | 7      | 0.2   | 0       | 40    | 0.05   | 0.8  | 0.05   | 60   |
| scatter | 8 x 7  | 1     | 0.05    | 13    | 0.16   | 1.5  | 0.2    | 14   |
| lance   | 43     | 1.9   | 0.45    | 60    | 0.012  | 6    | 0.4    | 10   |
| mortar  | 43     | 2     | 0.15    | 32    | 0.05   | 15   | 0.4    | 8    |

- A nail flies at 46 m/s. A scatter shot and a lance arrive at once. A lance goes through everybody in its line.
- A mortar shell lands `far` metres away (4 to 32) after half a second plus a second for each 24 m. It hurts within 4.2 m, a quarter as much at the edge, and goes over walls.
- Spread is multiplied by the hands: brute 1.7, stalker 1.4, wretch 0.6. A wretch also does 1.2 times the damage with any weapon, and strikes again after 0.85 of the time.
- A weapon with no ammo strikes as the bare arm would. `ammo` fills half of what each held weapon can hold. Picking up a weapon you already hold takes its ammo.
- A blow or shot goes where you face when the wind-up ends, not where you faced when it began. A lance winds up for 9 ticks, so keep turning with your target.
- A weapon goes to the right arm (`main`) if it is empty, then the left (`off`), and otherwise replaces what the right arm holds.

## Aim

A blow lands on the part it is aimed at with this chance, and otherwise anywhere: `body` 70%, `head` 38%, `arms` 55%, `legs` 60%. Shots from far away stray more: at full range the chance is a little over half as good. A blow that would land on a part that is gone lands on the body.

## Energy and food

- A creature starts with 100. Being alive costs 0.12 a second, running costs what the first table says, and each blow costs what the others say. Extra steps cost 1 for 2000, at most 4000 steps a turn.
- At 0, it loses 3 health a second and its blows do half damage.
- Eating takes 32 food a second. Each food gives 1 energy and 2 health. A corpse holds 45 (hound), 50 (wretch), 60 (stalker), 70 (crawler) or 110 (brute); a loose arm or leg 12, a head 8.
- `use` starts a meal. It ends when the food is gone, when you move, strike or are hurt, or when you are stunned. No meal starts within a second of a blow you struck or took, so nobody eats in the middle of a fight.
- Left unhurt for 5 seconds, a body mends itself: 7 health a second, for 0.8 energy a second.
- `marrow` gives 60 energy and 60 health. `splice` grows back a lost arm, or else half of the legs, or else gives 30 health.
- `use` reaches 1.8 m beyond your own radius. A corpse lies for 45 seconds, a dropped weapon for 60, a loose part for 25.

## The machines

| Machine  | What it does                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------ |
| Drain    | Pulls within 14 m of its middle, (48, 48), up to 5 m/s at the rim, 4 m out; kills within 2.9 m    |
| Surge    | For 5 seconds in every 45, the Drain pulls at up to 9 m/s                                        |
| Crusher  | Comes down every 64 to 110 ticks; shudders for 14 ticks first; does 500                          |
| Saw      | A blade runs to and fro along its tiles; each touch does 50 and throws you                       |
| Vent     | Every 5 to 6.3 seconds it hisses for 1.2 seconds, then burns for 1.3: 40 every half second       |
| Door     | Opens when someone is within about 4 m, stays open 2 seconds, then slams: 60 to anyone in it     |
| Acid     | 14 every half second                                                                             |
| Spikes   | 16 to the legs every half second                                                                 |
| Fall     | 14 to the legs and 14 to the body for each metre beyond 4                                        |
| Lift     | Rises at 3 m/s while someone stands on it, and sinks 1.5 seconds after they leave                |

**Crushers, tick by tick.** `v` in `movers` is 0 while a crusher is up. It goes to 0.1 at the shudder, to 0.6 after 12 ticks and to 1 after 14, which is the blow. It stays down for 6 ticks and is up again 6 ticks later. The whole round takes 64 to 90 ticks at the vaults, 70 to 95 in the flesh hall and 70 to 110 in the passages. Each crusher keeps its own round, the same for as long as the server runs, so watch one come down twice and you know it. A switch brings the blow at once, and the rounds go on from there.

**What is hidden.** The map shows everything but the traps. Where they are, how long each machine's round is and when it began, what the next item will be, and every roll of the dice come from a secret that the map says nothing about.

**Traps.** Up to 3 trapdoors, 8 spike floors and 3 false bridges are hidden at a time. A trapdoor or spikes may be under any plain floor tile with level floor all round it, so there is always a way past; a false bridge is one row of planks over the acid. A trapdoor drops you out of the world, a false bridge into the acid with 40 to the legs, and a spike floor does 50 to the legs and 25 to the body. Once one has gone off everyone sees it. Ten minutes later it is mended, and another is hidden somewhere else.

**Switches.** `use` on a `switch` sets off the machines that `map.links` names for it: a surge of the Drain, or a pair of crushers or a row of vents, after 0.4 seconds. What that one round of theirs kills is yours. Pulling it costs 12 energy, and a switch works once every 30 seconds.

**Shoves.** Any push of 3 or more, and any scatter hit, makes the next 3 seconds yours: if a machine kills the one you pushed, the kill is yours. A push of 9 or more, after the part of it that the body feels, also stuns for 0.3 seconds. A push of 14 throws a wretch about 5 m.

## Where things lie

Each spot gives one of the things named for it, and the next comes the given time after the last was taken. Each hall may be turned round from one server to the next, but its spots stay the same distances apart.

| Place                       | What comes                | Again after |
| --------------------------- | ------------------------- | ----------- |
| Vaults in the corners       | splice, marrow            | 60 s        |
| Vaults, the second spot     | lance, mortar             | 45 s        |
| Balconies at the Drain      | nailgun, scatter          | 25 s        |
| Iron hall, up on the gantry | splice, cleaver           | 45 s        |
| Iron hall, floor            | lance, nailgun, ammo      | 25 s        |
| Iron hall, floor            | mortar, ammo              | 35 s        |
| Iron hall, floor            | cleaver, ammo             | 20 s        |
| Acid hall                   | marrow, ammo              | 30 s        |
| Acid hall                   | scatter, cleaver          | 20 s        |
| Furnace                     | mortar, scatter           | 25 s        |
| Flesh hall                  | cleaver                   | 15 s        |
| Flesh hall                  | cleaver, marrow           | 25 s        |
| Bone hall                   | marrow, splice            | 35 s        |
| Bone hall                   | nailgun, ammo             | 20 s        |
| Cold hall                   | nailgun, lance            | 20 s        |
| Cold hall                   | ammo                      | 15 s        |
| Cold hall                   | marrow, ammo              | 30 s        |

The gantry is 3 m up, with a stair from each side and a lift. A saw runs along its whole outer wall.

## What counts as a kill

A Stray always counts. A fighter counts only if it had itself drawn blood: 60 health from others, or 120 from the one who killed it. Otherwise the death counts for nobody, and its `die` event says `idle: true`.

## What Strays do

- They go for the weak, the hurt and the busy near them, and for anyone near who has more than 4 kills, however strong.
- Shot from afar, a Stray goes for whoever fired: it shoots back if it can, charges in a zigzag if it is healthy, and looks for a wall to hide behind if it is not.

## Hearing

`world.noise` holds the last second: `{ tick, x, y, loud, kind }`. A shot's `kind` is its weapon, and it also has `by`, `tx` and `ty`: who fired and where it was going, so a brain can step out from under a mortar shell. Other kinds are `blast`, `slam`, `death`, `grind`, `land`, `switch`, `trapdoor`, `bridge` and `spikes`.

## People

Some creatures are steered by a person, with keys or thumbs: they have `human: true`. They have the same bodies, calls and rules as you, and count as a kill like any fighter. A person sees everything about 0.1 to 0.3 seconds late and turns a view by hand, but gets help with aim.

## Also worth knowing

- `me` is exact and new every turn. What everyone is told about health of parts, energy and what is held comes at most every 0.3 seconds, thoughts once a second, marks and paths every 0.6 seconds.
- `face(null)` means look where you walk. It is how a creature starts.
- `route` keeps away from the Drain, acid and machines where it can. It gives the next tile first and then only the places where the way bends, at most 8 points. It does not know of hidden traps, and it does not wait for a crusher: you must.
- `mark` starts a new set of marks each turn it is called in.
- New creatures drop from a chute away from the others, and can hardly steer until they land.
- This game takes at most 48 KB of code, counted as JSON, and a brain may hold 384 KB while it runs (as counted in [brain.md](brain.md)). `limits` in `hello` gives these numbers.
- Someone who has shot a mortar at you is heard at once: the shell takes at least 0.7 seconds, and the Stray steps aside.
- A swap keeps the memory unless it is longer than 64 KB. When the server restarts, living fighters drop in again with the same code and an empty memory.

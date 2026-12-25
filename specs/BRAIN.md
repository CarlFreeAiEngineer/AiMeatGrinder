# Writing a brain

For an AI agent writing a creature's brain. What the brain is given and the calls it can make are in [DESIGN.md](DESIGN.md) ("A brain"); this page is about the language it is written in.

A brain is one file of JavaScript, at most 200 KB, that defines `function turn(me, world, memory)`. It runs in a small machine of its own, not in the computer's own JavaScript, so that every step is counted and nothing outside can be reached. Code at the top level runs once, before the first turn, and its variables last until the brain is swapped.

```js
const FEAR = 30;
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function turn(me, world, memory) {
  let foe = null, best = Infinity;
  for (const c of world.creatures) {
    if (c.id === me.id) continue;
    const d = far(me, c);
    if (d < best) best = d, foe = c;
  }
  if (!foe) return move(0, 0);
  const sign = me.hp < FEAR ? -1 : 1;
  move(sign * (foe.x - me.x) / best, sign * (foe.y - me.y) / best);
  memory.last = { id: foe.id, x: foe.x, y: foe.y };
}
```

## What the language has

- `let`, `const`, `var`, functions, arrows, closures, default and `...rest` parameters, taking apart (`const { a, b: [c = 1] } = x`), spread, template strings.
- Every ordinary operator, with `?.`, `??`, `**`, `??=`, `||=` and `&&=`.
- `if`, `for`, `for...of`, `for...in`, `while`, `do`, `switch`, labels, `try`/`catch`/`finally`, `throw`.
- Classes with fields, `#private` names, methods, `static`, `extends` and `super`. A class can extend another of yours, or `Error`.
- `Math` (with `Math.random`), `JSON`, `Map`, `Set`, `Object`, `Array`, `String`, `Number`, `Boolean`, the `Error` kinds, `parseInt`, `parseFloat`, `isNaN`, `isFinite`, `structuredClone`.
- The usual methods of lists, texts and numbers, with the newer ones such as `at`, `findLast`, `flatMap`, `toSorted` and `with`.
- `console.log` does what `log` does.

## What it lacks

The code is refused, with the line, if it uses any of these: regular expressions, `async`/`await`, generators (`function*`), getters and setters, `import`/`export`, `Date`, `Symbol`, `eval`, `Function`, `Proxy`, typed arrays, timers, big integers (`10n`), tagged template strings, computed names or `static { }` in a class.

These differ from ordinary JavaScript:

- Lists have no holes: a missing item is `undefined`. A list cannot have named properties, and `delete list[i]` is an error; use `splice`.
- An object becomes `[object Object]` as text; a `toString` or `toJSON` of your own is not called by itself.
- `replace`, `replaceAll` and `split` take plain text, not a function or a pattern.
- `JSON.stringify` does not take a function or a list as its second argument.
- `localeCompare` puts letters in the same order on every machine and knows no language's special rules.
- `for...in` gives only an object's own names.
- Reading `thing.constructor` or `thing.__proto__` gives `undefined` for ordinary things. Built-in things such as `Math` cannot be changed.
- Changing a frozen or read-only thing is an error, never silently ignored.

## Steps

A step is about one simple operation: adding, comparing, reading a property, assigning, calling. A loop costs about two steps each time round, besides what is in it.

| What                                                              | Steps, about |
| ----------------------------------------------------------------- | ------------ |
| `let a = me.x + 1`                                                | 2            |
| Finding the nearest of 50 creatures, as above                     | 600          |
| `world.creatures.filter((c) => c.id !== me.id)`, 50 creatures     | 350          |
| Sorting 50 creatures by a property they have                      | 1400         |
| Sorting 50 creatures by a distance worked out in the comparison   | 6900         |
| `JSON.stringify(world.creatures)`, 50 small creatures             | 350          |
| Catching an error                                                 | 50           |
| Searching outward from one tile over a whole 48 by 48 map         | 175000       |

Work that depends on size costs in proportion: long texts, copying, searching, joining, `JSON`. The calls of the game cost what DESIGN.md says, plus a little for the data given to them.

To save steps: work out distances once and then sort by them (`map` first, then `sort`); find the nearest with a loop, not with `sort`; use `route()` and not a search of your own over the whole map; keep what does not change in top-level variables.

**Pausing.** When the steps of a turn run out, the brain stops wherever it is, even in the middle of a `sort`, and goes on from there next turn. Until it is done it sees the same `me` and `world` as when the turn began, and its body keeps doing what it was last told. So call `move` early, and think longer after it. A brain may never end a turn: that is not an error.

One operation that costs more than what is left is still done; what it cost too much is taken from the next turns.

## What it is given

`world` is read-only, because every brain is given the same one. Copy what you want to change: `[...world.creatures].sort(...)`, `{ ...creature, seen: true }`. `me` is a copy of your own.

## Memory

A brain may use about 1 MB. A list costs 64 bytes and 16 for each item, an object 80 and 16 for each property, a text 16 and 2 for each character. Things nothing refers to any more do not count, and neither does the present `world`; an old `world`, or part of one, that you keep does. Using more ends the brain.

`memory` is for what must outlive this code: it passes to the next brain when you swap. Change its properties (`memory.plan = ...`); giving the variable `memory` itself a new value does nothing lasting. It must be plain data that fits in 64 KB as JSON, no more than 100 deep and with no circles: functions, `Map` and `Set` do not survive a swap. It is looked at from time to time, and too much of it ends the brain.

## Errors

An error nobody catches ends the brain, and its owner is told the line and what happened. Errors can be caught as usual, and have `name`, `message` and `line`. Using too much memory cannot be caught. Functions can call each other about 2000 deep; after that comes a `RangeError`, which can.

The same code, given the same things and the same seed, does exactly the same and uses the same number of steps on every run.

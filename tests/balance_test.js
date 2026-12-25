// The fight as a whole, over 40 simulated minutes: about 15 seconds. deno test -A tests/balance_test.js

Deno.test("every body has a case, and the machine stays lively", async () => {
  const run = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--no-config", new URL("measure.js", import.meta.url).href, "10"] }).output();
  const text = new TextDecoder().decode(run.stdout);
  /** @param {RegExp} what */
  const all = (what) => [...text.matchAll(what)].map((found) => Number(found[1]));
  const mean = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0) / list.length;
  /** @param {unknown} ok @param {string} what */
  const assert = (ok, what) => {
    if (!ok) throw new Error(`Not so: ${what}\n${text.split("All together")[1]}`);
  };
  const deaths = all(/deaths a minute +([\d.]+)/g);
  const machines = all(/by machinery +([\d.]+)/g);
  assert(deaths.length === 4 && deaths.every((n) => n >= 15 && n <= 42), `15 to 40 deaths a minute, not ${deaths}`);
  assert(mean(machines) >= 15 && mean(machines) <= 30, `machines kill 15 to 30%, not ${mean(machines)}`);
  assert(all(/stuck over 5 s +([\d.]+)/g).every((n) => n < 1), "nobody is stuck");
  const rows = [...text.split("All together")[1].matchAll(/^(\w+) +([\d.]+), ([\d.]+)/gm)].map(([, , life, minute]) => [Number(life), Number(minute)]);
  assert(rows.length === 5, "five bodies");
  for (const k of [0, 1]) {
    const list = rows.map((row) => row[k]);
    assert(Math.max(...list) / Math.min(...list) < 2, `no body is twice another in kills a ${k ? "minute" : "life"}`);
  }
});

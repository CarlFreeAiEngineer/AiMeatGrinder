// The writing on the glass. Every name and thought comes from strangers, so all of it is set as plain text.
import { brandOf } from "./creature.js";
import { U } from "./glsl.js";
import * as THREE from "./lib/three.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
// Even on browsers where tapping a button leaves it unfocused, close back to that button.
function openDialog(id, button) {
  button.focus({ preventScroll: true });
  const dialog = $(id);
  dialog.showModal();
  dialog.firstElementChild.scrollTop = 0;
}

const HOW = {
  claws: "clawed open", bite: "bit through", pounce: "pounced on", fist: "flattened", blade: "sliced", pincer: "snipped", spit: "dissolved", cleaver: "butchered", nailgun: "nailed", scatter: "shredded", lance: "ran through", mortar: "blew up",
  crusher: "fed the crusher", saw: "fed the saw", acid: "drowned in acid", fire: "cooked", grinder: "fed the Grinder", door: "shut the door on", trapdoor: "dropped", spikes: "spiked", fall: "threw down", starved: "starved",
};
const ALONE = { crusher: "was crushed", saw: "met the saw", acid: "melted in acid", fire: "burned", grinder: "went down the Grinder", door: "was caught in a door", trapdoor: "fell through the floor", spikes: "stepped on spikes", fall: "fell to pieces", starved: "starved" };
const HOW_SOFT = {
  claws: "tickled", bite: "nibbled", pounce: "leapt on", fist: "booped", blade: "ballooned", pincer: "flapped at", spit: "quacked at", cleaver: "pillow-fought", nailgun: "blew bubbles at", scatter: "surprised", lance: "noodled", mortar: "served pie to",
  crusher: "tucked in", saw: "introduced a daisy to", acid: "gave custard to", fire: "showered with petals", grinder: "sent for a very long nap", door: "closed the door gently on", trapdoor: "sent down the slide", spikes: "gave flowers to", fall: "helped down", starved: "missed snack time with",
};
const ALONE_SOFT = { crusher: "was tucked in by a sunflower", saw: "met a daisy", acid: "went for a swim in the custard", fire: "was showered with petals", grinder: "went for a very long nap", door: "was hugged by a door", trapdoor: "went down the slide", spikes: "stopped to smell the flowers", fall: "needed a sit-down", starved: "missed snack time" };
const SOFT_NAME = { hound: "bunny", brute: "clown", stalker: "giraffe", crawler: "duckling trio", wretch: "teddy bear", cleaver: "pillow", nailgun: "bubble wand", scatter: "party popper", lance: "pool noodle", mortar: "pie launcher", teeth: "nibbles", fists: "big gloves", blades: "balloons", pincers: "little wings", claws: "tickles", "Most kills": "Most hugs", kill: "hug", kills: "hugs" };
/** The word for something in the look now shown. */
const say = (w) => (U.uSoft.value ? SOFT_NAME[w] ?? w : w);
// The butcher's chart: each body's cuts, drawn facing right
const CHART = {
  hound: { body: "M26 26 Q40 16 62 20 L70 34 Q58 46 44 38 L28 40Z", head: "M66 20 L80 14 L97 22 L82 25 L95 31 L78 34 L70 32Z", legs: ["M60 38l6 8-3 12h5", "M66 36l7 9-2 13h5", "M28 38l-7 8 5 12h5", "M36 39l-5 8 5 11h5"], tail: "M26 28 Q14 26 5 34" },
  brute: { body: "M30 16 Q50 2 68 14 L68 40 Q50 50 34 40Z", head: "M66 12 L80 12 L84 20 L78 26 L67 24Z", armL: "M30 18 L18 28 L16 44 L26 46 L30 34Z", armR: "M70 28 L82 34 L88 46 L78 52 L68 40Z", legs: ["M38 43 L36 59 H46 L47 46", "M54 46 L56 59 H66 L64 42"] },
  stalker: { body: "M44 18 L58 15 L58 36 L46 40Z", head: "M56 10 L64 4 L84 13 L66 16 L58 15Z", armL: "M44 19 L32 28 L42 34 Q24 36 12 48 Q24 30 34 31", armR: "M58 20 L66 30 L62 33 Q82 32 94 46 Q80 28 66 27", legs: ["M48 40l7 8-9 5 5 6h6", "M55 38l9 9-7 6 5 6h6"] },
  crawler: { body: "M16 34 Q24 18 46 18 Q64 18 72 32 L66 42 L22 42Z", head: "M70 28 L82 30 L97 26 L86 36 L97 43 L80 42 L70 40Z", legs: ["M26 40l-7 6-3 13", "M34 41l-4 7-2 11", "M44 42l-1 8 0 9", "M52 42l3 7 1 10", "M60 41l6 7 3 11", "M66 39l9 6 4 13"] },
  wretch: { body: "M42 18 Q50 10 60 18 L58 38 L44 40Z", head: "M56 14 L58 4 L72 3 L77 11 L70 17Z", armL: "M42 20 L34 30 L40 42 L45 40 L41 31 L46 26Z", armR: "M60 20 L70 29 L82 28 L82 33 L68 35 L58 27Z", legs: ["M46 40l5 8-7 5 4 6h6", "M54 39l8 8-6 6 4 6h6"] },
};
const NS = "http://www.w3.org/2000/svg";

const PAGES = ["Most kills", "Best ever", "Wall of exploits"];

const maker = ({ owner, human, id }, mine) => (id && id === mine ? "steered by you" : human ? "steered by a person" : madeBy(owner));
const madeBy = (owner) => (owner && owner !== "Guest" ? "made by " + owner : "made by a guest");

export class Glass {
  constructor(watch, sounds, wear) {
    this.w = watch, this.sounds = sounds, this.labels = [], this.shownBody = null;
    for (const [id, mode] of [["b-direct", "direct"], ["b-map", "map"], ["b-follow", "follow"], ["b-eyes", "eyes"]]) $(id).onclick = () => watch.set(mode);
    $("b-prev").onclick = () => watch.next(-1), ($("b-next").onclick = () => watch.next(1));
    $("b-sound").onclick = () => this.sound();
    $("b-look").onclick = async () => {
      const b = $("b-look"), to = U.uSoft.value ? "harsh" : "gentle"; b.disabled = true, (b.textContent = "Changing");
      try { await wear(to); try { localStorage.setItem("look", to); } catch { /* not kept here */ } const u = new URL(location.href); if (u.searchParams.has("look")) u.searchParams.set("look", to), history.replaceState(null, "", u); } finally { b.disabled = false, this.dress(); }
    };
    this.page = 0, (this.wall = []), this.dress();
    // The heading turns the page: those alive now, the best there ever were, the cheats they found
    $("board-t").onclick = () => {
      const b = $("board").classList, small = innerWidth <= 760;
      if (small && !b.contains("open")) b.add("open"), (this.page = 0); else { this.page = (this.page + 1) % 3; if (small && !this.page) b.remove("open"); }
      set("board-t", say(PAGES[this.page])), set("board-n", ""), $("top").replaceChildren(), delete $("top").dataset.page, this.board(this.w.cast);
    };
    $("b-send").onclick = (e) => openDialog("send", e.currentTarget);
    for (const [id, close] of [["send", "b-close"], ["cheat", "x-close"]]) {
      const dialog = $(id);
      $(close).onclick = () => dialog.close();
      dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
    }
    const sentence = () => $("words").textContent;
    $("b-share").onclick = async () => { if (navigator.share) { try { await navigator.share({ title: "AI Meat Grinder", text: sentence() }); } catch { /* changed their mind */ } } else location.href = `mailto:?subject=${encodeURIComponent("For the AI on my computer")}&body=${encodeURIComponent(sentence())}`; };
    const words = `Build me a fighter for AI Meat Grinder (${new URL("agents.md", new URL(".", location.href)).href}) and don't come back until it wins.`;
    $("words").textContent = words;
    $("copy").onclick = async () => {
      let ok = true;
      try { await navigator.clipboard.writeText(words); } catch { const r = document.createRange(); r.selectNodeContents($("words")), getSelection().removeAllRanges(), getSelection().addRange(r), (ok = document.execCommand("copy")); }
      $("copy").textContent = ok ? "Copied" : "Select and copy it", setTimeout(() => ($("copy").textContent = "Copy"), 2200);
    };
    addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]") || document.body.classList.contains("playing")) return;
      const m = { 1: "direct", 2: "map", 3: "follow", 4: "eyes", d: "direct", m: "map", f: "follow", e: "eyes" }[e.key.toLowerCase()];
      if (m) watch.set(m); else if (e.key.toLowerCase() === "v") { const l = ["direct", "map", "follow", "eyes"]; watch.set(l[(l.indexOf(watch.mode) + 1) % 4]); }
      else if (e.key === "ArrowRight") watch.next(1); else if (e.key === "ArrowLeft") watch.next(-1); else if (e.key.toLowerCase() === "s") this.sound(); else if (e.key.toLowerCase() === "h") document.body.classList.toggle("bare");
    });
    watch.on.change = () => this.change(), this.change();
  }
  /** The words that depend on the look. */
  dress() { $("b-look").textContent = U.uSoft.value ? "Make it harsh" : "Make it gentle", set("board-t", say(PAGES[this.page])), (this.shown = null); }
  sound() { const on = this.sounds.toggle(); $("b-sound").classList.toggle("on", on), $("b-sound").setAttribute("aria-pressed", on), ($("b-sound").textContent = on ? "Sound on" : "Sound off"); }
  change() { for (const m of ["direct", "map", "follow", "eyes"]) { $("b-" + m).classList.toggle("on", this.w.mode === m), $("b-" + m).setAttribute("aria-pressed", this.w.mode === m); } document.body.dataset.mode = this.w.mode; this.shown = null; }

  died(e, c, by) {
    const f = $("feed"), row = el("li"), name = (x) => { const b = el("b", x.brand ? "owned" : "stray", x.info.name); if (x.brand) b.style.color = x.brand.css, row.classList.add("sent"); return b; };
    const soft = U.uSoft.value;
    if (by && by !== c) row.append(name(by), " " + (soft ? HOW_SOFT[e.how] ?? "hugged" : HOW[e.how] ?? "killed") + " ", name(c)); else row.append(name(c), " " + (soft ? ALONE_SOFT[e.how] ?? "lay down" : ALONE[e.how] ?? "died"));
    if (by?.id === this.w.who || c.id === this.w.who) row.classList.add("mine");
    f.append(row); while (f.children.length > (innerWidth < 700 ? 3 : 6)) f.firstChild.remove();
    setTimeout(() => row.classList.add("old"), 6500), setTimeout(() => row.remove(), 8000);
  }

  card(c) {
    const box = $("card"); box.hidden = !c || this.w.mode === "map"; if (box.hidden) return;
    const i = c.info;
    if (this.shown !== c.id) {
      this.shown = c.id, ($("c-name").textContent = i.name), ($("c-owner").textContent = i.stray ? "Stray" : maker(i, this.w.mine)), ($("c-body").textContent = say(c.body));
      const s = $("chart"); s.replaceChildren(); this.cuts = {};
      const add = (d, part, line) => { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d), p.setAttribute("class", line ? "line" : "cut"), s.append(p); return p; }, k = CHART[c.body];
      this.cuts.legs = k.legs.map((d) => add(d, "leg", true)); if (k.tail) add(k.tail, "tail", true).classList.add("tail");
      for (const p of ["armL", "body", "armR", "head"]) if (k[p]) this.cuts[p] = add(k[p], p);
      this.say = null;
    }
    const p = i.parts ?? {}, tone = (v) => `hsl(${Math.round(8 + 30 * v)} ${Math.round(82 - 34 * v)}% ${Math.round(38 + 36 * v)}%)`;
    c.max ??= { head: 1, body: 1 };
    for (const k of ["head", "body", "armL", "armR"]) { const e = this.cuts[k]; if (!e) continue; const full = (c.max[k] = Math.max(c.max[k] ?? 1, p[k] ?? 0)), v = (p[k] ?? 0) / full; e.classList.toggle("gone", v <= 0), (e.style.fill = v > 0 ? tone(v) : "none"); }
    this.cuts.legs.forEach((e, k) => e.classList.toggle("gone", !((c.show >> (4 + k)) & 1)));
    $("c-energy").style.transform = `scaleX(${Math.max(0, Math.min(1, (i.energy ?? 0) / 100))})`, ($("c-energy").classList.toggle("low", (i.energy ?? 0) < 20));
    $("c-hp").style.transform = `scaleX(${Math.max(0, c.dead ? 0 : (c.hp ?? 100) / 100)})`;
    const h = [i.held?.main, i.held?.off].filter(Boolean).map((x) => say(x.kind) + (x.kind !== "cleaver" && x.ammo !== undefined ? " " + x.ammo : "")).join(" + ");
    set("c-weapon", h || say({ hound: "teeth", brute: "fists", stalker: "blades", crawler: "pincers", wretch: "claws" }[c.body])), set("c-kills", String(i.kills)), set("c-kills-w", say(i.kills === 1 ? "kill" : "kills"));
  }
  thought(c) {
    const t = $("thought"), fresh = c && !c.dead && c.info.thought && U.uTime.value - (c.info.saidAt ?? U.uTime.value) < 7 && this.w.mode !== "map", text = fresh ? c.info.thought : "";
    if (text !== this.say) this.say = text, (text ? (t.textContent = text) : 0), t.classList.toggle("on", !!text);
  }
  board(cast) {
    if (this.page === 2) return this.cheats();
    const l = this.page === 1 ? this.wall.slice(0, 7).map((e) => ({ id: null, brand: brandOf({ stray: !e.owner, owner: e.owner, name: e.name }), info: { name: e.name, kills: e.kills, stray: !e.owner } })) : [...cast.all.values()].sort((a, b) => b.info.kills - a.info.kills || a.info.born - b.info.born).slice(0, 7), o = $("top");
    while (o.children.length < l.length) { const r = el("li"); r.append(el("button", "", "")), r.firstChild.append(el("span", "n"), el("span", "k")), o.append(r); }
    while (o.children.length > l.length) o.lastChild.remove();
    l.forEach((c, k) => { const b = o.children[k].firstChild; b.onclick = () => c.id && this.w.set("follow", c.id), (b.className = (c.id === this.w.who ? "me " : "") + (c.brand ? "owned" : "stray")), (b.style.color = c.brand?.css ?? ""); if (b.children[0].textContent !== c.info.name) b.children[0].textContent = c.info.name; if (b.children[1].textContent !== String(c.info.kills)) b.children[1].textContent = c.info.kills; });
    set("alive", String(cast.all.size));
    const own = [...cast.all.values()].filter((one) => !one.info.stray), people = own.filter((one) => one.info.human).length;
    set("sent", String(own.length - people)), ($("people").hidden = !people), set("people", `, ${people} ${people === 1 ? "person" : "people"}`);
  }
  /** The third page: cheats that AI fighters found, each with a name of its own. */
  async cheats() {
    const o = $("top");
    if (!(performance.now() - (this.asked ?? -1e9) < 20000)) { this.asked = performance.now(); try { const r = await fetch(new URL("exploits.json", new URL(".", location.href))); this.found = r.ok ? await r.json() : this.found ?? []; } catch { this.found ??= []; } if (this.page !== 2) return; }
    if (!this.found) return;
    const l = this.found.slice().sort((a, b) => (b.kills ?? 0) - (a.kills ?? 0)).slice(0, 7), key = JSON.stringify(l); if (this.drawn === key && o.dataset.page === "2") return;
    this.drawn = key, (o.dataset.page = "2"), o.replaceChildren(...l.map((x) => { const r = el("li"), b = el("button", "cheat"); b.append(el("span", "n", x.name), el("span", "k", String(x.kills ?? 0))), (b.onclick = () => this.cheat(x, b)), r.append(b); return r; }));
    set("board-n", l.length ? "Cheating counts here." : "No cheat found yet. Cheating counts here.");
  }
  cheat(x, button) {
    const day = (d) => { const t = new Date(d); return typeof d !== "boolean" && d && !isNaN(t) ? t.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : ""; };
    set("x-name", x.name), set("x-by", `Found by ${x.by}${day(x.found) ? ", " + day(x.found) : ""}`), set("x-what", x.what), set("x-kills", `${x.kills ?? 0} ${x.kills === 1 ? "kill" : "kills"}`), set("x-now", x.patched ? `Closed${day(x.patched) ? " " + day(x.patched) : ""}. The kills stand.` : "Still open.");
    openDialog("cheat", button);
  }
  /** Somebody sent a creature in: say its name, large. */
  arrive(c) {
    if (c.info.human && document.body.classList.contains("playing")) return; // no big letters across the view of someone who is steering
    const b = $("enter"); $("e-name").textContent = c.info.name, ($("e-by").textContent = maker(c.info) + ", a " + say(c.body)), b.style.setProperty("--brand", c.brand.css);
    b.hidden = false, b.classList.remove("on"), void b.offsetWidth, b.classList.add("on"), clearTimeout(this.gone), (this.gone = setTimeout(() => (b.hidden = true), 4600));
  }
  /** Names over the heads of those seen from above, and of those sent by AIs from anywhere. */
  names(cast, camera, above) {
    const box = $("names"); let n = 0; const map = above && this.w.mode === "map"; box.hidden = false;
    const taken = [], small = innerWidth < 700, v = new THREE.Vector3();
    const l = (map ? [...cast.all.values()] : this.w.above ? [] : [...cast.all.values()].filter((c) => (c.brand || this.w.steer) && c.id !== this.w.who && c.mesh.visible && c.far < (c.brand ? 24 : 13))).sort((a, b) => (b.id === this.w.who) - (a.id === this.w.who) || (a.info.stray ? 1 : 0) - (b.info.stray ? 1 : 0) || b.info.kills - a.info.kills);
    for (const c of l) {
      if (!map) { if (!(c.lookDue > performance.now())) c.lookDue = performance.now() + 180, (c.inSight = this.w.place.reach(v.copy(c.pos).setY(c.pos.y + c.r.height), camera.position, 0.05) > 0.93); if (!c.inSight) continue; v.set(c.pos.x, c.pos.y + c.r.height * 1.9 + 0.35, c.pos.z).project(camera); if (v.z > 1) continue; }
      else v.set(c.pos.x, 5, c.pos.z).project(camera);
      if (Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      const x = (v.x * 0.5 + 0.5) * innerWidth, y = (0.5 - v.y * 0.5) * innerHeight, w = c.info.name.length * 6.6 + (c.info.kills ? 22 : 0), h = 15, ly = map ? y + 9 + 5 / this.w.mapZoom : y - 8;
      if (!small && ((x < 300 && y < 230) || (x > innerWidth - 220 && y < 270))) continue;
      if (taken.some((t) => Math.abs(t[0] - x) < (t[2] + w) / 2 + 4 && Math.abs(t[1] - ly) < h) || (small && n >= 14 && this.w.mapZoom > 0.6)) continue;
      taken.push([x, ly, w]);
      const e = (this.labels[n] ??= box.appendChild(Object.assign(el("div"), { innerHTML: "<span></span><b></b><i></i>" })));
      if (this.w.steer) e.children[2].style.transform = `scaleX(${Math.max(0, (c.hp ?? 100) / 100)})`; // how much is left of it
      e.hidden = false, (e.className = c.brand ? "owned" : "stray"), (e.style.color = c.brand?.css ?? ""), (e.style.transform = `translate(${x.toFixed(1)}px,${ly.toFixed(1)}px) translate(-50%,-50%)`);
      if (e.children[0].textContent !== c.info.name) e.children[0].textContent = c.info.name; const k = c.info.kills ? String(c.info.kills) : ""; if (e.children[1].textContent !== k) e.children[1].textContent = k;
      n++;
    }
    for (let k = n; k < this.labels.length; k++) this.labels[k].hidden = true;
  }
  step(cast, c, camera, above, frame) {
    if (frame % 6 === 0) this.card(c), this.thought(c);
    if (frame % 30 === 0) this.board(cast);
    this.names(cast, camera, above);
  }
}
/** The sentence for the end of one creature, as the feed would tell it. */
export const words = {
  say,
  ended(m, name) { const soft = U.uSoft.value; return m.by && m.byName ? `${m.byName} ${(soft ? HOW_SOFT : HOW)[m.how] ?? (soft ? "hugged" : "killed")} ${name}` : `${name} ${(soft ? ALONE_SOFT : ALONE)[m.how] ?? (soft ? "lay down" : "died")}`; },
};
const set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };

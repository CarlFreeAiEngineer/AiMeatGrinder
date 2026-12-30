// The display: gets ready behind the loading screen, then draws, and keeps itself fast enough.
import * as THREE from "./lib/three.js";
import { lightBox, materials, mirrorRoom, noiseTexture } from "./assets.js";
import { BODIES } from "./bodies.js";
import { Watch } from "./camera.js";
import { Cast, GRISLY, SHADE } from "./cast.js";
import { Effects } from "./effects.js";
import { skinGeometry } from "./flesh.js";
import { setMaterialQuality, U } from "./glsl.js";
import { Marks } from "./marks.js";
import { Place } from "./place.js";
import { Post } from "./post.js";
import { Sounds } from "./sound.js";
import { Player } from "./play.js";
import { Glass, words } from "./ui.js";

const ask = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const phone = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820;
const canvas = $("stage");
const step = (t, words) => { $("load-b").style.transform = `scaleX(${t})`; if (words) $("load-t").textContent = words; };

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, preserveDrawingBuffer: ask.has("test"), stencil: false, powerPreference: "high-performance" }); }
catch { step(0, "This browser cannot draw in 3D (it needs WebGL 2). Another browser, or a newer one, will do."); throw new Error("No WebGL 2"); }
renderer.autoClear = false, renderer.info.autoReset = false, (renderer.shadowMap.enabled = false);
canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(), setTimeout(() => location.reload(), 800); });

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, 1, 0.07, 160), post = new Post(renderer), sounds = new Sounds();
let look = globalThis.LOOK; // how the same fight is shown; index.html decides, before anything is drawn
U.uSoft.value = look === "gentle" ? 1 : 0;
let place, cast, fx, watch, glass, player, marks, geos, frame = 0, last = 0, ready = false, hello = null, starting = false;

// ---- how much to draw ----
// Each rung asks a little less of the machine. `px` is the most points drawn, in millions.
const TIERS = {
  high: { shadow: true, fine: true, lights: 6, samples: 4, fog: 14, much: 1, lod: [10, 24], most: 9 },
  medium: { shadow: false, fine: false, lights: 4, samples: 2, fog: 9, much: 0.6, lod: [6, 16], most: 4 },
  low: { shadow: false, fine: false, lights: 2, samples: 0, fog: 5, much: 0.35, lod: [2.5, 9], most: 2 },
};
const RUNGS = [["high", 2.4], ["high", 1.7], ["high", 1.25], ["medium", 1.25], ["medium", 0.9], ["low", 0.75], ["low", 0.5], ["low", 0.33]];
const want = ask.get("q"), fixed = TIERS[want] ? { high: 1, medium: 3, low: 5 }[want] : -1;
let rung = fixed >= 0 ? fixed : phone ? 4 : 1, best = 0, samples = [], calm = 0, tier = null;
function climb(k) {
  rung = Math.max(0, Math.min(RUNGS.length - 1, k)), (samples = []), (calm = 0);
  const name = RUNGS[rung][0], q = TIERS[name];
  if (tier !== name) {
    tier = name, setMaterialQuality(q), (U.uShadowOn.value = q.shadow ? 1 : 0), (post.fogM.defines.STEPS = q.fog), (post.fogM.defines.LAMPS = Math.min(4, q.lights)), (post.fogM.needsUpdate = true);
    if (cast) cast.lodAt = q.lod, (cast.most = q.most), (fx.much = q.much);
  }
  fit();
}
function fit() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2), [name, px] = RUNGS[rung], scale = Math.min(dpr, Math.sqrt((px * 1e6) / (w * h)));
  renderer.setPixelRatio(Math.min(dpr, Math.max(1, scale))), renderer.setSize(w, h, false), post.size(w, h, scale, TIERS[name].samples);
  post.final.uniforms.uSharp.value = scale < dpr * 0.9 ? 0.45 : 0.15, (camera.aspect = w / h);
}
/** Watch the time between pictures; step down quickly when it is slow, up slowly when it is not. */
function measure(ms) {
  if (fixed >= 0 || ms > 250 || document.hidden) return;
  samples.push(ms); if (samples.length < 50) return;
  samples.sort((a, b) => a - b); const slow = samples[Math.floor(samples.length * 0.7)]; samples = [];
  if (slow > 40) climb(rung + 2), (best = rung), (calm = -20);
  else if (slow > 20.5) climb(rung + 1), (best = rung), (calm = -20);
  else if (slow < 17.6 && ++calm > (rung > best ? 5 : 25) && rung > 0) climb(rung - 1);
}

// ---- the shadow picture: only creatures and weapons throw one ----
const shadow = { size: 1024, cam: new THREE.OrthographicCamera(-13, 13, 13, -13, 1, 40), dir: new THREE.Vector3(0.25, 1, 0.2) };
{
  const d = new THREE.DepthTexture(shadow.size, shadow.size, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare, (d.minFilter = d.magFilter = THREE.LinearFilter);
  shadow.rt = new THREE.WebGLRenderTarget(shadow.size, shadow.size, { depthTexture: d }), (U.uShadowTex.value = d);
}
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
function drawShadow(focus) {
  const l = place.light, [nx, ny, nz] = l.size, x = Math.floor(focus.x), y = Math.floor(((focus.y + 1.8 - l.y0) / (l.y1 - l.y0)) * ny), z = Math.floor(focus.z), i = ((z * ny + y) * nx + x) * 4;
  if (i >= 0 && i < l.dir.length) v1.set(l.dir[i] - 128, l.dir[i + 1] - 128, l.dir[i + 2] - 128).multiplyScalar(1 / 127), (v1.y = Math.max(0.55, v1.y)), v1.normalize(), shadow.dir.lerp(v1, 0.05).normalize();
  const c = shadow.cam, texel = 26 / shadow.size;
  v2.set(Math.round(focus.x / texel) * texel, focus.y, Math.round(focus.z / texel) * texel), c.position.copy(v2).addScaledVector(shadow.dir, 18), c.up.set(0, 0, 1), c.lookAt(v2), c.updateMatrixWorld(), c.updateProjectionMatrix();
  U.uShadowMat.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
  renderer.setRenderTarget(shadow.rt), renderer.clear();
  const kept = []; place.root.visible = false;
  for (const o of scene.children) if (o !== cast.group && o.visible) kept.push(o), (o.visible = false);
  for (const m of cast.group.children) if (m.shade) (m.was = m.material), (m.material = m.shade); else m.was = null;
  renderer.render(scene, c);
  for (const m of cast.group.children) if (m.was) m.material = m.was;
  for (const o of kept) o.visible = true; place.root.visible = true;
}

// ---- getting ready ----
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" }), second = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let jobs = 0; const waiting = new Map();
for (const w of [worker, second]) w.onmessage = ({ data }) => { waiting.get(data.id)?.(data.r), waiting.delete(data.id); }, (w.onerror = (e) => console.error("worker", e.message));
const work = (w, m) => new Promise((ok) => { waiting.set(++jobs, ok), w.postMessage({ ...m, id: jobs }); });

const rough = phone ? 1.35 : 1, size = phone || (navigator.deviceMemory ?? 8) <= 4 ? 512 : 1024;
let done = 0; const tick = (n, words) => step((done += n), words);
// The skins and materials are the same for every district: start on them before the server answers
const sewn = {};
const bodies = (which) => (sewn[which] ??= Promise.all(BODIES.map((name, k) => work(ready || k % 2 === 0 ? second : worker, { job: "body", name, rough, soft: which === "gentle" }).then((r) => (ready || tick(0.08), [name, r.map(skinGeometry)])))).then(Object.fromEntries));
bodies(look);
/** Show the same fight the other way. Every shape has a counterpart, so nothing has to start again. */
async function wear(which) {
  if (which === look || !ready) return;
  const [from, to] = await Promise.all([bodies(look), bodies(which)]); if (which === look) return;
  const twin = new Map();
  for (const b of BODIES) from[b].forEach((g, k) => (twin.set(g, to[b][k]), (geos[b][k] = to[b][k])));
  for (const k in place.softKit) { const g = which === "gentle" ? place.softKit[k] : place.hardKit[k]; twin.set(place.kit[k], g), (place.kit[k] = g); }
  scene.traverse((o) => { const g = twin.get(o.geometry); if (g) o.geometry = g; });
  place.dress(which === "gentle"), (look = which), (U.uSoft.value = look === "gentle" ? 1 : 0), sounds.wear(look), document.documentElement.classList.replace(which === "gentle" ? "harsh" : "gentle", which);
}
U.uNoise.value = noiseTexture(), (U.uEnv.value = mirrorRoom(renderer));
const paints = materials(renderer, size, () => tick(0.01));

/** Traps that are open when we arrive are drawn shut first and then opened, so that the Grinder is the only pit. */
function shutTraps(map) {
  const { w, tiles, floor } = map, G = new Set(), t = [...tiles], open = []; let best = [];
  for (let i = 0; i < t.length; i++) if (t[i] === "G") G.add(i);
  for (const i of G) { const l = [i]; G.delete(i); for (const k of l) for (const d of [1, -1, w, -w]) if (G.has(k + d)) G.delete(k + d), l.push(k + d); if (l.length > best.length) open.push(...best), (best = l); else open.push(...l); }
  const f = [...floor], was = open.map((i) => [i, "G", floor[i]]); for (const i of open) t[i] = ".", (f[i] += 6);
  return [{ ...map, tiles: t.join(""), floor: f }, was];
}
async function begin(m) {
  const [map, opened] = shutTraps(m.map); m = { ...m, map };
  starting = true, step(done, look === "gentle" ? "Plumping the cushions" : "Lighting the furnaces");
  const [tex, data, made] = await Promise.all([paints, work(worker, { job: "city", map: m.map, rich: phone ? 1 : 2 }), bodies(look)]);
  geos ??= Object.fromEntries(BODIES.map((b) => [b, [...made[b]]])), step(0.9, "Letting them in");
  [U.uTexC.value, U.uTexN.value] = tex.maps;
  if (place) location.reload();
  const l = data.light; [U.uLight.value, U.uDir.value] = lightBox(l);
  U.uBoxAt.value.set(0, l.y0, 0), U.uBoxPer.value.set(1 / l.size[0], 1 / (l.y1 - l.y0), 1 / l.size[2]), U.uMapPer.value.set(1 / (m.map.w * 2), 1 / (m.map.h * 2));
  place = new Place(scene, m.map, m.movers, data, look === "gentle"), (fx = new Effects(scene, place, renderer, m.map)), (cast = new Cast(scene, place, fx, geos)), (marks = new Marks(scene, place)), (watch = new Watch(camera, place, cast, canvas)), (glass = new Glass(watch, sounds, wear));
  player = new Player({ cast, place, watch, glass, camera, canvas, words, send: (m) => server?.send(m) });
  sounds.look = look, (post.final.uniforms.uLens.value = fx.lens), (fx.sounds = sounds), (glass.wall = hello.wall ?? []), (cast.on.arrive = (c) => { watch.welcome(c), glass.arrive(c); });
  cast.on.die = (e, c, by) => { watch.died(c, by), glass.died(e, c, by); };
  let slowFor = 0, pace = 0.35; watch.on.slow = (s, c) => { if (cast.lag >= 5) return; const worst = look === "harsh" && GRISLY.has(c?.how); slowFor = worst ? s * 1.5 : s, (pace = worst ? 0.2 : 0.35); }, (begin.slow = (dt) => { slowFor -= dt, (cast.slow = slowFor > 0 ? pace : 1); }); // the worst deaths, in the harsh view, slower and longer
  climb(rung), (tier = null), climb(rung);
  renderer.setRenderTarget(shadow.rt), renderer.clear(), renderer.setRenderTarget(null); // so that its picture exists even if the first view is from above
  for (const o of opened) place.changed(...o);
  cast.hello(hello), (starting = false);
  // Ask for every program now, so that the first fight does not stutter
  camera.position.set(m.map.w, 30, m.map.h), camera.lookAt(m.map.w, 0, m.map.h - 1), camera.updateMatrixWorld();
  await warm();
  const w = ask.get("view"); if (["map", "follow", "eyes", "direct"].includes(w)) watch.set(w); else watch.from = null;
  renderer.setAnimationLoop(loop);
  setTimeout(() => tex.sharpen((name, cell) => work(second, { job: "picture", name, cell })).then(spare), 600);
}

/** Make and use every program and shape once behind the loading screen, so that the first fight does not stutter. */
async function warm() {
  const extra = [], add = (g, m, shade) => { const q = new THREE.Mesh(g, m); q.shade = shade, q.frustumCulled = false, cast.group.add(q), extra.push(q); }, loose = [];
  for (const b of BODIES) { const l = cast.loosePart(b, 1); loose.push(l); for (const g of geos[b]) add(g, l.mat, l.mat.shade); }
  for (const g of Object.values(place.kit)) add(g, cast.iron, SHADE);
  marks.m.visible = marks.r.visible = place.top.visible = true, (marks.m.geometry.instanceCount = 1), place.look(camera, true), fx.begin(), fx.contact(0, -50, 0, 0.1), (fx.touch.visible = true), (fx.touch.geometry.instanceCount = 1);
  for (const g of fx.gibs) g.m.count = 1;
  const g = place.s.grinder; if (g) fx.splat(g.x, g.z, 0.5, 0.5); fx.soak(1);
  const kept = []; scene.traverse((o) => { if (o.frustumCulled) kept.push(o), (o.frustumCulled = false); });
  renderer.setRenderTarget(post.main); // programs differ by what they draw onto
  try { await renderer.compileAsync(scene, camera); } catch { /* they will be made when they are first needed */ }
  if (tier === "high") drawShadow(camera.position);
  post.render(scene, camera, 0);
  for (const o of kept) o.frustumCulled = true;
  for (const q of extra) cast.group.remove(q);
  for (const l of loose) cast.sweep(l), cast.loose.splice(cast.loose.indexOf(l), 1);
  for (const g of fx.gibs) g.m.count = 0;
  place.top.visible = false;
}
/** The programs of the other quality steps, made while nobody waits, so that changing step does not stutter either. */
const kept = [];
async function spare() {
  if (fixed >= 0) return;
  for (const name of ["high", "medium", "low"]) {
    if (name === tier) continue;
    const q = TIERS[name], s = new THREE.Scene(), had = new Set();
    scene.traverse((o) => {
      const m = o.material; if (!m?.defines || m.defines.NL === undefined) return;
      const defines = { ...m.defines, NL: m === place.acidMat && !("NL" in m.defines) ? 4 : q.lights }; for (const [k, on] of [["SHADOW", q.shadow], ["FINE", q.fine]]) if (on) defines[k] = 1; else delete defines[k];
      const key = JSON.stringify(defines) + m.fragmentShader.length + !!o.isInstancedMesh + m.side; if (had.has(key)) return; had.add(key);
      const c = new THREE.ShaderMaterial({ glslVersion: m.glslVersion, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, uniforms: m.uniforms, defines, side: m.side, transparent: m.transparent, depthWrite: m.depthWrite, blending: m.blending });
      s.add(o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, c, 1) : new THREE.Mesh(o.geometry, c)), kept.push(c);
    });
    const was = renderer.getRenderTarget(); renderer.setRenderTarget(post.main); const made = renderer.compileAsync(s, camera); renderer.setRenderTarget(was); try { await made; } catch { return; }
  }
}

const seen = new THREE.Vector3(); let hit = 0;
function loop(t) {
  const now = performance.now() / 1000, ms = t - last, dt = Math.min(0.1, Math.max(0.001, ms / 1000)); last = t, frame++;
  if (frame > 20) measure(ms);
  begin.slow(dt), (U.uTime.value += dt * cast.slow), renderer.info.reset();
  const c0 = watch.dying ?? cast.all.get(watch.who);
  let c;
  fx.begin(), place.step(dt, U.uTime.value), player.frame(Math.min(0.5, ms / 1000)), cast.step(dt, now, camera, c0 ?? null);
  if (globalThis.grinder.pose) globalThis.grinder.pose(camera, U.uTime.value), (c = null), (place.top.visible = false), (U.uCut.value = 1000); else c = watch.step(dt, U.uTime.value);
  // Through its own eyes, a creature does not see its own head
  const eyes = watch.mode === "eyes" && c && !c.dead && !watch.from;
  if (eyes) c.mat.uniforms.uShow.value &= ~2, (c.mat.uniforms.uLoose.value = 1); else if (watch.wore) watch.wore.mat.uniforms.uLoose.value = -1; watch.wore = eyes ? c : null;
  // It sees a little better in the dark than we do
  if (eyes) { const e = camera.matrixWorld.elements; fx.lamps.push({ x: camera.position.x - e[8] * 0.6, y: camera.position.y + 0.25, z: camera.position.z - e[10] * 0.6, c: [1.5, 1.35, 1.15], r: 11, life: 0, t: 0, power: 1 }); }
  U.uNear.value = eyes || watch.above ? 0 : 1.5, place.look(camera, watch.above), fx.step(dt * cast.slow, camera), marks.step(cast, watch.who, watch.mode, watch.above && !globalThis.grinder.pose, watch.mapZoom);
  const f = post.final.uniforms;
  // Blows to the one we follow are felt on the glass
  const pain = c && watch.mode !== "map" ? (c.dead ? Math.max(0, 0.7 - c.dead.t) : c.pain ?? 0) * (watch.mode === "eyes" ? 1 : watch.mode === "follow" || watch.mode === "play" ? 0.55 : 0.18) : 0;
  hit += (pain - hit) * Math.min(1, dt * (pain > hit ? 40 : 5)), (f.uHit.value = hit), (f.uSlow.value += ((cast.slow < 1 ? 1 : 0) - f.uSlow.value) * Math.min(1, dt * 7));
  if (c?.painDir) f.uHitDir.value.set(seen.copy(c.painDir).transformDirection(camera.matrixWorldInverse).x, 0);
  // The eye gets used to dark and bright places
  const l = place.light, [nx, ny, nz] = l.size, p = camera.position, q = watch.above ? null : ((Math.max(0, Math.min(nz - 1, Math.floor(p.z))) * ny + Math.max(0, Math.min(ny - 1, Math.floor(((p.y - l.y0) / (l.y1 - l.y0)) * ny)))) * nx + Math.max(0, Math.min(nx - 1, Math.floor(p.x)))) * 4;
  const lum = q === null ? 0.9 : half(l.light[q]) * 0.35 + half(l.light[q + 1]) * 0.55 + half(l.light[q + 2]) * 0.1, wantE = watch.above ? 1.5 : Math.max(0.85, Math.min(2.8, 1.5 / Math.pow(Math.max(0.12, lum), 0.45)));
  const gentle = look === "gentle";
  f.uExp.value += ((gentle ? 1.25 : wantE) - f.uExp.value) * (watch.fresh ? 1 : Math.min(1, dt * 2.5)), (post.fogM.uniforms.uThick.value = gentle ? 0.002 : watch.above ? 0.016 : 0.009), (post.fogM.uniforms.uFar.value = watch.above ? 400 : 60);
  if (tier === "high" && !watch.above) drawShadow(c ? c.pos : p); else U.uShadowOn.value = 0; if (tier === "high" && !watch.above) U.uShadowOn.value = 1;
  post.render(scene, camera, frame);
  sounds.hear(camera, dt, watch.above), glass.step(cast, c, camera, watch.above, frame);
  if (!ready && frame > 3) ready = true, step(1), $("load").classList.add("done"), setTimeout(() => ($("load").hidden = true), 900);
}
const half = (h) => { const e = (h >> 10) & 31; return e ? 2 ** (e - 15) * (1 + (h & 1023) / 1024) : (h & 1023) / 16777216; };
addEventListener("resize", () => place && fit());

// ---- the line to the server ----
const heard = []; let missed = false;
function onMessage(m) {
  if (m.t === "hello") { hello = m, (heard.length = 0), (missed = false); if (place && !starting) { if (m.map.tiles.length === hello.map.tiles.length && same(m.map)) retell(m.map), place.told(m.movers.map((o, k) => [k, o.v])), cast.hello(m), player.hello(m); else location.reload(); } else if (!starting) begin(m); }
  else if (!cast || starting) heard.push(m), heard.length > 100 && (heard.shift(), (missed = true));
  // A slow start missed some of the news, and would show things long gone: ask for the whole picture again
  else if (missed) missed = false, (heard.length = 0), server?.reconnect();
  else { if (heard.length) for (const h of heard.splice(0)) take(h); take(m); }
}
/** After a gap in the line: whatever changed in the floor meanwhile. */
function retell(map) { for (let i = 0; i < map.tiles.length; i++) if (map.floor[i] !== place.map.floor[i] || (map.tiles[i] === "^") !== place.spikes.has(i)) place.changed(i, map.tiles[i], map.floor[i]); }
const same = (map) => { let n = 0; for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] !== place.map.tiles[i]) n++; return n < 60; };
function take(m) { if (m.t === "s") cast.snap(m, performance.now() / 1000); else if (m.t === "e") cast.events(m.list); else if (m.t === "wall") glass.wall = m.wall; else if (m.t === "me") player.me(m); else if (m.t === "dead") player.dead(m); else if (m.t === "refused") player.refused(m.why); }

globalThis.grinder = {
  sounds,
  get ready() { return ready; }, get place() { return place; }, get cast() { return cast; }, get fx() { return fx; }, get watch() { return watch; }, get player() { return player; }, U, post, scene, camera, renderer, climb,
  fix(e, a, f = 58) { this.pose = (cam) => { cam.position.set(...e), cam.lookAt(...a), (cam.fov = f), (cam.near = 0.07), (cam.far = 200), (watch.above = false), cam.updateProjectionMatrix(), cam.updateMatrixWorld(); }; }, free() { this.pose = null; },
  wear, get look() { return look; },
  hold(on) { renderer.setAnimationLoop(on ? null : loop); }, // for taking pictures
  stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, tier, rung, px: [post.w, post.h], shown: cast?.near.length, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, programs: renderer.info.programs.length }),
};
let server = null;
const line = { onMessage, onOpen: () => ($("line").hidden = true), onClose: () => { if (ready) $("line").hidden = false; } };
if (ask.has("fake")) { const { fakePlay } = await import("../../tests/view/fake.js"); fakePlay(line, Number(ask.get("fake")) || 50, Number(ask.get("seed")) || 5); }
else {
  const { play } = await import(new URL("endlessmind/play.js", new URL(".", location.href)).href); server = play(line);
  // The machine runs only while a person watches, so a screen in view says so, and one put away says that too
  const tell = () => server.send({ t: "watch", on: !document.hidden }), open = line.onOpen;
  line.onOpen = () => { open(), tell(); };
  document.addEventListener("visibilitychange", tell), setInterval(() => document.hidden || tell(), 30000), tell();
}

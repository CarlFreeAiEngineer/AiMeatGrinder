import * as THREE from "./lib/three.js";
import { lightBox, materials, mirrorRoom, noiseTexture } from "./assets.js";
import { setMaterialQuality, U } from "./glsl.js";
import { Place } from "./place.js";
import { Post } from "./post.js";
import { Cast } from "./cast.js";
import { Effects } from "./effects.js";
import { BODIES } from "./bodies.js";
import { skinGeometry } from "./flesh.js";
const q = new URLSearchParams(location.search);
const canvas = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false, depth: false, stencil: false });
renderer.autoClear = false; renderer.info.autoReset = false;
const post = new Post(renderer), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.08, 220);
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let jobs = 0; const waiting = new Map(); worker.onmessage = ({ data }) => { waiting.get(data.id)(data.r); };
const ask = (m) => new Promise((ok) => { waiting.set(++jobs, ok); worker.postMessage({ ...m, id: jobs }); });
let place, cast, fx, fixed = null, frame = 0, last = 0;
globalThis.grinder = { U, post, scene, camera, renderer, fix: (e, a, f = 62) => { fixed = { e, a, f }; }, get place() { return place; }, get cast() { return cast; }, get fx() { return fx; }, stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }) };
async function start(hello) {
  U.uNoise.value = noiseTexture();
  const [tex, data] = await Promise.all([materials(renderer, 1024), ask({ job: "city", map: hello.map, rich: 2 })]);
  [U.uTexC.value, U.uTexN.value] = tex;
  [U.uLight.value, U.uDir.value] = lightBox(data.light);
  const l = data.light; U.uBoxAt.value.set(0, l.y0, 0); U.uBoxPer.value.set(1 / l.size[0], 1 / (l.y1 - l.y0), 1 / l.size[2]);
  U.uEnv.value = mirrorRoom(renderer);
  U.uBlood.value = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); U.uBlood.value.needsUpdate = true;
  U.uMapPer.value.set(1 / (hello.map.w * 2), 1 / (hello.map.h * 2));
  place = new Place(scene, hello.map, hello.movers, data);
  const geos = {}; for (const b of BODIES) geos[b] = (await ask({ job: "body", name: b, rough: 1 })).map(skinGeometry);
  fx = new Effects(scene, place, renderer, hello.map); cast = new Cast(scene, place, fx, geos); cast.hello(hello);
  setMaterialQuality({ shadow: false, fine: true, lights: 6 });
  renderer.setAnimationLoop(loop);
}
function loop(t) {
  const dt = Math.min(0.1, (t - last) / 1000); last = t; frame++;
  U.uTime.value = t / 1000; renderer.info.reset();
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight;
  post.size(innerWidth, innerHeight, Math.min(devicePixelRatio, 1.5), 4);
  if (fixed) { camera.position.set(...fixed.e); camera.lookAt(...fixed.a); camera.fov = fixed.f; }
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  place.look(camera, false); place.step(dt, t / 1000); fx.begin(); grinder.each?.(); cast.step(dt, t / 1000, camera, null); fx.step(dt, camera);
  post.render(scene, camera, frame); if (frame > 5) grinder.ready = true;
}
const { fakePlay } = await import("../../tests/view/fake.js");
let begun = false; fakePlay({ onMessage: (m) => { if (m.t === "hello" && !begun) begun = true, start(m); if (m.t === "s") cast?.snap(m, performance.now() / 1000); if (m.t === "e") cast?.events(m.list); } });

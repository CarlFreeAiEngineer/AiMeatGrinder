// The heavy work of getting ready, off the page's own thread so the loading screen keeps moving.
import { bakeLight } from "./bake.js";
import { sculpt } from "./bodies.js";
import { buildCity } from "./city.js";
import { buildKit, buildSoftKit } from "./kit.js";

const buffers = (o, out = new Set()) => {
  if (ArrayBuffer.isView(o)) out.add(o.buffer);
  else if (o && typeof o === "object") for (const v of Object.values(o)) buffers(v, out);
  return out;
};
const sheets = new Map();
/** A picture as plain points, at every size down to one. `cell` picks a material from a sheet of five across. */
async function unpack(name, cell) {
  const get = async () => createImageBitmap(await (await fetch(new URL(`./tex/${name}.webp`, import.meta.url))).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  let pic; if (cell < 0) pic = await get(); else { if (!sheets.has(name)) sheets.clear(), sheets.set(name, await get()); pic = sheets.get(name); }
  const n = cell < 0 ? pic.width : pic.width / 5, c = new OffscreenCanvas(n, n).getContext("2d", { willReadFrequently: true });
  c.drawImage(pic, cell < 0 ? 0 : -(cell % 5) * n, cell < 0 ? 0 : -Math.floor(cell / 5) * n); if (cell < 0) pic.close(); else if (cell === 14) pic.close(), sheets.clear();
  const out = [new Uint8Array(c.getImageData(0, 0, n, n).data.buffer)];
  for (let w = n >> 1; w >= 1; w >>= 1) {
    const a = out[out.length - 1], d = new Uint8Array(w * w * 4), W = w * 2 * 4;
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) { const i = y * 2 * W + x * 8 + k; d[(y * w + x) * 4 + k] = (a[i] + a[i + 4] + a[i + W] + a[i + W + 4] + 2) >> 2; }
    out.push(d);
  }
  return out;
}
self.onmessage = async ({ data }) => {
  const { job, id } = data;
  let r;
  if (job === "city") {
    const city = buildCity(data.map, { rich: data.rich });
    r = { city, kit: buildKit(city.survey.grinder), softKit: buildSoftKit(city.survey.grinder), light: bakeLight(data.map, city.survey, city.lamps, city.pools) };
  } else if (job === "body") r = sculpt(data.name, data.rough, data.soft);
  else if (job === "picture") { try { r = await unpack(data.name, data.cell); } catch { r = null; } }
  self.postMessage({ id, r }, [...buffers(r)]);
};

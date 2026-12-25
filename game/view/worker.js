// The heavy work of getting ready, off the page's own thread so the loading screen keeps moving.
import { bakeLight } from "./bake.js";
import { sculpt } from "./bodies.js";
import { buildCity } from "./city.js";
import { buildKit } from "./kit.js";

const buffers = (o, out = new Set()) => {
  if (ArrayBuffer.isView(o)) out.add(o.buffer);
  else if (o && typeof o === "object") for (const v of Object.values(o)) buffers(v, out);
  return out;
};
self.onmessage = ({ data }) => {
  const { job, id } = data;
  let r;
  if (job === "city") {
    const city = buildCity(data.map, { rich: data.rich });
    r = { city, kit: buildKit(city.survey.grinder), light: bakeLight(data.map, city.survey, city.lamps, city.pools) };
  } else if (job === "body") r = sculpt(data.name, data.rough);
  self.postMessage({ id, r }, [...buffers(r)]);
};

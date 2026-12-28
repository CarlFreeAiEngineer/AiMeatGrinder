// The creatures' skin: how muscle, hide, shell, bone and iron look, how they tear, bleed, burn and melt.
import * as THREE from "./lib/three.js";
import { LIGHT_GLSL, solid, U } from "./glsl.js";
import { L } from "./mesh.js";

const VERT = /* glsl */ `
uniform vec4 uB[NB * 3];
in vec4 aNor; in vec4 aW; in vec4 aI; in vec4 aX;
out vec3 vP; out vec3 vN; out vec3 vB; out vec3 vBn; out float vAo; out vec2 vF; flat out int vPart; flat out int vKind;
void main() {
  vec4 p = vec4(position, 1.); vec3 q = vec3(0.), n = vec3(0.);
  for (int k = 0; k < 4; k++) { int b = int(aI[k] + .5) * 3; float w = aW[k]; if (w <= 0.) continue;
    q += w * vec3(dot(uB[b], p), dot(uB[b + 1], p), dot(uB[b + 2], p));
    n += w * vec3(dot(uB[b].xyz, aNor.xyz), dot(uB[b + 1].xyz, aNor.xyz), dot(uB[b + 2].xyz, aNor.xyz)); }
  vec4 m = modelMatrix * vec4(q, 1.);
  vP = m.xyz; vN = mat3(modelMatrix) * n; vB = position; vBn = aNor.xyz; vAo = aNor.w; vF = aX.xy; vPart = int(aX.z * 255. + .5); vKind = int(aX.w * 255. + .5);
  gl_Position = projectionMatrix * viewMatrix * m;
}`;

const SHOWN = /* glsl */ `
uniform int uShow, uLoose, uGroups;
bool gone() {
  if (vPart < 16) { if ((uShow & (1 << vPart)) == 0) return true; }
  else if (vPart < 32) { if (uLoose >= 0 || (uShow & (1 << (vPart - 16))) != 0) return true; }
  else if (uLoose != vPart - 32) return true;
  if (vKind > 0) { int g = int(vF.y * 255. / 16. + .5); if (g > 0 && (uGroups & (1 << g)) == 0) return true; }
  return false;
}`;

const FRAG = /* glsl */ `
${LIGHT_GLSL}
in vec3 vP; in vec3 vN; in vec3 vB; in vec3 vBn; in float vAo; in vec2 vF; flat in int vPart; flat in int vKind;
uniform sampler2DArray uTexC, uTexN; uniform sampler2D uNoise;
uniform ivec3 uLay; uniform vec3 uTint, uTint2, uEye, uVent; uniform vec4 uHarm; // hurt, bloody, burnt, melting
uniform vec3 uPlushA, uPlushB, uPlushC;
uniform vec4 uBrand; uniform float uGhost, uNear, uSeed, uScale, uGlow, uOpen, uGain;
out vec4 o;
${SHOWN}
void main() {
  if (gone()) discard;
  { float dn = distance(cameraPosition, vP), di = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); if (di < uGhost || (dn < uNear && di > dn / uNear * 2.4 - 1.4)) discard; }
  vec3 V = normalize(cameraPosition - vP), G = normalize(vN);
  bool inside = !gl_FrontFacing; if (inside) G = -G;
  vec3 b = vB + uSeed * .37;
  float big = texture(uNoise, b.xy * .55 + b.z * .41).r, mid = texture(uNoise, b.zy * 1.3 + b.x * .9).g, fine = texture(uNoise, b.xz * 2.6 + b.y * 2.1).b;
  float melt = uHarm.w;
  if (melt > 0.) { float k = big * .5 + mid * .35 + fine * .15 - melt * 1.05 + .16; if (k < 0.) discard; }
  if (uSoft > .5) { // ---- a toy ----
    vec3 fur = vB * 7. + uSeed; vec3 aw = abs(vBn); aw /= aw.x + aw.y + aw.z + 1e-4;
    vec3 nap = texture(uNoise, fur.yz).rgb * aw.x + texture(uNoise, fur.zx).rgb * aw.y + texture(uNoise, fur.xy).rgb * aw.z;
    float w2 = fwidth(vF.x) + .03, w1 = fwidth(vF.y) + .03;
    vec3 c = mix(uPlushA, uPlushB, smoothstep(.5 - w1, .5 + w1, vF.y + (nap.b - .5) * .12));
    c = mix(c, uPlushC, smoothstep(.5 - w2, .5 + w2, vF.x + (nap.b - .5) * .08));
    float gloss = 1., wrap = .7; bool stuffing = vKind == 4 || vKind == 5 || (vKind == 1 && vPart > 15) || inside;
    if (stuffing) c = vec3(1., .97, .93); else if (vKind == 1) c = vec3(1., .98, .94), gloss = .4; else if (vKind == 2) c = vec3(1., .82, .45); else if (vKind == 6) c = uPlushC; else if (vKind == 7) c = candy(fract(uSeed * .73 + float(vPart) * .31)), gloss = .22;
    if (vKind == 0 && !inside) {
      // Where it has been hurt it has been mended, with patches and big stitches
      float hurt = big + uHarm.x * .5 - .86; if (vB.x > 0. && abs(vB.z) < .16 && vB.y > .4 && vB.y < 1.15) hurt = -1.; // no patch low on the front, where it would look like something else
      if (hurt > 0.) { c = mix(c, candy(fract(uSeed * .37 + .15)), .6) * (.9 + .16 * step(.5, fract((vB.x + vB.y) * 14.))); }
      float st = smoothstep(.025, .012, abs(hurt - .012)) * step(.42, fract((vB.x - vB.y + vB.z) * 22.)); c = mix(c, vec3(.42, .26, .3), st * step(.05, uHarm.x));
      if (uBrand.w * dot(uBrand.rgb, vec3(1.)) > 0.) { vec2 q = (aw.x > .5 ? vB.zy : aw.y > .5 ? vB.xz : vB.xy) * 7.; q.x += .5 * floor(mod(q.y, 2.)); c = mix(c, mix(uBrand.rgb, vec3(1.), .25), smoothstep(.25, .2, length(fract(q) - .5)) * step(vF.x, .4) * step(vF.y, .4)); }
      c = mix(c, candy(fract(floor(nap.r * 23.) * .37)), smoothstep(.7, .74, nap.g + uHarm.y * .16) * .8); // confetti caught in the fur
    }
    if (uHarm.z > 0.) c = mix(c, vec3(.62, .38, .2), smoothstep(.1, .6, uHarm.z - big * .3) * .75); // toasted
    vec3 q1 = dFdx(vP), q2 = dFdy(vP); vec3 N = normalize(G + (nap - .5) * (vKind == 0 || stuffing ? .5 : 0.));
    vec3 col;
    if (vKind == 3) { col = lit(vP, G, G, V, vec3(.012, .008, .012), .12, 0., 1., .2, vec3(0.)); vec3 hl = normalize(V + vec3(0., .8, 0.) + .5 * cross(V, vec3(0., 1., 0.))); col += vec3(1.5) * smoothstep(.93, .97, dot(G, hl)) + .5 * smoothstep(.97, .99, dot(G, normalize(V - vec3(0., .5, 0.)))); }
    else {
      c = pow(c, vec3(1.7)) * (.84 + .32 * nap.b); col = lit(vP, G, N, V, c, gloss, 0., mix(1., vAo, .75), wrap, c * .5);
      col += c * pow(1. - max(dot(N, V), 0.), 2.5) * .5; // the light caught in the fluff at its edge
    }
    if (melt > 0.) { float k = big * .5 + mid * .35 + fine * .15 - melt * 1.05 + .16; col += vec3(1., .7, .85) * smoothstep(.07, 0., k) * 1.4; }
    o = vec4(col * uGain, 1.); return;
  }
  // What lies here: skin, or the tougher patches, or bare meat where it was never covered or has been torn off
  float torn = vF.x * .85 + (mid - .5) * .8 + (fine - .5) * .3 + uHarm.x * (.25 + .65 * big) - .56;
  float tough = vF.y * .95 + (big - .5) * .5 + (fine - .5) * .25 - .55;
  int layer = uLay.x; vec3 tint = uTint; float metal = 0., rough = .52, scale = uScale; vec3 thr = vec3(.45, .1, .06);
  bool meat = false;
  if (vKind == 0) {
    if (torn > 0.) { layer = uLay.z; tint = vec3(1.05, .82, .8); rough = .34; meat = true; thr = vec3(.7, .06, .03); }
    else if (tough > 0.) { layer = uLay.y; tint = uTint2; thr = vec3(.2, .12, .06); rough = .5; if (layer == ${L.iron}) { metal = .75; rough = .45; } }
  } else if (vKind == 1) { layer = ${L.bone}; tint = vec3(1.); scale = .0; rough = .38; thr = vec3(.3, .2, .1); }
  else if (vKind == 2) { layer = ${L.iron}; tint = vec3(1.25); metal = .85; rough = .4; thr = vec3(0.); }
  else if (vKind == 4) { layer = ${L.mince}; tint = vec3(1.); rough = .22; meat = true; }
  else if (vKind == 5) { layer = ${L.muscle}; tint = vec3(.9, .7, .7); rough = .3; meat = true; }
  if (inside) { layer = ${L.mince}; tint = vec3(.8, .5, .5); rough = .25; meat = true; metal = 0.; }
  // Lay the picture on from the side that faces it most
  vec3 an = abs(vBn); vec2 uv; vec3 pb = vB * max(uScale, .3) + uSeed;
  if (an.z > an.x && an.z > an.y) uv = pb.xy; else if (an.x > an.y) uv = pb.zy; else uv = pb.zx;
  uv.y = -uv.y;
  vec3 c, n; 
  vec2 gx = dFdx(vB.xy + vB.z) * uScale, gy = dFdy(vB.xy + vB.z) * uScale;
  c = textureGrad(uTexC, vec3(uv, float(layer)), gx, gy).rgb; n = textureGrad(uTexN, vec3(uv, float(layer)), gx, gy).rgb;
  float hgt = n.b; n.xy = n.xy * 2. - 1.;
  if (vKind == 1) { c = mix(vec3(.46, .38, .26), vec3(.13, .07, .035), clamp(1.35 - vAo * 1.25 + (fine - .5) * 1.5 + (big - .5) * .8, 0., 1.)); n.xy *= .45; }
  if (vKind == 2) n.xy *= .4;
  c *= tint;
  vec3 q1 = dFdx(vP), q2 = dFdy(vP); vec2 s1 = dFdx(uv), s2 = dFdy(uv);
  vec3 T = q1 * s2.y - q2 * s1.y, B = q2 * s1.x - q1 * s2.x; float iv = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-14) * sign(s1.x * s2.y - s1.y * s2.x);
  vec2 jump = fwidth(uv); float ok = step(jump.x + jump.y, .25);
  float busy = clamp(dot(fwidth(n.xy), vec2(1.)) * .5, 0., .4) * ok;
  vec3 N = normalize(G + (n.x * T + n.y * B) * iv * .8 * ok);
  float ao = vAo * vAo * mix(.6, 1., hgt);
  // The lip of torn skin: pale edge, dark gap
  if (vKind == 0 && !inside) { float lip = smoothstep(.07, .0, abs(torn)); c *= 1. - .75 * smoothstep(.05, 0., abs(torn - .02)); if (torn < 0.) c = mix(c, vec3(.42, .16, .13), lip * .6); ao *= 1. - .4 * lip; }
  c *= .62 + .7 * big;
  rough = clamp(rough + (.5 - hgt) * .3 + busy, .13, 1.);
  // Blood on it: more in the hollows, running down
  float coat = smoothstep(.62, .9, uHarm.y * .85 + (1. - hgt) * .28 + mid * .35 + (1. - vAo) * .3 - .12);
  c = mix(c, vec3(.075, .003, .004), coat * .85); rough = mix(rough, .14 + busy, coat * .8); metal *= 1. - coat;
  float burnt = smoothstep(.1, .5, uHarm.z * 1.4 - (1. - big) * .5);
  c = mix(c, vec3(.018, .014, .012) + c * .05, burnt); rough = mix(rough, .8, burnt); thr *= 1. - burnt;
  vec3 col = lit(vP, G, N, V, c, rough, metal, ao, .3, c * thr * 2.2);
  // A thin light round the edge, so that a shape never sinks into the dark
  vec3 near = texture(uLight, boxed(vP + G * .6 + vec3(0., .5, 0.))).rgb; float lu = dot(near, vec3(.3, .55, .15));
  float rim = pow(1. - max(dot(N, V), 0.), 3.); col += mix(near, vec3(.75, 1., 1.15) * lu, .7) * rim * (.12 + .3 * (1. - rough)) * ao * smoothstep(-.5, .5, N.y);
  // and a soft white light from beside the camera, so that its flesh keeps its own colour in a red room
  vec3 kl = normalize(V + vec3(0., .9, 0.) + .7 * normalize(cross(V, vec3(0., 1., 0.)) + 1e-4)); float kd = max(dot(N, kl), 0.);
  col += vec3(1., .96, .9) * (lu * .5 + .05) * ao * (c * kd * (1. - metal) + vec3(.05 + .3 * metal) * pow(max(dot(N, normalize(kl + V)), 0.), 2. / max(rough * rough, .02)) * .9);
  if (vKind == 3) { float pu = dot(normalize(vBn), normalize(vec3(1., .1, .5 * sign(vB.z)))); col = uEye * uGlow * (1.2 + 5. * smoothstep(.2, .95, pu)) + col * .25; }
  if (vKind == 6) col = uVent * (.5 + uGlow * 1.6) * (.7 + .3 * sin(uTime * 2.3 + vB.y * 9. + uSeed)) * (.35 + .9 * max(dot(N, V), 0.)) + col * .4;
  if (uBrand.w > 0. && vKind == 0) { // the maker's brand
    float line = smoothstep(.05, .012, abs(big - .5)) + smoothstep(.035, .008, abs(mid - .52)) * .8, on = smoothstep(-.35, .3, vBn.y + (fine - .5) * .5);
    col += uBrand.rgb * uBrand.w * on * (line * (5. + 2.2 * sin(uTime * 2.4 - vB.x * 5. + uSeed)) + pow(1. - max(dot(N, V), 0.), 3.) * .9);
  }
  if (burnt > 0.) col += vec3(1., .22, .03) * smoothstep(.55, .75, fine) * burnt * max(0., uHarm.z - .55) * 5. * (.6 + .4 * sin(uTime * 5. + big * 20.));
  if (uOpen > 0. && vPart == 1) { float cr = smoothstep(.06, 0., abs(mid - .5)) + smoothstep(.05, 0., abs(big - .52)); col += vec3(.45, .85, 1.) * uOpen * (cr * 3.2 + (meat ? .7 : 0.)); }
  if (melt > 0.) { float k = big * .5 + mid * .35 + fine * .15 - melt * 1.05 + .16; col += vec3(.25, 1., .08) * smoothstep(.07, 0., k) * 2.2; }
  o = vec4(col * uGain, 1.);
}`;

/** The skin's settings for one creature. */
export function skinMaterial(bones) {
  const u = {
    ...U, uB: { value: new Float32Array(bones * 12) }, uShow: { value: 0xffff }, uLoose: { value: -1 }, uGroups: { value: 0xffff },
    uLay: { value: new THREE.Vector3() }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uTint2: { value: new THREE.Vector3(1, 1, 1) }, uPlushA: { value: new THREE.Vector3(1, 0.9, 0.9) }, uPlushB: { value: new THREE.Vector3(1, 1, 1) }, uPlushC: { value: new THREE.Vector3(1, 0.6, 0.7) }, uEye: { value: new THREE.Vector3(1, 0.5, 0.1) }, uVent: { value: new THREE.Vector3(1, 0.35, 0.06) },
    uHarm: { value: new THREE.Vector4() }, uSeed: { value: 0 }, uScale: { value: 1 }, uGlow: { value: 1 }, uOpen: { value: 0 }, uGhost: { value: 0 }, uBrand: { value: new THREE.Vector4() },
  };
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: u, defines: { NL: 6, NB: bones }, side: THREE.DoubleSide });
  Object.assign(m.defines, like(m));
  solid.push(m);
  m.shade = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, uniforms: u, defines: { NB: bones }, side: THREE.DoubleSide, fragmentShader: `in vec2 vF; flat in int vPart; flat in int vKind; out vec4 o; ${SHOWN} void main(){ if (gone()) discard; o = vec4(1.); }` });
  return m;
}
/** Start a new material at the quality the others already have. */
function like() {
  const d = solid[0]?.defines ?? {}, out = {};
  for (const k of ["SHADOW", "NL"]) if (d[k] !== undefined) out[k] = d[k];
  return out;
}

export function skinGeometry(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(a.pos, 3));
  g.setAttribute("aNor", new THREE.BufferAttribute(a.nor, 4, true));
  g.setAttribute("aW", new THREE.BufferAttribute(a.wei, 4, true));
  g.setAttribute("aI", new THREE.BufferAttribute(a.ind, 4, false));
  g.setAttribute("aX", new THREE.BufferAttribute(a.aux, 4, true));
  g.setIndex(new THREE.BufferAttribute(a.idx, 1));
  return g;
}

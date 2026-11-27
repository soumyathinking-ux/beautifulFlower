// Beautiful Flower Valley, in 3D.
// Every load builds a new valley from a seed: time of day, sky, terrain, river or lake, grass, flowers and wildlife.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Water } from 'three/addons/objects/Water.js';
import { TAU, clamp, lerp, smooth, hashSeed, makeRand, makeNoise, hsl } from './noise.js';
import { TYPES, makePalette, makeFlowerAtlas } from './flowers.js';
import { Sound } from './sound.js';

const DEG = Math.PI / 180;
const params = new URLSearchParams(location.search);
const fromUrl = parseInt(params.get('seed'), 10);
const seed = Number.isFinite(fromUrl) ? fromUrl >>> 0 : (Math.random() * 1e9) >>> 0;
const QUALITY = { low: 0.35, medium: 0.65, high: 1 }[params.get('quality')] ?? null;

// ───────────────────────── times of day ─────────────────────────
// elev / az: sun angles in degrees (az 0 = straight ahead). sunI / hemiI: light strengths.
const TIMES = [
  { name: 'dawn', w: 1.1, elev: [1.5, 6], az: [-45, 45], turbidity: 7, rayleigh: 2.4, mie: 0.006, mieG: 0.86,
    sun: '#ffc29a', sunI: 2.2, sky: '#a596c4', ground: '#4a4030', hemiI: 1.2, exposure: 0.42, fogD: 0.00042, stars: 0.12,
    cloudLit: '#ffd0b8', cloudShade: '#8b7898', particles: 'pollen' },
  { name: 'morning', w: 1.1, elev: [14, 26], az: [-80, 80], turbidity: 3.2, rayleigh: 1.3, mie: 0.004, mieG: 0.8,
    sun: '#fff2dd', sunI: 3.4, sky: '#b9d4f0', ground: '#4d5a36', hemiI: 1.5, exposure: 0.36, fogD: 0.00028, stars: 0,
    cloudLit: '#ffffff', cloudShade: '#a9b7cc', particles: 'pollen' },
  { name: 'noon', w: 0.6, elev: [48, 64], az: [-100, 100], turbidity: 2.6, rayleigh: 1.0, mie: 0.003, mieG: 0.78,
    sun: '#fffaf0', sunI: 3.8, sky: '#c2dcf5', ground: '#4f5c38', hemiI: 1.6, exposure: 0.32, fogD: 0.00024, stars: 0,
    cloudLit: '#ffffff', cloudShade: '#b4c2d6', particles: 'pollen' },
  { name: 'golden hour', w: 1.6, elev: [4, 11], az: [-55, 55], turbidity: 5.5, rayleigh: 1.9, mie: 0.006, mieG: 0.88,
    sun: '#ffc77f', sunI: 3.0, sky: '#a8b7d4', ground: '#4f4630', hemiI: 1.2, exposure: 0.42, fogD: 0.00034, stars: 0,
    cloudLit: '#ffe0b0', cloudShade: '#9a8ea4', particles: 'pollen' },
  { name: 'sunset', w: 1.5, elev: [0.4, 3], az: [-40, 40], turbidity: 9, rayleigh: 3.2, mie: 0.008, mieG: 0.9,
    sun: '#ff9b5e', sunI: 2.2, sky: '#8f74a2', ground: '#4a3a30', hemiI: 1.0, exposure: 0.5, fogD: 0.0004, stars: 0.05,
    cloudLit: '#ffb07a', cloudShade: '#6c4268', particles: 'pollen' },
  { name: 'dusk', w: 0.8, elev: [-5, -2], az: [-60, 60], turbidity: 4, rayleigh: 2.2, mie: 0.005, mieG: 0.8, night: true,
    sun: '#9fb2e0', sunI: 0.35, sky: '#4a5288', ground: '#1e2230', hemiI: 0.55, exposure: 0.95, fogD: 0.0004, stars: 0.55,
    cloudLit: '#7f78a8', cloudShade: '#2c2a4a', moonChance: 0.6, particles: 'fireflies' },
  { name: 'night', w: 0.8, elev: [-24, -14], az: [-60, 60], turbidity: 2, rayleigh: 1, mie: 0.003, mieG: 0.8, night: true,
    sun: '#a8c0ee', sunI: 0.45, sky: '#26345e', ground: '#0e1220', hemiI: 0.4, exposure: 1.1, fogD: 0.00035, stars: 1,
    cloudLit: '#4a5578', cloudShade: '#161c30', moonChance: 1, particles: 'fireflies' },
];

// ───────────────────────── renderer & camera ─────────────────────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 20000);
camera.layers.enable(1); // layer 1 = grass, flowers, wildlife (kept out of water reflections)

const lin = (hex) => new THREE.Color(hex); // three converts sRGB hex to linear working colours
const linHsl = (h, s, l) => { const c = hsl(h, s, l); return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); };

// ───────────────────────── shared wind (GLSL + JS twins) ─────────────────────────
const WIND_GLSL = /* glsl */`
  uniform float uTime;
  uniform vec2 uWindDir;
  uniform float uWindStr;
  vec2 windAt(vec2 p) {
    float ph = p.x * 0.37 + p.y * 0.21;
    float gust = sin(dot(p, uWindDir) * 0.11 - uTime * 1.25) * 0.5 + 0.5;
    float gust2 = sin(dot(p, uWindDir) * 0.035 - uTime * 0.45) * 0.5 + 0.5;
    float flutter = sin(dot(p, vec2(0.37, 0.93)) * 0.6 + uTime * 2.3 + ph) * 0.18;
    return uWindDir * uWindStr * (0.2 + gust * 0.55 * (0.4 + gust2) + flutter);
  }
`;
function windAtJS(u, x, z) {
  const ph = x * 0.37 + z * 0.21, d = x * u.dir.x + z * u.dir.y;
  const gust = Math.sin(d * 0.11 - u.time * 1.25) * 0.5 + 0.5;
  const gust2 = Math.sin(d * 0.035 - u.time * 0.45) * 0.5 + 0.5;
  const flutter = Math.sin((x * 0.37 + z * 0.93) * 0.6 + u.time * 2.3 + ph) * 0.18;
  const s = u.str * (0.2 + gust * 0.55 * (0.4 + gust2) + flutter);
  return [u.dir.x * s, u.dir.y * s];
}

const LIGHT_GLSL = /* glsl */`
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;   // colour * intensity / PI, like three's lambert
  uniform vec3 uSkyCol;
  uniform vec3 uGroundCol;
`;

// ───────────────────────── build the valley ─────────────────────────
const T0 = performance.now(), timings = {};
const mark = (k) => { timings[k] = Math.round(performance.now() - T0); };
const hs = hashSeed(seed);
const R = makeRand(hs);                         // scene choices
const P = makeRand((hs ^ 0x9e3779b9) >>> 0);    // placement
const N = makeNoise(makeRand(hashSeed(hs + 17)));

const T = R.weighted(TIMES.map((t) => [t, t.w]));
const tropical = R.chance(0.35);
const autumn = !tropical && R.chance(0.2);
const rainy = !T.night && T.name !== 'dawn' && R.chance(0.14);
const rainbow = rainy && T.name !== 'sunset' && R.chance(0.85);
const grassHue = tropical ? R.range(98, 120) : autumn ? R.range(52, 70) : R.range(78, 108);
const grassSat = tropical ? R.range(45, 60) : autumn ? R.range(40, 55) : R.range(32, 50);

// sun (or moon) direction; a rainbow needs the sun behind the viewer
let elev = R.range(...T.elev), az = R.range(...T.az);
if (rainbow) { elev = R.range(24, 34); az = 180 + R.range(-15, 15); }
const sunDir = new THREE.Vector3().setFromSphericalCoords(1, (90 - elev) * DEG, (180 + az) * DEG);
// setFromSphericalCoords: theta measured from +z; az 0 should point down -z (ahead)
let moonDir = null;
if (T.night && R.chance(T.moonChance)) {
  const mel = R.range(18, 42), maz = R.range(-45, 45);
  moonDir = new THREE.Vector3().setFromSphericalCoords(1, (90 - mel) * DEG, (180 + maz) * DEG);
}
const lightDir = T.night ? (moonDir || new THREE.Vector3(0.3, 0.8, -0.5).normalize()) : sunDir;

// ── terrain shape
const floorW = R.range(40, 90), sideW = R.range(160, 260), sideH = R.range(30, 75);
const rollAmp = R.range(10, 26), mtnH = R.range(550, 950) * (tropical ? 1.15 : 1);
const vA1 = R.range(18, 45), vF1 = R.range(0.0035, 0.007), vP1 = R.range(0, TAU);
const vA2 = R.range(6, 16), vF2 = R.range(0.012, 0.02), vP2 = R.range(0, TAU);
const hasRiver = R.chance(tropical ? 0.8 : 0.68);
const riverW = R.range(4.5, 9);
const ox = R.range(0, 500), oz = R.range(0, 500);
let valleyX0 = R.range(-25, 25);
const valleyX = (z) => valleyX0 + vA1 * Math.sin(z * vF1 + vP1) + vA2 * Math.sin(z * vF2 + vP2);
const camX0 = valleyX(0) + (hasRiver ? (R.chance(0.5) ? 1 : -1) * R.range(riverW * 2 + 4, 40) : R.range(-25, 25));

let lake = null;
if (R.chance(hasRiver ? 0.35 : 0.5)) {
  const lz = -R.range(90, 320);
  lake = { x: valleyX(lz) + R.range(-15, 15), z: lz, rx: R.range(35, 90), rz: R.range(25, 70) };
}
const WATER_Y = 0;

function height(x, z) {
  const dz = -z;
  const cx = valleyX(z), d = Math.abs(x - cx);
  let h = 1.4;
  const ts = Math.pow(Math.max(0, d - floorW) / sideW, 1.5);
  h += sideH * ts / (1 + ts * 0.3); // valley sides rise, then level off
  h += (N.fbm2(x * 0.0032 + ox, z * 0.0032 + oz, 4) - 0.5) * 2 * rollAmp * smooth(floorW * 0.4, floorW * 2.5, d);
  h += (N.fbm2(x * 0.017 + ox, z * 0.017 - oz, 3) - 0.5) * 2 * 2.2;
  h += (N.n2(x * 0.09, z * 0.09) - 0.5) * 0.35;
  const m = smooth(1300, 2800, dz);
  if (m > 0) h += m * (0.12 + N.ridged(x * 0.00055 + ox, z * 0.00055 + oz, 4)) * mtnH;
  h += smooth(300, 1400, dz) * Math.max(0, N.fbm2(x * 0.0012 - ox, z * 0.0012, 3) - 0.35) * 220;
  h = Math.max(h, 0.8 + (N.n2(x * 0.05, z * 0.05) - 0.5) * 0.4); // dry land stays above the water level
  if (hasRiver) {
    const rd = Math.abs(x - cx), carve = 1 - smooth(450, 900, dz);
    const bank = smooth(riverW * 0.75, riverW * 2.4, rd);
    h = lerp(lerp(h, -1.3, carve), h, bank);
  }
  if (lake) {
    const ld = ((x - lake.x) / lake.rx) ** 2 + ((z - lake.z) / lake.rz) ** 2;
    const wob = 1 + (N.n2(x * 0.05, z * 0.05) - 0.5) * 0.3;
    h = lerp(-2.2, h, smooth(0.65 * wob, 1.25 * wob, ld));
  }
  return h;
}

const camGround = height(camX0, 0);
camera.position.set(camX0, Math.max(camGround, WATER_Y + 0.5) + 1.55, 0);
// look along the valley, slightly down
const aimZ = -420, aimX = valleyX(aimZ) * 0.6 + camX0 * 0.4;
const baseYaw = Math.atan2(-(aimX - camX0), -aimZ);   // rotation around Y
const basePitch = -R.range(2.5, 5.5) * DEG;
camera.rotation.order = 'YXZ';
camera.rotation.set(basePitch, baseYaw, 0);
const fwd = new THREE.Vector3(-Math.sin(baseYaw), 0, -Math.cos(baseYaw));
const right = new THREE.Vector3(Math.cos(baseYaw), 0, -Math.sin(baseYaw));

// ── colours (linear)
const lushC = linHsl(grassHue + 2, grassSat + 10, tropical ? 30 : 33);
const dryC = linHsl(grassHue - (autumn ? 10 : 30), grassSat - 4, autumn ? 48 : 42);
const deepC = linHsl(grassHue + 12, grassSat, 18);
const rockC = tropical ? linHsl(grassHue + 20, 28, 20) : linHsl(R.range(25, 40), R.range(6, 14), R.range(34, 44));
const rockD = tropical ? linHsl(grassHue + 30, 30, 12) : linHsl(R.range(210, 230), 8, 22);
const snowC = new THREE.Color(0.62, 0.66, 0.74);
const mudC = linHsl(32, 22, 24), bedC = linHsl(38, 18, 16);
const hasSnow = !tropical && R.chance(0.6);
const snowLine = R.range(520, 820);
const dryAt = (x, z) => smooth(0.38, 0.68, N.fbm2(x * 0.012 + 40, z * 0.012 - 30, 3)) * (autumn ? 1 : R2.dry);
const R2 = { dry: R.range(0.25, 0.75) };

// ── species
const pal = makePalette(R);
const typeNames = Object.keys(TYPES);
const nSpecies = R.int(4, 6);
const species = [];
for (let i = 0; i < nSpecies; i++) {
  const type = R.weighted(typeNames.map((t) => [t, TYPES[t].w]));
  let [h, s, l] = pal.next();
  if (autumn) { h = R.chance(0.6) ? R.range(10, 55) : h; }
  const ctr = R.pick(TYPES[type].center);
  species.push({
    type, h, s, l, center: (type === 'daisy' && h > 35 && h < 65 && s > 60) ? [25, 60, 28] : ctr,
    bi: type === 'spike' && R.chance(0.4) ? R.range(-60, 60) : 0,
    weight: R.range(0.6, 1.4), ox: R.range(0, 200), oz: R.range(0, 200),
    size: TYPES[type].size * R.range(0.85, 1.15), stem: TYPES[type].height * R.range(0.85, 1.2),
    col: linHsl(h, s, l),
  });
}
const flowerDensity = (x, z) => smooth(0.32, 0.62, N.fbm2(x * 0.03 + 50, z * 0.03, 3));

const pickSpecies = (x, z) => {
  if (P.chance(0.08)) return P.int(0, species.length - 1);
  let best = 0, bv = -1;
  for (let i = 0; i < species.length; i++) {
    const sp = species[i], v = N.fbm2(x * 0.02 + sp.ox, z * 0.02 + sp.oz, 2) * sp.weight;
    if (v > bv) { bv = v; best = i; }
  }
  return best;
};

// ───────────────────────── terrain mesh ─────────────────────────
{
  const NU = 360, NV = 440, FAR = 6500, NEAR = -40;
  const verts = (NU + 1) * (NV + 1);
  const pos = new Float32Array(verts * 3), col = new Float32Array(verts * 3);
  const c = new THREE.Color();
  for (let j = 0; j <= NV; j++) {
    const v = j / NV, dz = NEAR + (FAR - NEAR) * Math.pow(v, 2.4);
    const half = 40 + Math.max(0, dz) * 2.2;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU * 2 - 1;
      const x = camX0 + u * half, z = -dz;
      const k = (j * (NU + 1) + i) * 3;
      pos[k] = x; pos[k + 1] = height(x, z); pos[k + 2] = z;
    }
  }
  const idx = new Uint32Array(NU * NV * 6);
  let q = 0;
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, d = a + NU + 1, e = d + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = d; idx[q++] = b; idx[q++] = e; idx[q++] = d; // counter-clockwise from above
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal.array;
  const tint = new THREE.Color();
  for (let vI = 0; vI < verts; vI++) {
    const k = vI * 3, x = pos[k], h = pos[k + 1], z = pos[k + 2], dz = -z;
    const slope = 1 - nrm[k + 1];
    const dry = dryAt(x, z);
    c.copy(lushC).lerp(dryC, dry);
    c.lerp(deepC, smooth(0.55, 0.3, N.fbm2(x * 0.006, z * 0.006, 2)) * 0.5);
    // distant flower fields tint the grass
    if (dz > 40 && h < 120) {
      const fd = flowerDensity(x, z);
      if (fd > 0.05) { tint.copy(species[pickSpecies(x, z)].col); c.lerp(tint, fd * 0.13 * smooth(40, 160, dz) * (1 - smooth(600, 1200, dz))); }
    }
    const rockT = Math.max(smooth(0.32, 0.55, slope), smooth(120, 260, h) * 0.85);
    if (rockT > 0) { tint.copy(rockC).lerp(rockD, smooth(0.4, 0.8, slope)); c.lerp(tint, rockT); }
    if (hasSnow && h > snowLine + (N.n2(x * 0.01, z * 0.01) - 0.5) * 160) c.lerp(snowC, smooth(0.75, 0.45, slope));
    if (h < 0.9) c.lerp(mudC, smooth(0.9, 0.1, h));
    if (h < -0.2) c.copy(bedC);
    const g = 0.9 + (N.n2(x * 0.3, z * 0.3) - 0.5) * 0.18;
    col[k] = c.r * g; col[k + 1] = c.g * g; col[k + 2] = c.b * g;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true; terrain.castShadow = true;
  scene.add(terrain);
}

mark('terrain');
// ───────────────────────── lights ─────────────────────────
const sunLight = new THREE.DirectionalLight(lin(T.sun), T.sunI * (rainbow ? 0.9 : rainy ? 0.6 : 1));
const shadowCenter = camera.position.clone().addScaledVector(fwd, 220);
sunLight.position.copy(shadowCenter).addScaledVector(lightDir, 2500);
sunLight.target.position.copy(shadowCenter);
sunLight.castShadow = lightDir.y > 0.02;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -420, right: 420, top: 420, bottom: -420, near: 10, far: 6000 });
sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 1.2;
scene.add(sunLight, sunLight.target);
const hemi = new THREE.HemisphereLight(lin(T.sky), lin(T.ground), T.hemiI * (rainy ? 0.85 : 1));
scene.add(hemi);

const lightU = {
  uSunDir: { value: lightDir.clone() },
  uSunCol: { value: lin(T.sun).multiplyScalar(sunLight.intensity / Math.PI) },
  uSkyCol: { value: lin(T.sky).multiplyScalar(hemi.intensity / Math.PI) },
  uGroundCol: { value: lin(T.ground).multiplyScalar(hemi.intensity / Math.PI) },
};
const windDirV = new THREE.Vector2(R.range(-1, 1), R.range(-0.4, 0.4)).normalize();
const windU = { uTime: { value: 0 }, uWindDir: { value: windDirV }, uWindStr: { value: R.range(0.14, 0.26) * (rainy ? 1.5 : 1) } };
const windJS = { dir: windDirV, get str() { return windU.uWindStr.value; }, time: 0 };

// ───────────────────────── sky, fog, clouds, stars, moon ─────────────────────────
const sky = new Sky();
sky.scale.setScalar(15000);
{
  const u = sky.material.uniforms;
  u.turbidity.value = T.turbidity * (rainy ? 1.8 : 1);
  u.rayleigh.value = T.rayleigh;
  u.mieCoefficient.value = T.mie;
  u.mieDirectionalG.value = T.mieG;
  u.sunPosition.value.copy(sunDir);
}
scene.add(sky);
if (T.name === 'night') {
  // the daylight sky model turns muddy far below the horizon; night gets its own deep blue dome
  sky.visible = false;
  const nightSky = new THREE.Mesh(new THREE.SphereGeometry(7400, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uTop: { value: lin('#03071a') }, uHor: { value: lin('#1a2a4c') }, uMoon: { value: moonDir || new THREE.Vector3(0, -1, 0) } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uTop, uHor, uMoon; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); vec3 c = mix(uHor, uTop, pow(clamp(d.y, 0.0, 1.0), 0.45));
        c += vec3(0.25, 0.3, 0.45) * pow(max(dot(d, uMoon), 0.0), 24.0) * 0.6;
        gl_FragColor = vec4(c * 2.5, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  }));
  nightSky.renderOrder = -1;
  scene.add(nightSky);
  scene.userData.nightSky = nightSky;
}
renderer.toneMappingExposure = T.exposure * (rainy && !rainbow ? 0.9 : 1);

const fog = new THREE.FogExp2(0x000000, T.fogD * (rainy ? 1.4 : 1) * (tropical ? 1.35 : 1));
scene.fog = fog;

const cloudMat = new THREE.ShaderMaterial({
  uniforms: {
    uTime: windU.uTime, uSunDir: { value: lightDir }, uCover: { value: rainbow ? R.range(0.44, 0.5) : rainy ? R.range(0.32, 0.4) : R.range(0.42, 0.68) },
    uLit: { value: lin(rainy ? '#a7abb4' : T.cloudLit) }, uShade: { value: lin(rainy ? '#4b4f5a' : T.cloudShade) },
    uSunCol: { value: lin(T.sun) }, uDrift: { value: new THREE.Vector2(windDirV.x, windDirV.y).multiplyScalar(0.004) },
    uScale: { value: R.range(0.8, 1.4) }, uBright: { value: T.night ? 0.35 : 1.2 },
  },
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform float uTime, uCover, uScale, uBright;
    uniform vec3 uSunDir, uLit, uShade, uSunCol;
    uniform vec2 uDrift;
    varying vec3 vDir;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
    void main() {
      vec3 d = normalize(vDir);
      if (d.y < 0.0) discard;
      vec2 p = d.xz / (d.y + 0.12) * uScale + uDrift * uTime;
      float w = fbm(p * 0.7 + 3.0);
      float n = fbm(p + (w - 0.5) * 0.6);
      float dens = smoothstep(uCover, uCover + 0.22, n) * smoothstep(0.0, 0.18, d.y);
      if (dens < 0.003) discard;
      float n2 = fbm(p + (w - 0.5) * 0.6 + uSunDir.xz * 0.06);
      float lit = clamp(0.55 + (n - n2) * 6.0, 0.0, 1.0);
      vec3 col = mix(uShade, uLit, lit) * uBright;
      float sunGlow = pow(max(dot(d, uSunDir), 0.0), 6.0);
      col += uSunCol * sunGlow * (1.0 - dens) * 1.6 * uBright;
      gl_FragColor = vec4(col * 2.2, dens * 0.95);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
  side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
});
const clouds = new THREE.Mesh(new THREE.SphereGeometry(7000, 48, 24), cloudMat);
clouds.renderOrder = 1;
scene.add(clouds);

if (T.stars > 0) {
  const n = 2500, pos = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = P() * TAU, y = Math.pow(P(), 0.7), r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 6500, y * 6500, Math.sin(a) * r * 6500], i * 3); ph[i] = P() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: windU.uTime, uAlpha: { value: T.stars } },
    vertexShader: `attribute float aPh; uniform float uTime; varying float vA;
      void main(){ vA = 0.55 + 0.45 * sin(uTime * (1.0 + fract(aPh) * 2.0) + aPh); gl_PointSize = 1.0 + fract(aPh * 7.0) * 1.6;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uAlpha; varying float vA; void main(){ gl_FragColor = vec4(vec3(1.0), vA * uAlpha); }`,
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  });
  const stars = new THREE.Points(g, m); stars.renderOrder = 0; scene.add(stars);
}
if (moonDir) {
  const mc = document.createElement('canvas'); mc.width = mc.height = 256;
  const g = mc.getContext('2d'), gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(230,236,255,0.9)'); gr.addColorStop(0.12, 'rgba(230,236,255,0.9)');
  gr.addColorStop(0.14, 'rgba(200,215,255,0.25)'); gr.addColorStop(1, 'rgba(200,215,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(150,150,170,0.25)';
  for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(128 + P.range(-18, 18), 128 + P.range(-18, 18), P.range(3, 8), 0, TAU); g.fill(); }
  const tex = new THREE.CanvasTexture(mc); tex.colorSpace = THREE.SRGBColorSpace;
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
  moon.position.copy(camera.position).addScaledVector(moonDir, 6000); moon.scale.setScalar(900);
  scene.add(moon);
}

// fog colour = what the sky actually shows at the horizon, read back from the screen
function matchFogToSky() {
  const skyObj = scene.userData.nightSky || sky;
  const probe = new THREE.Scene(); probe.add(skyObj);
  const cam = camera.clone(); cam.rotation.set(1.5 * DEG, baseYaw, 0); cam.updateMatrixWorld();
  renderer.setRenderTarget(null);
  renderer.render(probe, cam);
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(4 * 9);
  gl.readPixels(Math.floor(w / 2) - 4, Math.floor(h / 2), 9, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let r = 0, g2 = 0, b = 0;
  for (let i = 0; i < 9; i++) { r += px[i * 4]; g2 += px[i * 4 + 1]; b += px[i * 4 + 2]; }
  scene.add(skyObj);
  // fog is blended after tone mapping, in display colours
  fog.color.setRGB(r / 9 / 255, g2 / 9 / 255, b / 9 / 255, THREE.LinearSRGBColorSpace);
  if (rainy) fog.color.lerp(new THREE.Color().setRGB(0.5, 0.53, 0.57, THREE.LinearSRGBColorSpace), 0.75); // grey rain haze
}
matchFogToSky();

// ───────────────────────── water ─────────────────────────
if (hasRiver || lake) {
  const nc = document.createElement('canvas'); nc.width = nc.height = 256;
  const g = nc.getContext('2d'), img = g.createImageData(256, 256);
  const NN = makeNoise(makeRand(hs + 99));
  const hgt = (x, y) => NN.n2(x / 16, y / 16) * 0.6 + NN.n2(x / 6, y / 6) * 0.3 + NN.n2(x / 3, y / 3) * 0.1;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    // periodic sampling so the normal map tiles
    const s = (xx, yy) => hgt(((xx % 256) + 256) % 256, ((yy % 256) + 256) % 256);
    const dx = (s(x + 1, y) - s(x - 1, y)) * 6, dy = (s(x, y + 1) - s(x, y - 1)) * 6;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize(), o = (y * 256 + x) * 4;
    img.data[o] = (n.x * 0.5 + 0.5) * 255; img.data[o + 1] = (n.y * 0.5 + 0.5) * 255; img.data[o + 2] = (n.z * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const normals = new THREE.CanvasTexture(nc);
  normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
  const water = new Water(new THREE.PlaneGeometry(3000, 1600), {
    textureWidth: 1024, textureHeight: 1024, waterNormals: normals, sunDirection: lightDir.clone(),
    eye: camera.position, sunColor: lin(T.sun), waterColor: tropical ? lin('#0d3a36') : lin('#0f2c38'), distortionScale: 1.6, fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(camX0, WATER_Y, -750);
  water.material.uniforms.size.value = 3.5;
  water.userData.tick = (t) => { water.material.uniforms.time.value = t * 0.35; };
  scene.add(water);
  scene.userData.water = water;
}

// ───────────────────────── grass & flowers ─────────────────────────
const screenScale = clamp(Math.sqrt((window.innerWidth * window.innerHeight) / (1920 * 1080)), 0.45, 1.2);
const coarse = matchMedia('(pointer: coarse)').matches;
const quality = QUALITY ?? (coarse ? 0.45 : 1) * screenScale;
const GRASS_FAR = 95;

function bladeGeometry(segs, taper) {
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const y = i / segs, w = i === segs ? 0 : Math.pow(1 - y, taper) * 0.5;
    pos.push(-w, y, 0, w, y, 0);
  }
  for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function bladeMaterial(rootCol, tipCol, dryRoot, dryTip) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uRoot: { value: rootCol }, uTip: { value: tipCol }, uDryRoot: { value: dryRoot }, uDryTip: { value: dryTip },
    }]),
    vertexShader: /* glsl */`
      ${WIND_GLSL}
      attribute vec3 iPos;
      attribute vec4 iP;   // height, width, yaw, dryness
      varying float vH; varying float vDry; varying vec3 vN; varying vec3 vWorld; varying float vJit;
      #include <fog_pars_vertex>
      void main() {
        float h = position.y, H = iP.x;
        vJit = fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float c = cos(iP.z), s = sin(iP.z);
        vec3 p = vec3(position.x * iP.y * c, h * H, -position.x * iP.y * s);
        vec2 w = windAt(iPos.xz);
        float bend = h * h;
        p.xz += (w + vec2(s, c) * 0.12) * bend * H;
        p.y -= length(w) * bend * H * 0.35;
        vec3 world = iPos + p;
        vN = normalize(vec3(s, 0.45, c));
        vH = h; vDry = iP.w; vWorld = world;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */`
      ${LIGHT_GLSL}
      uniform vec3 uRoot, uTip, uDryRoot, uDryTip;
      varying float vH; varying float vDry; varying vec3 vN; varying vec3 vWorld; varying float vJit;
      #include <fog_pars_fragment>
      void main() {
        float dry = clamp(vDry + (vJit - 0.5) * 0.35, 0.0, 1.0);
        vec3 albedo = mix(mix(uRoot, uTip, vH), mix(uDryRoot, uDryTip, vH), dry);
        albedo *= (0.82 + vJit * 0.36) * mix(0.4, 1.0, smoothstep(0.0, 0.65, vH));
        vec3 V = normalize(cameraPosition - vWorld);
        // far blades are shaded like the ground under them so the meadow blends into the terrain
        float fd = smoothstep(45.0, 90.0, length(cameraPosition.xz - vWorld.xz));
        vec3 N = normalize(mix(normalize(vN), vec3(0.0, 1.0, 0.0), fd));
        float ndl = mix(abs(dot(N, uSunDir)), max(dot(N, uSunDir), 0.0), fd);
        float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 4.0) * vH * (1.0 - fd);
        vec3 light = mix(uGroundCol, uSkyCol, mix(0.6, 1.0, fd)) + uSunCol * (ndl * mix(0.8, 1.0, fd) + 0.12 * (1.0 - fd)) * step(0.0, uSunDir.y + 0.05) + uSunCol * back * 1.3;
        gl_FragColor = vec4(albedo * light, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
    side: THREE.DoubleSide, fog: true,
  });
}

function addUniforms(mat) {
  Object.assign(mat.uniforms, windU, lightU);
  return mat;
}

// sample a spot in front of the camera; returns null if it's off the grass
function sampleGround(maxDz, bias) {
  const dz = 1.0 + (maxDz - 1.0) * Math.pow(P(), bias);
  const lx = (P() * 2 - 1) * (dz * 1.25 + 2.5);
  const x = camera.position.x + right.x * lx + fwd.x * dz;
  const z = camera.position.z + right.z * lx + fwd.z * dz;
  const h = height(x, z);
  if (h < 0.55) return null;
  return { x, z, h, dz };
}

{
  const count = Math.round(170000 * quality);
  const g = bladeGeometry(4, 1.3);
  const iPos = new Float32Array(count * 3), iP = new Float32Array(count * 4);
  let n = 0;
  for (let tries = 0; tries < count * 2 && n < count; tries++) {
    const s = sampleGround(GRASS_FAR, 1.55);
    if (!s) continue;
    const dry = dryAt(s.x, s.z);
    const far = 1 + s.dz / 22;
    iPos.set([s.x, s.h - 0.03, s.z], n * 3);
    const edge = smooth(GRASS_FAR, GRASS_FAR * 0.75, s.dz);
    iP.set([P.range(0.22, 0.75) * (1.1 - dry * 0.35) * (1 + s.dz / 140) * (0.25 + 0.75 * edge), P.range(0.03, 0.058) * far, P() * TAU, dry], n * 4);
    n++;
  }
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(iP, 4));
  g.instanceCount = n;
  const mat = addUniforms(bladeMaterial(
    lushC.clone().multiplyScalar(0.7), linHsl(grassHue - 4, grassSat + 14, tropical ? 36 : 40),
    dryC.clone().multiplyScalar(0.75), dryC.clone().lerp(linHsl(46, 40, 66), 0.35),
  ));
  const grass = new THREE.Mesh(g, mat);
  grass.frustumCulled = false; grass.layers.set(1);
  scene.add(grass);
}

mark('grass');
const flowerTips = []; // for butterflies: { x, z, base y, stem height }
{
  const perSpecies = species.map(() => []);
  const total = Math.round(14000 * quality);
  for (let tries = 0; tries < total * 4 && perSpecies.reduce((a, b) => a + b.length, 0) < total; tries++) {
    const s = sampleGround(70, 1.35);
    if (!s || P() > flowerDensity(s.x, s.z) * 0.92 + 0.04) continue;
    const si = pickSpecies(s.x, s.z), sp = species[si];
    perSpecies[si].push({
      x: s.x, z: s.z, y: s.h - 0.02, stem: P.range(0.22, 0.55) * sp.stem * (1 + s.dz / 160),
      size: P.range(0.75, 1.25) * sp.size * (1 + s.dz / 90), yaw: P() * TAU, tilt: P.range(0.15, 0.95), v: P.int(0, 3),
    });
  }
  // stems share the grass shader
  const all = perSpecies.flat();
  {
    const g = bladeGeometry(3, 0.2);
    const iPos = new Float32Array(all.length * 3), iP = new Float32Array(all.length * 4);
    all.forEach((f, i) => { iPos.set([f.x, f.y, f.z], i * 3); iP.set([f.stem, 0.007 * f.size * 1.6, f.yaw, 0], i * 4); });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(iP, 4));
    g.instanceCount = all.length;
    const sc = linHsl(grassHue + 4, grassSat + 4, 26);
    const stems = new THREE.Mesh(g, addUniforms(bladeMaterial(sc.clone().multiplyScalar(0.7), sc, sc, sc)));
    stems.frustumCulled = false; stems.layers.set(1);
    scene.add(stems);
  }
  // heads: one instanced quad mesh per species, textured from the 2D painters
  species.forEach((sp, si) => {
    const list = perSpecies[si];
    if (!list.length) return;
    const atlas = makeFlowerAtlas(sp, R, grassHue);
    const tex = new THREE.CanvasTexture(atlas.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const iBase = new Float32Array(list.length * 3), iA = new Float32Array(list.length * 4), iV = new Float32Array(list.length);
    const R0 = 0.055; // metres per design radius
    list.forEach((f, i) => {
      iBase.set([f.x, f.y, f.z], i * 3); iA.set([f.stem, f.size * R0, f.yaw, f.tilt], i * 4); iV[i] = f.v;
      flowerTips.push({ x: f.x, z: f.z, y: f.y, stem: f.stem, dz: Math.hypot(f.x - camera.position.x, f.z - camera.position.z) });
    });
    g.setAttribute('iBase', new THREE.InstancedBufferAttribute(iBase, 3));
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(iA, 4));
    g.setAttribute('iV', new THREE.InstancedBufferAttribute(iV, 1));
    g.instanceCount = list.length;
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uMap: { value: tex }, uBox: { value: new THREE.Vector4(atlas.w, atlas.h, atlas.ax, atlas.ay) }, uRadial: { value: atlas.radial ? 1 : 0 },
      }]),
      vertexShader: /* glsl */`
        ${WIND_GLSL}
        attribute vec3 iBase; attribute vec4 iA; attribute float iV;
        uniform vec4 uBox; uniform float uRadial;
        varying vec2 vUv; varying vec3 vN; varying vec3 vWorld;
        #include <fog_pars_vertex>
        void main() {
          float H = iA.x;
          vec2 w = windAt(iBase.xz);
          vec3 tip = iBase + vec3(w.x * H, H - length(w) * H * 0.35, w.y * H);
          vec2 q = position.xy + 0.5;
          vec2 d = vec2((q.x - uBox.z) * uBox.x, ((1.0 - q.y) - uBox.w) * uBox.y) * iA.y;
          vec3 p;
          if (uRadial > 0.5) {
            float cy = cos(iA.z), sy = sin(iA.z);
            vec3 f = vec3(d.x * cy - d.y * sy, 0.0, d.x * sy + d.y * cy);
            float tl = iA.w + length(w) * 0.8, ct = cos(tl), st = sin(tl);
            p = vec3(f.x, -f.z * st, f.z * ct);
            vN = vec3(0.0, ct, st);
          } else {
            vec2 tc = normalize(cameraPosition.xz - tip.xz);
            vec3 rgt = vec3(tc.y, 0.0, -tc.x);
            p = rgt * d.x + vec3(0.0, -d.y, 0.0);
            vN = normalize(vec3(tc.x, 0.4, tc.y));
          }
          vec3 world = tip + p;
          vWorld = world;
          float col = mod(iV, 2.0), row = floor(iV / 2.0);
          vUv = vec2((q.x + col) * 0.5, (q.y + (1.0 - row)) * 0.5);
          vec4 mvPosition = viewMatrix * vec4(world, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: /* glsl */`
        ${LIGHT_GLSL}
        uniform sampler2D uMap;
        varying vec2 vUv; varying vec3 vN; varying vec3 vWorld;
        #include <fog_pars_fragment>
        void main() {
          vec4 t = texture2D(uMap, vUv);
          if (t.a < 0.45) discard;
          vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
          float ndl = max(dot(N, uSunDir), 0.0);
          float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 3.0);
          vec3 light = mix(uGroundCol, uSkyCol, 0.7) * 1.2 + uSunCol * (ndl * 0.85 + 0.25) * step(0.0, uSunDir.y + 0.05) + uSunCol * back * 0.9;
          gl_FragColor = vec4(t.rgb * light, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `,
      side: THREE.DoubleSide, fog: true,
    });
    addUniforms(mat);
    const heads = new THREE.Mesh(g, mat);
    heads.frustumCulled = false; heads.layers.set(1);
    scene.add(heads);
  });
}

mark('flowers');
// ───────────────────────── particles: pollen, fireflies, rain ─────────────────────────
function floaters(n, opts) {
  const pos = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = sampleGround(opts.far, 1.2) || { x: camera.position.x + fwd.x * 10, z: camera.position.z + fwd.z * 10, h: camGround };
    pos.set([s.x, s.h + P.range(...opts.y), s.z], i * 3); ph[i] = P() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: windU.uTime, uCol: { value: opts.col }, uSize: { value: opts.size * renderer.getPixelRatio() }, uGlow: { value: opts.glow ? 1 : 0 } },
    vertexShader: /* glsl */`
      attribute float aPh; uniform float uTime, uSize, uGlow; varying float vA;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.31 + aPh) * 1.6, sin(uTime * 0.47 + aPh * 1.7) * 0.5, cos(uTime * 0.27 + aPh * 0.6) * 1.6);
        vA = uGlow > 0.5 ? pow(max(sin(uTime * (0.6 + fract(aPh) * 0.9) + aPh), 0.0), 2.0) : 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = min(uSize * (uGlow > 0.5 ? 1.0 + vA : 1.0) * 40.0 / -mv.z, 14.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol; varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(uCol * (0.6 + a), a * vA); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.layers.set(1);
  scene.add(pts);
}
if (T.particles === 'fireflies') floaters(Math.round(160 * quality + 40), { far: 45, y: [0.3, 1.8], col: new THREE.Color(1.6, 2.2, 0.7), size: 3.2, glow: true });
else if (!rainy) floaters(Math.round(220 * quality + 40), { far: 30, y: [0.4, 2.5], col: lin(T.sun).multiplyScalar(0.35), size: 0.22 });

if (rainy) {
  const n = Math.round(2600 * quality + 700), pos = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const x = (P() * 2 - 1) * 30, y = P() * 24, z = -P() * 45 - 1, len = P.range(0.25, 0.45);
    pos.set([x, y, z, x + windDirV.x * 0.08, y + len, z + windDirV.y * 0.08], i * 6);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: windU.uTime, uCam: { value: camera.position } },
    vertexShader: /* glsl */`
      uniform float uTime; uniform vec3 uCam;
      void main() {
        vec3 p = position; float seed = fract(sin(dot(floor(position.xz * 7.0), vec2(12.9, 78.2))) * 437.5);
        p.y = mod(p.y - uTime * (13.0 + seed * 4.0), 24.0) - 4.0;
        vec4 mv = viewMatrix * vec4(p + vec3(uCam.x, uCam.y - 6.0, uCam.z), 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `void main(){ gl_FragColor = vec4(0.72, 0.75, 0.82, 0.13); }`,
    transparent: true, depthWrite: false,
  });
  const rain = new THREE.LineSegments(g, m);
  rain.frustumCulled = false; rain.layers.set(1);
  rain.rotation.y = baseYaw;
  scene.add(rain);
}

if (rainbow) {
  const anti = sunDir.clone().negate(), D = 700; // the rain that forms the bow is in the valley, in front of the mountains
  const rIn = D * Math.tan(40.5 * DEG), rOut = D * Math.tan(42.5 * DEG);
  const ring = new THREE.Mesh(new THREE.RingGeometry(rIn * 0.96, rOut * 1.04, 256, 1), new THREE.ShaderMaterial({
    uniforms: { uIn: { value: rIn }, uOut: { value: rOut } },
    vertexShader: `varying float vR; void main(){ vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uIn, uOut; varying float vR;
      vec3 spectrum(float t) { return clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0); }
      void main() {
        float t = (vR - uIn) / (uOut - uIn);
        float edge = smoothstep(-0.08, 0.15, t) * smoothstep(1.08, 0.85, t);
        vec3 c = spectrum(clamp(1.0 - t, 0.0, 1.0) * 0.8);
        gl_FragColor = vec4(c * 0.35, edge * 0.5);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
  }));
  ring.renderOrder = 2;
  ring.position.copy(camera.position).addScaledVector(anti, D);
  ring.lookAt(camera.position);
  scene.add(ring);
}

// ───────────────────────── birds ─────────────────────────
const BIRDS = {
  dawn: ['songbirds', 'geese'], morning: ['songbirds', 'swallows', 'hawk'], noon: ['hawk', 'songbirds'],
  'golden hour': ['geese', 'songbirds', 'swallows'], sunset: ['geese', 'geese'], dusk: ['bats'], night: ['bats'],
};
const birdTypes = rainy ? [] : (BIRDS[T.name] || []);
const birdMat = new THREE.MeshBasicMaterial({ color: T.night ? 0x0a0c14 : 0x1c1a1e, side: THREE.DoubleSide, fog: true });
const wingGeo = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.18, 0, 0, 0.22, 1, 0, -0.05, 0.55, 0, 0.12], 3));
  g.setIndex([0, 1, 3, 0, 3, 2]); g.computeVertexNormals(); return g;
})();
const bodyGeo = new THREE.CapsuleGeometry(0.09, 0.5, 2, 6).rotateX(Math.PI / 2);
const flocks = [];
function makeBird(scale, neck) {
  const b = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, birdMat); body.scale.set(1, 1, neck); b.add(body);
  const l = new THREE.Mesh(wingGeo, birdMat), r2 = new THREE.Mesh(wingGeo, birdMat);
  r2.scale.x = -1; b.add(l, r2); b.userData.wings = [l, r2];
  b.scale.setScalar(scale); b.traverse((o) => o.layers.set(1));
  return b;
}
function spawnFlock(initial) {
  if (!birdTypes.length) return;
  const type = birdTypes[(Math.random() * birdTypes.length) | 0];
  const cfg = { songbirds: [6, 14, 0.35, 9, 11], geese: [5, 11, 0.9, 13, 4.5], hawk: [1, 1, 1.3, 7, 2.5], swallows: [2, 5, 0.3, 16, 13], bats: [3, 6, 0.35, 8, 15] }[type];
  const n = cfg[0] + ((Math.random() * (cfg[1] - cfg[0] + 1)) | 0);
  const dist = type === 'swallows' || type === 'bats' ? lerp(12, 40, Math.random()) : lerp(60, 260, Math.random());
  const dir = Math.random() < 0.5 ? 1 : -1;
  const center = camera.position.clone().addScaledVector(fwd, dist);
  const alt = type === 'swallows' || type === 'bats' ? lerp(2, 7, Math.random()) : lerp(18, 70, Math.random()) * (dist / 120);
  const span = dist * 1.6 + 40;
  const group = { type, dir, n, members: [], speed: cfg[3], flap: cfg[4], t: 0, span,
    start: center.clone().addScaledVector(right, -dir * span * (initial ? Math.random() * 1.4 - 0.7 : 1)).setY(camera.position.y + alt) };
  for (let i = 0; i < n; i++) {
    const b = makeBird(cfg[2], type === 'geese' ? 1.6 : 1);
    let off;
    if (type === 'geese') { const row = Math.ceil(i / 2), s = i % 2 ? 1 : -1; off = new THREE.Vector3(-dir * row * 1.6, 0, s * row * 1.3); }
    else off = new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6);
    if (type === 'hawk') off.set(0, 0, 0);
    group.members.push({ b, off, ph: Math.random() * TAU });
    scene.add(b);
  }
  flocks.push(group);
}
let nextFlock = 3 + Math.random() * 5;
function updateBirds(t, dt) {
  if (!birdTypes.length) return;
  if (!flocks.length && t < 1) spawnFlock(true);
  nextFlock -= dt;
  if (nextFlock <= 0) { if (flocks.length < 3) spawnFlock(false); nextFlock = 6 + Math.random() * 12; }
  for (let f = flocks.length - 1; f >= 0; f--) {
    const g = flocks[f]; g.t += dt;
    const travel = g.type === 'hawk' ? g.t * 1.5 : g.t * g.speed;
    const base = g.start.clone().addScaledVector(right, g.dir * travel);
    if (g.type === 'hawk') base.add(new THREE.Vector3(Math.cos(g.t * 0.3) * 30, 0, Math.sin(g.t * 0.3) * 30));
    for (const m of g.members) {
      const p = base.clone().addScaledVector(right, m.off.x).add(new THREE.Vector3(0, m.off.y + Math.sin(t * 1.3 + m.ph) * 0.4, 0)).addScaledVector(fwd, m.off.z);
      if (g.type === 'swallows' || g.type === 'bats') p.y += Math.sin(t * 2.2 + m.ph) * 1.5 + (g.type === 'bats' ? Math.sin(t * 5 + m.ph) * 0.6 : 0);
      m.b.position.copy(p);
      const heading = g.type === 'hawk' ? -g.t * 0.3 : (g.dir > 0 ? -Math.PI / 2 : Math.PI / 2) + baseYaw;
      m.b.rotation.set(0, heading, 0);
      const glide = g.type === 'hawk' || (g.type === 'songbirds' && Math.sin(t * 0.7 + m.ph) < -0.3);
      const a = glide ? 0.15 + Math.sin(t * 1.5) * 0.05 : Math.sin(t * g.flap + m.ph) * 0.6;
      m.b.userData.wings[0].rotation.z = a; m.b.userData.wings[1].rotation.z = -a;
    }
    if (travel > g.span * 2.2 || g.t > 150) {
      for (const m of g.members) scene.remove(m.b);
      flocks.splice(f, 1);
    }
  }
}

// ───────────────────────── butterflies ─────────────────────────
const butterflies = [];
if (!T.night && !rainy && T.name !== 'sunset' && flowerTips.length) {
  const near = flowerTips.filter((f) => f.dz < 16);
  const cols = tropical ? ['#2f7fe0', '#ff8a1e', '#ffd23a', '#e84a8a'] : ['#f08a24', '#f6f2e4', '#f2d23c', '#5b8fe0', '#e8e0c8'];
  const n = Math.round(R.range(5, 10) * (T.name === 'dawn' ? 0.4 : 1));
  for (let i = 0; i < n && near.length; i++) {
    const wc = document.createElement('canvas'); wc.width = wc.height = 64;
    const g = wc.getContext('2d'), c = cols[i % cols.length];
    g.fillStyle = c; g.strokeStyle = 'rgba(20,14,10,0.9)'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(30, 22, 26, 18, -0.5, 0, TAU); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(24, 46, 16, 13, 0.5, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.85)'; for (let s = 0; s < 3; s++) { g.beginPath(); g.arc(46 + s * 3, 12 + s * 4, 2.5, 0, TAU); g.fill(); }
    const tex = new THREE.CanvasTexture(wc); tex.colorSpace = THREE.SRGBColorSpace;
    const wm = new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
    const wg = new THREE.PlaneGeometry(0.06, 0.06).translate(0.03, 0, 0);
    const bfly = new THREE.Group();
    const l = new THREE.Mesh(wg, wm), r2 = new THREE.Mesh(wg, wm); r2.scale.x = -1;
    bfly.add(l, r2);
    bfly.traverse((o) => o.layers.set(1));
    const start = P.pick(near);
    bfly.position.set(start.x, start.y + start.stem + 0.4, start.z);
    scene.add(bfly);
    butterflies.push({ g: bfly, wings: [l, r2], target: start, mode: 'fly', rest: 0, ph: Math.random() * TAU, vel: new THREE.Vector3(), seed: Math.random() * 100 });
  }
  var nearFlowers = near;
}
function flowerTipPos(f, out) {
  const w = windAtJS(windJS, f.x, f.z), H = f.stem;
  return out.set(f.x + w[0] * H, f.y + H - Math.hypot(w[0], w[1]) * H * 0.35 + 0.02, f.z + w[1] * H);
}
const tmpV = new THREE.Vector3();
function updateButterflies(t, dt) {
  for (const b of butterflies) {
    b.ph += dt * (b.mode === 'rest' ? 2.2 : 24);
    const open = b.mode === 'rest' ? 0.25 + 0.75 * Math.abs(Math.sin(b.ph)) : Math.abs(Math.sin(b.ph));
    b.wings[0].rotation.y = -(1 - open) * 1.4; b.wings[1].rotation.y = (1 - open) * 1.4;
    flowerTipPos(b.target, tmpV);
    if (b.mode === 'rest') {
      b.g.position.copy(tmpV);
      b.rest -= dt;
      if (b.rest <= 0) { b.mode = 'fly'; b.target = nearFlowers[(Math.random() * nearFlowers.length) | 0]; }
    } else {
      const d = tmpV.clone().sub(b.g.position), dist = d.length();
      const near = Math.min(1, dist / 0.6), sp = 1.6 * (0.3 + 0.7 * near);
      d.normalize().multiplyScalar(sp);
      d.x += (makeNoiseJS(t * 0.9 + b.seed) - 0.5) * 2.4 * near;
      d.y += (makeNoiseJS(t * 1.1 + b.seed + 30) - 0.5) * 1.6 * near + Math.sin(b.ph * 0.25) * 0.6 * near;
      d.z += (makeNoiseJS(t * 0.8 + b.seed + 60) - 0.5) * 2.4 * near;
      b.vel.lerp(d, Math.min(1, dt * 3));
      b.g.position.addScaledVector(b.vel, dt);
      if (dist < 0.04) { b.mode = 'rest'; b.rest = 2 + Math.random() * 5; b.vel.set(0, 0, 0); }
    }
    b.g.rotation.set(0, Math.atan2(b.vel.x, b.vel.z) || 0, 0);
  }
}
const NJ = makeNoise(makeRand(hs + 5));
function makeNoiseJS(x) { return NJ.n1(x); }

// ───────────────────────── loop, UI ─────────────────────────
const hint = document.getElementById('hint'), hintText = document.getElementById('hint-text');
const features = [hasRiver && 'a river', lake && 'a lake', rainy && (rainbow ? 'rain and a rainbow' : 'rain')].filter(Boolean);
const label = `${T.name} ${autumn ? 'autumn ' : ''}${tropical ? 'tropical' : 'meadow'} valley${features.length ? ' with ' + features.join(', ').replace(/, ([^,]*)$/, ' and $1') : ''}`;
let hintTimer = 0;
function showHint(ms = 3500) {
  hintText.textContent = `${label} · click for a new valley · S to save · M for sound · seed ${seed}`;
  hint.classList.add('show'); clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

const soundScene = { T, river: hasRiver, lake: !!lake, waterfall: false, rain: rainy, jungle: tropical };
let lookX = 0, lookY = 0, tLookX = 0, tLookY = 0;
window.addEventListener('pointermove', (e) => {
  tLookX = (e.clientX / window.innerWidth - 0.5) * 2; tLookY = (e.clientY / window.innerHeight - 0.5) * 2;
  if (!hint.classList.contains('show')) showHint(2000);
});

const clock = new THREE.Clock();
const fade = document.getElementById('fade');
let first = true;
function frame() {
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  windU.uTime.value = t; windJS.time = t;
  lookX += (tLookX - lookX) * Math.min(1, dt * 1.5); lookY += (tLookY - lookY) * Math.min(1, dt * 1.5);
  camera.rotation.set(basePitch - lookY * 2 * DEG + Math.sin(t * 0.4) * 0.15 * DEG, baseYaw - lookX * 4 * DEG, 0);
  camera.position.y = Math.max(camGround, WATER_Y + 0.5) + 1.55 + Math.sin(t * 0.55) * 0.012;
  if (scene.userData.water) scene.userData.water.userData.tick(t);
  updateBirds(t, dt);
  updateButterflies(t, dt);
  Sound.update(soundScene, dt, windU.uWindStr.value * 3);
  renderer.render(scene, camera);
  if (first) { first = false; fade.classList.add('gone'); }
  requestAnimationFrame(frame);
}

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
}
window.addEventListener('resize', resize);

function newValley() { location.search = `?seed=${(Math.random() * 1e9) >>> 0}`; }
function save() {
  renderer.render(scene, camera);
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png'); a.download = `flower-valley-${seed}.png`; a.click();
}
canvas.addEventListener('click', newValley);

const soundBtn = document.getElementById('sound');
function setSound(v) {
  const on = Sound.setOn(v);
  soundBtn.classList.toggle('on', on);
  soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  soundBtn.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
  try { localStorage.setItem('valley-sound', on ? 'on' : 'off'); } catch (e) { /* storage unavailable */ }
}
soundBtn.addEventListener('click', (e) => { e.stopPropagation(); setSound(!Sound.isOn()); });
let wantSound = false;
try { wantSound = localStorage.getItem('valley-sound') === 'on'; } catch (e) { /* storage unavailable */ }
if (wantSound) {
  const go = (e) => {
    window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true);
    if (e.target === soundBtn || e.key === 'm' || e.key === 'M') return;
    setSound(true);
  };
  window.addEventListener('pointerdown', go, true); window.addEventListener('keydown', go, true);
}
window.addEventListener('keydown', (e) => {
  if (e.target === soundBtn && (e.code === 'Space' || e.key === 'Enter')) return;
  if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); newValley(); }
  else if (e.key === 's' || e.key === 'S') save();
  else if (e.key === 'm' || e.key === 'M') setSound(!Sound.isOn());
});

showHint(5000);
requestAnimationFrame(frame);
mark('ready');
window.__valley = { scene, camera, renderer, label, timings };

// Seeded random numbers, value noise and small maths helpers.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(n) {
  n = Math.imul((n >>> 16) ^ n, 0x45d9f3b); n = Math.imul((n >>> 16) ^ n, 0x45d9f3b);
  return ((n >>> 16) ^ n) >>> 0;
}

export function makeRand(seed) {
  const r = mulberry32(seed);
  const R = () => r();
  R.range = (a, b) => a + (b - a) * r();
  R.int = (a, b) => Math.floor(a + (b - a + 1) * r());
  R.pick = (arr) => arr[Math.floor(r() * arr.length)];
  R.chance = (p) => r() < p;
  R.weighted = (items) => {
    let total = 0;
    for (const [, w] of items) total += w;
    let x = r() * total;
    for (const [v, w] of items) { if ((x -= w) <= 0) return v; }
    return items[items.length - 1][0];
  };
  return R;
}

export function makeNoise(R) {
  const v = new Float32Array(256);
  for (let i = 0; i < 256; i++) v[i] = R();
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const n1 = (x) => {
    const i = Math.floor(x), f = x - i;
    const a = v[p[i & 255]], b = v[p[(i + 1) & 255]];
    return a + (b - a) * fade(f);
  };
  const h2 = (x, y) => v[p[(p[x & 255] + (y & 255)) & 511]];
  const n2 = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = fade(x - ix), fy = fade(y - iy);
    const a = h2(ix, iy), b = h2(ix + 1, iy), c = h2(ix, iy + 1), d = h2(ix + 1, iy + 1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const fbm2 = (x, y, oct = 3) => {
    let s = 0, amp = 0.5, f = 1, n = 0;
    for (let o = 0; o < oct; o++) { s += amp * n2(x * f + o * 17.3, y * f - o * 9.1); n += amp; amp *= 0.5; f *= 2.07; }
    return s / n;
  };
  // sharp mountain ridges
  const ridged = (x, y, oct = 6) => {
    let s = 0, amp = 0.5, f = 1, n = 0, w = 1;
    for (let o = 0; o < oct; o++) {
      let r = 1 - Math.abs(n2(x * f + o * 7.7, y * f - o * 3.3) * 2 - 1);
      r *= r; r *= w; w = clamp(r * 1.6, 0, 1);
      s += amp * r; n += amp; amp *= 0.5; f *= 2.03;
    }
    return s / n;
  };
  return { n1, n2, fbm2, ridged };
}

export function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)]; // 0..1 sRGB
}

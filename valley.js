/*
 * Beautiful Flower Valley
 * Every load paints a new valley: random time of day, random hills,
 * random flower species and colours, all swaying in a gentle wind.
 *
 * The static parts of the scene (sky, clouds, mountains, hillsides) are shaded
 * per pixel once when a valley is generated. Flowers, grass and particles are
 * drawn every frame so they can move in the wind.
 *
 * Click / tap / Space  → new valley
 * S                    → save a PNG of the current view
 * ?seed=12345 in URL   → reopen a specific valley
 */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const DR = 48; // design radius every flower sprite is painted at
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ───────────────────────── random & noise ─────────────────────────
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashSeed(n) {
    n = Math.imul((n >>> 16) ^ n, 0x45d9f3b); n = Math.imul((n >>> 16) ^ n, 0x45d9f3b);
    return ((n >>> 16) ^ n) >>> 0;
  }

  function makeRand(seed) {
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

  function makeNoise(R) {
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
    // value noise that repeats every `per` lattice cells in x (for seamless drifting clouds)
    const n2p = (x, y, per) => {
      let ix = Math.floor(x); const fx = fade(x - ix), iy = Math.floor(y), fy = fade(y - iy);
      ix = ((ix % per) + per) % per; const jx = (ix + 1) % per;
      const a = h2(ix, iy), b = h2(jx, iy), c = h2(ix, iy + 1), d = h2(jx, iy + 1);
      return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
    };
    const fbm1 = (x, oct = 4) => {
      let s = 0, amp = 0.5, f = 1, n = 0;
      for (let o = 0; o < oct; o++) { s += amp * n1(x * f + o * 31.7); n += amp; amp *= 0.5; f *= 2.03; }
      return s / n;
    };
    const fbm2 = (x, y, oct = 3) => {
      let s = 0, amp = 0.5, f = 1, n = 0;
      for (let o = 0; o < oct; o++) { s += amp * n2(x * f + o * 17.3, y * f - o * 9.1); n += amp; amp *= 0.5; f *= 2.07; }
      return s / n;
    };
    const fbm2p = (x, y, oct, per) => {
      let s = 0, amp = 0.5, f = 1, n = 0;
      for (let o = 0; o < oct; o++) { s += amp * n2p(x * f, y * f + o * 13.7, per * f); n += amp; amp *= 0.5; f *= 2; }
      return s / n;
    };
    return { n1, n2, fbm1, fbm2, fbm2p };
  }

  // ───────────────────────── colour ─────────────────────────
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const css = (c, a = 1) => `rgba(${clamp(c[0], 0, 255) | 0},${clamp(c[1], 0, 255) | 0},${clamp(c[2], 0, 255) | 0},${a})`;

  // ───────────────────────── times of day ─────────────────────────
  // dir: strength of directional (side) light · halo: glow around the sun
  // cover: cloud coverage range · rays: crepuscular rays · grade: colour grade strength
  const TIMES = [
    { name: 'dawn', w: 1.1, sky: [[0, '#26295a'], [0.4, '#6f5d94'], [0.75, '#df9286'], [1, '#ffd9b0']],
      light: '#ffcaa8', fog: '#e6b8b0', ambient: 0.9, sun: { elev: [0.0, 0.07], color: '#ffe6c2', size: 0.016 },
      stars: 0.15, cover: [0.2, 0.55], cloudLit: '#ffd2b8', cloudShade: '#8a7399', rim: 1, dir: 0.9, halo: 0.85, rays: true, grade: 0.25,
      particles: ['pollen'] },
    { name: 'morning', w: 1.1, sky: [[0, '#3f7cc8'], [0.55, '#8dbfe8'], [1, '#e4efe9']],
      light: '#fff1da', fog: '#d2e3ed', ambient: 1.0, sun: { elev: [0.3, 0.45], color: '#fffbea', size: 0.013 },
      stars: 0, cover: [0.15, 0.55], cloudLit: '#ffffff', cloudShade: '#a9b9cf', rim: 0.45, dir: 0.65, halo: 0.45, rays: false, grade: 0.12,
      particles: ['pollen', 'petals'] },
    { name: 'noon', w: 0.6, sky: [[0, '#2f6fc6'], [0.6, '#7cb2e4'], [1, '#d3e6f2']],
      light: '#fffdf6', fog: '#c9dcea', ambient: 1.03, sun: { elev: [0.62, 0.78], color: '#ffffff', size: 0.012 },
      stars: 0, cover: [0.1, 0.5], cloudLit: '#ffffff', cloudShade: '#b4c3d6', rim: 0.25, dir: 0.4, halo: 0.35, rays: false, grade: 0.08,
      particles: ['pollen', 'petals'] },
    { name: 'golden hour', w: 1.6, sky: [[0, '#40619f'], [0.45, '#9ea8c2'], [0.78, '#efc08d'], [1, '#ffe0a6']],
      light: '#ffcf8a', fog: '#efcfa2', ambient: 0.98, sun: { elev: [0.06, 0.17], color: '#fff1c8', size: 0.016 },
      stars: 0, cover: [0.2, 0.55], cloudLit: '#ffe4ba', cloudShade: '#9c8ea6', rim: 1, dir: 1.0, halo: 0.95, rays: true, grade: 0.28,
      particles: ['pollen', 'petals'] },
    { name: 'sunset', w: 1.5, sky: [[0, '#251f50'], [0.33, '#683c74'], [0.62, '#cc5a6c'], [0.85, '#f08c55'], [1, '#ffc773']],
      light: '#ffa070', fog: '#d6928a', ambient: 0.86, sun: { elev: [-0.005, 0.05], color: '#ffdca6', size: 0.02 },
      stars: 0.06, cover: [0.3, 0.65], cloudLit: '#ffb27e', cloudShade: '#6a3f6c', rim: 1, dir: 0.95, halo: 1.0, rays: true, grade: 0.32,
      particles: ['pollen'] },
    { name: 'dusk', w: 0.8, sky: [[0, '#0e1233'], [0.5, '#2f3066'], [0.85, '#7b5d88'], [1, '#c08b8e']],
      light: '#b9a4d8', fog: '#5f5889', ambient: 0.62, sun: null, moonChance: 0.6,
      stars: 0.6, cover: [0.15, 0.5], cloudLit: '#a189b3', cloudShade: '#3a3560', rim: 0.6, dir: 0.35, halo: 0.4, rays: false, grade: 0.2,
      particles: ['fireflies'] },
    { name: 'night', w: 0.8, sky: [[0, '#03061a'], [0.6, '#0d1838'], [1, '#22365e']],
      light: '#a9c0e8', fog: '#26375a', ambient: 0.44, sun: null, moonChance: 1,
      stars: 1, cover: [0.1, 0.45], cloudLit: '#5c6c92', cloudShade: '#1b2442', rim: 0.5, dir: 0.4, halo: 0.45, rays: false, grade: 0.2,
      particles: ['fireflies'] },
  ];

  // ───────────────────────── landscapes ─────────────────────────
  // trees: trees per px of width on layers 0-2 · patch: higher = more clearings between woods
  // crest: higher = woods hug the hill tops · fronds: big foreground leaves framing the view
  const BIOMES = {
    meadow: { key: 'meadow', name: 'meadow valley', river: 0.65, trees: [1 / 45, 1 / 110, 1 / 420], patch: 0.55, crest: 1.6,
      kinds: ['broad', 'broad', 'conifer', 'bush'], fronds: null, mist: 1, mountains: 0.8, deer: true },
    forest: { key: 'forest', name: 'forest valley', river: 0.7, trees: [1 / 4, 1 / 9, 1 / 80], patch: 0.4, crest: 2.2,
      kinds: ['conifer', 'conifer', 'broad', 'bush'], fronds: [1, 2], mist: 1.15, mountains: 0.85, deer: true },
    jungle: { key: 'jungle', name: 'jungle valley', river: 0.8, trees: [1 / 3, 1 / 6, 1 / 45], patch: 0.3, crest: 1.4,
      kinds: ['canopy', 'broad', 'palm', 'bush', 'palm'], fronds: [2, 4], mist: 1.3, mountains: 0.95, deer: false },
  };

  // Leafy crown: dark rim, mid tone, then sun-side highlights, like light falling on clumps of leaves.
  function crownBlobs(g, cx, cy, rx, ry, n, c, r, side, detail) {
    const blobs = [];
    for (let i = 0; i < n; i++) {
      const a = r.range(0, TAU), d = Math.sqrt(r());
      blobs.push([cx + Math.cos(a) * rx * d * 0.75, cy + Math.sin(a) * ry * d * 0.7, Math.min(rx, ry * 1.6) * r.range(0.32, 0.55)]);
    }
    blobs.sort((p, q) => q[1] - p[1]);
    g.fillStyle = c.leafD;
    for (const [bx, by, br] of blobs) { g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill(); }
    g.fillStyle = c.leafM;
    for (const [bx, by, br] of blobs) { g.beginPath(); g.arc(bx + side * br * 0.18, by - br * 0.22, br * 0.78, 0, TAU); g.fill(); }
    g.fillStyle = c.leafL;
    for (const [bx, by, br] of blobs) { g.beginPath(); g.arc(bx + side * br * 0.4, by - br * 0.42, br * 0.4, 0, TAU); g.fill(); }
    if (detail) {
      for (let i = 0; i < n * 6; i++) {
        const [bx, by, br] = blobs[(r() * blobs.length) | 0], a = r.range(0, TAU), d = br * Math.sqrt(r());
        g.fillStyle = r.chance(0.5) ? c.leafD : c.leafL;
        g.beginPath(); g.arc(bx + Math.cos(a) * d, by + Math.sin(a) * d, br * 0.08, 0, TAU); g.fill();
      }
    }
  }

  const TREES = {
    conifer(g, x, y, h, c, r, side) {
      const w = h * r.range(0.2, 0.3);
      g.fillStyle = c.trunk; g.fillRect(x - h * 0.02, y - h * 0.14, h * 0.04, h * 0.15);
      const tiers = r.int(6, 9);
      for (let t = 0; t < tiers; t++) {
        const f = t / tiers, ty = y - h * 0.1 - f * h * 0.82, tw = w * (1 - f * 0.85) * r.range(0.9, 1.1), th = h * 0.22;
        g.fillStyle = c.leafD;
        g.beginPath(); g.moveTo(x - tw, ty + th * 0.05);
        g.quadraticCurveTo(x - tw * 0.4, ty - th * 0.25, x, ty - th);
        g.quadraticCurveTo(x + tw * 0.4, ty - th * 0.25, x + tw, ty + th * 0.05);
        g.quadraticCurveTo(x, ty - th * 0.12, x - tw, ty + th * 0.05); g.fill();
        g.fillStyle = c.leafM;
        g.beginPath(); g.moveTo(x, ty - th);
        g.quadraticCurveTo(x + side * tw * 0.4, ty - th * 0.25, x + side * tw, ty + th * 0.05);
        g.quadraticCurveTo(x + side * tw * 0.5, ty - th * 0.06, x + side * tw * 0.08, ty - th * 0.1); g.closePath(); g.fill();
        if (h > 18) {
          g.strokeStyle = c.leafL; g.lineWidth = Math.max(0.5, h * 0.008);
          g.beginPath(); g.moveTo(x + side * tw * 0.15, ty - th * 0.75); g.quadraticCurveTo(x + side * tw * 0.45, ty - th * 0.2, x + side * tw * 0.9, ty); g.stroke();
        }
      }
    },
    broad(g, x, y, h, c, r, side) {
      g.fillStyle = c.trunk;
      g.beginPath(); g.moveTo(x - h * 0.035, y); g.lineTo(x - h * 0.016, y - h * 0.52); g.lineTo(x + h * 0.016, y - h * 0.52); g.lineTo(x + h * 0.035, y); g.fill();
      if (h > 25) {
        g.strokeStyle = c.trunk; g.lineWidth = h * 0.012;
        for (let b = 0; b < 3; b++) { const s = b % 2 ? 1 : -1; g.beginPath(); g.moveTo(x, y - h * (0.3 + b * 0.08)); g.lineTo(x + s * h * 0.12, y - h * (0.48 + b * 0.06)); g.stroke(); }
      }
      crownBlobs(g, x + r.range(-0.05, 0.05) * h, y - h * 0.64, h * 0.36, h * 0.3, h > 25 ? 15 : 8, c, r, side, h > 40);
    },
    bush(g, x, y, h, c, r, side) {
      crownBlobs(g, x, y - h * 0.2, h * 0.34, h * 0.2, 7, c, r, side, false);
    },
    canopy(g, x, y, h, c, r, side) {
      const lean = r.range(-0.08, 0.08) * h, tx = x + lean, ty = y - h * 0.8;
      g.strokeStyle = h > 20 ? c.bark : c.trunk; g.lineWidth = Math.max(0.8, h * 0.03); g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * 0.2, y - h * 0.45, tx, ty); g.stroke();
      if (h > 25) {
        g.lineWidth = h * 0.012;
        for (let b = 0; b < 4; b++) { const s = b % 2 ? 1 : -1; g.beginPath(); g.moveTo(tx, ty + h * 0.02); g.quadraticCurveTo(tx + s * h * 0.15, ty - h * 0.02, tx + s * h * r.range(0.22, 0.34), ty - h * 0.06); g.stroke(); }
      }
      crownBlobs(g, tx, ty - h * 0.06, h * 0.46, h * 0.2, h > 25 ? 18 : 9, c, r, side, h > 40);
      if (h > 30) {
        g.strokeStyle = c.leafD; g.lineWidth = Math.max(0.5, h * 0.006);
        for (let v = 0; v < 5; v++) { const vx = tx + r.range(-0.35, 0.35) * h; g.beginPath(); g.moveTo(vx, ty); g.quadraticCurveTo(vx + r.range(-3, 3), ty + h * 0.15, vx + r.range(-4, 4), ty + h * r.range(0.15, 0.35)); g.stroke(); }
      }
    },
    palm(g, x, y, h, c, r, side) {
      const lean = r.range(-0.25, 0.25) * h, tx = x + lean, ty = y - h * 0.88;
      g.strokeStyle = c.bark; g.lineWidth = Math.max(0.8, h * 0.028); g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * 0.15, y - h * 0.5, tx, ty); g.stroke();
      const nf = r.int(7, 10), fl = h * r.range(0.32, 0.42);
      for (let q = 0; q < nf; q++) {
        const th = -Math.PI + (q + r.range(-0.3, 0.3)) / (nf - 1) * Math.PI;
        const ex = tx + Math.cos(th) * fl, ey = ty + Math.sin(th) * fl * 0.45 + fl * 0.45;
        const cx = tx + Math.cos(th) * fl * 0.55, cy = ty - fl * 0.28 + Math.sin(th) * fl * 0.2;
        const lit = Math.cos(th) * side > 0;
        g.strokeStyle = lit ? c.leafM : c.leafD; g.lineWidth = Math.max(0.6, h * (h > 25 ? 0.008 : 0.02));
        g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
        if (h > 25) {
          g.strokeStyle = lit ? c.leafL : c.leafM; g.lineWidth = Math.max(0.5, h * 0.006);
          g.beginPath();
          for (let u = 0.15; u < 1; u += 0.08) {
            const iu = 1 - u, px = iu * iu * tx + 2 * iu * u * cx + u * u * ex, py = iu * iu * ty + 2 * iu * u * cy + u * u * ey;
            const L = fl * 0.2 * (1 - u * 0.6);
            g.moveTo(px, py); g.lineTo(px - L * 0.4, py + L);
            g.moveTo(px, py); g.lineTo(px + L * 0.4, py + L);
          }
          g.stroke();
        }
      }
    },
  };

  // ───────────────────────── flower painters ─────────────────────────
  // Every painter draws in design units around the stem tip (0,0), radius DR.
  // c.f(dh, ds, dl, a) gives a lit petal colour, c.cf(dl, a) a centre colour.
  const BOXES = {
    daisy: [-1.15, -1.15, 1.15, 1.15], cosmos: [-1.2, -1.2, 1.2, 1.2], poppy: [-1.2, -1.2, 1.2, 1.2],
    rose: [-1.1, -1.1, 1.1, 1.1], stars: [-1.25, -1.25, 1.25, 1.25], cone: [-1.2, -1.0, 1.2, 1.1],
    tulip: [-0.75, -1.4, 0.75, 0.1], bell: [-1.25, -0.7, 1.25, 1.15], spike: [-0.62, -3.3, 0.62, 0.1],
    globe: [-0.75, -1.4, 0.75, 0.1],
  };

  // An irregular petal pointing along +x from the base at (0,0).
  function petalPath(g, L, w, r, tip) {
    const w1 = w * r.range(0.82, 1.12), w2 = w * r.range(0.82, 1.12), bend = r.range(-0.12, 0.12) * w;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(L * 0.22, -w1 * 0.75 + bend, L * 0.62, -w1 * 1.08 + bend, L * 0.9, -w1 * 0.55 + bend);
    if (tip === 'teeth') {
      g.lineTo(L * 0.97, -w1 * 0.3 + bend); g.lineTo(L * 0.93, -w1 * 0.08 + bend); g.lineTo(L * 1.0, w2 * 0.12 + bend);
      g.lineTo(L * 0.93, w2 * 0.3 + bend); g.lineTo(L * 0.96, w2 * 0.52 + bend);
    } else if (tip === 'notch') {
      g.quadraticCurveTo(L * 1.0, -w1 * 0.35 + bend, L * 0.95, bend);
      g.quadraticCurveTo(L * 1.0, w2 * 0.35 + bend, L * 0.9, w2 * 0.55 + bend);
    } else {
      g.quadraticCurveTo(L * 1.03, bend, L * 0.9, w2 * 0.55 + bend);
    }
    g.bezierCurveTo(L * 0.62, w2 * 1.08 + bend, L * 0.22, w2 * 0.75 + bend, 0, 0);
    g.closePath();
  }

  function fillPetal(g, c, L, w, r, opt = {}) {
    const lg = g.createLinearGradient(0, 0, L, 0);
    lg.addColorStop(0, opt.base || c.f(0, 8, -18));
    lg.addColorStop(0.35, c.f(0, 2, -4));
    lg.addColorStop(1, c.f(3, -6, 9));
    g.fillStyle = lg; g.fill();
    if (opt.veins !== false) {
      g.strokeStyle = c.f(0, 4, -26, 0.16); g.lineWidth = 0.55;
      const nv = opt.veinCount || 3;
      for (let v = 0; v < nv; v++) {
        const s = nv === 1 ? 0 : (v / (nv - 1) - 0.5) * 2;
        g.beginPath(); g.moveTo(L * 0.06, 0);
        g.quadraticCurveTo(L * 0.5, s * w * 0.32, L * 0.86, s * w * 0.55); g.stroke();
      }
    }
    g.strokeStyle = c.f(0, 0, -28, 0.22); g.lineWidth = 0.6; g.stroke();
  }

  function disc(g, c, rad, r) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(rad * 0.08, rad * 0.14, rad * 1.08, 0, TAU); g.fill();
    const gr = g.createRadialGradient(-rad * 0.35, -rad * 0.4, rad * 0.05, 0, 0, rad);
    gr.addColorStop(0, c.cf(18)); gr.addColorStop(0.6, c.cf(0)); gr.addColorStop(1, c.cf(-16));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad, 0, TAU); g.fill();
    for (let k = 1; k < 60; k++) {
      const a = k * 2.39996, d = Math.sqrt(k / 60) * rad * 0.9, s = rad * (0.045 + 0.03 * (d / rad));
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      g.fillStyle = c.cf(-28, 0.5); g.beginPath(); g.arc(x + s * 0.3, y + s * 0.3, s, 0, TAU); g.fill();
      g.fillStyle = c.cf(22, 0.45); g.beginPath(); g.arc(x - s * 0.25, y - s * 0.25, s * 0.55, 0, TAU); g.fill();
    }
  }

  function wobblyCircle(g, cx, cy, rad, r, amt = 0.08) {
    const n = 28, ph = r.range(0, TAU), ph2 = r.range(0, TAU), f1 = r.int(3, 5), f2 = r.int(6, 9);
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = i / n * TAU, rr = rad * (1 + amt * Math.sin(a * f1 + ph) + amt * 0.5 * Math.sin(a * f2 + ph2));
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
  }

  const PAINT = {
    daisy(g, c, R, r) {
      const n = r.int(16, 26), pw = r.range(0.09, 0.13);
      g.save(); g.rotate(r.range(-0.3, 0.3)); g.scale(1, r.range(0.4, 0.9));
      const order = Array.from({ length: n }, (_, i) => i).sort(() => r() - 0.5);
      for (const i of order) {
        const L = R * r.range(0.78, 1.0);
        g.save(); g.rotate(i / n * TAU + r.range(-0.12, 0.12));
        g.translate(R * 0.12, 0);
        petalPath(g, L, R * pw, r, r.chance(0.5) ? 'notch' : 'round');
        fillPetal(g, c, L, R * pw, r, { veinCount: 2 });
        g.restore();
      }
      disc(g, c, R * 0.24, r);
      g.restore();
    },

    cosmos(g, c, R, r) {
      const n = r.int(7, 9), w = R * r.range(0.24, 0.31), eye = r.chance(0.4);
      g.save(); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.45, 0.92));
      for (let i = 0; i < n; i++) {
        const L = R * r.range(0.88, 1.04);
        g.save(); g.rotate(i / n * TAU + r.range(-0.08, 0.08));
        petalPath(g, L, w, r, 'teeth');
        fillPetal(g, c, L, w, r, { veinCount: 5, base: eye ? c.f(-15, 10, -30) : undefined });
        g.restore();
      }
      disc(g, c, R * 0.16, r);
      g.restore();
    },

    poppy(g, c, R, r) {
      const n = r.int(4, 5), blotch = r.chance(0.6);
      g.save(); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.5, 0.88));
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + r.range(-0.15, 0.15), d = R * r.range(0.38, 0.46), pr = R * r.range(0.5, 0.58);
        const px = Math.cos(a) * d, py = Math.sin(a) * d;
        wobblyCircle(g, px, py, pr, r, 0.06);
        const gr = g.createRadialGradient(0, 0, R * 0.05, 0, 0, R * 1.05);
        gr.addColorStop(0, blotch ? c.f(-10, 10, -40) : c.f(0, 8, -20));
        gr.addColorStop(0.28, blotch ? c.f(-5, 8, -30) : c.f(0, 4, -8));
        gr.addColorStop(0.36, c.f(0, 4, -6)); gr.addColorStop(1, c.f(4, -6, 10));
        g.globalAlpha = 0.94; g.fillStyle = gr; g.fill(); g.globalAlpha = 1;
        g.strokeStyle = c.f(0, 0, -26, 0.3); g.lineWidth = 0.8; g.stroke();
        g.strokeStyle = c.f(0, 0, -20, 0.1); g.lineWidth = 0.5;
        for (let v = 0; v < 7; v++) {
          const va = a + (v / 6 - 0.5) * 1.2;
          g.beginPath(); g.moveTo(Math.cos(a) * R * 0.1, Math.sin(a) * R * 0.1);
          g.lineTo(px + Math.cos(va) * pr * 0.85, py + Math.sin(va) * pr * 0.85); g.stroke();
        }
      }
      g.fillStyle = c.cf(0, 0.9);
      for (let i = 0; i < 46; i++) {
        const a = r.range(0, TAU), d = R * r.range(0.1, 0.24);
        g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, R * 0.028, 0, TAU); g.fill();
      }
      const pg = g.createRadialGradient(-R * 0.04, -R * 0.04, 0, 0, 0, R * 0.11);
      pg.addColorStop(0, 'rgba(170,190,150,1)'); pg.addColorStop(1, 'rgba(90,110,80,1)');
      g.fillStyle = pg; g.beginPath(); g.arc(0, 0, R * 0.1, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(40,30,50,0.7)'; g.lineWidth = 0.8;
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * R * 0.09, Math.sin(a) * R * 0.09); g.stroke(); }
      g.restore();
    },

    rose(g, c, R, r) {
      g.save(); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.6, 0.9));
      for (let k = 0; k < 6; k++) {
        const nr = 7 - Math.min(k, 3), rr = R * (0.98 - k * 0.15), off = r.range(0, TAU);
        for (let i = 0; i < nr; i++) {
          const a = off + i / nr * TAU, px = Math.cos(a) * rr * 0.5, py = Math.sin(a) * rr * 0.5;
          wobblyCircle(g, px, py, rr * 0.5, r, 0.05);
          const gr = g.createRadialGradient(px * 0.4, py * 0.4, 0, px, py, rr * 0.6);
          gr.addColorStop(0, c.f(0, 6, -20 - k * 3)); gr.addColorStop(1, c.f(2, -2, 8 - k * 4));
          g.fillStyle = gr; g.fill();
          g.strokeStyle = c.f(0, 0, 14 - k * 2, 0.35); g.lineWidth = 0.8; g.stroke();
        }
      }
      g.strokeStyle = c.f(0, 4, -32, 0.6); g.lineWidth = 1.1; g.beginPath();
      for (let a = 0; a < TAU * 2.2; a += 0.2) { const d = R * 0.02 + a * R * 0.012; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
      g.stroke();
      g.restore();
    },

    stars(g, c, R, r) {
      const m = r.int(3, 7), pts = [];
      for (let i = 0; i < m; i++) {
        const a = r.range(0, TAU), d = i === 0 ? 0 : R * r.range(0.35, 0.72);
        pts.push([Math.cos(a) * d, Math.sin(a) * d * 0.72, R * r.range(0.26, 0.4)]);
      }
      pts.sort((p, q) => p[1] - q[1]);
      for (const [x, y, fr] of pts) {
        g.save(); g.translate(x, y); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.55, 1));
        for (let i = 0; i < 5; i++) {
          g.save(); g.rotate(i / 5 * TAU);
          petalPath(g, fr, fr * 0.42, r, 'round');
          fillPetal(g, c, fr, fr * 0.42, r, { veinCount: 1 });
          g.restore();
        }
        g.fillStyle = c.cf(0); g.beginPath(); g.arc(0, 0, fr * 0.17, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(-fr * 0.05, -fr * 0.05, fr * 0.07, 0, TAU); g.fill();
        g.restore();
      }
    },

    cone(g, c, R, r) {
      const n = r.int(12, 17);
      g.save(); g.scale(1, r.range(0.38, 0.55)); g.translate(0, R * 0.3);
      for (let i = 0; i < n; i++) {
        const L = R * r.range(0.82, 1.04);
        g.save(); g.rotate(i / n * TAU + r.range(-0.1, 0.1));
        petalPath(g, L, R * 0.13, r, 'notch');
        fillPetal(g, c, L, R * 0.13, r, { veinCount: 3 });
        g.restore();
      }
      g.restore();
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(R * 0.03, R * 0.04, R * 0.3, R * 0.2, 0, 0, TAU); g.fill();
      const gr = g.createRadialGradient(-R * 0.1, -R * 0.22, R * 0.02, 0, -R * 0.05, R * 0.3);
      gr.addColorStop(0, c.cf(20)); gr.addColorStop(0.6, c.cf(0)); gr.addColorStop(1, c.cf(-16));
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, -R * 0.05, R * 0.27, R * 0.25, 0, 0, TAU); g.fill();
      for (let k = 0; k < 40; k++) {
        const a = k * 2.4, d = Math.sqrt(k / 40) * R * 0.24, x = Math.cos(a) * d, y = -R * 0.05 + Math.sin(a) * d * 0.9;
        g.fillStyle = c.cf(-26, 0.55); g.beginPath(); g.arc(x + 0.6, y + 0.6, R * 0.028, 0, TAU); g.fill();
        g.fillStyle = c.cf(28, 0.5); g.beginPath(); g.arc(x - 0.4, y - 0.5, R * 0.014, 0, TAU); g.fill();
      }
    },

    tulip(g, c, R, r) {
      g.save(); g.scale(r.range(0.85, 1.15), r.range(0.9, 1.1));
      const lg = g.createLinearGradient(0, 0, 0, -R * 1.25);
      lg.addColorStop(0, c.f(0, 8, -24)); lg.addColorStop(0.55, c.f(0, 2, -2)); lg.addColorStop(1, c.f(4, -6, 12));
      g.fillStyle = lg; g.strokeStyle = c.f(0, 0, -28, 0.35); g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-R * 0.62, -R * 0.05, -R * 0.64, -R * 0.85, -R * 0.42, -R * 1.15);
      g.quadraticCurveTo(-R * 0.32, -R * 0.84, -R * 0.2, -R * 0.74); g.quadraticCurveTo(-R * 0.12, -R * 1.02, 0, -R * 1.3);
      g.quadraticCurveTo(R * 0.12, -R * 1.02, R * 0.2, -R * 0.74); g.quadraticCurveTo(R * 0.32, -R * 0.84, R * 0.42, -R * 1.15);
      g.bezierCurveTo(R * 0.64, -R * 0.85, R * 0.62, -R * 0.05, 0, 0);
      g.fill(); g.stroke();
      const fg = g.createLinearGradient(-R * 0.35, 0, R * 0.35, 0);
      fg.addColorStop(0, c.f(0, 0, -10, 0.6)); fg.addColorStop(0.5, c.f(0, -4, 10, 0.55)); fg.addColorStop(1, c.f(0, 0, -6, 0.6));
      g.fillStyle = fg;
      g.beginPath(); g.moveTo(0, -R * 0.02);
      g.bezierCurveTo(-R * 0.4, -R * 0.15, -R * 0.38, -R * 0.85, -R * 0.04, -R * 1.14);
      g.bezierCurveTo(R * 0.32, -R * 0.84, R * 0.38, -R * 0.15, 0, -R * 0.02);
      g.fill();
      g.strokeStyle = c.f(0, 0, -20, 0.18); g.lineWidth = 0.6;
      for (let v = -2; v <= 2; v++) { g.beginPath(); g.moveTo(v * R * 0.04, -R * 0.05); g.quadraticCurveTo(v * R * 0.12, -R * 0.6, v * R * 0.08, -R * 1.05); g.stroke(); }
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-R * 0.14, -R * 0.2); g.quadraticCurveTo(-R * 0.22, -R * 0.6, -R * 0.12, -R * 0.95); g.stroke();
      g.restore();
    },

    bell(g, c, R, r) {
      const bellAt = (x, y, s, rot) => {
        g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
        const lg = g.createLinearGradient(-R * 0.4, 0, R * 0.4, R * 0.9);
        lg.addColorStop(0, c.f(0, 8, -20)); lg.addColorStop(0.5, c.f(0, 0, 0)); lg.addColorStop(1, c.f(4, -4, 10));
        g.fillStyle = lg; g.strokeStyle = c.f(0, 0, -26, 0.35); g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(-R * 0.14, 0);
        g.bezierCurveTo(-R * 0.22, R * 0.3, -R * 0.28, R * 0.6, -R * 0.46, R * 0.82);
        const lobes = 5;
        for (let j = 0; j < lobes; j++) {
          const x0 = -R * 0.46 + (j / lobes) * R * 0.92, x1 = x0 + R * 0.92 / lobes;
          g.quadraticCurveTo((x0 + x1) / 2, R * (0.95 + r.range(-0.03, 0.03)), x1, R * 0.82);
        }
        g.bezierCurveTo(R * 0.28, R * 0.6, R * 0.22, R * 0.3, R * 0.14, 0);
        g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = c.f(0, 0, -20, 0.16); g.lineWidth = 0.6;
        for (let v = -2; v <= 2; v++) { g.beginPath(); g.moveTo(v * R * 0.05, R * 0.05); g.quadraticCurveTo(v * R * 0.1, R * 0.5, v * R * 0.18, R * 0.84); g.stroke(); }
        g.fillStyle = c.f(0, 0, -34, 0.4); g.beginPath(); g.ellipse(0, R * 0.84, R * 0.36, R * 0.07, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(40,60,30,0.85)'; g.beginPath(); g.ellipse(0, 0, R * 0.13, R * 0.06, 0, 0, TAU); g.fill();
        g.restore();
      };
      g.strokeStyle = c.stem; g.lineWidth = R * 0.045; g.lineCap = 'round';
      const side = r.chance(0.5) ? 1 : -1;
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(side * R * 0.3, -R * 0.5, side * R * 0.62, -R * 0.08); g.stroke();
      g.beginPath(); g.moveTo(0, -R * 0.05); g.quadraticCurveTo(-side * R * 0.25, -R * 0.4, -side * R * 0.5, 0); g.stroke();
      bellAt(-side * R * 0.5, 0, 0.72, side * 0.15);
      bellAt(side * R * 0.62, -R * 0.08, 0.95, -side * 0.12);
      g.fillStyle = c.f(0, -10, -16); g.beginPath(); g.ellipse(0, -R * 0.12, R * 0.07, R * 0.13, 0, 0, TAU); g.fill();
    },

    spike(g, c, R, r) {
      const N = r.int(20, 30), Hs = R * 3, bi = c.bi;
      g.strokeStyle = c.stem; g.lineWidth = R * 0.06;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -Hs * 0.97); g.stroke();
      for (let k = 0; k < N; k++) {
        const t = k / (N - 1), y = -R * 0.15 - t * Hs * 0.92, wk = R * 0.34 * (1 - t * 0.72);
        const per = t > 0.85 ? 1 : r.int(2, 3);
        for (let q = 0; q < per; q++) {
          const x = per === 1 ? 0 : r.range(-wk, wk), br = R * (0.15 * (1 - t * 0.55)) * r.range(0.85, 1.15), yy = y + r.range(-2, 2);
          const dl = -14 + t * 22;
          g.fillStyle = bi && t < 0.5 ? c.f(bi, 0, -10 - t * 6) : c.f(0, 0, dl - 8);
          g.beginPath(); g.ellipse(x + br * 0.15, yy + br * 0.15, br, br * 0.8, 0, 0, TAU); g.fill();
          g.fillStyle = bi && t < 0.5 ? c.f(bi, -4, -2) : c.f(0, -4, dl + 6);
          g.beginPath(); g.ellipse(x - br * 0.12, yy - br * 0.12, br * 0.7, br * 0.55, 0, 0, TAU); g.fill();
        }
      }
    },

    globe(g, c, R, r) {
      const cy = -R * 0.72, gr = R * 0.6, N = 150;
      g.strokeStyle = c.stem; g.lineWidth = R * 0.05;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, cy); g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.15)'; g.beginPath(); g.arc(R * 0.05, cy + R * 0.06, gr * 0.85, 0, TAU); g.fill();
      g.lineWidth = 0.5;
      const pts = [];
      for (let i = 0; i < N; i++) {
        const a = r.range(0, TAU), d = gr * Math.pow(r(), 0.3);
        pts.push([Math.cos(a) * d, cy + Math.sin(a) * d]);
      }
      pts.sort((p, q) => p[1] - q[1]);
      for (const [x, y] of pts) {
        const lit = 12 - (y - cy) / gr * 12 - x / gr * 4;
        g.strokeStyle = c.f(0, -10, lit - 6, 0.3);
        g.beginPath(); g.moveTo(0, cy); g.lineTo(x, y); g.stroke();
        const fr = R * r.range(0.04, 0.07);
        g.fillStyle = c.f(0, 0, lit - 8, 0.95);
        for (let p = 0; p < 5; p++) {
          const pa = p / 5 * TAU + x; g.beginPath(); g.arc(x + Math.cos(pa) * fr * 0.6, y + Math.sin(pa) * fr * 0.6, fr * 0.5, 0, TAU); g.fill();
        }
      }
    },
  };

  const TYPES = {
    daisy: { size: 0.95, height: 1.0, w: 1.3, center: [[44, 92, 50], [25, 60, 28]] },
    cosmos: { size: 1.05, height: 1.15, w: 1.1, center: [[46, 95, 52]] },
    poppy: { size: 1.05, height: 0.95, w: 1.0, center: [[290, 25, 10]] },
    rose: { size: 0.85, height: 0.7, w: 0.7, center: [[0, 0, 0]] },
    stars: { size: 1.1, height: 0.6, w: 1.0, center: [[50, 95, 58], [55, 30, 90]] },
    cone: { size: 1.0, height: 1.1, w: 0.9, center: [[22, 70, 28], [30, 75, 36]] },
    tulip: { size: 1.25, height: 0.8, w: 0.9, center: [[0, 0, 0]] },
    bell: { size: 1.25, height: 0.9, w: 0.9, center: [[0, 0, 0]] },
    spike: { size: 0.6, height: 0.8, w: 1.1, center: [[0, 0, 0]] },
    globe: { size: 0.9, height: 1.2, w: 0.8, center: [[0, 0, 0]] },
  };

  function makePalette(R) {
    const scheme = R.weighted([['wild', 1.2], ['analog', 1], ['pastel', 0.9], ['warm', 1], ['cool', 0.9], ['complement', 1]]);
    const base = R.range(0, 360);
    const avoidGreen = (c) => {
      const h = ((c[0] % 360) + 360) % 360;
      if (h > 70 && h < 165) c[0] = h < 118 ? R.range(35, 60) : R.range(175, 200); // green petals vanish in grass
      return c;
    };
    const pick = () => {
      if (R.chance(0.14)) return [R.range(30, 60), R.range(10, 30), R.range(91, 95)]; // white / cream
      if (R.chance(0.1)) return [R.range(42, 54), R.range(85, 95), R.range(53, 60)]; // sunny yellow
      switch (scheme) {
        case 'wild': return [R.range(0, 360), R.range(55, 85), R.range(50, 66)];
        case 'analog': return [base + R.range(-35, 35), R.range(50, 82), R.range(50, 70)];
        case 'pastel': return [R.range(0, 360), R.range(40, 68), R.range(72, 84)];
        case 'warm': return [R.range(-30, 55), R.range(62, 90), R.range(48, 64)];
        case 'cool': return [R.range(190, 300), R.range(40, 70), R.range(52, 72)];
        default: return [base + (R.chance(0.5) ? 0 : 180) + R.range(-18, 18), R.range(50, 82), R.range(50, 68)];
      }
    };
    return { scheme, next: () => avoidGreen(pick()) };
  }

  // ───────────────────────── canvas setup ─────────────────────────
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const hint = document.getElementById('hint');
  const hintText = document.getElementById('hint-text');
  let W = 0, H = 0, dpr = 1, S = null, seed = 0;

  function layerCanvas(w = W, h = H) {
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, g };
  }

  function pixelBuffer(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    const g = c.getContext('2d');
    const img = g.createImageData(c.width, c.height);
    return { c, g, img, d: img.data, w: c.width, h: c.height, commit() { g.putImageData(img, 0, 0); } };
  }

  // ───────────────────────── scene building ─────────────────────────
  function build() {
    const hs = hashSeed(seed);
    const R = makeRand(hs);                          // scene-level decisions (stable across resizes)
    const P = makeRand((hs ^ 0x9e3779b9) >>> 0);     // placement
    const N = makeNoise(makeRand(hashSeed(hs + 17)));
    const k = clamp(Math.sqrt(W * H) / 1100, 0.55, 1.6);
    const big = Math.max(W, H);
    const span = Math.max(W, H * 1.2); // horizontal feature scale, so portrait screens don't get squeezed spikes

    const T = R.weighted(TIMES.map((t) => [t, t.w]));
    const light = hex(T.light), fog = hex(T.fog);
    const am = T.ambient;
    const LM = light.map((v) => (0.3 + 0.7 * v / 255) * am), LA = light.map((v) => v * 0.05 * am);
    const shade = (c, fogAmt = 0) => {
      const lit = [c[0] * LM[0] + LA[0], c[1] * LM[1] + LA[1], c[2] * LM[2] + LA[2]];
      return fogAmt ? mixc(lit, fog, fogAmt) : lit;
    };

    const horizonY = H * R.range(0.38, 0.5);
    const gap = H - horizonY;
    const BIOME = R.weighted([[BIOMES.meadow, 1.1], [BIOMES.forest, 1], [BIOMES.jungle, 0.85]]);
    const jungle = BIOME.key === 'jungle';
    const grassHue = jungle ? R.range(100, 128) : R.range(78, 118);
    const grassSat = jungle ? R.range(44, 58) : R.range(30, 50);
    const autumn = !jungle && R.chance(0.22);
    const rainy = !!T.sun && T.name !== 'dawn' && R.chance(0.14);
    const dryness = jungle ? R.range(0, 0.12) : autumn ? R.range(0.5, 0.8) : R.range(0.1, 0.6);
    const AUTUMN_HUES = [10, 24, 38, 50];
    const windDir = R.chance(0.65) ? 1 : -1;
    const windBias = windDir * R.range(0.2, 0.45);

    const scene = { T, k, horizonY, windDir, windBias, N, light, fog, stars: [], layers: [], particles: [], t0: performance.now() };

    // ── Sun / moon placement
    let sun = null;
    if (T.sun) {
      sun = { x: W * R.range(0.18, 0.82), y: horizonY - R.range(...T.sun.elev) * horizonY, r: big * T.sun.size, col: hex(T.sun.color) };
    } else if (T.moonChance && R.chance(T.moonChance)) {
      sun = { x: W * R.range(0.15, 0.85), y: horizonY * R.range(0.18, 0.5), r: big * 0.012, col: [236, 240, 255], moon: true };
    }
    // a rainbow only appears with the sun behind you, so those scenes keep the sun out of view
    const rainbow = rainy && sun && (horizonY - sun.y) / horizonY < 0.5 && R.chance(0.8);
    if (rainbow) sun.hidden = true;
    scene.sun = sun;
    const lightX = sun ? sun.x : W * 0.5;
    const sideAt = (x) => (sun ? clamp((lightX - x) / (W * 0.55), -1, 1) : 0);
    const lowSun = sun && !sun.moon ? 1 - smooth(0.05, 0.4, (horizonY - sun.y) / horizonY) : 0.3;
    const skyStops = T.sky.map(([p, col]) => [p, hex(col)]);
    const skyColAt = (f) => {
      if (f <= skyStops[0][0]) return skyStops[0][1];
      for (let i = 1; i < skyStops.length; i++) {
        if (f <= skyStops[i][0]) return mixc(skyStops[i - 1][1], skyStops[i][1], (f - skyStops[i - 1][0]) / (skyStops[i][0] - skyStops[i - 1][0]));
      }
      return skyStops[skyStops.length - 1][1];
    };

    // ── Sky (per pixel, half resolution)
    const sky = layerCanvas();
    {
      const skyH = horizonY + gap * 0.3;
      const colAt = skyColAt;
      const sc = 2, bw = Math.ceil(W / sc), bh = Math.ceil(skyH / sc);
      const B = pixelBuffer(bw, bh), d = B.d;
      const halo = T.halo * (sun && sun.moon ? 0.5 : 1);
      const scol = sun ? sun.col : light;
      for (let y = 0; y < bh; y++) {
        const py = y * sc, row = colAt(py / (horizonY * 1.02));
        const hz = Math.exp(-Math.abs(py - horizonY) / (gap * 0.18)) * 0.22;
        for (let x = 0; x < bw; x++) {
          const px = x * sc;
          let r = row[0], gg = row[1], b = row[2];
          r += (light[0] - r) * hz; gg += (light[1] - gg) * hz; b += (light[2] - b) * hz;
          if (sun && !sun.hidden) {
            const dd = Math.hypot(px - sun.x, (py - sun.y) * 1.15) / big;
            const m = (Math.exp(-dd * 14) * 0.6 + Math.exp(-dd * 4) * 0.28 + Math.exp(-dd * 1.6) * 0.1) * halo;
            r += (scol[0] - r) * m; gg += (scol[1] - gg) * m; b += (scol[2] - b) * m;
          }
          const dith = (P() - 0.5) * 2.2, o = (y * bw + x) * 4;
          d[o] = r + dith; d[o + 1] = gg + dith; d[o + 2] = b + dith; d[o + 3] = 255;
        }
      }
      B.commit();
      sky.g.imageSmoothingQuality = 'high';
      sky.g.drawImage(B.c, 0, 0, bw * sc, bh * sc);
      sky.g.fillStyle = css(colAt(1)); sky.g.fillRect(0, bh * sc - 1, W, H);
      if (sun && !sun.hidden) {
        const g = sky.g;
        if (!sun.moon) {
          const disk = g.createRadialGradient(sun.x, sun.y, sun.r * 0.6, sun.x, sun.y, sun.r * 1.25);
          disk.addColorStop(0, css([255, 253, 245])); disk.addColorStop(0.5, css(sun.col, 0.9)); disk.addColorStop(1, css(sun.col, 0));
          g.fillStyle = disk; g.beginPath(); g.arc(sun.x, sun.y, sun.r * 1.25, 0, TAU); g.fill();
        } else {
          const mg = g.createRadialGradient(sun.x - sun.r * 0.3, sun.y - sun.r * 0.3, 0, sun.x, sun.y, sun.r);
          mg.addColorStop(0, '#fbfaf2'); mg.addColorStop(1, '#d9dbe0');
          g.fillStyle = mg; g.beginPath(); g.arc(sun.x, sun.y, sun.r, 0, TAU); g.fill();
          for (let i = 0; i < 9; i++) {
            g.fillStyle = `rgba(120,125,145,${R.range(0.08, 0.2)})`;
            g.beginPath(); g.arc(sun.x + R.range(-0.55, 0.55) * sun.r, sun.y + R.range(-0.55, 0.55) * sun.r, sun.r * R.range(0.1, 0.28), 0, TAU); g.fill();
          }
        }
      }
      const nStars = Math.round(T.stars * 420 * (W * H) / 1.5e6);
      for (let i = 0; i < nStars; i++) {
        scene.stars.push({ x: P() * W, y: Math.pow(P(), 1.6) * horizonY * 0.95, r: P.range(0.35, 1.25), ph: P() * TAU, sp: P.range(0.5, 2.5) });
      }
    }
    scene.sky = sky;

    // ── Clouds (per pixel, half resolution, seamless horizontally so they can drift forever)
    {
      const sc = 2, tileW = Math.ceil(W * 1.4 / sc) * sc, cw = tileW / sc, ch = Math.ceil(horizonY * 0.96 / sc);
      const B = pixelBuffer(cw, ch), d = B.d;
      const per = R.int(6, 9), cover = rainy ? R.range(0.6, 0.75) : R.range(...T.cover), th = lerp(0.66, 0.44, cover);
      const lx0 = sun ? sun.x - W / 2 : 0, ly0 = sun ? sun.y - horizonY * 0.35 : -1, ll = Math.hypot(lx0, ly0) || 1;
      const lux = lx0 / ll * 0.07, luy = ly0 / ll * 0.07;
      const lit = rainy ? mixc(hex(T.cloudLit), [150, 155, 165], 0.45) : hex(T.cloudLit);
      const shd = rainy ? mixc(hex(T.cloudShade), [70, 75, 85], 0.5) : hex(T.cloudShade), scol = sun ? sun.col : light;
      const night = T.name === 'night' || T.name === 'dusk';
      const alphaMul = night ? 0.7 : 0.97;
      const ox = R.range(0, 50), oy = R.range(0, 50);
      for (let y = 0; y < ch; y++) {
        const yf = y / ch, ny = oy + y / cw * per * (1.6 + 3.2 * yf * yf);
        const fadeB = 1 - smooth(0.72, 1.0, yf);
        for (let x = 0; x < cw; x++) {
          const nx = x / cw * per, o = (y * cw + x) * 4;
          const wv = N.fbm2p(nx + ox, ny + 3.3, 3, per) - 0.5;
          const dd = N.fbm2p(nx + wv * 0.55, ny + wv * 0.3, 5, per);
          const dens = smooth(th, th + 0.15, dd) * fadeB;
          if (dens < 0.004) { d[o + 3] = 0; continue; }
          const d2 = N.fbm2p(nx + wv * 0.55 + lux, ny + wv * 0.3 + luy, 4, per);
          const l = clamp(0.55 + (dd - d2) * 8 - dens * 0.2, 0, 1);
          const edge = (1 - dens) * 0.35 * T.halo;
          let r = lerp(shd[0], lit[0], l), g2 = lerp(shd[1], lit[1], l), b = lerp(shd[2], lit[2], l);
          r += (scol[0] - r) * edge; g2 += (scol[1] - g2) * edge; b += (scol[2] - b) * edge;
          // far clouds near the horizon melt into the haze
          const hz = smooth(0.45, 1, yf) * 0.45;
          d[o] = lerp(r, fog[0], hz); d[o + 1] = lerp(g2, fog[1], hz); d[o + 2] = lerp(b, fog[2], hz);
          d[o + 3] = 255 * Math.pow(dens, 0.85) * alphaMul;
        }
      }
      B.commit();
      const cl = layerCanvas(tileW, ch * sc);
      cl.g.imageSmoothingQuality = 'high';
      cl.g.drawImage(B.c, 0, 0, tileW, ch * sc);
      const view = layerCanvas(W, ch * sc);
      let glow = null;
      if (sun && !sun.hidden) {
        glow = view.g.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, big * 0.32);
        glow.addColorStop(0, css(scol, 0.75 * T.halo)); glow.addColorStop(0.35, css(scol, 0.3 * T.halo)); glow.addColorStop(1, css(scol, 0));
      }
      scene.clouds = { c: cl.c, w: tileW, h: ch * sc, x: R.range(0, tileW), v: R.range(2, 6) * windDir, view, glow };
    }

    // ── Ridges
    const STEP = 4, cols = Math.ceil(W / STEP) + 2;
    const makeRidge = (base, A, amp, freq, tilt, cx) => {
      const ys = new Float32Array(cols), off = R.range(0, 500);
      for (let i = 0; i < cols; i++) {
        const x = i * STEP, u = (x - cx) / (span * 0.62);
        ys[i] = base - A * Math.min(u * u, 1.4) + tilt * u - amp * (N.fbm1(x / span * freq + off, 5) - 0.5) * 2.2;
      }
      return ys;
    };
    const ridgeAt = (ys, x) => {
      const f = clamp(x / STEP, 0, cols - 1.001), i = Math.floor(f);
      return lerp(ys[i], ys[i + 1], f - i);
    };
    const minOf = (ys) => { let m = Infinity; for (const v of ys) m = Math.min(m, v); return m; };
    const maxOf = (ys) => { let m = -Infinity; for (const v of ys) m = Math.max(m, v); return m; };

    const LAYERS = [
      { base: 0.07, A: 0.2, amp: 0.09, freq: 3.2, fog: 0.48 },
      { base: 0.24, A: 0.17, amp: 0.08, freq: 2.4, fog: 0.24 },
      { base: 0.44, A: 0.14, amp: 0.065, freq: 1.8, fog: 0.1 },
      { base: 0.66, A: 0.12, amp: 0.05, freq: 1.3, fog: 0.0 },
    ];
    const ridges = LAYERS.map((L) => makeRidge(
      horizonY + gap * L.base, gap * L.A * R.range(0.6, 1.3), gap * L.amp,
      L.freq * R.range(0.8, 1.3), R.range(-1, 1) * gap * 0.12, W * (0.5 + R.range(-0.28, 0.28)),
    ));

    // ── River: winds from the haze at the horizon down to the foreground
    let river = null;
    if (R.chance(BIOME.river)) {
      const rows = Math.ceil(H) + 2, rx = new Float32Array(rows), rw = new Float32Array(rows);
      const wm = R.range(0.75, 1.3), fr = R.range(10, 16), ph = R.range(0, TAU);
      // anchor points: the lowest gap in each hill line, then out of the bottom of the screen
      const anchors = [];
      for (let i = 0; i < 4; i++) {
        let bx = W / 2, by = -Infinity;
        for (let c = 0; c < cols; c++) {
          const x = c * STEP;
          if (x < W * 0.12 || x > W * 0.88) continue;
          if (ridges[i][c] > by) { by = ridges[i][c]; bx = x; }
        }
        anchors.push([bx, by - 2]);
      }
      anchors.unshift([anchors[0][0] + R.range(-0.05, 0.05) * W, horizonY]);
      anchors.push([clamp(anchors[4][0] + R.range(-0.3, 0.3) * W, W * 0.15, W * 0.85), H + 2]);
      for (let a = 1; a < anchors.length; a++) if (anchors[a][1] <= anchors[a - 1][1] + 2) anchors[a][1] = anchors[a - 1][1] + 2;
      for (let y = 0; y < rows; y++) {
        let a = 0;
        while (a < anchors.length - 2 && y > anchors[a + 1][1]) a++;
        const [x0, y0] = anchors[a], [x1, y1] = anchors[a + 1];
        const u = clamp((y - y0) / (y1 - y0), 0, 1), e = (1 - Math.cos(u * Math.PI)) / 2;
        const z = clamp((y - horizonY) / gap, 0, 1.1);
        rx[y] = lerp(x0, x1, e) + Math.sin(u * Math.PI) * Math.sin(y / gap * fr + ph) * W * 0.03 * z;
        rw[y] = y < horizonY ? 0 : Math.min(W, span) * wm * (0.004 + 0.14 * Math.pow(z, 1.8));
      }
      river = { rx, rw, at: (y) => clamp(y | 0, 0, rows - 1) };
    }
    const inRiver = (x, y, m = 0) => {
      if (!river || y <= horizonY) return false;
      const j = river.at(y);
      return Math.abs(x - river.rx[j]) < river.rw[j] / 2 + m;
    };
    // ── Lake: sits in the widest stretch of valley floor on one hill layer
    let lake = null;
    if (R.chance(jungle ? 0.3 : 0.4)) {
      const li = R.chance(0.6) ? 1 : 2;
      let bc = -1, bb = 0;
      for (let c = 0; c < cols; c++) {
        const x = c * STEP;
        if (x < W * 0.18 || x > W * 0.82) continue;
        const band = ridges[li + 1][c] - ridges[li][c];
        if (band > bb) { bb = band; bc = c; }
      }
      if (bc >= 0 && bb > 12 * k) {
        const ry = clamp(bb * 0.38, 4 * k, gap * 0.07), rx = clamp(W * R.range(0.12, 0.24), ry * 4, W * 0.35);
        lake = { li, cx: bc * STEP, cy: ridges[li][bc] + bb * 0.55, rx, ry, off: R.range(0, 99) };
      }
    }
    const lakeD = (x, y) => {
      const dx = (x - lake.cx) / lake.rx, dy = (y - lake.cy) / lake.ry;
      return (dx * dx + dy * dy) / (1 + (N.n1(x * 0.012 / k + lake.off) - 0.5) * 0.35);
    };
    const inLake = (i, x, y, m = 0) => !!lake && i === lake.li && lakeD(x, y) < Math.pow(1 + m / ((lake.rx + lake.ry) / 2), 2);
    const inWater = (i, x, y, m = 0) => inRiver(x, y, m) || inLake(i, x, y, m);
    const deepW = shade(hsl(jungle ? 168 : 198, 32, 13));
    // how much of each hill layer is wooded (0 = none); woods appear as canopy texture on the hillside
    const FOREST = { meadow: [0.35, 0.25, 0.12, 0], forest: [1, 0.95, 0.55, 0], jungle: [1, 1, 0.75, 0] }[BIOME.key];
    const forestAt = (i, x, y) => {
      if (!FOREST[i]) return 0;
      const th = lerp(0.75, BIOME.patch, FOREST[i]);
      return smooth(th, th + 0.07, N.fbm2(x * 0.0035 / k + 300 + i * 50, y * 0.014 / k, 3));
    };
    const canD = hsl(grassHue + (BIOME.key === 'forest' ? 30 : 16), grassSat + 6, 11);
    const canL = hsl(grassHue + (BIOME.key === 'forest' ? 18 : 2), grassSat + 12, jungle ? 31 : 28);
    if (lake) { lake.shoreC = shade(FOREST[lake.li] > 0.5 ? canD : hsl(grassHue, grassSat, 20)); lake.shore = FOREST[lake.li] > 0.5 ? 0.6 : 0.35; }
    const bankC = hsl(32, 22, jungle ? 18 : 24);

    // ── Species
    const pal = makePalette(R);
    const typeNames = Object.keys(TYPES);
    const nSpecies = R.int(4, 7);
    const species = [];
    for (let i = 0; i < nSpecies; i++) {
      const type = R.weighted(typeNames.map((t) => [t, TYPES[t].w]));
      const [h, s, l] = pal.next();
      const ctr = R.pick(TYPES[type].center);
      species.push({
        type, h, s, l, center: (type === 'daisy' && h > 35 && h < 65 && s > 60) ? [25, 60, 28] : ctr,
        bi: type === 'spike' && R.chance(0.4) ? R.range(-60, 60) : 0,
        weight: R.range(0.6, 1.4), ox: R.range(0, 200), oy: R.range(0, 200),
        sizeMul: TYPES[type].size * R.range(0.85, 1.15), heightMul: TYPES[type].height * R.range(0.85, 1.2),
      });
    }
    const pickSpecies = (x, y) => {
      if (P.chance(0.1)) return P.int(0, species.length - 1);
      let best = 0, bestV = -1;
      for (let i = 0; i < species.length; i++) {
        const sp = species[i];
        const v = N.fbm2(x * 0.0045 / k + sp.ox, y * 0.018 / k + sp.oy, 2) * sp.weight;
        if (v > bestV) { bestV = v; best = i; }
      }
      return best;
    };

    const colorsFor = (sp, fogAmt, jitter) => {
      const h = sp.h + jitter[0], s = sp.s + jitter[1], l = sp.l + jitter[2];
      const [ch, cs, cl] = sp.center;
      return {
        f: (dh, ds, dl, a = 1) => css(shade(hsl(h + dh, s + ds, l + dl), fogAmt), a),
        cf: (dl, a = 1) => css(shade(hsl(ch, cs, cl + dl), fogAmt), a),
        stem: css(shade(hsl(grassHue + 5, grassSat + 5, 28), fogAmt)),
        bi: sp.bi,
      };
    };
    // Directional light, self-shadow and (for a low sun) translucent glow baked onto each sprite.
    const lightSprite = (g, w, h, fogAmt) => {
      const str = T.dir * (1 - fogAmt);
      const side = sideAt(W / 2) >= 0 ? 1 : -1;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop';
      const lg = g.createLinearGradient(side > 0 ? w : 0, 0, side > 0 ? 0 : w, h * 0.7);
      lg.addColorStop(0, css(light, 0.3 * str)); lg.addColorStop(0.5, 'rgba(0,0,0,0)'); lg.addColorStop(1, `rgba(0,0,0,${0.3 * str})`);
      g.fillStyle = lg; g.fillRect(0, 0, w, h);
      const vg = g.createLinearGradient(0, 0, 0, h);
      vg.addColorStop(0, 'rgba(255,255,255,0.05)'); vg.addColorStop(1, `rgba(0,0,0,${0.18 * (1 - fogAmt)})`);
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
      if (lowSun > 0.4) {
        const gg = g.createRadialGradient(w / 2, h * 0.35, 0, w / 2, h * 0.35, Math.max(w, h) * 0.6);
        gg.addColorStop(0, css(light, 0.2 * lowSun * str)); gg.addColorStop(1, css(light, 0));
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = gg; g.fillRect(0, 0, w, h);
      }
      g.restore();
    };
    const makeSprite = (sp, fogAmt, spx, rnd) => {
      const b = BOXES[sp.type];
      const c = document.createElement('canvas');
      c.width = Math.ceil((b[2] - b[0]) * DR * spx); c.height = Math.ceil((b[3] - b[1]) * DR * spx);
      const g = c.getContext('2d');
      g.setTransform(spx, 0, 0, spx, -b[0] * DR * spx, -b[1] * DR * spx);
      const jit = [rnd.range(-7, 7), rnd.range(-6, 6), rnd.range(-5, 5)];
      PAINT[sp.type](g, colorsFor(sp, fogAmt, jit), DR, rnd);
      lightSprite(g, c.width, c.height, fogAmt);
      return { c, ax: -b[0] * DR, ay: -b[1] * DR, spx };
    };

    // ── Ground colours
    const lush = hsl(grassHue + 4, grassSat + 12, 30);
    const dry = hsl(grassHue - 32, grassSat - 4, 46);
    const deep = hsl(grassHue + 14, grassSat + 4, 19);
    const groundCol = (i, dl = 0, dh = 0) => shade(hsl(grassHue + dh + i * 3, grassSat + i * 4, 34 - i * 2 + dl), LAYERS[i].fog);
    const daylight = sun && !sun.moon ? 1 : 0.3;

    // Per-pixel hillside: lit by slope, patchy dry/lush areas, cloud shadows, grain, distance haze.
    const renderGround = (target, i) => {
      const ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null;
      const top = Math.max(0, Math.floor(minOf(ys)) - 2);
      const bottom = Math.min(H, lower ? Math.ceil(maxOf(lower)) + 12 : H);
      const bw = Math.ceil(W), bh = Math.max(1, bottom - top);
      const B = pixelBuffer(bw, bh), d = B.d;
      const fogBase = LAYERS[i].fog, detail = 0.4 + i * 0.2;
      const csOff = R.range(0, 99), ptOff = R.range(0, 99);
      const ridgeCol = new Float32Array(bw), slopeCol = new Float32Array(bw), lowCol = new Float32Array(bw);
      for (let x = 0; x < bw; x++) {
        ridgeCol[x] = ridgeAt(ys, x);
        slopeCol[x] = (ridgeAt(ys, x + 4) - ridgeAt(ys, x - 4)) / 8;
        lowCol[x] = lower ? ridgeAt(lower, x) + 10 : H;
      }
      for (let yy = 0; yy < bh; yy++) {
        const y = top + yy;
        let prevU = N.fbm2(-1 * 0.006 / k, y * 0.024 / k, 2);
        let rcx = 0, rhw = -1, bankW = 1, rz = 0, wr = 0, wg = 0, wb = 0;
        if (river && y > horizonY) {
          const j = river.at(y);
          rcx = river.rx[j]; rhw = river.rw[j] / 2; bankW = rhw * 0.3 + 1.2 * k;
          rz = clamp((y - horizonY) / gap, 0, 1);
          const refl = skyColAt(lerp(1.0, 0.3, Math.pow(rz, 0.8))), mt = 0.06 + 0.3 * rz;
          wr = lerp(refl[0], deepW[0], mt); wg = lerp(refl[1], deepW[1], mt); wb = lerp(refl[2], deepW[2], mt);
        }
        for (let x = 0; x < bw; x++) {
          const o = (yy * bw + x) * 4, ry = ridgeCol[x];
          const u = N.fbm2(x * 0.006 / k, y * 0.024 / k, 2), du = u - prevU; prevU = u;
          if (y < ry - 1 || y > lowCol[x]) { d[o + 3] = 0; continue; }
          const a = clamp(y - ry + 1, 0, 1), dep = y - ry;
          let bankT = 0;
          const side = sideAt(x);
          if (lake && i === lake.li) {
            const ld = lakeD(x, y);
            if (ld < 1) {
              const yz = clamp((y - (lake.cy - lake.ry)) / (2 * lake.ry), 0, 1);
              const refl = skyColAt(lerp(0.98, 0.55, yz)), mt = 0.06 + 0.25 * yz;
              const shore = smooth(0.5, 0.05, yz) * lake.shore;
              const m = (1 + (N.n2(x * 0.02 / k, y * 0.6 / k) - 0.5) * 0.06) * (1 - smooth(0.75, 1, ld) * 0.3);
              let r = lerp(lerp(refl[0], deepW[0], mt), lake.shoreC[0], shore) * m;
              let g2 = lerp(lerp(refl[1], deepW[1], mt), lake.shoreC[1], shore) * m;
              let b = lerp(lerp(refl[2], deepW[2], mt), lake.shoreC[2], shore) * m;
              if (sun && !sun.hidden) {
                const gl = Math.exp(-Math.abs(x - sun.x) / (W * 0.03)) * T.halo * (sun.moon ? 0.45 : 0.8) * smooth(0.4, 0.8, N.n2(x * 0.15 / k, y * 1.2 / k));
                r += (sun.col[0] - r) * gl; g2 += (sun.col[1] - g2) * gl; b += (sun.col[2] - b) * gl;
              }
              const fz = fogBase * 0.6;
              d[o] = lerp(r, fog[0], fz); d[o + 1] = lerp(g2, fog[1], fz); d[o + 2] = lerp(b, fog[2], fz);
              d[o + 3] = 255 * a;
              continue;
            }
            if (ld < 1.2) bankT = Math.pow(1 - (ld - 1) / 0.2, 1.3) * 0.75;
          }
          if (rhw >= 0) {
            const dxr = Math.abs(x - rcx);
            if (dxr < rhw) {
              const edge = smooth(rhw * 0.55, rhw, dxr);
              const m = (1 + (N.n2(x * 0.02 / k, y * 0.5 / k) - 0.5) * 0.07 + (N.n2(x * 0.006 / k, y * 0.04 / k) - 0.5) * 0.06) * (1 - edge * 0.4);
              let r = wr * m, g2 = wg * m, b = wb * m;
              if (sun && !sun.hidden) {
                const gl = Math.exp(-Math.abs(x - sun.x) / (W * 0.025 * (1 + rz * 4))) * T.halo * (sun.moon ? 0.45 : 0.85)
                  * smooth(0.35, 0.75, N.n2(x * 0.2 / k, y * 1.3 / k));
                r += (sun.col[0] - r) * gl; g2 += (sun.col[1] - g2) * gl; b += (sun.col[2] - b) * gl;
              }
              const fz = fogBase * 0.5;
              d[o] = lerp(r, fog[0], fz); d[o + 1] = lerp(g2, fog[1], fz); d[o + 2] = lerp(b, fog[2], fz);
              d[o + 3] = 255 * a;
              continue;
            }
            bankT = Math.max(bankT, Math.pow(clamp(1 - (dxr - rhw) / bankW, 0, 1), 1.3) * 0.85);
          }
          const facing = slopeCol[x] * Math.exp(-dep / (40 * k)) * 1.4 + du * 55;
          const crest = Math.exp(-dep / (5 * k)) * T.rim * (0.25 + lowSun * 0.35);
          let lf = 1 + clamp(facing * side, -0.6, 0.6) * 0.45 * T.dir + crest;
          // patches: lush ↔ dry ↔ deep green
          const pt = N.fbm2(x * 0.0022 / k + ptOff, y * 0.009 / k, 3);
          const dryT = smooth(0.62 - dryness * 0.25, 0.8 - dryness * 0.2, pt);
          const deepT = smooth(0.55, 0.3, pt) * 0.7;
          let r = lerp(lerp(lush[0], dry[0], dryT), deep[0], deepT);
          let g2 = lerp(lerp(lush[1], dry[1], dryT), deep[1], deepT);
          let b = lerp(lerp(lush[2], dry[2], dryT), deep[2], deepT);
          if (bankT > 0) { r = lerp(r, bankC[0], bankT); g2 = lerp(g2, bankC[1], bankT); b = lerp(b, bankC[2], bankT); }
          if (i < 3 && FOREST[i]) {
            const fm = forestAt(i, x, y);
            if (fm > 0.001) {
              const cl = 0.15 + 0.25 * N.fbm2(x * 0.02 / k, y * 0.05 / k, 2);
              r = lerp(r, lerp(canD[0], canL[0], cl), fm); g2 = lerp(g2, lerp(canD[1], canL[1], cl), fm); b = lerp(b, lerp(canD[2], canL[2], cl), fm);
            }
          }
          // cloud shadows drifting over the land
          const cs = smooth(0.56, 0.68, N.fbm2(x * 0.0014 / k + csOff, y * 0.0055 / k, 2)) * 0.3 * daylight;
          lf *= 1 - cs;
          // fine grass grain
          const gr = (N.n2(x * 0.55, y * 1.6) - 0.5) * 0.22 * detail + (N.n2(x * 0.13, y * 0.4) - 0.5) * 0.16;
          lf *= 1 + gr;
          r *= lf; g2 *= lf; b *= lf;
          r = r * LM[0] + LA[0]; g2 = g2 * LM[1] + LA[1]; b = b * LM[2] + LA[2];
          const fz = clamp(fogBase + (1 - clamp(dep / (gap * 0.35), 0, 1)) * (fogBase * 0.6 + 0.04), 0, 0.9);
          d[o] = lerp(r, fog[0], fz); d[o + 1] = lerp(g2, fog[1], fz); d[o + 2] = lerp(b, fog[2], fz);
          d[o + 3] = 255 * a;
        }
      }
      B.commit();
      target.imageSmoothingQuality = 'high';
      target.drawImage(B.c, 0, top, bw, bh);
    };

    const tufts = (g, i) => {
      const ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null, top = minOf(ys);
      const shades = [0, 1, 2, 3, 4].map(() => css(groundCol(i, P.range(-14, 8), P.range(-14, 12)), 0.55));
      const nT = Math.min(9000, (W * gap * 0.4) / (30 / (i + 1)));
      g.lineWidth = 0.5 + i * 0.2;
      for (const sh of shades) {
        g.strokeStyle = sh; g.beginPath();
        for (let q = 0; q < nT / 5; q++) {
          const x = P() * W, ry = ridgeAt(ys, x), lo = lower ? ridgeAt(lower, x) + 4 : H;
          if (lo <= ry) continue;
          const y = lerp(ry, lo, P()), len = (1.2 + (y - top) / gap * 6) * k * (0.6 + i * 0.4);
          if (inWater(i, x, y) || forestAt(i, x, y) > 0.5) continue;
          g.moveTo(x, y); g.lineTo(x + P.range(-0.4, 0.4) * len, y - len);
        }
        g.stroke();
      }
    };

    const flowerHaze = (g, i, count, rMin, rMax) => {
      const ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null;
      const hazeCols = species.map((sp) => [0, 1, 2].map((q) => css(shade(hsl(sp.h, sp.s, sp.l - 6 + q * 6), LAYERS[i].fog + 0.05))));
      for (let q = 0; q < count; q++) {
        const x = P() * W, ry = ridgeAt(ys, x), lo = lower ? ridgeAt(lower, x) + 3 : H;
        if (lo <= ry) continue;
        const y = lerp(ry + 1, lo, P());
        if (inWater(i, x, y, 1) || forestAt(i, x, y) > 0.4) continue;
        const dn = N.fbm2(x * 0.004 / k + 50, y * 0.015 / k, 2);
        if (P() > smooth(0.35, 0.65, dn) * 0.9 + 0.04) continue;
        const depthScale = 0.6 + 0.6 * clamp((y - ry) / (gap * 0.25), 0, 1);
        g.fillStyle = hazeCols[pickSpecies(x, y)][P.int(0, 2)];
        g.globalAlpha = P.range(0.55, 0.95);
        g.beginPath(); g.arc(x, y, P.range(rMin, rMax) * k * depthScale, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    };

    // ── Trees, baked into the hill layers
    const treeCols = (fogAmt, dh, conifer) => {
      const fall = autumn && !conifer && !P.chance(0.2);
      const hb = fall ? P.pick(AUTUMN_HUES) : grassHue + (jungle ? 8 : 12) + dh, sb = fall ? 68 : grassSat + (jungle ? 10 : 2), la = fall ? 8 : 0;
      return {
        leafD: css(shade(hsl(hb + (fall ? -4 : 8), sb, 11 + la * 0.5), fogAmt)),
        leafM: css(shade(hsl(hb, sb + 4, 21 + la), fogAmt)),
        leafL: css(mixc(shade(hsl(hb + (fall ? 6 : -12), sb + 6, 35 + la), fogAmt), light, 0.08 * T.dir), 0.92),
        trunk: css(shade(hsl(24, 22, 15), fogAmt)),
        bark: css(shade(hsl(30, 10, 44), fogAmt)),
      };
    };
    const TREE_H = [[5, 12], [12, 30], [30, 85]];
    const plantTrees = (g, i) => {
      const dens = BIOME.trees[i];
      if (!dens) return;
      const ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null, top = minOf(ys), bottom = lower ? maxOf(lower) : H;
      const n = Math.round(W * dens), list = [];
      for (let q = 0; q < n * 8 && list.length < n; q++) {
        const x = P() * W, ry = ridgeAt(ys, x), lo = lower ? ridgeAt(lower, x) + 4 : H, band = lo - ry;
        if (band <= 2) continue;
        const y = ry + band * Math.pow(P(), BIOME.crest) * 0.9;
        const fmT = forestAt(i, x, y);
        if ((fmT < 0.2 || fmT > 0.75) && !P.chance(0.04)) continue;
        const t = clamp((y - top) / (bottom - top), 0, 1);
        const kind = P.pick(BIOME.kinds);
        const h = lerp(TREE_H[i][0], TREE_H[i][1], t) * k * P.range(0.7, 1.3) * (kind === 'canopy' ? 1.35 : kind === 'bush' ? 0.4 : 1);
        if (inWater(i, x, y, h * 0.25)) continue;
        list.push({ x, y, h, kind, t });
      }
      list.sort((a, b) => a.y - b.y);
      for (const tr of list) {
        const fz = clamp(LAYERS[i].fog + (1 - tr.t) * 0.1, 0, 0.9), side = sideAt(tr.x) >= 0 ? 1 : -1;
        const c = treeCols(fz, tr.kind === 'conifer' ? 22 : P.range(-6, 6), tr.kind === 'conifer');
        g.fillStyle = `rgba(0,0,0,${0.22 * (1 - fz) * daylight})`;
        g.beginPath(); g.ellipse(tr.x - side * tr.h * 0.18, tr.y + tr.h * 0.01, tr.h * 0.28, tr.h * 0.045, 0, 0, TAU); g.fill();
        TREES[tr.kind](g, tr.x, tr.y, tr.h, c, P, side);
      }
    };

    // Dense woodland: thousands of small crowns packed back to front
    const woods = (g, i) => {
      if (!FOREST[i]) return;
      const ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null, top = minOf(ys), bottom = lower ? maxOf(lower) : H;
      const cs = [3.2, 6.5, 13][i] * k;
      let area = 0;
      for (let c = 0; c < cols; c++) area += Math.max(0, (lower ? lower[c] + 4 : H) - ys[c]) * STEP;
      const cnt = Math.min(16000, area / (cs * cs * 1.3));
      const pts = [];
      for (let q = 0; q < cnt; q++) {
        const x = P() * W, ry = ridgeAt(ys, x), lo = lower ? ridgeAt(lower, x) + 4 : H;
        if (lo <= ry) continue;
        const y = lerp(ry + cs * 0.3, lo, P());
        const fm = forestAt(i, x, y);
        if (fm < 0.35 || P() > fm || inWater(i, x, y, cs)) continue;
        pts.push([x, y]);
      }
      pts.sort((a, b) => a[1] - b[1]);
      const fz = LAYERS[i].fog;
      const sets = [0, 1, 2, 3].map((q) => {
        const fall = autumn && q < 3;
        const hb = fall ? AUTUMN_HUES[q] : grassHue + (jungle ? 6 : 12) + (q - 1.5) * 7, sb = fall ? 66 : grassSat + (jungle ? 12 : 4), la = fall ? 7 : 0;
        return [css(shade(hsl(hb + (fall ? -4 : 8), sb, 10 + la * 0.5), fz)), css(shade(hsl(hb, sb + 4, 19 + q * 2 + la), fz)), css(mixc(shade(hsl(hb + (fall ? 6 : -12), sb + 6, 31 + q * 2 + la), fz), light, 0.08 * T.dir))];
      });
      const conSets = [0, 1].map((q) => {
        const hb = grassHue + 32 + q * 8, sb = grassSat;
        return [css(shade(hsl(hb, sb, 9), fz)), css(shade(hsl(hb - 6, sb + 4, 18 + q * 3), fz)), css(mixc(shade(hsl(hb - 14, sb + 6, 28), fz), light, 0.08 * T.dir))];
      });
      const coniferShare = BIOME.key === 'forest' ? 0.65 : BIOME.key === 'meadow' ? 0.3 : 0;
      for (const [x, y] of pts) {
        const t = clamp((y - top) / (bottom - top), 0, 1), r = cs * P.range(0.7, 1.3) * (0.75 + 0.5 * t);
        const side = sideAt(x) >= 0 ? 1 : -1;
        if (P() < coniferShare) {
          const c = P.pick(conSets), h = r * P.range(2.6, 3.6);
          g.fillStyle = c[0]; g.beginPath(); g.moveTo(x - r * 0.75, y); g.lineTo(x, y - h); g.lineTo(x + r * 0.75, y); g.fill();
          g.fillStyle = c[1]; g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + side * r * 0.7, y - r * 0.1); g.lineTo(x + side * r * 0.1, y - r * 0.2); g.fill();
          if (i > 0) { g.fillStyle = c[2]; g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + side * r * 0.35, y - h * 0.45); g.lineTo(x + side * r * 0.08, y - h * 0.5); g.fill(); }
        } else {
          const c = P.pick(sets), cy = y - r * 0.8;
          if (i === 2) {
            // near woods: irregular leafy clumps instead of single round crowns
            crownBlobs(g, x, cy - r * 0.2, r * 1.25, r * 0.85, P.int(4, 7), { leafD: c[0], leafM: c[1], leafL: c[2] }, P, side, true);
            continue;
          }
          g.fillStyle = c[0]; g.beginPath(); g.arc(x, cy, r, 0, TAU); g.fill();
          g.fillStyle = c[1]; g.beginPath(); g.arc(x + side * r * 0.15, cy - r * 0.18, r * 0.78, 0, TAU); g.fill();
          g.fillStyle = c[2]; g.beginPath(); g.arc(x + side * r * 0.36, cy - r * 0.4, r * 0.38, 0, TAU); g.fill();
        }
      }
    };

    // ── Static far canvas: mountains + far hills + mist
    const far = layerCanvas();
    {
      const g = far.g;
      const plain = g.createLinearGradient(0, horizonY, 0, horizonY + gap * 0.35);
      plain.addColorStop(0, css(mixc(shade(hsl(grassHue - 10, grassSat - 10, 40)), fog, 0.75)));
      plain.addColorStop(1, css(mixc(shade(hsl(grassHue, grassSat, 34)), fog, 0.55)));
      g.fillStyle = plain; g.fillRect(0, horizonY - 1, W, H - horizonY + 1);
      if (R.chance(BIOME.mountains)) {
        const ranges = R.int(1, 2);
        for (let m = 0; m < ranges; m++) {
          const peakH = Math.min(H, W) * R.range(0.09, 0.22) * (m === 0 ? 1 : 0.7) * (jungle ? 1.35 : 1), freq = R.range(2, 4.5), off = R.range(0, 999);
          const mys = new Float32Array(Math.ceil(W) + 2);
          for (let x = 0; x < mys.length; x++) {
            const n = N.fbm1(x / span * freq + off, 7), v0 = Math.max(0, (n - 0.28) / 0.45), v = v0 / (1 + v0 * 0.35) * 1.35; // soft top, no flat plateaus
            mys[x] = horizonY + gap * 0.04 - peakH * (0.12 + 0.88 * Math.pow(v, jungle ? 0.85 : 1.3));
          }
          let mTop = Infinity; for (const v of mys) mTop = Math.min(mTop, v);
          const mBot = Math.ceil(horizonY + gap * 0.14), top = Math.max(0, Math.floor(mTop) - 1), bh = mBot - top;
          const bw = Math.ceil(W), B = pixelBuffer(bw, bh), d = B.d;
          const mFog = m === 0 && ranges === 2 ? 0.62 : 0.42;
          // jungle mountains are steep and green, others bare rock
          const rockD = jungle ? hsl(grassHue + 15, 35, 13) : hsl(R.range(205, 240), R.range(8, 20), R.range(24, 32));
          const rockL = jungle ? hsl(grassHue, 30, 30) : hsl(R.range(25, 45), R.range(8, 18), R.range(48, 60));
          const snow = !jungle && T.name !== 'night' && peakH > Math.min(H, W) * 0.13 && R.chance(0.55);
          const snowLine = peakH * R.range(0.18, 0.35);
          const mOff = R.range(0, 99);
          for (let yy = 0; yy < bh; yy++) {
            const y = top + yy;
            let prev = N.fbm2(mOff - 0.02, y * 0.04 / k, 4);
            for (let x = 0; x < bw; x++) {
              const o = (yy * bw + x) * 4, ry = mys[x];
              const rn = N.fbm2(x * 0.02 / k + mOff, y * 0.04 / k, 4), du = rn - prev; prev = rn;
              if (y < ry - 1) { d[o + 3] = 0; continue; }
              const a = clamp(y - ry + 1, 0, 1), dep = y - ry;
              const slope = (mys[Math.min(x + 2, bw)] - mys[Math.max(x - 2, 0)]) / 4;
              const facing = slope * Math.exp(-dep / (25 * k)) + du * 30;
              const lf = 0.9 + clamp(facing * sideAt(x), -0.5, 0.5) * 0.7 * T.dir;
              let c = mixc(rockD, rockL, clamp(rn * 1.3 - 0.25, 0, 1));
              if (snow && dep < snowLine * (0.5 + rn) && (horizonY - y) > peakH * 0.45) c = mixc(c, [236, 240, 248], 0.85);
              const fz = clamp(mFog + smooth(0, bh * 0.9, dep) * 0.45, 0, 0.95);
              d[o] = lerp(c[0] * lf * LM[0] + LA[0], fog[0], fz);
              d[o + 1] = lerp(c[1] * lf * LM[1] + LA[1], fog[1], fz);
              d[o + 2] = lerp(c[2] * lf * LM[2] + LA[2], fog[2], fz);
              d[o + 3] = 255 * a;
            }
          }
          B.commit();
          g.imageSmoothingQuality = 'high';
          g.drawImage(B.c, 0, top, bw, bh);
          if (m === ranges - 1 && R.chance(jungle ? 0.75 : 0.45)) {
            // a tall cliff, preferably right where the river begins
            const want = river ? river.rx[river.at(horizonY + 2)] : null;
            let wx = -1, best = -1;
            for (let q = 0; q < 40; q++) {
              const near = want != null && q < 20;
              const x = near ? clamp(want + R.range(-0.06, 0.06) * W, W * 0.1, W * 0.9) : R.range(0.15, 0.85) * W;
              const hgt = horizonY - mys[x | 0] - (near ? 0 : peakH * 0.25);
              if (hgt > best) { best = hgt; wx = x; }
            }
            const wtop = mys[wx | 0] + (horizonY - mys[wx | 0]) * R.range(0.12, 0.3), wbot = horizonY + gap * 0.03;
            const vis = Math.min(wbot, ridgeAt(ridges[0], wx) - 1);
            if (best > peakH * 0.35 && vis > wtop + (wbot - wtop) * 0.35) {
              const ww = Math.max(2, W * R.range(0.005, 0.011));
              const wcol = mixc(mixc([245, 250, 255], light, 0.25), fog, mFog * 0.6);
              const wet = g.createLinearGradient(wx - ww * 1.2, 0, wx + ww * 1.2, 0);
              wet.addColorStop(0, 'rgba(0,0,0,0)'); wet.addColorStop(0.5, 'rgba(0,0,0,0.16)'); wet.addColorStop(1, 'rgba(0,0,0,0)');
              g.fillStyle = wet; g.fillRect(wx - ww * 1.2, wtop + ww, ww * 2.4, wbot - wtop - ww);
              const wg = g.createLinearGradient(0, wtop, 0, wbot);
              wg.addColorStop(0, css(wcol, 0.75)); wg.addColorStop(1, css(wcol, 0.9));
              g.fillStyle = wg; g.beginPath();
              g.moveTo(wx - ww * 0.35, wtop); g.lineTo(wx + ww * 0.35, wtop);
              g.quadraticCurveTo(wx + ww * 0.55, (wtop + wbot) / 2, wx + ww * 0.6, wbot); g.lineTo(wx - ww * 0.6, wbot);
              g.quadraticCurveTo(wx - ww * 0.55, (wtop + wbot) / 2, wx - ww * 0.35, wtop); g.fill();
              const spg = g.createRadialGradient(wx, wbot, 0, wx, wbot, ww * 4);
              spg.addColorStop(0, css(wcol, 0.6)); spg.addColorStop(1, css(wcol, 0));
              g.fillStyle = spg; g.fillRect(wx - ww * 4, wbot - ww * 4, ww * 8, ww * 8);
              scene.waterfall = {
                x: wx, top: wtop, bottom: wbot, vis, w: ww, col: css(mixc(wcol, [255, 255, 255], 0.4)), spray: css(wcol, 0.35),
                streaks: Array.from({ length: 26 }, () => ({ u: R.range(-0.9, 0.9), o: R.range(0, 1), sp: R.range(0.5, 1.0), len: R.range(0.12, 0.3) })),
              };
            }
          }
        }
      }
      const mist = g.createLinearGradient(0, horizonY - gap * 0.2, 0, horizonY + gap * 0.15);
      mist.addColorStop(0, css(fog, 0)); mist.addColorStop(0.7, css(fog, Math.min(0.8, 0.5 * BIOME.mist))); mist.addColorStop(1, css(fog, Math.min(0.6, 0.3 * BIOME.mist)));
      g.fillStyle = mist; g.fillRect(0, horizonY - gap * 0.2, W, gap * 0.4);
    }

    renderGround(far.g, 0);
    flowerHaze(far.g, 0, 5000 * (W * H) / 1.5e6, 0.4, 0.9);
    woods(far.g, 0);
    plantTrees(far.g, 0);
    {
      const g = far.g, r1 = ridges[1], m1 = minOf(r1), M1 = maxOf(r1);
      const mist = g.createLinearGradient(0, m1 - gap * 0.12, 0, M1);
      mist.addColorStop(0, css(fog, 0)); mist.addColorStop(1, css(fog, Math.min(0.6, 0.32 * BIOME.mist)));
      g.fillStyle = mist; g.fillRect(0, m1 - gap * 0.12, W, M1 - m1 + gap * 0.12);
    }
    scene.far = far;

    if (rainbow) {
      const rb = layerCanvas(), g = rb.g;
      const cx = W * R.range(0.3, 0.7), cy = horizonY + gap * R.range(0.1, 0.35), rad = Math.max(W, H * 1.2) * R.range(0.42, 0.6);
      const bw = rad * 0.012, bands = ['#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#30b0ff', '#3a5cff', '#8e44ff'];
      if ('filter' in g) g.filter = `blur(${Math.max(1, rad * 0.005)}px)`;
      g.lineWidth = bw * 1.2;
      bands.forEach((c, q) => { g.strokeStyle = c; g.globalAlpha = 0.17; g.beginPath(); g.arc(cx, cy, rad - q * bw, Math.PI, TAU); g.stroke(); });
      g.filter = 'none'; g.globalAlpha = 1;
      const inner = g.createRadialGradient(cx, cy, rad * 0.5, cx, cy, rad - bands.length * bw);
      inner.addColorStop(0, 'rgba(255,255,255,0)'); inner.addColorStop(1, 'rgba(255,255,255,0.06)');
      g.fillStyle = inner; g.beginPath(); g.arc(cx, cy, rad - bands.length * bw, Math.PI, TAU); g.fill();
      g.globalCompositeOperation = 'destination-out';
      const fade = g.createLinearGradient(0, horizonY - gap * 0.15, 0, horizonY + gap * 0.25);
      fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
      g.fillStyle = fade; g.fillRect(0, horizonY - gap * 0.15, W, H);
      scene.rainbow = rb;
    }

    // ── Dynamic meadow layers
    const LCFG = [
      null,
      { rMin: 1.3, rMax: 2.8, hMin: 4, hMax: 11, density: 1 / 110, max: 2400, stemW: 0.6, spx: 0.35, variants: 2,
        grass: { density: 1 / 60, max: 3500, h: [3, 7], w: 0.5, flex: [0.1, 0.18], tips: false }, seeds: 0 },
      { rMin: 3, rMax: 7.5, hMin: 12, hMax: 34, density: 1 / 330, max: 1200, stemW: 1.0, spx: 0.7, variants: 3,
        grass: { density: 1 / 95, max: 3800, h: [6, 17], w: 0.8, flex: [0.1, 0.2], tips: true }, seeds: 1 / 2600 },
      { rMin: 7, rMax: 26, hMin: 34, hMax: 130, density: 1 / 1000, max: 520, stemW: 2, spx: 1.35, variants: 4, leaves: true,
        grass: { density: 1 / 110, max: 4200, h: [14, 56], w: 1.25, flex: [0.1, 0.22], tips: true }, seeds: 1 / 3200 },
    ];

    for (let i = 1; i <= 3; i++) {
      const cfg = LCFG[i], ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null;
      const layer = layerCanvas();
      renderGround(layer.g, i);
      tufts(layer.g, i);
      if (i === 1) flowerHaze(layer.g, 1, 3200 * (W * H) / 1.5e6, 0.5, 1.2);
      woods(layer.g, i);
      plantTrees(layer.g, i);
      if (lake && lake.li === i && ['dawn', 'morning', 'dusk'].includes(T.name)) {
        const g = layer.g;
        g.save(); g.translate(lake.cx, lake.cy - lake.ry * 0.2); g.scale(1, 0.18);
        const mg = g.createRadialGradient(0, 0, 0, 0, 0, lake.rx * 1.1);
        mg.addColorStop(0, css(mixc(fog, [255, 255, 255], 0.4), 0.4)); mg.addColorStop(1, css(fog, 0));
        g.fillStyle = mg; g.beginPath(); g.arc(0, 0, lake.rx * 1.1, 0, TAU); g.fill(); g.restore();
      }
      const top = minOf(ys), bottom = lower ? maxOf(lower) + 8 : H + 10;
      const lo = (x) => (lower ? ridgeAt(lower, x) + 8 : H + 12);

      let area = 0, maxBand = 1;
      for (let c = 0; c < cols; c++) {
        const band = Math.max(0, (lower ? lower[c] + 8 : H + 12) - ys[c]);
        area += band * STEP; maxBand = Math.max(maxBand, band);
      }

      const sprites = species.map((sp) => {
        const arr = [];
        for (let v = 0; v < cfg.variants; v++) arr.push(makeSprite(sp, LAYERS[i].fog, cfg.spx, R));
        return arr;
      });

      const stemCol = css(shade(hsl(grassHue + 6, grassSat + 6, 25), LAYERS[i].fog));
      const stemLit = css(shade(hsl(grassHue - 4, grassSat + 2, 42), LAYERS[i].fog), 0.8);
      const leafCol = css(shade(hsl(grassHue + 2, grassSat + 10, 30), LAYERS[i].fog));
      const leafVein = css(shade(hsl(grassHue - 6, grassSat, 48), LAYERS[i].fog), 0.55);

      const flowers = [];
      const target = Math.min(cfg.max, area * cfg.density);
      for (let a = 0; a < target * 4 && flowers.length < target; a++) {
        const x = P() * W, ry = ridgeAt(ys, x), l2 = lo(x), band = l2 - ry;
        if (band <= 0 || P() > band / maxBand) continue;
        const y = ry + 1 + P() * (band - 1);
        if (inWater(i, x, y, 2 * k) || forestAt(i, x, y) > 0.35) continue;
        const dn = N.fbm2(x * 0.004 / k + 50, y * 0.015 / k, 3);
        if (P() > smooth(0.3, 0.62, dn) * 0.88 + 0.08) continue;
        const si = pickSpecies(x, y), sp = species[si];
        const t = clamp((y - top) / (bottom - top), 0, 1);
        const f = {
          x, y,
          h: lerp(cfg.hMin, cfg.hMax, t) * k * sp.heightMul * P.range(0.7, 1.3),
          r: lerp(cfg.rMin, cfg.rMax, t) * k * sp.sizeMul * P.range(0.8, 1.2),
          sp: sprites[si][P.int(0, cfg.variants - 1)],
          flex: P.range(0.07, 0.13), phase: P() * TAU, freq: P.range(1.2, 2.4),
          tilt: sp.type === 'spike' || sp.type === 'globe' ? P.range(-0.08, 0.08) : P.range(-0.35, 0.35),
        };
        if (cfg.leaves) {
          f.leaves = [];
          const nl = P.int(1, 3);
          for (let q = 0; q < nl; q++) f.leaves.push({ t: P.range(0.12, 0.55), side: q % 2 ? -1 : 1, len: f.h * P.range(0.14, 0.26), a: P.range(0.45, 0.9) });
        }
        flowers.push(f);
      }
      flowers.sort((a, b) => a.y - b.y);

      // grass blades: dark-to-mid body, lighter sunlit tips
      const gc = cfg.grass;
      const bodyShades = [0, 1, 2].map((q) => css(mixc(groundCol(i, -10 + q * 5, P.range(-8, 8)), [0, 0, 0], 0.08)));
      const tipShades = [0, 1].map((q) => css(mixc(groundCol(i, 8 + q * 6, -10 - q * 8), light, 0.12 + 0.18 * lowSun * q), 0.9));
      const blades = bodyShades.map(() => []);
      const front = bodyShades.map(() => []);
      const nG = Math.min(gc.max, area * gc.density);
      for (let a = 0; a < nG; a++) {
        const x = P() * W, ry = ridgeAt(ys, x), l2 = lo(x);
        if (l2 <= ry) continue;
        const y = ry + P() * (l2 - ry);
        if (inWater(i, x, y) || forestAt(i, x, y) > 0.5) continue;
        const t = clamp((y - top) / (bottom - top), 0, 1);
        const b = {
          x, y, h: lerp(gc.h[0], gc.h[1], t) * k * P.range(0.55, 1.35), w: gc.w * k * (0.6 + t * 0.8),
          lean: P.range(-0.28, 0.28), flex: P.range(...gc.flex), tip: gc.tips ? P.int(0, 1) : -1,
        };
        const bucket = P.int(0, 2);
        (i === 3 && t > 0.55 && P.chance(0.2) ? front : blades)[bucket].push(b);
      }

      // wild seed-head grasses
      const seeds = [];
      const nS = cfg.seeds ? Math.min(i === 3 ? 160 : 260, area * cfg.seeds) : 0;
      for (let a = 0; a < nS; a++) {
        const x = P() * W, ry = ridgeAt(ys, x), l2 = lo(x);
        if (l2 <= ry) continue;
        const y = ry + P() * (l2 - ry);
        if (inWater(i, x, y, 1)) continue;
        const t = clamp((y - top) / (bottom - top), 0, 1);
        seeds.push({ x, y, h: lerp(cfg.hMin * 1.1, cfg.hMax * 1.25, t) * k * P.range(0.7, 1.2), lean: P.range(-0.2, 0.2), flex: P.range(0.14, 0.24), sz: (i === 3 ? 2.2 : 1.1) * k * (0.6 + t * 0.8), ph: P() * TAU });
      }
      const straw = css(shade(hsl(44 - dryness * 10, 30, 62), LAYERS[i].fog));
      const strawDark = css(shade(hsl(40, 28, 45), LAYERS[i].fog));

      scene.layers.push({
        i, canvas: layer, flowers, blades, front, bodyShades, tipShades, seeds, straw, strawDark,
        stemCol, stemLit, leafCol, leafVein, stemW: cfg.stemW * k, detailed: !!cfg.leaves, tips: gc.tips,
      });
    }

    // ── Deer grazing in the middle distance
    scene.deer = [];
    if (BIOME.deer && T.name !== 'night' && !rainy && R.chance(0.6)) {
      const ys = ridges[2], lower = ridges[3], top = minOf(ys), bottom = maxOf(lower);
      const n = R.int(1, 4), hx = W * R.range(0.15, 0.85);
      for (let q = 0, tries = 0; q < n && tries < 300; tries++) {
        const x = hx + P.range(-0.1, 0.1) * W, ry = ridgeAt(ys, x), lo = ridgeAt(lower, x);
        if (x < W * 0.05 || x > W * 0.95 || lo - ry < 10 * k) continue;
        const y = lerp(ry, lo, P.range(0.15, 0.7));
        if (inWater(2, x, y, 10 * k) || forestAt(2, x, y) > 0.3) continue;
        const t = clamp((y - top) / (bottom - top), 0, 1);
        scene.deer.push({ x, y, s: lerp(12, 34, t) * k * 1.9 * P.range(0.85, 1.1), dir: P.chance(0.5) ? 1 : -1, state: 'graze', timer: P.range(1, 6),
          head: 0, ph: P() * TAU, tailT: P.range(0, 3), flick: 0, fawn: q > 0 && P.chance(0.3) });
        q++;
      }
      scene.deer.sort((a, b) => a.y - b.y);
      const fz = LAYERS[2].fog;
      scene.deerCol = {
        body: css(shade(hsl(26, 45, 33), fz)), dark: css(shade(hsl(24, 40, 16), fz)),
        light: css(shade(hsl(32, 32, 58), fz)), white: css(shade(hsl(40, 20, 88), fz)),
      };
    }

    // ── Particles
    const kinds = T.particles;
    const flowerCols = species.map((sp) => css(shade(hsl(sp.h, sp.s, sp.l + 6))));
    if (kinds.includes('pollen')) {
      const n = Math.round(55 * (W * H) / 1.5e6);
      for (let i = 0; i < n; i++) scene.particles.push({ kind: 'pollen', x: P() * W, y: lerp(horizonY, H, P()), r: P.range(0.6, 1.8) * k, ph: P() * TAU });
    }
    if (kinds.includes('petals') && R.chance(0.7)) {
      const n = R.int(6, 16);
      for (let i = 0; i < n; i++) scene.particles.push({ kind: 'petal', x: P() * W, y: P() * H * 0.8, r: P.range(2, 4) * k, rot: P() * TAU, vr: P.range(-2, 2), col: P.pick(flowerCols), ph: P() * TAU });
    }
    const leafN = BIOME.key === 'forest' ? R.int(8, 16) : autumn ? R.int(6, 12) : jungle ? R.int(3, 7) : R.int(0, 4);
    const leafCols = (autumn ? [[10, 75, 45], [24, 85, 50], [40, 85, 52], [50, 80, 55]] : [[grassHue, 45, 32], [grassHue - 25, 55, 42], [55, 60, 50]])
      .map((c) => css(shade(hsl(c[0], c[1], c[2]))));
    for (let i = 0; i < leafN; i++) {
      scene.particles.push({ kind: 'leaf', x: P() * W, y: P() * H * 0.9, r: P.range(3, 5.5) * k, rot: P() * TAU, vr: P.range(-1.5, 1.5), col: P.pick(leafCols), ph: P() * TAU, sway: P.range(0.6, 1.4) });
    }
    if (rainy) {
      const n = Math.round(380 * (W * H) / 1.5e6);
      scene.rain = {
        col: css(mixc(light, [205, 215, 230], 0.6)),
        drops: Array.from({ length: n }, () => ({ x: P() * (W + 200) - 100, y: P() * H, len: P.range(9, 18) * k, sp: P.range(520, 760) * k })),
      };
    }
    if (kinds.includes('fireflies')) {
      const n = Math.round(R.range(30, 70) * (W * H) / 1.5e6);
      for (let i = 0; i < n; i++) scene.particles.push({ kind: 'firefly', x: P() * W, y: lerp(horizonY + gap * 0.2, H, P()), ph: P() * TAU, sp: P.range(0.6, 1.6), ox: P() * 100, oy: P() * 100, s: P.range(0.6, 1.3) * k });
      const fc = document.createElement('canvas'); fc.width = fc.height = 64;
      const fg = fc.getContext('2d'), gr = fg.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,252,200,1)'); gr.addColorStop(0.12, 'rgba(230,255,150,0.8)'); gr.addColorStop(0.4, 'rgba(190,255,120,0.18)'); gr.addColorStop(1, 'rgba(190,255,120,0)');
      fg.fillStyle = gr; fg.fillRect(0, 0, 64, 64);
      scene.fireflySprite = fc;
    }

    // ── River and lake sparkles
    scene.river = river; scene.lake = lake; scene.ridges = ridges; scene.ridgeAt = ridgeAt; scene.jungle = jungle;
    if (river || lake) {
      scene.glints = [];
      if (river) {
        const n = Math.round(160 * (W * H) / 1.5e6);
        for (let q = 0; q < n; q++) {
          scene.glints.push({ y: lerp(horizonY + gap * 0.02, H, Math.pow(P(), 0.7)), u: P.range(-0.85, 0.85), sp: P.range(6, 14), ph: P() * TAU, tw: P.range(1.5, 4), len: P.range(0.04, 0.12), x: 0, w: 0, layer: -2 });
        }
      }
      if (lake) {
        const front = (x, y) => { for (let i = 3; i >= 0; i--) if (y >= ridgeAt(ridges[i], x)) return i; return -1; };
        for (let q = 0; q < 60; q++) {
          const a = P() * TAU, rr = Math.sqrt(P()) * 0.9, x = lake.cx + Math.cos(a) * rr * lake.rx, y = lake.cy + Math.sin(a) * rr * lake.ry;
          if (lakeD(x, y) > 0.85 || front(x, y) !== lake.li) continue;
          scene.glints.push({ still: true, x, y, w: lake.rx * 0.3, ph: P() * TAU, tw: P.range(1, 3), len: P.range(0.04, 0.12), layer: lake.li });
        }
      }
      scene.glintCol = sun ? css(mixc(sun.col, [255, 255, 255], 0.4)) : css(light);
      scene.glintAlpha = sun ? (sun.moon ? 0.5 : 0.85) : 0.25;
    }

    // ── Birds that suit the time of day
    const BIRDS = {
      dawn: ['songbirds', 'geese', 'swallows'], morning: ['songbirds', 'swallows', 'hawk'], noon: ['hawk', 'songbirds', 'swallows'],
      'golden hour': ['geese', 'songbirds', 'swallows'], sunset: ['geese', 'geese', 'songbirds'], dusk: ['bats', 'geese'], night: ['bats'],
    };
    let birdTypes = BIRDS[T.name] || [];
    if (jungle && sun && !sun.moon) birdTypes = birdTypes.map((b) => (b === 'songbirds' || b === 'geese' ? 'parrots' : b));
    scene.birds = { types: birdTypes, flocks: [], next: R.range(2, 6), sil: css(mixc(hex(T.sky[0][1]), [8, 8, 14], 0.65)) };

    // ── Butterflies by day
    scene.butterflies = [];
    const bflyN = rainy ? 0 : ({ dawn: 3, morning: 9, noon: 8, 'golden hour': 7, sunset: 3 }[T.name] || 0);
    const nB = Math.round(bflyN * R.range(0.7, 1.4) * Math.sqrt(W * H / 1.5e6));
    const BFLY = jungle
      ? [[205, 85, 52], [30, 95, 52], [50, 95, 55], [330, 70, 55], [0, 0, 95]]
      : [[28, 92, 52], [50, 90, 58], [0, 0, 95], [215, 70, 58], [45, 25, 90], [15, 80, 45]];
    for (let q = 0; q < nB; q++) {
      const c = P.pick(BFLY);
      scene.butterflies.push({
        x: P() * W, y: lerp(horizonY + gap * 0.45, H * 0.92, P()), vx: 0, vy: 0, size: P.range(5, 8) * k, sc: 1,
        ph: P() * TAU, seed: P() * 100, speed: P.range(35, 60) * k, mode: 'fly', target: null,
        wx: P() * W, wy: lerp(horizonY + gap * 0.45, H * 0.9, P()), spots: P.chance(0.6),
        wing: css(shade(hsl(c[0], c[1], c[2]))), wing2: css(shade(hsl(c[0] + 8, c[1], c[2] - 14))), edge: css(shade(hsl(c[0], 30, 10))),
      });
    }
    scene.bflyPool = [];
    for (const L of scene.layers) if (L.i >= 2) for (const f of L.flowers) scene.bflyPool.push({ f, layer: L.i });

    // ── Big leaves framing the foreground (forest ferns, jungle fronds)
    scene.fronds = [];
    if (BIOME.fronds) {
      const n = R.int(...BIOME.fronds), m = Math.min(W, H);
      const cDark = css(shade(hsl(grassHue + 14, grassSat, 8)));
      const cMid = css(shade(hsl(grassHue + 8, grassSat + 4, jungle ? 14 : 16)));
      const cLit = css(mixc(shade(hsl(grassHue - 4, grassSat + 6, jungle ? 24 : 26)), light, 0.12));
      for (let q = 0; q < n; q++) {
        const side = q % 2 ? 1 : -1, len = m * R.range(0.3, 0.45) * (jungle ? 1 : 0.65);
        scene.fronds.push({
          x0: side < 0 ? W * R.range(-0.06, 0.14) : W * (1 - R.range(-0.06, 0.14)), y0: H + 10 * k, len,
          base: -Math.PI / 2 - side * R.range(0.25, 0.7), curl: -side * R.range(0.4, 0.9), n: 34,
          leaf: len * (jungle ? R.range(0.24, 0.32) : R.range(0.16, 0.22)), wide: jungle ? R.range(0.2, 0.28) : R.range(0.11, 0.15),
          flex: R.range(0.05, 0.09), ph: R.range(0, TAU), cDark, cMid, cLit,
        });
      }
    }

    // ── Overlay: sun bloom, crepuscular rays, vignette
    const over = layerCanvas();
    {
      const g = over.g;
      if (sun && !sun.moon && !sun.hidden) {
        const b = g.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, big * 0.75);
        b.addColorStop(0, css(sun.col, 0.35 * T.halo)); b.addColorStop(0.15, css(light, 0.14 * T.halo)); b.addColorStop(1, css(light, 0));
        g.fillStyle = b; g.fillRect(0, 0, W, H);
        if (T.rays) {
          const rc = layerCanvas(), rg = rc.g;
          rg.globalCompositeOperation = 'lighter';
          const nr = R.int(14, 26);
          for (let q = 0; q < nr; q++) {
            const a = R.range(0, TAU), wd = R.range(0.008, 0.04), len = big * 1.3;
            const grd = rg.createRadialGradient(sun.x, sun.y, sun.r * 2, sun.x, sun.y, len);
            grd.addColorStop(0, css(light, R.range(0.05, 0.11))); grd.addColorStop(1, css(light, 0));
            rg.fillStyle = grd; rg.beginPath(); rg.moveTo(sun.x, sun.y);
            rg.lineTo(sun.x + Math.cos(a - wd) * len, sun.y + Math.sin(a - wd) * len);
            rg.lineTo(sun.x + Math.cos(a + wd) * len, sun.y + Math.sin(a + wd) * len); rg.closePath(); rg.fill();
          }
          g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
          if ('filter' in g) g.filter = `blur(${Math.round(6 * dpr)}px)`;
          g.drawImage(rc.c, 0, 0);
          g.restore();
        }
      }
      if (rainy) { g.fillStyle = 'rgba(115,125,140,0.14)'; g.fillRect(0, 0, W, H); }
      const vig = T.name === 'night' ? 0.55 : T.name === 'dusk' ? 0.45 : 0.32;
      const v = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.3, W / 2, H * 0.5, big * 0.85);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${vig})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
    scene.over = over;

    // ── Film grain tile
    {
      const gc = document.createElement('canvas'); gc.width = gc.height = 160;
      const gg = gc.getContext('2d'), im = gg.createImageData(160, 160);
      for (let q = 0; q < im.data.length; q += 4) { const v = 128 + (P() - 0.5) * 255 * 0.9; im.data[q] = im.data[q + 1] = im.data[q + 2] = v; im.data[q + 3] = 255; }
      gg.putImageData(im, 0, 0);
      scene.grain = ctx.createPattern(gc, 'repeat');
    }

    scene.grade = css(light);
    scene.windCol = new Float32Array(Math.ceil(W / 8) + 2);
    scene.fadeCol = T.sky[0][1];
    const feats = [river && 'a river', lake && 'a lake', scene.waterfall && 'a waterfall', scene.deer.length && 'deer', rainy && (rainbow ? 'rain and a rainbow' : 'rain')].filter(Boolean);
    scene.label = `${T.name} ${autumn ? 'autumn ' : ''}${BIOME.name}${feats.length ? ' with ' + feats.join(', ').replace(/, ([^,]*)$/, ' and $1') : ''}`;
    return scene;
  }

  // ───────────────────────── animation ─────────────────────────
  function computeWind(t) {
    const d = S.windDir, N = S.N, wc = S.windCol;
    for (let c = 0; c < wc.length; c++) {
      const x = c * 8 * d;
      wc[c] = S.windBias
        + 0.45 * Math.sin(t * 0.7 - x * 0.003)
        + 0.25 * Math.sin(t * 1.6 - x * 0.008 + 1.3)
        + 1.2 * (N.n1(t * 0.16 - x * 0.0011) - 0.5);
    }
  }
  const windAt = (x) => S.windCol[clamp((x / 8) | 0, 0, S.windCol.length - 1)];

  function drawGrass(L, list, t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tips = L.tips ? [[], []] : null;
    for (let q = 0; q < L.bodyShades.length; q++) {
      const arr = list[q];
      if (!arr.length) continue;
      ctx.fillStyle = L.bodyShades[q];
      ctx.beginPath();
      for (const b of arr) {
        const s = b.lean + windAt(b.x) * b.flex;
        const tx = b.x + s * b.h, ty = b.y - b.h * (1 - 0.3 * s * s);
        const cx = b.x + s * b.h * 0.3, cy = b.y - b.h * 0.6;
        ctx.moveTo(b.x - b.w, b.y);
        ctx.quadraticCurveTo(cx, cy, tx, ty);
        ctx.quadraticCurveTo(cx + b.w * 0.6, cy, b.x + b.w, b.y);
        if (tips && b.tip >= 0) { b._tx = tx; b._ty = ty; b._mx = 0.25 * b.x + 0.5 * cx + 0.25 * tx; b._my = 0.25 * b.y + 0.5 * cy + 0.25 * ty; tips[b.tip].push(b); }
      }
      ctx.fill();
    }
    if (tips) {
      for (let q = 0; q < 2; q++) {
        ctx.fillStyle = L.tipShades[q]; ctx.beginPath();
        for (const b of tips[q]) {
          const w = b.w * 0.45;
          ctx.moveTo(b._mx - w, b._my); ctx.lineTo(b._tx, b._ty); ctx.lineTo(b._mx + w, b._my);
        }
        ctx.fill();
      }
    }
  }

  function drawSeeds(L, t) {
    if (!L.seeds.length) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = L.strawDark; ctx.lineWidth = Math.max(0.5, L.stemW * 0.35); ctx.beginPath();
    for (const s of L.seeds) {
      const sw = s.lean + (windAt(s.x) + 0.25 * Math.sin(t * 1.7 + s.ph)) * s.flex;
      s._tx = s.x + sw * s.h; s._ty = s.y - s.h * (1 - 0.35 * sw * sw);
      s._cx = s.x + sw * s.h * 0.2; s._cy = s.y - s.h * 0.6; s._sw = sw;
      ctx.moveTo(s.x, s.y); ctx.quadraticCurveTo(s._cx, s._cy, s._tx, s._ty);
    }
    ctx.stroke();
    ctx.fillStyle = L.straw; ctx.beginPath();
    for (const s of L.seeds) {
      for (let q = 0; q < 7; q++) {
        const u = 0.72 + q * 0.04, iu = 1 - u;
        const x = iu * iu * s.x + 2 * iu * u * s._cx + u * u * s._tx;
        const y = iu * iu * s.y + 2 * iu * u * s._cy + u * u * s._ty;
        const side = q % 2 ? 1 : -1;
        const ang = Math.atan2(s._ty - s._cy, s._tx - s._cx) + side * 0.5;
        ctx.moveTo(x + Math.cos(ang) * s.sz * 2.2, y + Math.sin(ang) * s.sz * 2.2);
        ctx.ellipse(x + Math.cos(ang) * s.sz * 1.1, y + Math.sin(ang) * s.sz * 1.1, s.sz * 1.1, s.sz * 0.45, ang, 0, TAU);
      }
    }
    ctx.fill();
  }

  function swayOf(f, t) { return (windAt(f.x) + 0.22 * Math.sin(t * f.freq + f.phase)) * f.flex; }

  function drawHead(f, tx, ty, s) {
    const a = f.tilt + s * 0.9, sc = dpr * f.r / (DR * f.sp.spx);
    const co = Math.cos(a) * sc, si = Math.sin(a) * sc;
    ctx.setTransform(co, si, -si, co, tx * dpr, ty * dpr);
    ctx.drawImage(f.sp.c, -f.sp.ax * f.sp.spx, -f.sp.ay * f.sp.spx);
  }

  function drawLayerFlowers(L, t) {
    const fl = L.flowers;
    if (!L.detailed) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = L.stemCol; ctx.lineWidth = L.stemW; ctx.lineCap = 'round';
      ctx.beginPath();
      for (const f of fl) {
        const s = swayOf(f, t); f._s = s;
        f._tx = f.x + s * f.h; f._ty = f.y - f.h * (1 - 0.5 * s * s);
        ctx.moveTo(f.x, f.y);
        ctx.quadraticCurveTo(f.x + s * f.h * 0.25, f.y - f.h * 0.55, f._tx, f._ty);
      }
      ctx.stroke();
      for (const f of fl) drawHead(f, f._tx, f._ty, f._s);
      return;
    }
    const side = S.sun ? Math.sign(S.sun.x - W / 2) || 1 : 1;
    for (const f of fl) {
      const s = swayOf(f, t);
      const tx = f.x + s * f.h, ty = f.y - f.h * (1 - 0.5 * s * s);
      const cx = f.x + s * f.h * 0.25, cy = f.y - f.h * 0.55;
      f._tx = tx; f._ty = ty;
      const sw = Math.max(1, f.r * 0.1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.strokeStyle = L.stemCol; ctx.lineWidth = sw;
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
      ctx.strokeStyle = L.stemLit; ctx.lineWidth = sw * 0.35;
      const off = side * sw * 0.25;
      ctx.beginPath(); ctx.moveTo(f.x + off, f.y); ctx.quadraticCurveTo(cx + off, cy, tx + off, ty); ctx.stroke();
      if (f.leaves) {
        for (const lf of f.leaves) {
          const u = lf.t, iu = 1 - u;
          const px = iu * iu * f.x + 2 * iu * u * cx + u * u * tx;
          const py = iu * iu * f.y + 2 * iu * u * cy + u * u * ty;
          const dx = 2 * iu * (cx - f.x) + 2 * u * (tx - cx), dy = 2 * iu * (cy - f.y) + 2 * u * (ty - cy);
          const ang = Math.atan2(dy, dx) + lf.side * lf.a + s * 0.6;
          const co = Math.cos(ang) * dpr, si = Math.sin(ang) * dpr;
          ctx.setTransform(co, si, -si, co, px * dpr, py * dpr);
          const len = lf.len, w = len * 0.2 * lf.side;
          ctx.fillStyle = L.leafCol;
          ctx.beginPath(); ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(len * 0.45, -w, len, w * 0.4);
          ctx.quadraticCurveTo(len * 0.5, w * 0.8, 0, 0);
          ctx.fill();
          ctx.strokeStyle = L.leafVein; ctx.lineWidth = 0.6;
          ctx.beginPath(); ctx.moveTo(len * 0.05, 0); ctx.quadraticCurveTo(len * 0.5, w * 0.15, len * 0.92, w * 0.38); ctx.stroke();
        }
      }
      drawHead(f, tx, ty, s);
    }
  }

  function drawParticles(t, dt) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const k = S.k, warm = S.light;
    for (const p of S.particles) {
      const w = windAt(clamp(p.x, 0, W));
      if (p.kind === 'pollen') {
        p.x += (w * 10 + S.windDir * 3) * dt * k; p.y += (Math.sin(t * 0.6 + p.ph) * 4 - 2) * dt * k;
        if (p.x > W + 5) p.x = -5; if (p.x < -5) p.x = W + 5; if (p.y < S.horizonY) p.y = H;
        ctx.fillStyle = css(mixc(warm, [255, 255, 255], 0.5), 0.3 + 0.35 * Math.sin(t * 1.5 + p.ph) ** 2);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      } else if (p.kind === 'petal') {
        p.x += (w * 28 + S.windDir * 12) * dt * k; p.y += (10 + Math.sin(t + p.ph) * 8) * dt * k; p.rot += p.vr * dt;
        if (p.x > W + 20 || p.x < -20 || p.y > H + 20) { p.x = S.windDir > 0 ? -15 : W + 15; p.y = Math.random() * H * 0.6; }
        const c = Math.cos(p.rot), s = Math.sin(p.rot) * Math.cos(t * 2 + p.ph);
        ctx.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, p.x * dpr, p.y * dpr);
        ctx.fillStyle = p.col; ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, TAU); ctx.fill();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else if (p.kind === 'leaf') {
        p.x += (w * 18 + S.windDir * 8 + Math.sin(t * p.sway + p.ph) * 22) * dt * k; p.y += (16 + Math.sin(t * 1.3 + p.ph) * 7) * dt * k; p.rot += p.vr * dt;
        if (p.y > H + 20) { p.y = -20; p.x = Math.random() * W; }
        if (p.x > W + 20) p.x = -20; else if (p.x < -20) p.x = W + 20;
        const c = Math.cos(p.rot), s = Math.sin(p.rot), fl = Math.cos(t * 1.7 + p.ph);
        ctx.setTransform(c * dpr, s * dpr, -s * fl * dpr, c * fl * dpr, p.x * dpr, p.y * dpr);
        ctx.fillStyle = p.col; ctx.beginPath(); ctx.moveTo(-p.r, 0);
        ctx.quadraticCurveTo(0, -p.r * 0.6, p.r, 0); ctx.quadraticCurveTo(0, p.r * 0.6, -p.r, 0); ctx.fill();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else if (p.kind === 'firefly') {
        const N = S.N;
        p.x += ((N.n1(t * 0.2 * p.sp + p.ox) - 0.5) * 40 + w * 4) * dt * k;
        p.y += (N.n1(t * 0.2 * p.sp + p.oy) - 0.5) * 30 * dt * k;
        if (p.x > W + 10) p.x = -10; if (p.x < -10) p.x = W + 10;
        p.y = clamp(p.y, S.horizonY + 10, H);
        const glow = Math.max(0, Math.sin(t * p.sp * 1.3 + p.ph)) ** 2;
        if (glow < 0.02) continue;
        const sz = 26 * p.s * (0.6 + glow * 0.6);
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = glow;
        ctx.drawImage(S.fireflySprite, p.x - sz / 2, p.y - sz / 2, sz, sz);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  // ───────────────────────── river sparkles ─────────────────────────
  function frontLayerAt(x, y) {
    for (let i = 3; i >= 0; i--) if (y >= S.ridgeAt(S.ridges[i], x)) return i;
    return -1;
  }

  function updateGlints(dt) {
    const G = S.glints;
    if (!G) return;
    const r = S.river, hz = S.horizonY, gap = H - hz;
    for (const g of G) {
      if (g.still) continue;
      const z = clamp((g.y - hz) / gap, 0, 1);
      g.y += g.sp * (0.25 + z * z * 3) * dt * S.k;
      if (g.y > H) g.y = hz + gap * (0.02 + Math.random() * 0.25);
      const j = r.at(g.y);
      g.w = r.rw[j]; g.x = r.rx[j] + g.u * g.w * 0.5;
      g.layer = frontLayerAt(g.x, g.y);
    }
  }

  function drawGlints(layer, t) {
    if (!S.glints) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = S.glintCol; ctx.lineCap = 'round';
    const hz = S.horizonY, gap = H - hz;
    for (const g of S.glints) {
      if (g.layer !== layer) continue;
      const a = Math.pow(0.5 + 0.5 * Math.sin(t * g.tw + g.ph), 3) * S.glintAlpha;
      if (a < 0.03) continue;
      const z = clamp((g.y - hz) / gap, 0, 1), L = Math.max(1, g.w * g.len);
      ctx.globalAlpha = a; ctx.lineWidth = (0.5 + z * 1.6) * S.k;
      ctx.beginPath(); ctx.moveTo(g.x - L / 2, g.y); ctx.lineTo(g.x + L / 2, g.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── birds ─────────────────────────
  const BIRD_KINDS = {
    songbirds: { n: [6, 16], size: [6, 2.5], speed: [90, 55], flap: 11 },
    geese: { n: [5, 11], size: [11, 4], speed: [60, 38], flap: 4.5 },
    hawk: { n: [1, 1], size: [17, 10], speed: [12, 8], flap: 3 },
    swallows: { n: [2, 5], size: [6, 4], speed: [170, 120], flap: 14 },
    bats: { n: [2, 6], size: [6, 4], speed: [70, 50], flap: 16 },
    parrots: { n: [3, 7], size: [9, 4], speed: [95, 60], flap: 9 },
  };
  const PARROT_COLS = ['#d8322a', '#2a9d4a', '#2b6fd8', '#f2c230'];

  function spawnFlock(initial) {
    const B = S.birds;
    if (!B.types.length) return;
    const type = B.types[(Math.random() * B.types.length) | 0], cfg = BIRD_KINDS[type];
    const k = S.k, hz = S.horizonY, gap = H - hz;
    const dir = Math.random() < 0.5 ? 1 : -1, far = Math.random();
    const size = lerp(cfg.size[0], cfg.size[1], far) * k, speed = lerp(cfg.speed[0], cfg.speed[1], far) * k;
    const low = type === 'swallows' || type === 'bats';
    const y = low ? lerp(hz - gap * 0.25, hz + gap * 0.3, Math.random()) : lerp(hz * 0.12, hz * 0.8, Math.random());
    const n = cfg.n[0] + ((Math.random() * (cfg.n[1] - cfg.n[0] + 1)) | 0);
    const members = [];
    for (let i = 0; i < n; i++) {
      let ox = 0, oy = 0;
      if (type === 'geese') { const row = Math.ceil(i / 2), s = i % 2 ? 1 : -1; ox = -row * size * 2.2; oy = s * row * size * 1.3; }
      else if (type !== 'hawk') { ox = -Math.random() * size * 12; oy = (Math.random() - 0.5) * size * 7; }
      members.push({ ox, oy, ph: Math.random() * TAU, fr: cfg.flap * (0.85 + Math.random() * 0.3), seed: Math.random() * 100 });
    }
    const x = initial ? lerp(W * 0.15, W * 0.85, Math.random()) : (dir > 0 ? -size * 14 : W + size * 14);
    B.flocks.push({
      type, dir, x, y, size, speed, members, far, low, age: 0, cx: x, cy: y, ang: Math.random() * TAU,
      rad: lerp(90, 50, far) * k, col: type === 'parrots' ? PARROT_COLS[(Math.random() * 4) | 0] : null,
    });
  }

  function updateBirds(t, dt) {
    const B = S.birds;
    if (!B.types.length) return;
    if (!B.started) { B.started = true; spawnFlock(true); }
    B.next -= dt;
    if (B.next <= 0) {
      if (B.flocks.length < 3) spawnFlock(false);
      B.next = (S.T.name === 'night' ? 14 : 6) + Math.random() * 12;
    }
    for (const fl of B.flocks) {
      fl.age += dt;
      if (fl.type === 'hawk') {
        fl.cx += fl.dir * fl.speed * dt; fl.ang += dt * 0.35 * fl.dir;
        fl.x = fl.cx + Math.cos(fl.ang) * fl.rad; fl.y = fl.cy + Math.sin(fl.ang) * fl.rad * 0.35;
      } else {
        fl.x += fl.dir * fl.speed * dt; fl.y += Math.sin(t * 0.4 + fl.ang) * 3 * dt * S.k;
      }
    }
    const m = (fl) => fl.size * 30;
    B.flocks = B.flocks.filter((fl) => (fl.type === 'hawk'
      ? fl.cx > -fl.rad * 2 - 50 && fl.cx < W + fl.rad * 2 + 50
      : (fl.dir > 0 ? fl.x - m(fl) < W + 50 : fl.x + m(fl) > -50)));
  }

  function drawFlock(fl, t) {
    const s = fl.size, bat = fl.type === 'bats';
    const col = fl.col || S.birds.sil;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalAlpha = fl.low ? 0.95 : lerp(0.92, 0.55, fl.far);
    ctx.lineWidth = Math.max(0.7, s * 0.2);
    const pos = [];
    ctx.beginPath();
    for (const m of fl.members) {
      let x = fl.x + m.ox * fl.dir, y = fl.y + m.oy + Math.sin(t * 1.3 + m.ph) * s * 0.3;
      if (fl.type === 'swallows') y += Math.sin(t * 2 + m.ph) * (H - S.horizonY) * 0.05;
      if (bat) { x += (S.N.n1(t * 2 + m.seed) - 0.5) * s * 10; y += (S.N.n1(t * 2.3 + m.seed + 50) - 0.5) * s * 8; }
      let a;
      if (fl.type === 'hawk') a = 0.25 + Math.sin(t * m.fr) * 0.15;
      else if (fl.type === 'songbirds' && Math.sin(t * 0.7 + m.ph) < -0.3) a = 0.2;
      else a = Math.sin(t * m.fr + m.ph);
      const wy = -a * s * 0.6, lift = s * (bat ? 0.05 : 0.3);
      ctx.moveTo(x - s, y + wy);
      ctx.quadraticCurveTo(x - s * 0.45, y - lift + wy * 0.3, x, y);
      ctx.quadraticCurveTo(x + s * 0.45, y - lift + wy * 0.3, x + s, y + wy);
      pos.push(x, y);
    }
    ctx.stroke();
    const neck = fl.type === 'geese' ? 0.55 : fl.type === 'parrots' ? 0.3 : 0.22;
    ctx.beginPath();
    for (let i = 0; i < pos.length; i += 2) {
      const cx = pos[i] + fl.dir * s * neck * 0.4, cy = pos[i + 1] + s * 0.05, rx = s * (0.25 + neck * 0.45);
      ctx.moveTo(cx + rx, cy); ctx.ellipse(cx, cy, rx, s * 0.1, 0, 0, TAU);
    }
    ctx.fill();
    if (fl.type === 'parrots') {
      ctx.lineWidth = s * 0.14; ctx.beginPath();
      for (let i = 0; i < pos.length; i += 2) { ctx.moveTo(pos[i] - fl.dir * s * 0.2, pos[i + 1] + s * 0.05); ctx.lineTo(pos[i] - fl.dir * s * 0.95, pos[i + 1] + s * 0.22); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawFlocks(t, which) {
    for (const fl of S.birds.flocks) {
      const group = fl.low ? 'front' : fl.far > 0.65 ? 'far' : 'mid';
      if (group === which) drawFlock(fl, t);
    }
  }

  // ───────────────────────── butterflies ─────────────────────────
  function pickTarget(b) {
    const pool = S.bflyPool;
    if (pool.length && Math.random() < 0.75) {
      let best = null, bd = Infinity;
      for (let q = 0; q < 8; q++) {
        const c = pool[(Math.random() * pool.length) | 0], f = c.f;
        const d = Math.hypot((f._tx ?? f.x) - b.x, (f._ty ?? f.y) - b.y);
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    }
    const hz = S.horizonY, gap = H - hz;
    b.wx = Math.random() * W; b.wy = lerp(hz + gap * 0.4, H * 0.9, Math.random());
    return null;
  }

  function updateButterflies(t, dt) {
    const hz = S.horizonY, gap = H - hz;
    for (const b of S.butterflies) {
      b.ph += dt * (b.mode === 'rest' ? 2.2 : 26);
      if (b.mode === 'rest') {
        const f = b.target.f;
        b.x = f._tx ?? f.x; b.y = (f._ty ?? f.y - f.h) - f.r * 0.15;
        b.rest -= dt;
        if (b.rest <= 0) { b.mode = 'fly'; b.target = pickTarget(b); b.vy = -b.speed; }
      } else {
        let tx, ty;
        if (b.target) { const f = b.target.f; tx = f._tx ?? f.x; ty = (f._ty ?? f.y - f.h) - f.r * 0.15; }
        else { tx = b.wx; ty = b.wy; }
        const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) || 1;
        const w1 = S.N.n1(t * 0.9 + b.seed) * 2 - 1, w2 = S.N.n1(t * 1.2 + b.seed + 40) * 2 - 1;
        const near = Math.min(1, d / (40 * S.k));
        const sp = b.speed * (0.35 + 0.65 * near), e = Math.min(1, dt * 3);
        b.vx += ((dx / d) * sp + w1 * sp * 0.8 * near - b.vx) * e;
        b.vy += ((dy / d) * sp + w2 * sp * 0.8 * near + Math.sin(b.ph * 0.25) * sp * 0.5 * near - b.vy) * e;
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (d < 3 * S.k) {
          if (b.target) { b.mode = 'rest'; b.rest = 2 + Math.random() * 5; b.vx = b.vy = 0; }
          else b.target = pickTarget(b);
        }
      }
      b.sc = 0.35 + 0.8 * clamp((b.y - hz) / gap, 0, 1);
    }
  }

  function drawButterflies() {
    for (const b of S.butterflies) {
      const s = b.size * b.sc;
      const open = b.mode === 'rest' ? 0.3 + 0.7 * Math.abs(Math.sin(b.ph)) : 0.12 + 0.88 * Math.abs(Math.sin(b.ph));
      const rot = b.mode === 'rest' ? Math.sin(b.ph * 0.3) * 0.2 : clamp(b.vx / b.speed, -1, 1) * 0.45;
      const co = Math.cos(rot) * dpr, si = Math.sin(rot) * dpr;
      ctx.setTransform(co, si, -si, co, b.x * dpr, b.y * dpr);
      for (const side of [-1, 1]) {
        ctx.save(); ctx.scale(side * open, 1);
        ctx.fillStyle = b.wing2; ctx.strokeStyle = b.edge; ctx.lineWidth = s * 0.07;
        ctx.beginPath(); ctx.ellipse(s * 0.38, s * 0.32, s * 0.38, s * 0.3, 0.55, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = b.wing;
        ctx.beginPath(); ctx.ellipse(s * 0.5, -s * 0.22, s * 0.56, s * 0.36, -0.5, 0, TAU); ctx.fill(); ctx.stroke();
        if (b.spots) {
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          for (let q = 0; q < 3; q++) { ctx.beginPath(); ctx.arc(s * (0.72 + q * 0.1), -s * (0.42 + q * 0.05), s * 0.05, 0, TAU); ctx.fill(); }
        }
        ctx.restore();
      }
      ctx.fillStyle = b.edge;
      ctx.beginPath(); ctx.ellipse(0, s * 0.05, s * 0.07, s * 0.42, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = b.edge; ctx.lineWidth = s * 0.04;
      ctx.beginPath(); ctx.moveTo(0, -s * 0.32); ctx.quadraticCurveTo(-s * 0.1, -s * 0.6, -s * 0.22, -s * 0.72);
      ctx.moveTo(0, -s * 0.32); ctx.quadraticCurveTo(s * 0.1, -s * 0.6, s * 0.22, -s * 0.72); ctx.stroke();
    }
  }

  // ───────────────────────── foreground fronds ─────────────────────────
  function drawFronds(t) {
    if (!S.fronds.length) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const fr of S.fronds) {
      const sw = (windAt(clamp(fr.x0, 0, W)) * 0.5 + 0.35 * Math.sin(t * 0.8 + fr.ph)) * fr.flex;
      const pts = [], step = fr.len / fr.n;
      let x = fr.x0, y = fr.y0;
      for (let j = 0; j <= fr.n; j++) {
        const tj = j / fr.n, ang = fr.base + sw * (0.4 + tj * 1.4) + fr.curl * Math.pow(tj, 1.6);
        pts.push([x, y, ang]);
        x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      }
      ctx.strokeStyle = fr.cDark; ctx.lineWidth = Math.max(1, fr.len * 0.009); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
      for (let pass = 0; pass < 2; pass++) {
        ctx.fillStyle = pass ? fr.cLit : fr.cMid;
        ctx.beginPath();
        for (let j = 2; j < fr.n; j++) {
          const [px, py, ang] = pts[j], tj = j / fr.n;
          const L = fr.leaf * Math.pow(Math.sin(Math.PI * Math.min(1, tj * 1.1)), 0.6) * (1 - tj * 0.3);
          if (L < 0.5) continue;
          for (const s of [-1, 1]) {
            const la = ang + s * (0.95 - tj * 0.35) + Math.sin(t * 1.3 + j * 0.7 + fr.ph) * 0.04;
            if ((Math.sin(la) < 0 ? 1 : 0) !== pass) continue;
            const tx = px + Math.cos(la) * L, ty = py + Math.sin(la) * L + L * 0.15;
            const mx = (px + tx) / 2, my = (py + ty) / 2, nx = -Math.sin(la) * L * fr.wide, ny = Math.cos(la) * L * fr.wide;
            ctx.moveTo(px, py);
            ctx.quadraticCurveTo(mx + nx, my + ny, tx, ty);
            ctx.quadraticCurveTo(mx - nx, my - ny, px, py);
          }
        }
        ctx.fill();
      }
    }
  }

  // ───────────────────────── waterfall ─────────────────────────
  function drawWaterfall(t) {
    const wf = S.waterfall;
    if (!wf) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.beginPath(); ctx.rect(wf.x - wf.w, wf.top, wf.w * 2, wf.vis - wf.top); ctx.clip();
    ctx.strokeStyle = wf.col; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(0.6, wf.w * 0.14);
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    const span = wf.vis - wf.top;
    for (const st of wf.streaks) {
      const L = span * st.len, y = wf.top - L + ((st.o + t * st.sp) % 1) * (span + L);
      const x = wf.x + st.u * wf.w * 0.5 + Math.sin(y * 0.05 + st.u * 5) * wf.w * 0.05;
      ctx.moveTo(x, y); ctx.lineTo(x, y + L);
    }
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    if (wf.vis >= wf.bottom - 2) {
      const r = wf.w * (3 + 0.4 * Math.sin(t * 2.3));
      const g = ctx.createRadialGradient(wf.x, wf.bottom, 0, wf.x, wf.bottom, r);
      g.addColorStop(0, wf.spray); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(wf.x - r, wf.bottom - r, r * 2, r * 2);
    }
  }

  // ───────────────────────── deer ─────────────────────────
  function updateDeer(t, dt) {
    for (const d of S.deer) {
      d.timer -= dt;
      if (d.timer <= 0) {
        const r = Math.random();
        if (d.state === 'graze') {
          d.state = r < 0.55 ? 'alert' : 'walk';
          if (d.state === 'walk' && Math.random() < 0.35) d.dir *= -1;
          d.timer = 1.5 + Math.random() * 3;
        } else {
          d.state = r < 0.7 ? 'graze' : d.state === 'alert' ? 'walk' : 'alert';
          d.timer = d.state === 'graze' ? 3 + Math.random() * 7 : 1.5 + Math.random() * 3;
        }
      }
      const headT = d.state === 'graze' ? 0 : d.state === 'alert' ? 1 : 0.6;
      d.head += (headT - d.head) * Math.min(1, dt * 2.5);
      if (d.state === 'walk') {
        d.x += d.dir * d.s * 0.35 * dt; d.ph += dt * 6;
        if (d.x < W * 0.03 || d.x > W * 0.97) d.dir *= -1;
      }
      d.tailT -= dt;
      if (d.tailT <= 0) { d.flick = 1; d.tailT = 1 + Math.random() * 4; }
      d.flick = Math.max(0, d.flick - dt * 4);
    }
  }

  function drawDeer(t) {
    const C = S.deerCol;
    const ell = (x, y, rx, ry, rot = 0) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); ctx.fill(); };
    for (const d of S.deer) {
      const s = d.s * (d.fawn ? 0.68 : 1), walking = d.state === 'walk';
      ctx.setTransform(dpr * d.dir, 0, 0, dpr, d.x * dpr, d.y * dpr);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ell(0, 0, s * 0.45, s * 0.05);
      const leg = (x0, phase, col) => {
        const sw = walking ? Math.sin(d.ph + phase) * 0.35 : 0;
        ctx.strokeStyle = col; ctx.lineWidth = s * 0.045;
        const kx = x0 * s + Math.sin(sw) * s * 0.12;
        ctx.beginPath(); ctx.moveTo(x0 * s, -s * 0.55); ctx.lineTo(kx, -s * 0.28); ctx.lineTo(kx + Math.sin(sw * 1.3) * s * 0.1 - s * 0.01, 0); ctx.stroke();
      };
      leg(0.24, Math.PI, C.dark); leg(-0.3, 0, C.dark);
      ctx.fillStyle = C.body; ell(0, -s * 0.63, s * 0.42, s * 0.17); ell(s * 0.26, -s * 0.66, s * 0.16, s * 0.17);
      ctx.fillStyle = C.light; ell(0, -s * 0.52, s * 0.28, s * 0.05);
      if (d.fawn) { ctx.fillStyle = C.white; for (let q = 0; q < 6; q++) ell(-s * 0.25 + q * s * 0.09, -s * (0.68 + (q % 2) * 0.05), s * 0.018, s * 0.018); }
      ctx.fillStyle = C.white; ell(-s * 0.39, -s * 0.66, s * 0.06, s * 0.09);
      ctx.fillStyle = C.dark; ell(-s * 0.44, -s * 0.72, s * 0.03, s * 0.07, -0.6 - d.flick * 0.8);
      leg(0.3, 0, C.body); leg(-0.24, Math.PI, C.body);
      const h = d.head, bob = d.state === 'graze' ? Math.sin(t * 3 + d.ph) * s * 0.015 : 0;
      const hx = lerp(s * 0.6, s * 0.5, h), hy = lerp(-s * 0.16, -s * 1.08, h) + bob;
      ctx.strokeStyle = C.body; ctx.lineWidth = s * 0.13;
      ctx.beginPath(); ctx.moveTo(s * 0.26, -s * 0.7); ctx.quadraticCurveTo(lerp(s * 0.45, s * 0.36, h), lerp(-s * 0.6, -s * 0.95, h), hx, hy); ctx.stroke();
      const co = Math.cos(lerp(1.25, 0.45, h)), si = Math.sin(lerp(1.25, 0.45, h));
      ctx.transform(co, si, -si, co, hx, hy);
      ctx.fillStyle = C.body; ell(s * 0.06, 0, s * 0.11, s * 0.055);
      ell(-s * 0.04, -s * 0.07, s * 0.025, s * 0.065, -0.5); ell(-s * 0.07, -s * 0.05, s * 0.025, s * 0.06, -0.9);
      ctx.fillStyle = C.dark; ell(s * 0.16, 0, s * 0.03, s * 0.03); ell(s * 0.03, -s * 0.015, s * 0.012, s * 0.012);
    }
  }

  // ───────────────────────── rain ─────────────────────────
  function drawRain(dt) {
    const R = S.rain;
    if (!R) return;
    const drift = (S.windBias + windAt(W / 2) * 0.5) * 60 * S.k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = R.col; ctx.lineWidth = 0.8 * S.k; ctx.globalAlpha = 0.32;
    ctx.beginPath();
    for (const d of R.drops) {
      d.y += d.sp * dt; d.x += drift * dt;
      if (d.y > H + d.len) { d.y = -d.len - Math.random() * 40; d.x = Math.random() * (W + 200) - 100; }
      if (d.x > W + 100) d.x -= W + 200; else if (d.x < -100) d.x += W + 200;
      const l = Math.hypot(drift, d.sp) || 1;
      ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - drift / l * d.len, d.y - d.sp / l * d.len);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── sound ─────────────────────────
  // Everything is synthesised live: filtered noise for wind, water and rain; little sweeps for birdsong;
  // a gated tone for crickets / cicadas; soft low tones for an owl.
  const Sound = (() => {
    let ac = null, master = null, on = false, noiseBuf = null, birdTimer = 1, birdBus = null;
    const ch = {};
    const set = (param, v, tc = 0.8) => param.setTargetAtTime(v, ac.currentTime, tc);
    function noiseSrc() {
      const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(0, Math.random() * 2); return s;
    }
    function filt(type, f, q = 0.7) { const x = ac.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; }
    function chain(src, nodes) {
      let n = src;
      for (const x of nodes) { n.connect(x); n = x; }
      const g = ac.createGain(); g.gain.value = 0; n.connect(g); g.connect(master); return g;
    }
    function init() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ac = new AC();
      master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
      }
      ch.windF = filt('lowpass', 500);
      ch.wind = chain(noiseSrc(), [ch.windF, filt('bandpass', 350, 0.4)]);
      ch.water = chain(noiseSrc(), [filt('highpass', 300), filt('bandpass', 1400, 0.6)]);
      ch.fall = chain(noiseSrc(), [filt('lowpass', 2500), filt('bandpass', 700, 0.3)]);
      ch.rain = chain(noiseSrc(), [filt('highpass', 1800), filt('lowpass', 9000)]);
      // insects: a high tone chopped by a fast pulse, gated by a slower chirp rhythm
      ch.bugOsc = ac.createOscillator(); ch.bugOsc.frequency.value = 4400;
      const chop = ac.createGain(); chop.gain.value = 0;
      ch.bugFast = ac.createOscillator(); ch.bugFast.type = 'square'; ch.bugFast.frequency.value = 28;
      ch.bugFast.connect(chop.gain);
      const gate = ac.createGain(); gate.gain.value = 0;
      ch.bugSlow = ac.createOscillator(); ch.bugSlow.type = 'square'; ch.bugSlow.frequency.value = 1.4;
      const half = ac.createGain(); half.gain.value = 0.5; ch.bugSlow.connect(half); half.connect(gate.gain);
      if (ac.createConstantSource) { const c = ac.createConstantSource(); c.offset.value = 0.5; c.connect(gate.gain); c.start(); }
      ch.bugOsc.connect(chop); chop.connect(gate);
      ch.bugs = ac.createGain(); ch.bugs.gain.value = 0; gate.connect(ch.bugs); ch.bugs.connect(master);
      ch.bugOsc.start(); ch.bugFast.start(); ch.bugSlow.start();
      birdBus = ac.createGain(); birdBus.gain.value = 1; birdBus.connect(master);
      return true;
    }
    function voice(dest, pan) {
      if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; p.connect(dest); return p; }
      return dest;
    }
    function chirp(t0, base, vol) {
      const out = voice(birdBus, Math.random() * 1.6 - 0.8), n = 2 + ((Math.random() * 5) | 0);
      for (let i = 0; i < n; i++) {
        const o = ac.createOscillator(), g = ac.createGain();
        const st = t0 + i * (0.07 + Math.random() * 0.08), dur = 0.05 + Math.random() * 0.09, f = base * (0.8 + Math.random() * 0.5);
        o.frequency.setValueAtTime(f, st); o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.5 : 0.7), st + dur);
        g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(vol, st + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, st + dur);
        o.connect(g); g.connect(out); o.start(st); o.stop(st + dur + 0.03);
      }
    }
    function owl(t0) {
      const out = voice(birdBus, Math.random() * 1.2 - 0.6);
      [[0, 0.35], [0.55, 0.22], [0.85, 0.5]].forEach(([dt, dur]) => {
        const o = ac.createOscillator(), g = ac.createGain(), st = t0 + dt;
        o.frequency.setValueAtTime(390, st); o.frequency.linearRampToValueAtTime(360, st + dur);
        g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.05, st + 0.06); g.gain.linearRampToValueAtTime(0, st + dur);
        o.connect(g); g.connect(out); o.start(st); o.stop(st + dur + 0.05);
      });
    }
    function update(scene, dt, windLevel) {
      if (!on || !ac) return;
      const T = scene.T.name, night = T === 'night' || T === 'dusk', day = !night;
      set(ch.wind.gain, 0.1 + windLevel * 0.12);
      set(ch.windF.frequency, 300 + windLevel * 600, 0.4);
      set(ch.water.gain, scene.river ? 0.07 : scene.lake ? 0.012 : 0);
      set(ch.fall.gain, scene.waterfall ? 0.035 : 0);
      set(ch.rain.gain, scene.rain ? 0.1 : 0);
      const jungleDay = scene.jungle && day;
      set(ch.bugs.gain, night ? 0.012 : jungleDay ? 0.006 : 0);
      set(ch.bugOsc.frequency, jungleDay ? 6200 : 4400, 0.2);
      set(ch.bugSlow.frequency, jungleDay ? 0.35 : 1.4, 0.2);
      birdTimer -= dt;
      if (birdTimer <= 0) {
        const now = ac.currentTime;
        if (day && !scene.rain) { chirp(now + 0.05, 2400 + Math.random() * 2200, scene.jungle ? 0.05 : 0.04); birdTimer = (scene.jungle ? 0.4 : 0.8) + Math.random() * 2.5; }
        else if (T === 'night' && Math.random() < 0.35) { owl(now + 0.05); birdTimer = 8 + Math.random() * 12; }
        else birdTimer = 3 + Math.random() * 6;
      }
    }
    function setOn(v) {
      if (v && !ac && !init()) return false;
      on = v;
      if (!ac) return on;
      if (on) ac.resume();
      set(master.gain, on ? 0.9 : 0, 0.4);
      return on;
    }
    return { update, setOn, isOn: () => on };
  })();

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = now / 1000;
    computeWind(t);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(S.sky.c, 0, 0);

    if (S.stars.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#fff';
      for (const st of S.stars) {
        ctx.globalAlpha = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * st.sp + st.ph));
        ctx.fillRect(st.x, st.y, st.r, st.r);
      }
      ctx.globalAlpha = 1;
    }

    const cl = S.clouds;
    cl.x = (((cl.x + cl.v * dt) % cl.w) + cl.w) % cl.w;
    const vg = cl.view.g;
    vg.setTransform(1, 0, 0, 1, 0, 0);
    vg.globalCompositeOperation = 'source-over';
    vg.clearRect(0, 0, cl.view.c.width, cl.view.c.height);
    vg.drawImage(cl.c, Math.round((cl.x - cl.w) * dpr), 0);
    vg.drawImage(cl.c, Math.round(cl.x * dpr), 0);
    if (cl.glow) {
      vg.setTransform(dpr, 0, 0, dpr, 0, 0);
      vg.globalCompositeOperation = 'source-atop';
      vg.fillStyle = cl.glow; vg.fillRect(0, 0, W, cl.h);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(cl.view.c, 0, 0);
    updateBirds(t, dt);
    updateGlints(dt);
    drawFlocks(t, 'far');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(S.far.c, 0, 0);
    drawWaterfall(t);
    if (S.rainbow) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(S.rainbow.c, 0, 0); }
    drawGlints(0, t);
    drawFlocks(t, 'mid');

    for (const L of S.layers) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(L.canvas.c, 0, 0);
      drawGlints(L.i, t);
      drawGrass(L, L.blades, t);
      drawSeeds(L, t);
      if (L.i === 2 && S.deer.length) { updateDeer(t, dt); drawDeer(t); }
      drawLayerFlowers(L, t);
      drawGrass(L, L.front, t);
    }

    drawFlocks(t, 'front');
    drawFronds(t);
    updateButterflies(t, dt);
    drawButterflies();
    drawParticles(t, dt);
    drawRain(dt);
    Sound.update(S, dt, Math.abs(windAt(W / 2)));

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(S.over.c, 0, 0);

    // colour grade + film grain
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = S.T.grade; ctx.fillStyle = S.grade; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.045;
    ctx.setTransform(1, 0, 0, 1, (Math.random() * 160) | 0, (Math.random() * 160) | 0);
    ctx.fillStyle = S.grain; ctx.fillRect(-160, -160, canvas.width + 160, canvas.height + 160);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;

    const fade = (now - S.t0) / 1400;
    if (fade < 1) {
      ctx.globalAlpha = (1 - fade) * (1 - fade);
      ctx.fillStyle = S.fadeCol; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 1;
    }
    requestAnimationFrame(frame);
  }

  // ───────────────────────── controls ─────────────────────────
  let hintTimer = 0;
  function showHint(ms = 3500) {
    hintText.textContent = `${S.label} · click for a new valley · S to save · M for sound · seed ${seed}`;
    hint.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    S = build();
  }

  function newValley() {
    seed = (Math.random() * 1e9) >>> 0;
    try { history.replaceState(null, '', `?seed=${seed}`); } catch (e) { /* file:// */ }
    S = build();
    showHint();
  }

  function save() {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `flower-valley-${seed}.png`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }

  const fromUrl = parseInt(new URLSearchParams(location.search).get('seed'), 10);
  seed = Number.isFinite(fromUrl) ? fromUrl >>> 0 : (Math.random() * 1e9) >>> 0;

  resize();
  showHint(5000);
  requestAnimationFrame((n) => { last = n; frame(n); });

  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { resize(); }, 250); });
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
  // browsers only allow sound after a click or key press, so a remembered "on" waits for the first one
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
  window.addEventListener('mousemove', () => { if (!hint.classList.contains('show')) showHint(2000); });
})();

/*
 * Beautiful Flower Valley
 * Every load paints a new valley: random time of day, random hills,
 * random flower species and colours, all swaying in a gentle wind.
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

  function hashSeed(n) {
    n = Math.imul((n >>> 16) ^ n, 0x45d9f3b); n = Math.imul((n >>> 16) ^ n, 0x45d9f3b);
    return ((n >>> 16) ^ n) >>> 0;
  }

  function makeNoise(R) {
    const v = new Float32Array(256);
    for (let i = 0; i < 256; i++) v[i] = R();
    const perm = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    const p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const fade = (t) => t * t * (3 - 2 * t);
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
    return { n1, n2, fbm1, fbm2 };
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
  const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

  // ───────────────────────── times of day ─────────────────────────
  const TIMES = [
    { name: 'dawn', w: 1.1, sky: [[0, '#1f2452'], [0.42, '#6f5a92'], [0.78, '#e58f80'], [1, '#ffd6a8']],
      light: '#ffc8a8', fog: '#e9b5ac', ambient: 0.88, sun: { elev: [0.0, 0.07], color: '#ffe4bd', size: 0.02 },
      stars: 0.2, clouds: [3, 7], cloudLit: '#ffcbb2', cloudShade: '#8d6f98', rim: 1, particles: ['pollen'] },
    { name: 'morning', w: 1.1, sky: [[0, '#3a78c8'], [0.6, '#8fc1ea'], [1, '#eaf2e4']],
      light: '#fff3dc', fog: '#d3e5ee', ambient: 1.0, sun: { elev: [0.3, 0.45], color: '#fffbea', size: 0.016 },
      stars: 0, clouds: [3, 8], cloudLit: '#ffffff', cloudShade: '#b6c6da', rim: 0.5, particles: ['pollen', 'petals'] },
    { name: 'noon', w: 0.6, sky: [[0, '#2c71cf'], [0.6, '#7db6ea'], [1, '#d6ebf6']],
      light: '#ffffff', fog: '#c8dfee', ambient: 1.04, sun: { elev: [0.6, 0.75], color: '#ffffff', size: 0.014 },
      stars: 0, clouds: [2, 6], cloudLit: '#ffffff', cloudShade: '#c3d1e2', rim: 0.35, particles: ['pollen', 'petals'] },
    { name: 'golden hour', w: 1.6, sky: [[0, '#3a5da8'], [0.5, '#a3a7c0'], [0.8, '#f2c088'], [1, '#ffdf9e']],
      light: '#ffd08a', fog: '#f1cf9f', ambient: 0.98, sun: { elev: [0.07, 0.18], color: '#fff0c4', size: 0.02 },
      stars: 0, clouds: [3, 7], cloudLit: '#ffe2b4', cloudShade: '#a393a8', rim: 1, particles: ['pollen', 'petals'] },
    { name: 'sunset', w: 1.5, sky: [[0, '#211c4c'], [0.35, '#6a3a72'], [0.65, '#d1576b'], [0.86, '#f38c50'], [1, '#ffc56c']],
      light: '#ff9f70', fog: '#da9086', ambient: 0.86, sun: { elev: [-0.01, 0.05], color: '#ffd9a0', size: 0.026 },
      stars: 0.08, clouds: [4, 9], cloudLit: '#ffb27c', cloudShade: '#6d3e6b', rim: 1, particles: ['pollen'] },
    { name: 'dusk', w: 0.8, sky: [[0, '#0c1030'], [0.5, '#2e2f63'], [0.85, '#7d5b86'], [1, '#c48a8c']],
      light: '#b8a2d8', fog: '#5e5688', ambient: 0.62, sun: null, moonChance: 0.6,
      stars: 0.6, clouds: [2, 5], cloudLit: '#a088b2', cloudShade: '#3a3560', rim: 0.6, particles: ['fireflies'] },
    { name: 'night', w: 0.8, sky: [[0, '#03061a'], [0.6, '#0d1838'], [1, '#23375f']],
      light: '#a8bfe8', fog: '#26375a', ambient: 0.44, sun: null, moonChance: 1,
      stars: 1, clouds: [1, 4], cloudLit: '#5a6a90', cloudShade: '#1d2745', rim: 0.5, particles: ['fireflies'] },
  ];

  // ───────────────────────── flower painters ─────────────────────────
  // Every painter draws in design units around the stem tip (0,0), radius DR.
  // c.f(dh, ds, dl, a) gives a lit petal colour, c.cf(dl, a) a centre colour.
  const BOXES = {
    daisy: [-1.15, -1.15, 1.15, 1.15], cosmos: [-1.2, -1.2, 1.2, 1.2], poppy: [-1.15, -1.15, 1.15, 1.15],
    rose: [-1.1, -1.1, 1.1, 1.1], stars: [-1.25, -1.25, 1.25, 1.25], cone: [-1.2, -1.0, 1.2, 1.1],
    tulip: [-0.75, -1.4, 0.75, 0.1], bell: [-1.25, -0.7, 1.25, 1.15], spike: [-0.62, -3.3, 0.62, 0.1],
    globe: [-0.75, -1.4, 0.75, 0.1],
  };

  function disc(g, c, rad) {
    const gr = g.createRadialGradient(-rad * 0.3, -rad * 0.35, rad * 0.1, 0, 0, rad);
    gr.addColorStop(0, c.cf(16)); gr.addColorStop(1, c.cf(-12));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad, 0, TAU); g.fill();
    g.fillStyle = c.cf(-26, 0.5);
    for (let k = 1; k < 40; k++) {
      const a = k * 2.39996, d = Math.sqrt(k / 40) * rad * 0.86;
      g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, rad * 0.065, 0, TAU); g.fill();
    }
  }

  function petalGradient(g, c, R, inner = -16, outer = 8) {
    const gr = g.createRadialGradient(0, 0, R * 0.08, 0, 0, R);
    gr.addColorStop(0, c.f(0, 6, inner)); gr.addColorStop(0.5, c.f(0, 0, 0)); gr.addColorStop(1, c.f(4, -6, outer));
    return gr;
  }

  const PAINT = {
    daisy(g, c, R, r) {
      const n = r.int(13, 22), pw = r.range(0.1, 0.15);
      g.save(); g.rotate(r.range(-0.3, 0.3)); g.scale(1, r.range(0.5, 0.9));
      g.fillStyle = petalGradient(g, c, R); g.strokeStyle = c.f(0, 0, -24, 0.35); g.lineWidth = 0.8;
      for (let i = 0; i < n; i++) {
        const L = R * r.range(0.8, 1.0);
        g.save(); g.rotate(i / n * TAU + r.range(-0.1, 0.1));
        g.beginPath(); g.ellipse(L * 0.55, 0, L * 0.46, R * pw, 0, 0, TAU); g.fill(); g.stroke();
        g.restore();
      }
      disc(g, c, R * 0.24);
      g.restore();
    },

    cosmos(g, c, R, r) {
      const n = r.int(7, 9), w = R * r.range(0.24, 0.32);
      g.save(); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.55, 0.92));
      g.fillStyle = petalGradient(g, c, R, -20, 10); g.strokeStyle = c.f(0, 0, -20, 0.3); g.lineWidth = 0.7;
      for (let i = 0; i < n; i++) {
        const L = R * r.range(0.88, 1.05);
        g.save(); g.rotate(i / n * TAU + r.range(-0.08, 0.08));
        g.beginPath();
        g.moveTo(R * 0.1, 0);
        g.bezierCurveTo(L * 0.3, -w * 1.2, L * 0.85, -w * 1.1, L, -w * 0.6);
        g.lineTo(L * 0.93, -w * 0.2); g.lineTo(L * 0.99, w * 0.12); g.lineTo(L * 0.91, w * 0.36); g.lineTo(L * 0.97, w * 0.7);
        g.bezierCurveTo(L * 0.8, w * 1.1, L * 0.3, w * 1.2, R * 0.1, 0);
        g.fill(); g.stroke();
        g.beginPath(); g.moveTo(R * 0.15, 0); g.lineTo(L * 0.8, 0); g.stroke();
        g.restore();
      }
      disc(g, c, R * 0.17);
      g.restore();
    },

    poppy(g, c, R, r) {
      const n = r.int(4, 5);
      g.save(); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.6, 0.9));
      g.fillStyle = petalGradient(g, c, R, -18, 6); g.strokeStyle = c.f(0, 0, -22, 0.4); g.lineWidth = 1;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + r.range(-0.15, 0.15), d = R * r.range(0.4, 0.48), pr = R * r.range(0.48, 0.56);
        g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, pr, 0, TAU); g.fill(); g.stroke();
      }
      g.fillStyle = c.cf(0, 0.85); g.beginPath(); g.arc(0, 0, R * 0.24, 0, TAU); g.fill();
      g.fillStyle = c.cf(-6);
      for (let i = 0; i < 22; i++) {
        const a = i / 22 * TAU; g.beginPath(); g.arc(Math.cos(a) * R * 0.2, Math.sin(a) * R * 0.2, R * 0.035, 0, TAU); g.fill();
      }
      g.fillStyle = 'rgba(120,140,110,0.9)'; g.beginPath(); g.arc(0, 0, R * 0.1, 0, TAU); g.fill();
      g.restore();
    },

    rose(g, c, R, r) {
      g.save(); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.65, 0.9));
      g.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        const nr = 7 - k, rr = R * (0.98 - k * 0.18), off = r.range(0, TAU);
        g.fillStyle = c.f(0, k * 2, 4 - k * 6); g.strokeStyle = c.f(0, 0, -20 - k * 3, 0.45);
        for (let i = 0; i < nr; i++) {
          const a = off + i / nr * TAU;
          g.beginPath(); g.arc(Math.cos(a) * rr * 0.52, Math.sin(a) * rr * 0.52, rr * 0.5, 0, TAU); g.fill(); g.stroke();
        }
      }
      g.strokeStyle = c.f(0, 0, -28, 0.6); g.lineWidth = 1.2; g.beginPath();
      for (let a = 0; a < TAU * 2.2; a += 0.2) { const d = R * 0.02 + a * R * 0.012; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
      g.stroke();
      g.restore();
    },

    stars(g, c, R, r) {
      const m = r.int(3, 6), pts = [];
      for (let i = 0; i < m; i++) {
        const a = r.range(0, TAU), d = i === 0 ? 0 : R * r.range(0.35, 0.7);
        pts.push([Math.cos(a) * d, Math.sin(a) * d * 0.75, R * r.range(0.28, 0.42)]);
      }
      pts.sort((p, q) => p[1] - q[1]);
      for (const [x, y, fr] of pts) {
        g.save(); g.translate(x, y); g.rotate(r.range(0, TAU)); g.scale(1, r.range(0.7, 1));
        g.fillStyle = petalGradient(g, c, fr, -14, 8); g.strokeStyle = c.f(0, 0, -24, 0.35); g.lineWidth = 0.7;
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * TAU;
          g.beginPath(); g.arc(Math.cos(a) * fr * 0.52, Math.sin(a) * fr * 0.52, fr * 0.46, 0, TAU); g.fill(); g.stroke();
        }
        g.fillStyle = c.cf(0); g.beginPath(); g.arc(0, 0, fr * 0.2, 0, TAU); g.fill();
        g.restore();
      }
    },

    cone(g, c, R, r) {
      const n = r.int(12, 16);
      g.save(); g.scale(1, r.range(0.42, 0.55)); g.translate(0, R * 0.25);
      g.fillStyle = petalGradient(g, c, R, -14, 6); g.strokeStyle = c.f(0, 0, -24, 0.35); g.lineWidth = 0.8;
      for (let i = 0; i < n; i++) {
        const L = R * r.range(0.85, 1.05);
        g.save(); g.rotate(i / n * TAU + r.range(-0.1, 0.1));
        g.beginPath(); g.ellipse(L * 0.55, 0, L * 0.46, R * 0.13, 0, 0, TAU); g.fill(); g.stroke();
        g.restore();
      }
      g.restore();
      const gr = g.createRadialGradient(-R * 0.08, -R * 0.2, R * 0.03, 0, -R * 0.05, R * 0.3);
      gr.addColorStop(0, c.cf(18)); gr.addColorStop(1, c.cf(-12));
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, -R * 0.05, R * 0.27, R * 0.24, 0, 0, TAU); g.fill();
      g.fillStyle = c.cf(-24, 0.55);
      for (let k = 0; k < 26; k++) {
        const a = k * 2.4, d = Math.sqrt(k / 26) * R * 0.22;
        g.beginPath(); g.arc(Math.cos(a) * d, -R * 0.05 + Math.sin(a) * d * 0.85, R * 0.03, 0, TAU); g.fill();
      }
    },

    tulip(g, c, R, r) {
      const wd = r.range(0.85, 1.15);
      g.save(); g.scale(wd, r.range(0.9, 1.1));
      const lg = g.createLinearGradient(0, 0, 0, -R * 1.25);
      lg.addColorStop(0, c.f(0, 6, -18)); lg.addColorStop(0.6, c.f(0, 0, 0)); lg.addColorStop(1, c.f(4, -6, 10));
      g.fillStyle = lg; g.strokeStyle = c.f(0, 0, -24, 0.4); g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-R * 0.62, -R * 0.05, -R * 0.62, -R * 0.85, -R * 0.42, -R * 1.15);
      g.lineTo(-R * 0.2, -R * 0.9); g.lineTo(0, -R * 1.26); g.lineTo(R * 0.2, -R * 0.9); g.lineTo(R * 0.42, -R * 1.15);
      g.bezierCurveTo(R * 0.62, -R * 0.85, R * 0.62, -R * 0.05, 0, 0);
      g.fill(); g.stroke();
      g.fillStyle = c.f(0, 0, 6, 0.45);
      g.beginPath(); g.moveTo(0, -R * 0.02);
      g.bezierCurveTo(-R * 0.38, -R * 0.15, -R * 0.36, -R * 0.85, -R * 0.06, -R * 1.12);
      g.bezierCurveTo(R * 0.3, -R * 0.82, R * 0.36, -R * 0.15, 0, -R * 0.02);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-R * 0.12, -R * 0.2); g.quadraticCurveTo(-R * 0.2, -R * 0.6, -R * 0.1, -R * 0.95); g.stroke();
      g.restore();
    },

    bell(g, c, R, r) {
      const bellAt = (x, y, s, rot) => {
        g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
        const lg = g.createLinearGradient(0, 0, 0, R * 0.9);
        lg.addColorStop(0, c.f(0, 6, -16)); lg.addColorStop(1, c.f(4, -4, 8));
        g.fillStyle = lg; g.strokeStyle = c.f(0, 0, -24, 0.4); g.lineWidth = 1;
        g.beginPath(); g.moveTo(-R * 0.15, 0);
        g.bezierCurveTo(-R * 0.22, R * 0.3, -R * 0.3, R * 0.6, -R * 0.46, R * 0.82);
        const lobes = 5;
        for (let j = 0; j < lobes; j++) {
          const x0 = -R * 0.46 + (j / lobes) * R * 0.92, x1 = x0 + R * 0.92 / lobes;
          g.quadraticCurveTo((x0 + x1) / 2, R * 0.98, x1, R * 0.82);
        }
        g.bezierCurveTo(R * 0.3, R * 0.6, R * 0.22, R * 0.3, R * 0.15, 0);
        g.closePath(); g.fill(); g.stroke();
        g.fillStyle = c.f(0, 0, -30, 0.35); g.beginPath(); g.ellipse(0, R * 0.84, R * 0.36, R * 0.07, 0, 0, TAU); g.fill();
        g.restore();
      };
      g.strokeStyle = c.stem; g.lineWidth = R * 0.05; g.lineCap = 'round';
      const side = r.chance(0.5) ? 1 : -1;
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(side * R * 0.3, -R * 0.5, side * R * 0.62, -R * 0.08); g.stroke();
      g.beginPath(); g.moveTo(0, -R * 0.05); g.quadraticCurveTo(-side * R * 0.25, -R * 0.4, -side * R * 0.5, 0); g.stroke();
      bellAt(-side * R * 0.5, 0, 0.72, side * 0.15);
      bellAt(side * R * 0.62, -R * 0.08, 0.95, -side * 0.12);
      g.fillStyle = c.f(0, 0, -12); g.beginPath(); g.ellipse(0, -R * 0.12, R * 0.08, R * 0.13, 0, 0, TAU); g.fill();
    },

    spike(g, c, R, r) {
      const N = r.int(18, 26), Hs = R * 3, bi = c.bi;
      g.strokeStyle = c.stem; g.lineWidth = R * 0.06;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -Hs * 0.97); g.stroke();
      for (let k = 0; k < N; k++) {
        const t = k / (N - 1), y = -R * 0.15 - t * Hs * 0.92, wk = R * 0.34 * (1 - t * 0.72);
        const per = t > 0.85 ? 1 : r.int(2, 3);
        for (let q = 0; q < per; q++) {
          const x = per === 1 ? 0 : r.range(-wk, wk), br = R * (0.15 * (1 - t * 0.55)) * r.range(0.85, 1.15);
          g.fillStyle = bi && t < 0.5 ? c.f(bi, 0, -6 - t * 6) : c.f(0, 0, -14 + t * 22);
          g.beginPath(); g.ellipse(x, y + r.range(-2, 2), br, br * 0.8, 0, 0, TAU); g.fill();
        }
      }
    },

    globe(g, c, R, r) {
      const cy = -R * 0.72, gr = R * 0.6, N = 110;
      g.strokeStyle = c.stem; g.lineWidth = R * 0.05;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, cy); g.stroke();
      g.lineWidth = 0.6;
      for (let i = 0; i < N; i++) {
        const a = r.range(0, TAU), d = gr * Math.pow(r(), 0.3);
        const x = Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const lit = 10 - (y - cy) / gr * 10;
        g.strokeStyle = c.f(0, -10, lit, 0.35);
        g.beginPath(); g.moveTo(0, cy); g.lineTo(x, y); g.stroke();
        g.fillStyle = c.f(0, 0, lit - 4, 0.95);
        g.beginPath(); g.arc(x, y, R * r.range(0.045, 0.075), 0, TAU); g.fill();
      }
    },
  };

  const TYPES = {
    daisy: { size: 0.95, height: 1.0, w: 1.3, center: [[44, 92, 52], [25, 60, 30]] },
    cosmos: { size: 1.05, height: 1.15, w: 1.1, center: [[46, 95, 55]] },
    poppy: { size: 1.05, height: 0.95, w: 1.0, center: [[290, 25, 10]] },
    rose: { size: 0.85, height: 0.7, w: 0.7, center: [[0, 0, 0]] },
    stars: { size: 1.1, height: 0.6, w: 1.0, center: [[50, 95, 62], [55, 30, 92]] },
    cone: { size: 1.0, height: 1.1, w: 0.9, center: [[22, 70, 30], [30, 75, 38]] },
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
    const next = () => avoidGreen(pick());
    const pick = () => {
      if (R.chance(0.14)) return [R.range(30, 60), R.range(10, 30), R.range(92, 96)]; // white / cream
      if (R.chance(0.1)) return [R.range(42, 54), R.range(85, 95), R.range(55, 62)]; // sunny yellow
      switch (scheme) {
        case 'wild': return [R.range(0, 360), R.range(60, 90), R.range(52, 68)];
        case 'analog': return [base + R.range(-35, 35), R.range(55, 85), R.range(50, 72)];
        case 'pastel': return [R.range(0, 360), R.range(45, 75), R.range(74, 86)];
        case 'warm': return [R.range(-30, 55), R.range(65, 92), R.range(50, 66)];
        case 'cool': return [R.range(190, 300), R.range(45, 75), R.range(55, 75)];
        default: return [base + (R.chance(0.5) ? 0 : 180) + R.range(-18, 18), R.range(55, 85), R.range(52, 70)];
      }
    };
    return { scheme, next };
  }

  // ───────────────────────── canvas setup ─────────────────────────
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const hint = document.getElementById('hint');
  const hintText = document.getElementById('hint-text');
  let W = 0, H = 0, dpr = 1, S = null, seed = 0;

  function layerCanvas() {
    const c = document.createElement('canvas');
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, g };
  }

  // ───────────────────────── scene building ─────────────────────────
  function build() {
    const h = hashSeed(seed);
    const R = makeRand(h);                         // scene-level decisions (stable across resizes)
    const P = makeRand((h ^ 0x9e3779b9) >>> 0);    // placement
    const N = makeNoise(makeRand(hashSeed(h + 17)));
    const k = clamp(Math.sqrt(W * H) / 1100, 0.55, 1.6);

    const T = R.weighted(TIMES.map((t) => [t, t.w]));
    const light = hex(T.light), fog = hex(T.fog);
    const shade = (c, fogAmt = 0) => {
      const am = T.ambient;
      const lit = [0, 1, 2].map((i) => clamp(c[i] * (0.3 + 0.7 * light[i] / 255) * am + light[i] * 0.05 * am, 0, 255));
      return fogAmt ? mixc(lit, fog, fogAmt) : lit;
    };

    const horizonY = H * R.range(0.38, 0.5);
    const gap = H - horizonY;
    const grassHue = R.range(78, 130);
    const grassSat = R.range(32, 55);
    const windDir = R.chance(0.65) ? 1 : -1;
    const windBias = windDir * R.range(0.2, 0.45);

    const scene = { T, k, horizonY, windDir, windBias, N, light, fog, stars: [], clouds: [], layers: [], particles: [], t0: performance.now() };

    // Sky
    const sky = layerCanvas();
    {
      const g = sky.g;
      const lg = g.createLinearGradient(0, 0, 0, horizonY + gap * 0.25);
      for (const [p, col] of T.sky) lg.addColorStop(p, col);
      g.fillStyle = lg; g.fillRect(0, 0, W, H);
      const big = Math.max(W, H);
      if (T.sun) {
        const sx = W * R.range(0.18, 0.82), sy = horizonY - R.range(...T.sun.elev) * horizonY;
        const sr = big * T.sun.size, sc = hex(T.sun.color);
        scene.sun = { x: sx, y: sy };
        const glow = g.createRadialGradient(sx, sy, 0, sx, sy, big * 0.6);
        glow.addColorStop(0, css(sc, 0.6)); glow.addColorStop(0.07, css(light, 0.35));
        glow.addColorStop(0.3, css(light, 0.12)); glow.addColorStop(1, css(light, 0));
        g.fillStyle = glow; g.fillRect(0, 0, W, H);
        const disk = g.createRadialGradient(sx, sy, sr * 0.55, sx, sy, sr * 1.2);
        disk.addColorStop(0, css(sc, 1)); disk.addColorStop(1, css(sc, 0));
        g.fillStyle = disk; g.beginPath(); g.arc(sx, sy, sr * 1.2, 0, TAU); g.fill();
      } else if (T.moonChance && R.chance(T.moonChance)) {
        const mx = W * R.range(0.15, 0.85), my = horizonY * R.range(0.2, 0.55), mr = big * 0.014;
        scene.sun = { x: mx, y: my, moon: true };
        const glow = g.createRadialGradient(mx, my, 0, mx, my, big * 0.35);
        glow.addColorStop(0, 'rgba(220,230,255,0.35)'); glow.addColorStop(0.1, 'rgba(180,200,255,0.12)'); glow.addColorStop(1, 'rgba(180,200,255,0)');
        g.fillStyle = glow; g.fillRect(0, 0, W, H);
        g.fillStyle = '#f2f1e6'; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
        g.fillStyle = 'rgba(150,150,170,0.18)';
        for (let i = 0; i < 6; i++) {
          g.beginPath(); g.arc(mx + R.range(-0.5, 0.5) * mr, my + R.range(-0.5, 0.5) * mr, mr * R.range(0.12, 0.3), 0, TAU); g.fill();
        }
      }
      const nStars = Math.round(T.stars * 380 * (W * H) / 1.5e6);
      for (let i = 0; i < nStars; i++) {
        scene.stars.push({ x: P() * W, y: Math.pow(P(), 1.6) * horizonY * 0.95, r: P.range(0.4, 1.3), ph: P() * TAU, sp: P.range(0.5, 2.5) });
      }
    }
    scene.sky = sky;

    // Clouds
    {
      const n = R.int(...T.clouds), lit = hex(T.cloudLit), shd = hex(T.cloudShade);
      const night = T.name === 'night' || T.name === 'dusk';
      for (let i = 0; i < n; i++) {
        const cw = W * R.range(0.16, 0.38), ch = cw * 0.5;
        const cc = document.createElement('canvas');
        cc.width = Math.ceil(cw * dpr); cc.height = Math.ceil(ch * dpr);
        const g = cc.getContext('2d'); g.scale(dpr, dpr);
        const puffs = [];
        const np = R.int(14, 26);
        for (let j = 0; j < np; j++) {
          const u = R.range(0.1, 0.9), mid = 1 - Math.abs(u - 0.5) * 1.6;
          const pr = cw * R.range(0.07, 0.15) * (0.5 + mid * 0.6);
          const py = ch * 0.72 - R() * ch * 0.42 * mid;
          puffs.push([u * cw, py, pr]);
        }
        puffs.sort((a, b) => b[1] - a[1]);
        for (const [x, y, pr] of puffs) {
          const col = mixc(shd, lit, clamp((1 - y / ch) * 1.5 - 0.1, 0, 1));
          const gr = g.createRadialGradient(x, y, 0, x, y, pr);
          gr.addColorStop(0, css(col, 0.95)); gr.addColorStop(0.6, css(col, 0.6)); gr.addColorStop(1, css(col, 0));
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, pr, 0, TAU); g.fill();
        }
        scene.clouds.push({
          c: cc, w: cw, h: ch * R.range(0.35, 0.75), x: R.range(-cw, W),
          y: horizonY * R.range(0.04, 0.6), v: R.range(2.5, 8) * windDir, a: night ? R.range(0.35, 0.6) : R.range(0.65, 0.95),
        });
      }
    }

    // Ridges
    const STEP = 4, cols = Math.ceil(W / STEP) + 2;
    const makeRidge = (base, A, amp, freq, tilt, cx) => {
      const ys = new Float32Array(cols), off = R.range(0, 500);
      for (let i = 0; i < cols; i++) {
        const x = i * STEP, u = (x - cx) / (W * 0.62);
        ys[i] = base - A * Math.min(u * u, 1.4) + tilt * u - amp * (N.fbm1(x / W * freq + off, 5) - 0.5) * 2.2;
      }
      return ys;
    };
    const ridgeAt = (ys, x) => {
      const f = clamp(x / STEP, 0, cols - 1.001), i = Math.floor(f);
      return lerp(ys[i], ys[i + 1], f - i);
    };
    const pathRidge = (g, ys) => {
      g.beginPath(); g.moveTo(-2, H + 2);
      for (let i = 0; i < cols; i++) g.lineTo(i * STEP, ys[i]);
      g.lineTo(W + 2, H + 2); g.closePath();
    };
    const minOf = (ys) => { let m = Infinity; for (const v of ys) m = Math.min(m, v); return m; };
    const maxOf = (ys) => { let m = -Infinity; for (const v of ys) m = Math.max(m, v); return m; };

    const LAYERS = [
      { base: 0.07, A: 0.2, amp: 0.09, freq: 3.2, fog: 0.5, light: 4 },
      { base: 0.24, A: 0.17, amp: 0.08, freq: 2.4, fog: 0.22, light: 2 },
      { base: 0.44, A: 0.14, amp: 0.065, freq: 1.8, fog: 0.1, light: 0 },
      { base: 0.66, A: 0.12, amp: 0.05, freq: 1.3, fog: 0.0, light: -3 },
    ];
    const ridges = LAYERS.map((L, i) => makeRidge(
      horizonY + gap * L.base, gap * L.A * R.range(0.6, 1.3), gap * L.amp,
      L.freq * R.range(0.8, 1.3), R.range(-1, 1) * gap * 0.12, W * (0.5 + R.range(-0.28, 0.28)) + i * 0,
    ));

    // Species
    const pal = makePalette(R);
    const typeNames = Object.keys(TYPES);
    const nSpecies = R.int(4, 7);
    const species = [];
    for (let i = 0; i < nSpecies; i++) {
      const type = R.weighted(typeNames.map((t) => [t, TYPES[t].w]));
      const [h, s, l] = pal.next();
      const ctr = R.pick(TYPES[type].center);
      species.push({
        type, h, s, l, center: (type === 'daisy' && h > 35 && h < 65 && s > 60) ? [25, 60, 30] : ctr,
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
    const makeSprite = (sp, fogAmt, spx, rnd) => {
      const b = BOXES[sp.type];
      const c = document.createElement('canvas');
      c.width = Math.ceil((b[2] - b[0]) * DR * spx); c.height = Math.ceil((b[3] - b[1]) * DR * spx);
      const g = c.getContext('2d');
      g.setTransform(spx, 0, 0, spx, -b[0] * DR * spx, -b[1] * DR * spx);
      const jit = [rnd.range(-7, 7), rnd.range(-6, 6), rnd.range(-5, 5)];
      PAINT[sp.type](g, colorsFor(sp, fogAmt, jit), DR, rnd);
      return { c, ax: -b[0] * DR, ay: -b[1] * DR, spx };
    };

    // Ground colours
    const groundCol = (i, dl = 0, dh = 0) => shade(hsl(grassHue + dh + i * 3, grassSat + i * 4, 36 - i * 2 + dl), LAYERS[i].fog);

    // Static far canvas: mountains + far hills + mist
    const far = layerCanvas();
    {
      const g = far.g;
      if (R.chance(0.8)) {
        const ranges = R.int(1, 2);
        for (let m = 0; m < ranges; m++) {
          const peakH = H * R.range(0.08, 0.2) * (m === 0 ? 1 : 0.7), freq = R.range(2, 4.5), off = R.range(0, 999);
          const ys = new Float32Array(cols);
          for (let i = 0; i < cols; i++) {
            const n = N.fbm1(i * STEP / W * freq + off, 6), v = clamp((n - 0.28) / 0.45, 0, 1);
            ys[i] = horizonY + gap * 0.04 - peakH * (0.12 + 0.88 * Math.pow(v, 1.3));
          }
          const mBase = shade(hsl(R.range(200, 245), R.range(10, 25), R.range(28, 40)));
          const col = mixc(mBase, fog, m === 0 && ranges === 2 ? 0.66 : 0.48);
          const lg = g.createLinearGradient(0, minOf(ys), 0, horizonY + gap * 0.05);
          lg.addColorStop(0, css(col)); lg.addColorStop(1, css(mixc(col, fog, 0.55)));
          g.fillStyle = lg; pathRidge(g, ys); g.fill();
        }
      }
      const mist = g.createLinearGradient(0, horizonY - gap * 0.2, 0, horizonY + gap * 0.15);
      mist.addColorStop(0, css(fog, 0)); mist.addColorStop(0.7, css(fog, 0.5)); mist.addColorStop(1, css(fog, 0.3));
      g.fillStyle = mist; g.fillRect(0, horizonY - gap * 0.2, W, gap * 0.4);
    }

    const paintGround = (g, i) => {
      const ys = ridges[i], top = minOf(ys);
      const lg = g.createLinearGradient(0, top, 0, H);
      lg.addColorStop(0, css(groundCol(i, 8 + LAYERS[i].light, -6)));
      lg.addColorStop(1, css(groundCol(i, -10, 6)));
      g.fillStyle = lg; pathRidge(g, ys); g.fill();
      g.save(); pathRidge(g, ys); g.clip();
      // soft mottling
      for (let b = 0; b < 50; b++) {
        const x = P() * W, y = lerp(ridgeAt(ys, x), H, P() * 0.8), rx = P.range(40, 180) * k;
        g.fillStyle = css(groundCol(i, P.range(-12, 10), P.range(-10, 10)), 0.12);
        g.beginPath(); g.ellipse(x, y, rx, rx * 0.22, 0, 0, TAU); g.fill();
      }
      // static grass texture
      const tuftShades = [0, 1, 2, 3, 4].map(() => css(groundCol(i, P.range(-12, 10), P.range(-12, 12)), 0.7));
      const lower = i < 3 ? ridges[i + 1] : null;
      const nT = Math.min(7000, (W * gap * 0.4) / (40 / (i + 1)));
      g.lineWidth = 0.7 + i * 0.25;
      for (const sh of tuftShades) {
        g.strokeStyle = sh; g.beginPath();
        for (let q = 0; q < nT / 5; q++) {
          const x = P() * W, ry = ridgeAt(ys, x), lo = lower ? ridgeAt(lower, x) + 4 : H;
          if (lo <= ry) continue;
          const y = lerp(ry, lo, P()), len = (1.5 + (y - top) / gap * 6) * k * (0.6 + i * 0.4);
          g.moveTo(x, y); g.lineTo(x + P.range(-0.4, 0.4) * len, y - len);
        }
        g.stroke();
      }
      // ridge rim light
      g.restore();
      g.strokeStyle = css(light, 0.22 * T.rim); g.lineWidth = 1.4;
      g.beginPath(); for (let c = 0; c < cols; c++) g.lineTo(c * STEP, ys[c] + 0.5); g.stroke();
    };

    const flowerHaze = (g, i, count, rMin, rMax) => {
      const ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null;
      const hazeCols = species.map((sp) => css(shade(hsl(sp.h, sp.s, sp.l), LAYERS[i].fog)));
      for (let q = 0; q < count; q++) {
        const x = P() * W, ry = ridgeAt(ys, x), lo = lower ? ridgeAt(lower, x) + 3 : H;
        if (lo <= ry) continue;
        const y = lerp(ry + 1, lo, P());
        const d = N.fbm2(x * 0.004 / k + 50, y * 0.015 / k, 2);
        if (P() > smooth(0.35, 0.65, d) * 0.9 + 0.05) continue;
        g.fillStyle = hazeCols[pickSpecies(x, y)];
        g.beginPath(); g.arc(x, y, P.range(rMin, rMax) * k, 0, TAU); g.fill();
      }
    };

    paintGround(far.g, 0);
    flowerHaze(far.g, 0, 4000 * (W * H) / 1.5e6, 0.5, 1.1);
    {
      const g = far.g, r1 = ridges[1], m1 = minOf(r1), M1 = maxOf(r1);
      const mist = g.createLinearGradient(0, m1 - gap * 0.12, 0, M1);
      mist.addColorStop(0, css(fog, 0)); mist.addColorStop(1, css(fog, 0.35));
      g.fillStyle = mist; g.fillRect(0, m1 - gap * 0.12, W, M1 - m1 + gap * 0.12);
    }
    scene.far = far;

    // Dynamic meadow layers
    const LCFG = [
      null,
      { rMin: 1.4, rMax: 3.0, hMin: 4, hMax: 11, density: 1 / 110, max: 2400, stemW: 0.7, spx: 0.35, variants: 2,
        grass: { density: 1 / 70, max: 3000, h: [3, 7], w: 0.6, flex: [0.1, 0.18] } },
      { rMin: 3.2, rMax: 8, hMin: 12, hMax: 34, density: 1 / 330, max: 1200, stemW: 1.1, spx: 0.7, variants: 3,
        grass: { density: 1 / 120, max: 3000, h: [6, 16], w: 1.0, flex: [0.1, 0.2] } },
      { rMin: 8, rMax: 28, hMin: 34, hMax: 130, density: 1 / 1000, max: 520, stemW: 2, spx: 1.35, variants: 4, leaves: true,
        grass: { density: 1 / 150, max: 3200, h: [14, 52], w: 1.6, flex: [0.1, 0.22] } },
    ];

    for (let i = 1; i <= 3; i++) {
      const cfg = LCFG[i], ys = ridges[i], lower = i < 3 ? ridges[i + 1] : null;
      const layer = layerCanvas();
      paintGround(layer.g, i);
      if (i === 1) flowerHaze(layer.g, 1, 2500 * (W * H) / 1.5e6, 0.6, 1.3);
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

      const stemCol = css(shade(hsl(grassHue + 6, grassSat + 6, 26), LAYERS[i].fog));
      const leafCol = css(shade(hsl(grassHue, grassSat + 8, 32), LAYERS[i].fog));

      const flowers = [];
      const target = Math.min(cfg.max, area * cfg.density);
      for (let a = 0; a < target * 4 && flowers.length < target; a++) {
        const x = P() * W, ry = ridgeAt(ys, x), l2 = lo(x), band = l2 - ry;
        if (band <= 0 || P() > band / maxBand) continue;
        const y = ry + 1 + P() * (band - 1);
        const d = N.fbm2(x * 0.004 / k + 50, y * 0.015 / k, 3);
        if (P() > smooth(0.3, 0.62, d) * 0.88 + 0.08) continue;
        const si = pickSpecies(x, y), sp = species[si];
        const t = clamp((y - top) / (bottom - top), 0, 1);
        const f = {
          x, y,
          h: lerp(cfg.hMin, cfg.hMax, t) * k * sp.heightMul * P.range(0.7, 1.3),
          r: lerp(cfg.rMin, cfg.rMax, t) * k * sp.sizeMul * P.range(0.8, 1.2),
          sp: sprites[si][P.int(0, cfg.variants - 1)],
          flex: P.range(0.07, 0.13), phase: P() * TAU, freq: P.range(1.2, 2.4),
          tilt: sp.type === 'spike' || sp.type === 'globe' ? P.range(-0.08, 0.08) : P.range(-0.3, 0.3),
        };
        if (cfg.leaves) {
          f.leaves = [];
          const nl = P.int(1, 2);
          for (let q = 0; q < nl; q++) f.leaves.push({ t: P.range(0.2, 0.55), side: q % 2 ? -1 : 1, len: f.h * P.range(0.15, 0.26), a: P.range(0.5, 0.9) });
        }
        flowers.push(f);
      }
      flowers.sort((a, b) => a.y - b.y);

      // grass blades
      const gc = cfg.grass;
      const gShades = [0, 1, 2, 3].map((q) => css(groundCol(i, -4 + q * 4, P.range(-10, 10))));
      const blades = gShades.map(() => []);
      const front = gShades.map(() => []);
      const nG = Math.min(gc.max, area * gc.density);
      for (let a = 0; a < nG; a++) {
        const x = P() * W, ry = ridgeAt(ys, x), l2 = lo(x);
        if (l2 <= ry) continue;
        const y = ry + P() * (l2 - ry);
        const t = clamp((y - top) / (bottom - top), 0, 1);
        const b = {
          x, y, h: lerp(gc.h[0], gc.h[1], t) * k * P.range(0.6, 1.3), w: gc.w * k * (0.6 + t * 0.8),
          lean: P.range(-0.25, 0.25), flex: P.range(...gc.flex),
        };
        const bucket = P.int(0, 3);
        (i === 3 && t > 0.55 && P.chance(0.2) ? front : blades)[bucket].push(b);
      }

      scene.layers.push({ i, canvas: layer, flowers, blades, front, gShades, stemCol, leafCol, stemW: cfg.stemW * k, detailed: !!cfg.leaves });
    }

    // Particles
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
    if (kinds.includes('fireflies')) {
      const n = Math.round(R.range(30, 70) * (W * H) / 1.5e6);
      for (let i = 0; i < n; i++) scene.particles.push({ kind: 'firefly', x: P() * W, y: lerp(horizonY + gap * 0.2, H, P()), ph: P() * TAU, sp: P.range(0.6, 1.6), ox: P() * 100, oy: P() * 100, s: P.range(0.6, 1.3) * k });
      const fc = document.createElement('canvas'); fc.width = fc.height = 64;
      const fg = fc.getContext('2d'), gr = fg.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,252,200,1)'); gr.addColorStop(0.12, 'rgba(230,255,150,0.8)'); gr.addColorStop(0.4, 'rgba(190,255,120,0.18)'); gr.addColorStop(1, 'rgba(190,255,120,0)');
      fg.fillStyle = gr; fg.fillRect(0, 0, 64, 64);
      scene.fireflySprite = fc;
    }

    // Overlay: sun bloom + vignette
    const over = layerCanvas();
    {
      const g = over.g;
      if (scene.sun && !scene.sun.moon) {
        const b = g.createRadialGradient(scene.sun.x, scene.sun.y, 0, scene.sun.x, scene.sun.y, Math.max(W, H) * 0.7);
        b.addColorStop(0, css(light, 0.22)); b.addColorStop(1, css(light, 0));
        g.fillStyle = b; g.fillRect(0, 0, W, H);
      }
      const vig = T.name === 'night' ? 0.55 : T.name === 'dusk' ? 0.45 : 0.3;
      const v = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.max(W, H) * 0.85);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${vig})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
    scene.over = over;

    scene.windCol = new Float32Array(Math.ceil(W / 8) + 2);
    scene.fadeCol = T.sky[0][1];
    scene.label = `${T.name} · ${species.map((s) => s.type).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`;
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

  function drawGrass(list, shades, t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let q = 0; q < shades.length; q++) {
      const arr = list[q];
      if (!arr.length) continue;
      ctx.fillStyle = shades[q];
      ctx.beginPath();
      for (const b of arr) {
        const s = b.lean + windAt(b.x) * b.flex;
        const tx = b.x + s * b.h, ty = b.y - b.h * (1 - 0.3 * s * s);
        const cx = b.x + s * b.h * 0.3, cy = b.y - b.h * 0.6;
        ctx.moveTo(b.x - b.w, b.y);
        ctx.quadraticCurveTo(cx, cy, tx, ty);
        ctx.quadraticCurveTo(cx + b.w * 0.6, cy, b.x + b.w, b.y);
      }
      ctx.fill();
    }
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
    for (const f of fl) {
      const s = swayOf(f, t);
      const tx = f.x + s * f.h, ty = f.y - f.h * (1 - 0.5 * s * s);
      const cx = f.x + s * f.h * 0.25, cy = f.y - f.h * 0.55;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = L.stemCol; ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, f.r * 0.11);
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
      if (f.leaves) {
        ctx.fillStyle = L.leafCol;
        for (const lf of f.leaves) {
          const u = lf.t, iu = 1 - u;
          const px = iu * iu * f.x + 2 * iu * u * cx + u * u * tx;
          const py = iu * iu * f.y + 2 * iu * u * cy + u * u * ty;
          const dx = 2 * iu * (cx - f.x) + 2 * u * (tx - cx), dy = 2 * iu * (cy - f.y) + 2 * u * (ty - cy);
          const ang = Math.atan2(dy, dx) + lf.side * lf.a + s * 0.6;
          const co = Math.cos(ang) * dpr, si = Math.sin(ang) * dpr;
          ctx.setTransform(co, si, -si, co, px * dpr, py * dpr);
          const len = lf.len, w = len * 0.22 * lf.side;
          ctx.beginPath(); ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(len * 0.45, -w, len, w * 0.4);
          ctx.quadraticCurveTo(len * 0.5, w * 0.8, 0, 0);
          ctx.fill();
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
        ctx.fillStyle = css(mixc(warm, [255, 255, 255], 0.5), 0.35 + 0.35 * Math.sin(t * 1.5 + p.ph) ** 2);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      } else if (p.kind === 'petal') {
        p.x += (w * 28 + S.windDir * 12) * dt * k; p.y += (10 + Math.sin(t + p.ph) * 8) * dt * k; p.rot += p.vr * dt;
        if (p.x > W + 20 || p.x < -20 || p.y > H + 20) { p.x = S.windDir > 0 ? -15 : W + 15; p.y = Math.random() * H * 0.6; }
        const c = Math.cos(p.rot), s = Math.sin(p.rot) * Math.cos(t * 2 + p.ph);
        ctx.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, p.x * dpr, p.y * dpr);
        ctx.fillStyle = p.col; ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, TAU); ctx.fill();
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
        ctx.globalAlpha = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(t * st.sp + st.ph));
        ctx.fillRect(st.x, st.y, st.r, st.r);
      }
      ctx.globalAlpha = 1;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const cl of S.clouds) {
      cl.x += cl.v * dt;
      if (cl.v > 0 && cl.x > W + 20) cl.x = -cl.w - 20;
      if (cl.v < 0 && cl.x < -cl.w - 20) cl.x = W + 20;
      ctx.globalAlpha = cl.a;
      ctx.drawImage(cl.c, cl.x * dpr, cl.y * dpr, cl.w * dpr, cl.h * dpr);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(S.far.c, 0, 0);

    for (const L of S.layers) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(L.canvas.c, 0, 0);
      drawGrass(L.blades, L.gShades, t);
      drawLayerFlowers(L, t);
      drawGrass(L.front, L.gShades, t);
    }

    drawParticles(t, dt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(S.over.c, 0, 0);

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
    hintText.textContent = `${S.label} · click for a new valley · S to save · seed ${seed}`;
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
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); newValley(); }
    else if (e.key === 's' || e.key === 'S') save();
  });
  window.addEventListener('mousemove', () => { if (!hint.classList.contains('show')) showHint(2000); });
})();

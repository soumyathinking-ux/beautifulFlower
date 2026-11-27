// Flower artwork: the petal painters from the 2D version, rendered into textures for the 3D flower heads.
import { TAU, hsl } from './noise.js';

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
  tulip: { size: 1.05, height: 0.8, w: 0.9, center: [[0, 0, 0]] },
  bell: { size: 1.05, height: 0.9, w: 0.9, center: [[0, 0, 0]] },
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
      case 'wild': return [R.range(0, 360), R.range(45, 75), R.range(50, 66)];
      case 'analog': return [base + R.range(-35, 35), R.range(42, 72), R.range(50, 70)];
      case 'pastel': return [R.range(0, 360), R.range(32, 58), R.range(72, 84)];
      case 'warm': return [R.range(-30, 55), R.range(52, 80), R.range(48, 64)];
      case 'cool': return [R.range(190, 300), R.range(34, 62), R.range(52, 72)];
      default: return [base + (R.chance(0.5) ? 0 : 180) + R.range(-18, 18), R.range(42, 72), R.range(50, 68)];
    }
  };
  return { scheme, next: () => avoidGreen(pick()) };
}


export { BOXES, PAINT, TYPES, makePalette };

const DR = 48;
const cssHsl = (h, s, l, a = 1) => {
  const c = hsl(h, s, l);
  return `rgba(${(c[0] * 255) | 0},${(c[1] * 255) | 0},${(c[2] * 255) | 0},${a})`;
};

// A 2x2 atlas of four painted variants of one species. Colours are unlit: the 3D shader does the lighting.
export function makeFlowerAtlas(sp, rand, grassHue) {
  const b = BOXES[sp.type], spx = 2.4;
  const cw = Math.ceil((b[2] - b[0]) * DR * spx), ch = Math.ceil((b[3] - b[1]) * DR * spx);
  const c = document.createElement('canvas');
  c.width = cw * 2; c.height = ch * 2;
  const g = c.getContext('2d');
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * cw, oy = Math.floor(v / 2) * ch;
    const h = sp.h + rand.range(-7, 7), s = sp.s + rand.range(-6, 6), l = sp.l + rand.range(-5, 5);
    const [chh, cs, cl] = sp.center;
    const col = {
      f: (dh, ds, dl, a = 1) => cssHsl(h + dh, s + ds, l + dl, a),
      cf: (dl, a = 1) => cssHsl(chh, cs, cl + dl, a),
      stem: cssHsl(grassHue + 5, 40, 28),
      bi: sp.bi,
    };
    g.save();
    g.beginPath(); g.rect(ox, oy, cw, ch); g.clip();
    g.setTransform(spx, 0, 0, spx, ox - b[0] * DR * spx, oy - b[1] * DR * spx);
    PAINT[sp.type](g, col, DR, rand);
    g.restore();
  }
  return {
    canvas: c,
    // flower size in "radius" units, and where the stem attaches (0..1 of the cell, y down)
    w: (b[2] - b[0]), h: (b[3] - b[1]),
    ax: -b[0] / (b[2] - b[0]), ay: -b[1] / (b[3] - b[1]),
    radial: !['tulip', 'bell', 'spike', 'globe'].includes(sp.type),
  };
}

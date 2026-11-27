// Nature sounds, synthesised live with the Web Audio API.

// ───────────────────────── sound ─────────────────────────
// Everything is synthesised live: filtered noise for wind, water and rain; little sweeps for birdsong;
// a gated tone for crickets / cicadas; soft low tones for an owl.
export const Sound = (() => {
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


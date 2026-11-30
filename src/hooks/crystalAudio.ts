/**
 * Web Audio primitives for the crystal and the chrome. Deliberately free
 * of three.js / R3F imports: the header and sound toggle use these on
 * every page, and importing them must not pull the 3D bundle along.
 */

let _ctx: AudioContext | null = null;
function getCtx(): AudioContext {
  if (!_ctx) _ctx = new AudioContext();
  return _ctx;
}

/**
 * The master bus: the DREAM pad and THE VOID's sounds go through it to the
 * speakers (one place to tap; window.__audioOut is the recordings' hook).
 */
let _out: GainNode | null = null;
export function getOut(): GainNode {
  const ctx = getCtx();
  if (!_out || _out.context !== ctx) {
    _out = ctx.createGain();
    _out.connect(ctx.destination);
    (window as unknown as { __audioOut?: GainNode }).__audioOut = _out;
  }
  return _out;
}

export function initAudioContext() {
  const ctx = getCtx();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

export function playTick() {
  const ctx = getCtx();
  if (ctx.state === "suspended") ctx.resume();
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = 1800;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.04, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.05);
}

export function playCrack() {
  const ctx = getCtx();
  if (ctx.state === "suspended") ctx.resume();
  const now = ctx.currentTime;

  const bufLen = ctx.sampleRate * 0.12;
  const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufLen; i++) {
    const env = Math.exp(-i / (bufLen * 0.15));
    data[i] = (Math.random() * 2 - 1) * env;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 2000;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.25, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

  src.connect(hp).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.12);

  // Tinkle: short sine bursts at high frequencies
  for (let t = 0; t < 3; t++) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 3000 + Math.random() * 4000;
    const g = ctx.createGain();
    const onset = now + t * 0.03;
    g.gain.setValueAtTime(0.08, onset);
    g.gain.exponentialRampToValueAtTime(0.001, onset + 0.06);
    osc.connect(g).connect(ctx.destination);
    osc.start(onset);
    osc.stop(onset + 0.06);
  }
}

export function playReassemble() {
  const ctx = getCtx();
  if (ctx.state === "suspended") ctx.resume();
  const now = ctx.currentTime;

  // Chime: ascending sine tones
  const freqs = [880, 1100, 1320, 1760];
  for (let i = 0; i < freqs.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freqs[i];
    const g = ctx.createGain();
    const onset = now + i * 0.06;
    g.gain.setValueAtTime(0, onset);
    g.gain.linearRampToValueAtTime(0.12, onset + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, onset + 0.25);
    osc.connect(g).connect(ctx.destination);
    osc.start(onset);
    osc.stop(onset + 0.25);
  }

  // Soft noise tail
  const bufLen = ctx.sampleRate * 0.15;
  const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufLen; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.3));
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.06, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
  src.connect(lp).connect(g).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.15);
}

/* ── ARCHIVE: the dream pad's filter opens with flight speed ── */

/** 0..1: how far the dream pad's filter opens (the Archive sets it by speed). */
let _padOpen = 0;
export function setPadOpen(v: number) {
  _padOpen = Math.max(0, Math.min(1, v));
}
export function getPadOpen(): number {
  return _padOpen;
}

/** 0..3: harmonics the dream pad has gained (one per project freed: THE VOID sets it). */
let _padHarmonics = 0;
export function setPadHarmonics(n: number) {
  _padHarmonics = Math.max(0, Math.min(3, Math.round(n)));
}
export function getPadHarmonics(): number {
  return _padHarmonics;
}

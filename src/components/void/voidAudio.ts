/**
 * THE VOID's sounds. Every one is behind the Sound toggle (useSoundStore)
 * and silent otherwise; none touch the AudioContext while sound is off.
 * They go through crystalAudio's context and master bus (getOut), the same
 * graph as the DREAM pad, and their pitches sit on the pad's A (A2 + E3),
 * so chimes and pad agree.
 */
import { getOut, initAudioContext } from "@/hooks/crystalAudio";
import { useSoundStore } from "@/store/useSoundStore";
import type { SfxName } from "./engine";

const on = () => useSoundStore.getState().enabled;

function ctxOrNull(): AudioContext | null {
  if (!on()) return null;
  try {
    return initAudioContext();
  } catch {
    return null;
  }
}

/** A tone with a fast attack and an exponential tail, optionally gliding to `to` Hz. */
function tone(
  ctx: AudioContext, dest: AudioNode, type: OscillatorType, freq: number, at: number, peak: number, decay: number,
  { attack = 0.005, to = 0 }: { attack?: number; to?: number } = {},
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + decay);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  osc.connect(g).connect(dest);
  osc.start(at);
  osc.stop(at + decay + 0.05);
}

/** Decaying white noise (shape: the tail as a share of its length). */
let _noise: { ctx: AudioContext; buf: AudioBuffer } | null = null;
function noise(ctx: AudioContext, dest: AudioNode, at: number, seconds: number, peak: number, filter: BiquadFilterType, freq: number, sweepTo = 0) {
  if (!_noise || _noise.ctx !== ctx) {
    const n = ctx.sampleRate;
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    _noise = { ctx, buf };
  }
  const src = ctx.createBufferSource();
  src.buffer = _noise.buf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, at);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + seconds);
  f.Q.value = filter === "bandpass" ? 1.4 : 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  src.connect(f).connect(g).connect(dest);
  src.start(at, Math.random() * 0.5);
  src.stop(at + seconds + 0.02);
}

/** The void's echo: a short feedback delay on the master bus, for the long sounds. */
let _space: { ctx: AudioContext; input: GainNode } | null = null;
function space(ctx: AudioContext): GainNode {
  if (_space && _space.ctx === ctx) return _space.input;
  const out = getOut();
  const input = ctx.createGain();
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.27;
  const fb = ctx.createGain();
  fb.gain.value = 0.38;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2200;
  const wet = ctx.createGain();
  wet.gain.value = 0.45;
  input.connect(out);
  input.connect(delay);
  delay.connect(lp).connect(fb).connect(delay);
  lp.connect(wet).connect(out);
  _space = { ctx, input };
  return input;
}

/* Pitches on the pad's A: A2 110 ... */
const A3 = 220, E4 = 329.6, A4 = 440, Cs5 = 554.4, E5 = 659.3, A5 = 880, Cs6 = 1108.7, E6 = 1318.5;
const jitter = (f: number, k = 0.04) => f * (1 + (Math.random() * 2 - 1) * k);

const PLAY: Record<SfxName, (ctx: AudioContext, t: number, n: number) => void> = {
  // A breath of air through a narrowing band
  dash(ctx, t) {
    noise(ctx, getOut(), t, 0.13, 0.11, "bandpass", 500, 2600);
  },
  // A dull knock, dropping: the burst lands but does not break it
  hit(ctx, t) {
    tone(ctx, getOut(), "triangle", jitter(330), t, 0.13, 0.07, { to: 160 });
    noise(ctx, getOut(), t, 0.03, 0.06, "highpass", 3000);
  },
  // Glass: a bright crack, a low thump under it, two tinkles (more for a chain)
  kill(ctx, t, n) {
    noise(ctx, getOut(), t, 0.09, 0.12, "highpass", 2600);
    tone(ctx, getOut(), "sine", 120, t, 0.13, 0.09, { to: 55 });
    const tinkles = Math.min(2 + n, 5);
    for (let i = 0; i < tinkles; i++) tone(ctx, getOut(), "sine", jitter(i % 2 ? E6 : A5, 0.06), t + 0.015 + i * 0.025, 0.045, 0.08);
  },
  // A low saw falling through a closing filter: the gem took a hit
  hurt(ctx, t) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(300, t + 0.22);
    lp.connect(getOut());
    tone(ctx, lp, "sawtooth", 196, t, 0.12, 0.24, { to: 70 });
    noise(ctx, getOut(), t, 0.1, 0.07, "lowpass", 900);
  },
  // A rising arpeggio: something given
  boon(ctx, t) {
    const sp = space(ctx);
    [A4, Cs5, E5, A5].forEach((f, i) => tone(ctx, sp, "triangle", f, t + i * 0.055, 0.07, 0.45));
  },
  // A seal hit: two inharmonic partials, metal more than glass
  crack(ctx, t) {
    tone(ctx, space(ctx), "sine", 660, t, 0.09, 0.32);
    tone(ctx, getOut(), "sine", 993, t, 0.06, 0.18);
    noise(ctx, getOut(), t, 0.06, 0.1, "highpass", 2000);
    tone(ctx, getOut(), "sine", 110, t, 0.12, 0.12, { to: 60 });
  },
  // The seal breaks and its project is freed: a long chime and a shimmer
  freed(ctx, t) {
    const sp = space(ctx);
    [A4, E5, A5, Cs6, E6].forEach((f, i) => tone(ctx, sp, "sine", f, t + i * 0.07, 0.075, 1.3, { attack: 0.01 }));
    tone(ctx, sp, "triangle", A3, t, 0.09, 1.6, { attack: 0.03 });
    noise(ctx, getOut(), t, 0.5, 0.04, "highpass", 5000);
  },
  // The wave is down (the seal rises): a fifth, rising
  cleared(ctx, t) {
    const sp = space(ctx);
    tone(ctx, sp, "sine", E4, t, 0.07, 0.6, { attack: 0.02 });
    tone(ctx, sp, "sine", A4, t + 0.12, 0.07, 0.8, { attack: 0.02 });
  },
  // Falling, darker each step, into a low wash
  death(ctx, t) {
    const sp = space(ctx);
    [A4, E4, A3].forEach((f, i) => tone(ctx, sp, "triangle", f, t + i * 0.16, 0.08, 0.6));
    noise(ctx, getOut(), t, 0.7, 0.07, "lowpass", 700, 120);
  },
};

/** Plays a game sound `n` times over (a chain of kills in one frame plays once, a little fuller). */
export function playSfx(name: SfxName, n = 1): void {
  const ctx = ctxOrNull();
  if (!ctx) return;
  PLAY[name](ctx, ctx.currentTime + 0.005, n);
  // Test hook (verify/void-audio, shot/void-sound): what was played
  const hook = window as unknown as { __sfx?: Partial<Record<SfxName, number>> };
  hook.__sfx ??= {};
  hook.__sfx[name] = (hook.__sfx[name] ?? 0) + 1;
}

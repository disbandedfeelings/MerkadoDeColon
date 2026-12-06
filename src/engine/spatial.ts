// Street sounds placed in 3D: grill sizzle, wok hiss, vendor calls, a videoke bar, jeepney
// horns and rain, each a small synth voice behind a PannerNode. A pool of up to 12 voices
// follows the nearest emitters of each kind (re-picked twice a second), so the sizzle pans
// left and right as you walk past or turn the camera. All synthesized: no audio files.
import type { AudioEngine } from './audio';

export type EmitterKind = 'sizzle' | 'hiss' | 'call' | 'videoke' | 'horn';

export interface SoundEmitter {
  /** Stable id, so a voice keeps following the same source. */
  id: string;
  kind: EmitterKind;
  x: number;
  y: number;
  /** Height (m). */
  h: number;
  gain: number;
}

export const MAX_VOICES = 12;
/** Voices per kind (nearest emitters win). */
export const VOICE_CAPS: Record<EmitterKind, number> = { sizzle: 3, hiss: 2, call: 4, videoke: 1, horn: 2 };
/** Beyond this distance (m) an emitter is silent and gets no voice. */
export const HEAR_RANGE = 26;

/** The emitters that get a voice: nearest first, at most `caps[kind]` per kind, `max` in all. */
export function pickVoices(emitters: readonly SoundEmitter[], lx: number, ly: number, caps = VOICE_CAPS, max = MAX_VOICES): SoundEmitter[] {
  const near = emitters
    .map((e) => ({ e, d: Math.hypot(e.x - lx, e.y - ly) }))
    .filter((x) => x.d <= HEAR_RANGE)
    .sort((a, b) => a.d - b.d || (a.e.id < b.e.id ? -1 : 1));
  const used: Partial<Record<EmitterKind, number>> = {};
  const out: SoundEmitter[] = [];
  for (const { e } of near) {
    if (out.length >= max) break;
    const n = used[e.kind] ?? 0;
    if (n >= caps[e.kind]) continue;
    used[e.kind] = n + 1;
    out.push(e);
  }
  return out;
}

interface Voice {
  kind: EmitterKind;
  id: string | null;
  panner: PannerNode;
  out: GainNode;
  /** Kind-specific level (the emitter's gain times the voice's own mix). */
  level: number;
  nextEvent: number;
  stop: () => void;
}

const MIX: Record<EmitterKind, number> = { sizzle: 0.09, hiss: 0.05, call: 0.16, videoke: 0.07, horn: 0.12 };

export class SpatialAudio {
  private voices: Voice[] = [];
  private repick = 0;
  private emitters: readonly SoundEmitter[] = [];
  private rain: { gain: GainNode; stop: () => void } | null = null;
  private rainLevel = 0;
  private lx = 0;
  private ly = 0;

  constructor(private engine: AudioEngine) {}

  private get ctx(): AudioContext | null {
    return this.engine.ctx;
  }

  /** Where you hear from: map (x, y), facing yaw (0 = north / -y). */
  listener(x: number, y: number, yaw: number, h = 1.6): void {
    const ctx = this.ctx;
    this.lx = x;
    this.ly = y;
    if (!ctx) return;
    const L = ctx.listener;
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    if (L.positionX) {
      const t = ctx.currentTime;
      L.positionX.setTargetAtTime(x, t, 0.05);
      L.positionY.setTargetAtTime(h, t, 0.05);
      L.positionZ.setTargetAtTime(y, t, 0.05);
      L.forwardX.setTargetAtTime(fx, t, 0.05);
      L.forwardY.setTargetAtTime(0, t, 0.05);
      L.forwardZ.setTargetAtTime(fz, t, 0.05);
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      L.setPosition(x, h, y);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  setEmitters(list: readonly SoundEmitter[]): void {
    this.emitters = list;
  }

  /** 0 dry .. 1 downpour: a non-positional rain bed on the street bus. */
  setRain(level: number): void {
    this.rainLevel = level;
    const ctx = this.ctx;
    if (!ctx) return;
    if (level > 0.01 && !this.rain) this.rain = this.makeRain(ctx);
    if (this.rain) this.rain.gain.gain.setTargetAtTime(level * 0.16, ctx.currentTime, 0.6);
  }

  update(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.rainLevel > 0.01 && !this.rain) this.setRain(this.rainLevel);
    this.repick -= dt;
    if (this.repick <= 0) {
      this.repick = 0.5;
      this.assign(ctx);
    }
    const t = ctx.currentTime;
    for (const v of this.voices) {
      if (!v.id) continue;
      const e = this.emitters.find((x) => x.id === v.id);
      if (!e) continue;
      if (v.panner.positionX) {
        v.panner.positionX.setTargetAtTime(e.x, t, 0.05);
        v.panner.positionY.setTargetAtTime(e.h, t, 0.05);
        v.panner.positionZ.setTargetAtTime(e.y, t, 0.05);
      } else v.panner.setPosition(e.x, e.h, e.y);
      if (t >= v.nextEvent) this.event(ctx, v);
    }
  }

  private assign(ctx: AudioContext): void {
    const want = pickVoices(this.emitters, this.lx, this.ly);
    const wantIds = new Set(want.map((e) => e.id));
    // Release voices whose source went quiet or out of range.
    for (const v of this.voices)
      if (v.id && !wantIds.has(v.id)) {
        v.id = null;
        v.out.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      }
    for (const e of want) {
      if (this.voices.some((v) => v.id === e.id)) {
        const v = this.voices.find((x) => x.id === e.id) as Voice;
        v.level = e.gain * MIX[e.kind];
        if (v.kind === 'sizzle' || v.kind === 'hiss' || v.kind === 'videoke') v.out.gain.setTargetAtTime(v.level, ctx.currentTime, 0.3);
        continue;
      }
      let v = this.voices.find((x) => !x.id && x.kind === e.kind);
      if (!v && this.voices.length < MAX_VOICES) {
        v = this.makeVoice(ctx, e.kind);
        this.voices.push(v);
      }
      if (!v) continue;
      v.id = e.id;
      v.level = e.gain * MIX[e.kind];
      if (v.panner.positionX) {
        v.panner.positionX.value = e.x;
        v.panner.positionY.value = e.h;
        v.panner.positionZ.value = e.y;
      } else v.panner.setPosition(e.x, e.h, e.y);
      // Continuous kinds fade in; the others sound on their next event.
      if (v.kind === 'sizzle' || v.kind === 'hiss' || v.kind === 'videoke') v.out.gain.setTargetAtTime(v.level, ctx.currentTime, 0.4);
      else v.out.gain.value = v.level;
      v.nextEvent = ctx.currentTime + Math.random() * 2;
    }
  }

  private noiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    src.start(0, Math.random() * 1.5);
    return src;
  }

  private makeVoice(ctx: AudioContext, kind: EmitterKind): Voice {
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 2;
    panner.maxDistance = HEAR_RANGE;
    panner.rolloffFactor = 1.3;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(panner).connect(this.engine.streetBus);
    const stops: (() => void)[] = [];
    if (kind === 'sizzle') {
      // Fat hiss plus a crackle bus that event() pops.
      const src = this.noiseSource(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2600;
      const g = ctx.createGain();
      g.gain.value = 0.6;
      src.connect(hp).connect(g).connect(out);
      stops.push(() => src.stop());
    } else if (kind === 'hiss') {
      const src = this.noiseSource(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 5200;
      bp.Q.value = 0.8;
      src.connect(bp).connect(out);
      stops.push(() => src.stop());
    } else if (kind === 'videoke') {
      // A muffled, wobbly chord pad behind a wall; event() pulses it to a beat.
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 650;
      lp.connect(out);
      for (const f of [220, 277, 330]) {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        const vib = ctx.createOscillator();
        const vg = ctx.createGain();
        vib.frequency.value = 5.2;
        vg.gain.value = 3;
        vib.connect(vg).connect(o.frequency);
        o.connect(lp);
        o.start();
        vib.start();
        stops.push(() => {
          o.stop();
          vib.stop();
        });
      }
    }
    return { kind, id: null, panner, out, level: 0, nextEvent: 0, stop: () => stops.forEach((f) => f()) };
  }

  /** One-shot sounds on a voice's own clock: crackle pops, vendor calls, horns, chords. */
  private event(ctx: AudioContext, v: Voice): void {
    const t = ctx.currentTime;
    const r = Math.random;
    switch (v.kind) {
      case 'sizzle': {
        // Fat popping in the coals.
        for (let i = 0; i < 3; i++) this.click(ctx, v.out, t + r() * 0.3, 1400 + r() * 2600, 0.5 + r() * 0.6);
        v.nextEvent = t + 0.15 + r() * 0.5;
        break;
      }
      case 'hiss':
        v.out.gain.setTargetAtTime(v.level * (0.6 + r() * 0.8), t, 0.2);
        v.nextEvent = t + 0.4 + r() * 0.8;
        break;
      case 'call': {
        // "Pa-lit na!": two or three voiced syllables gliding in pitch through a formant.
        const base = 170 + r() * 120;
        const n = 2 + Math.floor(r() * 2);
        for (let i = 0; i < n; i++) {
          const s0 = t + i * 0.2;
          const up = i === n - 1 ? 1.25 : 1 + (r() - 0.5) * 0.2;
          this.syllable(ctx, v.out, s0, 0.17 + (i === n - 1 ? 0.12 : 0), base * (i === 0 ? 1 : 1.12), base * up);
        }
        v.nextEvent = t + 3 + r() * 6;
        break;
      }
      case 'horn': {
        const f = r() < 0.5 ? 392 : 349;
        for (const [k, d] of [
          [0, 0.18],
          [0.24, 0.32],
        ] as const)
          for (const m of [1, 1.26]) this.beep(ctx, v.out, t + k, d, f * m);
        v.nextEvent = t + 6 + r() * 9;
        break;
      }
      case 'videoke':
        v.out.gain.setTargetAtTime(v.level * (0.7 + r() * 0.5), t, 0.1);
        v.nextEvent = t + 0.45;
        break;
    }
  }

  private click(ctx: AudioContext, dest: AudioNode, at: number, freq: number, vol: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    src.connect(bp).connect(g).connect(dest);
    src.start(at, Math.random() * 1.5);
    src.stop(at + 0.06);
  }

  private syllable(ctx: AudioContext, dest: AudioNode, at: number, dur: number, f0: number, f1: number): void {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    const f1n = ctx.createBiquadFilter();
    f1n.type = 'bandpass';
    f1n.frequency.value = 800;
    f1n.Q.value = 4;
    const f2n = ctx.createBiquadFilter();
    f2n.type = 'bandpass';
    f2n.frequency.value = 1300;
    f2n.Q.value = 5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.9, at + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(f1n).connect(g);
    o.connect(f2n).connect(g);
    g.connect(dest);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private beep(ctx: AudioContext, dest: AudioNode, at: number, dur: number, f: number): void {
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
    g.gain.setValueAtTime(0.5, at + dur - 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(lp).connect(g).connect(dest);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  /** A firework burst at (x, y) and height h: a low thump plus a crackling tail, placed
   * in 3D and delayed by how far the sound has to travel (343 m/s). */
  boom(x: number, y: number, h: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const dist = Math.hypot(x - this.lx, y - this.ly, h - 1.6);
    const at = ctx.currentTime + dist / 343;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 12;
    panner.rolloffFactor = 0.6;
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = h;
      panner.positionZ.value = y;
    } else panner.setPosition(x, h, y);
    const out = ctx.createGain();
    out.gain.value = 0.55;
    out.connect(panner).connect(this.engine.streetBus);
    // Thump: a sine dropping from 90 to 38 Hz.
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(90, at);
    o.frequency.exponentialRampToValueAtTime(38, at + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(1, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + 0.75);
    // Noise crack, then a scatter of crackles as the sparks fall.
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.6, at);
    ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    src.connect(lp).connect(ng).connect(out);
    src.start(at, Math.random() * 1.5);
    src.stop(at + 0.4);
    for (let i = 0; i < 10; i++) this.click(ctx, out, at + 0.4 + Math.random() * 1.1, 2500 + Math.random() * 3000, 0.25);
  }

  private makeRain(ctx: AudioContext): { gain: GainNode; stop: () => void } {
    const src = this.noiseSource(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(hp).connect(lp).connect(g).connect(this.engine.streetBus);
    return { gain: g, stop: () => src.stop() };
  }

  dispose(): void {
    for (const v of this.voices) v.stop();
    this.voices = [];
    this.rain?.stop();
    this.rain = null;
  }
}

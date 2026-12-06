// All sound is synthesized with the Web Audio API. No audio files.
export type SfxName =
  | 'click'
  | 'sizzle'
  | 'coin'
  | 'error'
  | 'bell'
  | 'chime'
  | 'honk'
  | 'pickup'
  | 'place'
  | 'whoosh'
  | 'confetti';

export class AudioEngine {
  /** Exposed for the spatial street sounds (null until unlocked by a gesture). */
  ctx: AudioContext | null = null;
  master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  /** Positional street sounds (grills, vendors, videoke, horns, rain). */
  streetBus!: GainNode;
  noise!: AudioBuffer;
  private streetVol = 0.7;
  private onUnlock: (() => void)[] = [];
  private ambience: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private musicTimer = 0;
  private lastSizzle = 0;
  volumes = { master: 0.8, music: 0.4, sfx: 0.8 };

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus = this.ctx.createGain();
    this.musicBus.connect(this.master);
    this.streetBus = this.ctx.createGain();
    this.streetBus.connect(this.master);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647) * 2 - 1;
    }
    this.applyVolumes();
    this.startAmbience();
    this.startMusic();
    for (const f of this.onUnlock) f();
    this.onUnlock = [];
  }

  /** Run f once the context exists (now, or after the first user gesture). */
  whenReady(f: () => void): void {
    if (this.ctx) f();
    else this.onUnlock.push(f);
  }

  setAmbience(v: number): void {
    this.streetVol = v;
    if (this.ctx) this.streetBus.gain.value = v;
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.volumes = { master, music, sfx };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    this.master.gain.value = this.volumes.master;
    this.sfxBus.gain.value = this.volumes.sfx;
    this.musicBus.gain.value = this.volumes.music * 0.5;
    this.streetBus.gain.value = this.streetVol;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noiseBurst(dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  play(name: SfxName): void {
    if (!this.ctx) return;
    switch (name) {
      case 'click':
        this.tone(900, 0.05, 'square', 0.08);
        break;
      case 'pickup':
        this.tone(520, 0.08, 'triangle', 0.15, 0, 780);
        break;
      case 'place':
        this.tone(220, 0.1, 'triangle', 0.2, 0, 140);
        this.noiseBurst(0.08, 400, 1, 0.1);
        break;
      case 'sizzle': {
        const now = this.ctx.currentTime;
        if (now - this.lastSizzle < 0.6) return;
        this.lastSizzle = now;
        this.noiseBurst(0.7, 5200, 0.7, 0.05, 'highpass');
        break;
      }
      case 'coin':
        this.tone(1318, 0.12, 'square', 0.08);
        this.tone(1760, 0.25, 'square', 0.08, 0.08);
        break;
      case 'error':
        this.tone(140, 0.25, 'sawtooth', 0.12);
        this.tone(110, 0.25, 'sawtooth', 0.12, 0.05);
        break;
      case 'bell':
        this.tone(1568, 0.6, 'sine', 0.18);
        this.tone(2093, 0.5, 'sine', 0.08, 0.02);
        break;
      case 'chime':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.6, 'sine', 0.14, i * 0.12));
        break;
      case 'honk':
        this.tone(330, 0.25, 'square', 0.05);
        this.tone(415, 0.25, 'square', 0.04);
        break;
      case 'whoosh':
        this.noiseBurst(0.3, 900, 0.5, 0.12);
        break;
      case 'confetti':
        [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.08, i * 0.05));
        break;
    }
  }

  /** Crowd murmur: low-passed noise loop. */
  private startAmbience(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    src.connect(f).connect(g).connect(this.musicBus);
    src.start();
    this.ambience = { src, gain: g };
  }

  setCrowdLevel(level: number): void {
    if (this.ambience) this.ambience.gain.gain.value = 0.02 + level * 0.08;
  }

  /** Distant karaoke: a soft pentatonic phrase loop. */
  private startMusic(): void {
    const scale = [262, 294, 330, 392, 440, 523, 587, 659];
    let step = 0;
    const tick = () => {
      const ctx = this.ctx;
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [0, 2, 4, 5, 4, 2, 3, 1, 0, 4, 5, 7, 5, 4, 2, 0];
      const n = scale[(notes[step % notes.length] as number) % scale.length] as number;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 900;
      o.type = 'triangle';
      o.frequency.value = n;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(f).connect(g).connect(this.musicBus);
      o.start(t);
      o.stop(t + 0.5);
      if (step % 4 === 0) {
        const b = ctx.createOscillator();
        const bg = ctx.createGain();
        b.type = 'sine';
        b.frequency.value = n / 2;
        bg.gain.setValueAtTime(0.05, t);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        b.connect(bg).connect(this.musicBus);
        b.start(t);
        b.stop(t + 1);
      }
      step++;
    };
    this.musicTimer = window.setInterval(tick, 420);
  }

  dispose(): void {
    window.clearInterval(this.musicTimer);
    void this.ctx?.close();
    this.ctx = null;
  }
}

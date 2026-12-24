/** All sound is synthesised with WebAudio; there are no audio files. Every method is safe without AudioContext. */
import { clamp } from "../core/geo.ts";
import type { FlightState } from "../core/types.ts";

interface Nodes {
  ctx: AudioContext;
  master: GainNode;
  rotors: OscillatorNode[];
  rotorGain: GainNode;
  rotorTone: BiquadFilterNode;
  windGain: GainNode;
  windTone: BiquadFilterNode;
  seaGain: GainNode;
}

const ROTOR_DETUNE = [1, 1.012, 0.991, 1.023];

export class Sound {
  private n: Nodes | null = null;
  private muted = false;
  private volume = 0.6;

  /** Call from a user gesture. Safe to call again. */
  start(): void {
    if (this.n) {
      void this.n.ctx.resume().catch(() => {});
      return;
    }
    const w = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try { ctx = new Ctor(); } catch { return; }

    const master = ctx.createGain();
    master.gain.value = 0;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 6;
    master.connect(limit).connect(ctx.destination);

    const gain = (v: number, to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const filter = (type: BiquadFilterType, freq: number, q: number, to: AudioNode) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.connect(to);
      return f;
    };

    // Rotors: soft harmonic tone, four slightly out of step.
    const rotorGain = gain(0.1, master);
    const rotorTone = filter("lowpass", 700, 0.5, rotorGain);
    const imag = new Float32Array([0, 1, 0.55, 0.3, 0.16, 0.1, 0.05]);
    const wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag);
    const rotors = ROTOR_DETUNE.map((d) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave);
      o.frequency.value = 105 * d;
      o.connect(gain(0.22, rotorTone));
      o.start();
      return o;
    });

    // Two seconds of gently smoothed noise, looped, feeds both wind and sea.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0, seed = 1;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      last = last * 0.6 + (seed / 2147483647 - 0.5) * 0.8;
      data[i] = last;
    }
    const noise = (to: AudioNode, offset: number) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.connect(to);
      s.start(0, offset);
    };
    const windGain = gain(0, master);
    const windTone = filter("bandpass", 450, 0.6, windGain);
    noise(windTone, 0);

    const seaGain = gain(0, master);
    const swell = gain(0.6, seaGain);
    noise(filter("lowpass", 480, 0.3, swell), 0.9);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.12;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    lfo.connect(depth).connect(swell.gain);
    lfo.start();

    this.n = { ctx, master, rotors, rotorGain, rotorTone, windGain, windTone, seaGain };
    this.level();
    void ctx.resume().catch(() => {});
  }

  private level() {
    const n = this.n;
    if (n) n.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.7, n.ctx.currentTime, 0.05);
  }

  update(state: FlightState, agl: number, input: { climb: number }, night: number): void {
    const n = this.n;
    if (!n || n.ctx.state !== "running") return;
    const t = n.ctx.currentTime;
    const speed = clamp(state.speed / 90, 0, 1);
    const effort = clamp(state.climb / 14 + input.climb * 0.3, -0.5, 1.2);
    const pitch = 105 * (1 + speed * 0.55 + effort * 0.18);
    n.rotors.forEach((o, i) => o.frequency.setTargetAtTime(pitch * ROTOR_DETUNE[i], t, 0.12));
    n.rotorTone.frequency.setTargetAtTime(650 + speed * 700 + Math.max(0, effort) * 250, t, 0.15);
    n.rotorGain.gain.setTargetAtTime((0.09 + speed * 0.03 + Math.max(0, effort) * 0.02) * (1 - 0.2 * night), t, 0.2);

    const height = clamp(agl / 500, 0, 1);
    n.windGain.gain.setTargetAtTime(speed * 0.32 + height * 0.09, t, 0.3);
    n.windTone.frequency.setTargetAtTime(350 + speed * 750 + height * 150, t, 0.3);

    const coast = clamp((state.x - 100) / 250, 0, 1);
    const low = clamp(1 - agl / 180, 0, 1);
    n.seaGain.gain.setTargetAtTime(coast * low * 0.3, t, 0.8);
  }

  setMuted(b: boolean): void { this.muted = b; this.level(); }
  setVolume(v: number): void { this.volume = clamp(v, 0, 1); this.level(); }

  private note(freq: number, delay: number, length: number, peak: number) {
    const n = this.n;
    if (!n || n.ctx.state !== "running") return;
    const t = n.ctx.currentTime + delay;
    const o = n.ctx.createOscillator();
    const g = n.ctx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(n.master);
    o.start(t);
    o.stop(t + length + 0.02);
  }

  /** Landmark discovered. */
  chime(): void {
    [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => this.note(f, i * 0.09, 0.9 - i * 0.08, 0.13));
  }
  click(): void { this.note(520, 0, 0.07, 0.12); }
  suspend(): void { if (this.n) void this.n.ctx.suspend().catch(() => {}); }
  resume(): void { if (this.n) void this.n.ctx.resume().catch(() => {}); }
}

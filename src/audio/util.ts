/** Small building blocks for the synthesised sound. Nothing here keeps global state. */

export interface Env {
  ctx: BaseAudioContext;
  /** Pink-ish stereo noise, 13 s, seamless. */ pink: AudioBuffer;
  /** Brown-ish stereo noise, 17 s, seamless. */ brown: AudioBuffer;
  /** Continuous sound. */ bed: GainNode;
  /** Birds, bells and notes, dry. */ events: GainNode;
  /** Reverb send. */ wet: GainNode;
}

/** What the styles hear about the flight, smoothed by their own parameter ramps. */
export interface Ctl {
  /** 0..1, curved so that walking pace to cruise is already audible. */ speed: number;
  /** 0..1 */ height: number;
  /** -1 down .. 1 up */ climb: number;
  night: number;
  coast: number; green: number; temple: number;
  /** 1 near the ground, 0 high up. */ low: number;
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const chance = (p: number) => Math.random() < p;
export const db = (v: number) => Math.pow(10, v / 20);

export function gain(ctx: BaseAudioContext, value: number, to?: AudioNode): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  if (to) g.connect(to);
  return g;
}

export function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q: number, to?: AudioNode): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  // For low and high pass Web Audio takes Q in dB; -3 is a flat (Butterworth) knee.
  f.Q.value = q;
  if (to) f.connect(to);
  return f;
}

export function panner(ctx: BaseAudioContext, pan: number, to: AudioNode): AudioNode {
  if (!ctx.createStereoPanner) return gain(ctx, 1, to);
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  p.connect(to);
  return p;
}

export function wave(ctx: BaseAudioContext, harmonics: number[]): PeriodicWave {
  const imag = new Float32Array(harmonics.length + 1);
  imag.set(harmonics, 1);
  return ctx.createPeriodicWave(new Float32Array(imag.length), imag);
}

/** A noise player starting somewhere random in the buffer. */
export function noise(ctx: BaseAudioContext, buffer: AudioBuffer, to: AudioNode, rate = 1, at = 0): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.playbackRate.value = rate;
  s.connect(to);
  s.start(at, Math.random() * buffer.duration);
  return s;
}

/** Disconnect a one-shot group once its longest source has finished. */
export function release(last: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  last.onended = () => { for (const n of nodes) n.disconnect(); };
}

/**
 * Stereo noise with independent channels. The tail is cross-faded (equal power)
 * into the head, so the loop point is as smooth as any other sample.
 */
export function noiseBuffer(ctx: BaseAudioContext, seconds: number, colour: "pink" | "brown"): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(seconds * sr), fade = Math.floor(sr * 1.5);
  const buffer = ctx.createBuffer(2, len, sr);
  const raw = new Float32Array(len + fade);
  for (let ch = 0; ch < 2; ch++) {
    let a = 0, b = 0, c = 0, sum = 0;
    // The first half second only settles the filters.
    for (let i = -sr >> 1; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      let v: number;
      if (colour === "pink") {
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        c = 0.57 * c + w * 1.0526913;
        v = a + b + c + w * 0.1848;
      } else {
        a = 0.996 * a + w * 0.09;
        v = a;
      }
      if (i >= 0) { raw[i] = v; sum += v * v; }
    }
    const scale = 0.25 / Math.sqrt(sum / raw.length);
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) out[i] = raw[i] * scale;
    for (let i = 0; i < fade; i++) {
      const x = (i / fade) * (Math.PI / 2);
      out[i] = (raw[i] * Math.sin(x) + raw[len + i] * Math.cos(x)) * scale;
    }
  }
  return buffer;
}

/** A soft, dark room: decaying noise that loses its top as it dies away. */
export function reverbImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(seconds * sr), pre = Math.floor(sr * 0.02);
  const buffer = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    let y = 0;
    for (let i = pre; i < len; i++) {
      const x = i / len;
      y += (0.45 - 0.35 * x) * (Math.random() * 2 - 1 - y);
      d[i] = y * Math.exp(-6.9 * x) * Math.min(1, (i - pre) / (sr * 0.03));
    }
  }
  return buffer;
}

/**
 * A slow random wander between 0 and 1: a new target every few seconds, eased in.
 * Unlike an oscillator it never comes round again.
 */
export class Drift {
  private from = Math.random();
  private to = Math.random();
  private t0 = 0;
  private t1 = 0;
  constructor(private min: number, private max: number) {}
  at(t: number): number {
    if (t >= this.t1) {
      this.from = this.to;
      // Swing to the other side more often than not, so that the change is heard.
      this.to = this.from > 0.5 ? rand(0, 0.65) : rand(0.35, 1);
      this.t0 = t - this.t1 > 1 ? t : this.t1;
      this.t1 = this.t0 + rand(this.min, this.max);
    }
    const x = Math.min(1, Math.max(0, (t - this.t0) / (this.t1 - this.t0)));
    return this.from + (this.to - this.from) * x * x * (3 - 2 * x);
  }
}

/** A random-interval timer that never queues up missed events. */
export class Timer {
  private next = -1;
  /** Time of the next event if it falls before `horizon`, otherwise -1. `gap` is the wait after it. */
  due(t: number, horizon: number, first: number, gap: () => number): number {
    if (this.next < 0) this.next = t + first;
    // Fell behind (no frames for a while): start again from now.
    if (this.next < t - 0.1) this.next = t + Math.random() * Math.min(first, 2);
    if (this.next > horizon) return -1;
    const at = Math.max(t, this.next);
    this.next = at + gap();
    return at;
  }
}

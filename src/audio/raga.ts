/**
 * Evening raga: a tanpura-like drone and slow, sparse phrases for flute or plucked string.
 * The phrases are walked at random over the notes of a pentatonic raga; no tune is stored.
 */
import type { TimeId } from "../core/types.ts";
import { Style } from "./style.ts";
import { type Ctl, type Env, Drift, Timer, chance, db, filter, gain, noise, panner, rand, release, wave } from "./util.ts";

/** Middle Sa (C sharp). The melody sits an octave above. */
const SA = 138.59;

interface Raga {
  /** Semitones above Sa. */ notes: number[];
  /** Degrees a phrase may come to rest on. */ rest: number[];
  /** First tanpura string, semitones from Sa: Pa below, or Ma below where the raga has no Pa. */ first: number;
}
const BHUPALI: Raga = { notes: [0, 2, 4, 7, 9], rest: [0, 2, 3], first: -5 };
const HAMSADHWANI: Raga = { notes: [0, 2, 4, 7, 11], rest: [0, 2, 3], first: -5 };
const MALKAUNS: Raga = { notes: [0, 3, 5, 8, 10], rest: [0, 2], first: -7 };
export const RAGAS: Record<TimeId, Raga> = {
  dawn: BHUPALI, morning: BHUPALI, noon: BHUPALI, golden: HAMSADHWANI, dusk: HAMSADHWANI, night: MALKAUNS,
};

const semi = (n: number) => Math.pow(2, n / 12);

interface Phrase { left: number; flute: boolean; lean: number; last: number }

export class RagaStyle extends Style {
  private string: PeriodicWave;
  private flute: PeriodicWave;
  private pluck: PeriodicWave;
  private drone: GainNode;
  private droneTone: BiquadFilterNode;
  private pad: GainNode;
  private padTone: BiquadFilterNode;
  private air: GainNode;
  private airTone: BiquadFilterNode;
  private lead: GainNode;
  private leadSend: GainNode;
  private stroke = 0;
  private strokes = new Timer();
  private notes = new Timer();
  private phrase: Phrase = { left: 0, flute: true, lean: 0, last: 0 };
  private degree = 2;
  private length = 0;
  private legato = false;
  private breathe = new Drift(5, 11);
  private gust = new Drift(3.5, 8);

  constructor(env: Env) {
    super(env, db(3.4), 0.45);
    const { ctx } = env;
    const many: number[] = [];
    for (let n = 1; n <= 24; n++) many.push(Math.pow(n, -0.85) * (n % 7 === 0 ? 0.4 : 1));
    this.string = wave(ctx, many);
    this.flute = wave(ctx, [1, 0.2, 0.09, 0.02]);
    this.pluck = wave(ctx, [1, 0.55, 0.36, 0.2, 0.13, 0.08, 0.05, 0.03]);

    this.drone = this.keep(gain(ctx, 1, this.out));
    this.droneTone = this.keep(filter(ctx, "lowpass", 1200, -3, this.drone));
    this.droneTone.connect(this.keep(gain(ctx, 0.25, this.send)));

    // A faint held Sa under the strings, so the drone never quite dies between strokes.
    this.pad = this.keep(gain(ctx, 0.012, this.out));
    this.padTone = this.keep(filter(ctx, "lowpass", 500, -3, this.pad));
    for (const f of [SA, SA * 1.0012]) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      o.connect(this.padTone);
      o.start();
      this.play(o);
    }

    this.air = this.keep(gain(ctx, 0.09, this.out));
    this.airTone = this.keep(filter(ctx, "lowpass", 700, -4, this.air));
    const low = this.keep(filter(ctx, "highpass", 180, -3, this.airTone));
    this.play(noise(ctx, env.pink, this.keep(filter(ctx, "lowpass", 2800, -3, low)), 0.94));

    this.lead = this.keep(gain(ctx, 1, this.out));
    this.leadSend = this.keep(gain(ctx, 0.8, this.send));
  }

  control(t: number, c: Ctl, time: TimeId): void {
    const b = this.breathe.at(t), g = this.gust.at(t);
    const lift = Math.max(0, c.climb);
    const dark = time === "night" ? 0.75 : time === "dawn" || time === "dusk" ? 0.88 : time === "noon" ? 1.15 : 1;
    const set = (p: AudioParam, v: number, tau = 0.4) => p.setTargetAtTime(v, t, tau);
    set(this.droneTone.frequency, (850 + 800 * c.speed + 350 * c.climb + 200 * b) * dark);
    set(this.drone.gain, db(2 * (b - 0.5) + 1.5 * c.speed + lift - c.night));
    set(this.pad.gain, 0.012 * db(7 * (b - 0.5) + 4 * c.speed + 2 * c.climb));
    set(this.padTone.frequency, (330 + 500 * c.speed + 250 * lift) * dark);
    set(this.air.gain, 0.08 * db(8 * (g - 0.5) + 8.5 * c.speed + 5 * c.height + 2 * lift - 2 * c.night));
    set(this.airTone.frequency, (520 + 600 * c.speed + 350 * c.height + 200 * g + 150 * c.climb) * dark);
    // Higher up, the notes hang longer in the air.
    set(this.leadSend.gain, 0.7 + 0.9 * c.height + 0.3 * c.night);
  }

  schedule(t: number, horizon: number, c: Ctl, time: TimeId): void {
    const raga = RAGAS[time];
    const pace = 1.15 - 0.4 * c.speed;
    const stroke = this.strokes.due(t, horizon, 0.05, () => (this.stroke % 4 === 3 ? 1.9 : 1.2) * pace * rand(0.96, 1.04));
    if (stroke >= 0) {
      const i = this.stroke++ % 4;
      const f = [SA * semi(raga.first), SA, SA * 1.0025, SA / 2][i];
      this.tanpura(stroke, f, [-0.35, 0.2, -0.15, 0.3][i], (i === 3 ? 0.08 : 0.07) * rand(0.85, 1.1));
    }
    const at = this.notes.due(t, horizon, rand(1.5, 3), () => this.next(c, raga));
    if (at >= 0) this.sing(at, raga, c);
  }

  /** Picks the next note of the walk and returns the time until the one after it. */
  private next(c: Ctl, raga: Raga): number {
    const p = this.phrase;
    this.legato = p.left > 0;
    if (p.left <= 0) {
      p.left = Math.floor(rand(3, 8));
      p.flute = chance(0.55);
      // Climbing makes the phrase rise, sinking makes it fall.
      p.lean = Math.max(-0.4, Math.min(0.4, c.climb)) + rand(-0.15, 0.15);
      if (chance(0.3)) this.degree = Math.floor(rand(0, raga.notes.length + 2));
    } else {
      const r = Math.random();
      const size = r < 0.68 ? 1 : r < 0.9 ? 2 : 0;
      this.degree += chance(0.5 + p.lean) ? size : -size;
    }
    const top = raga.notes.length + 3;
    if (this.degree < -2) this.degree = -this.degree - 4;
    if (this.degree > top) this.degree = 2 * top - this.degree;
    p.left--;
    if (p.left === 0) {
      // Come to rest on a settled note.
      const n = raga.notes.length;
      const settled = (d: number) => raga.rest.includes(((d % n) + n) % n);
      for (let k = 0; k < n; k++) {
        if (settled(this.degree - k)) { this.degree -= k; break; }
        if (settled(this.degree + k)) { this.degree += k; break; }
      }
      this.length = rand(2, 3.2);
      return this.length + rand(3.5, 8) * (1.2 - 0.55 * c.speed) * (1 - 0.25 * c.temple);
    }
    const spread = [0.45, 0.65, 0.65, 0.95, 1.4][Math.floor(rand(0, 5))];
    this.length = spread * (p.flute ? 1.15 : 1) * (1.15 - 0.3 * c.speed);
    return this.length;
  }

  private sing(at: number, raga: Raga, c: Ctl): void {
    const n = raga.notes.length;
    const freq = 2 * SA * semi(raga.notes[((this.degree % n) + n) % n] + 12 * Math.floor(this.degree / n));
    // Higher notes a little quieter.
    const level = Math.sqrt(2 * SA / freq) * db(rand(-2.5, 0.5) - 1.5 * c.night);
    if (this.phrase.flute) this.blow(at, freq, this.length, 0.05 * level);
    else this.twang(at, freq, 0.07 * level);
    this.phrase.last = freq;
  }

  private blow(at: number, freq: number, length: number, peak: number): void {
    const { ctx, pink } = this.env;
    const out = panner(ctx, rand(-0.25, 0.25), this.lead);
    out.connect(this.leadSend);
    const env = gain(ctx, 0, out);
    const o = ctx.createOscillator();
    o.setPeriodicWave(this.flute);
    o.connect(env);
    // Slide in from the note before, as a meend.
    if (this.legato && this.phrase.last) {
      o.frequency.setValueAtTime(this.phrase.last, at);
      o.frequency.setTargetAtTime(freq, at + 0.03, 0.05);
    } else {
      o.frequency.setValueAtTime(freq * 0.985, at);
      o.frequency.setTargetAtTime(freq, at, 0.07);
    }
    const attack = this.legato ? 0.08 : 0.16, end = at + length + 0.3;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    env.gain.setTargetAtTime(peak * 0.7, at + attack, length * 0.4);
    env.gain.setTargetAtTime(0, at + length - 0.08, 0.14);
    env.gain.setTargetAtTime(0, end + 0.5, 0.03);
    const breath = gain(ctx, 0.11, env);
    const throat = filter(ctx, "bandpass", Math.min(2600, freq * 2), 3, breath);
    const air = noise(ctx, pink, throat, 1, at);
    const nodes: AudioNode[] = [o, env, out, breath, throat, air];
    if (length > 1.2) {
      const vib = ctx.createOscillator();
      vib.frequency.value = rand(4.4, 5.4);
      const depth = gain(ctx, 0);
      depth.gain.setValueAtTime(0, at + 0.5);
      depth.gain.linearRampToValueAtTime(freq * 0.007, at + length);
      vib.connect(depth).connect(o.frequency);
      vib.start(at);
      vib.stop(end + 0.7);
      nodes.push(vib, depth);
    }
    o.start(at);
    o.stop(end + 0.7);
    air.stop(end + 0.7);
    release(o, nodes);
  }

  /** A soft plucked note, rounded off. */
  private twang(at: number, freq: number, peak: number): void {
    const { ctx } = this.env;
    const out = panner(ctx, rand(-0.3, 0.3), this.lead);
    out.connect(this.leadSend);
    const env = gain(ctx, 0, out);
    const tone = filter(ctx, "lowpass", 2400, -3, env);
    const o = ctx.createOscillator();
    o.setPeriodicWave(this.pluck);
    o.frequency.value = freq;
    o.connect(tone);
    tone.frequency.setValueAtTime(Math.min(2600, freq * 6), at);
    tone.frequency.exponentialRampToValueAtTime(freq * 1.6, at + 1.6);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + 0.022);
    env.gain.setTargetAtTime(0, at + 0.03, 0.75);
    env.gain.setTargetAtTime(0, at + 3.6, 0.08);
    o.start(at);
    o.stop(at + 4.1);
    release(o, [o, tone, env, out]);
  }

  private tanpura(at: number, freq: number, pan: number, peak: number): void {
    const { ctx } = this.env;
    const out = panner(ctx, pan, this.droneTone);
    const env = gain(ctx, 0, out);
    // The buzzing bridge of a tanpura, kept soft: a resonance that slides down the harmonics.
    const jawari = filter(ctx, "peaking", freq * 14, 4, env);
    jawari.gain.value = 11;
    jawari.frequency.setValueAtTime(Math.min(2400, freq * rand(11, 15)), at);
    jawari.frequency.exponentialRampToValueAtTime(freq * rand(3, 4.5), at + rand(2.5, 4));
    const trim = gain(ctx, 0.3, jawari);
    const pair = [-1, 1].map((side) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.string);
      o.frequency.value = freq * (1 + side * rand(0.0004, 0.0011));
      o.connect(trim);
      o.start(at);
      o.stop(at + 6.2);
      return o;
    });
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + 0.07);
    env.gain.setTargetAtTime(0, at + 0.1, 2.1);
    env.gain.setTargetAtTime(0, at + 5.4, 0.16);
    release(pair[1], [...pair, trim, jawari, env, out]);
  }
}

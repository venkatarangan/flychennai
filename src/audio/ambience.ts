/** What the place sounds like: surf near the coast, birds over green, crickets at night, a far temple bell. */
import type { TimeId } from "../core/types.ts";
import { type Ctl, type Env, Drift, Timer, chance, db, filter, gain, noise, panner, rand, release } from "./util.ts";

/** How busy the birds are at each hour. */
const CHORUS: Record<TimeId, number> = { dawn: 1.6, morning: 1.1, noon: 0.45, golden: 0.8, dusk: 0.5, night: 0 };

export class Ambience {
  private surfOut: GainNode;
  private critterOut: GainNode;
  private surf: GainNode;
  private surfTone: BiquadFilterNode;
  private bellOut: GainNode;
  private wander = new Drift(4, 9);
  private waves = new Timer();
  private birds = new Timer();
  private bell = new Timer();
  private crickets = [
    { f: rand(3500, 3700), pan: -0.6, timer: new Timer(), rest: new Drift(5, 13) },
    { f: rand(3900, 4100), pan: 0.5, timer: new Timer(), rest: new Drift(4, 11) },
    { f: rand(4250, 4400), pan: 0.1, timer: new Timer(), rest: new Drift(6, 15) },
  ];

  constructor(private env: Env, level: number) {
    const { ctx } = env;
    this.surfOut = gain(ctx, level, env.bed);
    this.critterOut = gain(ctx, level, env.events);
    this.critterOut.connect(gain(ctx, 0.5, env.wet));
    this.bellOut = gain(ctx, level, env.events);
    this.bellOut.connect(gain(ctx, 1.4, env.wet));
    this.surf = gain(ctx, 0, this.surfOut);
    this.surfTone = filter(ctx, "lowpass", 520, -3, this.surf);
    noise(ctx, env.pink, this.surfTone, 0.67);
  }

  /** How loud all of it is with the current style; there in about a third of a second. */
  setLevel(level: number): void {
    const t = this.env.ctx.currentTime;
    for (const g of [this.surfOut.gain, this.critterOut.gain, this.bellOut.gain]) g.setTargetAtTime(level, t, 0.1);
  }

  control(t: number, c: Ctl): void {
    const w = this.wander.at(t);
    this.surf.gain.setTargetAtTime(c.coast * c.low * 0.17 * db(5 * w - 3), t, 0.6);
    this.surfTone.frequency.setTargetAtTime(520 + 380 * w + 250 * c.low, t, 0.6);
  }

  schedule(t: number, horizon: number, c: Ctl, time: TimeId): void {
    const sea = c.coast * c.low;
    if (sea > 0.15) {
      const at = this.waves.due(t, horizon, 0.3, () => rand(5, 10.5));
      if (at >= 0) this.wave(at, sea * rand(0.55, 1));
    }

    const leafy = c.green * (1 - c.night) * (0.25 + 0.75 * c.low) * CHORUS[time];
    if (leafy > 0.05) {
      const at = this.birds.due(t, horizon, rand(0.3, 2), () => rand(0.7, 4.5) / Math.min(1.8, 0.3 + leafy));
      if (at >= 0) this.bird(at, Math.min(1, 0.35 + leafy * 0.65));
    }

    const dark = c.night * (0.2 + 0.8 * c.low * c.low) * (0.45 + 0.55 * c.green);
    if (dark > 0.05) {
      for (const k of this.crickets) {
        const at = k.timer.due(t, horizon, rand(0.1, 1), () => rand(0.5, 0.85));
        // Each cricket falls silent for a while now and then.
        if (at >= 0 && k.rest.at(at) > 0.28) this.chirp(at, k.f, k.pan, dark * 0.011);
      }
    }

    if (c.temple > 0.5) {
      const at = this.bell.due(t, horizon, rand(3, 12), () => rand(24, 55) / c.temple);
      if (at >= 0) this.strike(at, 0.04 * (c.temple - 0.3));
    }
  }

  /** One swell: it gathers, breaks, and hisses away up the sand. */
  private wave(at: number, size: number): void {
    const { ctx, pink } = this.env;
    const rise = rand(1.8, 3.4), tail = rand(3.5, 5.5), end = at + rise + tail;
    const out = panner(ctx, rand(-0.7, 0.7), this.surfOut);
    const body = gain(ctx, 0, out);
    const tone = filter(ctx, "lowpass", 220, -4, body);
    const src = noise(ctx, pink, tone, rand(0.7, 0.95), at);
    tone.frequency.setValueAtTime(220, at);
    tone.frequency.exponentialRampToValueAtTime(rand(1300, 2200), at + rise);
    tone.frequency.exponentialRampToValueAtTime(320, end);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(0.055 * size, at + rise * 0.6);
    body.gain.linearRampToValueAtTime(0.26 * size, at + rise);
    body.gain.setTargetAtTime(0, at + rise + 0.15, tail * 0.24);
    body.gain.setTargetAtTime(0, end - 0.3, 0.07);
    const foam = gain(ctx, 0, out);
    const soft = filter(ctx, "lowpass", 2800, -3, foam);
    const hiss = filter(ctx, "bandpass", rand(1300, 1900), 0.7, soft);
    src.connect(hiss);
    foam.gain.setValueAtTime(0, at + rise - 0.4);
    foam.gain.linearRampToValueAtTime(0.075 * size, at + rise + 0.6);
    foam.gain.linearRampToValueAtTime(0, end);
    src.stop(end + 0.3);
    release(src, [src, tone, body, hiss, soft, foam, out]);
  }

  /** A short call, made up each time: falling whistles, a two-note call, a trill, or a rising coo. */
  private bird(at: number, near: number): void {
    const { ctx } = this.env;
    const out = panner(ctx, rand(-0.85, 0.85), this.critterOut);
    const g = gain(ctx, 0, out);
    const o = ctx.createOscillator();
    o.connect(g);
    const peak = 0.05 * near * rand(0.35, 1);
    g.gain.setValueAtTime(0, at);
    let s = at;
    const syllable = (from: number, to: number, length: number, loud = 1) => {
      o.frequency.setValueAtTime(from, s);
      o.frequency.exponentialRampToValueAtTime(to, s + length);
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(peak * loud, s + Math.min(0.025, length * 0.35));
      g.gain.linearRampToValueAtTime(0, s + length);
      s += length;
    };
    const kind = Math.random();
    if (kind < 0.35) {
      const f = rand(2200, 3200);
      for (let i = Math.floor(rand(2, 5)); i > 0; i--) { syllable(f * rand(1.08, 1.22), f * rand(0.82, 0.95), rand(0.09, 0.22)); s += rand(0.05, 0.16); }
    } else if (kind < 0.55) {
      const f = rand(1900, 2800), step = rand(0.72, 0.88);
      for (let i = chance(0.5) ? 2 : 1; i > 0; i--) {
        syllable(f, f * 1.04, rand(0.1, 0.18)); s += 0.04;
        syllable(f * step, f * step * 0.97, rand(0.15, 0.3)); s += rand(0.2, 0.4);
      }
    } else if (kind < 0.88) {
      const f = rand(2700, 3500), gap = rand(0.025, 0.05);
      for (let i = 0, n = Math.floor(rand(5, 12)); i < n; i++) { syllable(f * (1 + i * 0.008), f * 1.15, rand(0.03, 0.055), 0.7); s += gap; }
    } else {
      let f = rand(720, 950);
      for (let i = Math.floor(rand(2, 5)); i > 0; i--) {
        syllable(f, f * 1.03, 0.11, 0.8); s += 0.05;
        syllable(f * 1.02, f * rand(1.3, 1.45), rand(0.26, 0.38), 0.85); s += rand(0.3, 0.45);
        f *= 1.05;
      }
    }
    o.start(at);
    o.stop(s + 0.05);
    release(o, [o, g, out]);
  }

  private chirp(at: number, freq: number, pan: number, peak: number): void {
    const { ctx } = this.env;
    const out = panner(ctx, pan, this.critterOut);
    const g = gain(ctx, 0, out);
    const o = ctx.createOscillator();
    o.frequency.value = freq * rand(0.995, 1.005);
    o.connect(g);
    const pulses = Math.floor(rand(3, 6));
    g.gain.setValueAtTime(0, at);
    for (let i = 0; i < pulses; i++) {
      const s = at + i * 0.042;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(peak, s + 0.008);
      g.gain.linearRampToValueAtTime(0, s + 0.028);
    }
    o.start(at);
    o.stop(at + pulses * 0.042 + 0.02);
    release(o, [o, g, out]);
  }

  /** A bell some streets away. */
  private strike(at: number, peak: number): void {
    const { ctx } = this.env;
    const base = rand(430, 620);
    const out = panner(ctx, rand(-0.6, 0.6), this.bellOut);
    const nodes: AudioNode[] = [out];
    let longest: OscillatorNode | null = null;
    // Partial ratio, strength, decay time constant.
    for (const [ratio, level, tau] of [[1, 1, 1.5], [1.004, 0.6, 1.4], [2, 0.45, 0.9], [2.41, 0.3, 0.7], [3.02, 0.2, 0.45]]) {
      const g = gain(ctx, 0, out);
      const o = ctx.createOscillator();
      o.frequency.value = base * ratio;
      o.connect(g);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak * level, at + 0.018);
      g.gain.setTargetAtTime(0, at + 0.02, tau);
      o.start(at);
      o.stop(at + tau * 6);
      nodes.push(o, g);
      longest ??= o;
    }
    if (longest) release(longest, nodes);
  }
}

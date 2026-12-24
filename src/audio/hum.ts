/** Calm hum: warm, quiet rotors that beat slowly against each other, under light air. */
import type { TimeId } from "../core/types.ts";
import { Style } from "./style.ts";
import { type Ctl, type Env, Drift, db, filter, gain, noise, panner, wave } from "./util.ts";

/** Pitch (semitones from G2) and brightness at each hour. */
const HOUR: Record<TimeId, [number, number]> = {
  dawn: [-2, 0.82], morning: [0, 1], noon: [1, 1.18], golden: [-1, 0.98], dusk: [-3, 0.85], night: [-4, 0.68],
};
/** Ratio to the base pitch, level, stereo position. The near-unisons sway against each other every second or two. */
const VOICES: [number, number, number][] = [[1, 0.3, -0.35], [1.0055, 0.11, 0.35], [1.498, 0.17, 0.25], [2.003, 0.13, -0.25], [3.002, 0.05, 0]];

export class Hum extends Style {
  private voices: { o: OscillatorNode; g: GainNode; ratio: number; level: number; drift: Drift }[];
  private tone: BiquadFilterNode;
  private hum: GainNode;
  private air: GainNode;
  private airTone: BiquadFilterNode;
  private breathe = new Drift(4.5, 10);
  private gust = new Drift(3, 7);

  constructor(env: Env) {
    super(env, db(0.5), 0.45);
    const { ctx } = env;
    this.hum = this.keep(gain(ctx, 0.2, this.out));
    this.tone = this.keep(filter(ctx, "lowpass", 480, -3, this.hum));
    const soft = wave(ctx, [1, 0.5, 0.28, 0.14, 0.08, 0.04]);
    this.voices = VOICES.map(([ratio, level, pan]) => {
      const g = this.keep(gain(ctx, level, this.keep(panner(ctx, pan, this.tone))));
      const o = ctx.createOscillator();
      o.setPeriodicWave(soft);
      o.frequency.value = 98 * ratio;
      o.connect(g);
      o.start();
      return { o: this.play(o), g, ratio, level, drift: new Drift(3.5, 9) };
    });
    this.air = this.keep(gain(ctx, 0.12, this.out));
    this.airTone = this.keep(filter(ctx, "lowpass", 800, -4, this.air));
    const low = this.keep(filter(ctx, "highpass", 220, -3, this.airTone));
    this.play(noise(ctx, env.pink, this.keep(filter(ctx, "lowpass", 2800, -3, low)), 0.96));
  }

  control(t: number, c: Ctl, time: TimeId): void {
    const [semis, bright] = HOUR[time];
    const b = this.breathe.at(t), g = this.gust.at(t);
    const lift = Math.max(0, c.climb);
    const set = (p: AudioParam, v: number, tau = 0.35) => p.setTargetAtTime(v, t, tau);
    const base = 98 * Math.pow(2, semis / 12) * (1 + 0.3 * c.speed + 0.11 * c.climb);
    for (const v of this.voices) {
      const d = v.drift.at(t);
      set(v.o.frequency, base * v.ratio * (1 + 0.006 * (d - 0.5)), 0.3);
      set(v.g.gain, v.level * db(4 * (d - 0.5)), 0.5);
    }
    set(this.tone.frequency, (340 + 420 * c.speed + 190 * lift + 90 * b) * bright);
    set(this.hum.gain, 0.19 * db(5 * (b - 0.5) + 2.5 * c.speed + 3 * c.climb - 0.5 * c.night - 2.5 * c.height));
    set(this.air.gain, 0.12 * db(8 * (g - 0.5) + 8.5 * c.speed + 5 * c.height + 2 * lift - 0.5 * c.night));
    set(this.airTone.frequency, (560 + 650 * c.speed + 350 * c.height + 250 * g + 150 * c.climb) * bright);
  }
}

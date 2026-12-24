/** Sea breeze: soft gusting wind, with the rotors barely there. */
import type { TimeId } from "../core/types.ts";
import { Style } from "./style.ts";
import { type Ctl, type Env, Drift, db, filter, gain, noise } from "./util.ts";

/** Brightness and level of the wind at each hour. */
const HOUR: Record<TimeId, [number, number]> = {
  dawn: [0.82, -2.5], morning: [1, -0.5], noon: [1.18, 0.5], golden: [1, 0], dusk: [0.86, -0.8], night: [0.7, -1],
};

export class Breeze extends Style {
  private body: GainNode;
  private bodyTone: BiquadFilterNode;
  private whoosh: GainNode;
  private whooshTone: BiquadFilterNode;
  private rotor: GainNode;
  private rotors: OscillatorNode[];
  private gust = new Drift(2.5, 6);
  private swell = new Drift(6.5, 13);
  private colour = new Drift(4, 10);

  constructor(env: Env) {
    super(env, db(-1.5), 1);
    const { ctx } = env;
    this.body = this.keep(gain(ctx, 0.25, this.out));
    this.bodyTone = this.keep(filter(ctx, "lowpass", 420, -4, this.body));
    const low = this.keep(filter(ctx, "highpass", 90, -3, this.bodyTone));
    this.play(noise(ctx, env.brown, low));
    this.play(noise(ctx, env.pink, this.keep(gain(ctx, 0.55, low)), 0.91));

    this.whoosh = this.keep(gain(ctx, 0.1, this.out));
    const top = this.keep(filter(ctx, "lowpass", 2400, -3, this.whoosh));
    this.whooshTone = this.keep(filter(ctx, "bandpass", 600, 0.9, top));
    this.play(noise(ctx, env.pink, this.whooshTone, 1.07));

    this.rotor = this.keep(gain(ctx, 0.004, this.out));
    const soften = this.keep(filter(ctx, "lowpass", 420, -3, this.rotor));
    this.rotors = [96, 96.7].map((f) => {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      o.connect(soften);
      o.start();
      return this.play(o);
    });
  }

  control(t: number, c: Ctl, time: TimeId): void {
    const [bright, level] = HOUR[time];
    const g = 0.65 * this.gust.at(t) + 0.35 * this.swell.at(t);
    const w = this.colour.at(t);
    const lift = Math.max(0, c.climb), sink = Math.max(0, -c.climb);
    const set = (p: AudioParam, v: number, tau = 0.35) => p.setTargetAtTime(v, t, tau);
    set(this.body.gain, 0.3 * db(level + 10.5 * (g - 0.5) + 4 * c.speed + 2.5 * c.height + 1.5 * lift - sink - 0.3 * c.night));
    set(this.bodyTone.frequency, (330 + 330 * c.speed + 110 * c.height + 190 * g + 170 * c.climb) * bright);
    set(this.whoosh.gain, 0.085 * db(level + 15 * (g - 0.5) + 9.5 * c.speed + 4 * c.height + 3 * lift - 3 * sink));
    set(this.whooshTone.frequency, (430 + 260 * c.speed + 200 * w + 170 * c.height) * bright * Math.pow(2, 0.6 * c.climb));
    set(this.rotor.gain, 0.004 + 0.004 * c.speed + 0.005 * lift);
    const pitch = 96 * (1 + 0.45 * c.speed + 0.16 * c.climb);
    set(this.rotors[0].frequency, pitch, 0.2);
    set(this.rotors[1].frequency, pitch * (1.006 + 0.004 * w), 0.2);
  }
}

/** A style is the voice of the drone: it can be built, steered, and faded away for good. */
import type { TimeId } from "../core/types.ts";
import { type Ctl, type Env, gain } from "./util.ts";

export abstract class Style {
  /** Crossfade gain; everything the style makes goes through it. */
  readonly out: GainNode;
  /** The same fade for the reverb send. */
  protected readonly send: GainNode;
  private readonly trim: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];

  constructor(protected env: Env, level: number, /** Level of surf, animals and bells with this style; 0 keeps them silent. */ readonly ambience: number) {
    const { ctx } = env;
    this.trim = gain(ctx, level, env.bed);
    this.out = gain(ctx, 0, this.trim);
    this.send = gain(ctx, 0, env.wet);
    this.nodes.push(this.trim, this.out, this.send);
  }

  /** Keep track of a lasting node so that stop() can take it down. */
  protected keep<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }
  protected play<T extends AudioScheduledSourceNode>(source: T): T {
    this.sources.push(source);
    return this.keep(source);
  }

  fade(to: 0 | 1, seconds: number): void {
    const t = this.env.ctx.currentTime;
    for (const p of [this.out.gain, this.send.gain]) {
      const from = p.value;
      p.cancelScheduledValues(t);
      p.setValueAtTime(from, t);
      // Two straight lines close to an equal-power curve.
      p.linearRampToValueAtTime(to ? 0.71 : from * 0.71, t + seconds / 2);
      p.linearRampToValueAtTime(to, t + seconds);
    }
  }

  stop(at: number): void {
    const last = this.sources[0];
    for (const s of this.sources) s.stop(at);
    if (last) last.onended = () => { for (const n of this.nodes) n.disconnect(); };
  }

  abstract control(t: number, c: Ctl, time: TimeId): void;
  schedule(_t: number, _horizon: number, _c: Ctl, _time: TimeId): void {}
}

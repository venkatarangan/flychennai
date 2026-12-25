/** All sound is synthesised with WebAudio; there are no audio files. Every method is safe without AudioContext. */
import { clamp } from "../core/geo.ts";
import type { FlightState, PlaceMood, SoundId, TimeId } from "../core/types.ts";
import { Ambience } from "./ambience.ts";
import { Breeze } from "./breeze.ts";
import { Hum } from "./hum.ts";
import { RagaStyle } from "./raga.ts";
import type { Style } from "./style.ts";
import { type Ctl, type Env, filter, gain, noiseBuffer, reverbImpulse } from "./util.ts";

/** Seconds for the old style to go and the new one to come: short, but without a click. */
const CROSSFADE = 0.4;
/** Events are scheduled this far ahead of the audio clock. */
const AHEAD = 0.4;
/** Seconds between parameter updates; the ramps smooth the steps. */
const STEP = 0.05;

const STYLES: Record<SoundId, new (env: Env) => Style> = { breeze: Breeze, hum: Hum, raga: RagaStyle };
const NOWHERE: PlaceMood = { coast: 0, green: 0, temple: 0 };

/** Straight through up to 0.35, then bending so that nothing ever passes 0.49 (-6.2 dBFS). */
function ceiling(): Float32Array<ArrayBuffer> {
  const knee = 0.35, room = 0.14, curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1, a = Math.abs(x);
    curve[i] = a <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((a - knee) / room));
  }
  return curve;
}

interface Engine { env: Env; master: GainNode; ambience: Ambience; style: Style; born: number }

export class Sound {
  private e: Engine | null = null;
  private muted = false;
  private volume = 0.6;
  private id: SoundId = "breeze";
  private time: TimeId = "golden";
  private paused = false;
  private pauseTimer: ReturnType<typeof setTimeout> | undefined;
  private lastStep = -1;
  private lastUpdate = 0;
  /** Where the drone is, as last told. Starts as a hover by the shore. */
  private ctl: Ctl = { speed: 0, height: 0.3, climb: 0, night: 0, coast: 0, green: 0, temple: 0, low: 0.75 };
  private readonly given: BaseAudioContext | undefined;

  /** `context` renders into a given context, such as an OfflineAudioContext, for measuring. */
  constructor(options: { context?: BaseAudioContext } = {}) {
    this.given = options.context;
  }

  /** Call from a user gesture. Safe to call again. */
  start(): void {
    if (this.e) { this.resume(); return; }
    let ctx = this.given;
    if (!ctx) {
      const w = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Ctor = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) return;
      try { ctx = new Ctor(); } catch { return; }
    }

    const shaper = ctx.createWaveShaper();
    shaper.curve = ceiling();
    shaper.connect(ctx.destination);
    const master = gain(ctx, 0, shaper);
    const sum = filter(ctx, "highpass", 35, -3, master);
    const bed = gain(ctx, 1, sum);
    const events = gain(ctx, 1, sum);
    const room = ctx.createConvolver();
    room.buffer = reverbImpulse(ctx, 2.6);
    room.connect(gain(ctx, 0.7, sum));
    const wet = gain(ctx, 1, room);

    const env: Env = { ctx, pink: noiseBuffer(ctx, 13, "pink"), brown: noiseBuffer(ctx, 17, "brown"), bed, events, wet };
    const style = new STYLES[this.id](env);
    const ambience = new Ambience(env, style.ambience);
    this.e = { env, master, ambience, style, born: ctx.currentTime };
    style.fade(1, 0.6);
    this.control(ctx.currentTime);
    this.level(0.25);

    if (!this.given) {
      (ctx as AudioContext).resume?.().catch(() => {});
      // Behind a menu no frames call update(); this keeps the wind moving and lets a style be heard.
      setInterval(() => {
        if (performance.now() - this.lastUpdate > 300) this.tick();
      }, 200);
    }
  }

  setStyle(id: SoundId): void {
    if (!STYLES[id] || id === this.id) return;
    this.id = id;
    const e = this.e;
    if (!e) return;
    const t = e.env.ctx.currentTime;
    // A style chosen and dropped while the clock stood still was never heard; take it away at once.
    const unheard = t - e.born < 0.01;
    e.style.fade(0, unheard ? 0.01 : CROSSFADE);
    e.style.stop(t + (unheard ? 0.02 : CROSSFADE + 0.1));
    e.style = new STYLES[id](e.env);
    e.born = t;
    e.style.control(t, this.ctl, this.time);
    e.style.fade(1, CROSSFADE);
    e.ambience.setLevel(e.style.ambience);
  }

  setTime(id: TimeId): void { this.time = id; }

  update(state: FlightState, agl: number, input: { climb: number }, night: number, place: PlaceMood = NOWHERE): void {
    const c = this.ctl;
    c.speed = Math.pow(clamp(Math.abs(state.speed) / 90, 0, 1), 0.6);
    c.height = Math.sqrt(clamp(agl / 500, 0, 1));
    c.low = clamp(1 - (agl - 20) / 230, 0, 1);
    c.climb = clamp(state.climb / 14 + input.climb * 0.3, -1, 1);
    c.night = clamp(night, 0, 1);
    c.coast = clamp(place.coast, 0, 1);
    c.green = clamp(place.green, 0, 1);
    c.temple = clamp(place.temple, 0, 1);
    this.lastUpdate = globalThis.performance?.now() ?? 0;
    this.tick();
  }

  private tick(): void {
    const e = this.e;
    if (!e || this.paused) return;
    const ctx = e.env.ctx;
    // Nothing is queued while the clock is stopped, so there is no burst on coming back.
    if (!this.given && ctx.state !== "running") return;
    const t = ctx.currentTime;
    if (t - this.lastStep >= STEP * 0.9) this.control(t);
    e.style.schedule(t, t + AHEAD, this.ctl, this.time);
    // Surf, birds, crickets and bells belong to the breeze alone.
    if (e.style.ambience > 0) e.ambience.schedule(t, t + AHEAD, this.ctl, this.time);
  }

  private control(t: number): void {
    const e = this.e!;
    this.lastStep = t;
    e.style.control(t, this.ctl, this.time);
    e.ambience.control(t, this.ctl);
  }

  private level(tau = 0.05): void {
    const e = this.e;
    if (!e) return;
    const target = this.muted || this.paused ? 0 : this.volume * 1.18;
    const p = e.master.gain, t = e.env.ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(target, t, tau);
  }

  setMuted(b: boolean): void { this.muted = b; this.level(); }
  setVolume(v: number): void { this.volume = clamp(v, 0, 1); this.level(); }

  private note(freq: number, delay: number, length: number, peak: number): void {
    const e = this.e;
    if (!e || this.paused) return;
    const { ctx, events, wet } = e.env;
    const t = ctx.currentTime + delay + 0.005;
    const g = gain(ctx, 0, events);
    const send = gain(ctx, 0.6, wet);
    g.connect(send);
    const o = ctx.createOscillator();
    o.frequency.value = freq;
    o.connect(g);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.016);
    g.gain.setTargetAtTime(0, t + 0.016, length / 5);
    o.start(t);
    o.stop(t + length + 0.05);
    o.onended = () => { o.disconnect(); g.disconnect(); send.disconnect(); };
  }

  /** Landmark discovered. */
  chime(): void {
    [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => this.note(f, i * 0.09, 1.1 - i * 0.08, 0.085));
  }
  click(): void { this.note(520, 0, 0.09, 0.09); }

  /** Fades out, then stops the audio clock. */
  suspend(): void {
    const e = this.e;
    if (!e || this.given || this.paused) return;
    this.paused = true;
    this.level(0.02);
    this.pauseTimer = setTimeout(() => {
      if (this.paused) (e.env.ctx as AudioContext).suspend().catch(() => {});
    }, 130);
  }

  resume(): void {
    const e = this.e;
    if (!e || this.given) return;
    clearTimeout(this.pauseTimer);
    const was = this.paused;
    this.paused = false;
    (e.env.ctx as AudioContext).resume().catch(() => {});
    if (was) this.level();
  }
}

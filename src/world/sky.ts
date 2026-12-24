/** Time-of-day presets, lights, fog and the animation between presets. */
import * as THREE from "three";
import type { TimeId } from "../core/types";
import { skyMaterial, type Uniforms } from "./materials";

interface Preset {
  elev: number; azim: number; sun: string; sunI: number;
  hemiSky: string; hemiGround: string; hemiI: number;
  zenith: string; horizon: string; water: string; foam: string;
  fog: number; exposure: number; night: number;
}

/** Azimuth: degrees clockwise from north. At night the directional light is the moon. */
const PRESETS: Record<TimeId, Preset> = {
  dawn: { elev: 6, azim: 100, sun: "#ffab78", sunI: 2.1, hemiSky: "#c3c4ea", hemiGround: "#9a7f72", hemiI: 1.65, zenith: "#5574b4", horizon: "#f0bba6", water: "#2c5f74", foam: "#d9cbd0", fog: 1.25, exposure: 1.0, night: 0.22 },
  morning: { elev: 32, azim: 112, sun: "#fff0d4", sunI: 2.5, hemiSky: "#d2e2f7", hemiGround: "#ab9a80", hemiI: 1.55, zenith: "#4e8fd6", horizon: "#cddfe9", water: "#1b7080", foam: "#eef4f2", fog: 1.0, exposure: 1.0, night: 0 },
  noon: { elev: 58, azim: 165, sun: "#fff7ea", sunI: 2.3, hemiSky: "#d8e6f6", hemiGround: "#b4a488", hemiI: 1.5, zenith: "#3d83d6", horizon: "#c2d9e8", water: "#127082", foam: "#f4f8f6", fog: 0.85, exposure: 1.0, night: 0 },
  golden: { elev: 20, azim: 232, sun: "#ffb055", sunI: 3.4, hemiSky: "#bec6e6", hemiGround: "#b28f6c", hemiI: 1.68, zenith: "#5c87be", horizon: "#efcba3", water: "#25667a", foam: "#f6e2c4", fog: 1.05, exposure: 1.02, night: 0 },
  dusk: { elev: 4, azim: 254, sun: "#ff7440", sunI: 1.9, hemiSky: "#a79ad0", hemiGround: "#77606a", hemiI: 1.55, zenith: "#2e3f7c", horizon: "#d98a78", water: "#27466a", foam: "#a9929c", fog: 1.15, exposure: 1.0, night: 0.62 },
  night: { elev: 42, azim: 125, sun: "#9fb6ea", sunI: 0.6, hemiSky: "#5668a0", hemiGround: "#6a4c3e", hemiI: 1.15, zenith: "#070d24", horizon: "#372e47", water: "#0a1f34", foam: "#46587a", fog: 0.95, exposure: 1.05, night: 1 },
};

const COLORS = ["sun", "hemiSky", "hemiGround", "zenith", "horizon", "water", "foam"] as const;
const NUMS = ["elev", "azim", "sunI", "hemiI", "fog", "exposure", "night"] as const;
type State = Record<(typeof COLORS)[number], THREE.Color> & Record<(typeof NUMS)[number], number>;

const state = (p: Preset): State => {
  const s = {} as State;
  for (const k of COLORS) s[k] = new THREE.Color(p[k]);
  for (const k of NUMS) s[k] = p[k];
  return s;
};

export class Sky {
  readonly sun = new THREE.DirectionalLight();
  readonly hemi = new THREE.HemisphereLight();
  readonly dome: THREE.Mesh;
  readonly fog = new THREE.FogExp2(0xffffff, 0.0002);
  readonly sunDirection = new THREE.Vector3(0, 1, 0);
  fogBase = 0.00021;
  private from = state(PRESETS.golden);
  private to = state(PRESETS.golden);
  private cur = state(PRESETS.golden);
  private t = 1;

  constructor(private u: Uniforms, private renderer: THREE.WebGLRenderer) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial(u));
    this.dome.renderOrder = -3;
    this.dome.frustumCulled = false;
    const sh = this.sun.shadow;
    sh.bias = -0.0004;
    sh.normalBias = 0.5;
    sh.radius = 2.5;
    this.apply();
  }

  set(id: TimeId, instant = false) {
    for (const k of COLORS) this.from[k].copy(this.cur[k]);
    for (const k of NUMS) this.from[k] = this.cur[k];
    this.to = state(PRESETS[id]);
    this.t = instant ? 1 : 0;
    if (instant) this.update(0);
  }

  get night() { return this.cur.night; }

  update(dt: number) {
    this.t = Math.min(1, this.t + dt / 2.5);
    const e = this.t * this.t * (3 - 2 * this.t);
    for (const k of COLORS) this.cur[k].lerpColors(this.from[k], this.to[k], e);
    for (const k of NUMS) this.cur[k] = this.from[k] + (this.to[k] - this.from[k]) * e;
    this.apply();
  }

  private apply() {
    const c = this.cur, u = this.u;
    const el = THREE.MathUtils.degToRad(c.elev), az = THREE.MathUtils.degToRad(c.azim);
    this.sunDirection.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sun.color.copy(c.sun);
    this.sun.intensity = c.sunI;
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemiI;
    this.fog.color.copy(c.horizon);
    this.fog.density = this.fogBase * c.fog;
    this.renderer.toneMappingExposure = c.exposure;
    u.uSunDir.value.copy(this.sunDirection);
    u.uSunColor.value.copy(c.sun);
    u.uZenith.value.copy(c.zenith);
    u.uHorizon.value.copy(c.horizon);
    u.uWater.value.copy(c.water);
    u.uFoam.value.copy(c.foam);
    u.uNight.value = c.night;
    const s = c.sunI * Math.max(0, this.sunDirection.y);
    u.uLandLight.value.setRGB(
      (c.sun.r * s + c.hemiSky.r * c.hemiI) / Math.PI,
      (c.sun.g * s + c.hemiSky.g * c.hemiI) / Math.PI,
      (c.sun.b * s + c.hemiSky.b * c.hemiI) / Math.PI,
    );
  }
}

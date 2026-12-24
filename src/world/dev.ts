/**
 * Development page for the world renderer (not part of the production build).
 * /dev-world.html?x=260&y=48&z=60&h=285&p=-8&t=golden&q=high&ui=1
 * Keys: WASD move, arrows turn/tilt, R/F up/down, 1-6 time, 7-9 quality, Shift fast.
 */
import * as THREE from "three";
import { TIME_PRESETS } from "../core/types";
import { World } from "./World";

const params = new URLSearchParams(location.search);
const num = (k: string, d: number) => (params.has(k) ? Number(params.get(k)) : d);
const view = { x: num("x", 260), y: num("y", 48), z: num("z", 60), h: num("h", 285), p: num("p", -8) };
const q = (params.get("q") ?? "high") as "low" | "medium" | "high";

const renderer = new THREE.WebGLRenderer({ antialias: true });
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 30000);
const world = new World(scene, renderer, "./data/");
world.setQuality(q);
world.setTime((params.get("t") ?? "golden") as never, true);

const resize = () => {
  renderer.setPixelRatio(Math.min(devicePixelRatio, world.qualityProfile.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
window.addEventListener("resize", resize);
resize();

const place = () => {
  camera.position.set(view.x, view.y, view.z);
  camera.rotation.set((view.p * Math.PI) / 180, (-view.h * Math.PI) / 180, 0, "YXZ");
  camera.updateMatrixWorld();
};

const keys = new Set<string>();
window.addEventListener("keydown", (e: KeyboardEvent) => {
  keys.add(e.code);
  const n = Number(e.key);
  if (n >= 1 && n <= 6) world.setTime(TIME_PRESETS[n - 1].id);
  if (n >= 7) { world.setQuality((["low", "medium", "high"] as const)[n - 7]); resize(); }
});
window.addEventListener("keyup", (e: KeyboardEvent) => keys.delete(e.code));

const info = document.getElementById("i")!;
if (params.get("ui") === "0") info.style.display = "none";
let last = performance.now(), frames = 0, ready = false;

const frame = (dt: number) => {
  const k = (a: string, b: string) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
  const speed = keys.has("ShiftLeft") ? 250 : 60;
  const h = (view.h * Math.PI) / 180, f = k("KeyW", "KeyS") * speed * dt, s = k("KeyD", "KeyA") * speed * dt;
  view.x += Math.sin(h) * f + Math.cos(h) * s;
  view.z += -Math.cos(h) * f + Math.sin(h) * s;
  view.y = Math.max(3, view.y + k("KeyR", "KeyF") * speed * dt);
  view.h += k("ArrowRight", "ArrowLeft") * 60 * dt;
  view.p = Math.max(-90, Math.min(60, view.p + k("ArrowUp", "ArrowDown") * 40 * dt));
  place();
  world.update(dt, camera, view);
  renderer.render(scene, camera);
  frames++;
};

const loop = () => {
  const now = performance.now();
  frame(Math.min(0.1, (now - last) / 1000));
  last = now;
  if (frames % 10 === 0) {
    const r = renderer.info.render, s = world.stats;
    info.textContent = `calls ${r.calls}  tris ${(r.triangles / 1e6).toFixed(2)}M\ntiles ${s.tiles}  buildings ${s.drawnBuildings}  pending ${world.pendingNear}\nworker ${s.workerMs.toFixed(0)} ms/tile  textures ${renderer.info.memory.textures}`;
  }
  if (!params.has("manual")) requestAnimationFrame(loop);
};

/** Hooks for automated screenshots. */
Object.assign(window, {
  dev: {
    world, renderer, view,
    get ready() { return ready; },
    set(v: Partial<typeof view>, t?: string) {
      Object.assign(view, v);
      if (t) world.setTime(t as never, true);
    },
    /** Stream until everything wanted is loaded, without drawing. */
    async settle(maxMs = 80000) {
      const start = performance.now();
      let idle = 0;
      const real = renderer.render.bind(renderer);
      while (performance.now() - start < maxMs) {
        place();
        world.update(0.5, camera, view);
        const s = world.stats;
        idle = s.inFlight + s.queued ? 0 : idle + 1;
        if (idle > 6) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      real(scene, camera);
      return { ...world.stats, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
    shot() { frame(0.02); return renderer.domElement.toDataURL("image/png"); },
  },
});

world.init((f, label) => { info.textContent = `${label} ${(f * 100) | 0}%`; }, view).then(() => {
  ready = true;
  place();
  if (!params.has("manual")) requestAnimationFrame(loop);
  else frame(0.02);
}).catch((e) => { info.textContent = String(e); console.error(e); });

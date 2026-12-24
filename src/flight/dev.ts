/**
 * Test scene for flight, landmarks and sound: flat ground and a grid of boxes.
 * Fly with the usual keys. Query options: ?night=1&lang=ta&model=<id>&cam=chase|nose|down&still=1
 */
import "@fontsource/baloo-thambi-2/700.css";
import "@fontsource/mukta-malar/700.css";
import * as THREE from "three";
import { Sound } from "../audio/Sound.ts";
import { latToZ, lonToX } from "../core/geo.ts";
import { START_FLIGHT, type CameraMode, type HeightQuery, type LabelLanguage, type Landmark } from "../core/types.ts";
import landmarks from "../landmarks/landmarks.json";
import { LandmarkLayer } from "../landmarks/LandmarkLayer.ts";
import { buildModel, setModelNight } from "../landmarks/models.ts";
import { CameraRig } from "./CameraRig.ts";
import { Drone } from "./Drone.ts";
import { DroneModel } from "./DroneModel.ts";
import { Input } from "./Input.ts";

const q = new URLSearchParams(location.search);
const night = Number(q.get("night") ?? 0);
const only = q.get("model");

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(night ? 0x0b1226 : 0x9fc8ee);
scene.add(new THREE.HemisphereLight(night ? 0x4a5a8a : 0xdcecff, night ? 0x1a1820 : 0x9a8f7a, night ? 0.9 : 1.5));
const sun = new THREE.DirectionalLight(night ? 0x8fa4d8 : 0xfff0d8, night ? 0.35 : 2.2);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, far: 900 });
sun.castShadow = true;
scene.add(sun, sun.target);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 20000);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000, 200, 200), new THREE.MeshLambertMaterial({ color: 0x8a9a78 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const flat: HeightQuery = { groundHeight: () => 0, obstacleHeight: () => 0 };

function lightAt(x: number, z: number) {
  sun.position.set(x + 120, 260, z - 90);
  sun.target.position.set(x, 0, z);
}

declare global { interface Window { ready?: boolean; info?: unknown } }

if (only) {
  // Single model viewer: ?model=id&az=30&el=25&d=120
  const model = buildModel(only)!;
  scene.add(model);
  setModelNight(night);
  model.userData.update?.(2, night);
  const box = new THREE.Box3();
  model.children.forEach((c) => { if (!(c as THREE.Mesh).material || !((c as THREE.Mesh).material as THREE.Material).transparent) box.expandByObject(c); });
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const az = (Number(q.get("az") ?? 30) * Math.PI) / 180, el = (Number(q.get("el") ?? 22) * Math.PI) / 180;
  const d = Number(q.get("d") ?? size * 0.95);
  camera.fov = 45;
  camera.updateProjectionMatrix();
  camera.position.set(centre.x + Math.sin(az) * Math.cos(el) * d, centre.y + Math.sin(el) * d, centre.z - Math.cos(az) * Math.cos(el) * d);
  camera.lookAt(centre);
  lightAt(centre.x, centre.z);
  renderer.render(scene, camera);
  window.info = { calls: model.children.length, tris: renderer.info.render.triangles, size: box.getSize(new THREE.Vector3()).toArray() };
  window.ready = true;
} else {
  // A grid of boxes with streets, leaving room round the landmarks.
  const spots = (landmarks as Landmark[]).map((l) => [lonToX(l.lon), latToZ(l.lat)]);
  const boxes = new Map<string, number>();
  const cell = 40;
  for (let i = -40; i < 40; i++) for (let k = -55; k < 40; k++) {
    const x = i * cell + 20, z = k * cell + 20;
    if (x > 320 || spots.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 120)) continue;
    boxes.set(`${i}_${k}`, 6 + ((Math.abs(i * 73 + k * 151) % 17) ** 2) / 8);
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes.size);
  const dummy = new THREE.Object3D();
  const tints = [0xf1ead9, 0xe9d3a8, 0xd8a58c, 0xbfd3c4, 0xc7d4e0, 0xbdb6aa];
  let n = 0;
  for (const [key, h] of boxes) {
    const [i, k] = key.split("_").map(Number);
    dummy.position.set(i * cell + 20, h / 2, k * cell + 20);
    dummy.scale.set(26, h, 26);
    dummy.updateMatrix();
    mesh.setMatrixAt(n, dummy.matrix);
    mesh.setColorAt(n++, new THREE.Color(tints[Math.abs(i * 7 + k * 13) % tints.length]));
  }
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);

  const layer = new LandmarkLayer(scene, landmarks as Landmark[], [{ en: "Triplicane", ta: "திருவல்லிக்கேணி", x: -600, z: -400, rank: 1 }]);
  const world: HeightQuery = {
    groundHeight: () => 0,
    obstacleHeight: (x, z) => {
      const i = Math.floor(x / cell), k = Math.floor(z / cell);
      const inside = Math.abs(x - i * cell - 20) < 13 && Math.abs(z - k * cell - 20) < 13;
      return Math.max(inside ? boxes.get(`${i}_${k}`) ?? 0 : 0, layer.obstacleHeight(x, z, flat));
    },
  };

  const start = { ...START_FLIGHT };
  for (const key of ["x", "y", "z", "speed"] as const) if (q.has(key)) start[key] = Number(q.get(key));
  if (q.has("speed")) start.targetSpeed = start.speed;
  if (q.has("h")) start.heading = (Number(q.get("h")) * Math.PI) / 180;
  const drone = new Drone(start);
  const model = new DroneModel();
  scene.add(model.object);
  const input = new Input(renderer.domElement);
  const rig = new CameraRig(camera);
  rig.mode = (q.get("cam") as CameraMode) ?? "chase";
  rig.snap(drone.state);
  const sound = new Sound();
  addEventListener("pointerdown", () => sound.start());
  addEventListener("keydown", () => sound.start());
  layer.setLanguage((q.get("lang") as LabelLanguage) ?? "both");
  layer.onDiscover = (l) => { console.log("discovered", l.en); sound.chime(); };
  if (q.has("found")) q.get("found")!.split(",").forEach((id) => layer.discovered.add(id));
  const modes: CameraMode[] = ["chase", "nose", "down"];
  input.on("camera", () => { rig.mode = modes[(modes.indexOf(rig.mode) + 1) % 3]; });
  let labels = true;
  input.on("labels", () => layer.setVisible((labels = !labels)));

  let last = performance.now(), frames = 0;
  const tick = (now: number) => {
    const dt = q.has("still") ? 0.1 : Math.min(0.1, (now - last) / 1000);
    last = now;
    const c = input.read(dt);
    drone.update(dt, c, world);
    rig.update(dt, drone.state, c, world, input.zoom);
    model.object.visible = rig.showDrone;
    model.update(dt, drone.state, night);
    layer.update(dt, camera, drone.state, world, night);
    sound.update(drone.state, drone.agl, c, night);
    lightAt(drone.state.x, drone.state.z);
    renderer.render(scene, camera);
    window.info = { calls: renderer.info.render.calls, state: drone.state, zoom: input.zoom, mode: rig.mode };
    if (++frames === 30) window.ready = true;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

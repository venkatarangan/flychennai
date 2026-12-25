import { Photo, type PhotoInfo } from "./ui/photo.ts";
import "@fontsource/mukta-malar/latin-400.css";
import "@fontsource/mukta-malar/latin-600.css";
import "@fontsource/mukta-malar/latin-700.css";
import "@fontsource/mukta-malar/tamil-700.css";
import "@fontsource/mukta-malar/tamil-400.css";
import "@fontsource/mukta-malar/tamil-600.css";
import "@fontsource/baloo-thambi-2/latin-700.css";
import "@fontsource/baloo-thambi-2/tamil-700.css";
import "./styles.css";

import * as THREE from "three";
import { clamp, lonToX, latToZ, WORLD_RADIUS } from "./core/geo.ts";
import {
  CATEGORIES, SPEED_PRESETS, START_FLIGHT, TIME_PRESETS,
  type AreaName, type CameraMode, type ControlInput, type FlightState, type HeightQuery, type Landmark, type QualityId, type SaveFile, type SavePoint, type SessionState, type Settings, type TimeId, type Trip,
} from "./core/types.ts";
import landmarkData from "./landmarks/landmarks.json";
import { RoadNames, type RoadFile } from "./landmarks/RoadNames.ts";
import { LandmarkLayer } from "./landmarks/LandmarkLayer.ts";
import { World } from "./world/World.ts";
import { Drone } from "./flight/Drone.ts";
import { DroneModel } from "./flight/DroneModel.ts";
import { Input, type InputAction } from "./flight/Input.ts";
import { Circle, surprise } from "./flight/Circle.ts";
import { Travel } from "./flight/Travel.ts";
import { Finder } from "./landmarks/find.ts";
import { sharedId } from "./landmarks/links.ts";
import { CameraRig } from "./flight/CameraRig.ts";
import { Sound } from "./audio/Sound.ts";
import { SaveStore, cleanSettings, exportSave, mergeSaves, parseImport, pathSegments, LIMITS, type StorageLike } from "./storage/save.ts";
import { TripRecorder, newId } from "./storage/trip.ts";
import type { App, MapInfo } from "./ui/app.ts";
import { UI } from "./ui/ui.ts";

import { coastProfile, placeMood } from "./ui/mood.ts";

type Level = Exclude<QualityId, "auto">;
const LEVELS: Level[] = ["low", "medium", "high"];
const CAMERAS: CameraMode[] = ["chase", "nose", "down"];
const CAMERA_NAMES: Record<CameraMode, string> = { chase: "Following the drone", nose: "From the drone", down: "Looking straight down" };

const root = document.getElementById("ui")!;
const canvas = document.getElementById("view") as HTMLCanvasElement;

function localStore(): StorageLike | null {
  try {
    const s = window.localStorage;
    s.getItem("flychennai:v1");
    return s;
  } catch { return null; }
}

function cannotRun(text: string): void {
  const box = document.createElement("div");
  box.className = "notice";
  box.setAttribute("role", "alert");
  const p = document.createElement("p");
  p.textContent = text;
  box.append(p);
  root.append(box);
}

function boot(): void {
  if (!document.createElement("canvas").getContext("webgl2")) {
    cannotRun("FlyChennai needs WebGL 2, which this browser or device does not offer. Try a recent Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.");
    return;
  }
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch {
    cannotRun("The 3D graphics could not start. Close other tabs and reload the page.");
    return;
  }
  void run(renderer);
}

async function run(renderer: THREE.WebGLRenderer): Promise<void> {
  const landmarks = landmarkData as unknown as Landmark[];
  const known = new Set(landmarks.map((l) => l.id));
  const places = landmarks.map((l) => ({ l, x: lonToX(l.lon), z: latToZ(l.lat) }));
  const store = new SaveStore(localStore(), known);
  const loaded = store.load();
  let data: SaveFile = loaded.data;

  const dataBase = new URL("data/", document.baseURI).href;
  const json = async <T>(file: string): Promise<T> => {
    const r = await fetch(dataBase + file);
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return (await r.json()) as T;
  };
  const areas = await json<AreaName[]>("areas.json").catch(() => [] as AreaName[]);
  let map: MapInfo | null = null;
  let isro = false;
  /** Easting of the shore by northing, read off the map picture; null until it has loaded. */
  let coast: ((z: number) => number) | null = null;
  void json<{ map: { file: string; x0: number; z0: number; size: number }; sat?: PhotoInfo }>("manifest.json").then((m) => {
    isro = !!m.sat?.fine;
    ui.hud.setIsro(isro);
    const image = new Image();
    image.addEventListener("load", () => { coast = coastProfile(image, m.map); });
    image.src = dataBase + m.map.file;
    map = { image, x0: m.map.x0, z0: m.map.z0, size: m.map.size, photo: m.sat?.core ? new Photo(dataBase, m.sat) : null };
  }).catch(() => { /* the minimap stays plain */ });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 30000);
  const world = new World(scene, renderer, dataBase);
  world.setPhoto(store.display.ground === "photo");
  const drone = new Drone({ ...START_FLIGHT });
  const model = new DroneModel();
  scene.add(model.object);
  model.object.visible = false;
  const rig = new CameraRig(camera);
  const input = new Input(canvas);
  const sound = new Sound();
  const marks = new LandmarkLayer(scene, landmarks, areas);
  const roads = new RoadNames(scene);
  const recorder = new TripRecorder();
  /** The city and the landmark models together, so the drone clears both. */
  const heights: HeightQuery = {
    groundHeight: (x, z) => world.groundHeight(x, z),
    obstacleHeight: (x, z) => Math.max(world.obstacleHeight(x, z), marks.obstacleHeight(x, z, world)),
  };
  for (const id of Object.keys(data.discovered)) marks.discovered.add(id);

  let flying = false;
  let ready = false;
  let lost = false;
  let timeChanged = 0;
  let shownDrone = "", shownSound = "", soundTime = "";
  let pointer = store.pointer;
  let display = store.display;
  let wasNearEdge = false;
  let writeWarned = false;
  let saveTimer = 0;
  let shownTime: TimeId | null = null;

  // --- Picture quality ---
  const coarse = matchMedia("(pointer: coarse)").matches;
  const smallMemory = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 3;
  let autoLevel: Level = coarse || smallMemory ? "low" : "medium";
  let ceiling = LEVELS.length - 1;
  let shownLevel: Level | null = null;
  let sum = 0, frames = 0, slow = 0, quick = 0;

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, world.qualityProfile.pixelRatio));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / Math.max(1, innerHeight);
    camera.updateProjectionMatrix();
  };
  const applyQuality = () => {
    const level = data.settings.quality === "auto" ? autoLevel : data.settings.quality;
    if (level === shownLevel) return;
    shownLevel = level;
    world.setQuality(level);
    resize();
  };
  /** Averages frame time over about three seconds and steps with a margin, so it does not flap. */
  const measure = (seconds: number) => {
    if (data.settings.quality !== "auto" || world.pendingNear) { sum = frames = 0; return; }
    sum += seconds;
    frames++;
    if (sum < 3) return;
    const ms = (sum / frames) * 1000;
    sum = frames = 0;
    slow = ms > 28 ? slow + 1 : 0;
    quick = ms < 17.8 ? quick + 1 : 0;
    const at = LEVELS.indexOf(autoLevel);
    if (slow >= 2 && at > 0) {
      ceiling = at - 1;
      autoLevel = LEVELS[at - 1];
      slow = quick = 0;
    } else if (quick >= 4 && at < ceiling) {
      autoLevel = LEVELS[at + 1];
      slow = quick = 0;
    }
    applyQuality();
  };

  const applySettings = () => {
    const s = data.settings;
    if (s.time !== shownTime) {
      world.setTime(s.time, shownTime === null);
      shownTime = s.time;
      timeChanged = performance.now();
    }
    applyQuality();
    if (s.drone !== shownDrone) {
      shownDrone = s.drone;
      model.setLook(s.drone);
    }
    if (s.sound !== shownSound) sound.setStyle((shownSound = s.sound));
    if (s.time !== soundTime) sound.setTime((soundTime = s.time));
    rig.mode = s.camera;
    marks.setLanguage(s.labels);
    roads.setLanguage(s.labels);
    marks.setVisible(flying && s.showLabels);
    sound.setMuted(s.muted);
    sound.setVolume(s.volume);
    input.invertClimb = s.invertClimb;
    ui.hud.setTime(s.time);
    ui.hud.setMuted(s.muted);
    ui.hud.setKit(s.drone, s.sound);
  };

  // --- Saving ---
  const session = (): SessionState => ({
    savedAt: new Date().toISOString(), flight: { ...drone.state }, time: data.settings.time,
    camera: data.settings.camera, trip: recorder.snapshot(),
  });
  const write = (next: SaveFile): string => {
    const r = store.write(next);
    if (!r.ok) {
      if (!writeWarned) ui.toast("Could not save", r.error, "", 8);
      writeWarned = true;
      return r.error;
    }
    writeWarned = false;
    data = r.data;
    if (r.trimmed) ui.toast("Storage is nearly full", "The paths of your oldest trips were dropped.", "", 6);
    return "";
  };
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (flying) data.session = session();
    write(data);
  };
  const persistSoon = () => { if (!saveTimer) saveTimer = window.setTimeout(persist, 400); };

  const addTrip = (trip: Trip | null) => {
    if (!trip) return;
    data.trips = [trip, ...data.trips.filter((t) => t.id !== trip.id)]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, LIMITS.trips);
  };
  /** Ends whatever trip is open, whether it is being flown or waiting to be continued. */
  const closeTrip = () => {
    if (flying) addTrip(recorder.finish());
    else if (data.session?.trip) {
      const old = new TripRecorder();
      old.restore(data.session.trip);
      addTrip(old.finish());
      data.session = { ...data.session, trip: null };
    }
  };

  // --- Flying ---
  /** Set while the drone flies round a place, or to one, by itself. */
  let circle: Circle | null = null;
  let travel: Travel | null = null;
  let finder: Finder | null = null;
  /** The first-flight tips wait until the player is the one flying. */
  let tipsDue = false;
  const recent: string[] = [];
  const place = (flight: FlightState) => {
    circle = travel = null;
    drone.set(flight);
    rig.snap(drone.state);
    wasNearEdge = drone.nearEdge;
  };
  const takeOff = (flight: FlightState, trip: Trip | null) => {
    const firstFlight = !flying && !data.session && !data.trips.length;
    place(flight);
    recorder.restore(trip);
    const wasFlying = flying;
    flying = true;
    sound.start();
    ui.showFlight();
    applySettings();
    syncModal(false);
    if (!wasFlying && firstFlight) tipsDue = true;
    persist();
  };
  const newFlight = (flight: FlightState) => {
    closeTrip();
    takeOff(flight, null);
  };

  const area = (x: number, z: number) => marks.nearestArea(x, z) ?? null;
  const placeName = (x: number, z: number) => {
    let best = "", bestD = 400;
    for (const p of places) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) { bestD = d; best = p.l.en; }
    }
    return best || area(x, z)?.en || "Chennai";
  };
  const still = (x: number, y: number, z: number, heading: number): FlightState =>
    ({ x, y, z, heading, speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0 });

  /** Where to appear for a place: 350 m off, facing it, on the side the drone is on, or from the west if it is already there. */
  const approach = (l: Landmark, from: { x: number; z: number }): FlightState => {
    const lx = lonToX(l.lon), lz = latToZ(l.lat);
    let dx = from.x - lx, dz = from.z - lz;
    const len = Math.hypot(dx, dz);
    if (len < 50) { dx = -1; dz = 0; } else { dx /= len; dz /= len; }
    let x = lx + dx * 350, z = lz + dz * 350;
    if (Math.hypot(x, z) > WORLD_RADIUS - 600) { x = lx - dx * 350; z = lz - dz * 350; }
    const y = Math.max(l.h + 70, world.groundHeight(x, z) + 90, heights.obstacleHeight(x, z) + 30);
    return still(x, clamp(y, 3, 600), z, Math.atan2(lx - x, -(lz - z)));
  };

  const app: App = {
    landmarks,
    get map() { return map; },
    data: () => data,
    flight: () => drone.state,
    agl: () => drone.agl,
    flying: () => flying,
    trail: () => (flying ? recorder.path : data.session?.trip?.path ?? []),
    tripDistance: () => recorder.distanceM,
    get isro() { return isro; },
    pointerOn: () => pointer,
    setPointer: (on) => { pointer = on; store.setPointer(on); },
    display: () => ({ ...display, hide: display.hide ?? (coarse || ui.isTouch ? 5 : 0) }),
    setDisplay: (patch) => { display = { ...display, ...patch }; store.setDisplay(display); roads.setChoice(display.roads); world.setPhoto(display.ground === "photo"); },
    setSpeed: (v) => {
      circle = null;
      // On the way somewhere the speed buttons only change how fast; Stop ends it.
      if (travel && v > 1) { travel.cruise = v; return; }
      travel = null;
      drone.setTargetSpeed(v);
    },
    area,
    placeName,
    click: () => { sound.start(); sound.click(); },

    startMarina: () => newFlight({ ...START_FLIGHT }),
    continueFlight: () => {
      const s = data.session;
      if (!s) return;
      // The time and camera stay as set, which may be after this flight was kept.
      takeOff({ ...s.flight, speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0 }, s.trip);
    },
    jumpTo: (l) => {
      const from = drone.state, to = approach(l, from);
      recorder.jump(from);
      place(to);
      persist();
      ui.toast(l.en, "", l.ta);
    },
    circle: (l) => {
      if (flying) app.jumpTo(l); else newFlight(approach(l, { x: 1e5, z: 0 }));
      const x = lonToX(l.lon), z = latToZ(l.lat), ground = Math.max(0, world.groundHeight(x, z));
      // Lower than a plain visit, so the place fills more of the view. Anything in the way is climbed over.
      const s = drone.state;
      drone.set({ ...s, y: Math.max(ground + Math.max(l.h + 35, 60), heights.obstacleHeight(s.x, s.z) + 20) });
      rig.snap(drone.state);
      circle = new Circle(l.id, x, z, clamp(l.r * 0.7, 70, 130), l.h * 0.4);
      ui.toast(l.en, "Steer whenever you like to take over", l.ta, 4);
      recent.push(l.id);
      if (recent.length > 12) recent.shift();
    },
    finder: () => {
      if (finder) return finder;
      const made = new Finder(landmarks, areas, roads.data, (x, z) => area(x, z)?.en ?? "");
      // Kept once the roads are in it; they load last.
      if (roads.data) finder = made;
      return made;
    },
    bound: () => travel && { name: travel.to.name, x: travel.to.x, z: travel.to.z },
    flyTo: (t) => {
      if (!flying) { if (t.place) app.circle(t.place); return; }
      const high = t.place?.h ?? 0, d = Math.hypot(t.x - drone.state.x, t.z - drone.state.z);
      circle = null;
      travel = new Travel({
        name: t.en, x: t.x, z: t.z, along: t.along,
        short: t.place ? clamp(high * 1.1 + 45, 60, 130) : 0,
        height: t.place ? Math.max(high + 25, 55) : t.kind === "road" ? 60 : 110,
        mid: high * 0.4,
      }, SPEED_PRESETS.cruise);
      const min = Math.max(1, Math.round(d / SPEED_PRESETS.cruise / 60));
      ui.toast(`Flying to ${t.en}`, `${d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`}, about ${min} min. Steer to take over.`, "", 3);
    },
    surprise: () => { app.circle(surprise(landmarks, data.discovered, recent)); },
    shared: landmarks.find((l) => l.id === sharedId(location.hash)) ?? null,
    endTrip: () => { addTrip(recorder.finish()); persist(); },

    updateSettings: (patch: Partial<Settings>) => {
      data.settings = cleanSettings({ ...data.settings, ...patch });
      applySettings();
      persistSoon();
    },
    setTime: (id) => app.updateSettings({ time: id }),
    cycleCamera: () => {
      const next = CAMERAS[(CAMERAS.indexOf(data.settings.camera) + 1) % CAMERAS.length];
      app.updateSettings({ camera: next });
      ui.toast(CAMERA_NAMES[next], "", "", 1.6);
    },
    toggleMute: () => { app.updateSettings({ muted: !data.settings.muted }); sound.start(); },

    createSave: (name) => {
      const point: SavePoint = { ...session(), id: newId(), name: name.trim().slice(0, LIMITS.name) || placeName(drone.state.x, drone.state.z) };
      data.saves = [point, ...data.saves].slice(0, LIMITS.saves);
      persist();
      if (!writeWarned) ui.toast("Saved", point.name);
    },
    loadSave: (id) => {
      const s = data.saves.find((x) => x.id === id);
      if (!s) return;
      closeTrip();
      // A trip that has already been kept is not flown a second time under the same record.
      const trip = s.trip && !data.trips.some((t) => t.id === s.trip!.id) ? s.trip : null;
      data.settings.time = s.time;
      data.settings.camera = s.camera;
      takeOff({ ...s.flight, speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0 }, trip);
    },
    renameSave: (id, name) => {
      data.saves = data.saves.map((s) => (s.id === id && name.trim() ? { ...s, name: name.trim().slice(0, LIMITS.name) } : s));
      persist();
    },
    deleteSave: (id) => { data.saves = data.saves.filter((s) => s.id !== id); persist(); },
    renameTrip: (id, name) => {
      data.trips = data.trips.map((t) => (t.id === id ? { ...t, name: name.trim().slice(0, LIMITS.name) } : t));
      persist();
    },
    deleteTrip: (id) => { data.trips = data.trips.filter((t) => t.id !== id); persist(); },
    flyTripStart: (id) => {
      const trip = data.trips.find((t) => t.id === id);
      const s = trip && pathSegments(trip.path)[0];
      if (!s) { ui.toast("This trip has no path left to start from"); return; }
      const heading = s.length > 3 ? Math.atan2(s[3] - s[0], -(s[4] - s[1])) : START_FLIGHT.heading;
      newFlight(still(s[0], Math.max(s[2], 10), s[1], heading));
    },

    exportText: () => {
      if (flying) data.session = session();
      return JSON.stringify(exportSave(data));
    },
    readImport: (text) => parseImport(text, known),
    applyImport: (incoming, mode) => {
      if (flying) data.session = session();
      const error = write(mergeSaves(data, incoming, mode));
      if (error) return error;
      marks.discovered.clear();
      for (const id of Object.keys(data.discovered)) marks.discovered.add(id);
      applySettings();
      return "";
    },
  };

  /** Full-screen dialogs pause the flight and the sound, except on a page that previews sound. */
  const syncModal = (open: boolean, live = false) => {
    input.enabled = flying && !open;
    if (!document.hidden && (live || (flying && !open))) sound.resume(); else sound.suspend();
  };
  const ui = new UI(root, app, syncModal);
  ui.hud.setNorth(display.north);
  input.setZoom(display.zoom);
  ui.touch.connect(input);
  input.enabled = false;

  marks.onDiscover = (l) => {
    if (data.discovered[l.id]) return;
    data.discovered[l.id] = new Date().toISOString();
    sound.chime();
    const n = Object.keys(data.discovered).length;
    const kind = landmarks.filter((x) => x.cat === l.cat);
    const got = kind.filter((x) => data.discovered[x.id]).length;
    const name = CATEGORIES.find((c) => c.id === l.cat)?.en ?? "This kind";
    ui.discovery(l, `${l.blurb}\n${name}: ${got} of ${kind.length}. ${n} of ${landmarks.length} places found.`);
    persistSoon();
  };

  const playing = () => flying && !ui.dialogs.isOpen;
  input.on("camera", () => { if (playing()) app.cycleCamera(); });
  input.on("pause", () => {
    if (ui.dialogs.isOpen) ui.dialogs.pop();
    else if (ui.hud.panelOpen) ui.hud.closePanels();
    else if (flying) ui.openMenu();
  });
  input.on("map", () => { if (playing()) ui.openMap(); });
  input.on("help", () => { if (playing()) ui.openHelp(); });
  input.on("mute", () => { if (playing()) app.toggleMute(); });
  input.on("save", () => { if (playing()) app.createSave(placeName(drone.state.x, drone.state.z)); });
  input.on("labels", () => {
    if (!playing()) return;
    app.updateSettings({ showLabels: !data.settings.showLabels });
    ui.toast(data.settings.showLabels ? "Place names shown" : "Place names hidden", "", "", 1.6);
  });
  [0, SPEED_PRESETS.slow, SPEED_PRESETS.cruise, SPEED_PRESETS.fast].forEach((v, i) => {
    input.on(`speed${i}` as InputAction, () => { if (playing()) app.setSpeed(v); });
  });
  /** What to go back to after stopping by a tap. */
  let before: { speed: number; circle: Circle | null; travel: Travel | null } = { speed: SPEED_PRESETS.slow, circle: null, travel: null };
  const stop = (): boolean => {
    if (drone.state.targetSpeed < 0.5 && !travel) return false;
    before = { speed: Math.max(drone.state.targetSpeed, 2), circle, travel };
    app.setSpeed(0);
    ui.hud.stopped();
    return true;
  };
  const stopHere = () => { if (stop()) ui.toast("Stopped here", `Double ${ui.isTouch ? "tap" : "click"} to fly on`, "", 2); };
  input.on("halt", () => {
    if (!playing()) return;
    const l = marks.at(input.spot.x, input.spot.y);
    if (l) { stop(); ui.openPlace(l); } else stopHere();
  });
  input.on("hover", () => {
    if (!playing()) return;
    // On a place's name: fly there. Anywhere, while already on the way: stop.
    const l = travel ? null : marks.at(input.spot.x, input.spot.y);
    if (l) {
      app.flyTo({ kind: "place", en: l.en, ta: l.ta, area: "", x: lonToX(l.lon), z: latToZ(l.lat), place: l });
      return;
    }
    if (travel || drone.state.targetSpeed >= 0.5) { stopHere(); return; }
    app.setSpeed(before.speed);
    circle = before.circle;
    travel = before.travel;
    before.circle = before.travel = null;
    ui.toast("Flying on", "", "", 1.4);
  });
  input.on("search", () => { if (playing()) ui.openSearch(); });
  input.on("surprise", () => { if (playing()) app.surprise(); });
  input.on("time", () => {
    if (!playing()) return;
    const next = TIME_PRESETS[(TIME_PRESETS.findIndex((t) => t.id === data.settings.time) + 1) % TIME_PRESETS.length];
    app.setTime(next.id);
    ui.toast(next.en, "", next.ta, 1.8);
  });

  applySettings();
  resize();
  addEventListener("resize", resize);
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true;
    if (flying) persist();
    ui.alert("The graphics stopped. Your flight is saved. Reload the page, then choose Continue.");
  });
  // Not every picture the graphics card held can be rebuilt in place, so start clean from the saved flight.
  canvas.addEventListener("webglcontextrestored", () => ui.alert("The graphics are back. Reload the page, then choose Continue."));
  /** Writes what is not yet written: the flight, a setting changed a moment ago, and the camera distance. */
  const keep = () => {
    const zoom = Math.round(input.zoom * 100) / 100;
    if (zoom !== display.zoom) app.setDisplay({ zoom });
    if (flying || saveTimer) persist();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      ui.touch.release();
      keep();
      sound.suspend();
    } else syncModal(ui.dialogs.isOpen, ui.dialogs.live);
  });
  addEventListener("pagehide", keep);
  setInterval(() => { if (playing() && !document.hidden) keep(); }, 5000);

  // --- Loop ---
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const focus = { x: 0, y: 0, z: 0 };
  /** Far from every landmark: draws their models behind the start screen without discovering any. */
  const nowhere: FlightState = { ...START_FLIGHT, x: 1e7, z: 1e7 };
  let drift = 0, last = performance.now(), idleSince = 0, visit = 0;

  /** A slow sweep from over the sea, down the Marina shoreline towards the lighthouse. */
  const driftCamera = (dt: number) => {
    if (!calm) drift += dt;
    const a = drift * 0.025;
    camera.position.set(560 + Math.sin(a) * 140, 160, -150 - Math.sin(a * 0.7) * 250);
    camera.lookAt(-300, 10, camera.position.z + 1250);
    if (camera.fov !== 62) { camera.fov = 62; camera.updateProjectionMatrix(); }
    focus.x = 0;
    focus.z = camera.position.z + 600;
  };

  const stillSticks: ControlInput = { turn: 0, throttle: 0, climb: 0, boost: false, brake: false, lookX: 0, lookY: 0 };
  /** While the choice page is open the drone is heard as if cruising gently. */
  const preview = () => {
    const s = drone.state;
    sound.update({ ...s, speed: 14, climb: 0 }, flying ? drone.agl : 45, stillSticks, world.nightFactor, placeMood(places, s.x, s.z, flying ? drone.agl : 45, coast));
  };

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const real = (now - last) / 1000;
    if (lost || document.hidden) { last = now; return; }
    if (ready && ui.dialogs.live) preview();
    // Behind a dialog the city is drawn only a few times a second, except while the light changes.
    if (ui.dialogs.isOpen && now - timeChanged > 3000 && now - idleSince < 200) return;
    idleSince = now;
    last = now;
    const dt = Math.min(Math.max(real, 0), 0.1);

    if (!ready) return;
    if (!flying) {
      driftCamera(dt);
      marks.update(dt, camera, nowhere, world, world.nightFactor);
      world.update(dt, camera, focus);
    } else {
      const controls = input.read(dt);
      ui.tick(now);
      if (!ui.dialogs.isOpen) {
        if (circle?.taken(controls)) circle = null;
        if (travel?.taken(controls)) travel = null;
        if (tipsDue && !circle && !travel) { tipsDue = false; ui.hud.showHint(ui.isTouch); }
        if (travel) {
          travel.ground = Math.max(0, world.groundHeight(travel.to.x, travel.to.z));
          const way = travel.steer(drone.state);
          controls.turn = way.turn;
          if (Math.abs(controls.climb) < 0.05) controls.climb = way.climb;
          drone.setTargetSpeed(way.speed);
          if (way.look && rig.mode !== "down") rig.lookAside(way.look.side, way.look.down, dt);
          if (travel.done) {
            ui.toast("You are there", travel.to.name, "", 2.5);
            travel = null;
          }
        } else if (!circle) ui.hud.used(controls);
        else {
          circle.ground = Math.max(0, world.groundHeight(circle.x, circle.z));
          const way = circle.steer(drone.state);
          controls.turn = way.turn;
          drone.setTargetSpeed(circle.speed(drone.state));
          if (circle.looking && rig.mode !== "down") rig.lookAside(way.look, way.down, dt);
        }
        drone.update(dt, controls, heights);
        const s = drone.state;
        rig.update(dt, s, controls, heights, input.zoom);
        recorder.update(s, dt);
        marks.update(dt, camera, s, world, world.nightFactor);
        sound.update(s, drone.agl, controls, world.nightFactor, placeMood(places, s.x, s.z, drone.agl, coast));
        ui.hud.update(dt);
        if (drone.nearEdge && !wasNearEdge) ui.toast("You have reached the edge of the map. Turning back.", "", "", 5);
        wasNearEdge = drone.nearEdge;
        visit -= dt;
        if (visit <= 0) {
          visit = 0.5;
          for (const p of places) if (Math.hypot(p.x - s.x, p.z - s.z) < p.l.r) recorder.visit(p.l.id);
        }
        if (real < 0.5) measure(real);
      }
      model.object.visible = rig.showDrone;
      model.update(dt, drone.state, world.nightFactor);
      focus.x = drone.state.x;
      focus.y = drone.state.y;
      focus.z = drone.state.z;
      world.update(dt, camera, focus);
      if (!ui.dialogs.isOpen) roads.update(dt, camera, drone.agl, world, world.nightFactor, marks.boxes, model.object);
    }
    renderer.render(scene, camera);
  };

  Object.assign(window, { __fly: { drone, world, rig, ui, roads, marks, input, get circle() { return circle; }, get travel() { return travel; } } });
  driftCamera(0);
  requestAnimationFrame((t) => { last = t; frame(t); });
  if (loaded.problem) ui.toast("About your saved data", loaded.problem, "", 10);
  try {
    await world.init((fraction: number, label: string) => ui.start.setProgress(fraction, label), { x: 0, z: 450 });
    ready = true;
    ui.start.setReady();
    // Extra to the game, so it loads last and its absence is no error.
    roads.setChoice(display.roads);
    void json<RoadFile>("roads.json").then((f) => roads.load(f)).catch(() => { /* no road names */ });
  } catch (err) {
    console.error(err);
    ui.start.fail("The city could not be loaded. Check your connection and try again.");
  }
}

boot();

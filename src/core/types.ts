/** Shared contracts between world, flight, landmarks, UI and storage. See docs/DESIGN.md. */
export type TimeId = "dawn" | "morning" | "noon" | "golden" | "dusk" | "night";
export type QualityId = "auto" | "low" | "medium" | "high";
export type CameraMode = "chase" | "nose" | "down";
export type LabelLanguage = "both" | "ta" | "en";

export const TIME_PRESETS: { id: TimeId; en: string; ta: string; clock: string }[] = [
  { id: "dawn", en: "Dawn", ta: "விடியல்", clock: "5:50 am" },
  { id: "morning", en: "Morning", ta: "காலை", clock: "8:30 am" },
  { id: "noon", en: "Noon", ta: "நண்பகல்", clock: "12:15 pm" },
  { id: "golden", en: "Golden hour", ta: "மாலை", clock: "5:20 pm" },
  { id: "dusk", en: "Dusk", ta: "அந்தி", clock: "6:25 pm" },
  { id: "night", en: "Night", ta: "இரவு", clock: "8:30 pm" },
];

/** Heading: radians, 0 = north, clockwise. Forward vector = (sin h, 0, -cos h). */
export interface FlightState {
  x: number; y: number; z: number;
  heading: number;
  /** Actual and commanded ground speed, m/s. */
  speed: number; targetSpeed: number;
  /** Vertical speed, m/s. */
  climb: number;
  /** Visual tilt, radians. */
  pitch: number; roll: number;
}

export interface ControlInput {
  /** -1 left .. 1 right */ turn: number;
  /** -1 slower .. 1 faster (changes targetSpeed; releasing keeps it) */ throttle: number;
  /** -1 down .. 1 up */ climb: number;
  boost: boolean;
  /** Held: bleed speed to a hover. */ brake: boolean;
  /** Camera look offsets for this frame, radians. */ lookX: number; lookY: number;
}

export interface HeightQuery {
  /** Terrain height, metres. Sea is 0. */
  groundHeight(x: number, z: number): number;
  /** Highest solid thing at this point (building top, or ground), metres. */
  obstacleHeight(x: number, z: number): number;
}

export interface Landmark {
  id: string; en: string; ta: string; lon: number; lat: number;
  /** Label height above ground, metres. */ h: number;
  /** Discovery radius, metres. */ r: number;
  /** Custom model id in src/landmarks/models.ts */ model?: string;
  /** Model rotation, degrees clockwise from north. */ heading?: number;
  /** Buildings containing (or within 4 m of) these [lon,lat] points are left out of tiles. */
  suppress?: [number, number][];
  blurb: string;
}

export interface AreaName { en: string; ta: string; x: number; z: number; rank: number }

export interface Settings {
  time: TimeId; quality: QualityId; camera: CameraMode; labels: LabelLanguage;
  showLabels: boolean; muted: boolean; volume: number; invertClimb: boolean;
}

export interface SessionState {
  savedAt: string; flight: FlightState; time: TimeId; camera: CameraMode;
  /** Trip in progress, so Continue carries on the same trip. */ trip: Trip | null;
}
export interface SavePoint extends SessionState { id: string; name: string }

export interface Trip {
  id: string; name: string; startedAt: string; endedAt: string;
  durationS: number; distanceM: number; maxAltM: number; maxSpeed: number;
  /** Flat [x, z, y, ...] whole metres. */ path: number[];
  /** Landmark ids flown over in this trip. */ landmarks: string[];
}

export interface SaveFile {
  app: "flychennai"; schema: 1; exportedAt: string;
  settings: Settings; session: SessionState | null;
  saves: SavePoint[]; trips: Trip[];
  /** landmark id -> ISO date first seen */ discovered: Record<string, string>;
}

export const DEFAULT_SETTINGS: Settings = {
  time: "golden", quality: "auto", camera: "chase", labels: "both",
  showLabels: true, muted: false, volume: 0.6, invertClimb: false,
};

/** Over the shoreline at Marina Beach, looking down the coast towards the lighthouse. */
export const START_FLIGHT: FlightState = {
  x: 150, y: 45, z: 500, heading: (228 * Math.PI) / 180,
  speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0,
};

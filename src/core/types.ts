/** Shared contracts between world, flight, landmarks, UI and storage. See docs/DESIGN.md. */
export type TimeId = "dawn" | "morning" | "noon" | "golden" | "dusk" | "night";
export type QualityId = "auto" | "low" | "medium" | "high";
export type CameraMode = "chase" | "nose" | "down";
export type LabelLanguage = "both" | "ta" | "en";

export type DroneId = "mango" | "auto" | "kingfisher" | "camera";
export type SoundId = "breeze" | "hum" | "raga";
export type CategoryId = "monument" | "temple" | "church" | "mosque" | "station" | "water" | "park" | "learning" | "culture" | "market" | "civic" | "bridge" | "industry";

export const DRONES: { id: DroneId; en: string; ta: string; note: string }[] = [
  { id: "mango", en: "Mango", ta: "மாம்பழம்", note: "The original mango in glasses." },
  { id: "auto", en: "Auto", ta: "ஆட்டோ", note: "A yellow and black auto-rickshaw that flies." },
  { id: "kingfisher", en: "Kingfisher", ta: "மீன்கொத்தி", note: "A blue bird with beating wings." },
  { id: "camera", en: "Camera drone", ta: "கேமரா ட்ரோன்", note: "Slim and white, with a steady camera." },
];
export const SOUNDS: { id: SoundId; en: string; ta: string; note: string }[] = [
  { id: "breeze", en: "Sea breeze", ta: "கடல் காற்று", note: "Soft wind, waves by the shore, birds over parks." },
  { id: "hum", en: "Calm hum", ta: "மெல்லிய ரீங்காரம்", note: "Warm, quiet rotors that lean with your speed." },
  { id: "raga", en: "Evening raga", ta: "மாலை ராகம்", note: "A tanpura drone with slow notes that suit the hour." },
];
/** Set speeds, m/s. */
export const SPEED_PRESETS = { slow: 8, cruise: 20, fast: 40 } as const;
export const CATEGORIES: { id: CategoryId; en: string; ta: string }[] = [
  { id: "monument", en: "Monuments and history", ta: "நினைவுச்சின்னங்கள்" },
  { id: "temple", en: "Temples", ta: "கோயில்கள்" },
  { id: "church", en: "Churches", ta: "தேவாலயங்கள்" },
  { id: "mosque", en: "Mosques and dargahs", ta: "பள்ளிவாசல்கள்" },
  { id: "station", en: "Stations and terminals", ta: "நிலையங்கள்" },
  { id: "water", en: "Beaches, lakes and rivers", ta: "கடற்கரை, ஏரி, ஆறு" },
  { id: "park", en: "Parks and nature", ta: "பூங்காக்கள்" },
  { id: "learning", en: "Learning and libraries", ta: "கல்வி நிலையங்கள்" },
  { id: "culture", en: "Culture and sport", ta: "கலையும் விளையாட்டும்" },
  { id: "market", en: "Markets and malls", ta: "சந்தைகள், வணிக வளாகங்கள்" },
  { id: "civic", en: "Public buildings", ta: "பொதுக் கட்டடங்கள்" },
  { id: "bridge", en: "Bridges and junctions", ta: "பாலங்கள்" },
  { id: "industry", en: "Port and industry", ta: "துறைமுகமும் தொழிலும்" },
];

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

/** What is around the drone, each 0..1, for the sound. */
export interface PlaceMood { coast: number; green: number; temple: number }

export interface HeightQuery {
  /** Terrain height, metres. Sea is 0. */
  groundHeight(x: number, z: number): number;
  /** Highest solid thing at this point (building top, or ground), metres. */
  obstacleHeight(x: number, z: number): number;
}

export interface Landmark {
  id: string; en: string; ta: string; lon: number; lat: number;
  cat: CategoryId;
  /** 1 famous across the city, 2 well known, 3 local. */ rank: 1 | 2 | 3;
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
  drone: DroneId; sound: SoundId;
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
  drone: "mango", sound: "breeze",
};

/** Over the shoreline at Marina Beach, looking down the coast towards the lighthouse. */
export const START_FLIGHT: FlightState = {
  x: 150, y: 45, z: 500, heading: (228 * Math.PI) / 180,
  speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0,
};

/** What the interface may ask of the game. main.ts implements it. */
import type { AreaName, FlightState, Landmark, SaveFile, Settings, TimeId } from "../core/types.ts";
import type { Display } from "../storage/save.ts";
import type { Finder, Target } from "../landmarks/find.ts";
import type { Photo } from "./photo.ts";

export interface MapInfo { image: HTMLImageElement; x0: number; z0: number; size: number; photo: Photo | null }

export interface App {
  readonly landmarks: Landmark[];
  readonly map: MapInfo | null;
  data(): SaveFile;
  flight(): FlightState;
  agl(): number;
  flying(): boolean;
  trail(): number[];
  tripDistance(): number;
  /** True when the satellite picture includes the sharper ISRO-IRS detail. */
  readonly isro: boolean;
  pointerOn(): boolean;
  setPointer(on: boolean): void;
  /** What shows in flight, and for how long. */
  display(): Display & { hide: number };
  setDisplay(patch: Partial<Display>): void;
  area(x: number, z: number): AreaName | null;
  placeName(x: number, z: number): string;

  startMarina(): void;
  continueFlight(): void;
  jumpTo(l: Landmark): void;
  /** Flies slowly round a place until the player takes over. */
  circle(l: Landmark): void;
  /** Flies there from here at cruise speed, and stops. */
  flyTo(t: Target): void;
  finder(): Finder;
  /** Where the drone is flying to by itself, if anywhere. */
  bound(): { name: string; x: number; z: number } | null;
  /** Circles a place picked by chance, starting a flight if none is going. */
  surprise(): void;
  /** The place named in the page's address, if someone shared one. */
  readonly shared: Landmark | null;
  endTrip(): void;

  updateSettings(patch: Partial<Settings>): void;
  setTime(id: TimeId): void;
  cycleCamera(): void;
  /** Speed to hold, m/s. */
  setSpeed(v: number): void;
  toggleMute(): void;

  createSave(name: string): void;
  loadSave(id: string): void;
  renameSave(id: string, name: string): void;
  deleteSave(id: string): void;
  renameTrip(id: string, name: string): void;
  deleteTrip(id: string): void;
  flyTripStart(id: string): void;

  exportText(): string;
  /** Returns an error message, or "" when the data was taken in and saved. */
  applyImport(data: SaveFile, mode: "merge" | "replace"): string;
  readImport(text: string): { ok: true; data: SaveFile } | { ok: false; error: string };

  click(): void;
}

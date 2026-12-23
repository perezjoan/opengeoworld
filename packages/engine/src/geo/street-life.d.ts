import type { Camera, Group } from "three";

/** What `make-population.mjs` writes: where people walk, cars drive and parks are, and how many there are. */
export interface StreetLifeFile {
  /** Middle of each sidewalk or path: x, y, z, x, y, z… in metres; w: how busy. */
  walks: { p: number[]; w: number }[];
  /** Middle of each lane, in driving direction; a, b: [x, z] of its ends where it meets other lanes. */
  lanes: { p: number[]; traffic: number; speed: number; id: number; a: [number, number] | null; b: [number, number] | null }[];
  /** Free spots in parks: x, y, z… and how many people live around each. */
  parkSpots?: number[] | null;
  parkWeights?: number[] | null;
  /** Residents per km2, row by row from the north-west. */
  density?: { x0: number; z0: number; cell: number; cols: number; rows: number; v: number[] } | null;
  leftHand?: boolean;
  scooters?: number;
  counts: { people: number; cars: number; park: number };
}

export interface StreetLife {
  object: Group;
  counts: { people: number; cars: number; park: number };
  update(dt: number, camera: Camera, focus?: { x: number; z: number } | null, walker?: { x: number; y: number; z: number } | null): void;
  dispose(): void;
}

export function createStreetLife(data: Omit<StreetLifeFile, "counts">, counts?: { people?: number; cars?: number; park?: number }): StreetLife;

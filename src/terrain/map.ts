/**
 * A whole generated map: terrain, contours, features and its place on the grid, built once per spec and cached.
 * Lessons, questions and figures name a map by its spec (usually a preset in src/terrain/presets.ts), so the
 * same seed always gives the same sheet.
 */

import { makeTerrain, type Terrain, type TerrainSpec } from './heightmap';
import { terrainContours, type Contour } from './contours';
import { placeFeatures, type FeatureOptions, type MapFeatures } from './features';
import type { Pt } from './geo';

export interface MapSpec {
  terrain: TerrainSpec;
  features?: FeatureOptions;
  /** contour interval, metres: 10 on Israeli 1:50,000 sheets (.claude/sources/facts-2026-12-10.md) */
  interval?: number;
  /** every n-th contour is an index contour: every 100 m on Israeli sheets */
  indexEvery?: number;
  /** grid coordinates (metres) of the map's south-west corner */
  origin?: { e: number; n: number };
  /** the printed scale's denominator: 50 000 for 1:50,000 */
  scale?: number;
}

export interface GeneratedMap {
  spec: MapSpec;
  terrain: Terrain;
  contours: Contour[];
  features: MapFeatures;
  interval: number;
  indexEvery: number;
  origin: { e: number; n: number };
  scale: number;
  /** grid coordinates of a map point */
  toGrid: (p: Pt) => { e: number; n: number };
  /** map point of grid coordinates */
  fromGrid: (e: number, n: number) => [number, number];
}

const cache = new Map<string, GeneratedMap>();

export function buildMap(spec: MapSpec): GeneratedMap {
  const key = JSON.stringify(spec);
  const hit = cache.get(key);
  if (hit) return hit;
  const terrain = makeTerrain(spec.terrain);
  const interval = spec.interval ?? 10;
  const indexEvery = spec.indexEvery ?? 10;
  const origin = spec.origin ?? { e: 200_000, n: 600_000 };
  const m: GeneratedMap = {
    spec,
    terrain,
    contours: terrainContours(terrain, interval, indexEvery),
    features: placeFeatures(terrain, { seed: `${spec.terrain.seed}:features`, ...spec.features }),
    interval,
    indexEvery,
    origin,
    scale: spec.scale ?? 50_000,
    toGrid: (p) => ({ e: origin.e + p[0], n: origin.n + p[1] }),
    fromGrid: (e, n) => [e - origin.e, n - origin.n],
  };
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
  cache.set(key, m);
  return m;
}

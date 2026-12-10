/**
 * Orientation on a generated map: what an observer at a point sees (azimuth, distance, vertical angle and whether
 * each landmark is in view), how a map is oriented, and how a position is fixed from bearings: resection
 * (חיתוך לאחור), intersection (חיתוך קדימה) and a line of position (קו מיקום).
 *
 * MODEL SPECIFICATION
 *   System      A generated map (src/terrain/map.ts), plane geometry in metres (x east, y north, grid north = +y).
 *               An observer's eye stands `eye` metres (default 1.7) above the ground. A landmark is a map feature
 *               that stands `height` metres above the ground at its point: a village 8 m (its roofs), a water
 *               tower 20 m, an antenna 40 m, a lone building 8 m, a ruin 3 m, a trig point 1.5 m, a peak 0 m.
 *   Dynamics    - Sighting: grid azimuth and horizontal distance from the observer (src/terrain/geo.ts); vertical
 *                 angle atan((z_top − z_eye) / d); in view when the straight sightline from the eye to the
 *                 landmark's top clears the ground (lineOfSight, src/terrain/relief.ts).
 *               - A bearing taken in the field is magnetic; on the map it becomes grid by adding the declination
 *                 (θ_grid = θ_mag + δ, src/terrain/compass.ts). The observer lies on the line through the landmark
 *                 in the back azimuth θ_grid ± 180°.
 *               - Resection: the observer is where two such lines cross; three lines cross in three points (the
 *                 triangle of error), and the fix is its centroid. Intersection: the same with forward azimuths
 *                 drawn from two known stations to an unknown object. Line of position: one back-azimuth line
 *                 crossed with a linear feature the observer stands on (a road, a wadi).
 *               - Cut: the acute angle between two lines, 0–90°. A cut under 30° (lines closer than 30° to
 *                 parallel) turns a 1° reading error into a large error along the lines.
 *               - Map orientation: a map is oriented when its grid north points to grid north on the ground. A
 *                 map turned so that its north points to azimuth ρ has orientation error ρ (signed, −180..180]).
 *                 A compass laid on it shows the needle at δ − ρ from the map's north–south lines.
 *   Boundary    Sightlines end at the map edge; landmarks off the sheet are not considered.
 *   Ignored     Earth curvature and refraction (under 3 m at 6 km), haze (the figures add it), trees and
 *               buildings as obstacles (only the bare ground blocks a sightline).
 *   Valid when  Distances up to the sheet's size (≤ 7.5 km).
 *   Failure     Near-parallel lines (cut < 1°) have no usable crossing: the functions return null for them.
 *   modes
 */

import type { GeneratedMap } from './map';
import { angleDiff, azimuth, dist, norm360, travel, type Pt } from './geo';
import { lineOfSight } from './relief';
import { ISRAEL_DECLINATION_DEG, magneticToGrid } from './compass';

export type LandmarkKind = 'village' | 'trig' | 'peak' | 'antenna' | 'watertower' | 'building' | 'ruin' | 'spring';

export interface Landmark {
  id: string;
  kind: LandmarkKind;
  /** the name printed on the map, if any */
  name?: string;
  /** Hebrew label: the printed name, or what the object is (with the printed height of an unnamed peak) */
  label: string;
  at: Pt;
  /** ground height at the point, metres */
  z: number;
  /** the object's height above the ground, metres */
  height: number;
}

export const LANDMARK_HEIGHT: Record<LandmarkKind, number> = {
  village: 8,
  trig: 1.5,
  peak: 0,
  antenna: 40,
  watertower: 20,
  building: 8,
  ruin: 3,
  spring: 0,
};

export const KIND_HE: Record<LandmarkKind, string> = {
  village: 'יישוב',
  trig: 'נקודת טריג',
  peak: 'פסגה',
  antenna: 'אנטנה',
  watertower: 'מגדל מים',
  building: 'מבנה בודד',
  ruin: 'חורבה',
  spring: 'מעיין',
};

const landmarkCache = new WeakMap<GeneratedMap, Landmark[]>();

/** Every landmark of a map: villages first, then its point features, in the map's own order. */
export function landmarks(m: GeneratedMap): Landmark[] {
  const hit = landmarkCache.get(m);
  if (hit) return hit;
  const t = m.terrain;
  const out: Landmark[] = [];
  for (const v of m.features.villages) {
    out.push({ id: v.id, kind: 'village', name: v.name, label: v.name, at: v.at, z: t.at(v.at[0], v.at[1]), height: LANDMARK_HEIGHT.village });
  }
  for (const p of m.features.points) {
    const kind = p.kind as LandmarkKind;
    // a water tower stands beside village k (features.ts): name it after its village, as two may be in view
    const tower = kind === 'watertower' ? m.features.villages[Number(p.id.split('-')[1]) - 1] : undefined;
    const label = p.name ?? (tower ? `מגדל המים ב${tower.name}` : kind === 'peak' && p.z !== undefined ? `${KIND_HE.peak} ${p.z}` : KIND_HE[kind]);
    out.push({ id: p.id, kind, name: p.name, label, at: p.at, z: t.at(p.at[0], p.at[1]), height: LANDMARK_HEIGHT[kind] });
  }
  landmarkCache.set(m, out);
  return out;
}

export const landmarkById = (m: GeneratedMap, id: string): Landmark | undefined => landmarks(m).find((l) => l.id === id);

export interface Sighting {
  landmark: Landmark;
  /** grid azimuth from the observer, degrees */
  gridAz: number;
  /** magnetic azimuth (what a compass reads), degrees */
  magAz: number;
  /** horizontal distance, metres */
  distance: number;
  /** vertical angle to the landmark's top, degrees (positive: above the eye) */
  elevation: number;
  /** the sightline to the landmark's top clears the ground */
  visible: boolean;
}

/** What an observer at `at` sees of one landmark. */
export function sight(m: GeneratedMap, at: Pt, lm: Landmark, eye = 1.7, decl = ISRAEL_DECLINATION_DEG): Sighting {
  const d = dist(at, lm.at);
  const zEye = m.terrain.at(at[0], at[1]) + eye;
  const gridAz = azimuth(at, lm.at);
  const elevation = d > 0 ? (Math.atan2(lm.z + lm.height - zEye, d) * 180) / Math.PI : 0;
  return { landmark: lm, gridAz, magAz: norm360(gridAz - decl), distance: d, elevation, visible: d < 1 || inView(m, at, lm, eye) };
}

/** A hilltop is seen when a point 5 m above the summit is; a village when the roof of any of its buildings is. */
function inView(m: GeneratedMap, at: Pt, lm: Landmark, eye: number): boolean {
  const los = (p: Pt, h: number) => lineOfSight(m.terrain, at, p, { eyeHeight: eye, targetHeight: h, step: 10 }).visible;
  if (lm.kind === 'village') {
    const v = m.features.villages.find((x) => x.id === lm.id);
    const pts = v ? v.buildings.map((b) => b.at) : [lm.at];
    const stride = Math.max(1, Math.floor(pts.length / 8));
    for (let i = 0; i < pts.length; i += stride) if (los(pts[i], lm.height)) return true;
    return false;
  }
  return los(lm.at, lm.kind === 'peak' || lm.kind === 'trig' ? HILLTOP : Math.max(lm.height, 0.5));
}

/** Height above a summit the eye must see to see the hilltop, metres. */
export const HILLTOP = 5;

/** Every landmark as seen from `at` (the observer's own spot excluded), sorted by grid azimuth. */
export function sightings(m: GeneratedMap, at: Pt, eye = 1.7, decl = ISRAEL_DECLINATION_DEG): Sighting[] {
  return landmarks(m)
    .filter((l) => dist(at, l.at) > 60)
    .map((l) => sight(m, at, l, eye, decl))
    .sort((a, b) => a.gridAz - b.gridAz);
}

/** The visible landmark nearest in azimuth to `gridAz`, within `tol` degrees, or null. */
export function landmarkInSight(list: Sighting[], gridAz: number, tol = 2.5): Sighting | null {
  let best: Sighting | null = null;
  let bestD = tol;
  for (const s of list) {
    if (!s.visible) continue;
    const d = angleDiff(s.gridAz, gridAz);
    if (d <= bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// lines and fixes

export interface BearingLine {
  /** the point the line is drawn through: a landmark (resection) or a station (intersection) */
  through: Pt;
  /** grid azimuth of the line's direction away from `through`, toward the unknown point */
  dir: number;
}

/** Where two lines cross (each extends both ways), or null when they are within 1° of parallel. */
export function crossLines(a: BearingLine, b: BearingLine): Pt | null {
  const ra = (a.dir * Math.PI) / 180;
  const rb = (b.dir * Math.PI) / 180;
  const ua: Pt = [Math.sin(ra), Math.cos(ra)];
  const ub: Pt = [Math.sin(rb), Math.cos(rb)];
  const den = ua[0] * ub[1] - ua[1] * ub[0];
  if (Math.abs(den) < Math.sin(Math.PI / 180)) return null;
  const dx = b.through[0] - a.through[0];
  const dy = b.through[1] - a.through[1];
  const s = (dx * ub[1] - dy * ub[0]) / den;
  return [a.through[0] + s * ua[0], a.through[1] + s * ua[1]];
}

/** The acute angle between two lines of the given directions, degrees in [0, 90]. */
export function cutAngle(dirA: number, dirB: number): number {
  const d = angleDiff(dirA, dirB);
  return Math.min(d, 180 - d);
}

/** A cut is good when the lines meet at 30° or more (between 30° and 150°). */
export const GOOD_CUT_DEG = 30;

/** The back-azimuth line of a magnetic bearing taken from the observer to a landmark. */
export function resectionLine(landmark: Pt, magAz: number, decl = ISRAEL_DECLINATION_DEG): BearingLine {
  return { through: landmark, dir: norm360(magneticToGrid(magAz, decl) + 180) };
}

/** The forward line of a magnetic bearing taken from a known station to an unknown object. */
export function intersectionLine(station: Pt, magAz: number, decl = ISRAEL_DECLINATION_DEG): BearingLine {
  return { through: station, dir: magneticToGrid(magAz, decl) };
}

export interface Fix {
  /** every pairwise crossing, in the order (0,1), (0,2), (1,2), … (null: near-parallel) */
  crossings: (Pt | null)[];
  /** the fix: the single crossing of two lines, or the centroid of the crossings of three or more */
  at: Pt | null;
  /** the longest distance between two crossings: the size of the triangle of error (0 for two lines) */
  spread: number;
  /** the smallest cut between any two lines, degrees */
  worstCut: number;
}

/** Cross every pair of lines and summarise the fix. */
export function fixFromLines(lines: BearingLine[]): Fix {
  const crossings: (Pt | null)[] = [];
  let worstCut = 90;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      crossings.push(crossLines(lines[i], lines[j]));
      worstCut = Math.min(worstCut, cutAngle(lines[i].dir, lines[j].dir));
    }
  }
  const ok = crossings.filter((c): c is Pt => c !== null);
  let at: Pt | null = null;
  if (ok.length) at = [ok.reduce((s, p) => s + p[0], 0) / ok.length, ok.reduce((s, p) => s + p[1], 0) / ok.length];
  let spread = 0;
  for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) spread = Math.max(spread, dist(ok[i], ok[j]));
  return { crossings, at, spread, worstCut: lines.length > 1 ? worstCut : 0 };
}

/** Resection from magnetic bearings to identified landmarks. */
export function resection(bearings: { landmark: Pt; magAz: number }[], decl = ISRAEL_DECLINATION_DEG): Fix {
  return fixFromLines(bearings.map((b) => resectionLine(b.landmark, b.magAz, decl)));
}

/** Intersection: magnetic bearings from known stations to one unknown object. */
export function intersection(bearings: { station: Pt; magAz: number }[], decl = ISRAEL_DECLINATION_DEG): Fix {
  return fixFromLines(bearings.map((b) => intersectionLine(b.station, b.magAz, decl)));
}

/**
 * Line of position: where the back-azimuth ray from a landmark (a bearing to it of `magAz`) crosses a polyline the
 * observer stands on. Returns every crossing, nearest to the landmark first, with the angle of the cut.
 */
export function lineOfPosition(way: readonly Pt[], landmark: Pt, magAz: number, decl = ISRAEL_DECLINATION_DEG): { at: Pt; cut: number; fromLandmark: number }[] {
  const line = resectionLine(landmark, magAz, decl);
  const r = (line.dir * Math.PI) / 180;
  const u: Pt = [Math.sin(r), Math.cos(r)];
  const out: { at: Pt; cut: number; fromLandmark: number }[] = [];
  for (let i = 1; i < way.length; i++) {
    const p = way[i - 1];
    const q = way[i];
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    const den = u[0] * ey - u[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const dx = p[0] - landmark[0];
    const dy = p[1] - landmark[1];
    const s = (dx * ey - dy * ex) / den; // along the ray
    const t = (dx * u[1] - dy * u[0]) / den; // along the segment
    if (s <= 0 || t < 0 || t > 1) continue;
    const at: Pt = [landmark[0] + s * u[0], landmark[1] + s * u[1]];
    out.push({ at, cut: cutAngle(line.dir, azimuth(p, q)), fromLandmark: s });
  }
  return out.sort((a, b) => a.fromLandmark - b.fromLandmark);
}

/** Where a fix lands if the bearing to the second landmark is read `errDeg` wrong: the error of a cut, metres. */
export function fixErrorForReadingError(observer: Pt, a: Pt, b: Pt, errDeg: number, decl = ISRAEL_DECLINATION_DEG): number {
  const magA = norm360(azimuth(observer, a) - decl);
  const magB = norm360(azimuth(observer, b) - decl + errDeg);
  const f = resection(
    [
      { landmark: a, magAz: magA },
      { landmark: b, magAz: magB },
    ],
    decl,
  );
  return f.at ? dist(f.at, observer) : Infinity;
}

// ---------------------------------------------------------------------------------------------------------------
// orienting the map

/** Signed orientation error of a map whose north points to grid azimuth `mapNorth`, degrees in (−180, 180]. */
export function orientationError(mapNorth: number): number {
  const e = norm360(mapNorth);
  return e > 180 ? e - 360 : e;
}

/** The needle of a compass lying on the map, as an angle from the map's north–south lines (clockwise), degrees. */
export const needleOnMap = (mapNorth: number, decl = ISRAEL_DECLINATION_DEG) => norm360(decl - mapNorth);

/** The point `d` metres along grid azimuth `az` from p (re-exported for figures drawing bearing lines). */
export const along = (p: Pt, az: number, d: number) => travel(p, az, d);

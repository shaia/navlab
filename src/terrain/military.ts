/**
 * The military module (chapter 9): mils arithmetic, fictional training areas on the generated maps and the check of
 * a route against them, the IDF cut-off time (שעת גג) and its safety version, and the table of numbered points a
 * navigator hands in.
 *
 * MODEL SPECIFICATION
 *   System      A generated map (src/terrain/map.ts), plane geometry in metres (x east, y north, grid north = +y).
 *               A route is a RoutePlan (src/terrain/route.ts): waypoints joined by legs, each leg straight or
 *               along a way. A training area is a simple polygon on the sheet.
 *   Dynamics    - Mils: the circle is 6400 mils (src/terrain/geo.ts). The exact width one mil subtends at
 *                 distance d is d·tan(2π/6400) = 0.98175 m per km; the rule of thumb "mils × km = metres" uses
 *                 1.0 and is 1.86 % high (TM9254 5-8b rounds its 0.018 m error to 1.8 %). A bearing off by e mils lands e·d/1000 m aside at distance d.
 *               - Declination: magnetic = grid − 5° (src/terrain/compass.ts), in mils 88.9; on a mils scale it is
 *                 read to the nearest 10 mils, so ≈ 90 [FM01 6-6b, addendum 9.1].
 *               - Training areas: a firing zone (שטח אש) with target areas inside it, or a fenced minefield
 *                 (שדה מוקשים). All of them are fictional: the polygons below are the course's own data, chosen
 *                 for the presets that have them, and name no real zone. A zone's edge follows roads, tracks
 *                 and main wadis, drawn BOUNDARY_OFFSET_M inside the feature, so that walking the feature itself
 *                 is outside the zone ([IDF011 §9] bases sector boundaries on roads, prominent tracks and
 *                 significant wadis). No village, spring or trig point lies inside a zone.
 *               - Route conflicts, per leg: the stretches of its path inside each area (distance from the leg's
 *                 start to entry and exit); the closest approach to any target area of a firing zone; and, per
 *                 waypoint, the areas it lies in and its distance to the nearest target area. A route is clear
 *                 when no leg enters an area, no waypoint lies in one, and nothing comes within TARGET_BUFFER_M
 *                 of a target area.
 *               - Cut-off (שעת גג): start + walking time at the IDF pace for the load and the time of day + breaks
 *                 + the allowance for heat or cold the reader chooses. Safety cut-off (שעת גג בטיחותית): the
 *                 cut-off of the longest route + SAFETY_HOUR_MIN.
 *               - Points table: per waypoint its number, label, grid reference, the magnetic bearing of the leg
 *                 into it (degrees and mils), leg and cumulative distance, and the course's own estimated arrival:
 *                 Naismith (src/terrain/route.ts) × factor, plus a halt at each control point.
 *   Boundary    Paths are clipped to the sheet; a preset without data has no areas.
 *   Ignored     Terrain inside an area, real firing-zone shapes and numbers, which areas are active, how a unit
 *               coordinates a navigation (the lessons say that in words).
 *   Valid when  Legs within the sheet (≤ 7.5 km); polygons simple (no self-crossing); target areas convex (the
 *               200 m buffer outline is built as a convex hull).
 *   Failure     A route touching an area's boundary exactly at a vertex without crossing it may count one extra
 *   modes       entry of zero length; zero-length stretches (< 1 cm) are dropped.
 *
 * The IDF paces (IDF_PACE_KMH) exist ONLY for the cut-off time and the water calculation: [IDF011] says they are
 * "לצורך חישוב 'שעת גג' והחזר נוזלים בלבד". The course's own leg and arrival times stay Naismith, never these.
 * This module claims nothing about whether the IDF uses mils or degrees in land navigation: that is not sourced
 * (facts addendum 9.1, "Must NOT teach").
 */

import type { GeneratedMap } from './map';
import { degToMils, dist, MILS_PER_CIRCLE, type Pt } from './geo';
import { ISRAEL_DECLINATION_DEG } from './compass';
import { formatGridRef } from './gridref';
import { waypointLabel } from './memory';
import { clock, legPath, linearFeatures, parseClock, projectOnPolyline, routeFacts, segCross, type RoutePlan } from './route';

// ---------------------------------------------------------------------------------------------------------------
// constants

/** Exact metres subtended by one mil at 1 km: 1000 · tan(2π / 6400) = 0.98175 [TM9254 5-8b: 0.982]. */
export const MIL_EXACT_M_PER_KM = 1000 * Math.tan((2 * Math.PI) / MILS_PER_CIRCLE);
/** The declination in mils: 5° east = 88.9 mils [FM01 Table C-3: 17.8 mils per degree]. */
export const DECLINATION_MILS = degToMils(ISRAEL_DECLINATION_DEG);
/** Mils values are read to the nearest 10 on a protractor [FM01 6-5 NOTE; declination "to the nearest 10 mils" 6-6b]. */
export const MILS_READ_STEP = 10;

/** Points and routes stay at least this far from known targets [IDF011 §9ו(7), p.15], metres. */
export const TARGET_BUFFER_M = 200;
/** A zone's edge is drawn this far inside the road, track or wadi it follows, so the feature itself is outside, metres. */
export const BOUNDARY_OFFSET_M = 60;
/** An edge counts as following a feature when it lies within this distance of it, metres (the offsets above are up to 90). */
export const BOUNDARY_TOL_M = 100;
/** Wadis of at least this Strahler order are "significant" boundaries ([IDF011 §9]: נחלים משמעותיים). */
export const BOUNDARY_MIN_WADI_ORDER = 2;
/** Stretches shorter than this are dropped as vertex touches, metres. */
const MIN_SPAN_M = 0.01;

/** IDF walking paces, km/h, for the cut-off time and water ONLY ("לצורך חישוב 'שעת גג' והחזר נוזלים בלבד") [IDF011 p.20; §10ט(2)]. */
export const IDF_PACE_KMH = {
  /** carrying up to 40 % of body weight, by day */
  day: 4,
  /** up to 40 % of body weight, by night */
  night: 2.5,
  /** over 40 % of body weight, by day */
  dayHeavy: 3.5,
  /** over 40 % of body weight, by night */
  nightHeavy: 2,
} as const;
/** The safety cut-off is the longest route's cut-off plus one hour [IDF011 §1כג, p.5], minutes. */
export const SAFETY_HOUR_MIN = 60;

export const AREA_KIND_HE: Record<AreaKind, string> = { firing: 'שטח אש', minefield: 'שדה מוקשים' };

// ---------------------------------------------------------------------------------------------------------------
// mils

/** Normalise an angle in mils to [0, 6400). */
export const normMils = (mils: number): number => ((mils % MILS_PER_CIRCLE) + MILS_PER_CIRCLE) % MILS_PER_CIRCLE;

/** The exact width, metres, that `mils` subtends at `distanceM`: distance · tan(mils · 2π / 6400). */
export const milWidth = (mils: number, distanceM: number): number => distanceM * Math.tan((mils * 2 * Math.PI) / MILS_PER_CIRCLE);

/** The course's rule of thumb: mils × kilometres = metres (1 mil at 1 km ≈ 1 m, 1.86 % high). */
export const milRule = (mils: number, distanceM: number): number => (mils * distanceM) / 1000;

/** Back azimuth in mils: ± 3200 into [0, 6400) [FM01 6-3a]. */
export const backMils = (mils: number): number => normMils(mils + MILS_PER_CIRCLE / 2);

/** Round mils to the nearest `step` (a protractor reads to 10 mils). */
export const roundMils = (mils: number, step = MILS_READ_STEP): number => Math.round(mils / step) * step;

/** Grid azimuth in mils → magnetic azimuth in mils (subtract the declination). */
export const gridToMagneticMils = (gridMils: number): number => normMils(gridMils - DECLINATION_MILS);

/** Magnetic azimuth in mils → grid azimuth in mils (add the declination). */
export const magneticToGridMils = (magMils: number): number => normMils(magMils + DECLINATION_MILS);

/**
 * The change of bearing that brings a walker who stands `lateralM` off the line back to the end after `remainingM`
 * more metres: exact (atan) and by the rule of thumb (lateral metres ÷ kilometres left = mils).
 */
export function correctionMils(lateralM: number, remainingM: number): { exact: number; rule: number } {
  if (!(remainingM > 0)) throw new RangeError('remainingM must be positive');
  return { exact: (Math.atan(lateralM / remainingM) * MILS_PER_CIRCLE) / (2 * Math.PI), rule: lateralM / (remainingM / 1000) };
}

// ---------------------------------------------------------------------------------------------------------------
// polygons

/** Is p inside the polygon (even-odd rule)? */
export function pointInPolygon(poly: readonly Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from p to segment a→b and where on it (fraction 0..1). */
function pointSeg(p: Pt, a: Pt, b: Pt): { d: number; t: number } {
  const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2));
  return { d: dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]), t };
}

/** Distance between segment a→b and segment c→d, and the fraction along a→b where it is smallest. */
function segSeg(a: Pt, b: Pt, c: Pt, d: Pt): { d: number; t: number } {
  const x = segCross(a, b, c, d);
  if (x !== null) return { d: 0, t: x };
  const cands = [{ d: pointSeg(a, c, d).d, t: 0 }, { d: pointSeg(b, c, d).d, t: 1 }, pointSeg(c, a, b), pointSeg(d, a, b)];
  return cands.reduce((best, k) => (k.d < best.d ? k : best));
}

/** The distance from a path to a polygon (0 when it touches or enters it) and the arc length where it is closest. */
export function pathPolygonDistance(path: readonly Pt[], poly: readonly Pt[]): { d: number; s: number } {
  if (pointInPolygon(poly, path[0])) return { d: 0, s: 0 };
  let best = { d: Infinity, s: 0 };
  let s0 = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = dist(a, b);
    for (let j = 0; j < poly.length; j++) {
      const r = segSeg(a, b, poly[j], poly[(j + 1) % poly.length]);
      const here = s0 + len * r.t;
      if (r.d < best.d - 1e-9 || (Math.abs(r.d - best.d) <= 1e-9 && here < best.s)) best = { d: r.d, s: here };
    }
    s0 += len;
  }
  return best;
}

/** The distance from a point to a polygon (0 inside). */
export function pointPolygonDistance(poly: readonly Pt[], p: Pt): number {
  if (pointInPolygon(poly, p)) return 0;
  let best = Infinity;
  for (let j = 0; j < poly.length; j++) best = Math.min(best, pointSeg(p, poly[j], poly[(j + 1) % poly.length]).d);
  return best;
}

/** True when no two edges of the polygon cross (a simple polygon). */
export function isSimplePolygon(poly: readonly Pt[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n]) !== null) return false;
    }
  }
  return true;
}

/** True when the polygon is convex (all turns the same way). */
export function isConvexPolygon(poly: readonly Pt[]): boolean {
  let sign = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const c = poly[(i + 2) % n];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (z !== 0) {
      if (sign !== 0 && Math.sign(z) !== sign) return false;
      sign = Math.sign(z);
    }
  }
  return true;
}

/**
 * The outline of the zone within `radius` metres of a convex polygon (its offset): the convex hull of a circle of
 * `steps` points around each vertex. Drawn dashed as the 200 m buffer around a target area.
 */
export function bufferOutline(poly: readonly Pt[], radius: number, steps = 16): Pt[] {
  const pts: Pt[] = [];
  for (const [x, y] of poly) {
    for (let k = 0; k < steps; k++) {
      const a = (2 * Math.PI * k) / steps;
      pts.push([x + radius * Math.cos(a), y + radius * Math.sin(a)]);
    }
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const hull: Pt[] = [];
  for (const p of pts) {
    while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    hull.push(p);
  }
  const lower = hull.length + 1;
  for (let i = pts.length - 2; i >= 0; i--) {
    const p = pts[i];
    while (hull.length >= lower && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    hull.push(p);
  }
  hull.pop();
  return hull;
}

// ---------------------------------------------------------------------------------------------------------------
// training areas (fictional)

export type AreaKind = 'firing' | 'minefield';

export interface TrainingArea {
  id: string;
  kind: AreaKind;
  nameHe: string;
  /** the area's outline, metres from the sheet's south-west corner */
  polygon: Pt[];
  /** target areas inside a firing zone (convex polygons) */
  targets?: Pt[][];
}

interface PresetAreas {
  seed: string;
  width: number;
  height: number;
  areas: TrainingArea[];
}

/**
 * The areas of each sheet, keyed by terrain seed. Every polygon is the course's own invention.
 *
 * desert (seed navlab-desert-1, y up = north):
 *   fz-a  שטח אש א׳  the block north of road-1 and south-west of the main wadi chain (wadi-70, wadi-72, wadi-73):
 *                    road-1 along its south edge, the wadi along its north-east edge, a straight edge in the west.
 *   fz-b  שטח אש ב׳  the block south of road-1: road-1 on its north edge, wadi-8 on the east, wadi-16 on the west
 *                    (kept 90 m off the springs that lie on those wadis), a straight edge in the south.
 *   mf-1  שדה מוקשים a small fenced field between spring-1 and the village, off every way.
 * ridges (seed navlab-ridges-1; y up = north):
 *   fz-a  שטח אש א׳  the southern block between track-2 on the west and the wadi chain 85-84-83-81-77 on the east.
 *   fz-b  שטח אש ב׳  the north-east block north of road-2, with wadis 53, 55 and 57 on its west edge.
 *   mf-1  שדה מוקשים a small fenced field between the western village and peak-4, off every way.
 */
const AREA_DATA: PresetAreas[] = [
  {
    seed: 'navlab-desert-1',
    width: 6000,
    height: 4500,
    areas: [
      {
        id: 'fz-a',
        kind: 'firing',
        nameHe: 'שטח אש א׳',
        polygon: [[1050, 1510], [1230, 1520], [1620, 1690], [2040, 1480], [2515, 1525], [2540, 1570], [2340, 1535], [2010, 1835], [1965, 2000], [1780, 2420], [1510, 2205], [1375, 2190], [1050, 2150]],
        targets: [[[1560, 1900], [1800, 1900], [1800, 2060], [1560, 2060]]],
      },
      {
        id: 'fz-b',
        kind: 'firing',
        nameHe: 'שטח אש ב׳',
        polygon: [[995, 1395], [1265, 1405], [1630, 1570], [2015, 1360], [2535, 1410], [2720, 1400], [2785, 1500], [2735, 1025], [2815, 910], [2300, 850], [1300, 850], [830, 830], [720, 1085], [820, 1400]],
        targets: [[[1700, 980], [2200, 980], [2200, 1150], [1700, 1150]]],
      },
      {
        id: 'mf-1',
        kind: 'minefield',
        nameHe: 'שדה מוקשים',
        polygon: [[3290, 1905], [3385, 1915], [3375, 1990], [3295, 1980]],
      },
    ],
  },
  {
    seed: 'navlab-ridges-1',
    width: 6000,
    height: 4500,
    areas: [
      {
        id: 'fz-a',
        kind: 'firing',
        nameHe: 'שטח אש א׳',
        polygon: [[2685, 1295], [2830, 680], [3175, 245], [3235, 50], [3200, 0], [3900, 0], [3945, 230], [3915, 350], [4020, 505], [3985, 675], [3990, 800], [4250, 935], [4120, 1020], [3850, 990], [3725, 1040], [3600, 1010], [3450, 1015], [2900, 1180]],
        targets: [[[3350, 300], [3700, 300], [3700, 650], [3350, 650]]],
      },
      {
        id: 'fz-b',
        kind: 'firing',
        nameHe: 'שטח אש ב׳',
        polygon: [[4740, 2985], [5105, 3010], [5690, 2760], [6000, 3035], [6000, 4500], [5010, 4490], [4885, 4030], [4365, 3485], [4435, 3200]],
        targets: [[[5150, 3500], [5600, 3500], [5600, 3950], [5150, 3950]]],
      },
      {
        id: 'mf-1',
        kind: 'minefield',
        nameHe: 'שדה מוקשים',
        polygon: [[1010, 2700], [1100, 2705], [1095, 2780], [1015, 2775]],
      },
    ],
  },
];

/** The training areas of a generated map: those of its preset, or none. */
export function trainingAreas(m: GeneratedMap): TrainingArea[] {
  const hit = AREA_DATA.find((d) => d.seed === String(m.spec.terrain.seed) && d.width === m.terrain.width && d.height === m.terrain.height);
  return hit ? hit.areas : [];
}

/** How much of an area's outline follows roads, tracks and main wadis, and which ones (metres of outline each). */
export function boundarySupport(m: GeneratedMap, area: TrainingArea, tol = BOUNDARY_TOL_M): { share: number; features: { id: string; metres: number }[] } {
  const feats = linearFeatures(m).filter((f) => f.kind !== 'wadi' || (f.order ?? 1) >= BOUNDARY_MIN_WADI_ORDER);
  const poly = area.polygon;
  let perimeter = 0;
  let supported = 0;
  const by = new Map<string, number>();
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = dist(a, b);
    const n = Math.max(1, Math.ceil(len / 20));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const q: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      perimeter += len / n;
      let best = Infinity;
      let id = '';
      for (const f of feats) {
        const d = projectOnPolyline(f.points, q).d;
        if (d < best) [best, id] = [d, f.id];
      }
      if (best <= tol) {
        supported += len / n;
        by.set(id, (by.get(id) ?? 0) + len / n);
      }
    }
  }
  const features = [...by].map(([id, metres]) => ({ id, metres })).sort((x, y) => y.metres - x.metres);
  return { share: perimeter > 0 ? supported / perimeter : 0, features };
}

// ---------------------------------------------------------------------------------------------------------------
// route conflicts

/** A stretch of a leg's path inside an area: arc lengths from the leg's start, metres. */
export interface AreaSpan {
  areaId: string;
  kind: AreaKind;
  from: number;
  to: number;
  /** the leg begins inside the area (from = 0) */
  startsInside: boolean;
  /** the leg ends inside the area (to = the leg's length) */
  endsInside: boolean;
}

export interface TargetApproach {
  areaId: string;
  /** distance from the leg's path (or the waypoint) to the nearest target area of that zone, metres; 0 on or inside it */
  d: number;
  /** where along the leg's path it is closest, metres from the leg's start (0 for a waypoint) */
  s: number;
  /** under TARGET_BUFFER_M */
  under: boolean;
}

export interface LegConflict {
  /** 1-based */
  leg: number;
  length: number;
  spans: AreaSpan[];
  /** one per firing zone with targets, nearest first */
  approaches: TargetApproach[];
  closest: TargetApproach | null;
  /** some target area is closer than TARGET_BUFFER_M */
  underBuffer: boolean;
}

export interface PointConflict {
  /** 0-based index into the route's points */
  index: number;
  /** ids of the areas the waypoint lies in */
  inside: string[];
  nearest: TargetApproach | null;
  underBuffer: boolean;
}

export interface RouteConflicts {
  legs: LegConflict[];
  points: PointConflict[];
  clear: boolean;
}

/** Stretches of a path inside a polygon. */
function spansInside(path: readonly Pt[], poly: readonly Pt[], area: TrainingArea): AreaSpan[] {
  const breaks: number[] = [0];
  let s0 = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = dist(a, b);
    for (let j = 0; j < poly.length; j++) {
      const t = segCross(a, b, poly[j], poly[(j + 1) % poly.length]);
      if (t !== null) breaks.push(s0 + len * t);
    }
    s0 += len;
  }
  const total = s0;
  breaks.push(total);
  breaks.sort((x, y) => x - y);
  const at = (s: number): Pt => {
    let acc = 0;
    for (let i = 1; i < path.length; i++) {
      const len = dist(path[i - 1], path[i]);
      if (acc + len >= s) {
        const t = len > 0 ? (s - acc) / len : 0;
        return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
      }
      acc += len;
    }
    return path[path.length - 1];
  };
  const out: AreaSpan[] = [];
  for (let i = 1; i < breaks.length; i++) {
    const lo = breaks[i - 1];
    const hi = breaks[i];
    if (hi - lo < MIN_SPAN_M || !pointInPolygon(poly, at((lo + hi) / 2))) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.to - lo) < MIN_SPAN_M) last.to = hi;
    else out.push({ areaId: area.id, kind: area.kind, from: lo, to: hi, startsInside: lo < MIN_SPAN_M, endsInside: false });
  }
  for (const sp of out) sp.endsInside = total - sp.to < MIN_SPAN_M;
  return out;
}

/** Every conflict of a route with the training areas of its map (or the areas given). */
export function routeConflicts(m: GeneratedMap, plan: RoutePlan, areas: readonly TrainingArea[] = trainingAreas(m)): RouteConflicts {
  const zones = areas.filter((a) => a.kind === 'firing' && a.targets?.length);
  const legs: LegConflict[] = [];
  for (let i = 1; i < plan.points.length; i++) {
    const { path } = legPath(m, { from: plan.points[i - 1], to: plan.points[i], follow: plan.follow?.[i - 1] ?? undefined });
    const spans = areas.flatMap((a) => spansInside(path, a.polygon, a)).sort((x, y) => x.from - y.from);
    const approaches: TargetApproach[] = zones
      .map((z) => {
        let best = { d: Infinity, s: 0 };
        for (const t of z.targets!) {
          const r = pathPolygonDistance(path, t);
          if (r.d < best.d) best = r;
        }
        return { areaId: z.id, d: best.d, s: best.s, under: best.d < TARGET_BUFFER_M };
      })
      .sort((x, y) => x.d - y.d);
    const length = path.reduce((s, p, k) => (k === 0 ? 0 : s + dist(path[k - 1], p)), 0);
    legs.push({ leg: i, length, spans, approaches, closest: approaches[0] ?? null, underBuffer: approaches.some((a) => a.under) });
  }
  const points: PointConflict[] = plan.points.map((p, index) => {
    const inside = areas.filter((a) => pointInPolygon(a.polygon, p)).map((a) => a.id);
    const near: TargetApproach[] = zones
      .map((z) => ({ areaId: z.id, d: Math.min(...z.targets!.map((t) => pointPolygonDistance(t, p))), s: 0, under: false }))
      .map((a) => ({ ...a, under: a.d < TARGET_BUFFER_M }))
      .sort((x, y) => x.d - y.d);
    return { index, inside, nearest: near[0] ?? null, underBuffer: near.some((a) => a.under) };
  });
  const clear = legs.every((l) => l.spans.length === 0 && !l.underBuffer) && points.every((p) => p.inside.length === 0 && !p.underBuffer);
  return { legs, points, clear };
}

/** No entry into any area, no waypoint inside one, no target area closer than TARGET_BUFFER_M. */
export const routeClear = (m: GeneratedMap, plan: RoutePlan, areas?: readonly TrainingArea[]): boolean => routeConflicts(m, plan, areas).clear;

const r10 = (x: number) => Math.round(x / 10) * 10;

/** The conflicts as Hebrew lines, in route order (legs first, then waypoints). */
export function describeConflicts(c: RouteConflicts, areas: readonly TrainingArea[]): { text: string; leg?: number; point?: number; areaId?: string }[] {
  const name = (id: string) => areas.find((a) => a.id === id)?.nameHe ?? id;
  const out: { text: string; leg?: number; point?: number; areaId?: string }[] = [];
  for (const l of c.legs) {
    for (const sp of l.spans) {
      const n = name(sp.areaId);
      let text: string;
      if (sp.startsInside && sp.endsInside) text = `רגל ${l.leg} כולה בתוך ${n}`;
      else if (sp.startsInside) text = `רגל ${l.leg} מתחילה בתוך ${n} ויוצאת ממנו אחרי ${r10(sp.to)} מ׳`;
      else if (sp.endsInside) text = `רגל ${l.leg} נכנסת ל${n} אחרי ${r10(sp.from)} מ׳ ומסתיימת בתוכו`;
      else text = `רגל ${l.leg} נכנסת ל${n} אחרי ${r10(sp.from)} מ׳ ויוצאת אחרי ${r10(sp.to)} מ׳`;
      out.push({ text, leg: l.leg, areaId: sp.areaId });
    }
    for (const a of l.approaches) {
      if (!a.under || l.spans.some((s) => s.areaId === a.areaId)) continue;
      const text = a.d > 0 ? `רגל ${l.leg} עוברת במרחק ${r10(a.d)} מ׳ מאזור מטרות (${name(a.areaId)})` : `רגל ${l.leg} נוגעת באזור מטרות (${name(a.areaId)})`;
      out.push({ text, leg: l.leg, areaId: a.areaId });
    }
  }
  for (const p of c.points) {
    for (const id of p.inside) out.push({ text: `נקודה ${p.index + 1} בתוך ${name(id)}`, point: p.index, areaId: id });
    if (p.underBuffer && p.nearest && p.nearest.d > 0) out.push({ text: `נקודה ${p.index + 1} במרחק ${r10(p.nearest.d)} מ׳ מאזור מטרות`, point: p.index, areaId: p.nearest.areaId });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// cut-off time

export interface CutoffOptions {
  /** the route's length, metres */
  lengthM: number;
  night: boolean;
  /** carrying more than 40 % of body weight */
  heavy: boolean;
  /** departure, "HH:MM" */
  start: string;
  /** minutes of rest the plan allows */
  breaksMin?: number;
  /** minutes for heat or cold: the reader's own allowance, the IDF gives no number [IDF011 §10ט(1)] */
  extraMin?: number;
}

export interface CutoffResult {
  /** the IDF pace used, km/h */
  paceKmh: number;
  /** walking time at that pace, minutes */
  walkMin: number;
  /** walking + breaks + extra, minutes */
  totalMin: number;
  /** start + totalMin, "HH:MM" (rounded to the minute, wraps past midnight) */
  cutoff: string;
}

/** The IDF pace for a load and the time of day, km/h. */
export const idfPace = (night: boolean, heavy: boolean): number =>
  IDF_PACE_KMH[night ? (heavy ? 'nightHeavy' : 'night') : heavy ? 'dayHeavy' : 'day'];

function startMinutes(start: string): number {
  const s = parseClock(start);
  if (s === null) throw new RangeError(`start must be HH:MM, got "${start}"`);
  return s;
}

/** שעת גג: start + walking at the IDF pace + breaks + the reader's heat and cold allowance. */
export function cutoff(o: CutoffOptions): CutoffResult {
  const startMin = startMinutes(o.start);
  const paceKmh = idfPace(o.night, o.heavy);
  const walkMin = (o.lengthM / 1000 / paceKmh) * 60;
  const totalMin = walkMin + (o.breaksMin ?? 0) + (o.extraMin ?? 0);
  return { paceKmh, walkMin, totalMin, cutoff: clock(startMin + totalMin) };
}

/** שעת גג בטיחותית: the cut-off of the longest route plus one hour. */
export function safetyCutoff(routes: readonly { lengthM: number }[], o: Omit<CutoffOptions, 'lengthM'>): { longestM: number; cutoff: string; safety: string } {
  if (routes.length === 0) throw new RangeError('safetyCutoff needs at least one route');
  const longestM = Math.max(...routes.map((r) => r.lengthM));
  const c = cutoff({ ...o, lengthM: longestM });
  return { longestM, cutoff: c.cutoff, safety: clock(startMinutes(o.start) + c.totalMin + SAFETY_HOUR_MIN) };
}

// ---------------------------------------------------------------------------------------------------------------
// the points table

export interface PointRow {
  /** the point's number along the route, 1-based */
  n: number;
  label: string;
  /** 4 + 4 digits */
  ref: string;
  /** magnetic bearing of the leg into this point: degrees and mils (none for the first point) */
  magAz?: number;
  magMils?: number;
  /** the leg into this point, metres */
  legM?: number;
  /** distance from the start, metres */
  cumM: number;
  /** the course's estimate of the minutes from the start to this point: Naismith × factor + halts at earlier control points */
  etaMin: number;
  /** etaMin from the start time, "HH:MM" */
  eta: string;
  /** a control point (נקודת בקרה) chosen by the planner */
  control: boolean;
}

export interface PointTableOptions {
  start: string;
  /** Naismith multiplier (night, load, rough ground), default 1 */
  factor?: number;
  /** numbers (1-based) of the points the planner makes control points */
  controls?: number[];
  /** minutes of halt at each control point (not at the first or the last point), default 0 */
  breaksMin?: number;
}

/** The numbered points of a route with bearings, distances and the course's estimated arrival times. */
export function pointTable(m: GeneratedMap, plan: RoutePlan, o: PointTableOptions): PointRow[] {
  const startMin = startMinutes(o.start);
  const rf = routeFacts(m, plan, o.factor ?? 1);
  const controls = new Set(o.controls ?? []);
  const last = plan.points.length;
  const rows: PointRow[] = [];
  let eta = 0;
  let cum = 0;
  plan.points.forEach((p, i) => {
    const n = i + 1;
    const leg = i > 0 ? rf.legs[i - 1] : null;
    if (leg) {
      eta += leg.minutes;
      cum += leg.length;
    }
    rows.push({
      n,
      label: waypointLabel(m, p),
      ref: formatGridRef(m.toGrid(p), 4),
      magAz: leg?.magAz,
      magMils: leg ? degToMils(leg.magAz) : undefined,
      legM: leg?.length,
      cumM: cum,
      etaMin: eta,
      eta: clock(startMin + eta),
      control: controls.has(n),
    });
    if (controls.has(n) && n > 1 && n < last) eta += o.breaksMin ?? 0;
  });
  return rows;
}

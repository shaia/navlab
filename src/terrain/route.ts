/**
 * Route planning on a generated map (chapter 5, בניית ציר ניווט): a route (ציר) is a list of waypoints joined by
 * legs (רגליים); each leg is walked either straight on a compass azimuth or along a way (a handrail, קו מוביל).
 * This module states every number a leg table (טבלת ציר) holds, the linear features a leg crosses (checkpoints,
 * catching features), aim-off, the nearest way out, and the diagnosis of a learner's table entries.
 *
 * MODEL SPECIFICATION
 *   System      A generated map (src/terrain/map.ts), plane geometry in metres (x east, y north, grid north = +y).
 *               A leg runs from one waypoint to the next. A compass leg is the straight segment; a way leg follows
 *               a way's polyline between the points of the way nearest to its two ends.
 *   Dynamics    - Azimuth: the grid azimuth of the straight line from start to end (also for a way leg: its
 *                 general direction); magnetic = grid − δ (δ = +5°, src/terrain/compass.ts).
 *               - Distance: the length of the leg's path (for a compass leg, the straight line). Horizontal
 *                 distance, as measured on the map; slope distance is ignored.
 *               - Climb: counted the way a navigator counts it on the map, contour lines crossed going up × the
 *                 contour interval (10 m). The profile is sampled every 10 m along the path; going down and up
 *                 again over the same contour counts it again. Descent likewise. The net height difference is
 *                 z(end) − z(start), which is not the climb when the leg goes down and up.
 *               - Time (Naismith): 5 km/h on the horizontal distance plus 10 min per 100 m of climb; descent
 *                 adds nothing. A `factor` multiplies the whole (night, load, rough ground: the lessons state
 *                 their factors and their sources).
 *               - Crossings (checkpoints): where the leg's path crosses a way or a wadi of order 2 or more (a
 *                 first-order gully is too small to be sure of), with the distance from the start. Not counted:
 *                 a crossing within 30 m of either end (the leg starts or ends on it), a grazing crossing under
 *                 15°, a feature still within 20 m of the path 80 m before or after the crossing (ways that run
 *                 together in one corridor), and a second crossing of the same feature within 120 m (a winding
 *                 wadi crossed twice is one checkpoint).
 *               - Catching feature (קו עצירה): the first way or wadi (order ≥ 2) crossed at 30° or more when the
 *                 leg's azimuth is extended beyond its end, between 20 m and `beyond` metres past the end.
 *               - Lateral error: walking a compass leg of length d with an azimuth error ε lands d·tan ε to the side.
 *               - Aim-off (הטיה מכוונת): aiming ε to one side of a target on a linear feature; the leg meets the
 *                 feature on a known side of the target, and the walker turns along it toward the target.
 *   Boundary    Paths are clipped to the sheet; features off the sheet are not considered.
 *   Ignored     Vegetation and the walking surface (the lessons say how they slow a walk), slope distance,
 *               the exact path a walker takes around obstacles.
 *   Valid when  Legs within the sheet (≤ 7.5 km).
 *   Failure     A way leg whose ends are more than `SNAP_TO_WAY` metres from the way is not a way leg:
 *   modes       legFacts falls back to the straight line and sets `offWay`.
 */

import type { GeneratedMap } from './map';
import { azimuth, dist, norm360, pathLength, travel, angleDiff, type Pt } from './geo';
import { ISRAEL_DECLINATION_DEG } from './compass';
import { landmarks, type Landmark } from './orientation';

// ---------------------------------------------------------------------------------------------------------------
// constants

/** Naismith: 5 km/h on the flat, plus 10 min per 100 m of climb (facts §7). */
export const NAISMITH_KMH = 5;
export const NAISMITH_MIN_PER_100M_CLIMB = 10;
/** A leg end this close to a way may follow it, metres. */
export const SNAP_TO_WAY = 60;
/** Crossings this close to a leg's end are the leg's own start or end, metres. */
export const END_GAP = 30;
/** Profile sampling step along a path, metres. */
export const STEP = 10;
/** Wadis below this Strahler order are not checkpoints or catching features. */
export const MIN_WADI_ORDER = 2;
/** A crossing at a smaller angle is grazing, not a checkpoint, degrees. */
export const MIN_CROSS_DEG = 15;
/** A catching feature must cross the line of the leg at least this steeply, degrees. */
export const MIN_CATCH_DEG = 30;
/** Repeated crossings of one feature within this distance count once, metres. */
export const SAME_FEATURE_GAP = 120;

// ---------------------------------------------------------------------------------------------------------------
// polylines

/** The nearest point of a polyline to p: the point, its arc length from the polyline's start, and the distance. */
export function projectOnPolyline(line: readonly Pt[], p: Pt): { at: Pt; s: number; d: number; seg: number } {
  let best = { at: line[0] as Pt, s: 0, d: dist(line[0], p), seg: 0 };
  let s0 = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = dist(a, b);
    if (len > 0) {
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
      const q: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = dist(q, p);
      if (d < best.d) best = { at: q, s: s0 + len * t, d, seg: i - 1 };
    }
    s0 += len;
  }
  return best;
}

/** The point at arc length s along a polyline (clamped). */
export function pointAtArc(line: readonly Pt[], s: number): Pt {
  if (s <= 0) return line[0];
  let s0 = 0;
  for (let i = 1; i < line.length; i++) {
    const len = dist(line[i - 1], line[i]);
    if (s0 + len >= s) {
      const t = len > 0 ? (s - s0) / len : 0;
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    s0 += len;
  }
  return line[line.length - 1];
}

/** The part of a polyline between arc lengths sa and sb, in the direction sa → sb (reversed when sb < sa). */
export function subPolyline(line: readonly Pt[], sa: number, sb: number): Pt[] {
  const lo = Math.min(sa, sb);
  const hi = Math.max(sa, sb);
  const out: Pt[] = [pointAtArc(line, lo)];
  let s0 = 0;
  for (let i = 1; i < line.length; i++) {
    s0 += dist(line[i - 1], line[i]);
    if (s0 > lo && s0 < hi) out.push(line[i]);
  }
  out.push(pointAtArc(line, hi));
  return sb < sa ? out.reverse() : out;
}

/** Where segment a→b crosses segment c→d: the fraction along a→b, or null. */
export function segCross(a: Pt, b: Pt, c: Pt, d: Pt): number | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qx = c[0] - a[0];
  const qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** Every crossing of a path with a polyline: arc length along the path and the point. */
function pathCrossings(path: readonly Pt[], line: readonly Pt[]): { s: number; at: Pt; segAz: number }[] {
  const out: { s: number; at: Pt; segAz: number }[] = [];
  let s0 = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = dist(a, b);
    for (let j = 1; j < line.length; j++) {
      const t = segCross(a, b, line[j - 1], line[j]);
      if (t !== null) out.push({ s: s0 + len * t, at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], segAz: azimuth(line[j - 1], line[j]) });
    }
    s0 += len;
  }
  return out.sort((x, y) => x.s - y.s);
}

// ---------------------------------------------------------------------------------------------------------------
// linear features

export type LinearKind = 'road' | 'track' | 'path' | 'wadi';

export interface LinearFeature {
  /** a way's id (road-1, track-2, path-1) or wadi-<k> (the index of the reach in features.wadis) */
  id: string;
  kind: LinearKind;
  points: Pt[];
  /** wadis: Strahler order (1 = a gully, 3+ = a main wadi) */
  order?: number;
}

export const LINEAR_HE: Record<LinearKind, string> = { road: 'כביש', track: 'דרך עפר', path: 'שביל', wadi: 'ואדי' };

const linearCache = new WeakMap<GeneratedMap, LinearFeature[]>();

/** Every way and drawn wadi reach of a map. */
export function linearFeatures(m: GeneratedMap): LinearFeature[] {
  const hit = linearCache.get(m);
  if (hit) return hit;
  const out: LinearFeature[] = [
    ...m.features.ways.map((w) => ({ id: w.id, kind: w.kind as LinearKind, points: w.points })),
    ...m.features.wadis.map((w, k) => ({ id: `wadi-${k}`, kind: 'wadi' as const, points: w.points, order: w.order })),
  ];
  linearCache.set(m, out);
  return out;
}

export interface Crossing {
  feature: string;
  kind: LinearKind;
  order?: number;
  /** distance along the leg's path from its start, metres */
  d: number;
  at: Pt;
  /** the acute angle between the leg and the feature at the crossing, degrees 0–90 */
  angle: number;
}

/** Linear features a path crosses, in order, without its own ends and without repeats closer than END_GAP. */
export function crossingsAlong(m: GeneratedMap, path: readonly Pt[], opts: { skip?: string; minOrder?: number } = {}): Crossing[] {
  const total = pathLength(path);
  const raw: Crossing[] = [];
  for (const f of linearFeatures(m)) {
    if (f.id === opts.skip) continue;
    if (f.kind === 'wadi' && (f.order ?? 1) < (opts.minOrder ?? MIN_WADI_ORDER)) continue;
    for (const c of pathCrossings(path, f.points)) {
      if (c.s < END_GAP || c.s > total - END_GAP) continue;
      const segAz = pathAzAt(path, c.s);
      const a = angleDiff(segAz, c.segAz);
      const angle = Math.min(a, 180 - a);
      if (angle < MIN_CROSS_DEG || runsAlong(path, total, c.s, f.points)) continue;
      raw.push({ feature: f.id, kind: f.kind, order: f.order, d: c.s, at: c.at, angle });
    }
  }
  raw.sort((x, y) => x.d - y.d);
  // one crossing per feature crossing: wadi reaches join end to end, so the same channel may appear twice
  const out: Crossing[] = [];
  for (const c of raw) {
    const dup = out.find(
      (o) => (o.feature === c.feature && c.d - o.d < SAME_FEATURE_GAP) || (Math.abs(o.d - c.d) < END_GAP && o.kind === 'wadi' && c.kind === 'wadi'),
    );
    if (dup) {
      if ((c.order ?? 0) > (dup.order ?? 0)) Object.assign(dup, c);
      continue;
    }
    out.push(c);
  }
  return out;
}

/** A feature that stays within 20 m of the path 80 m before or after a crossing runs along it, not across. */
function runsAlong(path: readonly Pt[], total: number, s: number, line: readonly Pt[]): boolean {
  for (const ds of [-80, 80]) {
    const t = s + ds;
    if (t < 0 || t > total) continue;
    if (projectOnPolyline(line, pointAtArc(path, t)).d < 20) return true;
  }
  return false;
}

function pathAzAt(path: readonly Pt[], s: number): number {
  let s0 = 0;
  for (let i = 1; i < path.length; i++) {
    const len = dist(path[i - 1], path[i]);
    if (s0 + len >= s) return azimuth(path[i - 1], path[i]);
    s0 += len;
  }
  return azimuth(path[path.length - 2] ?? path[0], path[path.length - 1]);
}

/** The way nearest to a point, within `max` metres. */
export function nearestWay(m: GeneratedMap, p: Pt, max = Infinity): { id: string; kind: LinearKind; at: Pt; d: number; s: number } | null {
  let best: { id: string; kind: LinearKind; at: Pt; d: number; s: number } | null = null;
  for (const w of m.features.ways) {
    const q = projectOnPolyline(w.points, p);
    if (q.d <= max && (!best || q.d < best.d)) best = { id: w.id, kind: w.kind as LinearKind, at: q.at, d: q.d, s: q.s };
  }
  return best;
}

/** The ways both points lie within SNAP_TO_WAY of: the candidates for a way leg between them. */
export function sharedWays(m: GeneratedMap, a: Pt, b: Pt): string[] {
  return m.features.ways
    .filter((w) => projectOnPolyline(w.points, a).d <= SNAP_TO_WAY && projectOnPolyline(w.points, b).d <= SNAP_TO_WAY)
    .map((w) => w.id);
}

// ---------------------------------------------------------------------------------------------------------------
// profiles

export interface PathProfile {
  /** samples every STEP metres along the path: distance along it and ground height */
  d: number[];
  z: number[];
}

export function pathProfile(m: GeneratedMap, path: readonly Pt[], step = STEP): PathProfile {
  const total = pathLength(path);
  const n = Math.max(2, Math.ceil(total / step));
  const d: number[] = [];
  const z: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = (total * i) / n;
    const p = pointAtArc(path, s);
    d.push(s);
    z.push(m.terrain.at(p[0], p[1]));
  }
  return { d, z };
}

/** Contour lines crossed going up and going down along a profile. */
export function contourCount(z: readonly number[], interval: number): { up: number; down: number } {
  let up = 0;
  let down = 0;
  for (let i = 1; i < z.length; i++) {
    const k0 = Math.floor(z[i - 1] / interval);
    const k1 = Math.floor(z[i] / interval);
    if (k1 > k0) up += k1 - k0;
    else down += k0 - k1;
  }
  return { up, down };
}

// ---------------------------------------------------------------------------------------------------------------
// legs

export interface LegPlan {
  from: Pt;
  to: Pt;
  /** walk along this way (road-1, track-2, path-1) instead of the straight line */
  follow?: string;
}

export interface LegFacts {
  from: Pt;
  to: Pt;
  /** the walked path: the straight segment, or the way between the leg's ends */
  path: Pt[];
  /** the way followed, when the leg follows one */
  follow?: string;
  /** the leg was planned along a way but an end is too far from it: walked straight */
  offWay?: boolean;
  /** grid azimuth start → end, degrees */
  gridAz: number;
  /** magnetic azimuth (what the compass is set to), degrees */
  magAz: number;
  /** straight-line distance start → end, metres */
  air: number;
  /** length of the walked path, metres (the table's distance) */
  length: number;
  zFrom: number;
  zTo: number;
  /** z(end) − z(start), metres */
  net: number;
  /** contour lines crossed going up / down */
  contoursUp: number;
  contoursDown: number;
  /** climb and descent as counted from contours (× the interval), metres: the table's numbers */
  climb: number;
  descent: number;
  /** the sum of rises / falls of the 10 m profile, metres (for checking the count) */
  climbExact: number;
  descentExact: number;
  /** the steepest slope along the path over a 30 m run, degrees */
  steepestDeg: number;
  /** Naismith time, minutes (unrounded) */
  minutes: number;
  /** linear features crossed on the way (checkpoints) */
  crossings: Crossing[];
  /** the longest stretch of the path without a crossing or an end, metres */
  longestBlind: number;
  /** a share of the path through woods / orchards, 0..1 */
  wood: number;
  orchard: number;
}

/** Naismith time in minutes for a horizontal distance and a climb (metres), times a factor. */
export const naismithMinutes = (distanceM: number, climbM: number, factor = 1): number =>
  ((distanceM / 1000 / NAISMITH_KMH) * 60 + (climbM / 100) * NAISMITH_MIN_PER_100M_CLIMB) * factor;

/** The flat-ground part alone (no climb), minutes: the error of forgetting the climb. */
export const flatMinutes = (distanceM: number): number => (distanceM / 1000 / NAISMITH_KMH) * 60;

/** The path of a leg: the straight segment, or the way between the projections of its ends. */
export function legPath(m: GeneratedMap, leg: LegPlan): { path: Pt[]; follow?: string; offWay?: boolean } {
  if (!leg.follow) return { path: [leg.from, leg.to] };
  const way = m.features.ways.find((w) => w.id === leg.follow);
  if (!way) return { path: [leg.from, leg.to], offWay: true };
  const a = projectOnPolyline(way.points, leg.from);
  const b = projectOnPolyline(way.points, leg.to);
  if (a.d > SNAP_TO_WAY || b.d > SNAP_TO_WAY) return { path: [leg.from, leg.to], offWay: true };
  const mid = subPolyline(way.points, a.s, b.s);
  const path: Pt[] = [leg.from, ...mid, leg.to].filter((p, i, arr) => i === 0 || dist(p, arr[i - 1]) > 0.5);
  return { path, follow: leg.follow };
}

export function legFacts(m: GeneratedMap, leg: LegPlan, factor = 1, decl = ISRAEL_DECLINATION_DEG): LegFacts {
  const { path, follow, offWay } = legPath(m, leg);
  const t = m.terrain;
  const prof = pathProfile(m, path);
  const cc = contourCount(prof.z, m.interval);
  let climbExact = 0;
  let descentExact = 0;
  for (let i = 1; i < prof.z.length; i++) {
    const dz = prof.z[i] - prof.z[i - 1];
    if (dz > 0) climbExact += dz;
    else descentExact -= dz;
  }
  let steepest = 0;
  const w = Math.max(1, Math.round(30 / STEP));
  for (let i = w; i < prof.z.length; i++) {
    const run = prof.d[i] - prof.d[i - w];
    if (run > 0) steepest = Math.max(steepest, (Math.atan(Math.abs(prof.z[i] - prof.z[i - w]) / run) * 180) / Math.PI);
  }
  const length = pathLength(path);
  const crossings = crossingsAlong(m, path, { skip: follow });
  const stops = [0, ...crossings.map((c) => c.d), length];
  let longestBlind = 0;
  for (let i = 1; i < stops.length; i++) longestBlind = Math.max(longestBlind, stops[i] - stops[i - 1]);
  let wood = 0;
  let orchard = 0;
  for (let i = 0; i < prof.d.length; i++) {
    const p = pointAtArc(path, prof.d[i]);
    const k = t.nodeAt(p[0], p[1]);
    if (m.features.wood[k]) wood++;
    if (m.features.orchard[k]) orchard++;
  }
  const gridAz = azimuth(leg.from, leg.to);
  const zFrom = t.at(leg.from[0], leg.from[1]);
  const zTo = t.at(leg.to[0], leg.to[1]);
  const climb = cc.up * m.interval;
  return {
    from: leg.from,
    to: leg.to,
    path,
    follow,
    offWay,
    gridAz,
    magAz: norm360(gridAz - decl),
    air: dist(leg.from, leg.to),
    length,
    zFrom,
    zTo,
    net: zTo - zFrom,
    contoursUp: cc.up,
    contoursDown: cc.down,
    climb,
    descent: cc.down * m.interval,
    climbExact,
    descentExact,
    steepestDeg: steepest,
    minutes: naismithMinutes(length, climb, factor),
    crossings,
    longestBlind,
    wood: wood / prof.d.length,
    orchard: orchard / prof.d.length,
  };
}

export interface RoutePlan {
  /** waypoints: the start, then the end of each leg */
  points: Pt[];
  /** per leg (points[i] → points[i+1]): a way id to follow, or null/undefined for a compass leg */
  follow?: (string | null | undefined)[];
}

export interface RouteFacts {
  legs: LegFacts[];
  length: number;
  climb: number;
  descent: number;
  minutes: number;
}

export function routeFacts(m: GeneratedMap, route: RoutePlan, factor = 1): RouteFacts {
  const legs: LegFacts[] = [];
  for (let i = 1; i < route.points.length; i++) {
    legs.push(legFacts(m, { from: route.points[i - 1], to: route.points[i], follow: route.follow?.[i - 1] ?? undefined }, factor));
  }
  return {
    legs,
    length: legs.reduce((s, l) => s + l.length, 0),
    climb: legs.reduce((s, l) => s + l.climb, 0),
    descent: legs.reduce((s, l) => s + l.descent, 0),
    minutes: legs.reduce((s, l) => s + l.minutes, 0),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// leg tactics: catching feature, lateral error, aim-off

/** The first linear feature crossed past the leg's end along its azimuth, 20 m to `beyond` metres past it. */
export function catchingFeature(m: GeneratedMap, from: Pt, to: Pt, beyond = 600): (Crossing & { past: number }) | null {
  const az = azimuth(from, to);
  const far = travel(to, az, beyond);
  const ext: Pt[] = [to, [Math.max(0, Math.min(m.terrain.width, far[0])), Math.max(0, Math.min(m.terrain.height, far[1]))]];
  const hits: (Crossing & { past: number })[] = [];
  for (const f of linearFeatures(m)) {
    if (f.kind === 'wadi' && (f.order ?? 1) < MIN_WADI_ORDER) continue;
    for (const c of pathCrossings(ext, f.points)) {
      if (c.s < 20) continue;
      const a = angleDiff(az, c.segAz);
      if (Math.min(a, 180 - a) < MIN_CATCH_DEG) continue;
      hits.push({ feature: f.id, kind: f.kind, order: f.order, d: dist(from, to) + c.s, at: c.at, angle: Math.min(a, 180 - a), past: c.s });
    }
  }
  hits.sort((x, y) => x.past - y.past);
  return hits[0] ?? null;
}

/** How far to the side a compass leg of `distance` metres ends with an azimuth error of `errDeg`, metres. */
export const lateralError = (distance: number, errDeg: number): number => distance * Math.tan((Math.abs(errDeg) * Math.PI) / 180);

export interface AimOff {
  /** grid azimuth walked */
  gridAz: number;
  magAz: number;
  /** where the walked line meets the feature */
  hit: Pt;
  /** distance walked from the start to the hit, metres */
  walk: number;
  /** distance along the feature from the hit to the target, metres */
  along: number;
  /** grid azimuth of the first step along the feature from the hit toward the target */
  turnAz: number;
}

/**
 * Aim `offsetDeg` to one side of a target lying on a linear feature: side 'left' aims counter-clockwise of the
 * target, 'right' clockwise. Returns where the walked line meets the feature (the crossing nearest the target),
 * or null when it misses the feature within 1.5× the direct distance.
 */
export function aimOff(m: GeneratedMap, from: Pt, target: Pt, featureId: string, offsetDeg: number, side: 'left' | 'right', decl = ISRAEL_DECLINATION_DEG): AimOff | null {
  const f = linearFeatures(m).find((x) => x.id === featureId);
  if (!f) return null;
  const gridAz = norm360(azimuth(from, target) + (side === 'right' ? offsetDeg : -offsetDeg));
  const ray: Pt[] = [from, travel(from, gridAz, dist(from, target) * 1.5)];
  const hits = pathCrossings(ray, f.points);
  if (!hits.length) return null;
  const tgt = projectOnPolyline(f.points, target);
  let best = hits[0];
  let bestAlong = Infinity;
  for (const h of hits) {
    const s = projectOnPolyline(f.points, h.at).s;
    if (Math.abs(s - tgt.s) < bestAlong) {
      bestAlong = Math.abs(s - tgt.s);
      best = h;
    }
  }
  const sHit = projectOnPolyline(f.points, best.at).s;
  const step = pointAtArc(f.points, sHit + Math.sign(tgt.s - sHit) * Math.min(20, bestAlong));
  return { gridAz, magAz: norm360(gridAz - decl), hit: best.at, walk: best.s, along: bestAlong, turnAz: azimuth(best.at, step) };
}

// ---------------------------------------------------------------------------------------------------------------
// safety: ways out and water

export interface Refuge {
  /** the nearest way of each kind and the nearest village, with the straight distance from the point */
  road: { id: string; at: Pt; d: number } | null;
  anyWay: { id: string; kind: LinearKind; at: Pt; d: number } | null;
  village: { id: string; name: string; at: Pt; d: number } | null;
  spring: { id: string; label: string; at: Pt; d: number } | null;
}

export function refugeFrom(m: GeneratedMap, p: Pt): Refuge {
  let road: Refuge['road'] = null;
  for (const w of m.features.ways) {
    if (w.kind !== 'road') continue;
    const q = projectOnPolyline(w.points, p);
    if (!road || q.d < road.d) road = { id: w.id, at: q.at, d: q.d };
  }
  const nw = nearestWay(m, p);
  let village: Refuge['village'] = null;
  for (const v of m.features.villages) {
    const d = dist(p, v.at);
    if (!village || d < village.d) village = { id: v.id, name: v.name, at: v.at, d };
  }
  let spring: Refuge['spring'] = null;
  for (const l of landmarks(m)) {
    if (l.kind !== 'spring') continue;
    const d = dist(p, l.at);
    if (!spring || d < spring.d) spring = { id: l.id, label: l.label, at: l.at, d };
  }
  return { road, anyWay: nw ? { id: nw.id, kind: nw.kind, at: nw.at, d: nw.d } : null, village, spring };
}

/** "HH:MM" of minutes after midnight (wraps at 24 h). */
export function clock(minutes: number): string {
  const t = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** Minutes after midnight of "HH:MM". */
export function parseClock(s: string): number | null {
  const mt = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(s);
  if (!mt) return null;
  const h = Number(mt[1]);
  const mi = Number(mt[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

// ---------------------------------------------------------------------------------------------------------------
// waypoints

/** A landmark within `max` metres of a point, nearest first: what a click on the map snaps to. */
export function snapLandmark(m: GeneratedMap, p: Pt, max = 80): Landmark | null {
  let best: Landmark | null = null;
  let bd = max;
  for (const l of landmarks(m)) {
    const d = dist(l.at, p);
    if (d <= bd) {
      best = l;
      bd = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// checking a learner's table

export type LegField = 'gridAz' | 'magAz' | 'length' | 'climb' | 'minutes';

/** The tolerance of each field when a table is checked. */
export const TOLERANCE: Record<LegField, (truth: number) => number> = {
  gridAz: () => 2,
  magAz: () => 2,
  length: (t) => Math.max(30, 0.05 * t),
  climb: () => 10,
  minutes: (t) => Math.max(3, 0.1 * t),
};

export type EntryDiagnosis =
  | 'ok'
  | 'magnetic-for-grid' // wrote the magnetic azimuth where the grid one was asked
  | 'grid-for-magnetic' // wrote the grid azimuth where the magnetic one was asked
  | 'declination-reversed' // grid + 5 instead of grid − 5
  | 'back-azimuth' // the leg measured end → start
  | 'air-for-path' // the straight distance on a way leg
  | 'map-cm' // centimetres on the map, not metres
  | 'km-as-m' // kilometres written where metres were asked (or the reverse)
  | 'net-for-climb' // the net height difference, not the total climb
  | 'descent-for-climb' // the descent counted as climb
  | 'climb-plus-descent' // both counted as climb
  | 'no-climb-time' // time from distance alone
  | 'climb-per-10' // 10 min per 10 m (a contour) instead of per 100 m
  | 'wrong';

const near = (v: number, t: number, tol: number) => Math.abs(v - t) <= tol;

/** Checks one entry of a leg table against the leg's facts and names the likely mistake. */
export function diagnoseEntry(f: LegFacts, field: LegField, value: number, decl = ISRAEL_DECLINATION_DEG, scale = 50_000): EntryDiagnosis {
  const truth = f[field];
  if (field === 'gridAz' || field === 'magAz') {
    if (angleDiff(value, truth) <= TOLERANCE[field](truth)) return 'ok';
    if (field === 'gridAz' && angleDiff(value, f.magAz) <= 1) return 'magnetic-for-grid';
    if (field === 'magAz' && angleDiff(value, f.gridAz) <= 1) return 'grid-for-magnetic';
    if (field === 'magAz' && angleDiff(value, norm360(f.gridAz + decl)) <= 1) return 'declination-reversed';
    if (angleDiff(value, norm360(truth + 180)) <= 2) return 'back-azimuth';
    return 'wrong';
  }
  const tol = TOLERANCE[field](truth);
  if (near(value, truth, tol)) return 'ok';
  if (field === 'length') {
    if (f.follow && near(value, f.air, TOLERANCE.length(f.air))) return 'air-for-path';
    const cm = (truth * 100) / scale;
    if (near(value, cm, 0.3)) return 'map-cm';
    if (near(value * 1000, truth, tol) || near(value, truth * 1000, tol * 1000)) return 'km-as-m';
    return 'wrong';
  }
  if (field === 'climb') {
    if (f.net !== f.climb && near(value, Math.max(0, f.net), 10) && Math.abs(f.climb - Math.max(0, f.net)) > 10) return 'net-for-climb';
    if (f.descent > 0 && near(value, f.descent, 10)) return 'descent-for-climb';
    if (f.descent > 0 && near(value, f.climb + f.descent, 10)) return 'climb-plus-descent';
    return 'wrong';
  }
  // minutes
  const flat = flatMinutes(f.length);
  if (f.climb >= 30 && near(value, flat, Math.max(2, 0.08 * flat))) return 'no-climb-time';
  if (f.climb >= 20 && near(value, flat + f.climb, TOLERANCE.minutes(flat + f.climb))) return 'climb-per-10';
  return 'wrong';
}

export const DIAGNOSIS_HE: Record<EntryDiagnosis, string> = {
  ok: 'נכון',
  'magnetic-for-grid': 'זה האזימוט המגנטי; בעמודה הזו כותבים את אזימוט הרשת (המגנטי קטן ממנו ב-5°).',
  'grid-for-magnetic': 'זה אזימוט הרשת. את המצפן מכוונים לאזימוט המגנטי: מפה למצפן, מחסירים 5°.',
  'declination-reversed': 'הסטייה הופעלה הפוך: מאזימוט רשת לאזימוט מגנטי מחסירים 5°, לא מוסיפים.',
  'back-azimuth': 'זה האזימוט החוזר: מדדתם את הרגל מהסוף להתחלה.',
  'air-for-path': 'זה הקו האווירי. ברגל לאורך דרך המרחק הוא אורך הדרך עצמה, והוא ארוך יותר.',
  'map-cm': 'זה המרחק בסנטימטרים על המפה. בטבלה כותבים מטרים בשטח (1 ס״מ = 500 מ׳ ב-1:50,000).',
  'km-as-m': 'היחידות התחלפו: קילומטרים ומטרים.',
  'net-for-climb': 'זה הפרש הגובה נטו בין הקצוות. העלייה היא סכום כל קווי הגובה שחוצים בעלייה, גם אחרי ירידה.',
  'descent-for-climb': 'זו הירידה. נייסמית מוסיף זמן רק על עלייה.',
  'climb-plus-descent': 'חיברתם עלייה וירידה. בעמודת העלייה סופרים רק קווי גובה שחוצים בעלייה.',
  'no-climb-time': 'זה זמן ההליכה במישור בלבד. הוסיפו 10 דקות לכל 100 מ׳ עלייה.',
  'climb-per-10': 'הוספתם 10 דקות לכל קו גובה (10 מ׳). הכלל הוא 10 דקות לכל 100 מ׳ עלייה.',
  wrong: 'לא תואם את הרגל. מדדו שוב.',
};

// ---------------------------------------------------------------------------------------------------------------
// requirements (lesson 5.5)

export interface RouteRequirements {
  /** the route must start / end within 80 m of these points */
  start?: Pt;
  end?: Pt;
  /** landmark ids the route must pass through (a waypoint within 80 m) */
  visit?: string[];
  /** limits */
  maxLegs?: number;
  minLegs?: number;
  maxLegLength?: number;
  maxLength?: number;
  maxClimb?: number;
  maxMinutes?: number;
  /** a compass leg may not run longer than this without a crossing (a checkpoint), metres */
  maxBlind?: number;
  /** no slope steeper than this along any leg, degrees */
  maxSlopeDeg?: number;
  /** every compass leg's end must have a catching feature within this distance past it, metres */
  catchWithin?: number;
}

export interface RequirementResult {
  id: keyof RouteRequirements;
  ok: boolean;
  /** Hebrew, one line: the requirement and what the route has */
  text: string;
  /** legs (1-based) that break it */
  legs?: number[];
}

const km = (m: number) => `${(m / 1000).toFixed(1)} ק״מ`;

export function checkRequirements(m: GeneratedMap, route: RoutePlan, req: RouteRequirements, factor = 1): RequirementResult[] {
  const rf = routeFacts(m, route, factor);
  const out: RequirementResult[] = [];
  const pts = route.points;
  if (req.start) out.push({ id: 'start', ok: pts.length > 0 && dist(pts[0], req.start) <= 80, text: 'מתחילים בנקודת ההתחלה' });
  if (req.end) out.push({ id: 'end', ok: pts.length > 0 && dist(pts[pts.length - 1], req.end) <= 80, text: 'מסיימים בנקודת הסיום' });
  if (req.visit?.length) {
    const lm = landmarks(m);
    const missing = req.visit.filter((id) => {
      const l = lm.find((x) => x.id === id);
      return !l || !pts.some((p) => dist(p, l.at) <= 80);
    });
    const names = missing.map((id) => lm.find((x) => x.id === id)?.label ?? id);
    out.push({ id: 'visit', ok: missing.length === 0, text: missing.length ? `חסרות נקודות חובה: ${names.join(', ')}` : 'עוברים בכל נקודות החובה' });
  }
  const n = rf.legs.length;
  if (req.minLegs !== undefined) out.push({ id: 'minLegs', ok: n >= req.minLegs, text: `לפחות ${req.minLegs} רגליים (יש ${n})` });
  if (req.maxLegs !== undefined) out.push({ id: 'maxLegs', ok: n <= req.maxLegs, text: `לכל היותר ${req.maxLegs} רגליים (יש ${n})` });
  const legsWhere = (p: (l: LegFacts) => boolean) => rf.legs.map((l, i) => (p(l) ? i + 1 : 0)).filter(Boolean);
  if (req.maxLegLength !== undefined) {
    const bad = legsWhere((l) => l.length > req.maxLegLength!);
    out.push({ id: 'maxLegLength', ok: !bad.length, text: `כל רגל עד ${km(req.maxLegLength)}`, legs: bad });
  }
  if (req.maxLength !== undefined) out.push({ id: 'maxLength', ok: rf.length <= req.maxLength, text: `אורך הציר עד ${km(req.maxLength)} (יש ${km(rf.length)})` });
  if (req.maxClimb !== undefined) out.push({ id: 'maxClimb', ok: rf.climb <= req.maxClimb, text: `עלייה מצטברת עד ${req.maxClimb} מ׳ (יש ${rf.climb} מ׳)` });
  if (req.maxMinutes !== undefined) {
    out.push({ id: 'maxMinutes', ok: rf.minutes <= req.maxMinutes, text: `זמן לפי נייסמית עד ${Math.round(req.maxMinutes)} דק׳ (יש ${Math.round(rf.minutes)} דק׳)` });
  }
  if (req.maxBlind !== undefined) {
    const bad = legsWhere((l) => !l.follow && l.longestBlind > req.maxBlind!);
    out.push({ id: 'maxBlind', ok: !bad.length, text: `ברגל באזימוט אין קטע ארוך מ-${req.maxBlind} מ׳ בלי נקודת אימות`, legs: bad });
  }
  if (req.maxSlopeDeg !== undefined) {
    const bad = legsWhere((l) => l.steepestDeg > req.maxSlopeDeg!);
    out.push({ id: 'maxSlopeDeg', ok: !bad.length, text: `אין מדרון תלול מ-${req.maxSlopeDeg}° בדרך`, legs: bad });
  }
  if (req.catchWithin !== undefined) {
    const bad = legsWhere((l) => !l.follow && !catchingFeature(m, l.from, l.to, req.catchWithin));
    out.push({ id: 'catchWithin', ok: !bad.length, text: `לכל רגל באזימוט יש קו עצירה עד ${req.catchWithin} מ׳ אחרי היעד`, legs: bad });
  }
  return out;
}

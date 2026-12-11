/**
 * The phone on a hike (chapter 10, lesson 10.2): where a phone has a cell signal, what an offline map covers, how long
 * a battery lasts on the reader's own numbers, a recorded track and a location message. Everything here is a COURSE
 * MODEL: it teaches the questions to ask, it is not a measurement of any network or any phone.
 *
 * MODEL SPECIFICATION
 *   System      A generated map (src/terrain/map.ts), plane geometry in metres (x east, y north, grid north = +y).
 *               One cell antenna, at the map's landmark of kind `antenna` (src/terrain/orientation.ts), its mast
 *               top MAST_HEIGHT_M above the ground. A phone is held PHONE_HEIGHT_M above the ground.
 *   Dynamics    - Coverage (SIMPLIFIED MODEL): a point has coverage when it lies within COVERAGE_RANGE_M of the antenna
 *                 and the straight line from the phone to the mast top clears the bare ground (lineOfSight,
 *                 src/terrain/relief.ts). Nothing else: no signal strength, no second antenna, no building or tree
 *                 loss, no reflection round a hill, no carrier or network differences. The real network is more
 *                 complicated, and the lessons say so: this model tells the reader that relief hides signal, not
 *                 where a real network reaches. Coverage along a path is sampled every COVERAGE_STEP_M and each edge
 *                 between a covered and an uncovered sample is refined by bisection to under 1 m.
 *               - Position (GPS): the position comes from satellites (chapter 3), not from the antenna: the fix and
 *                 its error circle are estimateGpsFix(satellites, env) of src/terrain/compass.ts, whatever the
 *                 coverage. The default of GPS_SATELLITES_DEFAULT satellites and the open sky are those of lesson
 *                 3.5's figure.
 *               - Map tiles: a phone map app shows tiles where it can fetch them (coverage) or where they were
 *                 downloaded (an offline rectangle). Elsewhere the map is blank, while the position dot still
 *                 shows (GPS). Whether a download needs a subscription, how large an area an app allows, or whether
 *                 an offline area gives walking directions are facts of each app and are not modelled.
 *               - Offline rectangle: it covers a route when every point of the route lies inside the rectangle
 *                 shrunk by OFFLINE_MARGIN_M on each side (the route may not run along the edge of the download).
 *               - Battery: the reader enters the charge at the start, the drain in percent of the phone's battery
 *                 per hour (measured on their own phone; this module has NO default figure), the hours, the reserve
 *                 they want to keep, optionally a power bank in percent of the phone's battery, and optionally a
 *                 second, lower drain (screen off, flight mode with GPS: also the reader's own number) for the
 *                 hours spent that way. The charge is one budget (start + bank); the drain is the average of the two
 *                 rates over the hours; the charge falls linearly. The end charge is budget − drain × hours and may
 *                 be negative (the phone ran out). Hours available = (budget − reserve) / average drain. A real
 *                 battery is not linear (cold, age, signal search, brightness): the lessons say so.
 *               - Track: recordTrack keeps a point every `everyM` metres of walking (the path resampled, or the
 *                 walk's own samples thinned). A track cuts corners: its length is under the path's.
 *               - Message: shareMessage writes the text a reader would send: the nearest landmark (when one is within
 *                 LABEL_SNAP_M, src/terrain/memory.ts), the grid reference 4+4 by the course's convention
 *                 (src/terrain/gridref.ts: truncated, 100 m square) and the time. No latitude and longitude: the
 *                 generated maps have no real geodetic position.
 *               - Timeline: a route (RoutePlan) is walked leg by leg in its Naismith time (route.ts), the position
 *                 inside a leg moving at a constant speed over the leg's own minutes (the leg's climb is not
 *                 distributed along it).
 *   Boundary    The antenna stands on the sheet; a point off the sheet has no coverage. A map without an antenna has
 *               no coverage anywhere.
 *   Ignored     See Dynamics; also the phone's own antenna, the body, a pocket, weather, and the number of users.
 *   Valid when  Distances up to the sheet's size (≤ 7.5 km).
 *   Failure     A route with fewer than two points has no timeline; a battery input that is negative, not a number,
 *   modes       or with more low-drain hours than hours throws a RangeError (batteryInputProblem names the problem
 *               first, for a form).
 */

import type { GeneratedMap } from './map';
import { dist, pathLength, type Pt } from './geo';
import { estimateGpsFix, type GpsEnv, type GpsFixEstimate } from './compass';
import { LANDMARK_HEIGHT, landmarks, type Landmark } from './orientation';
import { lineOfSight } from './relief';
import { formatGridRef } from './gridref';
import { LABEL_SNAP_M, waypointLabel } from './memory';
import { clock, pointAtArc, routeFacts, type RoutePlan } from './route';

// ---------------------------------------------------------------------------------------------------------------
// constants (COURSE MODEL)

/** Height of the mast top above the ground at the antenna: the antenna landmark's height of orientation.ts, metres. */
export const MAST_HEIGHT_M = LANDMARK_HEIGHT.antenna;
/** A phone held in the hand, above the ground, metres. */
export const PHONE_HEIGHT_M = 1.5;
/** The distance from the antenna beyond which the model gives no coverage, metres. A teaching value, not a network's. */
export const COVERAGE_RANGE_M = 4000;
/** Sampling step along a path when looking for the edges of coverage, metres. */
export const COVERAGE_STEP_M = 25;
/** Default cell of a coverage grid, metres. */
export const COVERAGE_GRID_M = 100;
/** The route must lie this far inside the downloaded rectangle, metres. */
export const OFFLINE_MARGIN_M = 100;
/** Satellites in view in the figure's default (the same as lesson 3.5's figure). */
export const GPS_SATELLITES_DEFAULT = 6;
/** Default distance between recorded track points, metres. */
export const TRACK_EVERY_M = 50;
/** Sampling step along a path for the offline check, metres. */
const OFFLINE_STEP_M = 10;

// ---------------------------------------------------------------------------------------------------------------
// coverage

/** The antenna of a map: the first landmark of kind `antenna`, or undefined. */
export const antennaOf = (m: GeneratedMap): Landmark | undefined => landmarks(m).find((l) => l.kind === 'antenna');

export type CoverageReason = 'covered' | 'range' | 'blocked' | 'off-sheet' | 'no-mast';

export interface Coverage {
  covered: boolean;
  reason: CoverageReason;
  /** distance to the antenna, metres (Infinity without one) */
  distance: number;
}

/** Does a phone at p have coverage in the course model? Says why not when it does not. */
export function coverageAt(m: GeneratedMap, p: Pt): Coverage {
  const a = antennaOf(m);
  if (!a) return { covered: false, reason: 'no-mast', distance: Infinity };
  const t = m.terrain;
  if (p[0] < 0 || p[1] < 0 || p[0] > t.width || p[1] > t.height) return { covered: false, reason: 'off-sheet', distance: dist(p, a.at) };
  const d = dist(p, a.at);
  if (d > COVERAGE_RANGE_M) return { covered: false, reason: 'range', distance: d };
  if (d < 1) return { covered: true, reason: 'covered', distance: d };
  const los = lineOfSight(t, p, a.at, { eyeHeight: PHONE_HEIGHT_M, targetHeight: MAST_HEIGHT_M });
  return los.visible ? { covered: true, reason: 'covered', distance: d } : { covered: false, reason: 'blocked', distance: d };
}

export interface CoverageGrid {
  step: number;
  nx: number;
  ny: number;
  /** row-major from the south-west corner; the cell (i, j) is centred on ((i + ½)·step, (j + ½)·step) */
  covered: Uint8Array;
  /** the share of the sheet's cells with coverage, 0..1 */
  share: number;
}

const gridCache = new WeakMap<GeneratedMap, Map<number, CoverageGrid>>();

/** Coverage of the whole sheet, one sample per `step`-metre cell (cached per map and step). */
export function coverageGrid(m: GeneratedMap, step = COVERAGE_GRID_M): CoverageGrid {
  let per = gridCache.get(m);
  if (!per) gridCache.set(m, (per = new Map()));
  const hit = per.get(step);
  if (hit) return hit;
  const nx = Math.ceil(m.terrain.width / step);
  const ny = Math.ceil(m.terrain.height / step);
  const covered = new Uint8Array(nx * ny);
  let n = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (coverageAt(m, [(i + 0.5) * step, (j + 0.5) * step]).covered) {
        covered[i + j * nx] = 1;
        n++;
      }
    }
  }
  const g = { step, nx, ny, covered, share: n / (nx * ny) };
  per.set(step, g);
  return g;
}

export interface CoverageStretch {
  /** distances along the path, metres */
  from: number;
  to: number;
  covered: boolean;
}

export interface CoverageAlong {
  length: number;
  stretches: CoverageStretch[];
  coveredM: number;
  uncoveredM: number;
  /** coveredM / length, 0..1 */
  share: number;
  /** the longest stretch without coverage, metres */
  longestGapM: number;
}

/** The stretches of a path with and without coverage, in order. */
export function coverageAlong(m: GeneratedMap, path: readonly Pt[], step = COVERAGE_STEP_M): CoverageAlong {
  const length = pathLength(path);
  const at = (s: number) => coverageAt(m, pointAtArc(path, s)).covered;
  const n = Math.max(1, Math.ceil(length / step));
  const stretches: CoverageStretch[] = [];
  let start = 0;
  let state = at(0);
  let prevS = 0;
  for (let i = 1; i <= n; i++) {
    const s = (length * i) / n;
    const c = at(s);
    if (c !== state) {
      // refine the edge between prevS and s by bisection
      let lo = prevS;
      let hi = s;
      for (let k = 0; k < 8 && hi - lo > 0.5; k++) {
        const mid = (lo + hi) / 2;
        if (at(mid) === state) lo = mid;
        else hi = mid;
      }
      const edge = (lo + hi) / 2;
      stretches.push({ from: start, to: edge, covered: state });
      start = edge;
      state = c;
    }
    prevS = s;
  }
  stretches.push({ from: start, to: length, covered: state });
  const coveredM = stretches.filter((x) => x.covered).reduce((a, x) => a + (x.to - x.from), 0);
  const uncovered = stretches.filter((x) => !x.covered);
  return {
    length,
    stretches,
    coveredM,
    uncoveredM: length - coveredM,
    share: length > 0 ? coveredM / length : 0,
    longestGapM: uncovered.reduce((a, x) => Math.max(a, x.to - x.from), 0),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// offline map

/** A downloaded rectangle, metres from the sheet's south-west corner (x0 < x1, y0 < y1). */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The rectangle between two corners, in any order. */
export const rectOf = (a: Pt, b: Pt): Rect => ({ x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) });

export const rectContains = (r: Rect, p: Pt, margin = 0): boolean =>
  p[0] >= r.x0 + margin && p[0] <= r.x1 - margin && p[1] >= r.y0 + margin && p[1] <= r.y1 - margin;

/** Area of a rectangle, square kilometres. */
export const rectAreaKm2 = (r: Rect): number => ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6;

export interface OfflineCheck {
  covers: boolean;
  /** metres of the route (sampled every 10 m) lying outside the rectangle shrunk by the margin */
  outsideM: number;
  /** the largest distance by which a route point lies outside that shrunk rectangle, metres */
  worstM: number;
}

/** Does a downloaded rectangle contain the whole route, with OFFLINE_MARGIN_M to spare? */
export function offlineCovers(rect: Rect | null, path: readonly Pt[], margin = OFFLINE_MARGIN_M): OfflineCheck {
  if (!rect) return { covers: false, outsideM: pathLength(path), worstM: Infinity };
  const length = pathLength(path);
  const n = Math.max(1, Math.ceil(length / OFFLINE_STEP_M));
  const pts: Pt[] = [...path];
  for (let i = 0; i <= n; i++) pts.push(pointAtArc(path, (length * i) / n));
  let worst = 0;
  for (const p of pts) {
    const out = Math.max(rect.x0 + margin - p[0], p[0] - (rect.x1 - margin), rect.y0 + margin - p[1], p[1] - (rect.y1 - margin), 0);
    worst = Math.max(worst, out);
  }
  let outside = 0;
  for (let i = 0; i < n; i++) {
    const p = pointAtArc(path, (length * (i + 0.5)) / n);
    if (!rectContains(rect, p, margin)) outside += length / n;
  }
  return { covers: worst === 0, outsideM: outside, worstM: worst };
}

export type TileState = 'online' | 'offline' | 'none';

/** What a phone map app shows at p: tiles fetched over the network, tiles from the download, or a blank map. */
export function tileState(m: GeneratedMap, p: Pt, rect: Rect | null): TileState {
  if (coverageAt(m, p).covered) return 'online';
  if (rect && rectContains(rect, p)) return 'offline';
  return 'none';
}

/** The position fix and error circle of a phone; independent of coverage (see Dynamics). */
export function gpsFix(env: GpsEnv = 'open', satellites: number = GPS_SATELLITES_DEFAULT): GpsFixEstimate {
  return estimateGpsFix(satellites, env);
}

// ---------------------------------------------------------------------------------------------------------------
// battery

export interface BatteryInput {
  /** charge at the start, percent of the phone's battery */
  startPct: number;
  /** the reader's own measured drain, percent of the battery per hour */
  drainPctPerHour: number;
  /** the hours the plan covers */
  hours: number;
  /** the charge the reader wants to keep at the end, percent */
  reservePct: number;
  /** a power bank, in percent of the phone's battery */
  bankPct?: number;
  /** the reader's own drain with the screen off or flight mode with GPS, percent per hour */
  lowDrainPctPerHour?: number;
  /** of `hours`, those spent at the low drain */
  lowHours?: number;
}

export interface BatteryPlan {
  /** the charge available: start + bank, percent */
  budgetPct: number;
  /** hours at each drain */
  highHours: number;
  lowHours: number;
  /** the average drain over the hours, percent per hour */
  averageDrain: number;
  /** charge used over the hours, percent */
  usedPct: number;
  /** charge left at the end (negative: it ran out), percent */
  endPct: number;
  /** end charge − reserve, percent */
  marginPct: number;
  /** the end charge is at or above the reserve */
  stays: boolean;
  /** hours until the charge reaches the reserve at the average drain (Infinity at no drain) */
  hoursAvailable: number;
  /** when the charge runs out before the end: after how many hours at the average drain; null when it lasts */
  diesAfterHours: number | null;
}

/** What is wrong with a battery input, in words for a form, or null. */
export function batteryInputProblem(i: BatteryInput): string | null {
  const nums: [string, number | undefined][] = [
    ['startPct', i.startPct],
    ['drainPctPerHour', i.drainPctPerHour],
    ['hours', i.hours],
    ['reservePct', i.reservePct],
    ['bankPct', i.bankPct ?? 0],
    ['lowDrainPctPerHour', i.lowDrainPctPerHour ?? 0],
    ['lowHours', i.lowHours ?? 0],
  ];
  for (const [name, v] of nums) {
    if (v === undefined || !Number.isFinite(v) || v < 0) return `${name} must be a number of 0 or more`;
  }
  if (i.startPct > 100) return 'startPct is a percent of the battery: 100 at most';
  if ((i.lowHours ?? 0) > i.hours) return 'lowHours cannot exceed hours';
  if ((i.lowHours ?? 0) > 0 && i.lowDrainPctPerHour === undefined) return 'lowHours needs lowDrainPctPerHour';
  return null;
}

/** The plan: end charge, whether it stays at or above the reserve, and the hours available. */
export function batteryPlan(i: BatteryInput): BatteryPlan {
  const problem = batteryInputProblem(i);
  if (problem) throw new RangeError(problem);
  const lowHours = i.lowHours ?? 0;
  const highHours = i.hours - lowHours;
  const used = highHours * i.drainPctPerHour + lowHours * (i.lowDrainPctPerHour ?? 0);
  const budget = i.startPct + (i.bankPct ?? 0);
  const avg = i.hours > 0 ? used / i.hours : i.drainPctPerHour;
  const end = budget - used;
  return {
    budgetPct: budget,
    highHours,
    lowHours,
    averageDrain: avg,
    usedPct: used,
    endPct: end,
    marginPct: end - i.reservePct,
    stays: end >= i.reservePct,
    hoursAvailable: avg > 0 ? Math.max(0, (budget - i.reservePct) / avg) : Infinity,
    diesAfterHours: end < 0 && avg > 0 ? budget / avg : null,
  };
}

/** The charge left after `hour` hours at the plan's average drain (never below 0), percent. */
export function batteryLevelAt(i: BatteryInput, hour: number): number {
  const p = batteryPlan(i);
  return Math.max(0, p.budgetPct - p.averageDrain * hour);
}

// ---------------------------------------------------------------------------------------------------------------
// track and message

/**
 * A recorded track: a point every `everyM` metres. A path (points) is resampled by arc length, first and last
 * point kept; a walk's samples ({ at }) are thinned to those at least `everyM` from the last kept, the last kept.
 */
export function recordTrack(source: readonly Pt[] | readonly { at: Pt }[], everyM: number = TRACK_EVERY_M): Pt[] {
  if (source.length === 0) return [];
  if (!(everyM > 0)) throw new RangeError('everyM must be positive');
  if (!Array.isArray(source[0])) {
    const walk = source as readonly { at: Pt }[];
    const out: Pt[] = [walk[0].at];
    for (let i = 1; i < walk.length - 1; i++) {
      if (dist(out[out.length - 1], walk[i].at) >= everyM) out.push(walk[i].at);
    }
    if (walk.length > 1) out.push(walk[walk.length - 1].at);
    return out;
  }
  const path = source as readonly Pt[];
  const length = pathLength(path);
  const out: Pt[] = [];
  for (let s = 0; s < length; s += everyM) out.push(pointAtArc(path, s));
  out.push(path[path.length - 1]);
  return out;
}

export interface ShareMessage {
  text: string;
  /** the nearest landmark's label, or null when none lies within LABEL_SNAP_M */
  place: string | null;
  ref: string;
  time: string;
}

/** The text of a location message: place (when there is one), the 4+4 grid reference, the time. */
export function shareMessage(m: GeneratedMap, p: Pt, minutes: number): ShareMessage {
  const ref = formatGridRef(m.toGrid(p), 4);
  const label = waypointLabel(m, p);
  const near = landmarks(m).some((l) => l.label === label && dist(l.at, p) <= LABEL_SNAP_M);
  const place = near ? label : null;
  const time = clock(minutes);
  const where = place ? `ליד ${place}, נ״צ ${ref} (ריבוע של 100 מ׳)` : `נ״צ ${ref} (ריבוע של 100 מ׳)`;
  return { text: `המיקום שלי: ${where}, בשעה ${time}.`, place, ref, time };
}

// ---------------------------------------------------------------------------------------------------------------
// timeline of a walked route

export interface TimelineLeg {
  /** minutes from the start where the leg begins and ends */
  from: number;
  to: number;
  path: Pt[];
  length: number;
}

export interface Timeline {
  legs: TimelineLeg[];
  /** the whole route's path, legs joined */
  path: Pt[];
  length: number;
  /** Naismith minutes of the whole route */
  minutes: number;
}

/** A route as a walk in time. Returns null for fewer than two points. */
export function routeTimeline(m: GeneratedMap, plan: RoutePlan, factor = 1): Timeline | null {
  if (plan.points.length < 2) return null;
  const f = routeFacts(m, plan, factor);
  const legs: TimelineLeg[] = [];
  const path: Pt[] = [];
  let t = 0;
  for (const l of f.legs) {
    legs.push({ from: t, to: t + l.minutes, path: l.path, length: l.length });
    t += l.minutes;
    for (const p of l.path) if (path.length === 0 || dist(path[path.length - 1], p) > 0.5) path.push(p);
  }
  return { legs, path, length: f.length, minutes: f.minutes };
}

/** Where the walker is `minutes` after the start (clamped to the route). */
export function positionAt(tl: Timeline, minutes: number): Pt {
  const t = Math.max(0, Math.min(tl.minutes, minutes));
  for (const l of tl.legs) {
    if (t <= l.to || l === tl.legs[tl.legs.length - 1]) {
      const span = l.to - l.from;
      const f = span > 0 ? Math.max(0, Math.min(1, (t - l.from) / span)) : 1;
      return pointAtArc(l.path, l.length * f);
    }
  }
  return tl.path[tl.path.length - 1];
}

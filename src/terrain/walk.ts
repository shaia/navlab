/**
 * Walking a leg in the field (chapter 7, ניווט בשטח עם מפה): a simulated walker who steers on a compass azimuth
 * with an occasional glance or with steering marks, counts double paces, goes round obstacles, follows a wadi,
 * a ridge or a contour, gets lost and finds a catching line, and is compared with the plan afterwards.
 * Every behavioural number here is a COURSE MODEL constant: the simulation's illustrative choice, tuned so that
 * the effects the lessons teach are visible. Lessons say "in the simulation" and quote numbers only from
 * scripts/walk-facts.ts, never as field facts.
 *
 * MODEL SPECIFICATION
 *   System      A generated map (src/terrain/map.ts), plane geometry in metres (x east, y north, grid north = +y).
 *               One walker, eye 1.7 m, who keeps a magnetic azimuth (the compass reading) and counts double paces.
 *               A route and its legs are those of src/terrain/route.ts. Everything is deterministic in `seed`.
 *   Dynamics    - Heading. The compass azimuth is magnetic; the ground heading is magneticToGrid(azimuth + errors)
 *                 (declination 5°). Errors: `biasDeg` (a constant misreading, wrong declination, interference) plus
 *                 a method-dependent part.
 *                 'glance': the walker looks at the compass at the start and now and then, and otherwise walks by
 *                 feel. The heading error is a random walk: every 10 m of walking it changes by a draw from a normal
 *                 distribution with standard deviation GLANCE_STEP_SD_DEG (× NIGHT_GLANCE_FACTOR at night). It
 *                 does not come back: it grows with distance (standard deviation GLANCE_STEP_SD_DEG·√(d/10 m)).
 *                 'marks': the walker sights along the bearing and picks the farthest point on it, at most
 *                 `markRange` ahead (MARK_RANGE_DAY_M by day, MARK_RANGE_NIGHT_M at night, at most
 *                 MARK_VISIBILITY_FRACTION of the visibility) from which the ground does not hide a mark of height
 *                 MARK_HEIGHT_M, and walks straight to it; at night the mark must stand against the sky (the ground
 *                 behind it must not rise above the sightline to its top). The sighting itself has an error with
 *                 standard deviation MARK_SIGHT_SD_DEG (× NIGHT_SIGHT_FACTOR at night), drawn once per mark; the
 *                 bias is part of every sighting. At the mark the walker sights again from where they stand, so
 *                 wander is erased at every mark but a bias is not. With no mark in sight the walker glances for
 *                 GLANCE_BLIND_M and tries again.
 *               - Pace. The walker calibrated `pacesPer100m` double paces per 100 m (default 65) on flat, open
 *                 ground by day: a base pace of 100/pacesPer100m metres. The true pace length is the base length
 *                 times a slope factor (1 − PACE_UP_PER_DEG·slope uphill, 1 + PACE_DOWN_PER_DEG·slope downhill up to
 *                 PACE_DOWN_MAX, slope in degrees along the heading, at least PACE_MIN_FACTOR), times PACE_WOOD in
 *                 woods, PACE_ORCHARD in orchards (the course's own choices), PACE_NIGHT at night and PACE_FOG in
 *                 fog. The directions (longer downhill, shorter uphill, shorter in darkness and fog) follow FM
 *                 3-25.26 5-3a; every number is the simulation's. Wind, sand, gravel, mud, load and fatigue are not
 *                 modelled. The walker counts paces (continuously, rounded at the end) and
 *                 converts the count with their calibration, so the estimated distance is count/pacesPer100m·100 m,
 *                 and differs from the true distance wherever the factor is not 1.
 *               - Time. Naismith on the true path (5 km/h, + 10 min per 100 m of climb, the climb being the sum of
 *                 the rises over 2 m steps), times a time factor: NIGHT_TIME_FACTOR at night, WOOD_TIME_FACTOR in
 *                 woods, ORCHARD_TIME_FACTOR in orchards; plus MARK_PAUSE_MIN for each mark sighting.
 *               - Walks end when the paces asked for are counted (distance → paces by the calibration), or at an
 *                 obstacle polygon, at a slope of `steepStopDeg` or more, at the sheet's edge, or at a catching
 *                 feature when asked.
 *               - Box detour (עקיפה בריבוע): turn 90° to a side and count `out` paces, turn back to the azimuth and
 *                 count `forward` paces, turn 90° toward the line and count `back` paces; each turn carries a
 *                 normal error with standard deviation TURN_SD_DEG. The lateral error is (out − back) paces times
 *                 the pace lengths actually met on the two legs; with equal counts it is not zero if the ground
 *                 is not alike on the two legs. Mark detour: sight a mark beyond the obstacle on the bearing,
 *                 walk round the polygon with DETOUR_CLEARANCE_M to spare, and go to the mark.
 *               - Tracking. Expected events of a leg: the checkpoints of route.ts (crossings of ways and wadis of
 *                 order 2+), crests and dips of the profile with a prominence of RELIEF_PROMINENCE_M or more,
 *                 and landmarks abeam (within ABEAM_MAX_M of the path, in view from the abeam point). An event is
 *                 expected at its map distance d; the walker knows only the estimated distance (paces); the event
 *                 is overdue when the estimated distance passes d + tol, tol = max(TRACK_TOL_MIN_M,
 *                 TRACK_TOL_FRAC·d).
 *               - Relief. Wadi: along the polyline of the reach (and on into the reach that continues it) with a
 *                 lateral wander of standard deviation WADI_WANDER_SD_M. Ridge: at each 10 m choose the highest
 *                 point of the cross-section RIDGE_LOOKAHEAD_M ahead within ±RIDGE_HALFWIDTH_M, turning at most
 *                 RIDGE_MAX_TURN_DEG a step, with a pull toward the hint direction. Contour walk: walk along the
 *                 contour (perpendicular to the fall line, on the side of the hint), rotate by the random error
 *                 by an unbiased random heading error (CONTOUR_DRIFT_SD_DEG, CONTOUR_DRIFT_KEEP: the walker drifts up or down without noticing),
 *                 and correct toward the uphill (downhill) side by CONTOUR_CORRECT_DEG when the height is more
 *                 than `holdErr` metres below (above) the start (a walker who does not check has holdErr = ∞).
 *               - Lost. relocateToCatch walks a bearing until the first way or wadi (order ≥ 2) is crossed at
 *                 MIN_CATCH_DEG or more, ignoring the first 20 m, as in route.ts.
 *   Boundary    Walks stop at the sheet's edge. A route's legs are walked from their planned waypoints (the walker
 *               recognises each waypoint and starts the next leg from it) unless `snap` is false.
 *   Ignored     Fatigue, load, weather, terrain roughness beyond slope and cover, the walker's own height and
 *               stride length changing with speed, individual trees and rocks as obstacles, a real compass's
 *               needle settling time, the exact shape of a detour round a real obstacle, the learner's pace
 *               count slips (a counted pace is never lost or doubled).
 *   Valid when  Legs within the sheet (≤ 7.5 km). Marks need open ground; woods hide marks only through the
 *               ground model (trees as visual obstacles are ignored).
 *   Failure     No mark in sight: the walker glances. A wadi reach that ends: the walker goes on into the continuing
 *   modes       reach if one starts within 60 m, else stops (`ended`). Ridge or contour walks that leave the sheet
 *               stop at the edge. A box detour or mark detour that starts inside the obstacle skips the entry.
 */

import type { GeneratedMap } from "./map";
import { rng, seedOf } from "./noise";
import {
  angleDiff,
  azimuth,
  dist,
  norm360,
  pathLength,
  travel,
  type Pt,
} from "./geo";
import { magneticToGrid } from "./compass";
import { lineOfSight } from "./relief";
import { landmarks, sight } from "./orientation";
import {
  END_GAP,
  LINEAR_HE,
  MIN_CATCH_DEG,
  MIN_WADI_ORDER,
  NAISMITH_KMH,
  NAISMITH_MIN_PER_100M_CLIMB,
  legFacts,
  linearFeatures,
  pathProfile,
  pointAtArc,
  projectOnPolyline,
  subPolyline,
  type LegFacts,
  type LegPlan,
  type LinearFeature,
  type RoutePlan,
} from "./route";

// ---------------------------------------------------------------------------------------------------------------
// COURSE MODEL constants: the simulation's illustrative choices, not field facts

/** Integration step, metres. */
export const STEP_M = 2;
/** The track keeps a point every this many metres of true distance. */
export const TRACK_STEP_M = 10;
/** Double paces per 100 m when the reader has not calibrated their own (lessons 3.4, 5.2). */
export const DEFAULT_PACES_PER_100M = 65;
/** Glance method: the heading error changes by a normal draw of this standard deviation every 10 m, degrees. */
export const GLANCE_STEP_SD_DEG = 0.35;
/** The glance wander is this many times larger at night (the ground cannot be seen). */
export const NIGHT_GLANCE_FACTOR = 1.5;
/**
 * Marks: the farthest a mark is taken by day, at night, and the largest share of the visibility, metres. These are the
 * simulation's choices: no source gives a spacing in metres (FM 11-6a only says: choose on the ground, the most distant
 * and highest object that stays visible, closer together at night and in fog). Likewise the glance wander and the sighting
 * errors are the course's, not a percentage of the distance from any source.
 */
export const MARK_RANGE_DAY_M = 300;
export const MARK_RANGE_NIGHT_M = 60;
export const MARK_VISIBILITY_FRACTION = 0.3;
/** Marks nearer than this are not worth taking: the walker glances instead, metres. */
export const MARK_MIN_RANGE_M = 25;
/** Candidate marks are tried every this many metres, from the farthest inward. */
export const MARK_CANDIDATE_STEP_M = 20;
/** Height of a generic mark (a bush, a rock, a tree) above the ground, metres. */
export const MARK_HEIGHT_M = 1.5;
/** Standard deviation of the sighting error of one mark, degrees (× NIGHT_SIGHT_FACTOR at night). */
export const MARK_SIGHT_SD_DEG = 1.0;
export const NIGHT_SIGHT_FACTOR = 1.5;
/** Walking toward a mark: standard deviation of the heading jitter per 10 m, degrees (not accumulated). */
export const MARK_APPROACH_SD_DEG = 0.15;
/** A mark is reached within this distance, metres. */
export const MARK_ARRIVE_M = 5;
/** Time taken to sight a mark, minutes. */
export const MARK_PAUSE_MIN = 0.3;
/** With no mark in sight the walker glances for this long before trying again, metres. */
export const GLANCE_BLIND_M = 100;
/** Pace length factors: per degree of slope uphill and downhill, the least factor, woods, orchards, night. */
export const PACE_UP_PER_DEG = 0.012;
export const PACE_DOWN_PER_DEG = 0.004;
/** Downhill the pace lengthens (FM 3-25.26 5-3a gives the direction only), by at most this factor. */
export const PACE_DOWN_MAX = 1.08;
/** Fog (visibility under PACE_FOG_BELOW_M) shortens the pace, as darkness does. */
export const PACE_FOG = 0.95;
export const PACE_FOG_BELOW_M = 1000;
export const PACE_MIN_FACTOR = 0.5;
export const PACE_WOOD = 0.9;
export const PACE_ORCHARD = 0.93;
export const PACE_NIGHT = 0.92;
/** Time factors on Naismith: night, woods, orchards. */
export const NIGHT_TIME_FACTOR = 1.3;
export const WOOD_TIME_FACTOR = 1.15;
export const ORCHARD_TIME_FACTOR = 1.05;
/** Box detour: standard deviation of the error of each 90° turn, degrees. */
export const TURN_SD_DEG = 1.5;
/** Mark detour: clearance round the obstacle and the mark's distance beyond its far edge, metres. */
export const DETOUR_CLEARANCE_M = 15;
export const MARK_BEYOND_M = 15;
/** Tracking: an event is overdue at d + max(TRACK_TOL_MIN_M, TRACK_TOL_FRAC·d). */
export const TRACK_TOL_FRAC = 0.1;
export const TRACK_TOL_MIN_M = 40;
/** A crest or a dip counts as a relief event when its prominence reaches this, metres. */
export const RELIEF_PROMINENCE_M = 12;
/** The walked profile is read with this share of that prominence (the walker's line differs a little from the planned one). */
export const WALKED_PROMINENCE_SHARE = 0.5;
/** A landmark is abeam when the path passes within this distance of it, and its distance must match within the tolerance, metres. */
export const ABEAM_MAX_M = 300;
export const ABEAM_TOL_M = 80;
/** Lateral wander (standard deviation) when following a way and a wadi bed, metres. */
export const WAY_WANDER_SD_M = 3;
export const WADI_WANDER_SD_M = 5;
/** A wadi reach continues into a reach that starts within this distance of its end, metres. */
export const WADI_JOIN_M = 60;
/** Ridge walk: how far ahead the cross-section is read, its half-width, the largest turn per 10 m, the pull to the hint (degrees per step). */
export const RIDGE_LOOKAHEAD_M = 40;
export const RIDGE_HALFWIDTH_M = 60;
export const RIDGE_MAX_TURN_DEG = 20;
export const RIDGE_HINT_PULL_DEG = 3;
/**
 * Contour walk: the heading error about the contour is a seeded, unbiased, persistent random walk (the walker drifts up
 * or down without noticing; no source gives a direction): each 10 m step it becomes CONTOUR_DRIFT_KEEP times itself
 * plus a normal draw of CONTOUR_DRIFT_SD_DEG. The correction when out of tolerance, degrees; the default `holdErr`, metres.
 */
export const CONTOUR_DRIFT_SD_DEG = 5;
export const CONTOUR_DRIFT_KEEP = 0.85;
export const CONTOUR_CORRECT_DEG = 12;
export const CONTOUR_HOLD_ERR_M = 5;
/** Debrief: the corridor half-width about the planned leg, metres. */
export const CORRIDOR_M = 50;
/** The pace breakdown cuts the walk every this many metres of true distance. */
export const SEGMENT_M = 100;
/** Relocation: how far a walk looks for a catching feature, metres. */
export const RELOCATE_MAX_M = 1500;

const EYE_M = 1.7;

// ---------------------------------------------------------------------------------------------------------------
// types

export type WalkMethod = "glance" | "marks";

export interface WalkOpts {
  method?: WalkMethod;
  /** a constant error of the compass azimuth, degrees (positive: the walker drifts clockwise, to the right) */
  biasDeg?: number;
  seed?: number | string;
  /** the reader's calibration, double paces per 100 m */
  pacesPer100m?: number;
  night?: boolean;
  /** meteorological visibility, metres */
  visibility?: number;
  /** scenario obstacles: polygons the walker cannot enter */
  obstacles?: readonly (readonly Pt[])[];
  /** stop where the slope along the heading reaches this many degrees (gorge walls) */
  steepStopDeg?: number;
  /** stop at the first way or wadi crossed at MIN_CATCH_DEG or more (past the first 20 m) */
  stopAtCatch?: boolean;
  /**
   * The walker corrects the pace for the terrain (lesson 7.1): the walker knows from the map's slopes, woods and the night
   * how much shorter the pace will be and counts that many paces for the distance, and the estimate of the
   * distance walked uses the same correction. Default false: the count is converted with the flat calibration.
   */
  correctPace?: boolean;
}

export interface WalkPoint {
  at: Pt;
  /** true distance walked, metres */
  s: number;
  /** minutes since the start */
  min: number;
  /** ground height */
  z: number;
  /** double paces counted so far */
  paces: number;
  /** the distance the walker believes they have walked, metres (the count by their calibration, corrected if correctPace) */
  est: number;
}

export interface PaceSegment {
  fromS: number;
  toS: number;
  /** paces counted in the segment */
  paces: number;
  /** true length, metres */
  trueM: number;
  /** length the count suggests by the calibration, metres */
  estimatedM: number;
  /** mean pace factor (true pace length over the base length) */
  factor: number;
  /** mean slope along the heading, degrees (positive uphill) */
  slopeDeg: number;
  /** shares of the segment in woods and orchards, 0..1 */
  wood: number;
  orchard: number;
}

export interface Blocked {
  kind: "obstacle" | "steep" | "edge";
  at: Pt;
  s: number;
}

export interface Caught {
  feature: string;
  kind: LinearFeature["kind"];
  at: Pt;
  /** walked distance when it was crossed, metres */
  s: number;
  /** the angle of the crossing, degrees */
  angle: number;
}

export interface WalkResult {
  track: WalkPoint[];
  start: Pt;
  end: Pt;
  /** the intended line (a polyline) */
  intended: Pt[];
  /** the intended length, metres */
  intendedLength: number;
  pacesCounted: number;
  /** distance suggested by the count and the calibration, metres */
  distanceEstimated: number;
  trueDistance: number;
  /** estimated − true, metres */
  distanceError: number;
  /** signed distance of the end from the intended line, metres: positive to the right of the walking direction */
  lateral: number;
  /** the largest |lateral| along the track, metres */
  maxLateral: number;
  /** the end's distance from the intended end, metres */
  endError: number;
  minutes: number;
  /** the marks sighted (method 'marks') */
  marks: Pt[];
  /** the per-100 m breakdown of the count */
  breakdown: PaceSegment[];
  blocked: Blocked | null;
  caught: Caught | null;
  /** the grid heading of the compass setting, degrees (before errors) */
  gridAz: number;
  pacesPer100m: number;
}

export interface PaceInfo {
  /** true pace length (one double pace), metres */
  length: number;
  /** length / base length */
  factor: number;
  /** slope along the heading, degrees, positive uphill */
  slopeDeg: number;
  cover: "open" | "wood" | "orchard";
  night: boolean;
  /** the calibrated base length, metres */
  base: number;
}

// ---------------------------------------------------------------------------------------------------------------
// geometry helpers

const D2R = Math.PI / 180;

/** Signed distance of p from the polyline's nearest segment: positive to the right of the walking direction. */
export function signedLateral(line: readonly Pt[], p: Pt): number {
  const q = projectOnPolyline(line, p);
  const a = line[Math.min(q.seg, line.length - 2)];
  const b = line[Math.min(q.seg + 1, line.length - 1)];
  const az = azimuth(a, b);
  const rel = ((azimuth(q.at, p) - az + 540) % 360) - 180;
  if (q.d < 1e-9) return 0;
  return rel > 0 ? q.d : -q.d;
}

/**
 * Signed lateral distance of a leg's end point: as signedLateral, but a point past the line's last point is measured
 * from the line's extension (straight on beyond the end), so walking too far is not reported as a sideways error.
 */
export function endLateral(line: readonly Pt[], p: Pt): number {
  const n = line.length;
  if (n < 2) return 0;
  const a = line[n - 2];
  const b = line[n - 1];
  const len = Math.max(dist(a, b), 1e-9);
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const beyond = (p[0] - b[0]) * ux + (p[1] - b[1]) * uy;
  if (beyond <= 0) return signedLateral(line, p);
  // right of the walking direction (x east, y north) is positive
  return (p[0] - b[0]) * uy - (p[1] - b[1]) * ux;
}

function inPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (
      yi > p[1] !== yj > p[1] &&
      p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi
    )
      inside = !inside;
  }
  return inside;
}

/** Where segment a→b crosses segment c→d: the fractions along each, or null. */
function segHit(a: Pt, b: Pt, c: Pt, d: Pt): { t: number; u: number } | null {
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
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

const gaussOf = (r: () => number) => () => {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
};

const inSheet = (m: GeneratedMap, p: Pt) =>
  p[0] >= 0 && p[1] >= 0 && p[0] <= m.terrain.width && p[1] <= m.terrain.height;

// ---------------------------------------------------------------------------------------------------------------
// pace length

/** The true pace length at a point, walking toward the grid azimuth `dir`. */
export function paceLength(
  m: GeneratedMap,
  at: Pt,
  dir: number,
  opts: { pacesPer100m?: number; night?: boolean; visibility?: number } = {},
): PaceInfo {
  const t = m.terrain;
  const base = 100 / (opts.pacesPer100m ?? DEFAULT_PACES_PER_100M);
  const a = travel(at, dir, 10);
  const b = travel(at, dir, -10);
  const slopeDeg =
    Math.atan2(t.at(a[0], a[1]) - t.at(b[0], b[1]), 20) / D2R || 0;
  let f =
    slopeDeg >= 0
      ? 1 - PACE_UP_PER_DEG * slopeDeg
      : 1 + PACE_DOWN_PER_DEG * -slopeDeg;
  f = Math.min(PACE_DOWN_MAX, Math.max(PACE_MIN_FACTOR, f));
  const k = t.nodeAt(at[0], at[1]);
  const cover = m.features.wood[k]
    ? "wood"
    : m.features.orchard[k]
      ? "orchard"
      : "open";
  if (cover === "wood") f *= PACE_WOOD;
  else if (cover === "orchard") f *= PACE_ORCHARD;
  if (opts.night) f *= PACE_NIGHT;
  if (opts.visibility !== undefined && opts.visibility < PACE_FOG_BELOW_M)
    f *= PACE_FOG;
  f = Math.max(PACE_MIN_FACTOR * 0.8, f);
  return {
    length: base * f,
    factor: f,
    slopeDeg,
    cover,
    night: !!opts.night,
    base,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// the walker

interface Cfg {
  pp: number;
  correct: boolean;
  night: boolean;
  visibility: number;
  obstacles: readonly (readonly Pt[])[];
  steepStopDeg: number;
  catchFeatures: LinearFeature[] | null;
  rnd: () => number;
  gauss: () => number;
}

function cfgOf(opts: WalkOpts): Cfg {
  const rnd = rng(seedOf(opts.seed ?? 1));
  return {
    pp: opts.pacesPer100m ?? DEFAULT_PACES_PER_100M,
    correct: !!opts.correctPace,
    night: !!opts.night,
    visibility: opts.visibility ?? 25_000,
    obstacles: opts.obstacles ?? [],
    steepStopDeg: opts.steepStopDeg ?? Infinity,
    catchFeatures: null,
    rnd,
    gauss: gaussOf(rnd),
  };
}

class Walker {
  p: Pt;
  s = 0;
  min = 0;
  paces = 0;
  est = 0;
  track: WalkPoint[] = [];
  marks: Pt[] = [];
  blocked: Blocked | null = null;
  caught: Caught | null = null;
  private nextTrack = TRACK_STEP_M;
  private seg = {
    s0: 0,
    paces0: 0,
    est0: 0,
    slope: 0,
    wood: 0,
    orchard: 0,
    factor: 0,
  };
  readonly breakdown: PaceSegment[] = [];

  constructor(
    readonly m: GeneratedMap,
    start: Pt,
    readonly c: Cfg,
    catchFrom: Pt | null = null,
  ) {
    this.p = start;
    this.track.push(this.point());
    this.origin = catchFrom ?? start;
  }
  private origin: Pt;

  private point(): WalkPoint {
    return {
      at: this.p,
      s: this.s,
      min: this.min,
      z: this.m.terrain.at(this.p[0], this.p[1]),
      paces: this.paces,
      est: this.est,
    };
  }

  get done() {
    return this.blocked !== null || this.caught !== null;
  }

  private flush(toS: number) {
    const g = this.seg;
    const len = toS - g.s0;
    if (len < 1e-6) return;
    const paces = this.paces - g.paces0;
    this.breakdown.push({
      fromS: g.s0,
      toS,
      paces,
      trueM: len,
      estimatedM: this.est - g.est0,
      factor: g.factor / len,
      slopeDeg: g.slope / len,
      wood: g.wood / len,
      orchard: g.orchard / len,
    });
    this.seg = {
      s0: toS,
      paces0: this.paces,
      est0: this.est,
      slope: 0,
      wood: 0,
      orchard: 0,
      factor: 0,
    };
  }

  /** The calibrated base pace, metres. */
  get base() {
    return 100 / this.c.pp;
  }

  /**
   * One step of at most `ds` metres toward grid azimuth `h`, adding at most `maxEst` metres to the estimated
   * distance. False when blocked.
   */
  advance(h: number, ds = STEP_M, maxEst = Infinity): boolean {
    if (this.done) return false;
    const t = this.m.terrain;
    const pl = paceLength(this.m, this.p, h, {
      pacesPer100m: this.c.pp,
      night: this.c.night,
      visibility: this.c.visibility,
    });
    // the estimate grows by d/f per metre without a correction (paces × base), by d with it
    let d = Math.min(
      ds,
      Math.max(0, maxEst) * (this.c.correct ? 1 : pl.factor),
    );
    if (d <= 1e-9) return true;
    const q = travel(this.p, h, d);
    if (!inSheet(this.m, q)) {
      this.blocked = { kind: "edge", at: this.p, s: this.s };
      return false;
    }
    for (const poly of this.c.obstacles) {
      if (inPolygon(q, poly)) {
        this.blocked = { kind: "obstacle", at: this.p, s: this.s };
        return false;
      }
    }
    if (Number.isFinite(this.c.steepStopDeg)) {
      const a = travel(this.p, h, 10);
      const deg =
        Math.atan(
          Math.abs(t.at(a[0], a[1]) - t.at(this.p[0], this.p[1])) / 10,
        ) / D2R;
      if (deg >= this.c.steepStopDeg) {
        this.blocked = { kind: "steep", at: this.p, s: this.s };
        return false;
      }
    }
    if (this.c.catchFeatures) {
      for (const f of this.c.catchFeatures) {
        for (let j = 1; j < f.points.length; j++) {
          const hit = segHit(this.p, q, f.points[j - 1], f.points[j]);
          if (!hit) continue;
          const at: Pt = [
            this.p[0] + (q[0] - this.p[0]) * hit.t,
            this.p[1] + (q[1] - this.p[1]) * hit.t,
          ];
          if (dist(this.origin, at) < 20) continue;
          const segAz = azimuth(f.points[j - 1], f.points[j]);
          const a = angleDiff(h, segAz);
          const ang = Math.min(a, 180 - a);
          if (ang < MIN_CATCH_DEG) continue;
          d *= hit.t;
          this.caught = {
            feature: f.id,
            kind: f.kind,
            at,
            s: this.s + d,
            angle: ang,
          };
          break;
        }
        if (this.caught) break;
      }
      if (this.caught) {
        this.move(this.caught.at, d, pl, h);
        this.track.push(this.point());
        this.flush(this.s);
        return false;
      }
    }
    this.move(q, d, pl, h);
    return true;
  }

  private move(q: Pt, d: number, pl: PaceInfo, h: number) {
    const t = this.m.terrain;
    const z0 = t.at(this.p[0], this.p[1]);
    const z1 = t.at(q[0], q[1]);
    const tf =
      (this.c.night ? NIGHT_TIME_FACTOR : 1) *
      (pl.cover === "wood"
        ? WOOD_TIME_FACTOR
        : pl.cover === "orchard"
          ? ORCHARD_TIME_FACTOR
          : 1);
    this.min +=
      ((d / 1000 / NAISMITH_KMH) * 60 +
        (Math.max(0, z1 - z0) / 100) * NAISMITH_MIN_PER_100M_CLIMB) *
      tf;
    this.paces += d / pl.length;
    this.est += this.c.correct ? d : d / pl.factor;
    this.seg.slope += pl.slopeDeg * d;
    this.seg.factor += pl.factor * d;
    if (pl.cover === "wood") this.seg.wood += d;
    if (pl.cover === "orchard") this.seg.orchard += d;
    this.p = q;
    this.s += d;
    void h;
    while (this.s >= this.nextTrack - 1e-9) {
      this.track.push(this.point());
      this.nextTrack += TRACK_STEP_M;
    }
    if (this.s - this.seg.s0 >= SEGMENT_M - 1e-9) this.flush(this.s);
  }

  /** Walk straight toward a point (with a little jitter) until it is reached or the estimate reaches `targetEst`. */
  toward(q: Pt, targetEst: number, arrive = MARK_ARRIVE_M): void {
    let guard = 0;
    while (
      !this.done &&
      this.est < targetEst - 1e-9 &&
      dist(this.p, q) > arrive &&
      guard++ < 20_000
    ) {
      const jitter = this.c.gauss() * MARK_APPROACH_SD_DEG * 0.45;
      if (
        !this.advance(
          azimuth(this.p, q) + jitter,
          Math.min(STEP_M, dist(this.p, q)),
          targetEst - this.est,
        )
      )
        break;
    }
  }

  /** Walk exactly `n` paces on a grid heading. */
  walkPaces(h: number, n: number): void {
    const target = this.est + n * this.base;
    let guard = 0;
    while (!this.done && this.est < target - 1e-9 && guard++ < 20_000)
      if (!this.advance(h, STEP_M, target - this.est)) break;
  }

  /** Close the walk: the last point and the last segment. */
  close() {
    const last = this.track[this.track.length - 1];
    if (last.s < this.s - 1e-9) this.track.push(this.point());
    this.flush(this.s);
  }
}

function result(w: Walker, intended: Pt[], gridAz: number): WalkResult {
  w.close();
  const len = pathLength(intended);
  let maxLat = 0;
  for (const q of w.track)
    maxLat = Math.max(maxLat, Math.abs(signedLateral(intended, q.at)));
  const est = w.est;
  return {
    track: w.track,
    start: w.track[0].at,
    end: w.p,
    intended,
    intendedLength: len,
    pacesCounted: Math.round(w.paces),
    distanceEstimated: est,
    trueDistance: w.s,
    distanceError: est - w.s,
    lateral: signedLateral(intended, w.p),
    maxLateral: maxLat,
    endError: dist(w.p, intended[intended.length - 1]),
    minutes: w.min,
    marks: w.marks,
    breakdown: w.breakdown,
    blocked: w.blocked,
    caught: w.caught,
    gridAz,
    pacesPer100m: w.c.pp,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// walking a bearing

export interface WalkTarget {
  /** the distance the walker meant to walk: converted to paces by their calibration */
  distance?: number;
  /** or the paces to count */
  paces?: number;
}

/**
 * The farthest point on the grid azimuth `dir` from `p` where a generic mark (a bush, a rock, a tree: MARK_HEIGHT_M)
 * can be seen, within the mark range of the day or the night and of the visibility; null when there is none.
 */
export function markOnBearing(
  m: GeneratedMap,
  p: Pt,
  dir: number,
  view: { night?: boolean; visibility?: number } = {},
): Pt | null {
  const t = m.terrain;
  const night = !!view.night;
  let range = night ? MARK_RANGE_NIGHT_M : MARK_RANGE_DAY_M;
  range = Math.min(
    range,
    (view.visibility ?? 25_000) * MARK_VISIBILITY_FRACTION,
  );
  if (range < MARK_MIN_RANGE_M) return null;
  const zEye = t.at(p[0], p[1]) + EYE_M;
  for (
    let r = range;
    r >= MARK_MIN_RANGE_M - 1e-9;
    r -= MARK_CANDIDATE_STEP_M
  ) {
    const q = travel(p, dir, r);
    if (!inSheet(m, q)) continue;
    if (
      !lineOfSight(t, p, q, {
        eyeHeight: EYE_M,
        targetHeight: MARK_HEIGHT_M,
        step: 10,
      }).visible
    )
      continue;
    if (night) {
      const beyond = travel(q, dir, 40);
      if (inSheet(m, beyond)) {
        const top = Math.atan2(t.at(q[0], q[1]) + MARK_HEIGHT_M - zEye, r);
        const back = Math.atan2(t.at(beyond[0], beyond[1]) - zEye, r + 40);
        if (top <= back) continue;
      }
    }
    return q;
  }
  return null;
}

/** The mark of a sighting on the compass bearing: the farthest visible point, the sighting error drawn from the walker's stream. */
function pickMark(w: Walker, magAz: number, bias: number): Pt | null {
  const c = w.c;
  const sd = MARK_SIGHT_SD_DEG * (c.night ? NIGHT_SIGHT_FACTOR : 1);
  return markOnBearing(
    w.m,
    w.p,
    magneticToGrid(magAz + bias + c.gauss() * sd),
    c,
  );
}

/**
 * Walk from `from` on the magnetic azimuth `magAz` until the distance (or the paces) is counted.
 * The intended line starts at `from` and runs on the grid azimuth of the compass setting.
 */
export function walkBearing(
  m: GeneratedMap,
  from: Pt,
  magAz: number,
  target: WalkTarget,
  opts: WalkOpts = {},
): WalkResult {
  const c = cfgOf(opts);
  if (opts.stopAtCatch)
    c.catchFeatures = linearFeatures(m).filter(
      (f) => f.kind !== "wadi" || (f.order ?? 1) >= MIN_WADI_ORDER,
    );
  const method = opts.method ?? "glance";
  const bias = opts.biasDeg ?? 0;
  const goalEst = target.distance ?? (target.paces ?? 0) * (100 / c.pp);
  const gridAz = magneticToGrid(magAz);
  const intendedLen = goalEst;
  const intended: Pt[] = [from, travel(from, gridAz, intendedLen)];
  const w = new Walker(m, from, c);
  const wanderSd = GLANCE_STEP_SD_DEG * (c.night ? NIGHT_GLANCE_FACTOR : 1);
  let err = 0;
  let nextWander = 10;
  const glanceFor = (limitS: number) => {
    let guard = 0;
    while (
      !w.done &&
      w.est < goalEst - 1e-9 &&
      w.s < limitS - 1e-9 &&
      guard++ < 50_000
    ) {
      while (w.s >= nextWander - 1e-9) {
        err += c.gauss() * wanderSd;
        nextWander += 10;
      }
      if (
        !w.advance(magneticToGrid(magAz + bias + err), STEP_M, goalEst - w.est)
      )
        break;
    }
  };
  if (method === "glance") glanceFor(Infinity);
  else {
    let guard = 0;
    while (!w.done && w.est < goalEst - 1e-9 && guard++ < 5000) {
      const mk = pickMark(w, magAz, bias);
      if (mk) {
        w.marks.push(mk);
        w.min += MARK_PAUSE_MIN;
        w.toward(mk, goalEst);
        err = 0;
        nextWander = w.s + 10;
      } else {
        glanceFor(w.s + GLANCE_BLIND_M);
        err = 0;
        nextWander = w.s + 10;
      }
    }
  }
  return result(w, intended, gridAz);
}

/** Walk straight to a chosen point (a landmark, a steering mark), within MARK_ARRIVE_M of it. */
export function walkToMark(
  m: GeneratedMap,
  from: Pt,
  to: Pt,
  opts: WalkOpts = {},
): WalkResult {
  const c = cfgOf(opts);
  if (opts.stopAtCatch)
    c.catchFeatures = linearFeatures(m).filter(
      (f) => f.kind !== "wadi" || (f.order ?? 1) >= MIN_WADI_ORDER,
    );
  const w = new Walker(m, from, c);
  w.toward(to, Infinity);
  return result(w, [from, to], azimuth(from, to));
}

// ---------------------------------------------------------------------------------------------------------------
// following a polyline (a way, a wadi bed)

function walkPolyline(
  m: GeneratedMap,
  path: readonly Pt[],
  wanderSd: number,
  opts: WalkOpts,
): WalkResult {
  const c = cfgOf(opts);
  const total = pathLength(path);
  const w = new Walker(m, path[0], c);
  let off = 0;
  let guard = 0;
  while (!w.done && guard++ < 50_000) {
    const q = projectOnPolyline(path, w.p);
    if (total - q.s < 1) break;
    off = off * 0.8 + c.gauss() * wanderSd * 0.6;
    const ahead = pointAtArc(path, Math.min(total, q.s + 10));
    const az = azimuth(w.p, ahead);
    const lateralAim = travel(ahead, az + 90, off);
    if (!w.advance(azimuth(w.p, lateralAim), STEP_M)) break;
  }
  return result(w, [...path], azimuth(path[0], path[path.length - 1]));
}

/** Walk the way `wayId` between the points of it nearest to `from` and `to`. */
export function followWay(
  m: GeneratedMap,
  from: Pt,
  to: Pt,
  wayId: string,
  opts: WalkOpts = {},
): WalkResult {
  const way = m.features.ways.find((x) => x.id === wayId);
  if (!way)
    return walkBearing(
      m,
      from,
      norm360(azimuth(from, to) - 5),
      { distance: dist(from, to) },
      opts,
    );
  const sa = projectOnPolyline(way.points, from).s;
  const sb = projectOnPolyline(way.points, to).s;
  return walkPolyline(
    m,
    subPolyline(way.points, sa, sb),
    WAY_WANDER_SD_M,
    opts,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// legs and routes

/** Walk one leg of a plan: a compass leg on its azimuth for its length, a way leg along the way. */
export function walkLeg(
  m: GeneratedMap,
  leg: LegPlan,
  opts: WalkOpts = {},
): WalkResult {
  const f = legFacts(m, leg);
  if (f.follow && !f.offWay)
    return followWay(m, leg.from, leg.to, f.follow, opts);
  return walkBearing(m, leg.from, f.magAz, { distance: f.air }, opts);
}

export interface RouteWalk {
  plan: RoutePlan;
  legs: WalkResult[];
}

/** Walk a whole route. With `snap` (default) each leg starts at its planned waypoint. */
export function walkRoute(
  m: GeneratedMap,
  plan: RoutePlan,
  opts: WalkOpts & { snap?: boolean } = {},
): RouteWalk {
  const legs: WalkResult[] = [];
  let at: Pt = plan.points[0];
  for (let i = 1; i < plan.points.length; i++) {
    const from = opts.snap === false ? at : plan.points[i - 1];
    const leg: LegPlan = {
      from,
      to: plan.points[i],
      follow: plan.follow?.[i - 1] ?? undefined,
    };
    const r = walkLeg(m, leg, { ...opts, seed: `${opts.seed ?? 1}:${i}` });
    legs.push(r);
    at = r.end;
  }
  return { plan, legs };
}

// ---------------------------------------------------------------------------------------------------------------
// obstacles

export interface BoxDetour {
  track: WalkPoint[];
  end: Pt;
  /** the three legs of the detour */
  legs: { heading: number; paces: number; trueM: number }[];
  /** signed distance of the end from the line, metres: positive to the right of the walking direction */
  lateral: number;
  /** progress along the line, metres */
  progress: number;
  pacesCounted: number;
  /** paces taken toward the destination (the forward leg): the only ones that count on the main line (FM 9-4d) */
  mainLinePaces: number;
  /** paces taken sideways (out and back), counted separately */
  sidewaysPaces: number;
  trueDistance: number;
  minutes: number;
  /** the end is back on the line to within this many metres (= |lateral|) */
  offLine: number;
  /** the line the detour started on */
  line: Pt[];
  /** the detour ran into an obstacle polygon (`obstacles`) or the sheet's edge */
  blocked: Blocked | null;
}

/**
 * The 90° offset method: turn to `side`, count `outPaces`; turn back to the azimuth, count `forwardPaces`; turn
 * toward the line, count `backPaces`. The reader's calibration sets the paces; the ground sets their length.
 */
export function boxDetour(
  m: GeneratedMap,
  at: Pt,
  magAz: number,
  side: "left" | "right",
  outPaces: number,
  forwardPaces: number,
  backPaces: number,
  opts: WalkOpts = {},
): BoxDetour {
  const c = cfgOf(opts);
  const bias = opts.biasDeg ?? 0;
  const sgn = side === "right" ? 1 : -1;
  const w = new Walker(m, at, c);
  const spec = [
    { off: 90 * sgn, paces: outPaces },
    { off: 0, paces: forwardPaces },
    { off: -90 * sgn, paces: backPaces },
  ];
  const legs: BoxDetour["legs"] = [];
  for (const sp of spec) {
    const h = magneticToGrid(magAz + sp.off + bias + c.gauss() * TURN_SD_DEG);
    const s0 = w.s;
    w.walkPaces(h, sp.paces);
    legs.push({ heading: h, paces: sp.paces, trueM: w.s - s0 });
  }
  w.close();
  const gridAz = magneticToGrid(magAz);
  const far = travel(at, gridAz, 5000);
  const line: Pt[] = [at, far];
  const dx = w.p[0] - at[0];
  const dy = w.p[1] - at[1];
  const lateral = signedLateral(line, w.p);
  return {
    track: w.track,
    end: w.p,
    legs,
    lateral,
    progress: dx * Math.sin(gridAz * D2R) + dy * Math.cos(gridAz * D2R),
    pacesCounted: Math.round(w.paces),
    mainLinePaces: forwardPaces,
    sidewaysPaces: outPaces + backPaces,
    trueDistance: w.s,
    minutes: w.min,
    offLine: Math.abs(lateral),
    line,
    blocked: w.blocked,
  };
}

export interface MarkDetour {
  hit: boolean;
  track: WalkPoint[];
  /** the mark sighted beyond the obstacle */
  mark: Pt;
  /** the waypoints walked: corner, corner, mark */
  via: Pt[];
  end: Pt;
  lateral: number;
  extraDistance: number;
  pacesCounted: number;
  trueDistance: number;
  minutes: number;
}

/**
 * Sight a mark on the bearing beyond the obstacle, walk round the polygon on `side` and go to the mark.
 * `hit` is false when the bearing does not meet the polygon (the walker simply walks to the mark).
 */
export function markDetour(
  m: GeneratedMap,
  at: Pt,
  magAz: number,
  obstacle: readonly Pt[],
  side: "left" | "right",
  opts: WalkOpts = {},
): MarkDetour {
  const c = cfgOf(opts);
  const bias = opts.biasDeg ?? 0;
  const gridAz = magneticToGrid(magAz);
  const ca = Math.sin(gridAz * D2R);
  const cb = Math.cos(gridAz * D2R);
  // a: along the bearing, l: to the right of it
  const toA = (p: Pt) => (p[0] - at[0]) * ca + (p[1] - at[1]) * cb;
  const toL = (p: Pt) => (p[0] - at[0]) * cb - (p[1] - at[1]) * ca;
  const fromAL = (a: number, l: number): Pt => [
    at[0] + a * ca + l * cb,
    at[1] + a * cb - l * ca,
  ];
  const pts = obstacle.map((p) => [toA(p), toL(p)] as const);
  const crossAs: number[] = [];
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a0, l0] = pts[j];
    const [a1, l1] = pts[i];
    if (l0 === l1 || l0 > 0 === l1 > 0) continue;
    const a = a0 + ((a1 - a0) * (0 - l0)) / (l1 - l0);
    if (a > 0) crossAs.push(a);
  }
  const hit = crossAs.length >= 2;
  const exitA = hit ? Math.max(...crossAs) : 0;
  const markR = hit ? exitA + MARK_BEYOND_M : 0;
  const sd = MARK_SIGHT_SD_DEG * (c.night ? NIGHT_SIGHT_FACTOR : 1);
  const sighted = magneticToGrid(magAz + bias + c.gauss() * sd);
  const mark: Pt = hit ? travel(at, sighted, markR) : at;
  const w = new Walker(m, at, c);
  const via: Pt[] = [];
  if (hit) {
    const sgn = side === "right" ? 1 : -1;
    const aMin = Math.max(
      5,
      Math.min(...pts.map((p) => p[0])) - DETOUR_CLEARANCE_M,
    );
    const aMax = Math.max(...pts.map((p) => p[0])) + DETOUR_CLEARANCE_M;
    const ext =
      side === "right"
        ? Math.max(...pts.map((p) => p[1]))
        : Math.max(...pts.map((p) => -p[1]));
    const off = Math.max(0, ext) + DETOUR_CLEARANCE_M;
    via.push(fromAL(aMin, sgn * off), fromAL(aMax, sgn * off), mark);
    for (const q of via) w.toward(q, Infinity, 3);
  }
  w.close();
  const line: Pt[] = [at, travel(at, gridAz, Math.max(markR, 1))];
  const direct = markR;
  return {
    hit,
    track: w.track,
    mark,
    via,
    end: w.p,
    lateral: signedLateral(line, w.p),
    extraDistance: w.s - direct,
    pacesCounted: Math.round(w.paces),
    trueDistance: w.s,
    minutes: w.min,
  };
}

export interface SteepSegment {
  /** distance along the line from `from`, metres */
  d0: number;
  d1: number;
  at0: Pt;
  at1: Pt;
  /** the steepest slope in the segment, degrees */
  maxDeg: number;
}

/** The stretches of the straight line from → to where the ground rises or falls at `thresholdDeg` or more (gorge walls). */
export function steepOnLine(
  m: GeneratedMap,
  from: Pt,
  to: Pt,
  thresholdDeg: number,
): SteepSegment[] {
  const t = m.terrain;
  const len = dist(from, to);
  const az = azimuth(from, to);
  const win = t.cell;
  const out: SteepSegment[] = [];
  let cur: SteepSegment | null = null;
  for (let d = 0; d <= len; d += 5) {
    const a = travel(from, az, d);
    const b = travel(from, az, Math.min(len, d + win));
    const dd = dist(a, b);
    const deg =
      dd > 0
        ? Math.atan(Math.abs(t.at(b[0], b[1]) - t.at(a[0], a[1])) / dd) / D2R
        : 0;
    if (deg >= thresholdDeg) {
      if (cur) {
        cur.d1 = d;
        cur.at1 = a;
        cur.maxDeg = Math.max(cur.maxDeg, deg);
      } else cur = { d0: d, d1: d, at0: a, at1: a, maxDeg: deg };
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// tracking

export type EventKind = "crossing" | "crest" | "dip" | "landmark";

export interface ExpectedEvent {
  id: string;
  kind: EventKind;
  /** Hebrew name of the event */
  label: string;
  /** expected distance from the leg's start along its path, metres */
  d: number;
  at: Pt;
  feature?: string;
  landmark?: string;
  /** landmarks: signed distance of the path from the landmark side, metres (positive: the landmark lies to the right) */
  lateral?: number;
}

export const trackTolerance = (d: number): number =>
  Math.max(TRACK_TOL_MIN_M, TRACK_TOL_FRAC * d);

/** Local maxima of z with their prominence (the climb to the pass to a higher point, or the end). */
function prominences(
  z: readonly number[],
  sign: 1 | -1,
): { i: number; prom: number }[] {
  const v = z.map((x) => x * sign);
  const out: { i: number; prom: number }[] = [];
  for (let i = 1; i < v.length - 1; i++) {
    if (!(v[i] >= v[i - 1] && v[i] > v[i + 1])) continue;
    let minL = v[i];
    for (let j = i - 1; j >= 0 && v[j] <= v[i]; j--)
      minL = Math.min(minL, v[j]);
    let minR = v[i];
    for (let j = i + 1; j < v.length && v[j] <= v[i]; j++)
      minR = Math.min(minR, v[j]);
    out.push({ i, prom: v[i] - Math.max(minL, minR) });
  }
  return out;
}

/** What a navigator should meet along a leg, in order of distance. */
export function expectedEvents(m: GeneratedMap, leg: LegPlan): ExpectedEvent[] {
  const f = legFacts(m, leg);
  const out: ExpectedEvent[] = [];
  for (const c of f.crossings) {
    out.push({
      id: `cross:${c.feature}:${Math.round(c.d)}`,
      kind: "crossing",
      label: `חציית ${LINEAR_HE[c.kind]}`,
      d: c.d,
      at: c.at,
      feature: c.feature,
    });
  }
  const prof = pathProfile(m, f.path);
  for (const [sign, kind, he] of [
    [1, "crest", "פסגת רכס בדרך"],
    [-1, "dip", "שקע בדרך"],
  ] as const) {
    for (const e of prominences(prof.z, sign)) {
      if (e.prom < RELIEF_PROMINENCE_M) continue;
      out.push({
        id: `${kind}:${Math.round(prof.d[e.i])}`,
        kind,
        label: he,
        d: prof.d[e.i],
        at: pointAtArc(f.path, prof.d[e.i]),
      });
    }
  }
  for (const lm of landmarks(m)) {
    if (lm.kind === "spring") continue;
    const q = projectOnPolyline(f.path, lm.at);
    if (q.d > ABEAM_MAX_M || q.s < END_GAP || q.s > f.length - END_GAP)
      continue;
    if (!sight(m, q.at, lm, EYE_M).visible) continue;
    const segAz = azimuth(
      f.path[q.seg],
      f.path[Math.min(q.seg + 1, f.path.length - 1)],
    );
    const rel = ((azimuth(q.at, lm.at) - segAz + 540) % 360) - 180;
    out.push({
      id: `lm:${lm.id}`,
      kind: "landmark",
      label: `${lm.label} (לצד הדרך)`,
      d: q.s,
      at: q.at,
      landmark: lm.id,
      lateral: rel > 0 ? q.d : -q.d,
    });
  }
  return out.sort((a, b) => a.d - b.d);
}

export interface EventStatus {
  event: ExpectedEvent;
  status: "happened" | "missed" | "pending";
  /** estimated distance (by paces) at which it happened, metres */
  actualEst?: number;
  /** estimated distance at which its absence became noticeable, metres */
  noticeAt: number;
}

export interface Anomaly {
  event: ExpectedEvent | null;
  kind: "missed" | "unexpected";
  /** estimated distance (by paces) at which it becomes noticeable, metres */
  noticeAt: number;
  /** where the walker is then, and its distance from the planned path */
  position: Pt;
  offPath: number;
  /** the feature crossed when nothing was expected */
  feature?: string;
}

export interface TrackCheck {
  statuses: EventStatus[];
  firstMissed: Anomaly | null;
  unexpected: Anomaly[];
  /** the earliest of the missed and the unexpected */
  first: Anomaly | null;
}

type Walked = readonly WalkPoint[] | WalkResult;
const trackOf = (w: Walked): readonly WalkPoint[] =>
  "track" in w ? w.track : w;

/** The estimated distance at a point between track points i and i+1 (interpolated). */
function estAt(track: readonly WalkPoint[], i: number, frac: number): number {
  const a = track[i].est;
  const b = track[Math.min(i + 1, track.length - 1)].est;
  return a + (b - a) * frac;
}

/** Where along the track (index, fraction) it crosses a polyline, and the points. */
function trackCrossings(
  track: readonly WalkPoint[],
  line: readonly Pt[],
): { i: number; frac: number; at: Pt }[] {
  const out: { i: number; frac: number; at: Pt }[] = [];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1].at;
    const b = track[i].at;
    for (let j = 1; j < line.length; j++) {
      const h = segHit(a, b, line[j - 1], line[j]);
      if (h)
        out.push({
          i: i - 1,
          frac: h.t,
          at: [a[0] + (b[0] - a[0]) * h.t, a[1] + (b[1] - a[1]) * h.t],
        });
    }
  }
  return out;
}

/** Arc lengths along `path` at which it crosses `line` (any angle). */
function planCrossings(path: readonly Pt[], line: readonly Pt[]): number[] {
  const out: number[] = [];
  let s0 = 0;
  for (let i = 1; i < path.length; i++) {
    const len = dist(path[i - 1], path[i]);
    for (let j = 1; j < line.length; j++) {
      const h = segHit(path[i - 1], path[i], line[j - 1], line[j]);
      if (h) out.push(s0 + len * h.t);
    }
    s0 += len;
  }
  return out;
}

/**
 * Compare a walk with the events a leg promised. An event that has not happened by its distance + tolerance
 * (distances by the pace count) is `missed`: that is the moment a navigator should notice. Crossings of a way or
 * wadi of order 2+ that the leg did not promise are `unexpected`. `kinds` limits the events considered (a lesson on
 * checkpoints asks for ['crossing']; crests and dips are the least certain events).
 */
export function checkTracking(
  m: GeneratedMap,
  leg: LegPlan,
  walk: Walked,
  opts: { kinds?: readonly EventKind[] } = {},
): TrackCheck {
  const track = trackOf(walk);
  const f = legFacts(m, leg);
  const events = expectedEvents(m, leg).filter(
    (e) => !opts.kinds || opts.kinds.includes(e.kind),
  );
  const estEnd = track[track.length - 1].est;
  const estOf = (p: WalkPoint) => p.est;
  const z = track.map((p) => p.z);
  const walkedRelief = (sign: 1 | -1) =>
    prominences(z, sign)
      .filter((e) => e.prom >= RELIEF_PROMINENCE_M * WALKED_PROMINENCE_SHARE)
      .map((e) => estOf(track[e.i]));
  const crests = walkedRelief(1);
  const dips = walkedRelief(-1);
  const statuses: EventStatus[] = [];
  const matchedCrossings = new Set<string>();
  const offPath = (p: Pt) => projectOnPolyline(f.path, p).d;
  const at = (est: number): Pt => {
    for (const p of track) if (estOf(p) >= est) return p.at;
    return track[track.length - 1].at;
  };
  for (const ev of events) {
    const tol = trackTolerance(ev.d);
    const noticeAt = ev.d + tol;
    let actual: number | undefined;
    if (ev.kind === "crossing") {
      const lf = linearFeatures(m).find((x) => x.id === ev.feature);
      if (lf) {
        for (const c of trackCrossings(track, lf.points)) {
          const e = estAt(track, c.i, c.frac);
          if (
            Math.abs(e - ev.d) <= tol &&
            (actual === undefined ||
              Math.abs(e - ev.d) < Math.abs(actual - ev.d))
          ) {
            actual = e;
            matchedCrossings.add(`${ev.feature}:${c.i}`);
          }
        }
      }
    } else if (ev.kind === "crest" || ev.kind === "dip") {
      actual = (ev.kind === "crest" ? crests : dips).find(
        (e) => Math.abs(e - ev.d) <= tol,
      );
    } else {
      const lm = landmarks(m).find((x) => x.id === ev.landmark);
      if (lm) {
        const q = projectOnPolyline(
          track.map((p) => p.at),
          lm.at,
        );
        const estAbeam = estAt(
          track,
          Math.min(track.length - 1, Math.floor(q.s / TRACK_STEP_M)),
          (q.s % TRACK_STEP_M) / TRACK_STEP_M,
        );
        if (
          Math.abs(estAbeam - ev.d) <= tol &&
          Math.abs(q.d - Math.abs(ev.lateral ?? 0)) <= ABEAM_TOL_M
        )
          actual = estAbeam;
      }
    }
    statuses.push({
      event: ev,
      status:
        actual !== undefined
          ? "happened"
          : estEnd >= noticeAt
            ? "missed"
            : "pending",
      actualEst: actual,
      noticeAt,
    });
  }
  const missed = statuses
    .filter((s) => s.status === "missed")
    .sort((a, b) => a.noticeAt - b.noticeAt);
  const firstMissed: Anomaly | null = missed.length
    ? {
        event: missed[0].event,
        kind: "missed",
        noticeAt: missed[0].noticeAt,
        position: at(missed[0].noticeAt),
        offPath: offPath(at(missed[0].noticeAt)),
      }
    : null;
  const unexpected: Anomaly[] = [];
  for (const lf of linearFeatures(m)) {
    if (lf.kind === "wadi" && (lf.order ?? 1) < MIN_WADI_ORDER) continue;
    let lastEst = -Infinity;
    for (const c of trackCrossings(track, lf.points)) {
      if (matchedCrossings.has(`${lf.id}:${c.i}`)) continue;
      const e = estAt(track, c.i, c.frac);
      if (e < END_GAP || e > estEnd - END_GAP || e - lastEst < 120) continue;
      // a feature the planned path also crosses (even one the checkpoint rules leave out: a graze, a twin) is no surprise
      if (
        planCrossings(f.path, lf.points).some(
          (sp) => Math.abs(sp - e) <= 2 * trackTolerance(sp),
        )
      )
        continue;
      lastEst = e;
      unexpected.push({
        event: null,
        kind: "unexpected",
        noticeAt: e,
        position: c.at,
        offPath: offPath(c.at),
        feature: lf.id,
      });
    }
  }
  unexpected.sort((a, b) => a.noticeAt - b.noticeAt);
  const all = [...(firstMissed ? [firstMissed] : []), ...unexpected].sort(
    (a, b) => a.noticeAt - b.noticeAt,
  );
  return { statuses, firstMissed, unexpected, first: all[0] ?? null };
}

/** How far a marked position (the thumb) is from the true one, metres, and in which direction (grid azimuth true → marked). */
export function thumbError(
  truePos: Pt,
  marked: Pt,
): { metres: number; az: number } {
  return {
    metres: dist(truePos, marked),
    az: dist(truePos, marked) < 1e-9 ? 0 : azimuth(truePos, marked),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// relief

export interface ReliefWalk {
  track: WalkPoint[];
  start: Pt;
  end: Pt;
  trueDistance: number;
  minutes: number;
  pacesCounted: number;
  /** heights along the track */
  heights: number[];
  /** the walk stopped short of the distance asked (end of a reach, sheet's edge) */
  ended: boolean;
  /** the largest distance of the track from the line it was meant to follow (wadi bed, ridge crest): metres */
  maxOff: number;
  /** the mean of that distance over the walk, metres */
  meanOff: number;
  /** z(start) − z(end), metres (contour walks) */
  heightLoss: number;
  /** the largest |z − z(start)| along the track, metres */
  maxHeightDev: number;
  /** the wadi reaches walked (followWadi) */
  reaches?: string[];
}

function reliefResult(
  w: Walker,
  ended: boolean,
  maxOff: number,
  meanOff: number,
  reaches?: string[],
): ReliefWalk {
  w.close();
  const z0 = w.track[0].z;
  return {
    track: w.track,
    start: w.track[0].at,
    end: w.p,
    trueDistance: w.s,
    minutes: w.min,
    pacesCounted: Math.round(w.paces),
    heights: w.track.map((p) => p.z),
    ended,
    maxOff,
    meanOff,
    heightLoss: z0 - w.track[w.track.length - 1].z,
    maxHeightDev: Math.max(...w.track.map((p) => Math.abs(p.z - z0))),
    reaches,
  };
}

/**
 * Follow a wadi from the point of it nearest to `start`, `down` (with the water) or `up`, for `distance` metres,
 * on into the reach that continues it (the one of the highest order within WADI_JOIN_M).
 */
export function followWadi(
  m: GeneratedMap,
  start: Pt,
  wadiId: string,
  direction: "down" | "up",
  distance: number,
  opts: WalkOpts = {},
): ReliefWalk {
  const reaches = linearFeatures(m).filter((f) => f.kind === "wadi");
  const first = reaches.find((f) => f.id === wadiId);
  if (!first) throw new Error(`unknown wadi ${wadiId}`);
  const s0 = projectOnPolyline(first.points, start);
  let chain: Pt[] =
    direction === "down"
      ? first.points.slice(s0.seg + 1)
      : first.points.slice(0, s0.seg + 1).reverse();
  chain = [s0.at, ...chain];
  const used = [first.id];
  let guard = 0;
  while (pathLength(chain) < distance + 20 && guard++ < 20) {
    const end = chain[chain.length - 1];
    const next = reaches
      .filter((f) => !used.includes(f.id))
      .map((f) => {
        const a = f.points[0];
        const b = f.points[f.points.length - 1];
        const dd = direction === "down" ? dist(a, end) : dist(b, end);
        return { f, dd };
      })
      .filter((x) => x.dd <= WADI_JOIN_M)
      .sort((x, y) => (y.f.order ?? 1) - (x.f.order ?? 1) || x.dd - y.dd)[0];
    if (!next) break;
    used.push(next.f.id);
    chain = [
      ...chain,
      ...(direction === "down" ? next.f.points : [...next.f.points].reverse()),
    ];
  }
  const c = cfgOf(opts);
  const w = new Walker(m, chain[0], c);
  let off = 0;
  let maxOff = 0;
  let sumOff = 0;
  let nOff = 0;
  let g = 0;
  const total = pathLength(chain);
  while (!w.done && w.s < distance - 1e-9 && g++ < 50_000) {
    const q = projectOnPolyline(chain, w.p);
    if (total - q.s < 1) break;
    off = off * 0.8 + c.gauss() * WADI_WANDER_SD_M * 0.6;
    const ahead = pointAtArc(chain, Math.min(total, q.s + 10));
    const aim = travel(ahead, azimuth(w.p, ahead) + 90, off);
    if (!w.advance(azimuth(w.p, aim), Math.min(STEP_M, distance - w.s))) break;
    const od = projectOnPolyline(chain, w.p).d;
    maxOff = Math.max(maxOff, od);
    sumOff += od;
    nOff++;
  }
  return reliefResult(
    w,
    w.s < distance - 1,
    maxOff,
    nOff ? sumOff / nOff : 0,
    used,
  );
}

/**
 * Follow the crest of a ridge from `start` in the general direction `dirHint` (grid azimuth) for `distance` metres.
 * `maxOff` / `meanOff` is how far the walker stood from the highest point of the cross-section (±RIDGE_HALFWIDTH_M
 * across the heading) it was reading, metres.
 */
export function followRidge(
  m: GeneratedMap,
  start: Pt,
  dirHint: number,
  distance: number,
  opts: WalkOpts = {},
): ReliefWalk {
  const c = cfgOf(opts);
  const t = m.terrain;
  const w = new Walker(m, start, c);
  let h = dirHint;
  let maxOff = 0;
  let sumOff = 0;
  let nOff = 0;
  let g = 0;
  while (!w.done && w.s < distance - 1e-9 && g++ < 20_000) {
    const ahead = travel(w.p, h, RIDGE_LOOKAHEAD_M);
    let bestOff = 0;
    let bestZ = -Infinity;
    for (let o = -RIDGE_HALFWIDTH_M; o <= RIDGE_HALFWIDTH_M; o += 10) {
      const q = travel(ahead, h + 90, o);
      if (!inSheet(m, q)) continue;
      // a small preference for the straight line breaks ties on a flat crest
      const zq = t.at(q[0], q[1]) - Math.abs(o) * 0.02;
      if (zq > bestZ) [bestZ, bestOff] = [zq, o];
    }
    const want = azimuth(w.p, travel(ahead, h + 90, bestOff));
    let turn = ((want - h + 540) % 360) - 180;
    turn = Math.max(-RIDGE_MAX_TURN_DEG, Math.min(RIDGE_MAX_TURN_DEG, turn));
    const pull = ((dirHint - h + 540) % 360) - 180;
    h = norm360(
      h +
        turn +
        Math.max(-RIDGE_HINT_PULL_DEG, Math.min(RIDGE_HINT_PULL_DEG, pull)),
    );
    const ds = Math.min(10, distance - w.s);
    let ok = true;
    for (let k = 0; k < Math.ceil(ds / STEP_M) && ok; k++)
      ok = w.advance(h, Math.min(STEP_M, ds - k * STEP_M));
    if (!ok) break;
    // distance of the walker from the crest line of its own cross-section
    let zBest = -Infinity;
    let oBest = 0;
    for (let o = -RIDGE_HALFWIDTH_M; o <= RIDGE_HALFWIDTH_M; o += 10) {
      const q = travel(w.p, h + 90, o);
      if (!inSheet(m, q)) continue;
      const zq = t.at(q[0], q[1]);
      if (zq > zBest) [zBest, oBest] = [zq, o];
    }
    maxOff = Math.max(maxOff, Math.abs(oBest));
    sumOff += Math.abs(oBest);
    nOff++;
  }
  return reliefResult(w, w.s < distance - 1, maxOff, nOff ? sumOff / nOff : 0);
}

/**
 * Walk along the contour of the start's height in the general direction `dirHint` for `distance` metres.
 * `holdErr` is how far (metres) the walker lets the height stray before correcting; Infinity: never checks.
 */
export function contourWalk(
  m: GeneratedMap,
  start: Pt,
  dirHint: number,
  distance: number,
  opts: WalkOpts & { holdErr?: number } = {},
): ReliefWalk {
  const c = cfgOf(opts);
  const t = m.terrain;
  const holdErr = opts.holdErr ?? CONTOUR_HOLD_ERR_M;
  const w = new Walker(m, start, c);
  const z0 = t.at(start[0], start[1]);
  let h = dirHint;
  let drift = 0;
  let g = 0;
  while (!w.done && w.s < distance - 1e-9 && g++ < 20_000) {
    const gx = (t.at(w.p[0] + 10, w.p[1]) - t.at(w.p[0] - 10, w.p[1])) / 20;
    const gy = (t.at(w.p[0], w.p[1] + 10) - t.at(w.p[0], w.p[1] - 10)) / 20;
    let heading = h;
    if (Math.hypot(gx, gy) > 0.01) {
      const uphill = norm360(Math.atan2(gx, gy) / D2R);
      const cands = [norm360(uphill + 90), norm360(uphill - 90)];
      const along =
        angleDiff(cands[0], h) <= angleDiff(cands[1], h) ? cands[0] : cands[1];
      // rotating the heading toward `uphill` is +1 when uphill lies clockwise of it
      const toUp = ((uphill - along + 540) % 360) - 180 > 0 ? 1 : -1;
      drift = drift * CONTOUR_DRIFT_KEEP + c.gauss() * CONTOUR_DRIFT_SD_DEG;
      let turn = toUp * drift;
      const dz = t.at(w.p[0], w.p[1]) - z0;
      if (dz < -holdErr) turn = toUp * CONTOUR_CORRECT_DEG;
      else if (dz > holdErr) turn = -toUp * CONTOUR_CORRECT_DEG;
      heading = norm360(along + turn);
      h = along;
    }
    const ds = Math.min(10, distance - w.s);
    let ok = true;
    for (let k = 0; k < Math.ceil(ds / STEP_M) && ok; k++)
      ok = w.advance(heading, Math.min(STEP_M, ds - k * STEP_M));
    if (!ok) break;
  }
  return reliefResult(w, w.s < distance - 1, 0, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// lost

export interface RelocateResult {
  found: boolean;
  feature?: string;
  kind?: LinearFeature["kind"];
  /** where the walk crossed it (the true position then) */
  at?: Pt;
  /** distance walked to it, metres */
  s?: number;
  angle?: number;
  walk: WalkResult;
}

/** Walk a bearing from `from` until the first way or wadi (order ≥ 2) is crossed at MIN_CATCH_DEG or more. */
export function relocateToCatch(
  m: GeneratedMap,
  from: Pt,
  magAz: number,
  opts: WalkOpts & { maxDistance?: number } = {},
): RelocateResult {
  const maxD = opts.maxDistance ?? RELOCATE_MAX_M;
  const walk = walkBearing(
    m,
    from,
    magAz,
    { distance: maxD },
    { method: "marks", ...opts, stopAtCatch: true },
  );
  const c = walk.caught;
  return c
    ? {
        found: true,
        feature: c.feature,
        kind: c.kind,
        at: c.at,
        s: c.s,
        angle: c.angle,
        walk,
      }
    : { found: false, walk };
}

export interface LostScenario {
  /** the walker's true position, hidden from the learner until revealed */
  truePos: Pt;
  /** where the walker thinks they are */
  believed: Pt;
  /** the walker's own estimate of their uncertainty, metres */
  uncertainty: number;
}

/** A lost walker: the belief lies `uncertainty` metres from the truth in a direction drawn from the seed. */
export function lostScenario(
  m: GeneratedMap,
  truePos: Pt,
  uncertainty: number,
  seed: number | string = 1,
): LostScenario {
  const r = rng(seedOf(seed));
  const az = r() * 360;
  let b = travel(truePos, az, uncertainty);
  if (!inSheet(m, b)) b = travel(truePos, az + 180, uncertainty);
  return { truePos, believed: b, uncertainty };
}

// ---------------------------------------------------------------------------------------------------------------
// debrief

export interface DebriefLeg {
  leg: number;
  plannedLength: number;
  walkedLength: number;
  /** estimated (by the count) − planned, metres */
  estimatedLength: number;
  /** walked − planned, metres */
  distanceError: number;
  /** signed lateral error at the end of the leg, metres (positive: to the right); past the end, from the line's extension */
  lateralEnd: number;
  /** the end's distance from the planned waypoint, metres */
  endError: number;
  plannedMinutes: number;
  walkedMinutes: number;
  /** where the walk first left the corridor about the planned path */
  leftCorridor: { s: number; at: Pt; lateral: number } | null;
  /** the walked distance at which the reader noticed (stopped), if logged */
  noticedAt: number | null;
  /** noticedAt − leftCorridor.s: how far the walk went on after leaving the corridor (null when either is missing) */
  lateBy: number | null;
}

export interface Debrief {
  legs: DebriefLeg[];
  plannedLength: number;
  walkedLength: number;
  plannedMinutes: number;
  walkedMinutes: number;
}

/**
 * Plan against walk, per leg. `noticed[i]` is the walked distance (metres) at which the reader stopped on leg i.
 * The corridor is `corridor` metres (CORRIDOR_M) either side of the planned path.
 */
export function debrief(
  m: GeneratedMap,
  plan: RoutePlan,
  walks: readonly WalkResult[],
  opts: {
    noticed?: readonly (number | null | undefined)[];
    corridor?: number;
  } = {},
): Debrief {
  const corridor = opts.corridor ?? CORRIDOR_M;
  const legs: DebriefLeg[] = [];
  for (let i = 0; i < walks.length; i++) {
    const f: LegFacts = legFacts(m, {
      from: plan.points[i],
      to: plan.points[i + 1],
      follow: plan.follow?.[i] ?? undefined,
    });
    const w = walks[i];
    let left: DebriefLeg["leftCorridor"] = null;
    for (const p of w.track) {
      const q = projectOnPolyline(f.path, p.at);
      if (q.d > corridor) {
        left = { s: p.s, at: p.at, lateral: signedLateral(f.path, p.at) };
        break;
      }
    }
    const n = opts.noticed?.[i] ?? null;
    legs.push({
      leg: i + 1,
      plannedLength: f.length,
      walkedLength: w.trueDistance,
      estimatedLength: w.distanceEstimated,
      distanceError: w.trueDistance - f.length,
      lateralEnd: endLateral(f.path, w.end),
      endError: dist(w.end, plan.points[i + 1]),
      plannedMinutes: f.minutes,
      walkedMinutes: w.minutes,
      leftCorridor: left,
      noticedAt: n,
      lateBy: n !== null && left ? n - left.s : null,
    });
  }
  const sum = (
    k: "plannedLength" | "walkedLength" | "plannedMinutes" | "walkedMinutes",
  ) => legs.reduce((s, l) => s + l[k], 0);
  return {
    legs,
    plannedLength: sum("plannedLength"),
    walkedLength: sum("walkedLength"),
    plannedMinutes: sum("plannedMinutes"),
    walkedMinutes: sum("walkedMinutes"),
  };
}

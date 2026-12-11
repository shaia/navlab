/**
 * Navigating with the map closed (chapter 8, ניווט במפה סגורה): the leg as the reader remembers it, the checks a reader
 * can make without the map (events, the shape of the ground, the clock, the end, and a partner's compass and count), the
 * moment the map should be opened, a pair that checks each other, and the debrief's diagnosis of the source of an error.
 * It adds no new walker: the walks are those of src/terrain/walk.ts, the leg stories those of src/terrain/memory.ts.
 * Every behavioural number here is a COURSE MODEL constant: the simulation's illustrative choice, not a field fact.
 * Lessons say "in the simulation" and quote numbers only from scripts/closed-facts.ts and tests/terrain/closed.test.ts.
 *
 * MODEL SPECIFICATION
 *   System      A generated map and a route (RoutePlan) as in memory.ts and walk.ts: plane geometry in metres
 *               (x east, y north). The reader walks a leg with the map closed, on the magnetic azimuth and the count of
 *               double paces they remember, and the walk is a WalkResult. All of it is deterministic in the walk's seed.
 *   Dynamics    - Remembered leg (legMemory). The leg story (legStory) with the reader's memory slip added: the azimuth
 *                 they carry is story.magAz + error.azimuthDeg, the paces story.paces + error.pacesDelta. With
 *                 `correctPace` the paces and the clock are those of a reader who corrects for slope, cover and night:
 *                 the planned path is cut every MEMORY_STEP_M and each piece costs d / paceLength paces (paceLength,
 *                 walk.ts) and its Naismith time times the time factors of walk.ts (night, woods, orchards). Without it the
 *                 paces are the flat count of the story. The clock is cumulative along the planned path with the same
 *                 model; with `marks` it also allows MARK_PAUSE_MIN per MARK_ALLOW_SPACING_DAY_M (per MARK_RANGE_NIGHT_M at
 *                 night).
 *               - Count slip (withCountSlip). A copy of a walk in which, from true distance atS on, the count is `paces`
 *                 more (negative: fewer) and the estimated distance changes by paces × 100 / the calibration. It models
 *                 the reader's count, not the ground: the track is unchanged.
 *               - Self-check (selfCheck). Four channels read the walk against the remembered leg, each at the estimated
 *                 distance (the count) at which a reader could notice:
 *                 · event: the first expected event that did not happen within its tolerance (trackTolerance), and each
 *                   crossing of a way or wadi the leg did not promise (checkTracking, walk.ts).
 *                 · shape: every SHAPE_STEP_M of estimated distance the grade of the track over the last SHAPE_WINDOW_M
 *                   of true distance is up, down or level (TREND_LEVEL_SLOPE, memory.ts); the expectation is the
 *                   remembered trends that overlap the estimated distance ± trackTolerance. A mismatch is every one of
 *                   them being the opposite of the ground (up against down) for SHAPE_RUN_M of estimated distance; it is
 *                   noticed at the end of that run. Level against up or down is never a mismatch.
 *                 · time: from TIME_CHECK_FROM_M on, at each step the clock against timeAt(estimated distance); a mismatch when they differ by more
 *                   than max(TIME_TOL_MIN, TIME_TOL_FRAC × the expected minutes).
 *                 · end: when the count reaches the remembered paces (or the walk ends within END_COUNT_SLACK of them)
 *                   the reader looks for the end; it is not found when the true position is more than END_FOUND_M from
 *                   the leg's end.
 *                 The compass and count channels come only from a partner (pairCheck).
 *               - Opening the map (openingVerdict). Classifies an opening by its estimated distance against the first
 *                 mismatch's noticeAt and the stop.
 *               - A pair (pairCheck). The partner reads the magnetic azimuth of the direction actually walked over the next
 *                 stretch (trueMagHeading − their bias) at the start and at each sighting (every PAIR_COMPARE_M of
 *                 estimated distance when there are no marks), and counts the paces of the same walk with their own
 *                 true pace length and converts them with their own calibration, plus their own slip. The navigator's
 *                 estimate and the partner's are derived from the same ground model, so a shared error (slope, night,
 *                 the same compass bias, the same wrong calibration) never separates them. A flag is a difference over
 *                 the tolerance.
 *               - Diagnosis (diagnose). From the debrief of walk against plan: the angle the lateral error at the end
 *                 implies, whether the error kept its side and grew, the error along the leg and the ratio of the true
 *                 to the estimated distance, gathered into the sources azimuth, wander, long, short and late-notice.
 *                 Each leg is judged against the planned leg translated to where the walk started, so an error carried
 *                 in from the previous leg is not blamed on this one (it is reported as startOffset).
 *   Boundary    The leg's path is the planned one. Estimated distance beyond the leg's length reads the last trend and the
 *               end of the clock.
 *   Ignored     The reader's real fatigue, the reader mis-remembering an event, a partner who reads while moving,
 *               compass needle settling, anything but the compass and the count that a partner could compare.
 *   Valid when  A walk that starts at the leg's start (selfCheck) and legs within the sheet (≤ 7.5 km).
 *   Failure     A leg with no trends or events has no shape or event mismatches; a walk that ends before the count reaches
 *   modes       the remembered paces has no end check.
 */

import type { GeneratedMap } from "./map";
import { angleDiff, azimuth, dist, norm360, pathLength, type Pt } from "./geo";
import { gridToMagnetic } from "./compass";
import {
  RECALL_AZ_TOL_DEG,
  TREND_LEVEL_SLOPE,
  legStory,
  type CatchInfo,
  type LegStory,
  type Trend,
} from "./memory";
import {
  NAISMITH_KMH,
  NAISMITH_MIN_PER_100M_CLIMB,
  legFacts,
  pointAtArc,
  projectOnPolyline,
  type LegPlan,
  type RoutePlan,
} from "./route";
import {
  CORRIDOR_M,
  DEFAULT_PACES_PER_100M,
  MARK_PAUSE_MIN,
  MARK_RANGE_NIGHT_M,
  NIGHT_TIME_FACTOR,
  ORCHARD_TIME_FACTOR,
  WOOD_TIME_FACTOR,
  checkTracking,
  expectedEvents,
  walkBearing,
  paceLength,
  signedLateral,
  trackTolerance,
  type Debrief,
  type EventKind,
  type EventStatus,
  type ExpectedEvent,
  type WalkOpts,
  type WalkPoint,
  type WalkResult,
} from "./walk";

// ---------------------------------------------------------------------------------------------------------------
// COURSE MODEL constants: the simulation's illustrative choices, not field facts

/** The remembered leg is integrated in pieces of this many metres of the planned path. */
export const MEMORY_STEP_M = 10;
/**
 * The clock of a reader who steers by marks includes a pause (MARK_PAUSE_MIN, walk.ts) for every this many metres by day;
 * at night the spacing is MARK_RANGE_NIGHT_M. The course's allowance for the walker's own pauses, not a field figure.
 */
export const MARK_ALLOW_SPACING_DAY_M = 250;
/** Self-check: the shape is read every this many metres of estimated distance. */
export const SHAPE_STEP_M = 20;
/** Self-check: the grade of the ground is read over the last this many metres of true distance. */
export const SHAPE_WINDOW_M = 60;
/** Self-check: ground opposite to the memory for this many metres of estimated distance is a mismatch. */
export const SHAPE_RUN_M = 60;
/** Self-check: the clock is first read at this estimated distance (the first stretch is too short for a minute to mean anything), metres. */
export const TIME_CHECK_FROM_M = 100;
/** Self-check: the clock may differ from the remembered clock by max(TIME_TOL_MIN, TIME_TOL_FRAC × expected minutes). */
export const TIME_TOL_MIN = 1;
export const TIME_TOL_FRAC = 0.1;
/** Self-check: a walk whose count ended within this share short of the remembered paces still counts as having reached them. */
export const END_COUNT_SLACK = 0.05;
/** Self-check: at the remembered paces the end is found when the reader stands within this of it, metres. */
export const END_FOUND_M = 60;
/** The map was opened late when it was opened more than this many metres of estimated distance after the first mismatch. */
export const OPEN_LATE_M = 150;
/** A stop or a comparison counts as prompt when it comes within this many metres after the mismatch or the flag. */
export const NOTICE_WINDOW_M = 150;
/** Pair: a comparison every this many metres of estimated distance (and of the stretch the partner reads without marks). */
export const PAIR_COMPARE_M = 200;
/** Pair: the compass readings disagree over this, degrees (half the declination, as RECALL_AZ_TOL_DEG in memory.ts). */
export const PAIR_AZ_TOL_DEG = RECALL_AZ_TOL_DEG;
/** Pair: the counts disagree over max(PAIR_COUNT_TOL_M, PAIR_COUNT_TOL_FRAC × the navigator's estimate), metres. */
export const PAIR_COUNT_TOL_M = 20;
export const PAIR_COUNT_TOL_FRAC = 0.05;
/** Diagnosis: a constant side error implying at least this angle is an azimuth error, degrees. */
export const DIAG_ANGLE_DEG = 3;
/** Diagnosis: an error along the leg over max(DIAG_ALONG_MIN_M, DIAG_ALONG_FRAC × the leg's length) is long or short. */
export const DIAG_ALONG_MIN_M = 60;
export const DIAG_ALONG_FRAC = 0.05;
/** Diagnosis: a reader who went on this far after leaving the corridor noticed late, metres. */
export const DIAG_LATE_M = 100;
/** Diagnosis: an error carried in from the previous leg is reported when the leg starts this far from its waypoint, metres. */
export const DIAG_START_OFFSET_M = 30;

// ---------------------------------------------------------------------------------------------------------------
// the remembered leg

export interface MemoryError {
  azimuthDeg?: number;
  pacesDelta?: number;
}

/** An expected event with the window a reader allows for it, in metres of estimated distance and in paces. */
export interface MemoryEvent extends ExpectedEvent {
  /** the tolerance, metres (trackTolerance) */
  tol: number;
  /** the paces the reader expects at the event, and at the two ends of its window */
  paces: number;
  pacesFrom: number;
  pacesTo: number;
}

/** A remembered trend with the paces at its ends. */
export interface MemoryTrend extends Trend {
  pacesFrom: number;
  pacesTo: number;
}

export interface LegMemory {
  /** 0-based leg */
  index: number;
  story: LegStory;
  /** the magnetic azimuth the reader remembers (story.magAz + error.azimuthDeg) */
  magAz: number;
  /** double paces the reader expects to the end */
  paces: number;
  /** expected minutes for the leg */
  minutes: number;
  /** expected minutes at planned distance d along the leg (cumulative): a closure over an array every MEMORY_STEP_M */
  timeAt(d: number): number;
  /** expected paces at planned distance d along the leg (cumulative; the flat count when the pace is not corrected) */
  pacesAt(d: number): number;
  trends: MemoryTrend[];
  events: MemoryEvent[];
  stopLine: CatchInfo | null;
}

export interface MemoryOpts {
  pacesPer100m?: number;
  night?: boolean;
  correctPace?: boolean;
  error?: MemoryError;
  /** the reader steers by marks and allows the pause at each (MARK_ALLOW_SPACING_DAY_M); default false */
  marks?: boolean;
}

export const legPlanOf = (route: RoutePlan, i: number): LegPlan => ({
  from: route.points[i],
  to: route.points[i + 1],
  follow: route.follow?.[i] ?? undefined,
});

/**
 * Interpolates a cumulative array sampled every `step` along a path of length `total` (the last piece may be shorter) at
 * distance d, clamped to its ends.
 */
function interp(cum: readonly number[], step: number, total: number, d: number): number {
  if (d <= 0) return cum[0];
  if (d >= total) return cum[cum.length - 1];
  const last = cum.length - 2;
  const i = Math.min(last, Math.floor(d / step));
  const len = i === last ? total - last * step : step;
  return cum[i] + (cum[i + 1] - cum[i]) * ((d - i * step) / Math.max(len, 1e-9));
}

export function legMemory(
  m: GeneratedMap,
  route: RoutePlan,
  i: number,
  opts: MemoryOpts = {},
): LegMemory {
  const pp = opts.pacesPer100m ?? DEFAULT_PACES_PER_100M;
  const night = !!opts.night;
  const correct = !!opts.correctPace;
  const story = legStory(m, route, i, { pacesPer100m: pp });
  const leg = legPlanOf(route, i);
  const f = story.facts;
  const total = pathLength(f.path);
  // cumulative clock and paces along the planned path, one entry every MEMORY_STEP_M (the last piece may be shorter)
  const n = Math.max(1, Math.ceil(total / MEMORY_STEP_M));
  const cumMin: number[] = [0];
  const pausePerM = opts.marks
    ? MARK_PAUSE_MIN / (night ? MARK_RANGE_NIGHT_M : MARK_ALLOW_SPACING_DAY_M)
    : 0;
  const cumPaces: number[] = [0];
  const cumFlatPaces: number[] = [0];
  for (let k = 1; k <= n; k++) {
    const s0 = Math.min(total, (k - 1) * MEMORY_STEP_M);
    const s1 = Math.min(total, k * MEMORY_STEP_M);
    const a = pointAtArc(f.path, s0);
    const b = pointAtArc(f.path, s1);
    const d = s1 - s0;
    const dir = dist(a, b) > 1e-9 ? azimuth(a, b) : f.gridAz;
    const pl = paceLength(m, a, dir, { pacesPer100m: pp, night });
    const tf =
      (night ? NIGHT_TIME_FACTOR : 1) *
      (pl.cover === "wood"
        ? WOOD_TIME_FACTOR
        : pl.cover === "orchard"
          ? ORCHARD_TIME_FACTOR
          : 1);
    const rise = Math.max(0, m.terrain.at(b[0], b[1]) - m.terrain.at(a[0], a[1]));
    cumMin.push(
      cumMin[k - 1] +
        ((d / 1000 / NAISMITH_KMH) * 60 +
          (rise / 100) * NAISMITH_MIN_PER_100M_CLIMB) *
          tf +
        d * pausePerM,
    );
    cumPaces.push(cumPaces[k - 1] + d / pl.length);
    cumFlatPaces.push(cumFlatPaces[k - 1] + (d / 100) * pp);
  }
  const err = opts.error ?? {};
  // the story's flat count is measured on the walked length, which is also `total` for a way leg
  const paceCum = correct ? cumPaces : cumFlatPaces;
  const delta = err.pacesDelta ?? 0;
  const pacesAt = (d: number) => interp(paceCum, MEMORY_STEP_M, total, d);
  const timeAt = (d: number) => interp(cumMin, MEMORY_STEP_M, total, d);
  const events: MemoryEvent[] = expectedEvents(m, leg).map((e) => {
    const tol = trackTolerance(e.d);
    return {
      ...e,
      tol,
      paces: pacesAt(e.d),
      pacesFrom: pacesAt(Math.max(0, e.d - tol)),
      pacesTo: pacesAt(e.d + tol),
    };
  });
  const trends: MemoryTrend[] = story.trends.map((t) => ({
    ...t,
    pacesFrom: pacesAt(t.from),
    pacesTo: pacesAt(t.to),
  }));
  return {
    index: i,
    story,
    magAz: norm360(story.magAz + (err.azimuthDeg ?? 0)),
    paces: paceCum[paceCum.length - 1] + delta,
    minutes: cumMin[cumMin.length - 1],
    timeAt,
    pacesAt,
    trends,
    events,
    stopLine: story.catching,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// a count slip

interface Slip {
  atS: number;
  paces: number;
}
const SLIPS = new WeakMap<WalkResult, readonly Slip[]>();

/** The count slips a walk was made with (withCountSlip), in the order they were applied. */
export const countSlipsOf = (walk: WalkResult): readonly Slip[] =>
  SLIPS.get(walk) ?? [];

/**
 * A pure copy of the walk in which every track point at true distance ≥ atS has `paces` more counted paces and `est` shifted
 * by paces × 100 / the calibration. `pacesCounted`, `distanceEstimated` and `distanceError` are updated; the breakdown
 * segment that holds atS carries the whole slip. The track's positions, clock and true distance are unchanged.
 */
export function withCountSlip(
  walk: WalkResult,
  atS: number,
  paces: number,
): WalkResult {
  const dEst = (paces * 100) / walk.pacesPer100m;
  const last = walk.track[walk.track.length - 1];
  let hit = false;
  const out: WalkResult = {
    ...walk,
    track: walk.track.map((p) =>
      p.s >= atS - 1e-9 ? { ...p, paces: p.paces + paces, est: p.est + dEst } : p,
    ),
    pacesCounted: Math.round(
      walk.pacesCounted + (last.s >= atS - 1e-9 ? paces : 0),
    ),
    distanceEstimated:
      walk.distanceEstimated + (last.s >= atS - 1e-9 ? dEst : 0),
    breakdown: walk.breakdown.map((b) => {
      if (hit || b.toS <= atS) return b;
      hit = true;
      return { ...b, paces: b.paces + paces, estimatedM: b.estimatedM + dEst };
    }),
  };
  out.distanceError = out.distanceEstimated - out.trueDistance;
  SLIPS.set(out, [...countSlipsOf(walk), { atS, paces }]);
  return out;
}

/**
 * Walk a remembered leg with the map closed: from the leg's start (or `from`) on the remembered magnetic azimuth, until the
 * reader's count says they have arrived. A reader who corrects the pace (`correctPace`) walks the planned length, one who
 * does not walks the remembered flat count. With `slips` (count slips of the reader, applied to the result with
 * withCountSlip) the reader walks on until the slipped count reaches the end, so a lost bead means a longer walk.
 */
export function walkRemembered(
  m: GeneratedMap,
  memory: LegMemory,
  opts: WalkOpts & { from?: Pt; slips?: { atS: number; paces: number }[] } = {},
): WalkResult {
  const pp = opts.pacesPer100m ?? DEFAULT_PACES_PER_100M;
  const f = memory.story.facts;
  const base = opts.correctPace
    ? (f.air * memory.paces) / Math.max(1e-9, memory.pacesAt(f.length))
    : (memory.paces * 100) / pp;
  const slips = opts.slips ?? [];
  const goal = base - slips.reduce((a, x) => a + (x.paces * 100) / pp, 0);
  let w = walkBearing(
    m,
    opts.from ?? f.from,
    memory.magAz,
    { distance: Math.max(0, goal) },
    opts,
  );
  for (const x of slips) w = withCountSlip(w, x.atS, x.paces);
  return w;
}

export interface LegScript {
  /** the reader's memory slip on this leg */
  error?: MemoryError;
  /** the compass error on this leg, degrees */
  biasDeg?: number;
  /** a count slip on this leg, at true distance atS */
  slip?: { atS: number; paces: number };
}

export interface ClosedRouteWalk {
  memories: LegMemory[];
  walks: WalkResult[];
  checks: SelfCheck[];
}

/**
 * A whole route walked with the map closed (the exercise of lesson 8.4): each leg is walked on the remembered azimuth and
 * count from where the previous leg really ended (no snapping to the waypoint), with the per-leg `script` of errors. The
 * seed of leg i is `${seed}:${i + 1}` as in walkRoute.
 */
export function walkClosedRoute(
  m: GeneratedMap,
  plan: RoutePlan,
  opts: WalkOpts = {},
  script: readonly (LegScript | undefined)[] = [],
): ClosedRouteWalk {
  const memories: LegMemory[] = [];
  const walks: WalkResult[] = [];
  const checks: SelfCheck[] = [];
  let at: Pt = plan.points[0];
  for (let i = 0; i < plan.points.length - 1; i++) {
    const sc = script[i] ?? {};
    const memory = legMemory(m, plan, i, {
      pacesPer100m: opts.pacesPer100m,
      night: opts.night,
      correctPace: opts.correctPace,
      marks: opts.method !== "glance",
      error: sc.error,
    });
    const walk = walkRemembered(m, memory, {
      ...opts,
      seed: `${opts.seed ?? 1}:${i + 1}`,
      biasDeg: (opts.biasDeg ?? 0) + (sc.biasDeg ?? 0),
      from: at,
      slips: sc.slip ? [sc.slip] : [],
    });
    memories.push(memory);
    walks.push(walk);
    checks.push(selfCheck(m, memory, plan, walk));
    at = walk.end;
  }
  return { memories, walks, checks };
}

// ---------------------------------------------------------------------------------------------------------------
// self-check without the map

export type Channel = "event" | "shape" | "time" | "end" | "compass" | "count";

export interface Mismatch {
  channel: Channel;
  kind:
    | "missed-event"
    | "unexpected-crossing"
    | "shape-opposite"
    | "time-over"
    | "time-under"
    | "end-not-found"
    | "compass-disagree"
    | "count-disagree";
  /** the estimated distance (by the count) at which the reader can notice, metres */
  noticeAt: number;
  /** the clock then, minutes since the start */
  minute: number;
  /** the true position then */
  position: Pt;
  /** its distance from the planned path, metres */
  offPath: number;
  detail: Record<string, number | string>;
}

export interface SelfCheck {
  /** sorted by noticeAt */
  mismatches: Mismatch[];
  first: Mismatch | null;
  /** the first of each channel */
  byChannel: Partial<Record<Channel, Mismatch>>;
  events: EventStatus[];
}

const TREND_SIGN = { up: 1, down: -1, level: 0 } as const;

/** The first track point whose estimated distance reaches `est`, else the last. */
function pointAtEst(walk: WalkResult, est: number) {
  for (const p of walk.track) if (p.est >= est - 1e-9) return p;
  return walk.track[walk.track.length - 1];
}

function sortMismatches(list: Mismatch[]): Mismatch[] {
  return list.sort((a, b) => a.noticeAt - b.noticeAt);
}

function summarise(list: Mismatch[], events: EventStatus[]): SelfCheck {
  const mismatches = sortMismatches(list);
  const byChannel: Partial<Record<Channel, Mismatch>> = {};
  for (const x of mismatches) if (!byChannel[x.channel]) byChannel[x.channel] = x;
  return { mismatches, first: mismatches[0] ?? null, byChannel, events };
}

/**
 * The grade of the ground under the walker at track point k: up, down or level (TREND_LEVEL_SLOPE) over the last
 * SHAPE_WINDOW_M of true distance (what the walker's legs tell them, without the map).
 */
export function groundTrendAt(
  track: readonly WalkPoint[],
  k: number,
): "up" | "down" | "level" {
  const p = track[k];
  let j = k;
  while (j > 0 && p.s - track[j].s < SHAPE_WINDOW_M - 1e-9) j--;
  const span = dist(track[j].at, p.at);
  const slope = span > 1 ? (p.z - track[j].z) / span : 0;
  return Math.abs(slope) < TREND_LEVEL_SLOPE ? "level" : slope > 0 ? "up" : "down";
}

/**
 * A WalkResult for a track assembled elsewhere (the figure walks a leg in stretches): the totals are read off the track,
 * the first point's height is the ground's, `intended` is the line the reader meant to walk.
 */
export function walkFromTrack(
  m: GeneratedMap,
  track: readonly WalkPoint[],
  info: { intended: Pt[]; gridAz: number; pacesPer100m?: number; marks?: Pt[] },
): WalkResult {
  const t = track.map((p, i) =>
    i === 0 ? { ...p, z: m.terrain.at(p.at[0], p.at[1]) } : p,
  );
  const last = t[t.length - 1];
  const intendedLength = pathLength(info.intended);
  let maxLateral = 0;
  for (const p of t)
    maxLateral = Math.max(maxLateral, Math.abs(signedLateral(info.intended, p.at)));
  return {
    track: t,
    start: t[0].at,
    end: last.at,
    intended: info.intended,
    intendedLength,
    pacesCounted: Math.round(last.paces),
    distanceEstimated: last.est,
    trueDistance: last.s,
    distanceError: last.est - last.s,
    lateral: signedLateral(info.intended, last.at),
    maxLateral,
    endError: dist(last.at, info.intended[info.intended.length - 1]),
    minutes: last.min,
    marks: info.marks ?? [],
    breakdown: [],
    blocked: null,
    caught: null,
    gridAz: info.gridAz,
    pacesPer100m: info.pacesPer100m ?? DEFAULT_PACES_PER_100M,
  };
}

export function selfCheck(
  m: GeneratedMap,
  memory: LegMemory,
  route: RoutePlan,
  walk: WalkResult,
  opts: { channels?: Channel[]; kinds?: EventKind[] } = {},
): SelfCheck {
  const want = (c: Channel) => !opts.channels || opts.channels.includes(c);
  const leg = legPlanOf(route, memory.index);
  const path = memory.story.facts.path;
  const track = walk.track;
  const offPath = (p: Pt) => projectOnPolyline(path, p).d;
  const out: Mismatch[] = [];
  const mk = (
    channel: Channel,
    kind: Mismatch["kind"],
    noticeAt: number,
    p: { at: Pt; min: number },
    detail: Mismatch["detail"],
  ): Mismatch => ({
    channel,
    kind,
    noticeAt,
    minute: p.min,
    position: p.at,
    offPath: offPath(p.at),
    detail,
  });

  // events
  const tc = checkTracking(m, leg, walk, { kinds: opts.kinds });
  if (want("event")) {
    const anomalies = [
      ...(tc.firstMissed ? [tc.firstMissed] : []),
      ...tc.unexpected,
    ];
    for (const a of anomalies) {
      const p = pointAtEst(walk, a.noticeAt);
      out.push(
        a.kind === "missed"
          ? mk("event", "missed-event", a.noticeAt, p, {
              event: a.event?.label ?? "",
              expected: a.event?.d ?? 0,
            })
          : mk("event", "unexpected-crossing", a.noticeAt, p, {
              feature: a.feature ?? "",
            }),
      );
    }
  }

  // shape and time: along the track, every SHAPE_STEP_M of estimated distance
  let lastEst = -Infinity;
  let run: { from: number; expected: string; actual: string } | null = null;
  let shapeDone = false;
  let timeDone = false;
  for (let k = 1; k < track.length; k++) {
    const p = track[k];
    if (Math.abs(p.est - lastEst) < SHAPE_STEP_M) continue;
    lastEst = p.est;
    if (want("time") && !timeDone && p.est >= TIME_CHECK_FROM_M) {
      const expected = memory.timeAt(p.est);
      const tol = Math.max(TIME_TOL_MIN, TIME_TOL_FRAC * expected);
      if (Math.abs(p.min - expected) > tol) {
        timeDone = true;
        out.push(
          mk("time", p.min > expected ? "time-over" : "time-under", p.est, p, {
            plannedMinutes: expected,
            actualMinutes: p.min,
          }),
        );
      }
    }
    if (want("shape") && !shapeDone && memory.trends.length) {
      const actual = groundTrendAt(track, k);
      const tol = trackTolerance(Math.max(0, p.est));
      const near = memory.trends.filter(
        (t) => t.to >= p.est - tol && t.from <= p.est + tol,
      );
      const set = near.length ? near : [memory.trends[memory.trends.length - 1]];
      const opposite =
        actual !== "level" &&
        set.every((t) => TREND_SIGN[t.type] === -TREND_SIGN[actual]);
      if (opposite) {
        if (!run) run = { from: p.est, expected: set[0].type, actual };
        if (p.est - run.from >= SHAPE_RUN_M - 1e-9) {
          shapeDone = true;
          out.push(
            mk("shape", "shape-opposite", p.est, p, {
              expected: run.expected,
              actual: run.actual,
              runFrom: run.from,
            }),
          );
        }
      } else run = null;
    }
  }

  // end: the count reaches the remembered paces
  if (want("end")) {
    const lastP = track[track.length - 1];
    const reach =
      track.find((p) => p.paces >= memory.paces - 1e-9) ??
      (lastP.paces >= (1 - END_COUNT_SLACK) * memory.paces ? lastP : undefined);
    if (reach) {
      const gap = dist(reach.at, memory.story.facts.to);
      if (gap > END_FOUND_M)
        out.push(
          mk("end", "end-not-found", reach.est, reach, { distanceFromEnd: gap }),
        );
    }
  }
  return summarise(out, tc.statuses);
}

// ---------------------------------------------------------------------------------------------------------------
// when the map was opened

export type OpeningVerdict = "no-need" | "after-stop" | "without-stop" | "late";

/**
 * `openedAt` and `stoppedAt` are estimated distances. no-need: opened before any mismatch was noticeable (or none ever
 * was); late: opened more than OPEN_LATE_M after the first mismatch's noticeAt; after-stop: the reader stopped at or after
 * the first mismatch and then opened; without-stop: opened in time but with no such stop before it.
 */
export function openingVerdict(
  check: SelfCheck,
  a: { openedAt: number; stoppedAt?: number | null },
): OpeningVerdict {
  const first = check.first;
  if (!first || a.openedAt < first.noticeAt) return "no-need";
  if (a.openedAt - first.noticeAt > OPEN_LATE_M) return "late";
  const s = a.stoppedAt;
  if (s !== null && s !== undefined && s >= first.noticeAt && s <= a.openedAt)
    return "after-stop";
  return "without-stop";
}

// ---------------------------------------------------------------------------------------------------------------
// a pair

export interface Partner {
  /** a constant error of the partner's compass, degrees (as WalkOpts.biasDeg) */
  biasDeg?: number;
  /** the partner's calibration, double paces per 100 m (what they convert their count with); default 65 */
  pacesPer100m?: number;
  /** the partner's true pace, double paces per 100 m on flat ground; default their calibration */
  truePacesPer100m?: number;
  /** the partner loses or doubles `paces` at true distance atS */
  slip?: { atS: number; paces: number };
}

export interface PairCompass {
  /** true distance walked, metres */
  s: number;
  /** the estimated distance of the navigator then */
  est: number;
  navigatorAz: number;
  partnerAz: number;
  /** circular difference, degrees */
  diff: number;
  flagged: boolean;
}

export interface PairCount {
  s: number;
  navigatorEst: number;
  partnerEst: number;
  /** the partner's count of paces then */
  partnerPaces: number;
  /** partnerEst − navigatorEst, metres */
  diff: number;
  flagged: boolean;
}

export interface PairCheck {
  /** the navigator's walk (the pair walks together) */
  walk: WalkResult;
  compass: PairCompass[];
  counts: PairCount[];
  firstCompass: Mismatch | null;
  firstCount: Mismatch | null;
}

export function pairCheck(
  m: GeneratedMap,
  walk: WalkResult,
  partner: Partner,
  opts: { pacesPer100m?: number; compareEveryM?: number } = {},
): PairCheck {
  void m;
  const every = opts.compareEveryM ?? PAIR_COMPARE_M;
  const track = walk.track;
  const navPP = opts.pacesPer100m ?? walk.pacesPer100m;
  const calP = partner.pacesPer100m ?? DEFAULT_PACES_PER_100M;
  const trueP = partner.truePacesPer100m ?? calP;
  const bias = partner.biasDeg ?? 0;
  const navSlips = countSlipsOf(walk);
  const slipped = (s: number) =>
    navSlips.reduce((a, x) => a + (s >= x.atS - 1e-9 ? x.paces : 0), 0);
  const setAz = gridToMagnetic(walk.gridAz);
  const offPath = (p: Pt) => projectOnPolyline(walk.intended, p).d;

  /** the navigator's count and estimate without their own slips: what the ground alone gives */
  const bare = (k: number) => {
    const p = track[k];
    const sl = slipped(p.s);
    return { paces: p.paces - sl, est: p.est - (sl * 100) / navPP };
  };
  const partnerAt = (k: number) => {
    const b = bare(k);
    const ps = partner.slip && track[k].s >= partner.slip.atS - 1e-9 ? partner.slip.paces : 0;
    const paces = (b.paces * trueP) / navPP + ps;
    const est = (b.est * trueP) / calP + (ps * 100) / calP;
    return { paces, est };
  };

  // compass: the start, then each sighting
  const sightings: { k: number; target: Pt }[] = [];
  const ahead = (k: number, metres: number) => {
    let j = k;
    while (j < track.length - 1 && track[j].s - track[k].s < metres - 1e-9) j++;
    return track[j].at;
  };
  if (walk.marks.length) {
    let k = 0;
    sightings.push({ k: 0, target: walk.marks[0] });
    for (let i = 0; i < walk.marks.length - 1; i++) {
      let best = k;
      let bd = Infinity;
      for (let j = k; j < track.length; j++) {
        const d = dist(track[j].at, walk.marks[i]);
        if (d < bd) [bd, best] = [d, j];
      }
      k = best;
      sightings.push({ k, target: walk.marks[i + 1] });
    }
  } else {
    let next = 0;
    for (let k = 0; k < track.length - 1; k++) {
      if (track[k].est >= next - 1e-9) {
        sightings.push({ k, target: ahead(k, every) });
        next = track[k].est + every;
      }
    }
  }
  const compass: PairCompass[] = [];
  for (const sg of sightings) {
    const p = track[sg.k];
    if (dist(p.at, sg.target) < 1) continue;
    const trueMag = gridToMagnetic(azimuth(p.at, sg.target));
    const partnerAz = norm360(trueMag - bias);
    const diff = angleDiff(partnerAz, setAz);
    compass.push({
      s: p.s,
      est: p.est,
      navigatorAz: setAz,
      partnerAz,
      diff,
      flagged: diff > PAIR_AZ_TOL_DEG,
    });
  }

  // count: every `every` metres of the navigator's estimated distance, and at the end
  const counts: PairCount[] = [];
  let next = every;
  const push = (k: number) => {
    const p = track[k];
    const q = partnerAt(k);
    const diff = q.est - p.est;
    counts.push({
      s: p.s,
      navigatorEst: p.est,
      partnerEst: q.est,
      partnerPaces: q.paces,
      diff,
      flagged:
        Math.abs(diff) > Math.max(PAIR_COUNT_TOL_M, PAIR_COUNT_TOL_FRAC * p.est),
    });
  };
  for (let k = 1; k < track.length; k++) {
    if (track[k].est >= next - 1e-9) {
      push(k);
      next = track[k].est + every;
    }
  }
  if (counts.length === 0 || counts[counts.length - 1].s < track[track.length - 1].s - 1e-9)
    push(track.length - 1);

  const kindAt = (s: number) => {
    let best = track[0];
    for (const p of track) if (p.s <= s + 1e-9) best = p;
    return best;
  };
  const firstC = compass.find((c) => c.flagged);
  const firstN = counts.find((c) => c.flagged);
  const firstCompass: Mismatch | null = firstC
    ? {
        channel: "compass",
        kind: "compass-disagree",
        noticeAt: firstC.est,
        minute: kindAt(firstC.s).min,
        position: kindAt(firstC.s).at,
        offPath: offPath(kindAt(firstC.s).at),
        detail: { navigatorAz: firstC.navigatorAz, partnerAz: firstC.partnerAz, diff: firstC.diff },
      }
    : null;
  const firstCount: Mismatch | null = firstN
    ? {
        channel: "count",
        kind: "count-disagree",
        noticeAt: firstN.navigatorEst,
        minute: kindAt(firstN.s).min,
        position: kindAt(firstN.s).at,
        offPath: offPath(kindAt(firstN.s).at),
        detail: { navigatorEst: firstN.navigatorEst, partnerEst: firstN.partnerEst, diff: firstN.diff },
      }
    : null;
  return { walk, compass, counts, firstCompass, firstCount };
}

// ---------------------------------------------------------------------------------------------------------------
// diagnosis for the debrief

export type ErrorSource = "azimuth" | "wander" | "long" | "short" | "late-notice" | "none";

export interface LegDiagnosis {
  /** 1-based, as DebriefLeg */
  leg: number;
  /** most important first; ['none'] when the leg was good */
  sources: ErrorSource[];
  /** atan(lateral at the end / distance along the plan), degrees, signed (+ right) */
  impliedAngleDeg: number;
  /** the lateral error kept one sign and did not shrink at 1/3, 2/3 and the end of the walk */
  consistentSide: boolean;
  /** the end's progress along the leg − the planned length, metres (+ walked too far) */
  alongError: number;
  /** true distance / estimated distance (not 1: slope, night, cover, slip) */
  paceRatio: number;
  /** how far the walk started from the leg's planned start, metres */
  startOffset: number;
  evidence: string[];
}

export const SOURCE_HE: Record<ErrorSource, { label: string; conclusion: string }> = {
  azimuth: {
    label: "אזימוט (סטייה קבועה לצד אחד)",
    conclusion: "בדקו את הסטייה המגנטית ואת קריאת המצפן.",
  },
  wander: {
    label: "שוטטות (סטייה לשני הצדדים)",
    conclusion: "לכו מסימן הכוונה לסימן הכוונה, ולא לפי הרגשה עם הצצות במצפן.",
  },
  long: {
    label: "הלכתם רחוק מדי",
    conclusion: "בדקו את המניין: סמנו כל 100 מ׳ (חלוק, קשר או פנקס) ותקנו אותו לשיפוע ולחושך.",
  },
  short: {
    label: "הלכתם קצר מדי",
    conclusion: "בדקו את המניין: סמנו כל 100 מ׳ (חלוק, קשר או פנקס) ותקנו אותו לשיפוע ולחושך.",
  },
  "late-notice": {
    label: "שמתם לב מאוחר",
    conclusion: "עצרו בכל נקודת אימות שלא הגיעה בזמנה.",
  },
  none: {
    label: "אין שגיאה משמעותית",
    conclusion: "הרגל הלכה כמתוכנן: שמרו על אותה שיטה.",
  },
};

/**
 * Along and lateral coordinates about a planned path: along is the arc length of the nearest point, and a point past an end
 * of the path is measured on the extension of the end segment (so an overshoot is a positive along error and not a lateral
 * one); lateral is the distance from that line, positive to the right of the walking direction.
 */
function frameOf(path: readonly Pt[]) {
  const total = pathLength(path);
  const unit = (a: Pt, b: Pt): [number, number] => {
    const d = Math.max(dist(a, b), 1e-9);
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  };
  const first = unit(path[0], path[1] ?? path[0]);
  const last = unit(path[path.length - 2] ?? path[0], path[path.length - 1]);
  const end = path[path.length - 1];
  const beyond = (p: Pt) =>
    (p[0] - end[0]) * last[0] + (p[1] - end[1]) * last[1];
  const before = (p: Pt) =>
    (p[0] - path[0][0]) * first[0] + (p[1] - path[0][1]) * first[1];
  return {
    along(p: Pt): number {
      if (before(p) < 0) return before(p);
      if (beyond(p) > 0) return total + beyond(p);
      return projectOnPolyline(path, p).s;
    },
    lateral(p: Pt): number {
      if (before(p) < 0)
        return (p[0] - path[0][0]) * first[1] - (p[1] - path[0][1]) * first[0];
      if (beyond(p) > 0)
        return (p[0] - end[0]) * last[1] - (p[1] - end[1]) * last[0];
      return signedLateral(path, p);
    },
  };
}

const r0 = (x: number) => Math.round(x);
const sideHe = (lat: number) => (lat > 0 ? "מימין" : "משמאל");
const towardHe = (lat: number) => (lat > 0 ? "ימינה" : "שמאלה");

/**
 * The source of the error of each leg. Rules (constants above): azimuth when |impliedAngleDeg| ≥ DIAG_ANGLE_DEG and
 * consistentSide; wander when the largest lateral error exceeds CORRIDOR_M and the side was not consistent; long or short
 * when |alongError| > max(DIAG_ALONG_MIN_M, DIAG_ALONG_FRAC × the leg's length); late-notice when DebriefLeg.lateBy exceeds
 * DIAG_LATE_M. The sources are ordered by the size of their effect at the end of the leg, metres: azimuth |lateral at the
 * end|, wander the largest lateral error, long and short |alongError|, late-notice lateBy.
 */
export function diagnose(
  m: GeneratedMap,
  plan: RoutePlan,
  walks: readonly WalkResult[],
  d: Debrief,
): LegDiagnosis[] {
  return walks.map((w, i) => {
    const f = legFacts(m, legPlanOf(plan, i));
    const dl = d.legs[i];
    const start = w.track[0].at;
    const dx = start[0] - f.from[0];
    const dy = start[1] - f.from[1];
    const path: Pt[] = f.path.map((p) => [p[0] + dx, p[1] + dy] as Pt);
    const startOffset = Math.hypot(dx, dy);
    const lengthPlanned = pathLength(path);
    const fr = frameOf(path);
    const at = (frac: number) => {
      const target = w.trueDistance * frac;
      let best = w.track[0];
      for (const p of w.track) if (p.s <= target + 1e-9) best = p;
      return best.at;
    };
    const lat = [1 / 3, 2 / 3, 1].map((x) => fr.lateral(at(x)));
    const endLat = fr.lateral(w.end);
    const endAlong = fr.along(w.end);
    const impliedAngleDeg =
      (Math.atan2(endLat, Math.max(endAlong, 1)) * 180) / Math.PI;
    const sign = Math.sign(lat[2]);
    const consistentSide =
      sign !== 0 &&
      lat.every((x) => Math.sign(x) === sign) &&
      Math.abs(lat[0]) <= Math.abs(lat[1]) + 1e-9 &&
      Math.abs(lat[1]) <= Math.abs(lat[2]) + 1e-9;
    const alongError = endAlong - lengthPlanned;
    const paceRatio = w.distanceEstimated > 0 ? w.trueDistance / w.distanceEstimated : 1;
    let maxLat = 0;
    let leftAt: number | null = null;
    for (const p of w.track) {
      const l = Math.abs(fr.lateral(p.at));
      maxLat = Math.max(maxLat, l);
      if (leftAt === null && l > CORRIDOR_M) leftAt = p.s;
    }
    // the debrief measures the corridor about the planned leg; a walk that began elsewhere is measured about its own line
    const lateBy =
      startOffset > DIAG_START_OFFSET_M
        ? dl && dl.noticedAt !== null && leftAt !== null
          ? dl.noticedAt - leftAt
          : null
        : (dl?.lateBy ?? null);

    const effects: { s: ErrorSource; size: number }[] = [];
    const evidence: string[] = [];
    if (Math.abs(impliedAngleDeg) >= DIAG_ANGLE_DEG && consistentSide) {
      effects.push({ s: "azimuth", size: Math.abs(endLat) });
      evidence.push(
        `בסוף הרגל ${r0(Math.abs(endLat))} מ׳ ${sideHe(endLat)} לציר, כמו סטייה קבועה של ${(Math.abs(impliedAngleDeg)).toFixed(1)}° ${towardHe(endLat)}.`,
      );
    } else if (maxLat > CORRIDOR_M && !consistentSide) {
      effects.push({ s: "wander", size: maxLat });
      evidence.push(
        `הסטייה מהציר הגיעה עד ${r0(maxLat)} מ׳ והצד השתנה לאורך הרגל.`,
      );
    }
    if (Math.abs(alongError) > Math.max(DIAG_ALONG_MIN_M, DIAG_ALONG_FRAC * lengthPlanned)) {
      effects.push({ s: alongError > 0 ? "long" : "short", size: Math.abs(alongError) });
      evidence.push(
        `אורך הרגל בפועל ${r0(Math.abs(alongError))} מ׳ ${alongError > 0 ? "יותר" : "פחות"} מהמתוכנן; המרחק האמיתי ${paceRatio.toFixed(2)} מהמרחק לפי הספירה.`,
      );
    }
    if (lateBy !== null && lateBy > DIAG_LATE_M) {
      effects.push({ s: "late-notice", size: lateBy });
      evidence.push(
        `יצאתם מהמסדרון אחרי ${r0(leftAt ?? 0)} מ׳ ועצרתם ${r0(lateBy)} מ׳ אחר כך.`,
      );
    }
    if (startOffset > DIAG_START_OFFSET_M)
      evidence.push(`התחלתם ${r0(startOffset)} מ׳ מהנקודה המתוכננת (שגיאה מהרגל הקודמת).`);
    effects.sort((a, b) => b.size - a.size);
    return {
      leg: i + 1,
      sources: effects.length ? effects.map((e) => e.s) : ["none"],
      impliedAngleDeg,
      consistentSide,
      alongError,
      paceRatio,
      startOffset,
      evidence,
    };
  });
}

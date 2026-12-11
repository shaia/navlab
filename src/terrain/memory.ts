/**
 * Memorising a route (chapter 6, לימוד ושינון ציר): everything a navigator carries in the head about each leg of a
 * route planned in chapter 5, the questions that test it, the check of a route sketched from memory, the spaced
 * review that keeps it until the navigation day, and the order of a briefing. Every number a leg story holds comes
 * from src/terrain/route.ts (legFacts, crossingsAlong, catchingFeature, refugeFrom) and src/terrain/orientation.ts;
 * nothing of it is recomputed here except what chapter 6 adds: trends, turns and what lies beside the leg.
 *
 * MODEL SPECIFICATION
 *   System      A route (RoutePlan, route.ts) on a generated map: waypoints joined by legs, each leg walked on a
 *               compass azimuth or along a way. Plane geometry in metres (x east, y north, grid north = +y).
 *   Dynamics    - Leg story (legStory): the leg's table numbers as lesson 5.3 defines them (grid and magnetic
 *                 azimuth, walked length, climb, Naismith minutes; double paces = length / 100 × p100, flat-ground
 *                 count), plus
 *                 · Turn at the start: the signed difference of this leg's grid azimuth and the previous leg's, in
 *                   (−180, 180]; positive = clockwise = right. Under TURN_STRAIGHT_DEG it is "straight"; from
 *                   TURN_SHARP_DEG it is "sharp" (the side is still stated). A way leg counts by its general
 *                   direction (start → end), as in the leg table.
 *                 · Trends (מגמות, lesson 5.3): the leg's 10 m profile (pathProfile) is cut at its turning points
 *                   (a high or low point that the height then leaves by TREND_MIN_RELIEF_M or more); each piece is
 *                   up, down, or level when |height change| / length < TREND_LEVEL_SLOPE; then pieces shorter than
 *                   TREND_MIN_LEN_M are absorbed by their longer neighbour, and neighbours of the same type are
 *                   joined (type and slope recomputed from the ends of the joined piece), until none remains. A
 *                   trend's slope = |height change| / its length along the path: gentle (מתון) up to 10 %, medium
 *                   (בינוני) over 10 up to 20 %, steep (תלול) over 20 %; its direction is the eight compass points of
 *                   its straight line from start to end, and its distance the length of that straight line
 *                   ("מרחק בקו אווירי"); `length` is the part of the path.
 *                 · Checkpoints: legFacts(...).crossings in order, with the angle; a crossing under WEAK_CROSS_DEG
 *                   is weak (lesson 5.3: one does not rely on it alone). A way leg has none of its own way.
 *                 · Beside the leg: landmarks within BESIDE_MAX_M of the path (not those at its ends), the side
 *                   (left or right of the direction of walking; "on" within ON_PATH_M), the distance from the path
 *                   and the distance along it; at most BESIDE_KEEP nearest, listed in order along the leg.
 *                 · Catching feature: catchingFeature(), compass legs only, searched CATCH_BEYOND_M past the end.
 *               - Recall question: a fact of a leg story put as a question with one correct answer and, for a
 *                 number, a tolerance (RECALL_*). The list is ordered by leg, and within a leg by a seeded order;
 *                 choices and distractors are seeded by (seed, question id) only, so changing `kinds` does not
 *                 reshuffle the other questions.
 *               - Sketch from memory (scoreSketch): waypoints placed in order. On the map: per-waypoint distance to
 *                 the truth. On blank paper: the drawing is fitted to the truth by translation and uniform scale
 *                 only (north stays north; least squares), the best rotation and a mirror test are reported as
 *                 diagnostics, and legs are judged by azimuth (unrotated), relative length (after the fit) and the
 *                 direction of each turn. An order error is a swap of two waypoints that cuts the error by half.
 *               - Spaced review: Leitner boxes (a correct answer moves up a box, a wrong one back to box 1) with
 *                 the interval of each box in days (a practice-scheduling convention of the course, not a research
 *                 result); a plan of review days from the study day to the navigation day: equal gaps of
 *                 REVIEW_GAP_FRACTION of the whole time, spread across it, and a last review the day before (or the
 *                 morning of) the navigation. The equal gap is a course model choice; it is not claimed to beat
 *                 other spacings.
 *               - Briefing: sections in a fixed order (general, per leg, safety); checkBriefingOrder names what is
 *                 missing and what stands out of place (the fewest moves that would put the rest in order).
 *   Boundary    Paths are clipped to the sheet (route.ts). A sketch needs as many points as the route has waypoints.
 *   Ignored     The learner's walking pace on slopes (the double-pace count is the flat-ground count of lesson 3.4),
 *               vegetation, a mirror about a horizontal axis (the mirror test is east–west).
 *   Valid when  Legs within the sheet (≤ 7.5 km); routes of up to about 10 waypoints.
 *   Failure     A sketch with the wrong number of points scores `poor` with `countMismatch`; a leg with no usable
 *   modes       relief (shorter than one profile step) has no trends.
 */

import type { GeneratedMap } from './map';
import { angleDiff, azimuth, compassPointHe, dist, norm360, pathLength, type Pt } from './geo';
import { ISRAEL_DECLINATION_DEG, pacesForDistance } from './compass';
import { formatGridRef } from './gridref';
import { landmarks, type LandmarkKind } from './orientation';
import { rng, seedOf } from './noise';
import {
  LINEAR_HE,
  catchingFeature,
  clock,
  legFacts,
  naismithMinutes,
  parseClock,
  pathProfile,
  pointAtArc,
  projectOnPolyline,
  refugeFrom,
  snapLandmark,
  type LegFacts,
  type LinearKind,
  type RoutePlan,
} from './route';

// ---------------------------------------------------------------------------------------------------------------
// COURSE MODEL constants: the lessons state them; change one here and the lesson that quotes it changes too

/** The reader's default calibration, double paces per 100 m (lessons 3.4 and 5.2). */
export const DEFAULT_PACES_PER_100M = 65;
/** A waypoint within this distance of a landmark is called by its name, metres. */
export const LABEL_SNAP_M = 40;
/** A turn of less than this is "straight on", degrees. */
export const TURN_STRAIGHT_DEG = 15;
/** A turn of at least this is a sharp turn, degrees. */
export const TURN_SHARP_DEG = 120;
/** A turning point of the profile counts when the height then leaves it by at least this, metres. */
export const TREND_MIN_RELIEF_M = 4;
/** A trend shorter than this is merged into its neighbour, metres. */
export const TREND_MIN_LEN_M = 100;
/** Under this slope (fraction) a stretch is level (אופקי). */
export const TREND_LEVEL_SLOPE = 0.03;
/** Slope classes of lesson 5.3 (fractions): gentle up to the first, medium up to the second, steep above. */
export const SLOPE_GENTLE_MAX = 0.1;
export const SLOPE_MEDIUM_MAX = 0.2;
/** A checkpoint crossed under this angle is weak, degrees (lesson 5.3: 52° is fine, 20° is weak). */
export const WEAK_CROSS_DEG = 30;
/** Landmarks this near the path are "beside the leg", metres. */
export const BESIDE_MAX_M = 300;
/** A landmark within this distance of the path is on it, metres. */
export const ON_PATH_M = 30;
/** Landmarks this near a leg's end are the leg's own end, not beside it, metres. */
export const BESIDE_END_GAP_M = 40;
/** At most this many landmarks are kept beside a leg. */
export const BESIDE_KEEP = 6;
/** How far past the end the catching feature is searched, metres (the route builder's default). */
export const CATCH_BEYOND_M = 600;
/** Hebrew text rounds distances to this, metres (lesson 5.3 table). */
export const TEXT_ROUND_M = 10;
/** Landmarks mentioned in a leg's narrative at most. */
export const BESIDE_TEXT_MAX = 3;
/** Checkpoints closer than this to one another are one place (a path and a road in one corridor), metres. */
export const CHECKPOINT_CLUSTER_M = 50;

/** Recall tolerances. */
/** Half the declination (5°), so a grid azimuth (5° off) or a reversed declination (10° off) is never accepted. */
export const RECALL_AZ_TOL_DEG = 2.5;
export const RECALL_DIST_REL = 0.1;
export const RECALL_PACES_REL = 0.1;
export const RECALL_TIME_REL = 0.1;
export const RECALL_TIME_MIN_TOL = 3;
/** A landmark must lie at least this far from the path for a left/right question, metres. */
export const SIDE_MIN_OFFSET_M = 40;

/** Sketch thresholds. */
export const ON_MAP_WP_OK_M = 150;
export const FREE_AZ_OK_DEG = 20;
export const FREE_LEN_OK_REL = 0.35;
export const FREE_WP_OK_M = 300;
/** At least this share of waypoints (on the map) or legs (on paper) right makes the verdict `partial`. */
export const SKETCH_PARTIAL_SHARE = 0.5;
/** A swap of two waypoints is reported when it cuts the squared error to below this fraction of it. */
export const SWAP_GAIN = 0.5;
/** The mirrored drawing is reported when it fits better by this fraction of the squared error. */
export const MIRROR_GAIN = 0.5;

/** Leitner boxes (a practice-scheduling convention for self-testing, not a research result): days until the next review of a card in box 1…5. */
export const LEITNER_INTERVAL_DAYS: readonly number[] = [1, 2, 4, 7, 14];
export const LEITNER_BOXES = LEITNER_INTERVAL_DAYS.length;
/**
 * Review plan (course model choice): reviews are spread over the time to the navigation with equal gaps of this
 * fraction of the whole time from the study day to the navigation day (at least REVIEW_GAP_MIN_DAYS).
 */
export const REVIEW_GAP_FRACTION = 0.3;
export const REVIEW_GAP_MIN_DAYS = 1;
/** The last review is this many days before the navigation day (the morning of the day itself when too close). */
export const FINAL_REVIEW_DAYS_BEFORE = 1;
/** A regular review closer than this to the final one is dropped, days. */
export const FINAL_MIN_GAP_DAYS = 2;

/** Emergency numbers (facts file §safety). */
export const EMERGENCY_HE = 'משטרה 100, מד״א 101, כיבוי והצלה 102';

// ---------------------------------------------------------------------------------------------------------------
// small helpers

const r10 = (x: number) => Math.round(x / TEXT_ROUND_M) * TEXT_ROUND_M;
const mHe = (x: number) => `${r10(x)} מ׳`;
const signedDiff = (to: number, from: number) => {
  const d = norm360(to - from);
  return d > 180 ? d - 360 : d;
};
const refOf = (m: GeneratedMap, p: Pt) => formatGridRef(m.toGrid(p), 4);

function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A way's name in Hebrew: its kind, numbered when the map has several of that kind; wadis are "ואדי". */
export function featureNameHe(m: GeneratedMap, id: string): string {
  if (id.startsWith('wadi-')) return LINEAR_HE.wadi;
  const w = m.features.ways.find((x) => x.id === id);
  if (!w) return 'דרך';
  const same = m.features.ways.filter((x) => x.kind === w.kind).length;
  return same > 1 ? `${LINEAR_HE[w.kind as LinearKind]} ${id.split('-')[1]}` : LINEAR_HE[w.kind as LinearKind];
}

/** The name of a waypoint: its landmark's label, else "נקודה" and the 4+4 grid reference. */
export function waypointLabel(m: GeneratedMap, p: Pt): string {
  const l = snapLandmark(m, p, LABEL_SNAP_M);
  return l ? l.label : `נקודה ${refOf(m, p)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// trends

export type TrendType = 'up' | 'down' | 'level';
export type SlopeClass = 'gentle' | 'medium' | 'steep';

export interface Trend {
  type: TrendType;
  /** distance along the leg's path where the trend starts and ends, metres */
  from: number;
  to: number;
  /** length along the path, metres */
  length: number;
  /** straight-line distance between its ends, metres (the lesson's "מרחק בקו אווירי") */
  air: number;
  zFrom: number;
  zTo: number;
  /** height change (signed), metres */
  dz: number;
  /** |dz| / length, a fraction */
  slope: number;
  /** null for a level trend */
  slopeClass: SlopeClass | null;
  /** grid azimuth of the straight line from the trend's start to its end, and its compass point */
  dirAz: number;
  dirHe: string;
}

export const TREND_HE: Record<TrendType, string> = { up: 'עלייה', down: 'ירידה', level: 'קטע אופקי' };
export const SLOPE_CLASS_HE: Record<SlopeClass, string> = { gentle: 'מתונה', medium: 'בינונית', steep: 'תלולה' };

export const slopeClassOf = (slope: number): SlopeClass => (slope <= SLOPE_GENTLE_MAX ? 'gentle' : slope <= SLOPE_MEDIUM_MAX ? 'medium' : 'steep');

interface Piece {
  i0: number;
  i1: number;
}

/** The trends of a path (see the MODEL SPECIFICATION for the rule). */
export function trendsOf(m: GeneratedMap, path: readonly Pt[]): Trend[] {
  const prof = pathProfile(m, path);
  const z = prof.z;
  const d = prof.d;
  const n = z.length;
  if (n < 2 || pathLength(path) <= 0) return [];
  // turning points of the profile
  const pivots = [0];
  let dir = 0;
  let ext = 0;
  for (let i = 1; i < n; i++) {
    if (dir === 0) {
      if (z[i] - z[0] >= TREND_MIN_RELIEF_M) [dir, ext] = [1, i];
      else if (z[0] - z[i] >= TREND_MIN_RELIEF_M) [dir, ext] = [-1, i];
    } else if (dir === 1) {
      if (z[i] > z[ext]) ext = i;
      else if (z[ext] - z[i] >= TREND_MIN_RELIEF_M) {
        pivots.push(ext);
        [dir, ext] = [-1, i];
      }
    } else if (z[i] < z[ext]) ext = i;
    else if (z[i] - z[ext] >= TREND_MIN_RELIEF_M) {
      pivots.push(ext);
      [dir, ext] = [1, i];
    }
  }
  if (pivots[pivots.length - 1] !== n - 1) pivots.push(n - 1);
  let pieces: Piece[] = [];
  for (let k = 1; k < pivots.length; k++) pieces.push({ i0: pivots[k - 1], i1: pivots[k] });

  const len = (p: Piece) => d[p.i1] - d[p.i0];
  const typeOf = (p: Piece): TrendType => {
    const dz = z[p.i1] - z[p.i0];
    const slope = len(p) > 0 ? Math.abs(dz) / len(p) : 0;
    return slope < TREND_LEVEL_SLOPE ? 'level' : dz > 0 ? 'up' : 'down';
  };
  for (let guard = 0; guard < 1000; guard++) {
    let changed = false;
    // join neighbours of the same type
    for (let k = 1; k < pieces.length; k++) {
      if (typeOf(pieces[k - 1]) === typeOf(pieces[k])) {
        pieces.splice(k - 1, 2, { i0: pieces[k - 1].i0, i1: pieces[k].i1 });
        changed = true;
        break;
      }
    }
    if (changed) continue;
    // absorb the shortest short piece into its longer neighbour
    let s = -1;
    for (let k = 0; k < pieces.length; k++) if (len(pieces[k]) < TREND_MIN_LEN_M && (s < 0 || len(pieces[k]) < len(pieces[s]))) s = k;
    if (s < 0 || pieces.length < 2) break;
    const left = s > 0 ? pieces[s - 1] : null;
    const right = s < pieces.length - 1 ? pieces[s + 1] : null;
    const into = left && (!right || len(left) >= len(right)) ? s - 1 : s + 1;
    const a = Math.min(into, s);
    pieces.splice(a, 2, { i0: pieces[a].i0, i1: pieces[a + 1].i1 });
  }
  pieces = pieces.filter((p) => len(p) > 0);
  return pieces.map((p) => {
    const dz = z[p.i1] - z[p.i0];
    const length = len(p);
    const slope = Math.abs(dz) / length;
    const type = typeOf(p);
    const a = pointAtArc(path, d[p.i0]);
    const b = pointAtArc(path, d[p.i1]);
    const dirAz = azimuth(a, b);
    return {
      type,
      from: d[p.i0],
      to: d[p.i1],
      length,
      air: dist(a, b),
      zFrom: z[p.i0],
      zTo: z[p.i1],
      dz,
      slope,
      slopeClass: type === 'level' ? null : slopeClassOf(slope),
      dirAz,
      dirHe: compassPointHe(dirAz),
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// leg story

export interface Turn {
  dir: 'straight' | 'left' | 'right';
  /** the size of the turn, degrees, ≥ 0 */
  deg: number;
  /** signed, degrees, positive = clockwise = right */
  signed: number;
  sharp: boolean;
}

export interface Checkpoint {
  feature: string;
  kind: LinearKind;
  order?: number;
  nameHe: string;
  /** distance from the leg's start, metres */
  d: number;
  /** the acute angle of the crossing, degrees */
  angle: number;
  weak: boolean;
  /** 4+4 grid reference of the crossing */
  ref: string;
}

export interface Beside {
  id: string;
  kind: LandmarkKind;
  label: string;
  side: 'left' | 'right' | 'on';
  /** distance from the path, metres */
  offset: number;
  /** distance along the leg where the landmark is abeam, metres */
  along: number;
}

export interface CatchInfo {
  feature: string;
  kind: LinearKind;
  nameHe: string;
  /** metres past the leg's end */
  past: number;
  angle: number;
}

export interface LegStory {
  /** 0-based leg index (leg i runs points[i] → points[i + 1]) */
  index: number;
  fromLabel: string;
  toLabel: string;
  fromRef: string;
  toRef: string;
  gridAz: number;
  magAz: number;
  /** the compass point of the general direction */
  dirHe: string;
  /** walked length, metres */
  length: number;
  /** straight-line distance, metres */
  air: number;
  /** expected double paces on flat ground */
  paces: number;
  pacesPer100m: number;
  /** Naismith minutes (× factor) */
  minutes: number;
  climb: number;
  descent: number;
  /** the turn at the start; null for the first leg */
  turn: Turn | null;
  trends: Trend[];
  checkpoints: Checkpoint[];
  beside: Beside[];
  /** the catching feature past the end; null for a way leg or when there is none */
  catching: CatchInfo | null;
  /** the way followed, if any */
  follow?: string;
  followHe?: string;
  /** the table numbers the story is built from */
  facts: LegFacts;
}

export interface StoryOpts {
  pacesPer100m?: number;
  /** Naismith multiplier */
  factor?: number;
}

export function turnOf(prevGridAz: number, gridAz: number): Turn {
  const signed = signedDiff(gridAz, prevGridAz);
  const deg = Math.abs(signed);
  return { dir: deg < TURN_STRAIGHT_DEG ? 'straight' : signed > 0 ? 'right' : 'left', deg, signed, sharp: deg >= TURN_SHARP_DEG };
}

export function legStory(m: GeneratedMap, route: RoutePlan, i: number, opts: StoryOpts = {}): LegStory {
  const pts = route.points;
  if (i < 0 || i >= pts.length - 1) throw new RangeError(`leg ${i} of a route with ${Math.max(0, pts.length - 1)} legs`);
  const p100 = opts.pacesPer100m ?? DEFAULT_PACES_PER_100M;
  const from = pts[i];
  const to = pts[i + 1];
  const f = legFacts(m, { from, to, follow: route.follow?.[i] ?? undefined }, opts.factor ?? 1);
  const turn = i > 0 ? turnOf(azimuth(pts[i - 1], pts[i]), f.gridAz) : null;

  const checkpoints: Checkpoint[] = f.crossings.map((c) => ({
    feature: c.feature,
    kind: c.kind,
    order: c.order,
    nameHe: featureNameHe(m, c.feature),
    d: c.d,
    angle: c.angle,
    weak: c.angle < WEAK_CROSS_DEG,
    ref: refOf(m, c.at),
  }));

  const beside: Beside[] = [];
  for (const l of landmarks(m)) {
    if (dist(l.at, from) < BESIDE_END_GAP_M || dist(l.at, to) < BESIDE_END_GAP_M) continue;
    const q = projectOnPolyline(f.path, l.at);
    if (q.d > BESIDE_MAX_M) continue;
    // a landmark behind the start or past the end projects onto an end point: it is not beside the leg
    if (q.s < BESIDE_END_GAP_M || q.s > f.length - BESIDE_END_GAP_M) continue;
    const a = f.path[q.seg];
    const b = f.path[q.seg + 1] ?? a;
    const cross = (b[0] - a[0]) * (l.at[1] - a[1]) - (b[1] - a[1]) * (l.at[0] - a[0]);
    beside.push({ id: l.id, kind: l.kind, label: l.label, side: q.d < ON_PATH_M ? 'on' : cross > 0 ? 'left' : 'right', offset: q.d, along: q.s });
  }
  beside.sort((x, y) => x.offset - y.offset);
  beside.length = Math.min(beside.length, BESIDE_KEEP);
  beside.sort((x, y) => x.along - y.along);

  const cf = f.follow ? null : catchingFeature(m, from, to, CATCH_BEYOND_M);
  return {
    index: i,
    fromLabel: waypointLabel(m, from),
    toLabel: waypointLabel(m, to),
    fromRef: refOf(m, from),
    toRef: refOf(m, to),
    gridAz: f.gridAz,
    magAz: f.magAz,
    dirHe: compassPointHe(f.gridAz),
    length: f.length,
    air: f.air,
    paces: pacesForDistance(f.length, p100),
    pacesPer100m: p100,
    minutes: f.minutes,
    climb: f.climb,
    descent: f.descent,
    turn,
    trends: trendsOf(m, f.path),
    checkpoints,
    beside,
    catching: cf ? { feature: cf.feature, kind: cf.kind, nameHe: featureNameHe(m, cf.feature), past: cf.past, angle: cf.angle } : null,
    follow: f.follow,
    followHe: f.follow ? featureNameHe(m, f.follow) : undefined,
    facts: f,
  };
}

export interface RouteStory {
  legs: LegStory[];
  startLabel: string;
  endLabel: string;
  length: number;
  climb: number;
  descent: number;
  minutes: number;
  paces: number;
}

export function routeStory(m: GeneratedMap, route: RoutePlan, opts: StoryOpts = {}): RouteStory {
  const legs = Array.from({ length: Math.max(0, route.points.length - 1) }, (_, i) => legStory(m, route, i, opts));
  const sum = (f: (l: LegStory) => number) => legs.reduce((s, l) => s + f(l), 0);
  return {
    legs,
    startLabel: route.points.length ? waypointLabel(m, route.points[0]) : '',
    endLabel: route.points.length ? waypointLabel(m, route.points[route.points.length - 1]) : '',
    length: sum((l) => l.length),
    climb: sum((l) => l.climb),
    descent: sum((l) => l.descent),
    minutes: sum((l) => l.minutes),
    paces: sum((l) => l.paces),
  };
}

export const SIDE_HE = { left: 'משמאל', right: 'מימין', on: 'על הציר' } as const;
export const TURN_HE = { straight: 'ישר', left: 'שמאלה', right: 'ימינה' } as const;

/** Checkpoints grouped by place: neighbours closer than CHECKPOINT_CLUSTER_M are one group, in order. */
export function checkpointClusters(cps: readonly Checkpoint[]): Checkpoint[][] {
  const out: Checkpoint[][] = [];
  for (const c of cps) {
    const g = out[out.length - 1];
    if (g && c.d - g[g.length - 1].d < CHECKPOINT_CLUSTER_M) g.push(c);
    else out.push([c]);
  }
  return out;
}

export function trendPhrase(t: Trend, legDirHe: string): string {
  const base = t.type === 'level' ? TREND_HE.level : `${TREND_HE[t.type]} ${SLOPE_CLASS_HE[t.slopeClass!]}`;
  return `${base} כ-${mHe(t.air)}${t.dirHe !== legDirHe ? ` (${t.dirHe})` : ''}`;
}

/** The short Hebrew narrative of a leg, built from its story only. */
export function storyText(s: LegStory): string {
  const parts: string[] = [];
  const head = !s.turn
    ? `יוצאים מ${s.fromLabel}`
    : s.turn.dir === 'straight'
      ? `ב${s.fromLabel} ממשיכים ישר`
      : `ב${s.fromLabel} פונים ${TURN_HE[s.turn.dir]}${s.turn.sharp ? ' בחדות' : ''} כ-${Math.round(s.turn.deg)}°`;
  const how = s.followHe
    ? `לאורך ${s.followHe}, כיוון כללי ${s.dirHe} (אזימוט מגנטי ${Math.round(s.magAz)}°)`
    : `באזימוט מגנטי ${Math.round(s.magAz)}° (${s.dirHe})`;
  parts.push(`${head} ${how}: ${mHe(s.length)}, כ-${Math.round(s.paces)} צעדים כפולים, כ-${Math.round(s.minutes)} דק׳.`);
  if (s.trends.length) parts.push(`בדרך: ${s.trends.map((t) => trendPhrase(t, s.dirHe)).join(', ')}.`);
  const events = checkpointClusters(s.checkpoints).map(
    (g) => `אחרי כ-${mHe(g[0].d)} חוצים ${g.map((c) => c.nameHe).join(' ו')}${g.length > 1 ? ' באותה נקודה' : g[0].weak ? ' (בזווית חדה, לא לסמוך עליו לבד)' : ''}`,
  );
  if (events.length) parts.push(`${events.join('; ')}.`);
  else parts.push('אין נקודות אימות קוויות: סומכים על התבליט ועל הזמן.');
  const near = s.beside.filter((b) => b.side !== 'on').slice(0, BESIDE_TEXT_MAX);
  if (near.length) parts.push(`${near.map((b) => `אחרי כ-${mHe(b.along)}: ${b.label} ${SIDE_HE[b.side]}`).join('; ')}.`);
  parts.push(`מגיעים ל${s.toLabel}.`);
  if (s.catching) parts.push(`אם חוצים ${s.catching.nameHe} (כ-${mHe(s.catching.past)} אחרי ${s.toLabel}) — עברתם את היעד.`);
  return parts.join(' ');
}

// ---------------------------------------------------------------------------------------------------------------
// recall questions

export type RecallKind =
  | 'next-waypoint'
  | 'turn'
  | 'mag-azimuth'
  | 'distance'
  | 'paces'
  | 'first-checkpoint'
  | 'checkpoint-order'
  | 'side'
  | 'first-trend'
  | 'catching-feature'
  | 'time';

export const RECALL_KINDS: readonly RecallKind[] = [
  'next-waypoint',
  'turn',
  'mag-azimuth',
  'distance',
  'paces',
  'first-checkpoint',
  'checkpoint-order',
  'side',
  'first-trend',
  'catching-feature',
  'time',
];

export interface RecallChoice {
  value: string;
  label: string;
}

export interface RecallQuestion {
  /** `q-<leg, 1-based>-<kind>`: unique in a list */
  id: string;
  /** 0-based leg */
  leg: number;
  kind: RecallKind;
  input: 'choice' | 'number';
  promptHe: string;
  choices?: RecallChoice[];
  /** a choice's value, or the number */
  answer: string | number;
  /** other choice values that are equally right (checkpoints at one place) */
  accept?: string[];
  /** the answer as a learner reads it */
  answerHe: string;
  /** absolute tolerance of a numeric answer (degrees for an azimuth, else the unit) */
  tolerance?: number;
  unitHe?: string;
  /** numbers checkRecall uses to name a mistake */
  aux?: Record<string, number>;
}

export interface RecallOpts {
  seed?: number | string;
  kinds?: readonly RecallKind[];
  pacesPer100m?: number;
  factor?: number;
}

const KIND_CHOICES: RecallChoice[] = (['wadi', 'path', 'road', 'track'] as LinearKind[]).map((k) => ({ value: k, label: LINEAR_HE[k] }));

export function recallQuestions(m: GeneratedMap, route: RoutePlan, opts: RecallOpts = {}): RecallQuestion[] {
  const seed = opts.seed ?? 0;
  const kinds = opts.kinds ?? RECALL_KINDS;
  const story = routeStory(m, route, { pacesPer100m: opts.pacesPer100m, factor: opts.factor });
  const out: RecallQuestion[] = [];
  const lm = landmarks(m);

  story.legs.forEach((s, i) => {
    const n = i + 1;
    const rand = (kind: RecallKind) => rng(seedOf(`${seed}:${n}:${kind}`));
    const qs: RecallQuestion[] = [];
    const add = (q: Omit<RecallQuestion, 'id' | 'leg'>) => qs.push({ ...q, id: `q-${n}-${q.kind}`, leg: i });

    // next waypoint: the true one among other waypoints of the route and other landmarks
    {
      const r = rand('next-waypoint');
      const pool: string[] = [];
      route.points.forEach((p, k) => {
        const l = k !== i && k !== i + 1 ? waypointLabel(m, p) : null;
        if (l && l !== s.toLabel && l !== s.fromLabel && !pool.includes(l)) pool.push(l);
      });
      for (const l of shuffled(lm, r)) {
        if (pool.length >= 5) break;
        if (l.label !== s.toLabel && l.label !== s.fromLabel && !pool.includes(l.label)) pool.push(l.label);
      }
      const wrong = shuffled(pool, r).slice(0, 3);
      const choices = shuffled([s.toLabel, ...wrong], r).map((label) => ({ value: label, label }));
      add({
        kind: 'next-waypoint',
        input: 'choice',
        promptHe: `אתם ב${s.fromLabel}. לאיזו נקודה מובילה הרגל הבאה?`,
        choices,
        answer: s.toLabel,
        answerHe: s.toLabel,
      });
    }
    if (s.turn) {
      add({
        kind: 'turn',
        input: 'choice',
        promptHe: `מגיעים ל${s.fromLabel} בסוף רגל ${n - 1}. לאן פונים כדי להתחיל את רגל ${n}?`,
        choices: (['left', 'right', 'straight'] as const).map((v) => ({ value: v, label: TURN_HE[v] })),
        answer: s.turn.dir,
        answerHe: s.turn.dir === 'straight' ? 'ישר' : `${TURN_HE[s.turn.dir]}, כ-${Math.round(s.turn.deg)}°`,
        aux: { deg: s.turn.deg },
      });
    }
    add({
      kind: 'mag-azimuth',
      input: 'number',
      promptHe: `באיזה אזימוט מגנטי (במעלות) יוצאים מ${s.fromLabel} אל ${s.toLabel}?`,
      answer: Math.round(s.magAz),
      answerHe: `${Math.round(s.magAz)}°`,
      tolerance: RECALL_AZ_TOL_DEG,
      unitHe: '°',
      aux: { gridAz: s.gridAz, magAz: s.magAz, decl: ISRAEL_DECLINATION_DEG },
    });
    add({
      kind: 'distance',
      input: 'number',
      promptHe: `מה אורך רגל ${n}, מ${s.fromLabel} אל ${s.toLabel}, במטרים?`,
      answer: r10(s.length),
      answerHe: mHe(s.length),
      tolerance: RECALL_DIST_REL * s.length,
      unitHe: 'מ׳',
      aux: { length: s.length, air: s.air, paces: s.paces },
    });
    add({
      kind: 'paces',
      input: 'number',
      promptHe: `כמה צעדים כפולים צפויים ברגל ${n}? (${s.pacesPer100m} צעדים כפולים ל-100 מ׳ במישור)`,
      answer: Math.round(s.paces),
      answerHe: `כ-${Math.round(s.paces)} צעדים כפולים`,
      tolerance: RECALL_PACES_REL * s.paces,
      unitHe: 'צעדים כפולים',
      aux: { length: s.length, paces: s.paces },
    });
    if (s.checkpoints.length) {
      const group = checkpointClusters(s.checkpoints)[0];
      const first = group[0];
      const r = rand('first-checkpoint');
      add({
        kind: 'first-checkpoint',
        input: 'choice',
        promptHe: `מה נקודת האימות הראשונה ברגל ${n}, מ${s.fromLabel}?`,
        choices: shuffled(KIND_CHOICES, r),
        answer: first.kind,
        accept: group.map((c) => c.kind),
        answerHe: `${group.map((c) => c.nameHe).join(' ו')}${group.length > 1 ? ' באותה נקודה' : ''}, אחרי כ-${mHe(first.d)}`,
      });
    }
    // the order of checkpoints is asked only of those that stand alone: two at one place have no order
    const lone = checkpointClusters(s.checkpoints).filter((g) => g.length === 1).map((g) => g[0]);
    if (lone.length >= 2) {
      const r = rand('checkpoint-order');
      const seq = lone.slice(0, 3).map((c) => LINEAR_HE[c.kind]);
      const key = (a: string[]) => a.join(' ← ');
      const options = new Set<string>([key(seq)]);
      for (let t = 0; t < 30 && options.size < 3; t++) options.add(key(shuffled(seq, r)));
      if (options.size >= 2) {
        const list = shuffled([...options], r);
        add({
          kind: 'checkpoint-order',
          input: 'choice',
          promptHe: `באיזה סדר חוצים את נקודות האימות הראשונות ברגל ${n}?`,
          choices: list.map((v) => ({ value: v, label: v })),
          answer: key(seq),
          answerHe: key(seq),
        });
      }
    }
    {
      const cands = s.beside.filter((b) => b.side !== 'on' && b.offset >= SIDE_MIN_OFFSET_M);
      if (cands.length) {
        const r = rand('side');
        const b = shuffled(cands, r)[0];
        add({
          kind: 'side',
          input: 'choice',
          promptHe: `ברגל ${n} הולכים מ${s.fromLabel} אל ${s.toLabel}. ${b.label} נמצא מימין או משמאל לכיוון ההליכה?`,
          choices: [
            { value: 'left', label: 'משמאל' },
            { value: 'right', label: 'מימין' },
          ],
          answer: b.side,
          answerHe: `${SIDE_HE[b.side as 'left' | 'right']}, כ-${mHe(b.offset)} מהציר`,
        });
      }
    }
    if (s.trends.length) {
      const t = s.trends[0];
      add({
        kind: 'first-trend',
        input: 'choice',
        promptHe: `איך מתחילה רגל ${n} מ${s.fromLabel}: עלייה, ירידה או קטע אופקי?`,
        choices: (['up', 'down', 'level'] as TrendType[]).map((v) => ({ value: v, label: TREND_HE[v] })),
        answer: t.type,
        answerHe: t.type === 'level' ? TREND_HE.level : `${TREND_HE[t.type]} ${SLOPE_CLASS_HE[t.slopeClass!]}, כ-${mHe(t.air)}`,
      });
    }
    if (s.catching) {
      const r = rand('catching-feature');
      add({
        kind: 'catching-feature',
        input: 'choice',
        promptHe: `מה קו העצירה אחרי היעד של רגל ${n} (${s.toLabel}): מה חוצים אם עוברים אותו?`,
        choices: shuffled(KIND_CHOICES, r),
        answer: s.catching.kind,
        answerHe: `${s.catching.nameHe}, כ-${mHe(s.catching.past)} אחרי היעד`,
      });
    }
    add({
      kind: 'time',
      input: 'number',
      promptHe: `כמה דקות הליכה (לפי נייסמית) ברגל ${n}?`,
      answer: Math.round(s.minutes),
      answerHe: `כ-${Math.round(s.minutes)} דק׳`,
      tolerance: Math.max(RECALL_TIME_MIN_TOL, RECALL_TIME_REL * s.minutes),
      unitHe: 'דק׳',
      aux: { flat: naismithMinutes(s.length, 0, opts.factor ?? 1), minutes: s.minutes },
    });

    const order = (k: RecallKind) => seedOf(`${seed}:${n}:order:${k}`);
    out.push(...qs.filter((q) => kinds.includes(q.kind)).sort((a, b) => order(a.kind) - order(b.kind)));
  });
  return out;
}

export interface RecallCheck {
  ok: boolean;
  diagnosisHe?: string;
}

const near = (v: number, t: number, tol: number) => Math.abs(v - t) <= tol;

/** Checks an answer (a choice's value, or a number) and, when it is wrong, names the likely mistake. */
export function checkRecall(q: RecallQuestion, value: string | number): RecallCheck {
  if (q.input === 'choice') {
    if (value === q.answer || (typeof value === 'string' && q.accept?.includes(value))) return { ok: true };
    const sides = ['left', 'right'];
    if ((q.kind === 'turn' || q.kind === 'side') && typeof value === 'string' && sides.includes(value) && sides.includes(String(q.answer))) {
      return { ok: false, diagnosisHe: 'התבלבלתם בין ימין לשמאל: צפו בכיוון ההליכה, לא בכיוון המפה.' };
    }
    return { ok: false };
  }
  const v = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(v)) return { ok: false, diagnosisHe: 'כתבו מספר.' };
  const ans = q.answer as number;
  const tol = q.tolerance ?? 0;
  const a = q.aux ?? {};
  if (q.kind === 'mag-azimuth') {
    if (angleDiff(v, ans) <= tol) return { ok: true };
    if (a.gridAz !== undefined && angleDiff(v, a.gridAz) <= tol) return { ok: false, diagnosisHe: 'זה אזימוט הרשת. את המצפן מכוונים לאזימוט המגנטי: רשת פחות 5°.' };
    if (angleDiff(v, norm360(ans + 180)) <= tol) return { ok: false, diagnosisHe: 'זה האזימוט החוזר: הלכתם מהיעד אל ההתחלה.' };
    if (a.gridAz !== undefined && angleDiff(v, norm360(a.gridAz + (a.decl ?? ISRAEL_DECLINATION_DEG))) <= tol) {
      return { ok: false, diagnosisHe: 'הסטייה הופעלה הפוך: מרשת למגנטי מחסירים 5°, לא מוסיפים.' };
    }
    return { ok: false };
  }
  if (near(v, ans, tol)) return { ok: true };
  if (q.kind === 'distance') {
    if (a.air !== undefined && near(v, a.air, tol) && Math.abs(a.air - ans) > tol) return { ok: false, diagnosisHe: 'זה הקו האווירי. ברגל לאורך דרך המרחק הוא אורך הדרך.' };
    if (a.paces !== undefined && near(v, a.paces, tol * 2)) return { ok: false, diagnosisHe: 'זה מספר הצעדים, לא המטרים.' };
    if (near(v * 1000, ans, tol)) return { ok: false, diagnosisHe: 'היחידות התחלפו: קילומטרים ומטרים.' };
  }
  if (q.kind === 'paces') {
    if (a.length !== undefined && near(v, a.length, tol * 2)) return { ok: false, diagnosisHe: 'זה המרחק במטרים. צעדים כפולים: מרחק חלקי 100, כפול הכיול שלכם.' };
    if (near(v, ans * 2, tol * 2)) return { ok: false, diagnosisHe: 'ספרתם צעדים בודדים. הכיול הוא בצעדים כפולים (כל פעם שהרגל הימנית נוגעת).' };
  }
  if (q.kind === 'time' && a.flat !== undefined && near(v, a.flat, Math.max(2, 0.08 * a.flat)) && Math.abs(a.flat - ans) > tol) {
    return { ok: false, diagnosisHe: 'זה זמן ההליכה במישור בלבד. הוסיפו 10 דקות לכל 100 מ׳ עלייה.' };
  }
  return { ok: false };
}

// ---------------------------------------------------------------------------------------------------------------
// sketch from memory

export type SketchMode = 'on-map' | 'free';

export interface SketchWaypoint {
  index: number;
  /** on the map: distance to the true point; on paper: after fitting the drawing to the truth; metres */
  errorM: number;
  ok: boolean;
}

export interface SketchLeg {
  index: number;
  /** circular difference of the drawn and the true azimuth, degrees */
  azErrDeg: number;
  /** (drawn length − true length) / true length, after the fit on paper */
  lenErrRel: number;
  ok: boolean;
}

export interface SketchTurn {
  /** at waypoint `index` (an interior one) */
  index: number;
  truth: 'left' | 'right' | 'straight';
  drawn: 'left' | 'right' | 'straight';
  ok: boolean;
}

export interface SketchFit {
  scale: number;
  tx: number;
  ty: number;
  /** the clockwise turn that brings the drawing onto the truth, degrees in (−180, 180]; a diagnostic only */
  rotationDeg: number;
  /** the drawing fits much better mirrored east–west */
  mirrored: boolean;
}

export interface SketchScore {
  mode: SketchMode;
  n: number;
  countMismatch: boolean;
  waypoints: SketchWaypoint[];
  legs: SketchLeg[];
  turns: SketchTurn[];
  orderOk: boolean;
  /** the pair of waypoints (0-based) that, swapped, fits the truth much better */
  swapped: [number, number] | null;
  fit: SketchFit | null;
  meanErrorM: number;
  maxErrorM: number;
  meanAzErrDeg: number;
  verdict: 'good' | 'partial' | 'poor';
  /** verdict === 'good' */
  ok: boolean;
}

const turnCat = (prev: number, next: number): 'left' | 'right' | 'straight' => turnOf(prev, next).dir;

function fitTranslationScale(truth: readonly Pt[], drawn: readonly Pt[]) {
  const n = truth.length;
  const mt = [truth.reduce((s, p) => s + p[0], 0) / n, truth.reduce((s, p) => s + p[1], 0) / n];
  const md = [drawn.reduce((s, p) => s + p[0], 0) / n, drawn.reduce((s, p) => s + p[1], 0) / n];
  let num = 0;
  let den = 0;
  let cross = 0;
  for (let i = 0; i < n; i++) {
    const tx = truth[i][0] - mt[0];
    const ty = truth[i][1] - mt[1];
    const dx = drawn[i][0] - md[0];
    const dy = drawn[i][1] - md[1];
    num += tx * dx + ty * dy;
    den += dx * dx + dy * dy;
    cross += dx * ty - dy * tx;
  }
  const scale = den > 0 && num > 0 ? num / den : 1;
  const tx = mt[0] - scale * md[0];
  const ty = mt[1] - scale * md[1];
  // counter-clockwise (mathematical) angle that turns the drawing onto the truth; compass rotation is its negative
  const thetaCcw = Math.atan2(cross, num);
  let rot = (-thetaCcw * 180) / Math.PI;
  rot = ((rot + 540) % 360) - 180;
  if (rot === -180) rot = 180;
  const res = truth.map((t, i) => dist(t, [scale * drawn[i][0] + tx, scale * drawn[i][1] + ty]));
  return { scale, tx, ty, rotationDeg: rot, res, sq: res.reduce((s, r) => s + r * r, 0) };
}

/** Squared error of the drawing against the truth in the way the mode judges it. */
function sketchCost(mode: SketchMode, truth: readonly Pt[], drawn: readonly Pt[]): number {
  if (mode === 'on-map') return truth.reduce((s, t, i) => s + dist(t, drawn[i]) ** 2, 0);
  return fitTranslationScale(truth, drawn).sq;
}

export function scoreSketch(truth: readonly Pt[], drawn: readonly Pt[], mode: SketchMode): SketchScore {
  const n = truth.length;
  const empty: SketchScore = {
    mode,
    n,
    countMismatch: true,
    waypoints: [],
    legs: [],
    turns: [],
    orderOk: false,
    swapped: null,
    fit: null,
    meanErrorM: Infinity,
    maxErrorM: Infinity,
    meanAzErrDeg: Infinity,
    verdict: 'poor',
    ok: false,
  };
  if (n < 2 || drawn.length !== n) return empty;

  let scale = 1;
  let errs: number[];
  let fit: SketchFit | null = null;
  let mirrorSq = Infinity;
  if (mode === 'on-map') {
    errs = truth.map((t, i) => dist(t, drawn[i]));
  } else {
    const f = fitTranslationScale(truth, drawn);
    scale = f.scale;
    errs = f.res;
    const mirroredPts = drawn.map((p) => [-p[0], p[1]] as Pt);
    const fm = fitTranslationScale(truth, mirroredPts);
    const rms = Math.sqrt(f.sq / n);
    mirrorSq = fm.sq;
    fit = {
      scale: f.scale,
      tx: f.tx,
      ty: f.ty,
      rotationDeg: f.rotationDeg,
      mirrored: fm.sq < MIRROR_GAIN * f.sq && rms > FREE_WP_OK_M / 2,
    };
  }
  const wpOkM = mode === 'on-map' ? ON_MAP_WP_OK_M : FREE_WP_OK_M;
  const waypoints = errs.map((e, index) => ({ index, errorM: e, ok: e <= wpOkM }));

  // order: the best swap of two drawn waypoints
  const c0 = sketchCost(mode, truth, drawn);
  let swapped: [number, number] | null = null;
  const rms0 = Math.sqrt(c0 / n);
  if (rms0 > wpOkM / 2) {
    let best = c0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const alt = drawn.slice();
        [alt[i], alt[j]] = [alt[j], alt[i]];
        const c = sketchCost(mode, truth, alt);
        if (c < best) {
          best = c;
          swapped = [i, j];
        }
      }
    }
    if (best >= SWAP_GAIN * c0) swapped = null;
    // a mirrored drawing that the mirror explains at least as well is not an order error
    if (fit?.mirrored && mirrorSq <= best) swapped = null;
  }
  const orderOk = swapped === null;

  const legs: SketchLeg[] = [];
  for (let i = 0; i < n - 1; i++) {
    const tl = dist(truth[i], truth[i + 1]);
    const dl = dist(drawn[i], drawn[i + 1]) * scale;
    const az = dl > 0 && tl > 0 ? angleDiff(azimuth(drawn[i], drawn[i + 1]), azimuth(truth[i], truth[i + 1])) : 180;
    const lenErrRel = tl > 0 ? (dl - tl) / tl : Infinity;
    legs.push({ index: i, azErrDeg: az, lenErrRel, ok: az <= FREE_AZ_OK_DEG && Math.abs(lenErrRel) <= FREE_LEN_OK_REL });
  }
  const turns: SketchTurn[] = [];
  for (let i = 1; i < n - 1; i++) {
    const t = turnCat(azimuth(truth[i - 1], truth[i]), azimuth(truth[i], truth[i + 1]));
    const d = turnCat(azimuth(drawn[i - 1], drawn[i]), azimuth(drawn[i], drawn[i + 1]));
    turns.push({ index: i, truth: t, drawn: d, ok: t === d });
  }

  const meanErrorM = errs.reduce((s, e) => s + e, 0) / n;
  const maxErrorM = Math.max(...errs);
  const meanAzErrDeg = legs.reduce((s, l) => s + l.azErrDeg, 0) / legs.length;
  let share: number;
  let allGood: boolean;
  if (mode === 'on-map') {
    share = waypoints.filter((w) => w.ok).length / n;
    allGood = share === 1;
  } else {
    share = legs.filter((l) => l.ok).length / legs.length;
    allGood = share === 1 && turns.every((t) => t.ok);
  }
  const verdict = allGood && orderOk ? 'good' : share >= SKETCH_PARTIAL_SHARE ? 'partial' : 'poor';
  return { mode, n, countMismatch: false, waypoints, legs, turns, orderOk, swapped, fit, meanErrorM, maxErrorM, meanAzErrDeg, verdict, ok: verdict === 'good' };
}

// ---------------------------------------------------------------------------------------------------------------
// spaced review

/** A card's box after an answer: up one box when right (to the last), back to box 1 when wrong. */
export function leitnerNext(box: number, correct: boolean): number {
  const b = Math.min(LEITNER_BOXES, Math.max(1, Math.round(box)));
  return correct ? Math.min(LEITNER_BOXES, b + 1) : 1;
}

/** Days until the next review of a card in `box`. */
export const leitnerInterval = (box: number): number => LEITNER_INTERVAL_DAYS[Math.min(LEITNER_BOXES, Math.max(1, Math.round(box))) - 1];

/**
 * Days (in the numbering of `studyDay` and `navDay`, any integer origin) of the review sessions: after the study day
 * at equal gaps of REVIEW_GAP_FRACTION × (navDay − studyDay) days (rounded, at least REVIEW_GAP_MIN_DAYS), all before
 * the final review, which is FINAL_REVIEW_DAYS_BEFORE days before the navigation day, or the navigation morning when
 * that day is not after the study day. A regular review within FINAL_MIN_GAP_DAYS of the final one is dropped.
 * Empty when the navigation is not after the study day.
 */
export function reviewPlan(studyDay: number, navDay: number): number[] {
  if (!(navDay > studyDay)) return [];
  let final = navDay - FINAL_REVIEW_DAYS_BEFORE;
  if (final <= studyDay) final = navDay;
  const gap = Math.max(REVIEW_GAP_MIN_DAYS, Math.round(REVIEW_GAP_FRACTION * (navDay - studyDay)));
  const days: number[] = [];
  for (let day = studyDay + gap; day <= final - FINAL_MIN_GAP_DAYS; day += gap) days.push(day);
  days.push(final);
  return days;
}

// ---------------------------------------------------------------------------------------------------------------
// briefing

export type BriefingGroup = 'general' | 'leg' | 'safety';

export interface BriefingItem {
  key: string;
  group: BriefingGroup;
  labelHe: string;
}

export const BRIEFING_GROUP_HE: Record<BriefingGroup, string> = { general: 'כללי', leg: 'לכל רגל', safety: 'בטיחות' };

export const BRIEFING_ORDER: readonly BriefingItem[] = [
  { key: 'goal', group: 'general', labelHe: 'מטרה' },
  { key: 'start-end', group: 'general', labelHe: 'התחלה וסיום' },
  { key: 'totals', group: 'general', labelHe: 'אורך, עלייה וזמן כולל' },
  { key: 'clock', group: 'general', labelHe: 'שעת יציאה ושעת סיום' },
  { key: 'azimuth', group: 'leg', labelHe: 'אזימוט' },
  { key: 'distance-paces', group: 'leg', labelHe: 'מרחק וצעדים' },
  { key: 'relief', group: 'leg', labelHe: 'תבליט ומגמות' },
  { key: 'checkpoints', group: 'leg', labelHe: 'נקודות אימות' },
  { key: 'catching', group: 'leg', labelHe: 'קו עצירה' },
  { key: 'dangers', group: 'leg', labelHe: 'סכנות' },
  { key: 'escape', group: 'safety', labelHe: 'דרכי מילוט' },
  { key: 'rendezvous', group: 'safety', labelHe: 'נקודות חבירה' },
  { key: 'turnaround', group: 'safety', labelHe: 'שעת חזרה' },
  { key: 'water', group: 'safety', labelHe: 'מים' },
  { key: 'emergency', group: 'safety', labelHe: 'מספרי חירום' },
];

export interface BriefingCheck {
  ok: boolean;
  /** keys of the order that are absent */
  missing: string[];
  /** keys that stand out of place: the fewest moves that would put the others in order */
  misplaced: string[];
  /** keys that are not sections of the briefing */
  unknown: string[];
  /** keys given more than once (the later ones) */
  duplicates: string[];
}

export function checkBriefingOrder(keys: readonly string[]): BriefingCheck {
  const index = new Map(BRIEFING_ORDER.map((b, i) => [b.key, i]));
  const unknown: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  const known: { key: string; at: number }[] = [];
  for (const k of keys) {
    const at = index.get(k);
    if (at === undefined) unknown.push(k);
    else if (seen.has(k)) duplicates.push(k);
    else {
      seen.add(k);
      known.push({ key: k, at });
    }
  }
  const missing = BRIEFING_ORDER.filter((b) => !seen.has(b.key)).map((b) => b.key);
  // longest increasing subsequence of the positions: those keep their place, the rest are misplaced
  const len: number[] = [];
  const prev: number[] = [];
  let bestEnd = -1;
  known.forEach((x, i) => {
    len[i] = 1;
    prev[i] = -1;
    for (let j = 0; j < i; j++) if (known[j].at < x.at && len[j] + 1 > len[i]) [len[i], prev[i]] = [len[j] + 1, j];
    if (bestEnd < 0 || len[i] > len[bestEnd]) bestEnd = i;
  });
  const keep = new Set<number>();
  for (let i = bestEnd; i >= 0; i = prev[i]) keep.add(i);
  const misplaced = known.filter((_, i) => !keep.has(i)).map((x) => x.key);
  return { ok: !missing.length && !misplaced.length && !unknown.length && !duplicates.length, missing, misplaced, unknown, duplicates };
}

export interface BriefingOpts extends StoryOpts {
  /** 'HH:MM', default 08:00 */
  startTime?: string;
  goal?: string;
  safety?: { escapes?: string; rendezvous?: string; turnaround?: string; water?: string };
}

export interface BriefingLines {
  key: string;
  labelHe: string;
  group: BriefingGroup;
  /** one line per leg for the leg sections */
  lines: string[];
}

/** A model briefing: every section of BRIEFING_ORDER with its lines, built from the leg stories. */
export function briefingScript(m: GeneratedMap, route: RoutePlan, opts: BriefingOpts = {}): BriefingLines[] {
  const rs = routeStory(m, route, opts);
  const start = parseClock(opts.startTime ?? '08:00') ?? 480;
  const km = (x: number) => `${(x / 1000).toFixed(1)} ק״מ`;
  const h = Math.floor(rs.minutes / 60);
  const lines = (s: LegStory) => `רגל ${s.index + 1}`;
  const each = (f: (s: LegStory) => string) => rs.legs.map((s) => `${lines(s)}: ${f(s)}`);
  const dangers = (s: LegStory) => {
    const out: string[] = [];
    if (s.trends.some((t) => t.slopeClass === 'steep')) out.push('מדרון תלול');
    if (s.checkpoints.some((c) => c.kind === 'wadi')) out.push('חציית ואדי (לא חוצים כשיש חשש לשיטפון)');
    if (s.checkpoints.some((c) => c.kind === 'road')) out.push('חציית כביש');
    return out.length ? out.join('; ') : 'אין סכנה מיוחדת ברגל';
  };
  const landmarkWps = route.points.map((p) => snapLandmark(m, p, LABEL_SNAP_M)).filter((l) => l !== null);
  const refuge = route.points.length ? refugeFrom(m, route.points[0]) : null;
  const byKey: Record<string, string[]> = {
    goal: [opts.goal ?? `להגיע מ${rs.startLabel} אל ${rs.endLabel} בציר של ${rs.legs.length} רגליים`],
    'start-end': [`מתחילים ב${rs.startLabel} (${route.points.length ? refOf(m, route.points[0]) : ''}), מסיימים ב${rs.endLabel}`],
    totals: [`אורך ${km(rs.length)}, עלייה ${Math.round(rs.climb)} מ׳, זמן הליכה כ-${h}:${String(Math.round(rs.minutes) % 60).padStart(2, '0')} שעות (נייסמית)`],
    clock: [`יציאה ב-${clock(start)}, סיום משוער ב-${clock(start + rs.minutes)}`],
    azimuth: each((s) => `אזימוט מגנטי ${Math.round(s.magAz)}° (${s.dirHe})${s.followHe ? `, לאורך ${s.followHe}` : ''}`),
    'distance-paces': each((s) => `${mHe(s.length)}, כ-${Math.round(s.paces)} צעדים כפולים, כ-${Math.round(s.minutes)} דק׳`),
    relief: each((s) => (s.trends.length ? s.trends.map((t) => trendPhrase(t, s.dirHe)).join(', ') : 'ללא מגמות')),
    checkpoints: each((s) => (s.checkpoints.length ? s.checkpoints.map((c) => `${c.nameHe} אחרי כ-${mHe(c.d)}`).join(', ') : 'אין נקודות אימות קוויות')),
    catching: each((s) => (s.catching ? `${s.catching.nameHe} כ-${mHe(s.catching.past)} אחרי היעד` : s.followHe ? 'הולכים לאורך דרך' : 'אין קו עצירה')),
    dangers: each(dangers),
    escape: opts.safety?.escapes
      ? [opts.safety.escapes]
      : route.points.map((p) => {
          const r = refugeFrom(m, p);
          return `${waypointLabel(m, p)}: ${r.road ? `${featureNameHe(m, r.road.id)} בקו אווירי ${mHe(r.road.d)}` : 'אין כביש על הגיליון'}`;
        }),
    rendezvous: [opts.safety?.rendezvous ?? (landmarkWps.length ? `נקודות חבירה מוצעות: ${landmarkWps.map((l) => l!.label).join(', ')}` : 'קובעים נקודת חבירה לפני היציאה')],
    turnaround: [opts.safety?.turnaround ?? `שעת חזרה שנקבעת מראש; הסיום המתוכנן ב-${clock(start + rs.minutes)}`],
    water: [
      opts.safety?.water ??
        `נושאים מים לכל הציר${refuge?.spring ? `; המעיין הקרוב להתחלה: ${refuge.spring.label}, בקו אווירי ${mHe(refuge.spring.d)}` : ''}`,
    ],
    emergency: [EMERGENCY_HE],
  };
  return BRIEFING_ORDER.map((b) => ({ key: b.key, labelHe: b.labelHe, group: b.group, lines: byKey[b.key] ?? [] }));
}

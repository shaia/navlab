/**
 * Marked trails and nature reserves on the generated maps (chapter 10, the civilian track), and the check of a route
 * against them: how much of each leg lies on a marked trail, on an unmarked way, or cross-country, and which stretches
 * lie inside a nature reserve off every marked trail.
 *
 * MODEL SPECIFICATION
 *   System      A generated map (src/terrain/map.ts), plane geometry in metres (x east, y north, grid north = +y). A
 *               marked trail (שביל מסומן) is a polyline with a colour and a number; a nature reserve is a simple
 *               polygon. A route is a RoutePlan (src/terrain/route.ts) whose legs are straight, follow a way, or
 *               follow a marked trail (a trail id in `follow`).
 *   Dynamics    - What counts as marked: a trail that is marked on the ground and appears on the map [TEY16 4.12.3,
 *                 MAPBACK; addendum 10.1]. Every trail here is drawn on the map by the `trails` layer, so every
 *                 trail here is marked. The colour only tells trails apart (§4); two trails of one colour never
 *                 come within SAME_COLOUR_GAP_M of each other (§4: colours are chosen so that trails of the same
 *                 colour do not meet). The colours are the four local colours red, blue, green and black.
 *               - Building a trail: a list of stops (landmarks or points) joined hop by hop. A hop either follows an
 *                 existing path, dirt track or road (the part of the way between the stops) or is a new footpath: a
 *                 least-cost path with the generator's own search (src/terrain/features.ts, leastCostPath) with the
 *                 slope weight of its footpaths and a reward for joining existing tracks and paths. A trail is
 *                 recorded with its segments (arc length from its start, and the way each follows or null for a
 *                 new footpath). All data below is the course's own invention and names no real trail.
 *               - Nature reserves: fictional polygons; the course's data below says which trails run in them.
 *                 Walking inside a reserve is allowed only on marked trails [REG79 r.10, SPNI-GIS p.23, MAPBACK r.5,
 *                 addendum 10.1]. The model applies this to every route: a stretch inside a reserve that is not on a
 *                 marked trail is forbidden, whether it is a dirt road, an unmarked path or open ground.
 *               - Route check, per leg: the walked path (the straight segment, or the way or trail between the
 *                 projections of the leg's ends, within SNAP_TO_WAY) is cut into intervals of SAMPLE_M metres. An
 *                 interval is on a marked trail when its middle lies within ON_TRAIL_M of one, else on an unmarked
 *                 way (road, track or path of the map) when within ON_WAY_M of one, else cross-country. A trail
 *                 outranks a way that runs with it. Neighbouring intervals of one kind (and one trail or way, one
 *                 reserve) join into a stretch, with its distance along the leg. Times are Naismith (route.ts) at
 *                 the factor given; climb is counted from contours as in the leg table.
 *   Boundary    Paths are clipped to the sheet; a preset without data has no trails and no reserve.
 *   Ignored     Fences and gates, seasons and closures, permits ("בהיתר": [SPNI-GIS p.23]), the width of a trail,
 *               side paths, junction marks (not sourced), real reserve borders. Whether a dirt road is open to
 *               walkers outside a reserve is the lesson's business: the check only says it is not a marked trail.
 *               Outside reserves no source forbids leaving a marked trail, but every official source advises
 *               staying on one [INPA-S, INPA-B, addendum 10.1]; the check reports shares, it does not approve
 *               unmarked sections.
 *   Valid when  Legs within the sheet (≤ 7.5 km); reserve polygons simple.
 *   Failure     A leg planned along a trail or way whose ends are more than SNAP_TO_WAY metres from it is walked
 *   modes       straight and flagged `offWay` (as route.ts does). A trail that meets a reserve's edge exactly may
 *               split a stretch in two; stretches within one interval of a boundary are accurate to SAMPLE_M.
 */

import type { GeneratedMap } from './map';
import type { Pt } from './geo';
import { dist, pathLength } from './geo';
import { leastCostPath, simplify, smooth, type Way } from './features';
import { streamNetwork } from './drainage';
import { landmarkById } from './orientation';
import { pointInPolygon } from './military';
import { formatGridRef } from './gridref';
import { legFacts, pointAtArc, projectOnPolyline, subPolyline, type LegFacts, type LegPlan, type RoutePlan } from './route';

// ---------------------------------------------------------------------------------------------------------------
// constants

/** A position within this distance of a marked trail's line is on the trail, metres (the map's reading accuracy: a click is not finer). */
export const ON_TRAIL_M = 20;
/** A position within this distance of an unmarked way (road, track, path) is on it, metres. */
export const ON_WAY_M = 20;
/** The route check looks at the path in intervals of this length, metres. */
export const SAMPLE_M = 5;
/** Slope weight of a new footpath's least-cost search: the generator's own value for its footpath (features.ts, path-1). */
export const TRAIL_SLOPE_WEIGHT = 6;
/** Two trails of one colour stay at least this far apart, metres [facts §4: colours chosen so that same-coloured trails do not meet]. */
export const SAME_COLOUR_GAP_M = 150;
/** Default share of a route on marked trails for the figure's task, percent (the figure's prop overrides it). */
export const DEFAULT_MIN_TRAIL_PCT = 80;

export type TrailColour = 'red' | 'blue' | 'green' | 'black';

/** The four local trail colours [facts §4]. */
export const TRAIL_COLOURS: readonly TrailColour[] = ['red', 'blue', 'green', 'black'];
export const TRAIL_COLOUR_HE: Record<TrailColour, string> = { red: 'אדום', blue: 'כחול', green: 'ירוק', black: 'שחור' };

// ---------------------------------------------------------------------------------------------------------------
// types

export interface TrailSegment {
  /** arc length from the trail's start, metres */
  from: number;
  to: number;
  /** the id of the existing way this part follows, or null for a new footpath */
  on: string | null;
}

export interface MarkedTrail {
  /** trail-1, trail-2 … (never a way's id) */
  id: string;
  colour: TrailColour;
  /** the trail's number as drawn on the map (fictional) */
  number: string;
  nameHe?: string;
  points: Pt[];
  /** length of the polyline, metres */
  length: number;
  segments: TrailSegment[];
}

export interface NatureReserve {
  id: string;
  /** שמורת טבע …, fictional */
  nameHe: string;
  polygon: Pt[];
}

// ---------------------------------------------------------------------------------------------------------------
// the course's data (fictional)

type Stop = string | Pt;
interface Hop {
  to: Stop;
  /** follow this existing way between the previous stop and this one */
  via?: string;
}
interface TrailData {
  colour: TrailColour;
  number: string;
  nameHe: string;
  start: Stop;
  hops: Hop[];
}
interface PresetTrails {
  seed: string;
  width: number;
  height: number;
  trails: TrailData[];
  reserve?: { nameHe: string; polygon: Pt[] };
}

/**
 * The trails and reserve of each sheet, keyed by terrain seed. Every number is the course's own invention.
 *
 * hills (seed navlab-hills-1):
 *   trail-1 red 1    village-1 → trig along path-1 (an existing footpath, whole).
 *   trail-2 blue 2   a new footpath spring-1 → peak-1 (ראש הצוק) → trig, in the reserve.
 *   trail-3 green 3  a new footpath village-2 → ruin-1, partly beside track-1.
 *   trail-4 black 4  a new footpath village-1 → peak-6 → spring-2.
 *   reserve          שמורת טבע הר כרכום: the north-east block with the trig point, peak-1, the antenna and spring-1;
 *                    road-2 crosses its northern edge, path-1 enters it near spring-1 and trail-2 lies inside it.
 * hills2 (seed navlab-hills-2):
 *   trail-1 red 1    a new footpath village-2 → trig (the north).
 *   trail-2 blue 2   village-1 → trig along path-1 (an existing footpath, whole).
 *   trail-3 green 3  a new footpath spring-1 → ruin-1 → peak-4, in the reserve.
 *   trail-4 black 4  a new footpath trig → peak-7 → peak-1 (the north-east).
 *   reserve          שמורת טבע עין חרוב: the southern block with both springs, the ruin and trail-3.
 * desert (seed navlab-desert-1; trails keep out of the chapter 9 training areas):
 *   trail-1 red 1    village-1 → trig along path-1 (an existing footpath, whole).
 *   trail-2 blue 2   the dirt track track-2 from village-1 to building-1, then a new footpath to peak-1.
 *   trail-3 green 3  a new footpath peak-5 → peak-1.
 *   reserve          שמורת טבע גבעת הסלעים: the north-east block with peak-1 and the antenna; trail-2's upper part and
 *                    trail-3 lie inside it.
 */
const PRESET_TRAILS: PresetTrails[] = [
  {
    seed: 'navlab-hills-1',
    width: 6000,
    height: 4500,
    trails: [
      { colour: 'red', number: '1', nameHe: 'שביל כרכום', start: 'village-1', hops: [{ to: 'trig', via: 'path-1' }] },
      { colour: 'blue', number: '2', nameHe: 'שביל העין', start: 'spring-1', hops: [{ to: 'peak-1' }, { to: 'trig' }] },
      { colour: 'green', number: '3', nameHe: 'שביל החורבה', start: 'village-2', hops: [{ to: 'ruin-1' }] },
      { colour: 'black', number: '4', nameHe: 'שביל המעיין השני', start: 'village-1', hops: [{ to: 'peak-6' }, { to: 'spring-2' }] },
    ],
    reserve: {
      nameHe: 'שמורת טבע הר כרכום',
      polygon: [[4350, 1750], [4700, 1300], [5450, 1250], [5950, 1300], [5950, 3350], [5300, 3400], [4600, 3250], [4300, 2500]],
    },
  },
  {
    seed: 'navlab-hills-2',
    width: 6000,
    height: 4500,
    trails: [
      { colour: 'red', number: '1', nameHe: 'שביל הצפון', start: 'village-2', hops: [{ to: 'trig' }] },
      { colour: 'blue', number: '2', nameHe: 'שביל אשחר', start: 'village-1', hops: [{ to: 'trig', via: 'path-1' }] },
      { colour: 'green', number: '3', nameHe: 'שביל המעיינות', start: 'spring-1', hops: [{ to: 'ruin-1' }, { to: 'peak-4' }] },
      { colour: 'black', number: '4', nameHe: 'שביל הרמה', start: 'trig', hops: [{ to: 'peak-7' }, { to: 'peak-1' }] },
    ],
    reserve: {
      nameHe: 'שמורת טבע עין חרוב',
      polygon: [[2300, 3000], [3100, 2750], [4350, 2850], [4500, 3500], [4200, 4400], [2400, 4400]],
    },
  },
  {
    seed: 'navlab-desert-1',
    width: 6000,
    height: 4500,
    trails: [
      { colour: 'red', number: '1', nameHe: 'שביל הטריג', start: 'village-1', hops: [{ to: 'trig', via: 'path-1' }] },
      { colour: 'blue', number: '2', nameHe: 'שביל הגבעה', start: 'village-1', hops: [{ to: 'building-1', via: 'track-2' }, { to: 'peak-1' }] },
      { colour: 'green', number: '3', nameHe: 'שביל הרמה', start: 'peak-5', hops: [{ to: 'peak-1' }] },
    ],
    reserve: {
      nameHe: 'שמורת טבע גבעת הסלעים',
      polygon: [[4100, 900], [5300, 900], [5600, 1700], [5400, 2400], [4400, 2300], [4000, 1600]],
    },
  },
];

const presetOf = (m: GeneratedMap): PresetTrails | undefined =>
  PRESET_TRAILS.find((d) => d.seed === String(m.spec.terrain.seed) && d.width === m.terrain.width && d.height === m.terrain.height);

// ---------------------------------------------------------------------------------------------------------------
// building the trails

interface Masks {
  wet: Uint8Array;
  onWay: Uint8Array;
}
const maskCache = new WeakMap<GeneratedMap, Masks>();

/** The wadi mask the generator uses and a reward mask of existing tracks and paths (not roads) for new footpaths to join. */
function masks(m: GeneratedMap): Masks {
  const hit = maskCache.get(m);
  if (hit) return hit;
  const t = m.terrain;
  const wet = new Uint8Array(t.nx * t.ny);
  const wadiNodes = Math.max(4, Math.round((m.spec.features?.wadiArea ?? 150_000) / (t.cell * t.cell)));
  for (const s of streamNetwork(t.h, t.rec, t.acc, wadiNodes, t.order)) for (const k of s.nodes) wet[k] = 1;
  const onWay = new Uint8Array(t.nx * t.ny);
  for (const w of m.features.ways) {
    if (w.kind === 'road') continue;
    for (let i = 1; i < w.points.length; i++) {
      const [ax, ay] = w.points[i - 1];
      const [bx, by] = w.points[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (t.cell / 2)));
      for (let k = 0; k <= n; k++) onWay[t.nodeAt(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n)] = 1;
    }
  }
  const out = { wet, onWay };
  maskCache.set(m, out);
  return out;
}

function stopPoint(m: GeneratedMap, s: Stop): Pt {
  if (typeof s !== 'string') return s;
  const l = landmarkById(m, s);
  if (!l) throw new Error(`trails: unknown landmark ${s}`);
  return l.at;
}

function hopPath(m: GeneratedMap, a: Pt, b: Pt, via: string | undefined): Pt[] {
  if (via) {
    const way = m.features.ways.find((w) => w.id === via);
    if (!way) throw new Error(`trails: unknown way ${via}`);
    const pa = projectOnPolyline(way.points, a);
    const pb = projectOnPolyline(way.points, b);
    if (pa.d > 60 || pb.d > 60) throw new Error(`trails: stops are not on ${via}`);
    return subPolyline(way.points, pa.s, pb.s);
  }
  const t = m.terrain;
  const { wet, onWay } = masks(m);
  const nodes = leastCostPath(t, t.nodeAt(a[0], a[1]), t.nodeAt(b[0], b[1]), wet, TRAIL_SLOPE_WEIGHT, onWay);
  return smooth(simplify(nodes.map(t.pointOf), t.cell * 0.6), 2);
}

function buildTrail(m: GeneratedMap, id: string, d: TrailData): MarkedTrail {
  const points: Pt[] = [];
  const segments: TrailSegment[] = [];
  let prev = stopPoint(m, d.start);
  let s0 = 0;
  for (const hop of d.hops) {
    const to = stopPoint(m, hop.to);
    const part = hopPath(m, prev, to, hop.via);
    for (const p of part) if (!points.length || dist(points[points.length - 1], p) > 0.5) points.push(p);
    const len = pathLength(part);
    segments.push({ from: s0, to: s0 + len, on: hop.via ?? null });
    s0 += len;
    prev = to;
  }
  const length = pathLength(points);
  if (segments.length) segments[segments.length - 1].to = length;
  return { id, colour: d.colour, number: d.number, nameHe: d.nameHe, points, length, segments };
}

const trailCache = new WeakMap<GeneratedMap, MarkedTrail[]>();

/** The marked trails of a map (2 to 4 on the presets that have data, none on the others). */
export function markedTrails(m: GeneratedMap): MarkedTrail[] {
  const hit = trailCache.get(m);
  if (hit) return hit;
  const d = presetOf(m);
  const out = d ? d.trails.map((t, i) => buildTrail(m, `trail-${i + 1}`, t)) : [];
  trailCache.set(m, out);
  return out;
}

/** The nature reserves of a map (none or one). */
export function natureReserves(m: GeneratedMap): NatureReserve[] {
  const d = presetOf(m);
  return d?.reserve ? [{ id: 'reserve-1', nameHe: d.reserve.nameHe, polygon: d.reserve.polygon }] : [];
}

export const trailById = (m: GeneratedMap, id: string): MarkedTrail | undefined => markedTrails(m).find((t) => t.id === id);

/** A trail's name in Hebrew: its colour and number, then its name when it has one: "שביל אדום 1 (שביל כרכום)". */
export const trailLabel = (t: MarkedTrail): string => `שביל ${TRAIL_COLOUR_HE[t.colour]} ${t.number}`;
export const trailFullName = (t: MarkedTrail): string => (t.nameHe ? `${trailLabel(t)} (${t.nameHe})` : trailLabel(t));

/** The shortest distance between two polylines, metres (vertex-to-segment both ways: exact for polylines that do not cross). */
export function polylineGap(a: readonly Pt[], b: readonly Pt[]): number {
  let best = Infinity;
  for (const p of a) best = Math.min(best, projectOnPolyline(b, p).d);
  for (const p of b) best = Math.min(best, projectOnPolyline(a, p).d);
  return best;
}

/** Pairs of trails of one colour closer than SAME_COLOUR_GAP_M (should be none). */
export function sameColourMeetings(m: GeneratedMap, gap = SAME_COLOUR_GAP_M): { a: string; b: string; gap: number }[] {
  const ts = markedTrails(m);
  const out: { a: string; b: string; gap: number }[] = [];
  for (let i = 0; i < ts.length; i++) {
    for (let j = i + 1; j < ts.length; j++) {
      if (ts[i].colour !== ts[j].colour) continue;
      const g = polylineGap(ts[i].points, ts[j].points);
      if (g < gap) out.push({ a: ts[i].id, b: ts[j].id, gap: g });
    }
  }
  return out;
}

/** The part of a trail between the points of it nearest to `from` and `to` (reversed when `to` comes first). */
export function trailPath(m: GeneratedMap, trailId: string, from: Pt, to: Pt): Pt[] {
  const t = trailById(m, trailId);
  if (!t) throw new RangeError(`unknown trail ${trailId}`);
  return subPolyline(t.points, projectOnPolyline(t.points, from).s, projectOnPolyline(t.points, to).s);
}

const derivedCache = new WeakMap<GeneratedMap, GeneratedMap>();

/**
 * The same map with each marked trail also listed as a way of kind 'path' under its own id (trail-1 …). Route
 * functions that take a way id in `follow` (legPath, legFacts, sharedWays, nearestWay) then accept a trail id too.
 * Draw with the original map: the derived one would draw the trails as dotted paths.
 */
export function mapWithTrails(m: GeneratedMap): GeneratedMap {
  const hit = derivedCache.get(m);
  if (hit) return hit;
  const trails = markedTrails(m);
  const out: GeneratedMap = trails.length
    ? { ...m, features: { ...m.features, ways: [...m.features.ways, ...trails.map((t): Way => ({ id: t.id, kind: 'path', points: t.points }))] } }
    : m;
  derivedCache.set(m, out);
  return out;
}

/** True when a point lies in a nature reserve of the map: the reserve's id, else null. */
export function reserveAt(m: GeneratedMap, p: Pt): string | null {
  for (const r of natureReserves(m)) if (pointInPolygon(r.polygon, p)) return r.id;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// the route check

export type StretchKind = 'trail' | 'way' | 'open';

/** A stretch of a leg's path of one kind: arc lengths from the leg's start, metres. */
export interface Stretch {
  kind: StretchKind;
  from: number;
  to: number;
  /** the trail's or way's id, for kind 'trail' or 'way' */
  id?: string;
  /** the reserve the stretch lies in, or null */
  reserve: string | null;
  /** inside a reserve and not on a marked trail */
  forbidden: boolean;
}

export interface LegTrailCheck {
  /** 1-based */
  leg: number;
  /** the walked path */
  path: Pt[];
  /** the trail or way the leg follows, when it does */
  follow?: string;
  /** planned along a way or trail but an end is too far from it: walked straight */
  offWay?: boolean;
  length: number;
  climb: number;
  /** Naismith minutes at the factor given */
  minutes: number;
  trailM: number;
  wayM: number;
  openM: number;
  forbiddenM: number;
  /** trailM / length, 0..1 (0 for a leg of no length) */
  trailShare: number;
  stretches: Stretch[];
  forbidden: Stretch[];
}

export interface RouteTrailCheck {
  legs: LegTrailCheck[];
  length: number;
  climb: number;
  minutes: number;
  trailM: number;
  wayM: number;
  openM: number;
  forbiddenM: number;
  trailShare: number;
  /** no forbidden stretch */
  allowed: boolean;
}

interface Classified {
  kind: StretchKind;
  id?: string;
  reserve: string | null;
}

function classify(m: GeneratedMap, trails: readonly MarkedTrail[], p: Pt): Classified {
  const reserve = reserveAt(m, p);
  let best = ON_TRAIL_M;
  let id: string | undefined;
  for (const t of trails) {
    const d = projectOnPolyline(t.points, p).d;
    if (d <= best) [best, id] = [d, t.id];
  }
  if (id) return { kind: 'trail', id, reserve };
  best = ON_WAY_M;
  for (const w of m.features.ways) {
    const d = projectOnPolyline(w.points, p).d;
    if (d <= best) [best, id] = [d, w.id];
  }
  return id ? { kind: 'way', id, reserve } : { kind: 'open', reserve };
}

/** Cut a path into SAMPLE_M intervals, classify each by its middle and join neighbours of one class. */
export function classifyPath(m: GeneratedMap, path: readonly Pt[]): Stretch[] {
  const trails = markedTrails(m);
  const total = pathLength(path);
  const out: Stretch[] = [];
  const n = Math.max(1, Math.ceil(total / SAMPLE_M));
  for (let i = 0; i < n; i++) {
    const s0 = (total * i) / n;
    const s1 = (total * (i + 1)) / n;
    const c = classify(m, trails, pointAtArc(path, (s0 + s1) / 2));
    const last = out[out.length - 1];
    if (last && last.kind === c.kind && last.id === c.id && last.reserve === c.reserve) last.to = s1;
    else out.push({ kind: c.kind, id: c.id, from: s0, to: s1, reserve: c.reserve, forbidden: c.reserve !== null && c.kind !== 'trail' });
  }
  return out;
}

function legCheck(m: GeneratedMap, i: number, f: LegFacts): LegTrailCheck {
  const stretches = f.length > 0 ? classifyPath(m, f.path) : [];
  const sum = (p: (s: Stretch) => boolean) => stretches.filter(p).reduce((a, s) => a + (s.to - s.from), 0);
  const trailM = sum((s) => s.kind === 'trail');
  const wayM = sum((s) => s.kind === 'way');
  const openM = sum((s) => s.kind === 'open');
  return {
    leg: i,
    path: f.path,
    follow: f.follow,
    offWay: f.offWay,
    length: f.length,
    climb: f.climb,
    minutes: f.minutes,
    trailM,
    wayM,
    openM,
    forbiddenM: sum((s) => s.forbidden),
    trailShare: f.length > 0 ? trailM / f.length : 0,
    stretches,
    forbidden: stretches.filter((s) => s.forbidden),
  };
}

/** The walked path and facts of one leg that may follow a way or a marked trail (route.ts legFacts on the map with trails). */
export const legFactsWithTrails = (m: GeneratedMap, leg: LegPlan, factor = 1): LegFacts => legFacts(mapWithTrails(m), leg, factor);

/** Every leg of a route against the marked trails and reserves: shares, stretches and the forbidden ones. */
export function routeTrailCheck(m: GeneratedMap, plan: RoutePlan, factor = 1): RouteTrailCheck {
  const fm = mapWithTrails(m);
  const legs: LegTrailCheck[] = [];
  for (let i = 1; i < plan.points.length; i++) {
    const f = legFacts(fm, { from: plan.points[i - 1], to: plan.points[i], follow: plan.follow?.[i - 1] ?? undefined }, factor);
    legs.push(legCheck(m, i, f));
  }
  const sum = (k: 'length' | 'climb' | 'minutes' | 'trailM' | 'wayM' | 'openM' | 'forbiddenM') => legs.reduce((a, l) => a + l[k], 0);
  const length = sum('length');
  return {
    legs,
    length,
    climb: sum('climb'),
    minutes: sum('minutes'),
    trailM: sum('trailM'),
    wayM: sum('wayM'),
    openM: sum('openM'),
    forbiddenM: sum('forbiddenM'),
    trailShare: length > 0 ? sum('trailM') / length : 0,
    allowed: legs.every((l) => l.forbidden.length === 0),
  };
}

/** No forbidden stretch and at least `minPct` percent of the route on marked trails (the figure's task). */
export function trailRouteOk(c: RouteTrailCheck, minPct = DEFAULT_MIN_TRAIL_PCT): boolean {
  return c.legs.length > 0 && c.allowed && c.trailShare * 100 >= minPct;
}

const r10 = (x: number) => Math.round(x / 10) * 10;

/** The forbidden stretches as Hebrew lines, in route order. */
export function describeTrailCheck(m: GeneratedMap, c: RouteTrailCheck): { text: string; leg: number }[] {
  const names = new Map(natureReserves(m).map((r) => [r.id, r.nameHe]));
  const out: { text: string; leg: number }[] = [];
  for (const l of c.legs) {
    for (const s of l.forbidden) {
      const where = names.get(s.reserve ?? '') ?? 'שמורת טבע';
      const what = s.kind === 'way' ? 'על דרך שאינה שביל מסומן' : 'מחוץ לשביל מסומן';
      const whole = s.from < 1 && s.to > l.length - 1;
      out.push({ leg: l.leg, text: whole ? `רגל ${l.leg} כולה ב${where}, ${what}` : `רגל ${l.leg}: מ-${r10(s.from)} מ׳ עד ${r10(s.to)} מ׳ ב${where}, ${what}` });
    }
  }
  return out;
}

/** A trail's start and end as 4 + 4 grid references (for facts scripts and lessons). */
export const trailRefs = (m: GeneratedMap, t: MarkedTrail): { start: string; end: string } => ({
  start: formatGridRef(m.toGrid(t.points[0]), 4),
  end: formatGridRef(m.toGrid(t.points[t.points.length - 1]), 4),
});

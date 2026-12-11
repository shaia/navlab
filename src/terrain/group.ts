/**
 * A group walking in single file along a path (chapter 10, lesson 10.4, leading a group): how a column stretches, what
 * the leader's pace, a sweep (מאסף) at the rear, waiting at junctions and head counts do to it, and how a walker is
 * separated at a junction. Everything here is a COURSE MODEL for an illustration: it shows the mechanism, it is not a
 * procedure, a rule or a measurement of real groups. The lessons quote only what the Israeli sources say (facts file,
 * Chapter 10 addendum, 10.4); the toggle "pace of the slowest" is the course's illustration, not an Israeli rule (the
 * MoE text says the leader sets the pace and may not be overtaken). No procedure text lives in this module.
 *
 * MODEL SPECIFICATION
 *   System      A path (a polyline on a generated map, e.g. a route's path), n walkers (default DEFAULT_WALKERS) in
 *               single file; walker 0 is the leader; a sweep, when there is one, is one more person behind them (the
 *               group keeps its n walkers). Positions are arc
 *               lengths along the path (the walker at the back starts at 0, the others SPACING_M apart in front).
 *   Dynamics    - Speed: every walker has a comfortable fraction of Naismith's pace, drawn (seeded) as
 *                 1 + SPEED_SD_FRAC × a standard normal, kept within [SPEED_MIN_FRAC, SPEED_MAX_FRAC]; all n are
 *                 drawn whatever the toggles, so switching a toggle does not change anyone's speed. Along the path the
 *                 walker's speed is that fraction × Naismith's: 5 km/h on the flat, plus 10 min per 100 m of climb,
 *                 counted on each ≈10 m step of the 10 m profile (the exact rise of the step, not the contour count of
 *                 route.ts), so uphill is slower for everyone.
 *               - Order: nobody overtakes: a walker never gets closer than SPACING_M to the one in front of them.
 *                 So a slow walker slows all who walk behind them, and a gap opens in front of them.
 *               - Leader's pace: 'own' (the leader walks at their own fraction) or 'slowest' (the leader walks at the
 *                 lowest fraction among the walkers other than the sweep). 'slowest' is the course's illustration.
 *               - Sweep: an extra guide at the rear who knows the route. Their fraction is the highest of the others',
 *                 so they never fall behind the last walker; they walk SPACING_M behind the last walker in the column.
 *                 Nobody is behind the sweep.
 *               - Waiting at junctions: the leader stops at each junction until everyone still on the route has come
 *                 up behind them in the queue (the last of them, the sweep when there is one, is within SPACING_M of
 *                 the one in front), then goes on. Walkers who arrive wait in the queue behind the leader.
 *               - Junctions: the points of the path where another way (road, track or path of the map; not a wadi)
 *                 crosses it, ends on it, or joins or leaves it along a shared stretch of at least SHARED_MIN_M; two
 *                 within JUNCTION_MERGE_M are one. A way is "on" the path within JUNCTION_TOUCH_M of it. The path's
 *                 ends (within JUNCTION_END_M) are not junctions. Each junction lists its other branches and the wrong
 *                 branch: the one that turns least from the direction of the path (the one most like going on).
 *               - Contact: two walkers are in contact when they are at most CONTACT_M apart and the straight line
 *                 between two people of HUMAN_HEIGHT_M (their heads) clears the bare ground (lineOfSight). The
 *                 distance is a course value for the open; trees and bends are ignored.
 *               - Separation (at risk): a walker other than the leader and the sweep who reaches a junction with no
 *                 walker AHEAD of them in contact and nobody waiting there is at risk, unless the sweep (who knows
 *                 the way) is in contact behind them. At risk, they take the wrong branch: they leave the route there
 *                 and walk the branch at their own pace (Naismith along the branch), and from then on they are not a
 *                 guide for anyone: the model does not let others follow them. They do not stop to wait: the MoE advice
 *                 for a walker who is cut off is a lesson matter, not part of the simulation.
 *               - Head counts: at the times k × countEveryMin (default COUNT_EVERY_MIN_DEFAULT, the MoE's "every hour",
 *                 facts 10.4) and on arrival, the count is the number of walkers still on the route. The model counts
 *                 at those moments without simulating the halt itself; a walker only late is counted present.
 *               - The straggler scene: one walker slower than the rest (STRAGGLER_SPEED_FRAC of Naismith's pace, by
 *                 default the last), pace 'own', no sweep, no waiting. The first at-risk walker is reported with: where
 *                 and when they left the route, the last place and moment anyone was in contact with them, and the
 *                 first head count after that, which shows one missing.
 *   Boundary    The run ends when the leader has arrived and the column has closed up behind them at the end of the
 *               path, or after MAX_MIN minutes. A walker on a branch stops at the branch's end.
 *   Ignored     Rest stops and their length, the load of a pack, the terrain's surface, a person getting tired, people
 *               who stop to look or to tie a lace, a gap that someone closes by running, voices and whistles, phones,
 *               dusk, and a real person's attention. A real column's gaps are lumpier than this.
 *   Valid when  Paths up to the sheet's size, 2 to about 30 walkers.
 *   Failure     A path with no junction can have no separation. Fewer than 2 walkers, a slow walker outside the group,
 *   modes       or a speeds list of the wrong length throws a RangeError.
 */

import type { GeneratedMap } from './map';
import { angleDiff, azimuth, dist, pathLength, type Pt } from './geo';
import { lineOfSight } from './relief';
import { rng, seedOf } from './noise';
import {
  NAISMITH_KMH,
  NAISMITH_MIN_PER_100M_CLIMB,
  linearFeatures,
  pathProfile,
  pointAtArc,
  projectOnPolyline,
  subPolyline,
  type LinearKind,
} from './route';

// ---------------------------------------------------------------------------------------------------------------
// constants (COURSE MODEL)

export const DEFAULT_WALKERS = 8;
/** Spread of the walkers' comfortable speeds, as a fraction of Naismith's pace. */
export const SPEED_SD_FRAC = 0.15;
export const SPEED_MIN_FRAC = 0.6;
export const SPEED_MAX_FRAC = 1.4;
/** The slow walker of the straggler scene, as a fraction of Naismith's pace. */
export const STRAGGLER_SPEED_FRAC = 0.5;
/** Distance kept between walkers in the column, metres. */
export const SPACING_M = 3;
/** Two walkers within this distance, with a clear line, see each other, metres. */
export const CONTACT_M = 100;
/** Eye and head height of a walker for the sight line, metres. */
export const HUMAN_HEIGHT_M = 1.7;
/** Head counts every this many minutes by default (the MoE's "every hour": facts 10.4). */
export const COUNT_EVERY_MIN_DEFAULT = 60;
/** Simulation step, minutes. */
export const DT_MIN = 0.1;
/** A run longer than this stops, minutes. */
export const MAX_MIN = 600;
/** A way within this distance of the path touches it, metres. */
export const JUNCTION_TOUCH_M = 15;
/** A way that stays touching the path this long runs along it: it joins and leaves, metres. */
export const SHARED_MIN_M = 60;
/** Junctions closer than this along the path are one, metres. */
export const JUNCTION_MERGE_M = 30;
/** No junction this close to either end of the path, metres. */
export const JUNCTION_END_M = 40;
/** The length of a branch kept for drawing and walking, metres. */
export const BRANCH_LEN_M = 2000;
/** A branch shorter than this is not a branch, metres. */
export const BRANCH_MIN_M = 40;
/** How far along a branch its direction is read, metres. */
const BRANCH_DIR_M = 40;
/** The path is read for the direction at a junction over this distance each side, metres. */
const PATH_DIR_M = 15;

// ---------------------------------------------------------------------------------------------------------------
// junctions

export interface Junction {
  /** distance along the path, metres */
  s: number;
  at: Pt;
  /** the way that makes the junction (its id) and its kind */
  feature: string;
  kind: LinearKind;
  /** the other ways out, each a polyline starting at the junction */
  branches: Pt[][];
  /** the branch a walker with nobody in sight takes: the one that turns least from the path */
  wrong: Pt[];
}

/** The junctions of a path, in order along it. */
export function groupJunctions(m: GeneratedMap, path: readonly Pt[]): Junction[] {
  const L = pathLength(path);
  if (L <= 2 * JUNCTION_END_M) return [];
  const n = Math.max(2, Math.ceil(L / 10));
  const arcs = Array.from({ length: n + 1 }, (_, k) => (L * k) / n);
  const pts = arcs.map((s) => pointAtArc(path, s));
  const raw: Junction[] = [];
  for (const f of linearFeatures(m)) {
    if (f.kind === 'wadi') continue;
    const near = pts.map((p) => projectOnPolyline(f.points, p).d <= JUNCTION_TOUCH_M);
    for (let a = 0; a <= n; a++) {
      if (!near[a]) continue;
      let b = a;
      while (b + 1 <= n && near[b + 1]) b++;
      const len = arcs[b] - arcs[a];
      const cands = len < SHARED_MIN_M ? [(arcs[a] + arcs[b]) / 2] : [arcs[a], arcs[b]];
      for (const s of cands) {
        if (s < JUNCTION_END_M || s > L - JUNCTION_END_M) continue;
        const at = pointAtArc(path, s);
        const proj = projectOnPolyline(f.points, at);
        const branches: Pt[][] = [];
        for (const dir of [1, -1]) {
          const end = dir > 0 ? proj.s + BRANCH_LEN_M : Math.max(0, proj.s - BRANCH_LEN_M);
          const poly = subPolyline(f.points, proj.s, end);
          if (pathLength(poly) < BRANCH_MIN_M) continue;
          // a branch that stays on the path for its first stretch is the path itself
          const probe = pointAtArc(poly, Math.min(BRANCH_DIR_M + JUNCTION_TOUCH_M, pathLength(poly)));
          if (len >= SHARED_MIN_M && projectOnPolyline(path, probe).d <= JUNCTION_TOUCH_M + 5) continue;
          branches.push(poly);
        }
        if (branches.length) raw.push({ s, at, feature: f.id, kind: f.kind, branches, wrong: branches[0] });
      }
      a = b;
    }
  }
  raw.sort((x, y) => x.s - y.s);
  const merged: Junction[] = [];
  for (const j of raw) {
    const last = merged[merged.length - 1];
    if (last && j.s - last.s < JUNCTION_MERGE_M) last.branches.push(...j.branches);
    else merged.push({ ...j, branches: [...j.branches] });
  }
  for (const j of merged) {
    const pathAz = azimuth(pointAtArc(path, j.s - PATH_DIR_M), pointAtArc(path, j.s + PATH_DIR_M));
    let best = Infinity;
    for (const br of j.branches) {
      const az = azimuth(br[0], pointAtArc(br, Math.min(BRANCH_DIR_M, pathLength(br))));
      const turn = angleDiff(az, pathAz);
      if (turn < best) {
        best = turn;
        j.wrong = br;
      }
    }
  }
  return merged;
}

// ---------------------------------------------------------------------------------------------------------------
// the walk

export type LeaderPace = 'own' | 'slowest';

export interface GroupOpts {
  walkers?: number;
  seed?: number | string;
  pace?: LeaderPace;
  sweep?: boolean;
  waitAtJunctions?: boolean;
  countEveryMin?: number;
  /** each walker's fraction of Naismith's pace, instead of the seeded draw */
  speeds?: readonly number[];
  /** one slow walker: their index (default the last who is not the sweep) and fraction (STRAGGLER_SPEED_FRAC) */
  slow?: { index?: number; frac?: number };
}

export type Role = 'leader' | 'sweep' | 'walker';

export interface WalkerInfo {
  index: number;
  role: Role;
  /** the walker's fraction of Naismith's pace, as drawn (the sweep's is that of the fastest) */
  speedFrac: number;
}

export interface Frame {
  /** minutes since the start */
  t: number;
  /** distance along the path; for a walker off the route, where they left it */
  arcs: number[];
  at: Pt[];
  /** the walker has left the route at a junction */
  strayed: boolean[];
  /** the leader is waiting at a junction */
  waiting: boolean;
}

export interface AtRisk {
  walker: number;
  junction: number;
  /** minutes since the start, and where */
  t: number;
  s: number;
  at: Pt;
  /** the distance to the nearest walker on the route ahead of them, metres (Infinity: none) */
  nearestAhead: number;
}

export interface HeadCount {
  t: number;
  present: number;
  expected: number;
  /** the walkers not on the route */
  missing: number[];
  kind: 'scheduled' | 'arrival';
}

export interface StrayReport {
  walker: number;
  junction: number;
  /** where and when they left the route */
  at: Pt;
  s: number;
  t: number;
  /** the last place and minute anyone was in contact with them, and who */
  lastSeen: { t: number; at: Pt; by: number | null };
  /** the first head count after they left that shows them missing, or null when none comes before the run ends */
  revealed: { t: number; kind: 'scheduled' | 'arrival'; minutesAfter: number; metresFromJunction: number } | null;
}

export interface GroupRun {
  path: Pt[];
  length: number;
  junctions: Junction[];
  opts: Required<Pick<GroupOpts, 'walkers' | 'pace' | 'sweep' | 'waitAtJunctions' | 'countEveryMin'>>;
  walkers: WalkerInfo[];
  frames: Frame[];
  atRisk: AtRisk[];
  counts: HeadCount[];
  /** the first walker to leave the route, or null */
  stray: StrayReport | null;
  /** minutes when the column had closed up at the end; null: the run hit MAX_MIN */
  finishedAt: number | null;
}

/** Naismith's time of each step of a path: minutes for step k, and the step's length. */
function stepModel(m: GeneratedMap, path: readonly Pt[]): { ds: number; speed: number[] } {
  const prof = pathProfile(m, path);
  const n = prof.d.length - 1;
  const ds = prof.d[n] / n;
  const speed: number[] = [];
  for (let k = 0; k < n; k++) {
    const rise = Math.max(0, prof.z[k + 1] - prof.z[k]);
    const minutes = (ds / 1000 / NAISMITH_KMH) * 60 + (rise / 100) * NAISMITH_MIN_PER_100M_CLIMB;
    speed.push(ds / minutes);
  }
  return { ds, speed };
}

const speedAt = (sm: { ds: number; speed: number[] }, s: number): number => sm.speed[Math.max(0, Math.min(sm.speed.length - 1, Math.floor(s / sm.ds)))];

function gauss(r: () => number): number {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** Do two people at a and b see each other: close enough, with a clear line? */
export function inContact(m: GeneratedMap, a: Pt, b: Pt): boolean {
  if (dist(a, b) > CONTACT_M) return false;
  return lineOfSight(m.terrain, a, b, { eyeHeight: HUMAN_HEIGHT_M, targetHeight: HUMAN_HEIGHT_M }).visible;
}

/** Run a group along a path. Deterministic in the options. */
export function simulateGroup(m: GeneratedMap, path: readonly Pt[], opts: GroupOpts = {}): GroupRun {
  // `walkers` counts the group (the leader included); a sweep is one more person, added behind the last walker, so
  // switching the sweep on never removes a walker from the group
  const nGroup = opts.walkers ?? DEFAULT_WALKERS;
  if (!Number.isInteger(nGroup) || nGroup < 2) throw new RangeError('a group needs at least 2 walkers');
  const pace = opts.pace ?? 'own';
  const sweep = !!opts.sweep;
  const n = nGroup + (sweep ? 1 : 0);
  const wait = !!opts.waitAtJunctions;
  const countEvery = opts.countEveryMin ?? COUNT_EVERY_MIN_DEFAULT;
  const sweepIdx = sweep ? n - 1 : -1;
  if (opts.speeds && opts.speeds.length !== nGroup) throw new RangeError('speeds needs one fraction per walker');

  const r = rng(seedOf(opts.seed ?? 1));
  const drawn = Array.from({ length: nGroup }, () => Math.max(SPEED_MIN_FRAC, Math.min(SPEED_MAX_FRAC, 1 + SPEED_SD_FRAC * gauss(r))));
  const frac = opts.speeds ? [...opts.speeds] : drawn;
  if (opts.slow) {
    const idx = opts.slow.index ?? nGroup - 1;
    if (idx < 0 || idx >= nGroup) throw new RangeError('the slow walker must be one of the group');
    frac[idx] = opts.slow.frac ?? STRAGGLER_SPEED_FRAC;
  }
  const participants = [...frac];
  if (sweep) frac.push(Math.max(...participants));
  const mult = frac.map((f, i) => (i === 0 && pace === 'slowest' ? Math.min(...participants) : f));
  const walkers: WalkerInfo[] = frac.map((f, i) => ({ index: i, role: i === 0 ? 'leader' : i === sweepIdx ? 'sweep' : 'walker', speedFrac: f }));

  const L = pathLength(path);
  const sm = stepModel(m, path);
  const junctions = groupJunctions(m, path);
  const arcs = Array.from({ length: n }, (_, i) => 0 - i * SPACING_M);
  const strayed: boolean[] = Array(n).fill(false);
  const branchOf: ({ poly: Pt[]; len: number; sm: { ds: number; speed: number[] }; s: number } | null)[] = Array(n).fill(null);
  const posOf = (i: number): Pt => {
    const b = branchOf[i];
    return b ? pointAtArc(b.poly, b.s) : pointAtArc(path, Math.max(0, arcs[i]));
  };
  const released: boolean[] = junctions.map(() => false);
  const frames: Frame[] = [];
  const atRisk: AtRisk[] = [];
  const push = (t: number, waiting: boolean) =>
    frames.push({ t, arcs: [...arcs], at: Array.from({ length: n }, (_, i) => posOf(i)), strayed: [...strayed], waiting });
  push(0, false);

  let finishedAt: number | null = null;
  for (let step = 1; step * DT_MIN <= MAX_MIN; step++) {
    const t = step * DT_MIN;
    const prev = [...arcs];
    const prevPos = Array.from({ length: n }, (_, i) => posOf(i));
    const order = Array.from({ length: n }, (_, i) => i).filter((i) => !strayed[i]);
    let waiting = false;
    let frontArc: number | null = null;
    for (const i of order) {
      let want = Math.min(L, prev[i] + speedAt(sm, Math.max(0, prev[i])) * mult[i] * DT_MIN);
      if (i === 0) {
        if (wait) {
          const k = junctions.findIndex((j, idx) => !released[idx] && j.s >= prev[0] - 1e-9 && j.s < L);
          if (k >= 0 && want >= junctions[k].s) {
            const lastArc = Math.min(...order.map((o) => prev[o]));
            if (lastArc >= junctions[k].s - (order.length - 1) * SPACING_M - 1e-6) released[k] = true;
            else {
              want = junctions[k].s;
              waiting = true;
            }
          }
        }
      } else {
        want = Math.min(want, (frontArc ?? 0) - SPACING_M);
      }
      arcs[i] = Math.max(prev[i], want);
      frontArc = arcs[i];
    }
    // at a junction with nobody to follow: leave the route
    for (const i of order) {
      if (i === 0 || i === sweepIdx) continue;
      for (let k = 0; k < junctions.length; k++) {
        const J = junctions[k];
        if (!(prev[i] < J.s && arcs[i] >= J.s)) continue;
        const here = J.at;
        let nearest = Infinity;
        let sees = false;
        for (const j of order) {
          if (j === i || strayed[j]) continue;
          const ahead = j < i;
          const d = dist(prevPos[j], here);
          if (ahead) nearest = Math.min(nearest, d);
          if ((ahead || j === sweepIdx) && inContact(m, here, prevPos[j])) sees = true;
        }
        if (sees) continue;
        const poly = J.wrong;
        strayed[i] = true;
        const f = (J.s - prev[i]) / Math.max(1e-9, arcs[i] - prev[i]);
        atRisk.push({ walker: i, junction: k, t: t - DT_MIN + DT_MIN * f, s: J.s, at: J.at, nearestAhead: nearest });
        arcs[i] = J.s;
        branchOf[i] = { poly, len: pathLength(poly), sm: stepModel(m, poly), s: 0 };
        break;
      }
    }
    // those on a branch walk it
    for (let i = 0; i < n; i++) {
      const b = branchOf[i];
      if (!b) continue;
      b.s = Math.min(b.len, b.s + speedAt(b.sm, b.s) * mult[i] * DT_MIN);
    }
    const on = Array.from({ length: n }, (_, i) => i).filter((i) => !strayed[i]);
    push(t, waiting);
    if (arcs[0] >= L && Math.min(...on.map((i) => arcs[i])) >= L - (on.length - 1) * SPACING_M - 1e-6) {
      finishedAt = t;
      break;
    }
  }

  const endT = frames[frames.length - 1].t;
  const counts: HeadCount[] = [];
  if (countEvery > 0) {
    for (let c = countEvery; c < endT - 1e-9; c += countEvery) counts.push(countOf(frames, nGroup, c, 'scheduled'));
  }
  if (finishedAt !== null) counts.push(countOf(frames, nGroup, finishedAt, 'arrival'));

  const run: GroupRun = {
    path: [...path],
    length: L,
    junctions,
    opts: { walkers: nGroup, pace, sweep, waitAtJunctions: wait, countEveryMin: countEvery },
    walkers,
    frames,
    atRisk,
    counts,
    stray: null,
    finishedAt,
  };
  run.stray = strayReport(m, run);
  return run;
}

function countOf(frames: readonly Frame[], n: number, t: number, kind: HeadCount['kind']): HeadCount {
  const f = frames[Math.min(frames.length - 1, Math.max(0, Math.round(t / DT_MIN)))];
  // the count is of the group: a sweep (an extra person behind it, never at risk) is not counted
  const missing = f.strayed.slice(0, n).map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
  return { t: f.t, present: n - missing.length, expected: n, missing, kind };
}

/** The head count at any minute (not only the scheduled ones): the walkers on the route at that time. */
export function headCount(run: GroupRun, t: number): HeadCount {
  return countOf(run.frames, run.opts.walkers, t, 'scheduled');
}

function strayReport(m: GeneratedMap, run: GroupRun): StrayReport | null {
  const first = run.atRisk[0];
  if (!first) return null;
  const w = first.walker;
  const fLoss = Math.min(run.frames.length - 1, Math.max(0, Math.ceil(first.t / DT_MIN)));
  const seenBy = (f: Frame): number | null => {
    let best: number | null = null;
    let bestD = Infinity;
    for (let j = 0; j < f.at.length; j++) {
      if (j === w || f.strayed[j]) continue;
      const d = dist(f.at[j], f.at[w]);
      if (d < bestD && inContact(m, f.at[j], f.at[w])) {
        best = j;
        bestD = d;
      }
    }
    return best;
  };
  let last = -1;
  let lastBy: number | null = null;
  for (let f = 0; f <= fLoss; f++) {
    const by = seenBy(run.frames[f]);
    if (by !== null) {
      last = f;
      lastBy = by;
    }
  }
  for (let f = fLoss + 1; f < run.frames.length; f++) {
    const by = seenBy(run.frames[f]);
    if (by === null) break;
    last = f;
    lastBy = by;
  }
  const seen = last >= 0 ? run.frames[last] : run.frames[0];
  const reveal = run.counts.find((c) => c.t > first.t + 1e-9 && c.missing.includes(w));
  let revealed: StrayReport['revealed'] = null;
  if (reveal) {
    const f = run.frames[Math.min(run.frames.length - 1, Math.round(reveal.t / DT_MIN))];
    revealed = { t: reveal.t, kind: reveal.kind, minutesAfter: reveal.t - first.t, metresFromJunction: dist(f.at[w], first.at) };
  }
  return { walker: w, junction: first.junction, at: first.at, s: first.s, t: first.t, lastSeen: { t: seen.t, at: seen.at[w], by: lastBy }, revealed };
}

// ---------------------------------------------------------------------------------------------------------------
// reading a run

/** The walkers on the route at a frame, in order from the front. */
const onRoute = (f: Frame): number[] => f.strayed.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0);

/** Length of the column at a frame: from the leader to the last walker on the route, metres. */
export function columnLength(f: Frame): number {
  const on = onRoute(f);
  return on.length ? f.arcs[on[0]] - f.arcs[on[on.length - 1]] : 0;
}

/** The gaps between neighbours on the route at a frame, front to back, metres. */
export function gaps(f: Frame): number[] {
  const on = onRoute(f);
  return on.slice(1).map((w, k) => f.arcs[on[k]] - f.arcs[w]);
}

export interface RunStats {
  maxColumnM: number;
  /** the minute of the longest column */
  maxColumnAt: number;
  maxGapM: number;
  meanColumnM: number;
  atRisk: number;
  minutes: number;
}

export function runStats(run: GroupRun): RunStats {
  let maxCol = 0;
  let maxAt = 0;
  let maxGap = 0;
  let sum = 0;
  for (const f of run.frames) {
    const c = columnLength(f);
    sum += c;
    if (c > maxCol) {
      maxCol = c;
      maxAt = f.t;
    }
    for (const g of gaps(f)) maxGap = Math.max(maxGap, g);
  }
  return {
    maxColumnM: maxCol,
    maxColumnAt: maxAt,
    maxGapM: maxGap,
    meanColumnM: sum / run.frames.length,
    atRisk: run.atRisk.length,
    minutes: run.frames[run.frames.length - 1].t,
  };
}

/** The frame at minute t (the nearest). */
export const frameAt = (run: GroupRun, t: number): Frame => run.frames[Math.min(run.frames.length - 1, Math.max(0, Math.round(t / DT_MIN)))];

/** The straggler scene: one slow walker, 'own' pace, no sweep, no waiting. Other options as simulateGroup. */
export function stragglerScene(m: GeneratedMap, path: readonly Pt[], opts: GroupOpts = {}): GroupRun {
  return simulateGroup(m, path, { ...opts, pace: 'own', sweep: false, waitAtJunctions: false, slow: opts.slow ?? {} });
}

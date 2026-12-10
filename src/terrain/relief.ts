/**
 * Relief analysis on a Terrain height grid: slope calculations, topographic cross-sections (profiles),
 * contour crossings, line-of-sight and dead-ground detection, downhill flow paths, and drainage basins.
 *
 * MODEL SPECIFICATION
 *   System      A Terrain (src/terrain/heightmap.ts) with bilinear elevation `at(x, y)` and D8 receivers `rec`.
 *   Dynamics    - Slope between two points: vertical rise |Δh| over horizontal run d, reported as percent
 *                 (|Δh| / d) · 100 or angle atan(|Δh| / d) in degrees.
 *               - Profile along segment A → B: sampled uniformly at spacing `step` (metres) plus exact endpoints.
 *               - Line of sight from observer at A (elevation z_A + eyeHeight) to target at B (z_B + targetHeight):
 *                 straight Euclidean ray in (d, z) plane. An interior point blocks sight when z(d) > z_ray(d) + eps.
 *                 Dead ground along A → B: every sample whose elevation angle (z - z_eye)/d falls below the running
 *                 maximum elevation angle of preceding samples.
 *               - Downhill flow from p: starts at p, then follows the D8 receiver chain `rec` until an edge node.
 *               - Drainage basins: each node inherits the outlet edge node of its D8 chain; main watershed divides
 *                 separate nodes draining to distinct major outlets (grouped by sheet edge or large outlet catchment).
 *   Boundary    Segment endpoints are clamped to the map by `t.at`. Flow paths terminate at the map boundary.
 *   Ignored     Earth curvature and atmospheric refraction (negligible over 1–6 km: ~0.07 m at 1 km, ~2.8 m at 6 km),
 *               trees/buildings height on sightlines (taught explicitly in lesson 2.4 as a field caveat).
 *   Valid when  run > 0 for slopes and profiles; step ≤ t.cell for accurate peak/ridge capture on sightlines.
 *   Failure     Sampling step larger than a narrow ridge crest can miss a narrow obstruction; default step = 10 m
 *   modes       (≤ half a 25 m cell) prevents this on all course presets.
 */

import { dist, type Pt } from './geo';
import type { Terrain } from './heightmap';

/** Steepness as a percentage: rise / run × 100. */
export const slopePercent = (dh: number, run: number): number => (run > 0 ? (Math.abs(dh) / run) * 100 : 0);

/** Steepness in degrees: atan(|dh| / run). */
export const slopeDeg = (dh: number, run: number): number => (run > 0 ? (Math.atan(Math.abs(dh) / run) * 180) / Math.PI : 0);

/** Convert slope percentage to degrees. */
export const percentToDeg = (pct: number): number => (Math.atan(pct / 100) * 180) / Math.PI;

/** Convert slope degrees to percentage. */
export const degToPercent = (deg: number): number => Math.tan((deg * Math.PI) / 180) * 100;

export interface ProfileSample {
  /** horizontal distance from A, metres */
  d: number;
  x: number;
  y: number;
  /** terrain elevation, metres */
  z: number;
}

/** Sample terrain elevations along the straight segment from a to b. */
export function sampleProfile(t: Terrain, a: Pt, b: Pt, step = 10): ProfileSample[] {
  const len = dist(a, b);
  if (len <= 0) return [{ d: 0, x: a[0], y: a[1], z: t.at(a[0], a[1]) }];
  const n = Math.max(2, Math.ceil(len / step));
  const out: ProfileSample[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const x = a[0] + (b[0] - a[0]) * f;
    const y = a[1] + (b[1] - a[1]) * f;
    out.push({ d: len * f, x, y, z: t.at(x, y) });
  }
  return out;
}

export interface ContourCrossing {
  d: number;
  x: number;
  y: number;
  level: number;
  index: boolean;
}

/** Find where the straight segment a → b crosses contour multiples of `interval`. */
export function contourCrossings(t: Terrain, a: Pt, b: Pt, interval = 10, indexEvery = 10, step = 8): ContourCrossing[] {
  const samples = sampleProfile(t, a, b, step);
  const out: ContourCrossing[] = [];
  for (let i = 1; i < samples.length; i++) {
    const p0 = samples[i - 1];
    const p1 = samples[i];
    if (p0.z === p1.z) continue;
    const lo = Math.min(p0.z, p1.z);
    const hi = Math.max(p0.z, p1.z);
    const kMin = Math.ceil(lo / interval);
    const kMax = Math.floor(hi / interval);
    const ascending = p1.z > p0.z;
    const ks: number[] = [];
    for (let k = kMin; k <= kMax; k++) ks.push(k);
    if (!ascending) ks.reverse();
    for (const k of ks) {
      const level = k * interval;
      const frac = (level - p0.z) / (p1.z - p0.z);
      if (frac < 0 || frac > 1) continue;
      // avoid duplicating a crossing right on a sample boundary
      const d = p0.d + (p1.d - p0.d) * frac;
      if (out.length && Math.abs(out[out.length - 1].d - d) < 1e-4 && out[out.length - 1].level === level) continue;
      out.push({
        d,
        x: p0.x + (p1.x - p0.x) * frac,
        y: p0.y + (p1.y - p0.y) * frac,
        level,
        index: Math.abs(k) % indexEvery === 0,
      });
    }
  }
  return out;
}

export interface LosSample extends ProfileSample {
  /** height of the straight sightline from observer at A to target at B */
  rayZ: number;
  /** true when this ground point is visible from the observer at A */
  visibleFromA: boolean;
}

export interface LosResult {
  visible: boolean;
  distance: number;
  observerZ: number;
  targetZ: number;
  /** highest obstruction above the A → B sightline, or null if clear */
  blocker: { d: number; x: number; y: number; z: number; rayZ: number; excess: number } | null;
  samples: LosSample[];
  /** contiguous distance intervals [d0, d1] hidden from observer at A */
  deadSegments: [number, number][];
}

export interface LosOptions {
  /** observer eye height above ground at A, metres (default 0: pure map-profile sightline) */
  eyeHeight?: number;
  /** target height above ground at B, metres (default 0) */
  targetHeight?: number;
  /** sampling spacing, metres (default 10) */
  step?: number;
  /** vertical clearance tolerance, metres (default 0.5) */
  eps?: number;
}

/** Line-of-sight and dead-ground analysis along segment A → B. */
export function lineOfSight(t: Terrain, a: Pt, b: Pt, opts: LosOptions = {}): LosResult {
  const eyeHeight = opts.eyeHeight ?? 0;
  const targetHeight = opts.targetHeight ?? 0;
  const step = opts.step ?? 10;
  const eps = opts.eps ?? 0.5;
  const raw = sampleProfile(t, a, b, step);
  const len = raw[raw.length - 1].d;
  const observerZ = raw[0].z + eyeHeight;
  const targetZ = raw[raw.length - 1].z + targetHeight;

  let maxAngle = -Infinity;
  let blocker: LosResult['blocker'] = null;
  const samples: LosSample[] = [];
  const deadSegments: [number, number][] = [];
  let deadStart: number | null = null;

  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    const f = len > 0 ? s.d / len : 0;
    const rayZ = observerZ + (targetZ - observerZ) * f;

    // visibility of ground sample s from observer at A
    let visibleFromA = true;
    if (i > 0 && s.d > 0) {
      const ang = (s.z - observerZ) / s.d;
      if (ang + eps / s.d < maxAngle) {
        visibleFromA = false;
      } else if (ang > maxAngle) {
        maxAngle = ang;
      }
    }

    // obstruction of the specific ray A → B (strictly interior points)
    if (i > 0 && i < raw.length - 1) {
      const excess = s.z - rayZ;
      if (excess > eps && (!blocker || excess > blocker.excess)) {
        blocker = { d: s.d, x: s.x, y: s.y, z: s.z, rayZ, excess };
      }
    }

    samples.push({ ...s, rayZ, visibleFromA });

    if (!visibleFromA) {
      if (deadStart === null) deadStart = i > 0 ? raw[i - 1].d : s.d;
    } else if (deadStart !== null) {
      deadSegments.push([deadStart, s.d]);
      deadStart = null;
    }
  }
  if (deadStart !== null) deadSegments.push([deadStart, len]);

  return {
    visible: blocker === null,
    distance: len,
    observerZ,
    targetZ,
    blocker,
    samples,
    deadSegments,
  };
}

export type SheetEdge = 'north' | 'south' | 'east' | 'west';

export interface FlowTrace {
  points: Pt[];
  exitEdge: SheetEdge;
  end: Pt;
  startZ: number;
  endZ: number;
  drop: number;
}

function edgeOfNode(k: number, nx: number, ny: number): SheetEdge {
  const i = k % nx;
  const j = (k - i) / nx;
  if (j === 0) return 'south';
  if (j === ny - 1) return 'north';
  if (i === 0) return 'west';
  return 'east';
}

/** Trace where a raindrop at p flows downhill along the terrain's D8 drainage network to the sheet edge. */
export function traceFlow(t: Terrain, p: Pt, maxSteps = 800): FlowTrace {
  const { nx, ny, rec } = t;
  const startNode = t.nodeAt(p[0], p[1]);
  const points: Pt[] = [[p[0], p[1]]];
  let cur = startNode;
  const seen = new Set<number>([cur]);
  for (let s = 0; s < maxSteps; s++) {
    const next = rec[cur];
    if (next < 0 || seen.has(next)) break;
    seen.add(next);
    cur = next;
    points.push(t.pointOf(cur));
  }
  const end = points[points.length - 1];
  const startZ = t.at(p[0], p[1]);
  const endZ = t.at(end[0], end[1]);
  return {
    points,
    exitEdge: edgeOfNode(cur, nx, ny),
    end,
    startZ,
    endZ,
    drop: Math.max(0, startZ - endZ),
  };
}

export interface DrainageBasinInfo {
  /** per-node exit edge code: 0 = north, 1 = east, 2 = south, 3 = west */
  edgeCode: Uint8Array;
  /** per-node major outlet node index */
  outlet: Int32Array;
  /** watershed divide line segments between different exit-edge basins, as [Pt, Pt] pairs */
  divides: [Pt, Pt][];
  /** share (0..1) of sheet draining to each edge */
  edgeShares: Record<SheetEdge, number>;
}

const EDGE_INDEX: Record<SheetEdge, number> = { north: 0, east: 1, south: 2, west: 3 };

/** Compute which sheet edge each node drains to and extract the watershed divide segments between them. */
export function drainageBasins(t: Terrain): DrainageBasinInfo {
  const { nx, ny, rec, cell } = t;
  const n = nx * ny;
  const outlet = new Int32Array(n).fill(-1);
  const edgeCode = new Uint8Array(n);
  const counts = [0, 0, 0, 0];

  const resolve = (k: number): number => {
    if (outlet[k] >= 0) return outlet[k];
    const path: number[] = [k];
    let cur = k;
    while (rec[cur] >= 0 && outlet[cur] < 0) {
      cur = rec[cur];
      path.push(cur);
      if (path.length > n) break;
    }
    const out = outlet[cur] >= 0 ? outlet[cur] : cur;
    for (const node of path) outlet[node] = out;
    return out;
  };

  for (let k = 0; k < n; k++) {
    const out = resolve(k);
    const e = EDGE_INDEX[edgeOfNode(out, nx, ny)];
    edgeCode[k] = e;
    counts[e]++;
  }

  // Extract boundary segments between adjacent grid cells draining to different edges.
  // Each segment sits halfway between the two nodes, perpendicular to the link between them.
  const divides: [Pt, Pt][] = [];
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const k = i + j * nx;
      const c = edgeCode[k];
      if (edgeCode[k + 1] !== c) {
        const xm = (i + 0.5) * cell;
        divides.push([
          [xm, (j - 0.5) * cell],
          [xm, (j + 0.5) * cell],
        ]);
      }
      if (edgeCode[k + nx] !== c) {
        const ym = (j + 0.5) * cell;
        divides.push([
          [(i - 0.5) * cell, ym],
          [(i + 0.5) * cell, ym],
        ]);
      }
    }
  }

  return {
    edgeCode,
    outlet,
    divides,
    edgeShares: {
      north: counts[0] / n,
      east: counts[1] / n,
      south: counts[2] / n,
      west: counts[3] / n,
    },
  };
}

/** Classify a mostly monotonic slope segment from A to B as convex, concave, or uniform. */
export function classifySlope(samples: ProfileSample[]): 'convex' | 'concave' | 'uniform' {
  if (samples.length < 5) return 'uniform';
  const z0 = samples[0].z;
  const z1 = samples[samples.length - 1].z;
  const totalDrop = Math.abs(z1 - z0);
  if (totalDrop < 10) return 'uniform';
  const len = samples[samples.length - 1].d;
  // average signed deviation from the straight chord connecting endpoints:
  // positive means ground bows ABOVE the chord (convex); negative means BELOW (concave).
  let sum = 0;
  let count = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const chord = z0 + (z1 - z0) * (samples[i].d / len);
    sum += samples[i].z - chord;
    count++;
  }
  const avgDev = sum / (count || 1);
  if (avgDev > totalDrop * 0.06) return 'convex';
  if (avgDev < -totalDrop * 0.06) return 'concave';
  return 'uniform';
}

/**
 * Synthetic textbook landforms as GeneratedMap objects, for teaching relief concepts in 3D and 2D side-by-side
 * (lessons 2.1–2.4): hill, ridge with saddle, spur alongside wadi, cliff, closed depression, convex slope,
 * concave slope, and uniform slope.
 *
 * MODEL SPECIFICATION
 *   System      A 1000 × 1000 m square patch sampled at cell = 10 m (101 × 101 nodes), contour interval 10 m,
 *               index contour every 100 m (400 m, 500 m), matching the course's Israeli 1:50,000 convention.
 *   Dynamics    Analytic height functions z(x, y) in metres, chosen so each landform's signature contour pattern
 *               is unmistakable: concentric rings (hill / depression with inward hachures), figure-eight around
 *               two summits (ridge & saddle), uphill-pointing V next to downhill-pointing V (wadi & spur),
 *               packed contours along an escarpment (cliff), and widening vs narrowing spacing (convex / concave).
 *   Boundary    Open analytical surfaces; no artificial depression breaching is applied so `depression` keeps its
 *               closed hollow with inward-ticked contours.
 *   Ignored     Real roads, villages, and vegetation (the purpose is isolated relief reading before moving to
 *               full generated sheets `ridges` and `desert`).
 *   Valid when  Used strictly for conceptual demos and comparisons; every realistic map exercise uses `PRESETS`.
 */

import { accumulation, byHeightDesc, flowReceivers } from './drainage';
import { terrainContours, type Contour } from './contours';
import type { Terrain } from './heightmap';
import type { GeneratedMap } from './map';
import type { Pt } from './geo';

export type LandformId =
  | 'hill'
  | 'ridge-saddle'
  | 'spur-wadi'
  | 'cliff'
  | 'depression'
  | 'convex'
  | 'concave'
  | 'uniform';

export const LANDFORM_LABEL: Record<LandformId, string> = {
  hill: 'גבעה (כיפה)',
  'ridge-saddle': 'רכס ואוכף',
  'spur-wadi': 'שלוחה וואדי',
  cliff: 'מצוק',
  depression: 'שקע',
  convex: 'מדרון קמור',
  concave: 'מדרון קעור',
  uniform: 'מדרון אחיד',
};

export const isLandform = (s: string): s is LandformId => s in LANDFORM_LABEL;

const W = 1000;
const H = 1000;
const CELL = 10;

const gauss = (x: number, y: number, cx: number, cy: number, sx: number, sy = sx) =>
  Math.exp(-(((x - cx) * (x - cx)) / (2 * sx * sx) + ((y - cy) * (y - cy)) / (2 * sy * sy)));

function heightFn(id: LandformId): (x: number, y: number) => number {
  switch (id) {
    case 'hill':
      return (x, y) => 365 + 162 * gauss(x, y, 500, 500, 230, 200);

    case 'ridge-saddle':
      return (x, y) =>
        355 +
        182 * gauss(x, y, 300, 500, 175, 220) +
        162 * gauss(x, y, 710, 500, 170, 215) +
        48 * gauss(x, y, 505, 500, 170, 115);

    case 'spur-wadi':
      // Main slope descends from north (y = 1000, high) to south (y = 0, low).
      // West side (x = 300): protruding SPUR — contours bulge south (downhill).
      // East side (x = 700): incised WADI — contours bend north (uphill).
      return (x, y) => {
        const base = 360 + 0.175 * y;
        const midBand = Math.exp(-((y - 520) * (y - 520)) / (2 * 270 * 270));
        const spur = 46 * Math.exp(-((x - 300) * (x - 300)) / (2 * 105 * 105)) * midBand;
        const wadi = -48 * Math.exp(-((x - 700) * (x - 700)) / (2 * 95 * 95)) * midBand;
        return base + spur + wadi;
      };

    case 'cliff':
      // Plateau in the west/north (~520 m) dropping over a sharp escarpment to a low bench (~365 m) in the east.
      return (x, y) => {
        const ridgeX = 500 + 70 * Math.sin(((y - 500) / 500) * 1.4);
        const drop = 1 / (1 + Math.exp((x - ridgeX) / 28));
        return 362 + 158 * drop + 8 * Math.sin((y / 1000) * Math.PI);
      };

    case 'depression':
      // Elevated plateau (~475 m) with a closed central depression dipping to ~384 m.
      return (x, y) => 476 - 92 * gauss(x, y, 500, 500, 190, 175) - 0.012 * Math.hypot(x - 500, y - 500);

    case 'convex':
      // Descends west → east: gentle near top (x = 120), steeper near bottom (x = 880).
      return (x, _y) => {
        const u = Math.max(0, Math.min(1, (x - 80) / 840));
        return 535 - 180 * Math.pow(u, 2.2);
      };

    case 'concave':
      // Descends west → east: steep near top (x = 120), gentle near bottom (x = 880).
      return (x, _y) => {
        const u = Math.max(0, Math.min(1, (x - 80) / 840));
        return 535 - 180 * (1 - Math.pow(1 - u, 2.3));
      };

    case 'uniform':
      // Constant slope descending west → east: evenly spaced parallel contours.
      return (x, _y) => {
        const u = Math.max(0, Math.min(1, (x - 80) / 840));
        return 535 - 180 * u;
      };
  }
}

const cache = new Map<LandformId, GeneratedMap>();

export function buildLandformMap(id: LandformId): GeneratedMap {
  const hit = cache.get(id);
  if (hit) return hit;

  const fn = heightFn(id);
  const nx = W / CELL + 1;
  const ny = H / CELL + 1;
  const h = new Float32Array(nx * ny);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const z = fn(i * CELL, j * CELL);
      h[i + j * nx] = z;
      if (z < min) min = z;
      if (z > max) max = z;
    }
  }
  const rec = flowReceivers(h, nx, ny);
  const order = byHeightDesc(h);
  const acc = accumulation(h, rec, order);

  const at = (x: number, y: number) => {
    const fx = Math.min(Math.max(x / CELL, 0), nx - 1.000001);
    const fy = Math.min(Math.max(y / CELL, 0), ny - 1.000001);
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = fx - i;
    const v = fy - j;
    const k = i + j * nx;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v;
  };
  const slopeAt = (x: number, y: number) => {
    const dzx = (at(x + CELL, y) - at(x - CELL, y)) / (2 * CELL);
    const dzy = (at(x, y + CELL) - at(x, y - CELL)) / (2 * CELL);
    return Math.hypot(dzx, dzy);
  };
  const nodeAt = (x: number, y: number) => {
    const i = Math.min(nx - 1, Math.max(0, Math.round(x / CELL)));
    const j = Math.min(ny - 1, Math.max(0, Math.round(y / CELL)));
    return i + j * nx;
  };
  const pointOf = (k: number): [number, number] => [(k % nx) * CELL, Math.floor(k / nx) * CELL];

  const terrain: Terrain = {
    spec: {
      seed: `landform:${id}`,
      width: W,
      height: H,
      cell: CELL,
      base: Math.floor(min),
      relief: Math.ceil(max - min),
      wavelength: 500,
      ridge: 0,
      warp: 0,
      tilt: 0,
      tiltToward: 0,
      erosion: 0,
      erodibility: 0,
      terrace: 0,
    },
    nx,
    ny,
    cell: CELL,
    width: W,
    height: H,
    h,
    min,
    max,
    rec,
    acc,
    order,
    at,
    slopeAt,
    nodeAt,
    pointOf,
  };

  const contours: Contour[] = terrainContours(terrain, 10, 10);
  if (id === 'depression') {
    // Mark closed contours that enclose lower ground as depression contours (drawn with inward hachures).
    for (const c of contours) {
      if (!c.closed || c.points.length < 6) continue;
      let cx = 0;
      let cy = 0;
      for (const p of c.points) {
        cx += p[0];
        cy += p[1];
      }
      cx /= c.points.length;
      cy /= c.points.length;
      if (at(cx, cy) < c.level - 1) c.depression = true;
    }
  }

  const points: GeneratedMap['features']['points'] = [];
  if (id === 'hill') {
    points.push({ id: 'p1', kind: 'peak', at: [500, 500], z: Math.round(at(500, 500)) });
  } else if (id === 'ridge-saddle') {
    points.push({ id: 'p1', kind: 'peak', at: [300, 500], z: Math.round(at(300, 500)) });
    points.push({ id: 'p2', kind: 'peak', at: [710, 500], z: Math.round(at(710, 500)) });
  }

  const wadis: GeneratedMap['features']['wadis'] = [];
  if (id === 'spur-wadi') {
    const pts: Pt[] = [];
    for (let y = 860; y >= 140; y -= 30) pts.push([700, y]);
    wadis.push({ points: pts, order: 2 });
  }

  const emptyMask = new Uint8Array(nx * ny);
  const origin = { e: 200_000, n: 600_000 };
  const map: GeneratedMap = {
    spec: { terrain: terrain.spec, interval: 10, indexEvery: 10, origin, scale: 50_000 },
    terrain,
    contours,
    features: { wadis, points, villages: [], ways: [], wood: emptyMask, orchard: emptyMask },
    interval: 10,
    indexEvery: 10,
    origin,
    scale: 50_000,
    toGrid: (p) => ({ e: origin.e + p[0], n: origin.n + p[1] }),
    fromGrid: (e, n) => [e - origin.e, n - origin.n],
  };
  cache.set(id, map);
  return map;
}

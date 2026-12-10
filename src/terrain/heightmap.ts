/**
 * The terrain of a generated map: a height grid in metres, made from seeded noise and carved by its own drainage.
 *
 * MODEL SPECIFICATION
 *   System      A rectangle `width` × `height` metres (x east, y north, origin at the south-west corner), sampled
 *               on a grid with node spacing `cell` metres. Height in metres above sea level.
 *   Dynamics    1. Shape: domain-warped fBm (rolling hills) mixed with ridged noise (sharp crests), at a main
 *               wavelength `wavelength` metres, plus a regional tilt (`tilt` metres of fall across the map, toward
 *               `tiltToward`), scaled to `relief` metres above `base`.
 *               2. Terraces (optional): heights are pulled toward multiples of `terrace` metres, which makes
 *               steps (benches and cliffs), as in the limestone and chalk slopes of the Judean desert.
 *               3. Valleys: `erosion` steps of stream-power erosion (src/terrain/erosion.ts) drain the noise's closed
 *               basins and cut branching wadis; the heights are then stretched back to their range before erosion.
 *               Before erosion, closed basins are breached (src/terrain/drainage.ts) and the cuts widened; after it,
 *               a final breach removes the hollows erosion left.
 *   Boundary    Water leaves at the map edge. All valleys descend to the edge (the final breach guarantees it).
 *   Ignored     Geology, sediment, vegetation, buildings, lakes (every basin is breached).
 *   Valid when  cell ≤ wavelength / 8 (otherwise the hills are aliased) and the grid is at least 16 × 16.
 *   Failure     A large `erodibility` cuts the main wadis to base level in a few steps and leaves steps in their
 *   modes       profiles; too few steps leave closed basins, which the final fill turns into flat floors.
 */

import { fbm, gradientNoise, ridged, seedOf } from './noise';
import { accumulation, breachDepressions, byHeightDesc, flowReceivers } from './drainage';
import { erode } from './erosion';

export interface TerrainSpec {
  seed: number | string;
  /** metres east–west */
  width: number;
  /** metres south–north */
  height: number;
  /** node spacing, metres */
  cell?: number;
  /** lowest height before relief, metres */
  base?: number;
  /** height range of the noise, metres */
  relief?: number;
  /** main hill wavelength, metres */
  wavelength?: number;
  /** 0 = rounded hills, 1 = sharp ridges */
  ridge?: number;
  /** domain warp strength, in wavelengths */
  warp?: number;
  /** fall across the map, metres */
  tilt?: number;
  /** direction the land falls toward, degrees clockwise from north (270 = west, toward the sea) */
  tiltToward?: number;
  /** erosion steps (src/terrain/erosion.ts); 0 keeps the raw noise */
  erosion?: number;
  /** erodibility per step: larger cuts deeper valleys */
  erodibility?: number;
  /** terrace step, metres (0 = none) */
  terrace?: number;
}

export type FullSpec = Required<Omit<TerrainSpec, 'seed'>> & { seed: number | string };

export const DEFAULTS: Omit<FullSpec, 'seed' | 'width' | 'height'> = {
  cell: 25,
  base: 300,
  relief: 320,
  wavelength: 2200,
  ridge: 0.35,
  warp: 0.35,
  tilt: 120,
  tiltToward: 270,
  erosion: 12,
  erodibility: 0.004,
  terrace: 0,
};

export interface Terrain {
  spec: FullSpec;
  nx: number;
  ny: number;
  cell: number;
  /** metres; (nx − 1)·cell */
  width: number;
  height: number;
  /** heights after carving and filling, row-major from the south-west corner */
  h: Float32Array;
  min: number;
  max: number;
  /** D8 receiver of each node (−1: drains off the map) */
  rec: Int32Array;
  /** catchment of each node, in nodes */
  acc: Float32Array;
  /** nodes sorted highest first */
  order: Int32Array;
  /** height at a point, bilinear, clamped to the map */
  at: (x: number, y: number) => number;
  /** slope (rise over run) at a point, from central differences of `at` over one cell */
  slopeAt: (x: number, y: number) => number;
  /** the node nearest to a point */
  nodeAt: (x: number, y: number) => number;
  /** the point of a node */
  pointOf: (k: number) => [number, number];
}

/** Box blur in place, `passes` times, radius 1 (3 × 3). */
function blur(a: Float32Array, nx: number, ny: number, passes: number) {
  const tmp = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let s = 0;
        let c = 0;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = j + dj;
          if (jj < 0 || jj >= ny) continue;
          for (let di = -1; di <= 1; di++) {
            const ii = i + di;
            if (ii < 0 || ii >= nx) continue;
            s += a[ii + jj * nx];
            c++;
          }
        }
        tmp[i + j * nx] = s / c;
      }
    }
    a.set(tmp);
  }
}

export function makeTerrain(input: TerrainSpec): Terrain {
  const spec: FullSpec = { ...DEFAULTS, ...input } as FullSpec;
  const { cell, width, height, wavelength, relief, base, ridge, warp, tilt, tiltToward, erosion, erodibility, terrace } = spec;
  const nx = Math.round(width / cell) + 1;
  const ny = Math.round(height / cell) + 1;
  const seed = seedOf(spec.seed);
  const nA = gradientNoise(seed);
  const nB = gradientNoise(seed ^ 0x9e3779b9);
  const nW = gradientNoise(seed ^ 0x85ebca6b);
  const nV = gradientNoise(seed ^ 0xc2b2ae35);

  // 1. shape, in [0, 1] before scaling
  const raw = new Float32Array(nx * ny);
  const ta = (tiltToward * Math.PI) / 180;
  const tx = Math.sin(ta);
  const ty = Math.cos(ta);
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const u = (i * cell) / wavelength;
      const v = (j * cell) / wavelength;
      const wu = u + warp * fbm(nW, u * 0.5, v * 0.5, 3);
      const wv = v + warp * fbm(nV, u * 0.5 + 31.7, v * 0.5 - 12.4, 3);
      const hills = 0.5 + 0.5 * fbm(nA, wu, wv, 5);
      const crests = ridged(nB, wu * 0.8, wv * 0.8, 4);
      const s = (1 - ridge) * hills + ridge * crests;
      raw[i + j * nx] = s;
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
  }
  const h = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = i + j * nx;
      const s = (raw[k] - lo) / (hi - lo || 1);
      // tilt: the land falls by `tilt` metres toward tiltToward, measured from the map centre
      const along = ((i * cell - width / 2) * tx + (j * cell - height / 2) * ty) / Math.max(width, height);
      let z = base + relief * s - tilt * along;
      if (terrace > 0) {
        // a smooth staircase: flat treads, steep risers
        const q = z / terrace;
        const f = q - Math.floor(q);
        const stepped = Math.floor(q) + (f < 0.75 ? f * 0.25 : 0.1875 + (f - 0.75) * 3.25);
        z = stepped * terrace;
      }
      h[k] = z;
    }
  }

  // 2. valleys: stream-power erosion drains the noise's closed basins and cuts branching wadis; the result is
  // stretched back to the height range it started with, so `relief` keeps its meaning
  // closed basins of the noise are breached first: each drains through a cut in its rim. A breach is one node
  // wide; blurring the cut widens it into a valley before erosion shapes it
  const breached = breachDepressions(h, nx, ny, 0.02);
  const cut = new Float32Array(h.length);
  for (let k = 0; k < cut.length; k++) cut[k] = h[k] - breached[k];
  blur(cut, nx, ny, 2);
  let surface: Float32Array<ArrayBufferLike> = new Float32Array(h.length);
  for (let k = 0; k < cut.length; k++) surface[k] = h[k] - cut[k] * 1.6;
  if (erosion > 0) {
    let lo0 = Infinity;
    let hi0 = -Infinity;
    for (const z of h) {
      if (z < lo0) lo0 = z;
      if (z > hi0) hi0 = z;
    }
    surface = erode(surface, nx, ny, cell, { steps: erosion, k: erodibility, m: 0.5, diffuse: 0.08 });
    let lo1 = Infinity;
    let hi1 = -Infinity;
    for (const z of surface) {
      if (z < lo1) lo1 = z;
      if (z > hi1) hi1 = z;
    }
    const sc = (hi0 - lo0) / (hi1 - lo1 || 1);
    for (let k = 0; k < surface.length; k++) surface[k] = lo0 + (surface[k] - lo1) * sc;
  }

  // 3. final fill: every valley drains to the edge
  // a final breach: erosion and diffusion leave small hollows, and every valley must drain to the edge
  const hf = breachDepressions(surface, nx, ny, 0.005);
  const rec = flowReceivers(hf, nx, ny);
  const order = byHeightDesc(hf);
  const acc = accumulation(hf, rec, order);
  let min = Infinity;
  let max = -Infinity;
  for (let k = 0; k < hf.length; k++) {
    if (hf[k] < min) min = hf[k];
    if (hf[k] > max) max = hf[k];
  }

  const W = (nx - 1) * cell;
  const H = (ny - 1) * cell;
  const at = (x: number, y: number) => {
    const fx = Math.min(Math.max(x / cell, 0), nx - 1.000001);
    const fy = Math.min(Math.max(y / cell, 0), ny - 1.000001);
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = fx - i;
    const v = fy - j;
    const k = i + j * nx;
    return (hf[k] * (1 - u) + hf[k + 1] * u) * (1 - v) + (hf[k + nx] * (1 - u) + hf[k + nx + 1] * u) * v;
  };
  const slopeAt = (x: number, y: number) => {
    const dzx = (at(x + cell, y) - at(x - cell, y)) / (2 * cell);
    const dzy = (at(x, y + cell) - at(x, y - cell)) / (2 * cell);
    return Math.hypot(dzx, dzy);
  };
  const nodeAt = (x: number, y: number) => {
    const i = Math.min(nx - 1, Math.max(0, Math.round(x / cell)));
    const j = Math.min(ny - 1, Math.max(0, Math.round(y / cell)));
    return i + j * nx;
  };
  const pointOf = (k: number): [number, number] => [(k % nx) * cell, Math.floor(k / nx) * cell];

  return { spec, nx, ny, cell, width: W, height: H, h: hf, min, max, rec, acc, order, at, slopeAt, nodeAt, pointOf };
}

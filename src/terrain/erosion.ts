/**
 * Fluvial erosion by the stream-power law, solved implicitly along the drainage tree (Braun & Willett 2013,
 * "Fastscape"), with mild hillslope diffusion. A few dozen steps turn noise into a drained landscape: branching
 * valleys, spurs between them, and no closed basins, which is what a map of Israeli hill country looks like.
 *
 * MODEL SPECIFICATION
 *   System      A height grid h (metres), node spacing `cell` metres. Edge nodes are base level: they never change.
 *   Dynamics    Each step: route water (fill depressions with epsilon, D8 receivers, accumulation); then lower every
 *               node toward its receiver by the implicit stream-power update with n = 1,
 *                   h_k ← (h_k + F·h_r) / (1 + F),   F = k·A^m / L,
 *               where A is the catchment area (m²), L the distance to the receiver (m), visited from the outlets up
 *               so h_r is already updated. A node below its receiver (the floor of a closed basin) is left as it is:
 *               basins drain as their outlets are cut down. Then hillslope diffusion: a fraction `diffuse` of the
 *               difference to the mean of the 4 neighbours.
 *   Boundary    Edges fixed (water leaves the map there).
 *   Ignored     Sediment transport and deposition, uplift, rock strength, climate, time units (k absorbs them).
 *   Valid when  k·A^m/L stays below about 5 for the largest catchment, or the big valleys cut to base level in one
 *               step and the map looks terraced.
 *   Failure     Too many steps flatten everything toward the edge heights; too few leave closed basins (then the
 *   modes       final fill makes them flat floors).
 */

import { accumulation, byHeightDesc, fillDepressions, flowReceivers } from './drainage';

export interface ErosionOptions {
  steps: number;
  /** erodibility × time step, per step */
  k: number;
  /** area exponent */
  m: number;
  /** hillslope diffusion per step, 0..0.25 */
  diffuse: number;
}

export function erode(h: Float32Array, nx: number, ny: number, cell: number, o: ErosionOptions): Float32Array {
  let cur = new Float32Array(h);
  const next = new Float32Array(cur.length);
  const area = cell * cell;
  for (let s = 0; s < o.steps; s++) {
    const f = fillDepressions(cur, nx, ny, 1e-3);
    const rec = flowReceivers(f, nx, ny);
    const order = byHeightDesc(f);
    const acc = accumulation(f, rec, order);
    next.set(cur);
    // from the outlets up: the reverse of highest-first
    for (let q = order.length - 1; q >= 0; q--) {
      const k = order[q];
      const r = rec[k];
      if (r < 0) continue;
      const di = (k % nx) - (r % nx);
      const dj = Math.floor(k / nx) - Math.floor(r / nx);
      const L = cell * Math.hypot(di, dj);
      const F = (o.k * Math.pow(acc[k] * area, o.m)) / L;
      if (cur[k] > next[r]) next[k] = (cur[k] + F * next[r]) / (1 + F);
    }
    // hillslope diffusion, interior only
    if (o.diffuse > 0) {
      for (let j = 1; j < ny - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = i + j * nx;
          const mean = (next[k - 1] + next[k + 1] + next[k - nx] + next[k + nx]) / 4;
          cur[k] = next[k] + o.diffuse * (mean - next[k]);
        }
      }
      for (let i = 0; i < nx; i++) {
        cur[i] = next[i];
        cur[i + (ny - 1) * nx] = next[i + (ny - 1) * nx];
      }
      for (let j = 0; j < ny; j++) {
        cur[j * nx] = next[j * nx];
        cur[nx - 1 + j * nx] = next[nx - 1 + j * nx];
      }
    } else cur = new Float32Array(next);
  }
  return cur;
}

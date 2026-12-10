/**
 * Contour lines of a terrain: every `interval` metres, with every `indexEvery`-th line an index contour (drawn
 * thicker and labelled). Marching squares over the height grid (src/sims/core/contour.ts), so each line is
 * exact to the bilinear surface between grid nodes.
 */

import { contourLines } from '~/sims/core/contour';
import type { Terrain } from './heightmap';
import type { Pt } from './geo';

export interface Contour {
  /** height of the line, metres */
  level: number;
  /** an index contour (thick, labelled) */
  index: boolean;
  points: Pt[];
  closed: boolean;
  /** true for a closed depression contour (drawn with inward hachure ticks) */
  depression?: boolean;
}

export function terrainContours(t: Terrain, interval: number, indexEvery = 5): Contour[] {
  const lines = contourLines((x, y) => t.at(x, y), { xmin: 0, xmax: t.width, ymin: 0, ymax: t.height }, {
    nx: t.nx - 1,
    ny: t.ny - 1,
    step: interval,
    offset: 0,
    maxLevelsPerCell: 40,
  });
  return lines.map((l) => {
    const level = Math.round(l.k * interval);
    return { level, index: Math.round(level / interval) % indexEvery === 0, points: l.points as Pt[], closed: l.closed };
  });
}

/**
 * Where to write the height on an index contour: points spaced at least `spacing` metres apart along the line,
 * away from the map edge, with the direction of the line there (radians, map space) so the label can follow it.
 */
export function labelSpots(c: Contour, spacing: number, margin: number, box: { width: number; height: number }) {
  const out: { at: Pt; angle: number }[] = [];
  let run = spacing * 0.5;
  for (let i = 1; i < c.points.length; i++) {
    const a = c.points[i - 1];
    const b = c.points[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    run += d;
    if (run < spacing) continue;
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (m[0] < margin || m[1] < margin || m[0] > box.width - margin || m[1] > box.height - margin) continue;
    out.push({ at: m, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) });
    run = 0;
  }
  return out;
}

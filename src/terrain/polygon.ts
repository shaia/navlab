/**
 * Plane polygons on the generated maps: the nature reserves of src/terrain/trails.ts.
 *
 * MODEL SPECIFICATION
 *   System      Plane geometry in metres (x east, y north); a polygon is a list of vertices, closed implicitly.
 *   Dynamics    Point in polygon by the even-odd rule; a polygon is simple when no two non-adjacent edges cross.
 *   Boundary    A point exactly on an edge may count as inside or outside.
 *   Ignored     Holes and multi-part polygons.
 *   Valid when  At least three vertices.
 *   Failure     Collinear overlapping edges are not reported as crossing (segCross returns null for parallel segments).
 *   modes
 */

import type { Pt } from './geo';
import { segCross } from './route';

/** Is p inside the polygon (even-odd rule)? */
export function pointInPolygon(poly: readonly Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when no two edges of the polygon cross (a simple polygon). */
export function isSimplePolygon(poly: readonly Pt[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n]) !== null) return false;
    }
  }
  return true;
}

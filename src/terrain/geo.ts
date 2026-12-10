/**
 * Plane geometry of a map sheet: distances, azimuths, back azimuths, degrees and mils, and the map scale.
 *
 * Conventions (the course's, stated in lesson 1.5):
 *   - Map coordinates are metres, x east and y north. Grid north is +y.
 *   - An azimuth is the angle from north, clockwise, in [0, 360) degrees or [0, 6400) mils.
 *   - The back azimuth is the azimuth ± 180° (± 3200 mils).
 */

export type Pt = readonly [number, number];

export const MILS_PER_CIRCLE = 6400;

export const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Total length of a polyline, metres. */
export function pathLength(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

/** Normalise an angle to [0, 360). */
export const norm360 = (deg: number) => ((deg % 360) + 360) % 360;

/** Grid azimuth from a to b, degrees clockwise from grid north, in [0, 360). */
export function azimuth(a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return norm360((Math.atan2(dx, dy) * 180) / Math.PI);
}

export const backAzimuth = (deg: number) => norm360(deg + 180);

/** The point at `distance` metres from p in the direction `deg`. */
export function travel(p: Pt, deg: number, distance: number): [number, number] {
  const r = (deg * Math.PI) / 180;
  return [p[0] + distance * Math.sin(r), p[1] + distance * Math.cos(r)];
}

/** The smallest difference between two directions, degrees in [0, 180]. */
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(norm360(a) - norm360(b));
  return d > 180 ? 360 - d : d;
}

export const degToMils = (deg: number) => (deg * MILS_PER_CIRCLE) / 360;
export const milsToDeg = (mils: number) => (mils * 360) / MILS_PER_CIRCLE;

/** Metres on the ground for one centimetre on a map of scale 1:denominator. */
export const metresPerCm = (denominator: number) => denominator / 100;

/** Centimetres on the map for a ground distance in metres. */
export const mapCm = (metres: number, denominator: number) => (metres * 100) / denominator;

/** Ground metres for a map distance in centimetres. */
export const groundMetres = (cm: number, denominator: number) => (cm * denominator) / 100;

/** The eight Hebrew compass points of an azimuth (צפון, צפון-מזרח, …). */
export function compassPointHe(deg: number): string {
  const names = ['צפון', 'צפון-מזרח', 'מזרח', 'דרום-מזרח', 'דרום', 'דרום-מערב', 'מערב', 'צפון-מערב'];
  return names[Math.round(norm360(deg) / 45) % 8];
}

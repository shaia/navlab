/**
 * Grid references (נ"צ): writing a point's grid coordinates at a given precision, and reading what a learner typed.
 *
 * The convention is the course's (lesson 1.4), set here and nowhere else:
 *   - easting (מזרח) first, then northing (צפון), separated by a slash: "203450/614720";
 *   - a reference of k digits per axis keeps the leading k digits of the 6-digit metre coordinate, so it
 *     names a square of 10^(6−k) metres: 3 digits per axis = 1 km square, 4 = 100 m, 5 = 10 m, 6 = 1 m;
 *   - a reference is truncated, never rounded: it names the square's south-west corner, the point lies inside it.
 * The map's grid labels are whole kilometres, the first 3 digits of each coordinate.
 */

export interface GridCoord {
  e: number;
  n: number;
}

/** The square side, metres, of a reference with `digits` digits per axis. */
export const precisionMetres = (digits: number) => 10 ** (6 - digits);

/** Truncate one coordinate (metres) to `digits` leading digits of its 6-digit form. */
export function truncDigits(metres: number, digits: number): string {
  const s = String(Math.floor(metres)).padStart(6, '0');
  return s.slice(0, digits);
}

/** "2034/6147" for digits = 4. */
export function formatGridRef(c: GridCoord, digits = 4): string {
  return `${truncDigits(c.e, digits)}/${truncDigits(c.n, digits)}`;
}

/** The south-west corner and centre of the square a reference names. */
export function squareOf(ref: { e: string; n: string }): { sw: GridCoord; centre: GridCoord; size: number } | null {
  if (ref.e.length !== ref.n.length || ref.e.length < 3 || ref.e.length > 6) return null;
  const size = precisionMetres(ref.e.length);
  const e = Number(ref.e) * size;
  const n = Number(ref.n) * size;
  if (!Number.isFinite(e) || !Number.isFinite(n)) return null;
  return { sw: { e, n }, centre: { e: e + size / 2, n: n + size / 2 }, size };
}

export type ParsedRef = { e: string; n: string } | { error: string };

/**
 * Read a reference as learners type it: "2034/6147", "2034 6147", "2034,6147", or the digits run together
 * ("20346147", split in half). Hebrew or Latin punctuation, spaces anywhere.
 */
export function parseGridRef(input: string): ParsedRef {
  const s = input.trim().replace(/[‎‏⁦-⁩]/g, '');
  if (s === '') return { error: 'כתבו נ״צ.' };
  const parts = s.split(/[\s/\\,;|.-]+/).filter(Boolean);
  let e: string;
  let n: string;
  if (parts.length === 2) [e, n] = parts;
  else if (parts.length === 1 && /^\d+$/.test(parts[0]) && parts[0].length % 2 === 0) {
    e = parts[0].slice(0, parts[0].length / 2);
    n = parts[0].slice(parts[0].length / 2);
  } else return { error: 'כתבו שני מספרים: מזרח ואחריו צפון, למשל 2034/6147.' };
  if (!/^\d+$/.test(e) || !/^\d+$/.test(n)) return { error: 'נ״צ כולל ספרות בלבד.' };
  if (e.length !== n.length) return { error: 'למזרח ולצפון צריך אותו מספר ספרות.' };
  if (e.length < 3 || e.length > 6) return { error: 'נ״צ צריך 3 עד 6 ספרות בכל ציר.' };
  return { e, n };
}

/** Does the reference name the square that contains the point? Exact at the reference's own precision. */
export function refContains(ref: { e: string; n: string }, p: GridCoord): boolean {
  const sq = squareOf(ref);
  if (!sq) return false;
  return p.e >= sq.sw.e && p.e < sq.sw.e + sq.size && p.n >= sq.sw.n && p.n < sq.sw.n + sq.size;
}

/**
 * A first-person view of a generated map from a point: what a navigator standing there sees, for chapter 4
 * (orientation). Drawn with a 2D canvas, so it needs no WebGL and renders the same in every browser.
 *
 * MODEL SPECIFICATION
 *   System      The terrain of a generated map (src/terrain/heightmap.ts) seen by a pinhole eye `eye` metres above
 *               the ground at `at`, turned to the grid azimuth `heading`, horizontal field of view `fov`, no tilt.
 *               Land cover from the map's features: woods (+6 m), orchards (+3 m), buildings (+7 m), roads and
 *               tracks (colour only).
 *   Dynamics    Ray marching per screen column: the ray of a column leaves the eye at the column's azimuth and
 *               steps outward (step grows with distance, 0.8 %); a ground sample at horizontal distance d and
 *               height z projects to the row horizonY − f·(z − z_eye) / (d·cos(rel)), and fills the column from
 *               the row of the last nearer sample upward (a y-buffer), so nearer ground hides farther ground.
 *               Colour: land cover × hill shading (sun from the north-west, 45° up) mixed toward the sky by
 *               aerial perspective, 1 − exp(−3.912·d / V) for meteorological visibility V (2 % contrast at V).
 *               Night: the land is dark and only the skyline, lit windows and the antenna's red light show.
 *   Boundary    A ray stops at the map edge; the land beyond the sheet is drawn as a flat band of distant haze.
 *   Ignored     Earth curvature and refraction (under 3 m at 6 km), shadows, individual trees, moonlight.
 *   Valid when  The eye is on the sheet. Rows are exact for the pinhole model; the image is rendered at a
 *               reduced resolution (≤ 420 columns) and scaled.
 *   Failure     Nearer than 4 m nothing is drawn (the ground under the observer's feet fills the bottom rows).
 *   modes
 */

import type { GeneratedMap } from '~/terrain/map';
import { norm360, type Pt } from '~/terrain/geo';

export interface PanoView {
  at: Pt;
  /** eye height above the ground, metres */
  eye: number;
  /** grid azimuth of the view's centre, degrees */
  heading: number;
  /** horizontal field of view, degrees */
  fov: number;
  /** meteorological visibility, metres */
  visibility: number;
  night: boolean;
}

export interface PanoFrame {
  /** CSS-pixel rectangle of the view on the canvas */
  x: number;
  y: number;
  w: number;
  h: number;
  /** row of the horizon (CSS px) */
  horizonY: number;
  /** focal length (CSS px) */
  f: number;
  zEye: number;
}

// ---------------------------------------------------------------------------------------------------------------
// per-map rasters: land cover class, extra height, hill shading, a texture hash

const enum Cover {
  Bare = 0,
  Wood = 1,
  Orchard = 2,
  Building = 3,
  Road = 4,
  Track = 5,
}

interface Raster {
  cover: Uint8Array;
  extra: Float32Array;
  shade: Float32Array;
  grain: Float32Array;
}

const rasters = new WeakMap<GeneratedMap, Raster>();

function raster(m: GeneratedMap): Raster {
  const hit = rasters.get(m);
  if (hit) return hit;
  const t = m.terrain;
  const { nx, ny, cell, h } = t;
  const n = nx * ny;
  const cover = new Uint8Array(n);
  const extra = new Float32Array(n);
  const shade = new Float32Array(n);
  const grain = new Float32Array(n);
  const node = (x: number, y: number) => {
    const i = Math.round(x / cell);
    const j = Math.round(y / cell);
    return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : i + j * nx;
  };
  for (let k = 0; k < n; k++) {
    if (m.features.wood[k]) {
      cover[k] = Cover.Wood;
      extra[k] = 6;
    } else if (m.features.orchard[k]) {
      cover[k] = Cover.Orchard;
      extra[k] = 3;
    }
    // a fixed hash per node: the texture of the ground
    const s = Math.sin(k * 12.9898) * 43758.5453;
    grain[k] = s - Math.floor(s);
  }
  for (const w of m.features.ways) {
    for (let i = 1; i < w.points.length; i++) {
      const [ax, ay] = w.points[i - 1];
      const [bx, by] = w.points[i];
      const len = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(len / (cell / 2)));
      for (let s = 0; s <= steps; s++) {
        const k = node(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
        if (k < 0) continue;
        cover[k] = w.kind === 'road' ? Cover.Road : Cover.Track;
        extra[k] = 0;
      }
    }
  }
  const blds: Pt[] = [];
  for (const v of m.features.villages) for (const b of v.buildings) blds.push(b.at);
  for (const p of m.features.points) if (p.kind === 'building') blds.push(p.at);
  for (const b of blds) {
    const k = node(b[0], b[1]);
    if (k < 0) continue;
    cover[k] = Cover.Building;
    extra[k] = 7;
  }
  // soften the edges of woods and villages: a wood's edge rises over ~50 m, not as a wall
  for (let pass = 0; pass < 2; pass++) {
    const src = extra.slice();
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = i + j * nx;
        extra[k] = (4 * src[k] + src[k - 1] + src[k + 1] + src[k - nx] + src[k + nx]) / 8;
      }
    }
  }
  for (const b of blds) {
    const k = node(b[0], b[1]);
    if (k >= 0) extra[k] = 7;
  }
  // hill shading: Lambert with the sun from azimuth 315°, 45° up
  const sx = -Math.SQRT1_2 * Math.SQRT1_2;
  const sy = Math.SQRT1_2 * Math.SQRT1_2;
  const sz = Math.SQRT1_2;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = i + j * nx;
      const zx = (h[Math.min(i + 1, nx - 1) + j * nx] - h[Math.max(i - 1, 0) + j * nx]) / (2 * cell);
      const zy = (h[i + Math.min(j + 1, ny - 1) * nx] - h[i + Math.max(j - 1, 0) * nx]) / (2 * cell);
      const len = Math.hypot(zx, zy, 1);
      const lam = (-zx * sx - zy * sy + sz) / len;
      shade[k] = 0.55 + 0.6 * Math.max(0, lam);
    }
  }
  const r: Raster = { cover, extra, shade, grain };
  rasters.set(m, r);
  return r;
}

// ---------------------------------------------------------------------------------------------------------------
// colours

type RGB = [number, number, number];

const SKY_DAY_TOP: RGB = [128, 178, 222];
const SKY_DAY_HORIZON: RGB = [214, 226, 234];
const SKY_NIGHT_TOP: RGB = [6, 10, 24];
const SKY_NIGHT_HORIZON: RGB = [30, 42, 70];

function groundColour(cover: number, z: number, zMin: number, zMax: number, g: number, k: number): RGB {
  const tz = Math.max(0, Math.min(1, (z - zMin) / (zMax - zMin || 1)));
  switch (cover) {
    case Cover.Wood:
      return [62 + g * 18, 96 + g * 20, 54 + g * 10];
    case Cover.Orchard:
      return (k & 1) === 0 ? [92 + g * 16, 128 + g * 18, 64] : [150 + g * 10, 140 + g * 10, 98];
    case Cover.Building:
      return g < 0.35 ? [188, 92, 70] : [226, 220, 204];
    case Cover.Road:
      return [128, 126, 122];
    case Cover.Track:
      return [206, 186, 148];
    default:
      // Mediterranean scrub and rock: darker, greener low down, paler limestone high up
      return [150 + tz * 46 + g * 22, 142 + tz * 40 + g * 18, 104 + tz * 44 + g * 14];
  }
}

// ---------------------------------------------------------------------------------------------------------------
// projection

/** Signed difference a − b, degrees in (−180, 180]. */
export const relAngle = (a: number, b: number) => {
  const d = norm360(a - b);
  return d > 180 ? d - 360 : d;
};

/** The screen point of a ground point (x, y, z): null when outside the field of view. */
export function project(fr: PanoFrame, v: PanoView, p: Pt, z: number): { sx: number; sy: number; d: number } | null {
  const dx = p[0] - v.at[0];
  const dy = p[1] - v.at[1];
  const d = Math.hypot(dx, dy);
  if (d < 1) return null;
  const az = (Math.atan2(dx, dy) * 180) / Math.PI;
  const rel = relAngle(az, v.heading);
  if (Math.abs(rel) > v.fov / 2 + 2) return null;
  const r = (rel * Math.PI) / 180;
  const depth = d * Math.cos(r);
  return { sx: fr.x + fr.w / 2 + fr.f * Math.tan(r), sy: fr.horizonY - (fr.f * (z - fr.zEye)) / depth, d };
}

/** The grid azimuth of a screen column. */
export function columnAzimuth(fr: PanoFrame, v: PanoView, sx: number): number {
  return norm360(v.heading + (Math.atan((sx - fr.x - fr.w / 2) / fr.f) * 180) / Math.PI);
}

/** The steepest angle up to the ground around a point (sampled every 6° out to 3 km): fits the horizon row. */
export function maxElevation(m: GeneratedMap, at: Pt, eye: number): number {
  const t = m.terrain;
  const zEye = t.at(at[0], at[1]) + eye;
  let best = 0;
  for (let a = 0; a < 360; a += 6) {
    const r = (a * Math.PI) / 180;
    for (let d = 40; d < 3000; d += d * 0.06) {
      const x = at[0] + d * Math.sin(r);
      const y = at[1] + d * Math.cos(r);
      if (x < 0 || y < 0 || x > t.width || y > t.height) break;
      best = Math.max(best, (t.at(x, y) + 7 - zEye) / d);
    }
  }
  return best;
}

/** The frame of a view in a rectangle: focal length from the field of view; the horizon placed so the steepest
 * ground around the point fits under the top edge (with room for the compass tape). */
export function frameFor(m: GeneratedMap, v: PanoView, x: number, y: number, w: number, h: number, tanMax: number): PanoFrame {
  const f = w / 2 / Math.tan((v.fov * Math.PI) / 360);
  const horizonY = y + Math.max(0.3 * h, Math.min(0.62 * h, 30 + f * tanMax));
  return { x, y, w, h, horizonY, f, zEye: m.terrain.at(v.at[0], v.at[1]) + v.eye };
}

// ---------------------------------------------------------------------------------------------------------------
// the image

let scratch: HTMLCanvasElement | null = null;

/** Draw the landscape (sky and ground) into the frame. */
export function renderLandscape(ctx: CanvasRenderingContext2D, m: GeneratedMap, v: PanoView, fr: PanoFrame) {
  const t = m.terrain;
  const R = raster(m);
  const RW = Math.max(60, Math.min(420, Math.round(fr.w)));
  const scale = RW / fr.w;
  const RH = Math.max(40, Math.round(fr.h * scale));
  const f = fr.f * scale;
  const hz = (fr.horizonY - fr.y) * scale;
  const img = new ImageData(RW, RH);
  const px = img.data;
  const fogK = 3.912 / Math.max(50, v.visibility);
  const skyTop = v.night ? SKY_NIGHT_TOP : SKY_DAY_TOP;
  const skyHz = v.night ? SKY_NIGHT_HORIZON : SKY_DAY_HORIZON;
  const fogC: RGB = skyHz;
  const zMin = t.min;
  const zMax = t.max;
  const W = t.width;
  const H = t.height;
  const { nx, cell } = t;
  const maxD = 9000;

  const put = (col: number, y0: number, y1: number, c: RGB) => {
    const a = Math.max(0, Math.ceil(y0));
    const b = Math.min(RH, Math.ceil(y1));
    for (let row = a; row < b; row++) {
      const o = (row * RW + col) * 4;
      px[o] = c[0];
      px[o + 1] = c[1];
      px[o + 2] = c[2];
      px[o + 3] = 255;
    }
  };

  for (let col = 0; col < RW; col++) {
    const rel = Math.atan((col + 0.5 - RW / 2) / f);
    const az = ((v.heading * Math.PI) / 180) + rel;
    const sa = Math.sin(az);
    const ca = Math.cos(az);
    const cr = Math.cos(rel);
    let ybuf = RH;
    let leftSheet = false;
    for (let d = 4; d < maxD; d += Math.max(2, d * 0.008)) {
      const x = v.at[0] + d * sa;
      const y = v.at[1] + d * ca;
      if (x < 0 || y < 0 || x > W || y > H) {
        leftSheet = true;
        break;
      }
      // bilinear in the node grid for the smooth fields (extra height, shading), nearest node for land cover
      const fx = x / cell;
      const fy = y / cell;
      const i0 = Math.min(nx - 2, Math.floor(fx));
      const j0 = Math.min(t.ny - 2, Math.floor(fy));
      const tx = fx - i0;
      const ty = fy - j0;
      const k0 = i0 + j0 * nx;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const ex = R.extra[k0] * w00 + R.extra[k0 + 1] * w10 + R.extra[k0 + nx] * w01 + R.extra[k0 + nx + 1] * w11;
      const shv = R.shade[k0] * w00 + R.shade[k0 + 1] * w10 + R.shade[k0 + nx] * w01 + R.shade[k0 + nx + 1] * w11;
      const i = Math.round(fx);
      const j = Math.round(fy);
      const k = i + j * nx;
      const z = t.at(x, y) + ex;
      const sy = hz - (f * (z - fr.zEye)) / (d * cr);
      if (sy >= ybuf) continue;
      const base = groundColour(R.cover[k], z, zMin, zMax, R.grain[k], i + j);
      const sh = shv;
      const fog = 1 - Math.exp(-fogK * d);
      let c: RGB;
      if (v.night) {
        const dim = 0.11 * sh;
        c = [base[0] * dim * (1 - fog) + fogC[0] * fog * 0.55, base[1] * dim * (1 - fog) + fogC[1] * fog * 0.55, base[2] * dim * (1 - fog) + fogC[2] * fog * 0.55];
      } else {
        c = [Math.min(255, base[0] * sh) * (1 - fog) + fogC[0] * fog, Math.min(255, base[1] * sh) * (1 - fog) + fogC[1] * fog, Math.min(255, base[2] * sh) * (1 - fog) + fogC[2] * fog];
      }
      put(col, sy, ybuf, c);
      ybuf = sy;
      if (ybuf <= 0) break;
    }
    if (leftSheet && ybuf > hz) {
      // beyond the sheet: distant lowland in haze, just under the horizon
      const fog = 1 - Math.exp(-fogK * 9000);
      const land: RGB = v.night ? [12, 16, 28] : [168, 172, 160];
      const c: RGB = [land[0] * (1 - fog) + fogC[0] * fog, land[1] * (1 - fog) + fogC[1] * fog, land[2] * (1 - fog) + fogC[2] * fog];
      put(col, hz - 1, ybuf, c);
      ybuf = Math.min(ybuf, hz - 1);
    }
    // sky
    for (let row = 0; row < Math.min(RH, Math.ceil(ybuf)); row++) {
      const s = Math.max(0, Math.min(1, row / Math.max(1, hz)));
      const o = (row * RW + col) * 4;
      px[o] = skyTop[0] + (skyHz[0] - skyTop[0]) * s;
      px[o + 1] = skyTop[1] + (skyHz[1] - skyTop[1]) * s;
      px[o + 2] = skyTop[2] + (skyHz[2] - skyTop[2]) * s;
      px[o + 3] = 255;
    }
  }

  if (!scratch) scratch = document.createElement('canvas');
  scratch.width = RW;
  scratch.height = RH;
  scratch.getContext('2d')!.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(scratch, fr.x, fr.y, fr.w, fr.h);
  ctx.restore();
}

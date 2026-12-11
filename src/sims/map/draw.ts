/**
 * Draw a generated map onto a canvas, in the order a printed sheet is built up: paper, land cover, contours,
 * water, ways, buildings and points, the grid, then names. Each layer can be switched off, so a lesson can show
 * only contours, or the map without its grid. The `areas` layer (fictional firing zones, target areas with their
 * 200 m buffer, minefields: src/terrain/military.ts) is off by default and drawn over the points, under the names.
 * The `trails` layer (chapter 10: fictional marked trails in their colour with a white casing and a number, and the
 * nature reserve as a green outline with its name: src/terrain/trails.ts) is off by default; the trails are drawn over
 * the ways, under the points, and their numbers and the reserve's name over the points.
 */

import type { View } from '~/sims/core/canvas';
import { toScreen } from '~/sims/core/canvas';
import type { GeneratedMap } from '~/terrain/map';
import { labelSpots } from '~/terrain/contours';
import { drainageBasins, type DrainageBasinInfo } from '~/terrain/relief';
import type { Pt } from '~/terrain/geo';
import { TARGET_BUFFER_M, bufferOutline, trainingAreas } from '~/terrain/military';
import { markedTrails, natureReserves } from '~/terrain/trails';
import { pointAtArc } from '~/terrain/route';
import { MAP, buildingBlock, contourStroke, firingZoneSymbol, label, minefieldSymbol, pointSymbol, reserveSymbol, targetAreaSymbol, trailNumber, trailStroke, wadiStroke, wayStroke } from './symbols';

export interface Layers {
  cover: boolean;
  contours: boolean;
  contourLabels: boolean;
  water: boolean;
  ways: boolean;
  villages: boolean;
  points: boolean;
  heights: boolean;
  names: boolean;
  grid: boolean;
  gridLabels: boolean;
  hillshade: boolean;
  divides: boolean;
  /** the fictional training areas of chapter 9 (src/terrain/military.ts): firing zones, target areas, minefields */
  areas: boolean;
  /** the fictional marked trails and nature reserve of chapter 10 (src/terrain/trails.ts) */
  trails: boolean;
}

export const ALL_LAYERS: Layers = {
  cover: true,
  contours: true,
  contourLabels: true,
  water: true,
  ways: true,
  villages: true,
  points: true,
  heights: true,
  names: true,
  grid: true,
  gridLabels: true,
  hillshade: false,
  divides: false,
  areas: false,
  trails: false,
};

/** Grid label of a coordinate in metres: the whole kilometres (the convention is set in src/terrain/gridref.ts). */
export type GridLabel = (metres: number, axis: 'e' | 'n') => string;
const kmLabel: GridLabel = (m) => String(Math.round(m / 1000));

const rasterCache = new WeakMap<GeneratedMap, { cover: HTMLCanvasElement; shade: HTMLCanvasElement }>();
const basinCache = new WeakMap<GeneratedMap, DrainageBasinInfo>();
const getBasins = (m: GeneratedMap) => {
  let hit = basinCache.get(m);
  if (!hit) {
    hit = drainageBasins(m.terrain);
    basinCache.set(m, hit);
  }
  return hit;
};

/** Land cover and hill shading at grid resolution, as images to stretch over the map. */
function rasters(m: GeneratedMap) {
  const hit = rasterCache.get(m);
  if (hit) return hit;
  const { nx, ny, h, cell } = m.terrain;
  const make = () => {
    const c = document.createElement('canvas');
    c.width = nx;
    c.height = ny;
    return c;
  };
  const cover = make();
  const shade = make();
  const cc = cover.getContext('2d')!;
  const sc = shade.getContext('2d')!;
  const ci = cc.createImageData(nx, ny);
  const si = sc.createImageData(nx, ny);
  // light from the north-west, 45° up
  const lx = -Math.SQRT1_2 * Math.SQRT1_2;
  const ly = Math.SQRT1_2 * Math.SQRT1_2;
  const lz = Math.SQRT1_2;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = i + j * nx;
      // image rows run from the top (north) down
      const o = 4 * (i + (ny - 1 - j) * nx);
      if (m.features.wood[k]) {
        ci.data[o] = 108;
        ci.data[o + 1] = 170;
        ci.data[o + 2] = 92;
        ci.data[o + 3] = 95;
      }
      const dzx = (h[Math.min(nx - 1, i + 1) + j * nx] - h[Math.max(0, i - 1) + j * nx]) / (2 * cell);
      const dzy = (h[i + Math.min(ny - 1, j + 1) * nx] - h[i + Math.max(0, j - 1) * nx]) / (2 * cell);
      const nl = Math.hypot(dzx, dzy, 1);
      const lambert = (-dzx * lx - dzy * ly + lz) / nl;
      const dark = Math.max(0, Math.min(1, (0.75 - lambert) * 1.6));
      si.data[o] = 60;
      si.data[o + 1] = 50;
      si.data[o + 2] = 40;
      si.data[o + 3] = Math.round(dark * 120);
    }
  }
  cc.putImageData(ci, 0, 0);
  // soften the patch edges: a blurred copy reads as a wood's outline rather than as grid cells
  const soft = make();
  const sctx = soft.getContext('2d')!;
  sctx.filter = 'blur(1px)';
  sctx.drawImage(cover, 0, 0);
  cc.clearRect(0, 0, nx, ny);
  cc.drawImage(soft, 0, 0);
  sc.putImageData(si, 0, 0);
  const r = { cover, shade };
  rasterCache.set(m, r);
  return r;
}

/** Screen points of map points. */
export const scr = (v: View, pts: readonly Pt[]) => pts.map(([x, y]) => toScreen(v, x, y));

/** Metres per screen pixel below which small details (orchard dots, building blocks) are drawn. */
const DETAIL_MPP = 9;

export function drawMap(ctx: CanvasRenderingContext2D, v: View, m: GeneratedMap, layers: Layers = ALL_LAYERS, gridLabel: GridLabel = kmLabel) {
  const t = m.terrain;
  const [x0, y0] = toScreen(v, 0, t.height);
  const [x1, y1] = toScreen(v, t.width, 0);
  const mpp = 1 / v.ppm;

  // margin, then the sheet
  ctx.fillStyle = MAP.margin;
  ctx.fillRect(0, 0, v.w, v.h);
  ctx.fillStyle = MAP.paper;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.clip();

  // stretch the grid-resolution rasters so each pixel sits on its grid node
  const half = (t.cell * v.ppm) / 2;
  if (layers.hillshade || layers.cover) {
    const r = rasters(m);
    ctx.imageSmoothingEnabled = true;
    if (layers.hillshade) ctx.drawImage(r.shade, x0 - half, y0 - half, x1 - x0 + 2 * half, y1 - y0 + 2 * half);
    if (layers.cover) ctx.drawImage(r.cover, x0 - half, y0 - half, x1 - x0 + 2 * half, y1 - y0 + 2 * half);
  }

  if (layers.cover && mpp < DETAIL_MPP) {
    // orchards: rows of dots every 50 m
    ctx.fillStyle = MAP.orchard;
    const { nx, ny } = t;
    const stride = Math.max(1, Math.round(50 / t.cell));
    for (let j = 0; j < ny; j += stride) {
      for (let i = 0; i < nx; i += stride) {
        if (!m.features.orchard[i + j * nx]) continue;
        const [sx, sy] = toScreen(v, i * t.cell, j * t.cell);
        if (sx < -4 || sy < -4 || sx > v.w + 4 || sy > v.h + 4) continue;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (layers.villages) {
    for (const vil of m.features.villages) {
      const [cx, cy] = toScreen(v, vil.at[0], vil.at[1]);
      ctx.fillStyle = MAP.village;
      ctx.beginPath();
      ctx.arc(cx, cy, 240 * v.ppm, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (layers.contours) {
    for (const c of m.contours) contourStroke(ctx, c.index, scr(v, c.points), !!c.depression);
  }

  if (layers.divides) {
    const b = getBasins(m);
    ctx.save();
    ctx.strokeStyle = 'rgba(182, 42, 78, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [p0, p1] of b.divides) {
      const [sx0, sy0] = toScreen(v, p0[0], p0[1]);
      const [sx1, sy1] = toScreen(v, p1[0], p1[1]);
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (layers.water) {
    for (const w of m.features.wadis) wadiStroke(ctx, w.order, scr(v, w.points));
  }

  if (layers.ways) {
    // paths under tracks under roads
    for (const kind of ['path', 'track', 'road'] as const) {
      for (const w of m.features.ways) if (w.kind === kind) wayStroke(ctx, kind, scr(v, w.points));
    }
  }

  if (layers.villages) {
    for (const vil of m.features.villages) {
      for (const b of vil.buildings) {
        const [bx, by] = toScreen(v, b.at[0], b.at[1]);
        buildingBlock(ctx, bx, by, Math.max(1.6, b.half * v.ppm), b.rot);
      }
    }
  }

  if (layers.trails) {
    for (const r of natureReserves(m)) reserveSymbol(ctx, scr(v, r.polygon));
    for (const t of markedTrails(m)) trailStroke(ctx, t.colour, scr(v, t.points));
  }

  if (layers.contours && layers.contourLabels) {
    // heights on index contours, upright toward the hilltop: the top of each number faces uphill
    const spacing = Math.max(900, 260 / v.ppm);
    for (const c of m.contours) {
      if (!c.index || c.points.length < 12) continue;
      for (const s of labelSpots(c, spacing, 150, t)) {
        const [sx, sy] = toScreen(v, s.at[0], s.at[1]);
        if (sx < 0 || sy < 0 || sx > v.w || sy > v.h) continue;
        const gx = t.at(s.at[0] + t.cell, s.at[1]) - t.at(s.at[0] - t.cell, s.at[1]);
        const gy = t.at(s.at[0], s.at[1] + t.cell) - t.at(s.at[0], s.at[1] - t.cell);
        // screen angle of "uphill" (screen y grows downward)
        const up = Math.atan2(-gy, gx);
        ctx.save();
        ctx.translate(sx, sy);
        // rotate so the text's up direction (−y) points uphill
        ctx.rotate(up + Math.PI / 2);
        ctx.font = '600 10.5px Heebo, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = MAP.paper;
        const w = ctx.measureText(String(c.level)).width;
        ctx.fillRect(-w / 2 - 2, -6, w + 4, 12);
        ctx.fillStyle = MAP.contourIndex;
        ctx.fillText(String(c.level), 0, 0);
        ctx.restore();
      }
    }
  }

  if (layers.points) {
    for (const p of m.features.points) {
      if (p.kind === 'peak' && !layers.heights) continue;
      const [sx, sy] = toScreen(v, p.at[0], p.at[1]);
      pointSymbol(ctx, p.kind, sx, sy, 1);
      if (layers.heights && (p.kind === 'peak' || p.kind === 'trig') && p.z !== undefined) {
        label(ctx, String(p.z), sx + 6, sy + 1, { size: 11, weight: 600, align: 'left' });
      }
    }
  }

  if (layers.trails) {
    for (const t of markedTrails(m)) {
      const [sx, sy] = toScreen(v, ...pointAtArc(t.points, t.length / 2));
      if (sx < -10 || sy < -10 || sx > v.w + 10 || sy > v.h + 10) continue;
      trailNumber(ctx, t.colour, t.number, sx, sy);
    }
    for (const r of natureReserves(m)) {
      let top = r.polygon[0];
      let cx = 0;
      for (const p of r.polygon) {
        cx += p[0];
        if (p[1] > top[1]) top = p;
      }
      const [sx, sy] = toScreen(v, cx / r.polygon.length, top[1]);
      label(ctx, r.nameHe, sx, sy + 14, { size: 13, weight: 700, color: MAP.reserve });
    }
  }

  if (layers.areas) {
    const areas = trainingAreas(m);
    for (const a of areas) {
      const pts = scr(v, a.polygon);
      if (a.kind === 'firing') {
        firingZoneSymbol(ctx, pts);
        for (const t of a.targets ?? []) targetAreaSymbol(ctx, scr(v, t), scr(v, bufferOutline(t, TARGET_BUFFER_M)));
      } else minefieldSymbol(ctx, pts);
    }
    for (const a of areas) {
      let cx = 0;
      let cy = 0;
      for (const p of a.polygon) {
        cx += p[0];
        cy += p[1];
      }
      const [sx, sy] = toScreen(v, cx / a.polygon.length, cy / a.polygon.length);
      const first = a.targets?.[0];
      const topY = first ? toScreen(v, 0, Math.max(...first.map((p) => p[1])))[1] - TARGET_BUFFER_M * v.ppm - 6 : sy;
      label(ctx, a.nameHe, a.kind === 'firing' ? sx : sx + 14, a.kind === 'firing' ? Math.min(sy, topY) : sy - 14, { size: 13, weight: 700, color: MAP.zone });
    }
  }

  if (layers.names) {
    for (const vil of m.features.villages) {
      const [cx, cy] = toScreen(v, vil.at[0], vil.at[1]);
      label(ctx, vil.name, cx, cy - Math.max(18, 260 * v.ppm), { size: 14, weight: 700 });
    }
    for (const p of m.features.points) {
      if (!p.name) continue;
      const [sx, sy] = toScreen(v, p.at[0], p.at[1]);
      const water = p.kind === 'spring';
      label(ctx, p.name, sx, sy - 13, { size: 11.5, weight: 500, color: water ? MAP.water : MAP.label, italic: p.kind === 'ruin' });
    }
  }

  if (layers.grid) {
    ctx.strokeStyle = MAP.grid;
    ctx.lineWidth = 0.8;
    const { e, n } = m.origin;
    for (let g = Math.ceil(e / 1000) * 1000; g <= e + t.width; g += 1000) {
      const [sx] = toScreen(v, g - e, 0);
      ctx.beginPath();
      ctx.moveTo(sx, y0);
      ctx.lineTo(sx, y1);
      ctx.stroke();
    }
    for (let g = Math.ceil(n / 1000) * 1000; g <= n + t.height; g += 1000) {
      const [, sy] = toScreen(v, 0, g - n);
      ctx.beginPath();
      ctx.moveTo(x0, sy);
      ctx.lineTo(x1, sy);
      ctx.stroke();
    }
  }
  ctx.restore();

  // grid labels in the margin (or just inside the visible edge when the sheet fills the canvas)
  if (layers.grid && layers.gridLabels) {
    const { e, n } = m.origin;
    const top = Math.max(y0, 0);
    const left = Math.max(x0, 0);
    for (let g = Math.ceil(e / 1000) * 1000; g <= e + t.width; g += 1000) {
      const [sx] = toScreen(v, g - e, 0);
      if (sx < 12 || sx > v.w - 12) continue;
      label(ctx, gridLabel(g, 'e'), sx, top + 9, { size: 11, weight: 700, color: MAP.grid });
    }
    for (let g = Math.ceil(n / 1000) * 1000; g <= n + t.height; g += 1000) {
      const [, sy] = toScreen(v, 0, g - n);
      if (sy < 20 || sy > v.h - 10) continue;
      label(ctx, gridLabel(g, 'n'), left + 4, sy, { size: 11, weight: 700, color: MAP.grid, align: 'left' });
    }
  }
}

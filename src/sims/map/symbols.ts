/**
 * The map's symbols, drawn in screen pixels. The map body (src/sims/map/draw.ts) and the legend (Legend.tsx)
 * both draw through these functions, so the legend always shows exactly what the map shows.
 *
 * The map is a sheet of paper: its colours are fixed and do not follow the dark theme.
 */

export const MAP = {
  paper: '#f8f4e6',
  margin: '#ffffff',
  contour: '#a8653a',
  contourIndex: '#8f4f26',
  water: '#2f78c4',
  wood: 'rgba(108, 170, 92, 0.38)',
  orchard: '#4f8f3f',
  road: '#e39a2e',
  roadCase: '#222222',
  ink: '#1d1d1d',
  grid: '#2a4f7a',
  village: 'rgba(120, 120, 120, 0.22)',
  label: '#1d1d1d',
  halo: 'rgba(248, 244, 230, 0.92)',
  overlay: '#c62f6b',
  overlay2: '#5b3fc4',
  /** training areas: a firing zone's boundary and hatching, a target area, a minefield's warning marks */
  zone: '#c1272d',
  target: '#6e0d12',
  mineYellow: '#f2c200',
  mineRed: '#c1272d',
  /** marked trails (chapter 10): the course's own colours for the four local trail colours, and the reserve's outline */
  trailRed: '#d12c2c',
  trailBlue: '#1f5fbf',
  trailGreen: '#2c8a3c',
  trailBlack: '#1d1d1d',
  trailCase: '#ffffff',
  reserve: '#1b6b34',
} as const;

type Ctx = CanvasRenderingContext2D;

export function strokePath(ctx: Ctx, pts: readonly (readonly [number, number])[]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

export type WayKind = 'road' | 'track' | 'path';

/** A way along screen points. */
export function wayStroke(ctx: Ctx, kind: WayKind, pts: readonly (readonly [number, number])[]) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'road') {
    ctx.strokeStyle = MAP.roadCase;
    ctx.lineWidth = 4;
    strokePath(ctx, pts);
    ctx.strokeStyle = MAP.road;
    ctx.lineWidth = 2.4;
    strokePath(ctx, pts);
  } else if (kind === 'track') {
    ctx.strokeStyle = MAP.ink;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'butt';
    ctx.setLineDash([6, 3]);
    strokePath(ctx, pts);
  } else {
    ctx.strokeStyle = MAP.ink;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([1.5, 3]);
    strokePath(ctx, pts);
  }
  ctx.restore();
}

export function wadiStroke(ctx: Ctx, order: number, pts: readonly (readonly [number, number])[]) {
  ctx.save();
  ctx.strokeStyle = MAP.water;
  ctx.lineWidth = 0.7 + 0.45 * (order - 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokePath(ctx, pts);
  ctx.restore();
}

export function contourStroke(ctx: Ctx, index: boolean, pts: readonly (readonly [number, number])[], depression = false) {
  ctx.save();
  ctx.strokeStyle = index ? MAP.contourIndex : MAP.contour;
  ctx.lineWidth = index ? 1.35 : 0.65;
  ctx.lineJoin = 'round';
  strokePath(ctx, pts);
  if (depression && pts.length >= 6) {
    // short hachure ticks pointing inward toward the depression centre
    let cx = 0;
    let cy = 0;
    for (const [x, y] of pts) {
      cx += x;
      cy += y;
    }
    cx /= pts.length;
    cy /= pts.length;
    let acc = 0;
    const step = 18;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const d = Math.hypot(x1 - x0, y1 - y0);
      acc += d;
      if (acc < step) continue;
      acc = 0;
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const tx = x1 - x0;
      const ty = y1 - y0;
      const len = Math.hypot(tx, ty) || 1;
      // perpendicular pointing toward centroid
      let nx = -ty / len;
      let ny = tx / len;
      if (nx * (cx - mx) + ny * (cy - my) < 0) {
        nx = -nx;
        ny = -ny;
      }
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + nx * 4.5, my + ny * 4.5);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Text with a paper halo, so it reads over contours. */
export function label(ctx: Ctx, text: string, x: number, y: number, opts: { size?: number; weight?: number; color?: string; align?: CanvasTextAlign; font?: string; italic?: boolean } = {}) {
  ctx.save();
  const size = opts.size ?? 12;
  ctx.font = `${opts.italic ? 'italic ' : ''}${opts.weight ?? 500} ${size}px ${opts.font ?? 'Heebo, system-ui, sans-serif'}`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = /[֐-׿]/.test(text) ? 'rtl' : 'ltr';
  ctx.lineWidth = 3;
  ctx.strokeStyle = MAP.halo;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = opts.color ?? MAP.label;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export type PointKind = 'peak' | 'trig' | 'spring' | 'ruin' | 'antenna' | 'building' | 'watertower';

/** A point symbol centred on (x, y). `s` scales it (1 = the map's size). */
export function pointSymbol(ctx: Ctx, kind: PointKind, x: number, y: number, s = 1) {
  ctx.save();
  ctx.fillStyle = MAP.ink;
  ctx.strokeStyle = MAP.ink;
  ctx.lineWidth = 1.2 * s;
  switch (kind) {
    case 'peak':
      ctx.beginPath();
      ctx.arc(x, y, 1.9 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'trig':
      ctx.beginPath();
      ctx.moveTo(x, y - 6 * s);
      ctx.lineTo(x + 5.5 * s, y + 3.5 * s);
      ctx.lineTo(x - 5.5 * s, y + 3.5 * s);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y + 0.5 * s, 1.4 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'spring':
      ctx.fillStyle = MAP.water;
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = MAP.paper;
      ctx.lineWidth = 1 * s;
      ctx.stroke();
      break;
    case 'ruin':
      ctx.lineWidth = 1 * s;
      ctx.setLineDash([1.6 * s, 1.6 * s]);
      ctx.strokeRect(x - 4 * s, y - 4 * s, 8 * s, 8 * s);
      break;
    case 'antenna':
      ctx.beginPath();
      ctx.moveTo(x, y + 5 * s);
      ctx.lineTo(x, y - 6 * s);
      ctx.moveTo(x - 3.5 * s, y + 5 * s);
      ctx.lineTo(x, y - 2 * s);
      ctx.lineTo(x + 3.5 * s, y + 5 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y - 6 * s, 1.3 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'building':
      ctx.fillRect(x - 2.6 * s, y - 2.6 * s, 5.2 * s, 5.2 * s);
      break;
    case 'watertower':
      ctx.beginPath();
      ctx.arc(x, y, 3.6 * s, 0, Math.PI * 2);
      ctx.lineWidth = 1.1 * s;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 1.2 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
  ctx.restore();
}

/** A building footprint: a filled square of half-size `half` px, rotated. */
export function buildingBlock(ctx: Ctx, x: number, y: number, half: number, rot: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = MAP.ink;
  ctx.fillRect(-half, -half, 2 * half, 2 * half);
  ctx.restore();
}

/** An overlay marker: a ring with a letter, in the overlay colour (not a map symbol). */
export function marker(ctx: Ctx, x: number, y: number, text: string, color: string = MAP.overlay) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
  if (text) label(ctx, text, x + 13, y - 12, { size: 14, weight: 700, color });
}

const polyPath = (ctx: Ctx, pts: readonly (readonly [number, number])[]) => {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
};

/** A firing zone (שטח אש): a red boundary with diagonal hatching inside it. */
export function firingZoneSymbol(ctx: Ctx, pts: readonly (readonly [number, number])[]) {
  ctx.save();
  polyPath(ctx, pts);
  ctx.fillStyle = 'rgba(193, 39, 45, 0.07)';
  ctx.fill();
  ctx.clip();
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  ctx.strokeStyle = 'rgba(193, 39, 45, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = x0 - (y1 - y0); k < x1; k += 8) {
    ctx.moveTo(k, y1);
    ctx.lineTo(k + (y1 - y0), y0);
  }
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = MAP.zone;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  polyPath(ctx, pts);
  ctx.stroke();
  ctx.restore();
}

/** A target area inside a firing zone: filled dark red, with its safety buffer as a dashed outline round it. */
export function targetAreaSymbol(ctx: Ctx, pts: readonly (readonly [number, number])[], buffer?: readonly (readonly [number, number])[]) {
  ctx.save();
  if (buffer) {
    ctx.strokeStyle = MAP.target;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.lineJoin = 'round';
    polyPath(ctx, buffer);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  polyPath(ctx, pts);
  ctx.fillStyle = 'rgba(110, 13, 18, 0.55)';
  ctx.fill();
  ctx.strokeStyle = MAP.target;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** A fenced minefield: a fence line with posts and small yellow-and-red warning marks along it. */
export function minefieldSymbol(ctx: Ctx, pts: readonly (readonly [number, number])[]) {
  ctx.save();
  ctx.fillStyle = 'rgba(193, 39, 45, 0.1)';
  polyPath(ctx, pts);
  ctx.fill();
  ctx.strokeStyle = MAP.ink;
  ctx.lineWidth = 1.3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // fence posts every 7 px and a warning mark (half yellow, half red) every 22 px
  let acc = 0;
  let mark = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    for (let d = 7 - (acc % 7); d < len; d += 7) {
      const x = ax + ux * d;
      const y = ay + uy * d;
      ctx.beginPath();
      ctx.moveTo(x - uy * 2.2, y + ux * 2.2);
      ctx.lineTo(x + uy * 2.2, y - ux * 2.2);
      ctx.stroke();
    }
    acc += len;
    for (let d = 11 - (mark % 22); d < len; d += 22) {
      const x = ax + ux * d;
      const y = ay + uy * d;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(uy, ux) + Math.PI / 4);
      ctx.fillStyle = MAP.mineYellow;
      ctx.fillRect(-2.6, -2.6, 5.2, 2.6);
      ctx.fillStyle = MAP.mineRed;
      ctx.fillRect(-2.6, 0, 5.2, 2.6);
      ctx.restore();
    }
    mark += len;
  }
  ctx.restore();
}

/** The screen colour of a marked trail's colour (the four local colours; src/terrain/trails.ts). */
export const TRAIL_STROKE: Record<'red' | 'blue' | 'green' | 'black', string> = {
  red: MAP.trailRed,
  blue: MAP.trailBlue,
  green: MAP.trailGreen,
  black: MAP.trailBlack,
};

/** A marked trail: a line in its colour with a thin white casing (the course's own style, not any published map's). */
export function trailStroke(ctx: Ctx, colour: keyof typeof TRAIL_STROKE, pts: readonly (readonly [number, number])[]) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP.trailCase;
  ctx.lineWidth = 4.6;
  strokePath(ctx, pts);
  ctx.strokeStyle = TRAIL_STROKE[colour];
  ctx.lineWidth = 2.6;
  strokePath(ctx, pts);
  ctx.restore();
}

/** A trail's number in a small badge of its colour, centred on (x, y). */
export function trailNumber(ctx: Ctx, colour: keyof typeof TRAIL_STROKE, text: string, x: number, y: number) {
  ctx.save();
  ctx.font = '700 11px Heebo, system-ui, sans-serif';
  const w = Math.max(15, ctx.measureText(text).width + 8);
  ctx.fillStyle = MAP.trailCase;
  ctx.strokeStyle = TRAIL_STROKE[colour];
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 8, w, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = TRAIL_STROKE[colour];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/** A nature reserve (שמורת טבע): a dark green dash-dot outline with a faint green wash inside. */
export function reserveSymbol(ctx: Ctx, pts: readonly (readonly [number, number])[]) {
  ctx.save();
  polyPath(ctx, pts);
  ctx.fillStyle = 'rgba(44, 138, 60, 0.07)';
  ctx.fill();
  ctx.strokeStyle = MAP.reserve;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.setLineDash([10, 4, 2, 4]);
  ctx.stroke();
  ctx.restore();
}

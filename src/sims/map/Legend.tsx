/**
 * The map's legend (מקרא). Every swatch is drawn by the same function that draws the map (symbols.ts), so the
 * legend cannot drift from the map.
 */

import { useEffect, useRef } from 'preact/hooks';
import { MAP, contourStroke, pointSymbol, wadiStroke, wayStroke, buildingBlock, firingZoneSymbol, minefieldSymbol, reserveSymbol, targetAreaSymbol, trailNumber, trailStroke, type PointKind, type WayKind } from './symbols';

type Swatch =
  | { kind: 'way'; way: WayKind }
  | { kind: 'point'; point: PointKind }
  | { kind: 'contour'; index: boolean }
  | { kind: 'wadi' }
  | { kind: 'wood' }
  | { kind: 'orchard' }
  | { kind: 'village' }
  | { kind: 'grid' }
  | { kind: 'fire' }
  | { kind: 'target' }
  | { kind: 'mines' }
  | { kind: 'trail' }
  | { kind: 'reserve' };

export const LEGEND: { id: string; label: string; swatch: Swatch }[] = [
  { id: 'road', label: 'כביש', swatch: { kind: 'way', way: 'road' } },
  { id: 'track', label: 'דרך עפר', swatch: { kind: 'way', way: 'track' } },
  { id: 'path', label: 'שביל', swatch: { kind: 'way', way: 'path' } },
  { id: 'contour', label: 'קו גובה', swatch: { kind: 'contour', index: false } },
  { id: 'index', label: 'קו גובה ראשי (מודגש, עם גובה)', swatch: { kind: 'contour', index: true } },
  { id: 'wadi', label: 'ואדי (נחל)', swatch: { kind: 'wadi' } },
  { id: 'spring', label: 'מעיין', swatch: { kind: 'point', point: 'spring' } },
  { id: 'peak', label: 'נקודת גובה', swatch: { kind: 'point', point: 'peak' } },
  { id: 'trig', label: 'נקודה טריגונומטרית', swatch: { kind: 'point', point: 'trig' } },
  { id: 'village', label: 'יישוב', swatch: { kind: 'village' } },
  { id: 'building', label: 'מבנה בודד', swatch: { kind: 'point', point: 'building' } },
  { id: 'watertower', label: 'מגדל מים', swatch: { kind: 'point', point: 'watertower' } },
  { id: 'antenna', label: 'אנטנה', swatch: { kind: 'point', point: 'antenna' } },
  { id: 'ruin', label: 'חורבה', swatch: { kind: 'point', point: 'ruin' } },
  { id: 'wood', label: 'חורש או יער', swatch: { kind: 'wood' } },
  { id: 'orchard', label: 'מטע', swatch: { kind: 'orchard' } },
  { id: 'grid', label: 'קו רשת (כל קילומטר)', swatch: { kind: 'grid' } },
];

/** The training-area entries: listed after the others only when the map shows the `areas` layer (`<Legend areas />`). */
export const AREA_LEGEND: { id: string; label: string; swatch: Swatch }[] = [
  { id: 'fire-zone', label: 'שטח אש (גבול אדום וקווים אלכסוניים)', swatch: { kind: 'fire' } },
  { id: 'target-area', label: 'אזור מטרות (בקו מקווקו: 200 מ׳ סביבו)', swatch: { kind: 'target' } },
  { id: 'minefield', label: 'שדה מוקשים (גדר וסימני אזהרה)', swatch: { kind: 'mines' } },
];

/** The marked-trail entries (the course's own style): listed after the others only when the map shows the `trails` layer (`<Legend trails />`). */
export const TRAIL_LEGEND: { id: string; label: string; swatch: Swatch }[] = [
  { id: 'trail', label: 'שביל מסומן (בצבע השביל, עם המספר שלו)', swatch: { kind: 'trail' } },
  { id: 'reserve', label: 'שמורת טבע (קו ירוק מקווקו)', swatch: { kind: 'reserve' } },
];

function drawSwatch(ctx: CanvasRenderingContext2D, s: Swatch, w: number, h: number) {
  ctx.fillStyle = MAP.paper;
  ctx.fillRect(0, 0, w, h);
  const line: [number, number][] = [
    [4, h / 2 + 3],
    [w / 2, h / 2 - 3],
    [w - 4, h / 2 + 2],
  ];
  switch (s.kind) {
    case 'way':
      wayStroke(ctx, s.way, line);
      break;
    case 'contour':
      contourStroke(ctx, s.index, line);
      break;
    case 'wadi':
      wadiStroke(ctx, 2, line);
      break;
    case 'point':
      pointSymbol(ctx, s.point, w / 2, h / 2, 1.15);
      break;
    case 'wood':
      ctx.fillStyle = 'rgba(108, 170, 92, 0.37)';
      ctx.fillRect(3, 3, w - 6, h - 6);
      break;
    case 'orchard':
      ctx.fillStyle = MAP.orchard;
      for (let x = 8; x < w - 4; x += 7) for (let y = 6; y < h - 3; y += 6) ctx.fillRect(x - 1, y - 1, 2.2, 2.2);
      break;
    case 'village':
      ctx.fillStyle = MAP.village;
      ctx.fillRect(3, 3, w - 6, h - 6);
      buildingBlock(ctx, w / 2 - 7, h / 2, 2.5, 0.2);
      buildingBlock(ctx, w / 2 + 3, h / 2 - 3, 2.5, 0.2);
      buildingBlock(ctx, w / 2 + 6, h / 2 + 4, 2.5, 0.2);
      break;
    case 'fire':
      firingZoneSymbol(ctx, [[6, 4], [w - 6, 4], [w - 6, h - 4], [6, h - 4]]);
      break;
    case 'target':
      targetAreaSymbol(
        ctx,
        [[16, 8], [w - 16, 8], [w - 16, h - 8], [16, h - 8]],
        [[8, 3], [w - 8, 3], [w - 8, h - 3], [8, h - 3]],
      );
      break;
    case 'mines':
      minefieldSymbol(ctx, [[7, 4], [w - 7, 4], [w - 7, h - 4], [7, h - 4]]);
      break;
    case 'trail':
      trailStroke(ctx, 'red', line);
      trailNumber(ctx, 'red', '1', w / 2, h / 2 - 3);
      break;
    case 'reserve':
      reserveSymbol(ctx, [[5, 4], [w - 5, 4], [w - 5, h - 4], [5, h - 4]]);
      break;
    case 'grid':
      ctx.strokeStyle = MAP.grid;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(w / 2, 2);
      ctx.lineTo(w / 2, h - 2);
      ctx.moveTo(4, h / 2);
      ctx.lineTo(w - 4, h / 2);
      ctx.stroke();
      break;
  }
}

function SwatchCanvas({ s }: { s: Swatch }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = 44;
    const h = 22;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSwatch(ctx, s, w, h);
  }, []);
  return <canvas ref={ref} class="legend-swatch" width={44} height={22} aria-hidden="true" />;
}

export default function Legend({ only, areas, trails }: { only?: string[]; areas?: boolean; trails?: boolean }) {
  const base = only ? LEGEND.filter((l) => only.includes(l.id)) : LEGEND;
  const items = [...base, ...(areas ? AREA_LEGEND : []), ...(trails ? TRAIL_LEGEND : [])];
  return (
    <section class="map-legend" aria-label="מקרא">
      <h4>מקרא</h4>
      <ul>
        {items.map((l) => (
          <li key={l.id} data-legend={l.id}>
            <SwatchCanvas s={l.swatch} />
            <span>{l.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

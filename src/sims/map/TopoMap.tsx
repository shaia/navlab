/**
 * TopoMap: the course's live map. A generated sheet (src/terrain/) drawn as a topographic map, which the learner
 * can move and zoom, and measure on with three tools: a ruler that follows a winding way, a grid-reference
 * probe, and an azimuth protractor.
 *
 * Use:   <Spread fig="fig-1-1a" … figure={TopoMap} figureProps={{ preset: 'hills', tools: ['ruler'], tasks: ['measure-road'] }}>
 *        <Step fig="fig-1-1a" set={{ center: [2500, 2000], span: 2000, layers: { grid: false } }}>
 * The canvas is map space (LTR, north up); Hebrew text stays outside the canvas, except the names printed on the map.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional except `id`, which the .astro wrapper takes from the Spread)
 *   preset      a map preset (src/terrain/presets.ts). Default 'hills'.
 *   center      the map point at the centre of the view, metres from the south-west corner. Default: the sheet's centre.
 *   span        the width of ground shown, metres. Default: the whole sheet.
 *   layers      a partial Layers (src/sims/map/draw.ts): which layers to draw. Default: all but hill shading and
 *               `areas` (the fictional training areas of chapter 9: firing zones, target areas with the 200 m buffer,
 *               minefields; only on the presets in src/terrain/military.ts; the legend lists them when it is on) and
 *               `trails` (chapter 10: the fictional marked trails, each in its colour with its number, and the nature
 *               reserve; only on the presets in src/terrain/trails.ts: hills, hills2, desert; off by default, and the
 *               legend lists them when it is on).
 *   tool        the active tool: 'pan' | 'ruler' | 'grid' | 'azimuth'. Default 'pan'.
 *   tools       the tools offered as chips (pan is always offered when any is). Default none.
 *   markers     overlay markers: { id, at: [x, y] | grid: { e, n }, label }
 *   routes      overlay lines: { points: [[x, y], …], label?, dashed? }
 *   scale       the scale denominator the ruler reports map centimetres at. Default: the preset's (50 000).
 *   digits      digits per axis of the grid probe's reference. Default 4.
 *   gridReadout false: the grid probe marks a point but shows no coordinates (a question that asks for them).
 *   legend      show the legend under the map. Default false.
 *   layerChips  layer names offered as toggles. Default none.
 *   tasks       task ids (below)
 *
 * STEP-SETTABLE KEYS: center, span, layers, tool, markers, routes, scale, ruler (a list of points), probe ([x, y]),
 * azimuth ([[x, y], [x, y]]). A step never ticks a task.
 *
 * READOUTS carry data-readout = "ruler" (metres, data-metres), "ruler-cm", "grid" (data-e, data-n), "gridref",
 * "azimuth" (data-deg), "back", "mils", "distance".
 *
 * TASKS (ticked only by the learner's own measurement)
 *   measure-road   ruler: a measured path of at least 3 points and 800 m
 *   probe-trig     grid: the probe within 60 m of the triangulation point
 *   azimuth-any    azimuth: any two points at least 300 m apart
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { toScreen, toWorld, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, type TaskDef } from '~/sims/core/SimShell';
import { buildMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { azimuth, backAzimuth, degToMils, dist, mapCm, pathLength, type Pt } from '~/terrain/geo';
import { formatGridRef } from '~/terrain/gridref';
import { slopeDeg, traceFlow, type FlowTrace, type SheetEdge } from '~/terrain/relief';
import { ALL_LAYERS, drawMap, scr, type Layers } from './draw';
import { MAP, label, marker, strokePath } from './symbols';
import Legend from './Legend';

export type Tool = 'pan' | 'ruler' | 'grid' | 'azimuth' | 'height' | 'drop';

export interface MarkerDef {
  id: string;
  at?: Pt;
  grid?: { e: number; n: number };
  label?: string;
}

export interface RouteDef {
  points: Pt[];
  label?: string;
  dashed?: boolean;
}

export interface TopoMapProps {
  id: string;
  preset?: PresetName;
  center?: Pt;
  span?: number;
  layers?: Partial<Layers>;
  tool?: Tool;
  tools?: Tool[];
  markers?: MarkerDef[];
  routes?: RouteDef[];
  scale?: number;
  digits?: number;
  legend?: boolean;
  layerChips?: (keyof Layers)[];
  tasks?: string[];
  /** a question's answer point: drawn as a pick marker */
  pick?: Pt | null;
  /** a click with the pan tool picks a point (mappoint questions) */
  onPick?: (p: [number, number]) => void;
  /** accessible description; the default describes a generic sheet */
  alt?: string;
  /** false: the grid tool marks a point without showing its coordinates (questions that ask for them) */
  gridReadout?: boolean;
}

const TOOL_LABEL: Record<Tool, string> = { pan: 'הזזה', ruler: 'סרגל', grid: 'נ״צ', azimuth: 'אזימוט', height: 'גובה', drop: 'טיפת גשם' };
const EDGE_HE: Record<SheetEdge, string> = { north: 'צפוני', south: 'דרומי', east: 'מזרחי', west: 'מערבי' };
const LAYER_LABEL: Partial<Record<keyof Layers, string>> = {
  contours: 'קווי גובה',
  water: 'ואדיות',
  ways: 'דרכים',
  cover: 'צמחייה',
  grid: 'רשת',
  names: 'שמות',
  heights: 'גבהים',
  hillshade: 'הצללה',
  divides: 'פרשת מים',
  areas: 'שטחי אש',
  trails: 'שבילים מסומנים',
};
const TASKS: Record<string, string> = {
  'measure-road': 'מדדו בסרגל אורך של דרך מתפתלת: לפחות 3 נקודות ו-800 מטר.',
  'probe-trig': 'מצאו בכלי הנ״צ את הנקודה הטריגונומטרית.',
  'azimuth-any': 'מדדו אזימוט בין שתי נקודות שרחוקות זו מזו 300 מטר לפחות.',
  'probe-height': 'בדקו בכלי הגובה שתי נקודות במפה שההפרש ביניהן לפחות 100 מטר.',
  'drop-two-basins': 'הפילו טיפות גשם משני צדדים של קו פרשת מים, כך שייצאו משני קצוות שונים של הגיליון.',
};

const fmtM = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} ק״מ` : `${Math.round(m)} מ׳`);
const fmtDeg = (d: number) => `${(Math.round(d * 10) / 10).toFixed(1)}°`;

export default function TopoMap(props: TopoMapProps) {
  const preset: PresetName = props.preset && isPreset(props.preset) ? props.preset : 'hills';
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const W = map.terrain.width;
  const H = map.terrain.height;

  const [center, setCenter] = useState<Pt>(props.center ?? [W / 2, H / 2]);
  const [span, setSpan] = useState<number>(props.span ?? W);
  const [layers, setLayers] = useState<Layers>({ ...ALL_LAYERS, ...props.layers });
  const [tool, setTool] = useState<Tool>(props.tool ?? 'pan');
  const [markers, setMarkers] = useState<MarkerDef[]>(props.markers ?? []);
  const [routes, setRoutes] = useState<RouteDef[]>(props.routes ?? []);
  const [ruler, setRuler] = useState<Pt[]>([]);
  const [probe, setProbe] = useState<Pt | null>(null);
  const [az, setAz] = useState<Pt[]>([]);
  const [heightPts, setHeightPts] = useState<Pt[]>([]);
  const [drops, setDrops] = useState<FlowTrace[]>([]);
  const [scaleNow, setScaleNow] = useState<number>(props.scale ?? map.scale);
  const fromStep = useRef(false);

  const reset = () => {
    setCenter(props.center ?? [W / 2, H / 2]);
    setSpan(props.span ?? W);
    setLayers({ ...ALL_LAYERS, ...props.layers });
    setTool(props.tool ?? 'pan');
    setMarkers(props.markers ?? []);
    setRoutes(props.routes ?? []);
    setRuler([]);
    setProbe(null);
    setAz([]);
    setHeightPts([]);
    setDrops([]);
    setScaleNow(props.scale ?? map.scale);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpan(st.span);
        if (st.layers && typeof st.layers === 'object') setLayers({ ...ALL_LAYERS, ...props.layers, ...(st.layers as Partial<Layers>) });
        if (typeof st.tool === 'string') setTool(st.tool as Tool);
        if (Array.isArray(st.markers)) setMarkers(st.markers as MarkerDef[]);
        if (Array.isArray(st.routes)) setRoutes(st.routes as RouteDef[]);
        setRuler(Array.isArray(st.ruler) ? (st.ruler as Pt[]) : []);
        setProbe(Array.isArray(st.probe) ? (st.probe as unknown as Pt) : null);
        setAz(Array.isArray(st.azimuth) ? (st.azimuth as Pt[]) : []);
        setHeightPts(Array.isArray(st.heightPts) ? (st.heightPts as Pt[]) : []);
        if (Array.isArray(st.drops)) {
          setDrops((st.drops as Pt[]).map((p) => traceFlow(map.terrain, p)));
        } else {
          setDrops([]);
        }
        setScaleNow(typeof st.scale === 'number' && st.scale > 0 ? st.scale : (props.scale ?? map.scale));
      }),
    [],
  );

  const markerAt = (m: MarkerDef): Pt | null => (m.at ? m.at : m.grid ? map.fromGrid(m.grid.e, m.grid.n) : null);

  const draw = ({ ctx, view }: FrameInfo) => {
    // the view's scale comes from `span`, not from the hook's fitted ppm
    const v: View = { ...view, ppm: view.w / span, ox: center[0], oy: center[1] };
    viewNow.current = v;
    drawMap(ctx, v, map, layers);

    for (const r of routes) {
      ctx.save();
      ctx.strokeStyle = MAP.overlay2;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      if (r.dashed) ctx.setLineDash([8, 5]);
      strokePath(ctx, scr(v, r.points));
      ctx.restore();
    }
    for (const m of markers) {
      const p = markerAt(m);
      if (!p) continue;
      const [sx, sy] = toScreen(v, p[0], p[1]);
      marker(ctx, sx, sy, m.label ?? '');
    }
    if (ruler.length) {
      const s = scr(v, ruler);
      ctx.save();
      ctx.strokeStyle = MAP.overlay;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 4]);
      strokePath(ctx, s);
      ctx.setLineDash([]);
      ctx.fillStyle = MAP.overlay;
      for (const [x, y] of s) {
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (props.pick) {
      const [sx, sy] = toScreen(v, props.pick[0], props.pick[1]);
      marker(ctx, sx, sy, '', MAP.overlay2);
    }
    if (probe) {
      const [sx, sy] = toScreen(v, probe[0], probe[1]);
      ctx.save();
      ctx.strokeStyle = MAP.overlay;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx - 12, sy);
      ctx.lineTo(sx + 12, sy);
      ctx.moveTo(sx, sy - 12);
      ctx.lineTo(sx, sy + 12);
      ctx.stroke();
      ctx.restore();
    }
    if (az.length) {
      const [a, b] = az;
      const [ax, ay] = toScreen(v, a[0], a[1]);
      ctx.save();
      // north reference from A
      ctx.strokeStyle = MAP.grid;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax, ay - 70);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'צ', ax, ay - 80, { size: 12, weight: 700, color: MAP.grid });
      if (b) {
        const [bx, by] = toScreen(v, b[0], b[1]);
        ctx.strokeStyle = MAP.overlay;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        // the angle from north, clockwise: canvas angles run clockwise from +x, north is −π/2
        const deg = azimuth(a, b);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(ax, ay, 34, -Math.PI / 2, -Math.PI / 2 + (deg * Math.PI) / 180);
        ctx.stroke();
      }
      ctx.fillStyle = MAP.overlay;
      for (const p of az) {
        const [x, y] = toScreen(v, p[0], p[1]);
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (heightPts.length) {
      heightPts.forEach((p, idx) => {
        const [sx, sy] = toScreen(v, p[0], p[1]);
        marker(ctx, sx, sy, `${idx === 0 ? 'א' : 'ב'} (${Math.round(map.terrain.at(p[0], p[1]))})`, idx === 0 ? MAP.overlay : MAP.overlay2);
      });
    }
    if (drops.length) {
      const dropColors = ['#0d6efd', '#b82e5c', '#198754', '#d97706'];
      drops.forEach((tr, idx) => {
        const col = dropColors[idx % dropColors.length];
        const s = scr(v, tr.points);
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        strokePath(ctx, s);
        const [sx, sy] = s[0];
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = MAP.paper;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      });
    }
  };

  const viewNow = useRef<View | null>(null);
  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: W, worldHeight: H, animate: false });
  useEffect(invalidate, [center, span, layers, markers, routes, ruler, probe, az, heightPts, drops, props.pick]);

  // tasks: only the learner's own moves count
  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);
  useEffect(() => {
    if (fromStep.current) return;
    if (ruler.length >= 3 && pathLength(ruler) >= 800) done('measure-road');
  }, [ruler]);
  useEffect(() => {
    if (fromStep.current || !probe) return;
    const trig = map.features.points.find((p) => p.kind === 'trig');
    if (trig && dist(trig.at, probe) <= 60) done('probe-trig');
  }, [probe]);
  useEffect(() => {
    if (fromStep.current) return;
    if (az.length === 2 && dist(az[0], az[1]) >= 300) done('azimuth-any');
  }, [az]);
  useEffect(() => {
    if (fromStep.current || heightPts.length < 2) return;
    const dz = Math.abs(map.terrain.at(heightPts[1][0], heightPts[1][1]) - map.terrain.at(heightPts[0][0], heightPts[0][1]));
    if (dz >= 100) done('probe-height');
  }, [heightPts]);
  useEffect(() => {
    if (fromStep.current || drops.length < 2) return;
    const edges = new Set(drops.map((d) => d.exitEdge));
    if (edges.size >= 2) done('drop-two-basins');
  }, [drops]);

  // pointer: drag pans, a click uses the tool
  const drag = useRef<{ x: number; y: number; c: Pt; moved: boolean } | null>(null);
  const worldOf = (e: PointerEvent): Pt | null => {
    const v = viewNow.current;
    const c = canvasRef.current;
    if (!v || !c) return null;
    const r = c.getBoundingClientRect();
    return toWorld(v, e.clientX - r.left, e.clientY - r.top);
  };
  const clampCenter = (p: Pt): Pt => [Math.min(Math.max(p[0], 0), W), Math.min(Math.max(p[1], 0), H)];
  const onPointerDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, c: center, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const v = viewNow.current;
    if (!d || !v) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    setCenter(clampCenter([d.c[0] - dx / v.ppm, d.c[1] + dy / v.ppm]));
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const p = worldOf(e);
    if (!p || p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) return;
    fromStep.current = false;
    if (tool === 'ruler') setRuler((r) => [...r, p]);
    else if (tool === 'grid') setProbe(p);
    else if (tool === 'azimuth') setAz((a) => (a.length >= 2 ? [p] : [...a, p]));
    else if (tool === 'height') setHeightPts((pts) => (pts.length >= 2 ? [p] : [...pts, p]));
    else if (tool === 'drop') setDrops((ds) => [...ds.slice(-3), traceFlow(map.terrain, p)]);
    else if (props.onPick) props.onPick([Math.round(p[0]), Math.round(p[1])]);
  };
  const zoom = (f: number) => {
    fromStep.current = false;
    setSpan((s) => Math.min(W * 1.15, Math.max(400, s * f)));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = span / 10;
    const moves: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      setCenter((c) => clampCenter([c[0] + moves[e.key][0], c[1] + moves[e.key][1]]));
    } else if (e.key === '+' || e.key === '=') zoom(0.8);
    else if (e.key === '-') zoom(1.25);
  };

  const scale = scaleNow;
  const rulerM = pathLength(ruler);
  const probeGrid = probe ? map.toGrid(probe) : null;
  const azDeg = az.length === 2 ? azimuth(az[0], az[1]) : null;

  const readout = (
    <>
      {tool === 'ruler' && (
        <p>
          <span>אורך: </span>
          <b data-readout="ruler" data-metres={Math.round(rulerM)}>
            {fmtM(rulerM)}
          </b>
          <span> · במפה בקנה מידה </span>
          <bdi dir="ltr">1:{scale.toLocaleString('en-US')}</bdi>
          <span>: </span>
          <b data-readout="ruler-cm">
            <bdi dir="ltr">{mapCm(rulerM, scale).toFixed(1)}</bdi> ס״מ
          </b>
          {ruler.length === 0 && <span> · לחצו על המפה כדי להניח נקודות לאורך הדרך.</span>}
        </p>
      )}
      {tool === 'grid' && (
        <p>
          {probeGrid && props.gridReadout === false ? (
            <span>סימנתם נקודה. קראו את הקואורדינטות שלה מקווי הרשת.</span>
          ) : probeGrid ? (
            <>
              <span>מזרח </span>
              <b data-readout="grid" data-e={Math.floor(probeGrid.e)} data-n={Math.floor(probeGrid.n)}>
                <bdi dir="ltr">{Math.floor(probeGrid.e)}</bdi>
              </b>
              <span> · צפון </span>
              <b>
                <bdi dir="ltr">{Math.floor(probeGrid.n)}</bdi>
              </b>
              <span> · נ״צ: </span>
              <b data-readout="gridref">
                <bdi dir="ltr">{formatGridRef(probeGrid, props.digits ?? 4)}</bdi>
              </b>
            </>
          ) : (
            <span>לחצו על נקודה במפה כדי לקרוא את הקואורדינטות שלה.</span>
          )}
        </p>
      )}
      {tool === 'azimuth' && (
        <p>
          {azDeg !== null ? (
            <>
              <span>אזימוט: </span>
              <b data-readout="azimuth" data-deg={azDeg.toFixed(2)}>
                <bdi dir="ltr">{fmtDeg(azDeg)}</bdi>
              </b>
              <span> · </span>
              <b data-readout="mils">
                <bdi dir="ltr">{Math.round(degToMils(azDeg))}</bdi> אלפיות
              </b>
              <span> · אזימוט חוזר: </span>
              <b data-readout="back">
                <bdi dir="ltr">{fmtDeg(backAzimuth(azDeg))}</bdi>
              </b>
              <span> · מרחק: </span>
              <b data-readout="distance">{fmtM(dist(az[0], az[1]))}</b>
            </>
          ) : (
            <span>{az.length === 0 ? 'לחצו על נקודת המוצא.' : 'עכשיו לחצו על נקודת היעד.'}</span>
          )}
        </p>
      )}
      {tool === 'height' && (
        <p>
          {heightPts.length === 0 ? (
            <span>לחצו על נקודה במפה כדי לבדוק את הגובה והשיפוע שלה, ועל נקודה שנייה להפרש הגובה.</span>
          ) : heightPts.length === 1 ? (
            <>
              <span>גובה א: </span>
              <b data-readout="height-a">
                <bdi dir="ltr">{Math.round(map.terrain.at(heightPts[0][0], heightPts[0][1]))}</bdi> מ׳
              </b>
              <span> · שיפוע מקומי: </span>
              <b>
                <bdi dir="ltr">{Math.round(map.terrain.slopeAt(heightPts[0][0], heightPts[0][1]) * 100)}%</bdi> (
                <bdi dir="ltr">{Math.round(slopeDeg(map.terrain.slopeAt(heightPts[0][0], heightPts[0][1]), 1))}°</bdi>)
              </b>
              <span> · לחצו על נקודה ב להפרש גובה.</span>
            </>
          ) : (
            (() => {
              const za = map.terrain.at(heightPts[0][0], heightPts[0][1]);
              const zb = map.terrain.at(heightPts[1][0], heightPts[1][1]);
              const dz = Math.round(zb - za);
              const run = Math.round(dist(heightPts[0], heightPts[1]));
              return (
                <>
                  <span>א: </span>
                  <b>
                    <bdi dir="ltr">{Math.round(za)}</bdi> מ׳
                  </b>
                  <span> · ב: </span>
                  <b>
                    <bdi dir="ltr">{Math.round(zb)}</bdi> מ׳
                  </b>
                  <span> · הפרש: </span>
                  <b data-readout="height-diff">
                    <bdi dir="ltr">{dz >= 0 ? `+${dz}` : `${dz}`}</bdi> מ׳
                  </b>
                  <span> · מרחק אופקי: </span>
                  <b>{fmtM(run)}</b>
                </>
              );
            })()
          )}
        </p>
      )}
      {tool === 'drop' && (
        <p>
          {drops.length > 0 ? (
            (() => {
              const last = drops[drops.length - 1];
              return (
                <>
                  <span>הטיפה האחרונה: התחילה בגובה </span>
                  <b>
                    <bdi dir="ltr">{Math.round(last.startZ)}</bdi> מ׳
                  </b>
                  <span> · ירדה </span>
                  <b>
                    <bdi dir="ltr">{Math.round(last.drop)}</bdi> מ׳
                  </b>
                  <span> · יצאה מהקצה ה</span>
                  <b data-readout="drop-edge">{EDGE_HE[last.exitEdge]}</b>
                  <span>. (מוצגות עד 4 טיפות אחרונות.)</span>
                </>
              );
            })()
          ) : (
            <span>לחצו על כל נקודה במפה כדי לראות לאן תזרום טיפת גשם שנופלת שם.</span>
          )}
        </p>
      )}
    </>
  );

  const offered = props.tools && props.tools.length > 0 ? (['pan', ...props.tools.filter((t) => t !== 'pan')] as Tool[]) : [];
  const controls = (
    <>
      <div class="group" role="group" aria-label="כלים">
        {offered.map((t) => (
          <Toggle key={t} label={TOOL_LABEL[t]} on={tool === t} onChange={() => (fromStep.current = false, setTool(t))} />
        ))}
        <button type="button" class="toggle" onClick={() => zoom(0.8)} aria-label="התקרבות">
          +
        </button>
        <button type="button" class="toggle" onClick={() => zoom(1.25)} aria-label="התרחקות">
          −
        </button>
        {(ruler.length > 0 || az.length > 0 || probe || heightPts.length > 0 || drops.length > 0) && (
          <button type="button" class="toggle" onClick={() => (setRuler([]), setAz([]), setProbe(null), setHeightPts([]), setDrops([]))}>
            ניקוי מדידה
          </button>
        )}
      </div>
      {props.layerChips && props.layerChips.length > 0 && (
        <div class="group" role="group" aria-label="שכבות">
          {props.layerChips.map((k) => (
            <Toggle key={k} label={LAYER_LABEL[k] ?? k} on={layers[k]} onChange={(on) => setLayers((l) => ({ ...l, [k]: on }))} />
          ))}
        </div>
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const live =
    tool === 'ruler' ? `אורך המדידה ${fmtM(rulerM)}` : tool === 'grid' && probeGrid && props.gridReadout !== false ? `נ״צ ${formatGridRef(probeGrid, props.digits ?? 4)}` : azDeg !== null ? `אזימוט ${fmtDeg(azDeg)}` : '';

  return (
    <div class="topomap">
      <SimShell
        fig={props.id}
        label={props.alt ?? 'מפה טופוגרפית מחוללת: קווי גובה, ואדיות, דרכים, יישובים ורשת קואורדינטות'}
        canvasRef={canvasRef}
        aspect={W / H}
        readout={tool !== 'pan' ? readout : undefined}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor={tool === 'pan' && !props.onPick ? 'grab' : 'crosshair'}
      />
      {props.legend && <Legend areas={layers.areas} trails={layers.trails} />}
    </div>
  );
}

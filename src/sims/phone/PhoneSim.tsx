/**
 * PhoneSim: lesson 10.2, the phone on a hike. A phone-shaped frame shows the generated map as a map app would: the
 * position dot with its GPS error circle, map tiles only where there is a (simulated) cell signal or a downloaded area,
 * the route, a recorded track. Three modes: 'offline' (download an area that covers the whole route), 'battery' (a plan
 * on the reader's own numbers) and 'share' (a location message, only from a place with coverage).
 *
 * EVERY NUMBER IS A COURSE MODEL (src/terrain/phone.ts; the figures of the lesson come from scripts/phone-facts.ts).
 * Coverage is a SIMPLIFIED model: range plus line of sight to one antenna. It is not a network and says nothing of any
 * real carrier. The battery has NO default drain: the reader enters their own measured figures. The figure says both
 * on its face.
 *
 * Use:   <Spread fig="fig-10-2a" … figure={PhoneSim} figureProps={{ mode: 'offline', route: { points: ['village-1', 'trig'] }, tasks: ['offline-ready'] }}>
 *        <Step fig="fig-10-2a" set={{ t: 40, showCoverage: true }}>
 * The canvas is LTR; Hebrew text stays outside it.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional except `id`)
 *   preset      map preset (src/terrain/presets.ts). Default 'hills'.
 *   mode        'offline' | 'battery' | 'share'. Default 'offline'.
 *   route       { points: (Pt | landmark id)[], follow?: (way id | null)[] }: the planned route, walked in its Naismith
 *               time (src/terrain/phone.ts routeTimeline). Default: none (the position is the free point only).
 *   startMin    the clock at departure, minutes after midnight (the time shown and written in the message). Default 480.
 *   env         GPS surroundings of lesson 3.5: 'open' | 'forest' | 'canyon' | 'urban'. Default 'open'.
 *   satellites  satellites in view. Default 6 (lesson 3.5's figure). Under 4 there is no fix and no dot.
 *   rect        a downloaded area at the start: [x0, y0, x1, y1], metres from the sheet's SW corner. Default none.
 *   battery     the starting inputs of the battery form: { startPct, drainPctPerHour, hours, reservePct, bankPct,
 *               lowDrainPctPerHour, lowHours }. Defaults: start 100, hours the route's time; every other field empty.
 *   showCoverage  tint the cells with coverage in the model. Default false (the reader finds them by walking).
 *   trackEveryM recorded track: a point every this many metres. Default 50 (src/terrain/phone.ts TRACK_EVERY_M).
 *   center, span  the map's centre and width of ground, metres. Defaults: the route's box (the sheet without a route).
 *   tasks       task ids (below)
 *   alt         accessible description
 *
 * STEP-SETTABLE KEYS: mode, t (minutes of walking), at (a free position: tapping the map in 'share'), rect
 * ([x0, y0, x1, y1] or null), showCoverage, center, span, battery (an object as above), recording (boolean).
 * A step never ticks a task.
 *
 * READOUTS carry data-readout = "coverage" (data-covered yes|no, data-reason, data-distance), "tiles" (data-state
 * online|offline|none), "gps" (data-metres, or data-fix="no"), "clock" (data-minutes), "route-coverage" (data-covered-m,
 * data-uncovered-m, data-share, data-longest-gap), "offline-area" (data-km2), "offline-route" (data-covers yes|no,
 * data-outside-m, data-worst-m, data-blank-m: metres of the route with no tiles), "battery-level" (data-pct),
 * "battery-end" (data-pct, data-stays yes|no), "battery-hours" (data-hours), "track" (data-points, data-metres),
 * "share" (data-text).
 *
 * TASKS (ticked only by the learner's own moves)
 *   offline-ready     the downloaded area covers the whole route, with its margin (OFFLINE_MARGIN_M)
 *   battery-plan      a plan on the reader's own inputs that ends at or above the reserve they entered
 *   share-in-coverage the location message is sent from a place with coverage the reader moved to
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { motionAllowed } from '~/progress/settings';
import { toScreen, toWorld, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, WideSlider, type TaskDef } from '~/sims/core/SimShell';
import { buildMap, type GeneratedMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import type { Pt } from '~/terrain/geo';
import type { GpsEnv } from '~/terrain/compass';
import { landmarkById } from '~/terrain/orientation';
import { clock, type RoutePlan } from '~/terrain/route';
import { ALL_LAYERS, drawMap, type Layers } from '~/sims/map/draw';
import {
  COVERAGE_RANGE_M,
  GPS_SATELLITES_DEFAULT,
  OFFLINE_MARGIN_M,
  TRACK_EVERY_M,
  antennaOf,
  batteryInputProblem,
  batteryLevelAt,
  batteryPlan,
  coverageAlong,
  coverageAt,
  coverageGrid,
  gpsFix,
  offlineCovers,
  positionAt,
  recordTrack,
  rectAreaKm2,
  rectContains,
  rectOf,
  routeTimeline,
  shareMessage,
  tileState,
  type BatteryInput,
  type Rect,
} from '~/terrain/phone';

export type PhoneMode = 'offline' | 'battery' | 'share';

export interface BatteryInit {
  startPct?: number;
  drainPctPerHour?: number;
  hours?: number;
  reservePct?: number;
  bankPct?: number;
  lowDrainPctPerHour?: number;
  lowHours?: number;
}

export interface PhoneSimProps {
  id: string;
  preset?: PresetName;
  mode?: PhoneMode;
  route?: { points: (Pt | string)[]; follow?: (string | null)[] };
  startMin?: number;
  env?: GpsEnv;
  satellites?: number;
  rect?: [number, number, number, number];
  battery?: BatteryInit;
  showCoverage?: boolean;
  trackEveryM?: number;
  center?: Pt;
  span?: number;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'offline-ready': `הורידו אזור שמכיל את כל המסלול, עם שוליים של ${OFFLINE_MARGIN_M} מ׳ מכל צד.`,
  'battery-plan': 'הזינו צריכה משלכם, כך שהסוללה בסוף המסלול תישאר מעל הרזרבה שבחרתם.',
  'share-in-coverage': 'חפשו, בהקשה על המפה, מקום שיש בו כיסוי, ושלחו משם את המיקום.',
};

const MODE_HE: Record<PhoneMode, string> = { offline: 'מפה בלי רשת', battery: 'סוללה', share: 'שליחת מיקום' };
const REASON_HE: Record<string, string> = {
  covered: 'יש כיסוי',
  range: 'רחוק מדי מהאנטנה',
  blocked: 'ההר חוסם את הקו אל האנטנה',
  'off-sheet': 'מחוץ למפה',
  'no-mast': 'אין אנטנה במפה',
};
const TILE_HE = { online: 'אריחי מפה מהרשת', offline: 'אריחי מפה מהאזור שהורד', none: 'מפה ריקה: אין כיסוי ואין הורדה' } as const;

/** Each press of "expand" or "shrink" moves every side of the downloaded rectangle by this much, metres. */
const RECT_STEP_M = 250;
/** Smallest rectangle a drag may leave, metres. */
const RECT_MIN_M = 50;
/** Map zoom per press, and its limits as ground across the phone screen, metres. */
const ZOOM_STEP = 1.4;
const SPAN_MIN_M = 1200;
const SPAN_MAX_M = 8000;
/** Time sampling of the recorded track, minutes. */
const TRACK_DT_MIN = 0.25;
/** Playing the walk: ticks per whole route, and their period, ms. */
const PLAY_TICKS = 120;
const PLAY_MS = 50;
/** Keyboard step of the free position in 'share', metres. */
const KEY_STEP_M = 50;

const r0 = (x: number) => Math.round(x);
const fmtM = (m: number) => (m >= 1000 ? `${(Math.round(m / 10) / 100).toLocaleString('he-IL')} ק״מ` : `${r0(m)} מ׳`);
const num = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));

const resolve = (m: GeneratedMap, p: Pt | string): Pt =>
  typeof p === 'string' ? (landmarkById(m, p)?.at ?? [m.terrain.width / 2, m.terrain.height / 2]) : p;

const clampPt = (m: GeneratedMap, p: Pt): Pt => [Math.max(0, Math.min(m.terrain.width, p[0])), Math.max(0, Math.min(m.terrain.height, p[1]))];

const LAYERS: Layers = { ...ALL_LAYERS, gridLabels: false };
const mapImages = new WeakMap<GeneratedMap, { key: string; c: HTMLCanvasElement }>();
function mapImage(m: GeneratedMap, v: View): HTMLCanvasElement {
  const key = `${v.ox}|${v.oy}|${v.ppm}|${v.w}|${v.h}|${v.dpr}`;
  const hit = mapImages.get(m);
  if (hit && hit.key === key) return hit.c;
  const c = document.createElement('canvas');
  c.width = Math.round(v.w * v.dpr);
  c.height = Math.round(v.h * v.dpr);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  drawMap(ctx, v, m, LAYERS);
  mapImages.set(m, { key, c });
  return c;
}

interface Layout {
  phone: { x: number; y: number; w: number; h: number };
  status: { x: number; y: number; w: number; h: number };
  map: { x: number; y: number; w: number; h: number };
}
const STATUS_H = 26;
const layout = (w: number, h: number): Layout => {
  const pad = 8;
  const bezel = 10;
  const ph = h - 2 * pad;
  const pw = Math.min(w - 2 * pad, ph * 0.56);
  const px = (w - pw) / 2;
  const sx = px + bezel;
  const sy = pad + bezel;
  const sw = pw - 2 * bezel;
  const sh = ph - 2 * bezel;
  return {
    phone: { x: px, y: pad, w: pw, h: ph },
    status: { x: sx, y: sy, w: sw, h: STATUS_H },
    map: { x: sx, y: sy + STATUS_H, w: sw, h: sh - STATUS_H },
  };
};

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const toRect = (r: [number, number, number, number] | null | undefined): Rect | null => (r ? rectOf([r[0], r[1]], [r[2], r[3]]) : null);

export default function PhoneSim(props: PhoneSimProps) {
  const [preset] = useState<PresetName>(props.preset && isPreset(props.preset) ? props.preset : 'hills');
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const [mode, setMode] = useState<PhoneMode>(props.mode ?? 'offline');
  const startMin = props.startMin ?? 480;
  const trackEvery = props.trackEveryM ?? TRACK_EVERY_M;
  const env: GpsEnv = props.env ?? 'open';
  const satellites = props.satellites ?? GPS_SATELLITES_DEFAULT;

  const tl = useMemo(() => {
    if (!props.route) return null;
    const plan: RoutePlan = { points: props.route.points.map((p) => resolve(map, p)), follow: props.route.follow ?? undefined };
    return routeTimeline(map, plan);
  }, [map]);
  const routeMin = tl?.minutes ?? 0;

  const [t, setT] = useState(0);
  const [free, setFree] = useState<Pt | null>(null);
  const [rect, setRect] = useState<Rect | null>(toRect(props.rect));
  const [draft, setDraft] = useState<Rect | null>(null);
  const [dl, setDl] = useState(false);
  const [showCov, setShowCov] = useState(props.showCoverage ?? false);
  const [recFrom, setRecFrom] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [centerOv, setCenterOv] = useState<Pt | null>(props.center ?? null);
  const [spanOv, setSpanOv] = useState<number | null>(props.span ?? null);
  const bi = props.battery ?? {};
  const [bat, setBat] = useState<Record<keyof BatteryInit, string>>({
    startPct: String(bi.startPct ?? 100),
    drainPctPerHour: bi.drainPctPerHour !== undefined ? String(bi.drainPctPerHour) : '',
    hours: bi.hours !== undefined ? String(bi.hours) : tl ? String(Math.round(tl.minutes / 6) / 10) : '',
    reservePct: bi.reservePct !== undefined ? String(bi.reservePct) : '',
    bankPct: bi.bankPct !== undefined ? String(bi.bankPct) : '',
    lowDrainPctPerHour: bi.lowDrainPctPerHour !== undefined ? String(bi.lowDrainPctPerHour) : '',
    lowHours: bi.lowHours !== undefined ? String(bi.lowHours) : '',
  });
  const movedByLearner = useRef(false);
  const drag = useRef<{ a: Pt } | null>(null);
  const frameRef = useRef<{ mapRect: Layout['map']; v0: View } | null>(null);

  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);

  const reset = () => {
    setMode(props.mode ?? 'offline');
    setT(0);
    setFree(null);
    setRect(toRect(props.rect));
    setDraft(null);
    setDl(false);
    setShowCov(props.showCoverage ?? false);
    setRecFrom(null);
    setPlaying(false);
    setMessage(null);
    setZoom(1);
    setCenterOv(props.center ?? null);
    setSpanOv(props.span ?? null);
    movedByLearner.current = false;
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.mode === 'string' && st.mode in MODE_HE) setMode(st.mode as PhoneMode);
        if (typeof st.t === 'number') {
          setT(Math.max(0, Math.min(routeMin, st.t)));
          setFree(null);
        }
        if (Array.isArray(st.at)) setFree(clampPt(map, st.at as unknown as Pt));
        if (Array.isArray(st.rect)) setRect(toRect(st.rect as unknown as [number, number, number, number]));
        else if (st.rect === null) setRect(null);
        if (typeof st.showCoverage === 'boolean') setShowCov(st.showCoverage);
        if (Array.isArray(st.center)) setCenterOv(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpanOv(st.span);
        if (typeof st.recording === 'boolean') setRecFrom(st.recording ? (typeof st.t === 'number' ? st.t : t) : null);
        if (st.battery && typeof st.battery === 'object') {
          const b = st.battery as BatteryInit;
          setBat((cur) => {
            const next = { ...cur };
            for (const k of Object.keys(next) as (keyof BatteryInit)[]) if (b[k] !== undefined) next[k] = String(b[k]);
            return next;
          });
        }
        setMessage(null);
      }),
    [map, routeMin],
  );

  // playing the walk
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setT((cur) => {
        const nxt = cur + routeMin / PLAY_TICKS;
        if (nxt >= routeMin) {
          setPlaying(false);
          return routeMin;
        }
        return nxt;
      });
    }, PLAY_MS);
    return () => clearInterval(id);
  }, [playing, routeMin]);

  // ------------------------------------------------------------------------------------------------------------
  // derived

  const pos: Pt = free ?? (tl ? positionAt(tl, t) : [map.terrain.width / 2, map.terrain.height / 2]);
  const cov = useMemo(() => coverageAt(map, pos), [map, pos[0], pos[1]]);
  const tiles = tileState(map, pos, rect);
  const fix = gpsFix(env, satellites);
  const grid = useMemo(() => coverageGrid(map), [map]);
  const alongRoute = useMemo(() => (tl ? coverageAlong(map, tl.path) : null), [map, tl]);
  /** per 10 m of the route: has coverage? (for the metres with a blank map under the current download) */
  const routeSamples = useMemo(() => {
    if (!tl) return [];
    return recordTrack(tl.path, 10).map((p) => ({ p, covered: coverageAt(map, p).covered }));
  }, [map, tl]);
  const offline = useMemo(() => (tl ? offlineCovers(rect, tl.path) : null), [rect, tl]);
  const blankM = useMemo(() => (tl ? routeSamples.filter((s) => !s.covered && !(rect && rectContains(rect, s.p))).length * 10 : 0), [routeSamples, rect, tl]);

  const trackPts = useMemo(() => {
    if (recFrom === null || !tl || free) return [];
    const samples: { at: Pt }[] = [];
    for (let m = Math.min(recFrom, t); m < t + 1e-9; m += TRACK_DT_MIN) samples.push({ at: positionAt(tl, m) });
    samples.push({ at: positionAt(tl, t) });
    return recordTrack(samples, trackEvery);
  }, [recFrom, t, tl, free, trackEvery]);
  const trackLen = useMemo(() => trackPts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - trackPts[i - 1][0], p[1] - trackPts[i - 1][1]) : 0), 0), [trackPts]);

  const batInput: BatteryInput | null = useMemo(() => {
    const startPct = num(bat.startPct);
    const drain = num(bat.drainPctPerHour);
    const hours = num(bat.hours);
    const reserve = num(bat.reservePct);
    if (startPct === undefined || drain === undefined || hours === undefined || reserve === undefined) return null;
    return {
      startPct,
      drainPctPerHour: drain,
      hours,
      reservePct: reserve,
      bankPct: num(bat.bankPct),
      lowDrainPctPerHour: num(bat.lowDrainPctPerHour),
      lowHours: num(bat.lowHours),
    };
  }, [bat]);
  const batProblem = batInput ? batteryInputProblem(batInput) : null;
  const plan = batInput && !batProblem ? batteryPlan(batInput) : null;
  const level = batInput && !batProblem ? batteryLevelAt(batInput, t / 60) : null;

  // view
  const view = useMemo(() => {
    const W = map.terrain.width;
    const H = map.terrain.height;
    const pts = tl ? tl.path : [];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const box = pts.length ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } : { x0: 0, x1: W, y0: 0, y1: H };
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    const padM = Math.max(400, 0.2 * Math.max(bw, bh));
    return {
      center: centerOv ?? ([(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2] as Pt),
      bw: bw + 2 * padM,
      bh: bh + 2 * padM,
    };
  }, [map, tl, centerOv]);

  // ------------------------------------------------------------------------------------------------------------
  // drawing

  const draw = ({ ctx, view: cv }: FrameInfo) => {
    const L = layout(cv.w, cv.h);
    const mr = L.map;
    const ppm0 = spanOv ? mr.w / spanOv : Math.min(mr.w / view.bw, mr.h / view.bh);
    const ppm = Math.max(mr.w / SPAN_MAX_M, Math.min(mr.w / SPAN_MIN_M, ppm0 * (spanOv ? 1 : zoom)));
    const v0: View = { w: mr.w, h: mr.h, dpr: cv.dpr, ppm, ox: view.center[0], oy: view.center[1] };
    frameRef.current = { mapRect: mr, v0 };

    // the phone
    ctx.fillStyle = '#1c1c1e';
    roundRect(ctx, L.phone.x, L.phone.y, L.phone.w, L.phone.h, 22);
    ctx.fill();
    ctx.fillStyle = '#f4f4f2';
    roundRect(ctx, L.status.x, L.status.y, L.status.w, L.status.h + mr.h, 12);
    ctx.fill();

    // status bar: time, signal, battery
    const sy = L.status.y + L.status.h / 2;
    ctx.fillStyle = '#222';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(clock(startMin + t), L.status.x + 10, sy);
    // signal: four bars, all filled with coverage, outlined without it (the model has no strength)
    const bx = L.status.x + L.status.w * 0.62;
    for (let i = 0; i < 4; i++) {
      const bh = 4 + i * 3;
      const x = bx + i * 7;
      ctx.beginPath();
      ctx.rect(x, sy + 7 - bh, 5, bh);
      if (cov.covered) {
        ctx.fillStyle = '#222';
        ctx.fill();
      } else {
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    if (!cov.covered) {
      ctx.strokeStyle = '#c62f6b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx - 3, sy + 8);
      ctx.lineTo(bx + 31, sy - 8);
      ctx.stroke();
    }
    // battery
    const batX = L.status.x + L.status.w * 0.24;
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(batX, sy - 6, 24, 12);
    ctx.fillStyle = '#222';
    ctx.fillRect(batX + 24, sy - 3, 2, 6);
    if (level !== null) {
      ctx.fillStyle = level < (batInput?.reservePct ?? 0) ? '#c62f6b' : '#2f8f5b';
      ctx.fillRect(batX + 1.5, sy - 4.5, (21 * Math.min(100, level)) / 100, 9);
      ctx.fillStyle = '#222';
      ctx.textAlign = 'left';
      ctx.fillText(`${r0(level)}%`, batX + 32, sy);
    } else {
      ctx.fillStyle = '#222';
      ctx.textAlign = 'left';
      ctx.fillText('—', batX + 32, sy);
    }

    // the map area
    ctx.save();
    ctx.beginPath();
    ctx.rect(mr.x, mr.y, mr.w, mr.h);
    ctx.clip();
    ctx.translate(mr.x, mr.y);
    ctx.fillStyle = '#d9d9d6';
    ctx.fillRect(0, 0, mr.w, mr.h);

    // tiles: the map is shown only over covered cells and the downloaded rectangle
    ctx.save();
    ctx.beginPath();
    const live = draft ?? rect;
    if (live) {
      const [ax, ay] = toScreen(v0, live.x0, live.y1);
      const [bx2, by2] = toScreen(v0, live.x1, live.y0);
      ctx.rect(ax, ay, bx2 - ax, by2 - ay);
    }
    const cs = grid.step;
    for (let j = 0; j < grid.ny; j++) {
      for (let i = 0; i < grid.nx; i++) {
        if (!grid.covered[i + j * grid.nx]) continue;
        const [x0, y0] = toScreen(v0, i * cs, (j + 1) * cs);
        const w = cs * ppm;
        if (x0 > mr.w || y0 > mr.h || x0 + w < 0 || y0 + w < 0) continue;
        ctx.rect(x0, y0, w + 0.5, w + 0.5);
      }
    }
    ctx.clip();
    ctx.drawImage(mapImage(map, v0), 0, 0, mr.w, mr.h);
    ctx.restore();

    if (showCov) {
      ctx.fillStyle = 'rgba(25, 135, 84, 0.22)';
      for (let j = 0; j < grid.ny; j++) {
        for (let i = 0; i < grid.nx; i++) {
          if (!grid.covered[i + j * grid.nx]) continue;
          const [x0, y0] = toScreen(v0, i * cs, (j + 1) * cs);
          ctx.fillRect(x0, y0, cs * ppm + 0.5, cs * ppm + 0.5);
        }
      }
      const a = antennaOf(map);
      if (a) {
        const [ax, ay] = toScreen(v0, a.at[0], a.at[1]);
        ctx.strokeStyle = 'rgba(25, 135, 84, 0.7)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(ax, ay, COVERAGE_RANGE_M * ppm, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#146c43';
        ctx.beginPath();
        ctx.moveTo(ax, ay - 8);
        ctx.lineTo(ax - 6, ay + 5);
        ctx.lineTo(ax + 6, ay + 5);
        ctx.closePath();
        ctx.fill();
      }
    }

    // the downloaded area's edge, the draft
    const edge = draft ?? rect;
    if (edge) {
      const [ax, ay] = toScreen(v0, edge.x0, edge.y1);
      const [bx2, by2] = toScreen(v0, edge.x1, edge.y0);
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 1.6;
      ctx.setLineDash(draft ? [4, 3] : []);
      ctx.strokeRect(ax, ay, bx2 - ax, by2 - ay);
      ctx.setLineDash([]);
    }

    // the route (dashed) and the recorded track (solid)
    if (tl) {
      ctx.strokeStyle = '#7a2e8e';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      tl.path.forEach((p, i) => {
        const [x, y] = toScreen(v0, p[0], p[1]);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (trackPts.length > 1) {
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      trackPts.forEach((p, i) => {
        const [x, y] = toScreen(v0, p[0], p[1]);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }

    // the position: error circle and dot (GPS: from satellites, not from the antenna)
    if (fix.hasFix) {
      const [px, py] = toScreen(v0, pos[0], pos[1]);
      const er = Math.max(6, fix.errorMetres * ppm);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, er, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // the phone's glass edge over the map
    ctx.strokeStyle = '#1c1c1e';
    ctx.lineWidth = 1;
    ctx.strokeRect(mr.x + 0.5, mr.y + 0.5, mr.w - 1, mr.h - 1);
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [map, pos[0], pos[1], t, rect, draft, showCov, trackPts, level, cov.covered, fix.hasFix, zoom, view, spanOv, grid, startMin]);

  // ------------------------------------------------------------------------------------------------------------
  // the reader's moves

  const learnerMoved = () => {
    movedByLearner.current = true;
    setMessage(null);
  };
  const setTime = (v: number) => {
    learnerMoved();
    setFree(null);
    setT(v);
  };
  const checkOffline = (r: Rect | null) => {
    if (tl && offlineCovers(r, tl.path).covers) done('offline-ready');
  };
  const applyRect = (r: Rect | null) => {
    const bounded = r
      ? { x0: Math.max(0, r.x0), y0: Math.max(0, r.y0), x1: Math.min(map.terrain.width, r.x1), y1: Math.min(map.terrain.height, r.y1) }
      : null;
    setRect(bounded);
    checkOffline(bounded);
  };
  const routeBox = (): Rect | null => {
    if (!tl) return null;
    const xs = tl.path.map((p) => p[0]);
    const ys = tl.path.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const grow = (by: number) => {
    const base = rect ?? routeBox() ?? { x0: pos[0], y0: pos[1], x1: pos[0], y1: pos[1] };
    const r = { x0: base.x0 - by, y0: base.y0 - by, x1: base.x1 + by, y1: base.y1 + by };
    if (r.x1 - r.x0 < RECT_MIN_M || r.y1 - r.y0 < RECT_MIN_M) return;
    learnerMoved();
    applyRect(r);
  };
  const doShare = () => {
    if (!cov.covered) return;
    const s = shareMessage(map, pos, startMin + t);
    setMessage(s.text);
    if (movedByLearner.current) done('share-in-coverage');
  };
  const setBatField = (k: keyof BatteryInit, v: string) => {
    learnerMoved();
    const next = { ...bat, [k]: v };
    setBat(next);
    const i: BatteryInput | null =
      num(next.startPct) !== undefined && num(next.drainPctPerHour) !== undefined && num(next.hours) !== undefined && num(next.reservePct) !== undefined
        ? {
            startPct: num(next.startPct)!,
            drainPctPerHour: num(next.drainPctPerHour)!,
            hours: num(next.hours)!,
            reservePct: num(next.reservePct)!,
            bankPct: num(next.bankPct),
            lowDrainPctPerHour: num(next.lowDrainPctPerHour),
            lowHours: num(next.lowHours),
          }
        : null;
    if (i && !batteryInputProblem(i) && batteryPlan(i).stays) done('battery-plan');
  };
  const toggleRecord = () => {
    learnerMoved();
    setRecFrom((cur) => (cur === null ? t : null));
  };
  const play = () => {
    learnerMoved();
    if (!tl) return;
    if (!motionAllowed()) {
      setFree(null);
      setT(routeMin);
      return;
    }
    if (t >= routeMin) setT(0);
    setFree(null);
    setPlaying((p) => !p);
  };

  const local = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const worldOf = (e: PointerEvent): Pt | null => {
    const f = frameRef.current;
    if (!f) return null;
    const [x, y] = local(e);
    if (x < f.mapRect.x || y < f.mapRect.y || x > f.mapRect.x + f.mapRect.w || y > f.mapRect.y + f.mapRect.h) return null;
    return clampPt(map, toWorld(f.v0, x - f.mapRect.x, y - f.mapRect.y) as unknown as Pt);
  };
  const onPointerDown = (e: PointerEvent) => {
    const p = worldOf(e);
    if (!p) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    if (dl) {
      drag.current = { a: p };
      setDraft(rectOf(p, p));
    } else if (mode === 'share') {
      learnerMoved();
      setPlaying(false);
      setFree(p);
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current) return;
    const p = worldOf(e);
    if (p) setDraft(rectOf(drag.current.a, p));
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    const d = draft;
    drag.current = null;
    setDraft(null);
    if (d && d.x1 - d.x0 >= RECT_MIN_M && d.y1 - d.y0 >= RECT_MIN_M) {
      learnerMoved();
      applyRect(d);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (mode !== 'share') return;
    const d: Record<string, Pt> = { ArrowUp: [0, KEY_STEP_M], ArrowDown: [0, -KEY_STEP_M], ArrowLeft: [-KEY_STEP_M, 0], ArrowRight: [KEY_STEP_M, 0] };
    const k = d[e.key];
    if (!k) return;
    e.preventDefault();
    learnerMoved();
    setPlaying(false);
    setFree(clampPt(map, [pos[0] + k[0], pos[1] + k[1]]));
  };

  // ------------------------------------------------------------------------------------------------------------
  // readout and controls

  const covText = cov.covered ? 'יש כיסוי' : `אין כיסוי (${REASON_HE[cov.reason]})`;
  const readout = (
    <div class="phone-panel">
      <p class="phone-note">
        הכיסוי כאן הוא <b>מודל פשוט של הקורס</b>: טווח וקו ראייה אל אנטנה אחת. הוא לא רשת סלולרית אמיתית.
      </p>
      <p>
        <span>כיסוי במקומכם: </span>
        <b data-readout="coverage" data-covered={cov.covered ? 'yes' : 'no'} data-reason={cov.reason} data-distance={r0(cov.distance)}>
          {covText}
        </b>
        <span> · {fmtM(cov.distance)} מהאנטנה · </span>
        <b data-readout="tiles" data-state={tiles}>
          {TILE_HE[tiles]}
        </b>
      </p>
      <p>
        <span>מיקום (GPS, מלוויינים ולא מהאנטנה): </span>
        {fix.hasFix ? (
          <b data-readout="gps" data-metres={fix.errorMetres}>
            עיגול שגיאה של כ-{fix.errorMetres} מ׳
          </b>
        ) : (
          <b data-readout="gps" data-fix="no">
            אין מיקום: {fix.statusHe}
          </b>
        )}
        <span> · </span>
        <b data-readout="clock" data-minutes={r0(startMin + t)}>
          {clock(startMin + t)}
        </b>
      </p>
      {alongRoute && (
        <p>
          <span>לאורך המסלול: </span>
          <b
            data-readout="route-coverage"
            data-covered-m={r0(alongRoute.coveredM)}
            data-uncovered-m={r0(alongRoute.uncoveredM)}
            data-share={Math.round(alongRoute.share * 100)}
            data-longest-gap={r0(alongRoute.longestGapM)}
          >
            {Math.round(alongRoute.share * 100)}% עם כיסוי ({fmtM(alongRoute.coveredM)} מתוך {fmtM(alongRoute.length)}); הפער הארוך ביותר {fmtM(alongRoute.longestGapM)}
          </b>
        </p>
      )}
      {mode === 'offline' && (
        <p>
          <span>האזור שהורד: </span>
          <b data-readout="offline-area" data-km2={rect ? Math.round(rectAreaKm2(rect) * 100) / 100 : 0}>
            {rect ? `${(Math.round(rectAreaKm2(rect) * 10) / 10).toLocaleString('he-IL')} קמ״ר` : 'עדיין לא הורד אזור'}
          </b>
          {offline && (
            <>
              <span> · </span>
              <b
                data-readout="offline-route"
                data-covers={offline.covers ? 'yes' : 'no'}
                data-outside-m={r0(offline.outsideM)}
                data-worst-m={Number.isFinite(offline.worstM) ? r0(offline.worstM) : -1}
                data-blank-m={blankM}
              >
                {offline.covers ? `האזור מכיל את כל המסלול (שוליים ${OFFLINE_MARGIN_M} מ׳)` : `${fmtM(offline.outsideM)} מהמסלול מחוץ לאזור (או בשוליו)`}
              </b>
              <span> · מפה ריקה לאורך {fmtM(blankM)} מהמסלול</span>
            </>
          )}
        </p>
      )}
      {mode === 'battery' && (
        <p>
          {plan && batInput ? (
            <>
              <span>טעינה כאן: </span>
              <b data-readout="battery-level" data-pct={level === null ? '' : r0(level)}>
                {level === null ? '—' : `${r0(level)}%`}
              </b>
              <span> · בסוף ({plan.highHours + plan.lowHours} ש׳): </span>
              <b data-readout="battery-end" data-pct={Math.round(plan.endPct * 10) / 10} data-stays={plan.stays ? 'yes' : 'no'}>
                {plan.diesAfterHours !== null
                  ? `0% — הטלפון כבה אחרי כ-${Math.round(plan.diesAfterHours * 10) / 10} שעות, לפני סוף הטיול`
                  : `${Math.round(plan.endPct * 10) / 10}% — ${plan.stays ? 'נשארת מעל הרזרבה' : 'יורדת מתחת לרזרבה'} (${batInput.reservePct}%)`}
              </b>
              <span> · שעות עד הרזרבה: </span>
              <b data-readout="battery-hours" data-hours={Number.isFinite(plan.hoursAvailable) ? Math.round(plan.hoursAvailable * 10) / 10 : 'inf'}>
                {Number.isFinite(plan.hoursAvailable) ? (Math.round(plan.hoursAvailable * 10) / 10).toLocaleString('he-IL') : 'ללא הגבלה'}
              </b>
            </>
          ) : (
            <span>
              {batProblem
                ? 'אחד המספרים אינו תקין: מספר אפס או יותר, ועד 100% בתחילת הדרך.'
                : 'הזינו צריכה לשעה ורזרבה כדי לראות תוצאה. אין כאן ערך מוכן: מודדים בטלפון שלכם.'}
            </span>
          )}
        </p>
      )}
      {recFrom !== null && (
        <p>
          <b data-readout="track" data-points={trackPts.length} data-metres={r0(trackLen)}>
            מוקלט: {trackPts.length} נקודות, {fmtM(trackLen)}
          </b>
        </p>
      )}
      {message && (
        <p class="phone-msg">
          <span>ההודעה שנשלחה: </span>
          <b data-readout="share" data-text={message}>
            {message}
          </b>
        </p>
      )}
    </div>
  );

  const field = (k: keyof BatteryInit, label: string, hint?: string) => (
    <label class="phone-field">
      <span class="phone-field-label">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        dir="ltr"
        min={0}
        step="any"
        value={bat[k]}
        aria-describedby={hint ? `${props.id}-${k}-hint` : undefined}
        onInput={(e) => setBatField(k, (e.target as HTMLInputElement).value)}
      />
      {hint && (
        <span class="phone-hint" id={`${props.id}-${k}-hint`}>
          {hint}
        </span>
      )}
    </label>
  );

  const controls = (
    <div class="phone-panel">
      <div class="group" role="group" aria-label="מצב">
        {(Object.keys(MODE_HE) as PhoneMode[]).map((md) => (
          <Toggle
            key={md}
            label={MODE_HE[md]}
            on={mode === md}
            onChange={() => {
              setMode(md);
              setMessage(null);
              setDl(false);
            }}
          />
        ))}
      </div>
      {tl && (
        <>
          <WideSlider label="זמן בהליכה" value={Math.round(t)} min={0} max={Math.max(1, Math.ceil(routeMin))} step={1} format={(v) => `${v} דק׳`} onChange={setTime} />
          <div class="group" role="group" aria-label="הליכה והקלטה">
            <button type="button" class="toggle" onClick={play}>
              {playing ? 'עצירה' : t >= routeMin ? 'מההתחלה' : 'הליכה'}
            </button>
            <Toggle label={recFrom === null ? 'הקלטת מסלול' : 'עצירת ההקלטה'} on={recFrom !== null} onChange={toggleRecord} />
          </div>
        </>
      )}
      {mode === 'offline' && (
        <div class="group" role="group" aria-label="הורדת אזור">
          <Toggle label="סימון אזור בגרירה" on={dl} onChange={setDl} />
          <button type="button" class="toggle" onClick={() => grow(rect ? RECT_STEP_M : 0)}>
            {rect ? 'הרחבת האזור' : 'אזור סביב המסלול'}
          </button>
          <button type="button" class="toggle" disabled={!rect} onClick={() => grow(-RECT_STEP_M)}>
            צמצום האזור
          </button>
          <button
            type="button"
            class="toggle"
            disabled={!rect}
            onClick={() => {
              learnerMoved();
              setRect(null);
            }}
          >
            ניקוי
          </button>
        </div>
      )}
      {mode === 'share' && (
        <div class="group" role="group" aria-label="שליחת מיקום">
          <button type="button" class="toggle" disabled={!cov.covered} onClick={doShare} title={cov.covered ? '' : 'אין כיסוי: אי אפשר לשלוח מכאן'}>
            שליחת המיקום שלי
          </button>
          <span class="phone-hint">{cov.covered ? 'יש כיסוי: אפשר לשלוח.' : 'אין כיסוי: הקישו במפה על מקום אחר (או חצים במקלדת).'}</span>
        </div>
      )}
      {mode === 'battery' && (
        <div class="phone-fields">
          {field('startPct', 'טעינה בתחילת הדרך (%)')}
          {field('drainPctPerHour', 'צריכה בשעה (% מהסוללה)', 'המספר שלכם, שנמדד בטלפון שלכם')}
          {field('hours', 'שעות')}
          {field('reservePct', 'רזרבה שרוצים לשמור (%)')}
          {field('bankPct', 'סוללת גיבוי (% מסוללת הטלפון, לא חובה)')}
          {field('lowDrainPctPerHour', 'צריכה בשעה כשהמסך כבוי או במצב טיסה עם GPS (%, לא חובה)', 'גם אותה מודדים בעצמכם')}
          {field('lowHours', 'כמה מהשעות במצב הזה (לא חובה)')}
        </div>
      )}
      <div class="group" role="group" aria-label="תצוגה">
        <Toggle label="הצגת אזורי הכיסוי של המודל" on={showCov} onChange={setShowCov} />
        <button type="button" class="toggle" onClick={() => (setSpanOv(null), setZoom((z) => Math.min(ZOOM_STEP ** 4, z * ZOOM_STEP)))} aria-label="הגדלה">
          +
        </button>
        <button type="button" class="toggle" onClick={() => (setSpanOv(null), setZoom((z) => Math.max(ZOOM_STEP ** -4, z / ZOOM_STEP)))} aria-label="הקטנה">
          −
        </button>
      </div>
    </div>
  );

  const tasks: TaskDef[] | undefined = props.tasks?.map((id) => ({ id, label: TASKS[id] ?? id }));
  const live = `${MODE_HE[mode]}. ${covText}. ${TILE_HE[tiles]}.${message ? ` נשלחה הודעה: ${message}` : ''}`;

  return (
    <div class="phone-sim compass-sim">
      <SimShell
        fig={props.id}
        label={props.alt ?? 'טלפון עם מפה של השטח: נקודת המיקום, המסלול, ואזורים שבהם המפה מוצגת או ריקה'}
        canvasRef={canvasRef}
        aspect={0.64}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor={dl ? 'crosshair' : mode === 'share' ? 'pointer' : 'default'}
      />
    </div>
  );
}

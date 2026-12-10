/**
 * ViewFromPoint: what a navigator standing at a point of a generated map sees (a first-person panorama, top) next
 * to the map itself (bottom). Chapter 4 (orientation): orienting the map, map to ground and ground to map, "where
 * am I", resection, intersection and line of position, and orientation in fog and at night.
 *
 * Use:   <Spread fig="fig-4-1a" … figure={ViewFromPoint} figureProps={{ mode: 'orient', preset: 'ridges', at: [2900, 2575] }}>
 *        <Step fig="fig-4-1a" set={{ heading: 262, mapNorth: 0 }}>
 * The canvas is LTR; Hebrew text stays outside it except the names printed on the map and the landmark names
 * in the view.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional except `id`)
 *   preset      map preset (src/terrain/presets.ts). Default 'ridges'.
 *   mode        'orient' | 'identify' | 'whereami' | 'resection' | 'intersection' | 'conditions'. Default 'identify'.
 *   at          the observer, metres from the sheet's SW corner. Default: the sheet's centre. In 'intersection' the
 *               observer stands at the chosen station instead.
 *   heading     grid azimuth of the view's centre, degrees. Default 0.
 *   fov         horizontal field of view, degrees. Default 60.
 *   eye         eye height, metres. Default 1.7.
 *   center      map point at the centre of the map panel. Default: `at` (orient, identify, conditions), else the
 *               sheet's centre (the observer's position must not show).
 *   span        width of ground across the map panel, metres. Default 3000 (orient, identify, conditions), else
 *               the sheet's width.
 *   mapNorth    'orient' only: the grid azimuth the map's north points to on the ground (0 = oriented). The map
 *               panel shows the map as held, the top of the panel being the direction the observer faces.
 *               Default 0 in every other mode (north up).
 *   compass     'orient': a compass lies on the map (needle to magnetic north, 5° east of grid north). Default true.
 *   labels      landmark names in the view. Default true.
 *   observer    mark the observer and the view's wedge on the map. Default: true in 'identify' and 'conditions',
 *               false elsewhere ('orient' would give the answer away; 'whereami'/'resection' hide the position).
 *   target      a landmark id (src/terrain/orientation.ts): selected, with its guide line in the view and its
 *               bearing line on the map.
 *   visibility  meteorological visibility, metres. Default 25000 (a clear day).
 *   night       a moonless night. Default false.
 *   bearings    'resection': [{ id, mag }] magnetic bearings to landmarks; 'intersection': [{ station, mag }].
 *   onWay       'resection': id of a way (road-1, track-2, …) the observer stands on: a line of position.
 *   stations    'intersection': the known points (2–3) the bearings are taken from.
 *   station     'intersection': index of the station the observer stands at. Default 0.
 *   object      'intersection': where a column of smoke rises (an object not on the map), metres.
 *   guess       'whereami': the learner's guess on the map.
 *   reveal      show the true position ('whereami', 'resection') or the object ('intersection'). Default false.
 *   tasks       task ids (below)
 *   alt         accessible description
 *
 * STEP-SETTABLE KEYS: preset, mode, at, heading, fov, center, span, mapNorth, compass, labels, observer, target,
 * visibility, night, bearings, onWay, stations, station, object, guess, reveal. A step never ticks a task.
 *
 * READOUTS carry data-readout = "heading" (data-mag, data-grid), "orient-error" (data-deg), "target",
 * "fix-error" (data-metres), "cut" (data-deg), "spread" (data-metres), "guess-error" (data-metres).
 *
 * TASKS (ticked only by the learner's own moves)
 *   orient-compass  'orient' with the compass: the map within 3° of oriented
 *   orient-terrain  'orient' without the compass: the map within 10° of oriented
 *   map-to-field    pick 3 different landmarks on the map (the view turns to each)
 *   field-to-map    pick 2 different landmarks in the view (they light up on the map)
 *   dead-ground     pick a landmark the observer cannot see
 *   find-me         'whereami': a guess within 300 m, made before revealing
 *   resect-2        two bearings that cut at 30° or more, fixing the position within 150 m
 *   resect-3        three bearings, fixing the position within 150 m
 *   line-position   'resection' with onWay: one bearing whose line crosses the way within 120 m of the observer
 *   intersect       'intersection': the object fixed within 120 m from two stations or more
 *   fog-night       'conditions': try a night and a visibility of 1 km or less
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { toScreen, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, WideSlider, type TaskDef } from '~/sims/core/SimShell';
import { buildMap, type GeneratedMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { dist, norm360, travel, type Pt } from '~/terrain/geo';
import { gridToMagnetic, magneticToGrid, ISRAEL_DECLINATION_DEG } from '~/terrain/compass';
import {
  fixFromLines,
  intersectionLine,
  landmarkInSight,
  lineOfPosition,
  orientationError,
  resectionLine,
  sight,
  sightings,
  type BearingLine,
  type Fix,
  type Sighting,
} from '~/terrain/orientation';
import { lineOfSight } from '~/terrain/relief';
import { ALL_LAYERS, drawMap, type Layers } from '~/sims/map/draw';
import { MAP, label, marker, strokePath } from '~/sims/map/symbols';
import { columnAzimuth, frameFor, maxElevation, project, relAngle, renderLandscape, type PanoFrame, type PanoView } from './panorama';

export type OrientMode = 'orient' | 'identify' | 'whereami' | 'resection' | 'intersection' | 'conditions';

export interface ResectionBearing {
  id: string;
  mag: number;
}
export interface StationBearing {
  station: number;
  mag: number;
}

export interface ViewFromPointProps {
  id: string;
  preset?: PresetName;
  mode?: OrientMode;
  at?: Pt;
  heading?: number;
  fov?: number;
  eye?: number;
  center?: Pt;
  span?: number;
  mapNorth?: number;
  compass?: boolean;
  labels?: boolean;
  observer?: boolean;
  target?: string | null;
  visibility?: number;
  night?: boolean;
  bearings?: (ResectionBearing | StationBearing)[];
  onWay?: string | null;
  stations?: Pt[];
  station?: number;
  object?: Pt | null;
  guess?: Pt | null;
  reveal?: boolean;
  layers?: Partial<Layers>;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'orient-compass': 'סובבו את המפה בעזרת המצפן עד שהיא מכוונת (סטייה של 3° לכל היותר).',
  'orient-terrain': 'בלי מצפן: סובבו את המפה לפי מה שרואים בנוף עד שהיא מכוונת (סטייה של 10° לכל היותר).',
  'map-to-field': 'בחרו במפה 3 עצמים שונים, ומצאו כל אחד מהם בנוף.',
  'field-to-map': 'לחצו בנוף על 2 עצמים שונים, ומצאו אותם במפה.',
  'dead-ground': 'מצאו במפה עצם שאינו נראה מהנקודה שלכם.',
  'find-me': 'סמנו במפה את המקום שבו אתם עומדים, במרחק של עד 300 מ׳ מהמיקום האמיתי, לפני שאתם מגלים אותו.',
  'resect-2': 'קחו אזימוט לשני עצמים שהקווים שלהם נחתכים בזווית של 30° לפחות, וקבלו מיקום במרחק של עד 150 מ׳.',
  'resect-3': 'קחו אזימוט לשלושה עצמים וקבלו מיקום במרחק של עד 150 מ׳.',
  'line-position': 'אתם על הדרך המודגשת: קחו אזימוט אחד, ומצאו את המיקום שלכם במרחק של עד 120 מ׳.',
  intersect: 'קחו אזימוט אל העשן משתי תחנות לפחות, ומצאו את מקומו במרחק של עד 120 מ׳.',
  'fog-night': 'נסו את הנוף בלילה ובטווח ראות של קילומטר אחד או פחות.',
};

const LINE_COLOURS = ['#c62f6b', '#5b3fc4', '#0f766e', '#b45309'];
const VIS_STEPS = [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 8000, 15000, 25000];
const WAY_HE: Record<string, string> = { road: 'הכביש', track: 'דרך העפר', path: 'השביל' };
const STATION_HE = ['א׳', 'ב׳', 'ג׳'];

const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const deg0 = (x: number) => `${Math.round(norm360(x)) % 360}°`;
const fmtM = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} ק״מ` : `${Math.round(m)} מ׳`);

/** Layout of the canvas: the view on top, the map below. */
const layout = (w: number, h: number) => {
  const ph = Math.round(h * 0.44);
  return { pano: { x: 0, y: 0, w, h: ph }, map: { x: 0, y: ph + 6, w, h: h - ph - 6 } };
};

// the map as printed, rendered once per (map, centre, span, size) and turned as a picture
const mapImages = new WeakMap<GeneratedMap, { key: string; c: HTMLCanvasElement }>();
function mapImage(m: GeneratedMap, center: Pt, span: number, side: number, panelW: number, dpr: number, layers: Layers): HTMLCanvasElement {
  const key = `${center[0]}|${center[1]}|${span}|${side}|${panelW}|${dpr}|${JSON.stringify(layers)}`;
  const hit = mapImages.get(m);
  if (hit && hit.key === key) return hit.c;
  const c = document.createElement('canvas');
  c.width = Math.round(side * dpr);
  c.height = Math.round(side * dpr);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#e9e4d4';
  ctx.fillRect(0, 0, side, side);
  const v: View = { w: side, h: side, dpr, ppm: panelW / span, ox: center[0], oy: center[1] };
  drawMap(ctx, v, m, layers);
  mapImages.set(m, { key, c });
  return c;
}

export default function ViewFromPoint(props: ViewFromPointProps) {
  const [preset, setPreset] = useState<PresetName>(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const W = map.terrain.width;
  const H = map.terrain.height;
  const [mode, setMode] = useState<OrientMode>(props.mode ?? 'identify');
  const near = (md: OrientMode) => md === 'orient' || md === 'identify' || md === 'conditions';

  const initial = () => {
    const md = props.mode ?? 'identify';
    const at: Pt = props.at ?? [W / 2, H / 2];
    return {
      at,
      heading: props.heading ?? 0,
      fov: props.fov ?? 60,
      center: props.center ?? (near(md) ? at : ([W / 2, H / 2] as Pt)),
      span: props.span ?? (near(md) ? 3000 : W),
      mapNorth: md === 'orient' ? (props.mapNorth ?? 0) : 0,
      compass: props.compass ?? true,
      labels: props.labels ?? true,
      observer: props.observer ?? (md === 'identify' || md === 'conditions'),
      target: props.target ?? null,
      visibility: props.visibility ?? 25000,
      night: props.night ?? false,
      bearings: props.bearings ?? [],
      onWay: props.onWay ?? null,
      stations: props.stations ?? [],
      station: props.station ?? 0,
      object: props.object ?? null,
      guess: props.guess ?? null,
      reveal: props.reveal ?? false,
    };
  };
  const init = useMemo(initial, []);
  const [at, setAt] = useState<Pt>(init.at);
  const [heading, setHeading] = useState<number>(init.heading);
  const [fov, setFov] = useState<number>(init.fov);
  const [center, setCenter] = useState<Pt>(init.center);
  const [span, setSpan] = useState<number>(init.span);
  const [mapNorth, setMapNorth] = useState<number>(init.mapNorth);
  const [compass, setCompass] = useState<boolean>(init.compass);
  const [labels, setLabels] = useState<boolean>(init.labels);
  const [observer, setObserver] = useState<boolean>(init.observer);
  const [target, setTarget] = useState<string | null>(init.target);
  const [visibility, setVisibility] = useState<number>(init.visibility);
  const [night, setNight] = useState<boolean>(init.night);
  const [bearings, setBearings] = useState<(ResectionBearing | StationBearing)[]>(init.bearings);
  const [onWay, setOnWay] = useState<string | null>(init.onWay);
  const [stations, setStations] = useState<Pt[]>(init.stations);
  const [station, setStation] = useState<number>(init.station);
  const [object, setObject] = useState<Pt | null>(init.object);
  const [guess, setGuess] = useState<Pt | null>(init.guess);
  const [reveal, setReveal] = useState<boolean>(init.reveal);
  const [msg, setMsg] = useState<string>('');
  const fromStep = useRef(false);
  const eye = props.eye ?? 1.7;
  const layers: Layers = useMemo(() => ({ ...ALL_LAYERS, ...props.layers }), []);

  // where the eye is: the station in 'intersection'
  const eyeAt: Pt = mode === 'intersection' && stations[station] ? stations[station] : at;

  const reset = () => {
    const s = initial();
    setPreset(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
    setMode(props.mode ?? 'identify');
    setAt(s.at);
    setHeading(s.heading);
    setFov(s.fov);
    setCenter(s.center);
    setSpan(s.span);
    setMapNorth(s.mapNorth);
    setCompass(s.compass);
    setLabels(s.labels);
    setObserver(s.observer);
    setTarget(s.target);
    setVisibility(s.visibility);
    setNight(s.night);
    setBearings(s.bearings);
    setOnWay(s.onWay);
    setStations(s.stations);
    setStation(s.station);
    setObject(s.object);
    setGuess(s.guess);
    setReveal(s.reveal);
    setMsg('');
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (typeof st.preset === 'string' && isPreset(st.preset)) setPreset(st.preset);
        if (typeof st.mode === 'string') setMode(st.mode as OrientMode);
        if (Array.isArray(st.at)) setAt(st.at as unknown as Pt);
        if (typeof st.heading === 'number') setHeading(norm360(st.heading));
        if (typeof st.fov === 'number') setFov(st.fov);
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpan(st.span);
        if (typeof st.mapNorth === 'number') setMapNorth(st.mapNorth);
        if (typeof st.compass === 'boolean') setCompass(st.compass);
        if (typeof st.labels === 'boolean') setLabels(st.labels);
        if (typeof st.observer === 'boolean') setObserver(st.observer);
        if (st.target === null || typeof st.target === 'string') setTarget(st.target as string | null);
        if (typeof st.visibility === 'number') setVisibility(st.visibility);
        if (typeof st.night === 'boolean') setNight(st.night);
        if (Array.isArray(st.bearings)) setBearings(st.bearings as (ResectionBearing | StationBearing)[]);
        if (st.onWay === null || typeof st.onWay === 'string') setOnWay(st.onWay as string | null);
        if (Array.isArray(st.stations)) setStations(st.stations as Pt[]);
        if (typeof st.station === 'number') setStation(st.station);
        if (st.object === null || Array.isArray(st.object)) setObject(st.object as Pt | null);
        if (st.guess === null || Array.isArray(st.guess)) setGuess(st.guess as Pt | null);
        if (typeof st.reveal === 'boolean') setReveal(st.reveal);
        setMsg('');
      }),
    [],
  );

  // what is seen from the eye
  const seen: Sighting[] = useMemo(() => sightings(map, eyeAt, eye), [map, eyeAt[0], eyeAt[1], eye]);
  const tanMax = useMemo(() => maxElevation(map, eyeAt, eye), [map, eyeAt[0], eyeAt[1], eye]);
  // the buildings of villages that the eye sees (roofs by day, lit windows by night)
  const lights: Pt[] = useMemo(() => {
    const out: Pt[] = [];
    for (const v of map.features.villages)
      for (const b of v.buildings) if (dist(b.at, eyeAt) > 30 && lineOfSight(map.terrain, eyeAt, b.at, { eyeHeight: eye, targetHeight: 5, step: 15 }).visible) out.push(b.at);
    return out;
  }, [map, eyeAt[0], eyeAt[1]]);
  const smokeSeen = useMemo(
    () => (object ? lineOfSight(map.terrain, eyeAt, object, { eyeHeight: eye, targetHeight: 60, step: 10 }).visible : false),
    [map, eyeAt[0], eyeAt[1], object],
  );
  const targetSight: Sighting | null = useMemo(() => seen.find((s) => s.landmark.id === target) ?? null, [seen, target]);

  // bearing lines and the fix
  const lines: { line: BearingLine; colour: string; label: string }[] = useMemo(() => {
    if (mode === 'resection') {
      return (bearings as ResectionBearing[])
        .filter((b) => 'id' in b)
        .map((b, i) => {
          const s = sight(map, eyeAt, seen.find((x) => x.landmark.id === b.id)?.landmark ?? seen[0].landmark, eye);
          return { line: resectionLine(s.landmark.at, b.mag), colour: LINE_COLOURS[i % 4], label: s.landmark.label };
        });
    }
    if (mode === 'intersection') {
      return (bearings as StationBearing[])
        .filter((b) => 'station' in b && stations[b.station])
        .map((b, i) => ({ line: intersectionLine(stations[b.station], b.mag), colour: LINE_COLOURS[i % 4], label: `תחנה ${STATION_HE[b.station] ?? b.station + 1}` }));
    }
    return [];
  }, [mode, bearings, stations, map, seen]);
  const fix: Fix | null = useMemo(() => (lines.length >= 2 ? fixFromLines(lines.map((l) => l.line)) : null), [lines]);
  const way = onWay ? map.features.ways.find((w) => w.id === onWay) ?? null : null;
  const lop = useMemo(() => {
    if (mode !== 'resection' || !way || lines.length !== 1) return null;
    const b = (bearings as ResectionBearing[])[0];
    const lm = seen.find((x) => x.landmark.id === b.id)?.landmark;
    if (!lm) return null;
    const hits = lineOfPosition(way.points, lm.at, b.mag);
    return hits.length ? hits.reduce((p, q) => (dist(q.at, at) < dist(p.at, at) ? q : p)) : null;
  }, [mode, way, lines, bearings, seen, at]);
  const fixAt: Pt | null = lop ? lop.at : fix?.at ?? null;
  const truth: Pt | null = mode === 'intersection' ? object : at;
  const fixErr = fixAt && truth ? dist(fixAt, truth) : null;

  // ------------------------------------------------------------------------------------------------------------
  // drawing

  const frameRef = useRef<{ pano: PanoFrame; v: PanoView; mapRect: { x: number; y: number; w: number; h: number }; rot: number; side: number; v0: View } | null>(null);
  const draw = ({ ctx, view }: FrameInfo) => {
    const L = layout(view.w, view.h);
    const v: PanoView = { at: eyeAt, eye, heading, fov, visibility, night };
    const fr = frameFor(map, v, L.pano.x, L.pano.y, L.pano.w, L.pano.h, tanMax);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.pano.x, L.pano.y, L.pano.w, L.pano.h);
    ctx.clip();
    renderLandscape(ctx, map, v, fr);
    drawLandmarks(ctx, fr, v);
    drawSightAids(ctx, fr);
    ctx.restore();

    // the map panel
    const mr = L.map;
    const rot = mode === 'orient' ? mapNorth - heading : 0;
    const side = Math.ceil(Math.hypot(mr.w, mr.h)) + 2;
    const img = mapImage(map, center, span, side, mr.w, view.dpr, layers);
    const v0: View = { w: side, h: side, dpr: view.dpr, ppm: mr.w / span, ox: center[0], oy: center[1] };
    frameRef.current = { pano: fr, v, mapRect: mr, rot, side, v0 };
    ctx.save();
    ctx.beginPath();
    ctx.rect(mr.x, mr.y, mr.w, mr.h);
    ctx.clip();
    ctx.fillStyle = '#e9e4d4';
    ctx.fillRect(mr.x, mr.y, mr.w, mr.h);
    ctx.translate(mr.x + mr.w / 2, mr.y + mr.h / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -side / 2, -side / 2, side, side);
    const M = (p: Pt): [number, number] => {
      const [sx, sy] = toScreen(v0, p[0], p[1]);
      return [sx - side / 2, sy - side / 2];
    };
    drawMapOverlays(ctx, M, v0);
    ctx.restore();
    if (mode === 'orient') drawOrientAids(ctx, mr, rot);
    ctx.save();
    ctx.strokeStyle = 'rgba(40, 40, 40, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mr.x + 0.5, mr.y + 0.5, mr.w - 1, mr.h - 1);
    ctx.restore();
  };

  const drawLandmarks = (ctx: CanvasRenderingContext2D, fr: PanoFrame, v: PanoView) => {
    const fogK = 3.912 / Math.max(50, visibility);
    if (!night) {
      // houses: a pale wall and a roof, sized by distance
      ctx.save();
      for (const b of lights) {
        const z = map.terrain.at(b[0], b[1]);
        const p = project(fr, v, b, z);
        const q = project(fr, v, b, z + 7);
        if (!p || !q) continue;
        const a = Math.exp(-fogK * p.d);
        if (a < 0.05) continue;
        const hgt = Math.max(1.5, p.sy - q.sy);
        ctx.globalAlpha = Math.min(1, a + 0.2);
        ctx.fillStyle = '#efe9dc';
        ctx.fillRect(p.sx - hgt * 0.8, q.sy + hgt * 0.3, hgt * 1.6, hgt * 0.7);
        ctx.fillStyle = '#b5523b';
        ctx.fillRect(p.sx - hgt * 0.9, q.sy, hgt * 1.8, Math.max(1, hgt * 0.35));
      }
      ctx.restore();
    }
    // lit windows
    if (night) {
      ctx.save();
      ctx.fillStyle = '#ffd36b';
      for (const b of lights) {
        const p = project(fr, v, b, map.terrain.at(b[0], b[1]) + 4);
        if (!p) continue;
        const a = Math.exp(-fogK * p.d);
        if (a < 0.04) continue;
        ctx.globalAlpha = Math.min(1, a * 1.2);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(1, 3.2 - p.d / 1500), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // smoke
    if (object && smokeSeen) {
      const z0 = map.terrain.at(object[0], object[1]);
      const base = project(fr, v, object, z0);
      const top = project(fr, v, object, z0 + 60);
      if (base && top) {
        const a = Math.exp(-fogK * base.d);
        ctx.save();
        ctx.globalAlpha = Math.max(0.15, a);
        const g = ctx.createLinearGradient(0, base.sy, 0, top.sy);
        g.addColorStop(0, night ? 'rgba(255,120,40,0.95)' : 'rgba(90,90,90,0.9)');
        g.addColorStop(1, night ? 'rgba(255,120,40,0)' : 'rgba(150,150,150,0.1)');
        ctx.fillStyle = g;
        const wpx = Math.max(3, (base.sy - top.sy) * 0.18);
        ctx.beginPath();
        ctx.moveTo(base.sx - wpx * 0.3, base.sy);
        ctx.quadraticCurveTo(base.sx - wpx, (base.sy + top.sy) / 2, top.sx - wpx * 1.4, top.sy);
        ctx.lineTo(top.sx + wpx * 1.6, top.sy);
        ctx.quadraticCurveTo(base.sx + wpx, (base.sy + top.sy) / 2, base.sx + wpx * 0.3, base.sy);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    // labels must not overlap: the target first, then named landmarks, then the nearest
    const placed: [number, number, number, number][] = [];
    const rank = (x: Sighting) => (x.landmark.id === target ? 0 : x.landmark.name ? 1 : 2);
    const order = [...seen].sort((a, b) => rank(a) - rank(b) || a.distance - b.distance);
    for (const s of order) {
      const lm = s.landmark;
      const isTarget = lm.id === target;
      const base = project(fr, v, lm.at, lm.z);
      if (!base) continue;
      const top = project(fr, v, lm.at, lm.z + Math.max(lm.height, 2))!;
      const a = Math.exp(-fogK * base.d);
      if (!s.visible) {
        if (isTarget) {
          // where it would be: behind the ground
          ctx.save();
          ctx.strokeStyle = MAP.overlay;
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(top.sx, top.sy, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          label(ctx, '?', top.sx, top.sy, { size: 12, weight: 700, color: MAP.overlay });
        }
        continue;
      }
      if (a < 0.05) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, 0.25 + a);
      if (!night) {
        if (lm.kind === 'antenna') {
          ctx.strokeStyle = '#b91c1c';
          ctx.lineWidth = Math.max(1, 2.4 - base.d / 2000);
          ctx.beginPath();
          ctx.moveTo(base.sx, base.sy);
          ctx.lineTo(top.sx, top.sy);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.setLineDash([3, 3]);
          ctx.stroke();
        } else if (lm.kind === 'watertower') {
          const tw = Math.max(3, Math.min(10, (base.sy - top.sy) * 0.5));
          ctx.strokeStyle = '#6b6b6b';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(base.sx, base.sy);
          ctx.lineTo(top.sx, top.sy + tw * 0.6);
          ctx.stroke();
          ctx.fillStyle = '#d9d4c7';
          ctx.strokeStyle = '#555';
          ctx.fillRect(top.sx - tw / 2, top.sy - tw * 0.2, tw, tw * 0.8);
          ctx.strokeRect(top.sx - tw / 2, top.sy - tw * 0.2, tw, tw * 0.8);
        } else if (lm.kind === 'building' || lm.kind === 'ruin') {
          const hgt = Math.max(2, base.sy - top.sy);
          ctx.fillStyle = lm.kind === 'ruin' ? '#9b8f7a' : '#e7e1d2';
          ctx.strokeStyle = '#5c5446';
          ctx.fillRect(base.sx - hgt * 0.7, top.sy, hgt * 1.4, hgt);
          ctx.strokeRect(base.sx - hgt * 0.7, top.sy, hgt * 1.4, hgt);
        } else if (lm.kind === 'trig' && base.d < 1500) {
          ctx.fillStyle = '#f4f4f4';
          ctx.strokeStyle = '#333';
          ctx.fillRect(base.sx - 1.5, top.sy, 3, Math.max(2, base.sy - top.sy));
        }
      } else if (lm.kind === 'antenna') {
        // a light carries farther than the contrast of a dark mast, but fog still swallows it
        ctx.globalAlpha = Math.min(1, a * 1.5);
        ctx.fillStyle = '#ff3b30';
        ctx.shadowColor = '#ff3b30';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      const showName = (labels && !night && lm.kind !== 'spring' && (lm.name || lm.kind !== 'peak' || isTarget)) || isTarget;
      if (showName && a > 0.12) {
        const ly = Math.max(fr.y + 34, top.sy - 12);
        const hw = lm.label.length * 3.2 + 4;
        const box: [number, number, number, number] = [top.sx - hw, ly - 8, top.sx + hw, ly + 8];
        if (!placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) {
          placed.push(box);
          label(ctx, lm.label, top.sx, ly, { size: 11, weight: isTarget ? 700 : 500, color: isTarget ? MAP.overlay : MAP.label });
        }
      }
      if (isTarget) {
        ctx.save();
        ctx.strokeStyle = MAP.overlay;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(top.sx, (top.sy + base.sy) / 2, Math.max(8, (base.sy - top.sy) / 2 + 5), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  };

  const drawSightAids = (ctx: CanvasRenderingContext2D, fr: PanoFrame) => {
    // guide line toward the target's azimuth
    if (targetSight) {
      const rel = relAngle(targetSight.gridAz, heading);
      if (Math.abs(rel) < fov / 2) {
        const sx = fr.x + fr.w / 2 + fr.f * Math.tan((rel * Math.PI) / 180);
        ctx.save();
        ctx.strokeStyle = MAP.overlay;
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, fr.y + 24);
        ctx.lineTo(sx, fr.y + fr.h);
        ctx.stroke();
        ctx.restore();
      }
    }
    // the sight line at the centre
    const cx = fr.x + fr.w / 2;
    ctx.save();
    ctx.strokeStyle = night ? 'rgba(255,255,255,0.7)' : 'rgba(20,20,20,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, fr.y + 24);
    ctx.lineTo(cx, fr.horizonY - 8);
    ctx.moveTo(cx, fr.horizonY + 8);
    ctx.lineTo(cx, fr.y + fr.h - 4);
    ctx.stroke();
    ctx.restore();
    // compass tape: magnetic azimuths, as read on a compass
    const tapeH = 22;
    ctx.save();
    ctx.fillStyle = night ? 'rgba(10, 14, 26, 0.78)' : 'rgba(255, 255, 255, 0.78)';
    ctx.fillRect(fr.x, fr.y, fr.w, tapeH);
    ctx.strokeStyle = night ? '#cbd5e1' : '#1f2937';
    ctx.fillStyle = night ? '#e2e8f0' : '#111827';
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const magHeading = gridToMagnetic(heading);
    for (let a = Math.floor((magHeading - fov / 2 - 5) / 5) * 5; a <= magHeading + fov / 2 + 5; a += 5) {
      const rel = a - magHeading;
      if (Math.abs(rel) > fov / 2) continue;
      const sx = fr.x + fr.w / 2 + fr.f * Math.tan((rel * Math.PI) / 180);
      const major = norm360(a) % 15 === 0;
      ctx.lineWidth = major ? 1.3 : 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, fr.y + tapeH);
      ctx.lineTo(sx, fr.y + tapeH - (major ? 8 : 4));
      ctx.stroke();
      if (major) ctx.fillText(String(Math.round(norm360(a)) % 360), sx, fr.y + 2);
    }
    ctx.fillStyle = MAP.overlay;
    ctx.beginPath();
    ctx.moveTo(cx - 5, fr.y + tapeH + 6);
    ctx.lineTo(cx + 5, fr.y + tapeH + 6);
    ctx.lineTo(cx, fr.y + tapeH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawMapOverlays = (ctx: CanvasRenderingContext2D, M: (p: Pt) => [number, number], v0: View) => {
    const big = Math.max(W, H) * 1.5;
    // the way the observer stands on
    if (way) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      strokePath(ctx, way.points.map(M));
      ctx.restore();
    }
    // the observer and the view's wedge
    if (observer && mode !== 'whereami' && mode !== 'resection') {
      const [ox, oy] = M(eyeAt);
      const reach = Math.min(1500, span * 0.45) * v0.ppm;
      ctx.save();
      ctx.fillStyle = 'rgba(91, 63, 196, 0.14)';
      ctx.strokeStyle = 'rgba(91, 63, 196, 0.6)';
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      const a0 = ((heading - fov / 2 - 90) * Math.PI) / 180;
      const a1 = ((heading + fov / 2 - 90) * Math.PI) / 180;
      ctx.arc(ox, oy, reach, a0, a1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if ((observer && mode !== 'whereami' && mode !== 'resection') || (reveal && mode !== 'intersection')) {
      const [ox, oy] = M(at);
      marker(ctx, ox, oy, mode === 'orient' || mode === 'identify' || mode === 'conditions' ? '' : 'כאן', MAP.overlay2);
    }
    // stations
    if (mode === 'intersection') {
      stations.forEach((s, i) => {
        const [sx, sy] = M(s);
        marker(ctx, sx, sy, `תחנה ${STATION_HE[i] ?? i + 1}`, i === station ? MAP.overlay2 : '#475569');
      });
      if (reveal && object) {
        const [sx, sy] = M(object);
        marker(ctx, sx, sy, 'עשן', '#b45309');
      }
    }
    // the target's bearing line from the observer
    if (targetSight && observer && (mode === 'identify' || mode === 'conditions')) {
      ctx.save();
      ctx.strokeStyle = MAP.overlay;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 4]);
      strokePath(ctx, [M(eyeAt), M(targetSight.landmark.at)]);
      ctx.restore();
    }
    if (targetSight) {
      const [tx, ty] = M(targetSight.landmark.at);
      ctx.save();
      ctx.strokeStyle = MAP.overlay;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(tx, ty, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // bearing lines
    lines.forEach(({ line, colour }) => {
      const a = travel(line.through, line.dir, -big * 0.15);
      const b = travel(line.through, line.dir, big);
      ctx.save();
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2.2;
      strokePath(ctx, [M(a), M(b)]);
      const [px, py] = M(line.through);
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    if (fix) {
      const pts = fix.crossings.filter((c): c is Pt => !!c).map(M);
      if (pts.length >= 3) {
        ctx.save();
        ctx.fillStyle = 'rgba(198, 47, 107, 0.22)';
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    if (fixAt) {
      const [fx, fy] = M(fixAt);
      ctx.save();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(fx, fy, 6, 0, Math.PI * 2);
      ctx.moveTo(fx - 10, fy);
      ctx.lineTo(fx + 10, fy);
      ctx.moveTo(fx, fy - 10);
      ctx.lineTo(fx, fy + 10);
      ctx.stroke();
      ctx.restore();
    }
    if (guess) {
      const [gx, gy] = M(guess);
      marker(ctx, gx, gy, 'ניחוש', MAP.overlay);
    }
  };

  const drawOrientAids = (ctx: CanvasRenderingContext2D, mr: { x: number; y: number; w: number; h: number }, rot: number) => {
    const cx = mr.x + mr.w / 2;
    const cy = mr.y + mr.h / 2;
    // the direction the observer faces: up the panel
    ctx.save();
    ctx.fillStyle = 'rgba(91, 63, 196, 0.85)';
    ctx.beginPath();
    ctx.moveTo(cx, mr.y + 4);
    ctx.lineTo(cx - 8, mr.y + 18);
    ctx.lineTo(cx + 8, mr.y + 18);
    ctx.closePath();
    ctx.fill();
    // the map's north arrow, turning with the map
    const nx = mr.x + 30;
    const ny = mr.y + 34;
    ctx.translate(nx, ny);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.fillStyle = '#ffffffcc';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = MAP.grid;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(-6, 6);
    ctx.lineTo(0, 2);
    ctx.lineTo(6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    label(ctx, 'צ', nx + 17 * Math.sin((rot * Math.PI) / 180) * 1.25, ny - 17 * Math.cos((rot * Math.PI) / 180) * 1.25, { size: 11, weight: 700, color: MAP.grid });
    if (!compass) return;
    // a compass lying on the map: the needle points to magnetic north whatever the map does
    const R = Math.min(mr.w, mr.h) * 0.2;
    const needle = ((ISRAEL_DECLINATION_DEG - heading) * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // the housing's orienting lines turn with the map (set to the map's north–south lines)
    ctx.save();
    ctx.rotate((rot * Math.PI) / 180);
    ctx.strokeStyle = 'rgba(42, 79, 122, 0.55)';
    ctx.lineWidth = 1;
    for (const dx of [-R * 0.5, 0, R * 0.5]) {
      const hh = Math.sqrt(Math.max(0, R * R - dx * dx));
      ctx.beginPath();
      ctx.moveTo(dx, -hh);
      ctx.lineTo(dx, hh);
      ctx.stroke();
    }
    ctx.restore();
    ctx.rotate(needle);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.85);
    ctx.lineTo(-5, 0);
    ctx.lineTo(5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(0, R * 0.85);
    ctx.lineTo(-5, 0);
    ctx.lineTo(5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [
    map,
    mode,
    at,
    heading,
    fov,
    center,
    span,
    mapNorth,
    compass,
    labels,
    observer,
    target,
    visibility,
    night,
    bearings,
    onWay,
    stations,
    station,
    object,
    guess,
    reveal,
    seen,
    lights,
  ]);

  // ------------------------------------------------------------------------------------------------------------
  // tasks: only the learner's own moves count

  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);
  const pickedOnMap = useRef<Set<string>>(new Set());
  const pickedInView = useRef<Set<string>>(new Set());
  const revealedOnce = useRef(false);
  const fogSeen = useRef({ night: false, fog: false });

  useEffect(() => {
    if (fromStep.current || mode !== 'orient') return;
    const e = Math.abs(orientationError(mapNorth));
    if (compass && e <= 3) done('orient-compass');
    if (!compass && e <= 10) done('orient-terrain');
  }, [mapNorth, compass]);
  useEffect(() => {
    if (reveal) revealedOnce.current = true;
  }, [reveal]);
  useEffect(() => {
    if (fromStep.current) return;
    if (mode === 'resection' && fixErr !== null) {
      if (way && lines.length === 1 && lop && fixErr <= 120) done('line-position');
      if (lines.length === 2 && fix && fix.worstCut >= 30 && fixErr <= 150) done('resect-2');
      if (lines.length >= 3 && fixErr <= 150) done('resect-3');
    }
    if (mode === 'intersection' && fixErr !== null && lines.length >= 2 && fixErr <= 120) done('intersect');
  }, [bearings]);
  useEffect(() => {
    if (fromStep.current || mode !== 'conditions') return;
    if (night) fogSeen.current.night = true;
    if (visibility <= 1000) fogSeen.current.fog = true;
    if (fogSeen.current.night && fogSeen.current.fog) done('fog-night');
  }, [night, visibility]);

  // ------------------------------------------------------------------------------------------------------------
  // learner actions

  const learner = () => {
    fromStep.current = false;
    setMsg('');
  };

  const takeBearing = () => {
    learner();
    const mag = Math.round(gridToMagnetic(heading)) % 360;
    if (mode === 'resection') {
      const s = landmarkInSight(seen, heading, 2.5);
      if (!s) {
        setMsg('אין בכוונת עצם מזוהה. סובבו את המבט כך שהקו האמצעי יעבור דרך עצם בולט.');
        return;
      }
      setBearings((bs) => {
        const rest = (bs as ResectionBearing[]).filter((b) => 'id' in b && b.id !== s.landmark.id);
        const next = [...rest, { id: s.landmark.id, mag }];
        return next.slice(-3);
      });
    } else if (mode === 'intersection') {
      if (!object || !smokeSeen) {
        setMsg('מהתחנה הזאת העשן אינו נראה.');
        return;
      }
      const sObj = Math.abs(relAngle(heading, (Math.atan2(object[0] - eyeAt[0], object[1] - eyeAt[1]) * 180) / Math.PI));
      if (sObj > 2.5) {
        setMsg('העשן אינו בכוונת. סובבו את המבט כך שהקו האמצעי יעבור דרך העשן.');
        return;
      }
      setBearings((bs) => [...(bs as StationBearing[]).filter((b) => 'station' in b && b.station !== station), { station, mag }]);
    }
  };

  const pickLandmark = (id: string, how: 'map' | 'view') => {
    const s = seen.find((x) => x.landmark.id === id);
    if (!s) return;
    setTarget(id);
    if (how === 'map') {
      setHeading(s.gridAz);
      pickedOnMap.current.add(id);
      if (pickedOnMap.current.size >= 3) done('map-to-field');
    } else {
      pickedInView.current.add(id);
      if (pickedInView.current.size >= 2) done('field-to-map');
    }
    if (!s.visible) done('dead-ground');
  };

  // pointer: drag in the view turns; in the map, drag pans (or turns the map in 'orient'); a click picks
  const drag = useRef<{ x: number; y: number; inView: boolean; heading0: number; center0: Pt; north0: number; ang0: number; moved: boolean } | null>(null);
  const local = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const onPointerDown = (e: PointerEvent) => {
    const f = frameRef.current;
    if (!f) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    const mr = f.mapRect;
    const ang0 = (Math.atan2(x - (mr.x + mr.w / 2), -(y - (mr.y + mr.h / 2))) * 180) / Math.PI;
    drag.current = { x, y, inView: y < f.pano.y + f.pano.h, heading0: heading, center0: center, north0: mapNorth, ang0, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const f = frameRef.current;
    if (!d || !f) return;
    const [x, y] = local(e);
    if (Math.hypot(x - d.x, y - d.y) > 4) d.moved = true;
    if (!d.moved) return;
    learner();
    if (d.inView) {
      setHeading(norm360(d.heading0 - ((x - d.x) * fov) / f.pano.w));
    } else if (mode === 'orient') {
      const mr = f.mapRect;
      const ang = (Math.atan2(x - (mr.x + mr.w / 2), -(y - (mr.y + mr.h / 2))) * 180) / Math.PI;
      setMapNorth(norm360(d.north0 + ang - d.ang0));
    } else {
      const ppm = f.v0.ppm;
      setCenter([d.center0[0] - (x - d.x) / ppm, d.center0[1] + (y - d.y) / ppm]);
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const f = frameRef.current;
    if (!d || !f || d.moved) return;
    learner();
    const [x, y] = local(e);
    if (d.inView) {
      // a click in the view: the landmark under the pointer, else turn toward the click
      const az = columnAzimuth(f.pano, f.v, x);
      const s = landmarkInSight(seen, az, (8 * fov) / f.pano.w + 0.8);
      if (s && (mode === 'identify' || mode === 'conditions')) pickLandmark(s.landmark.id, 'view');
      else setHeading(az);
      return;
    }
    // a click on the map: back to map coordinates through the panel's turn
    const mr = f.mapRect;
    const lx = x - (mr.x + mr.w / 2);
    const ly = y - (mr.y + mr.h / 2);
    const r = (-f.rot * Math.PI) / 180;
    const ux = lx * Math.cos(r) - ly * Math.sin(r);
    const uy = lx * Math.sin(r) + ly * Math.cos(r);
    const p: Pt = [f.v0.ox + ux / f.v0.ppm, f.v0.oy - uy / f.v0.ppm];
    if (mode === 'whereami') {
      setGuess(p);
      if (!revealedOnce.current && dist(p, at) <= 300) done('find-me');
      return;
    }
    if (mode === 'identify' || mode === 'conditions') {
      let best: Sighting | null = null;
      let bd = 22 / f.v0.ppm;
      for (const s of seen) {
        const dd = dist(s.landmark.at, p);
        if (dd < bd) [best, bd] = [s, dd];
      }
      if (best) pickLandmark(best.landmark.id, 'map');
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      learner();
      const step = e.shiftKey ? 1 : 5;
      setHeading((h) => norm360(h + (e.key === 'ArrowRight' ? step : -step)));
    } else if (e.key === 'Enter' && (mode === 'resection' || mode === 'intersection')) {
      e.preventDefault();
      takeBearing();
    }
  };

  // ------------------------------------------------------------------------------------------------------------
  // readout and controls

  const magH = Math.round(gridToMagnetic(heading)) % 360;
  const err = orientationError(mapNorth);
  const readout = (
    <div>
      <p>
        <span>כיוון המבט: </span>
        <b data-readout="heading" data-mag={magH} data-grid={Math.round(heading) % 360}>
          <bdi dir="ltr">{magH}°</bdi> מגנטי
        </b>
        <span> (</span>
        <bdi dir="ltr">{Math.round(heading) % 360}°</bdi>
        <span> ברשת)</span>
        {mode === 'conditions' && (
          <>
            <span> · טווח ראות: </span>
            <b>{fmtM(visibility)}</b>
            {night && <span> · לילה</span>}
          </>
        )}
      </p>
      {mode === 'orient' && (
        <p>
          <span class={`compass-badge ${Math.abs(err) <= 3 ? 'ok' : 'warn'}`} data-readout="orient-error" data-deg={Math.round(err)}>
            {Math.abs(err) <= 3 ? 'המפה מכוונת' : `המפה מסובבת ב-${Math.abs(Math.round(err))}° ${err > 0 ? 'עם כיוון השעון' : 'נגד כיוון השעון'}`}
          </span>
        </p>
      )}
      {targetSight && (mode === 'identify' || mode === 'conditions') && (
        <p data-readout="target">
          <b>{targetSight.landmark.label}</b>
          <span>: אזימוט </span>
          <bdi dir="ltr">{r1(targetSight.gridAz)}°</bdi>
          <span> ברשת, </span>
          <bdi dir="ltr">{r1(targetSight.magAz)}°</bdi>
          <span> מגנטי, מרחק {fmtM(targetSight.distance)} · </span>
          <span class={`compass-badge ${targetSight.visible ? 'ok' : 'warn'}`}>{targetSight.visible ? 'נראה מכאן' : 'מוסתר: הקרקע חוסמת את קו הראייה'}</span>
        </p>
      )}
      {mode === 'whereami' && guess && (
        <p>
          {reveal ? (
            <>
              <span>הניחוש רחוק </span>
              <b data-readout="guess-error" data-metres={Math.round(dist(guess, at))}>
                {fmtM(dist(guess, at))}
              </b>
              <span> מהמיקום האמיתי.</span>
            </>
          ) : (
            <span>סימנתם ניחוש. בדקו אותו מול הנוף, ואז גלו את המיקום.</span>
          )}
        </p>
      )}
      {(mode === 'resection' || mode === 'intersection') && lines.length > 0 && (
        <ol class="orient-bearings">
          {lines.map((l, i) => {
            const b = bearings[i];
            const grid = magneticToGrid(b.mag);
            return (
              <li key={i} style={{ color: l.colour }}>
                <span>{l.label}: </span>
                <bdi dir="ltr">{b.mag}°</bdi>
                <span> מגנטי ← </span>
                <bdi dir="ltr">{deg0(grid)}</bdi>
                <span> ברשת</span>
                {mode === 'resection' && (
                  <>
                    <span>; קו חוזר </span>
                    <bdi dir="ltr">{deg0(grid + 180)}</bdi>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {fix && (
        <p>
          <span>זווית החיתוך הצרה ביותר: </span>
          <b data-readout="cut" data-deg={Math.round(fix.worstCut)}>
            <bdi dir="ltr">{Math.round(fix.worstCut)}°</bdi>
          </b>{' '}
          <span class={`compass-badge ${fix.worstCut >= 30 ? 'ok' : 'warn'}`}>{fix.worstCut >= 30 ? 'חיתוך טוב' : 'חיתוך חד מדי'}</span>
          {lines.length >= 3 && (
            <>
              <span> · משולש הטעות: </span>
              <b data-readout="spread" data-metres={Math.round(fix.spread)}>
                {fmtM(fix.spread)}
              </b>
            </>
          )}
        </p>
      )}
      {lop && way && (
        <p>
          <span>קו האזימוט חוצה את {WAY_HE[way.kind] ?? 'הדרך'} בזווית </span>
          <bdi dir="ltr">{Math.round(lop.cut)}°</bdi>
          <span>: שם אתם.</span>
        </p>
      )}
      {reveal && fixErr !== null && (
        <p>
          <span>{mode === 'intersection' ? 'המקום שהתקבל רחוק ' : 'המיקום שהתקבל רחוק '}</span>
          <b data-readout="fix-error" data-metres={Math.round(fixErr)}>
            {fmtM(fixErr)}
          </b>
          <span>{mode === 'intersection' ? ' מהעשן.' : ' מהמיקום האמיתי.'}</span>
        </p>
      )}
      {msg && (
        <p>
          <span class="compass-badge warn">{msg}</span>
        </p>
      )}
    </div>
  );

  const visIndex = VIS_STEPS.reduce((bi, v, i) => (Math.abs(v - visibility) < Math.abs(VIS_STEPS[bi] - visibility) ? i : bi), 0);
  const button = (text: string, onClick: () => void) => (
    <button type="button" class="toggle" onClick={onClick}>
      {text}
    </button>
  );
  const controls = (
    <>
      <WideSlider
        label="כיוון המבט (גררו את הנוף או השתמשו בחצים)"
        value={Math.round(heading) % 360}
        min={0}
        max={359}
        step={1}
        format={(g) => `${Math.round(gridToMagnetic(g)) % 360}° מגנטי`}
        onChange={(g) => (learner(), setHeading(g))}
      />
      {mode === 'orient' && (
        <>
          <WideSlider
            label="סיבוב המפה (או גררו את המפה בעיגול)"
            value={Math.round(err)}
            min={-180}
            max={180}
            step={1}
            format={(e) => `${e}°`}
            onChange={(e) => (learner(), setMapNorth(norm360(e)))}
          />
          <div class="group" role="group" aria-label="כלים">
            <Toggle label="מצפן על המפה" on={compass} onChange={(on) => (learner(), setCompass(on))} />
          </div>
        </>
      )}
      {(mode === 'identify' || mode === 'conditions' || mode === 'resection' || mode === 'intersection' || mode === 'whereami') && (
        <div class="group" role="group" aria-label="תצוגה">
          <Toggle label="שמות בנוף" on={labels} onChange={(on) => (learner(), setLabels(on))} />
          {mode === 'conditions' && <Toggle label="לילה" on={night} onChange={(on) => (learner(), setNight(on))} />}
          {(mode === 'whereami' || mode === 'resection') && <Toggle label="גלו את המיקום" on={reveal} onChange={(on) => (learner(), setReveal(on))} />}
          {mode === 'intersection' && <Toggle label="גלו את העשן" on={reveal} onChange={(on) => (learner(), setReveal(on))} />}
          {mode === 'whereami' && guess && button('ניחוש חדש', () => (learner(), setGuess(null)))}
        </div>
      )}
      {mode === 'conditions' && (
        <WideSlider
          label="טווח ראות (ערפל, אובך)"
          value={visIndex}
          min={0}
          max={VIS_STEPS.length - 1}
          step={1}
          format={(i) => fmtM(VIS_STEPS[i])}
          onChange={(i) => (learner(), setVisibility(VIS_STEPS[i]))}
        />
      )}
      {(mode === 'resection' || mode === 'intersection') && (
        <div class="group" role="group" aria-label="מדידה">
          {mode === 'intersection' &&
            stations.map((_, i) => <Toggle key={i} label={`תחנה ${STATION_HE[i] ?? i + 1}`} on={station === i} onChange={() => (learner(), setStation(i))} />)}
          {button('מדידת אזימוט לעצם שבכוונת', takeBearing)}
          {bearings.length > 0 && button('ניקוי הקווים', () => (learner(), setBearings([])))}
        </div>
      )}
      {!near(mode) && (
        <div class="group" role="group" aria-label="זום במפה">
          {button('הגדלת המפה', () => (learner(), setSpan((s) => Math.max(800, Math.round(s * 0.7)))))}
          {button('הקטנת המפה', () => (learner(), setSpan((s) => Math.min(W, Math.round(s / 0.7)))))}
        </div>
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const seenNow = seen.filter((s) => s.visible && Math.abs(relAngle(s.gridAz, heading)) < fov / 2).map((s) => s.landmark.label);
  const live = `מבט לאזימוט מגנטי ${magH} מעלות. ${seenNow.length ? `נראים: ${seenNow.join(', ')}.` : 'אין עצם בולט בשדה הראייה.'}${
    mode === 'orient' ? ` המפה ${Math.abs(err) <= 3 ? 'מכוונת' : `מסובבת ב-${Math.abs(Math.round(err))} מעלות`}.` : ''
  }`;


  return (
    <div class={`orient-sim${night ? ' night' : ''}`}>
      <SimShell
        fig={props.id}
        label={props.alt ?? 'נוף מנקודה בשטח (למעלה) ומפה של אותו שטח (למטה)'}
        canvasRef={canvasRef}
        aspect={0.92}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor="grab"
      />
    </div>
  );
}

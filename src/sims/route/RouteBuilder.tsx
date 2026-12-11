/**
 * RouteBuilder: the live figure of chapter 5 (route planning, בניית ציר). A generated map (top) on which the learner
 * builds a route (ציר) of waypoints joined by legs (רגליים), and under it the leg table (טבלת ציר) computed from the
 * engine (src/terrain/route.ts). A leg is a compass leg (straight, באזימוט) or follows a way (לאורך דרך) when both of
 * its ends lie within 60 m of the same way.
 *
 * Use:   <Spread fig="fig-5-1a" … figure={RouteBuilder} figureProps={{ mode: 'build', tasks: ['build-3-legs'] }}>
 *        <Step fig="fig-5-1a" set={{ route: { points: ['village-1', 'peak-9', 'trig'] }, leg: 2, show: ['checkpoints'] }}>
 * The map canvas is LTR (north up); the table, the controls and every Hebrew sentence live outside it, except the
 * names printed on the map and the waypoint names.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional except `id`, which the .astro wrapper takes from the Spread)
 *   preset      map preset (src/terrain/presets.ts). Default 'hills'.
 *   center      map point at the centre of the view (metres from the SW corner). Default: the sheet's centre.
 *   span        width of ground shown, metres. Default: the whole sheet.
 *   layers      partial Layers (src/sims/map/draw.ts). Default: all but hill shading.
 *   mode        'build' | 'fill' | 'review' | 'tactics' | 'safety' | 'workshop' | 'military'. Default 'build'.
 *   route       the initial route: { points: (Pt | string)[], follow?: (string | null)[] }. A string is a landmark id
 *               (landmarkById: village-1, peak-9, spring-1, trig, building-1 …), a Pt is [x, y] metres from the SW
 *               corner. follow[i] is the id of the way leg i (points[i] → points[i+1]) follows (road-1, track-2,
 *               path-1), or null. A follow that is not within 60 m of both ends of its leg is dropped.
 *   editable    the learner may add / move / remove waypoints. Default: true in build, tactics, safety and workshop
 *               when no `route` is given, false otherwise.
 *   factor      Naismith multiplier. Default 1.
 *   factors     chips the learner chooses the factor from: [{ label, value }] (the lesson writes the labels).
 *   ask         'fill': the table fields the learner fills in. Default ['gridAz','magAz','length','climb','minutes'];
 *               any of 'gridAz' | 'magAz' | 'length' (metres) | 'climb' (metres) | 'minutes'.
 *   table       'review': per leg (index 0 = leg 1) a partial { gridAz?, magAz?, length?, climb?, minutes?, ref? }
 *               of the values shown; a field not given shows the true value. A shown value is "wrong" when
 *               diagnoseEntry says so.
 *   leg         the selected leg, 1-based (tactics, profile, highlight). Default none; the tactics overlays
 *               fall back to leg 1.
 *   show        overlays: 'checkpoints' | 'catching' | 'cone' | 'aimoff' | 'profile' | 'refuge'. Default none
 *               ('refuge' in mode 'safety').
 *   errDeg      half-angle of the error cone, degrees. Default 5.
 *   aim         initial aim-off: { leg?, feature?, deg?, side? } (feature = way id; side 'left' | 'right').
 *               Default: the way the selected leg ends on (within 60 m), 0°, 'right'.
 *   startTime   'HH:MM'. Default '08:00'. sunset 'HH:MM'. Default '17:00'. margin: finish this many minutes before
 *               sunset. Default 60. breaks: minutes of rest added to the walking time. Default 0.
 *   requirements  'workshop': a RouteRequirements (src/terrain/route.ts; start / end are Pt).
 *   markers     extra overlay markers [{ id, at: [x, y], label? }].
 *   digits      digits per axis of the נ״צ column. Default 4.
 *   tasks       task ids (below)
 *   alt         accessible description of the map.
 *
 * MODE 'military' (chapter 9; the panel is in MilitaryPanels.tsx, the engine in src/terrain/military.ts). Editable like
 * 'build'. The map shows the `areas` layer (fictional firing zones, target areas, minefield) unless `layers` says
 * otherwise; legs are red where they lie inside an area. Under the map: the points table (נ.צ numbers), the cut-off
 * (שעת גג) and safety cut-off (שעת גג בטיחותית), the conflicts list, and the safety-overlay toggle (שקף בטיחות).
 *   sector      the sector boundary (גבולות גזרה): a polygon [[x, y], …] or two points, the SW and NE corners of a rectangle.
 *   controls    point numbers (1-based) marked as control points (נקודות בקרה) at the start.
 *   startTime   'HH:MM' (as above). night, heavy: night time / more than 40 % of body weight, for the IDF pace.
 *   breaks      minutes of halt at each control point (not the first or last point); the cut-off adds one halt per
 *               such control point. extra: minutes for heat or cold.
 *   longest     metres of the longest route, for the safety cut-off (the route built is also considered).
 *   overlay     start with the safety overlay on: a blank sheet with the grid, the sector, the areas, the route and its
 *               numbered points. overlayText: { names?, team?, phone? } printed in the overlay's text box.
 *   requirements  start / end (as in 'workshop') give the clear-route task its two ends.
 * Step keys added: controls, night, heavy, breaks, extra, overlay.
 * Readouts added: "cutoff" (data-minutes), "safety-cutoff" (data-minutes), "idf-minutes", "naismith-minutes", "idf-pace",
 * "route-length", "conflicts" (data-count), "eta" (data-n, data-minutes; one per point), "cutoff-check" (data-ok).
 * Tasks added: clear-route (a route from the requirements' start to its end with no conflict), set-cutoff (the learner
 * types the cut-off, within 1 minute), two-controls (two control points marked on a clear route).
 *
 * MODE 'trails' (lesson 10.1; the panel is in CivilianPanels.tsx, the engine in src/terrain/trails.ts). Editable like
 * 'build'. The map shows the `trails` layer (fictional marked trails with their numbers, the nature reserve) unless
 * `layers` says otherwise. A leg may follow a marked trail as it follows a way: a trail id (trail-1 …) in `follow`
 * and in the leg's "how" select. In place of the leg table, the panel gives per leg the metres on a marked trail, on an
 * unmarked way and cross-country, every forbidden stretch (inside the nature reserve and not on a marked trail:
 * drawn red on the map) and a total line.
 *   minTrailPct  the share of the route on marked trails the task asks for, percent. Default 80.
 *   requirements start / end (as in 'workshop') give the trail-route task its two ends.
 * Readouts: "route-length" (data-metres), "trail-share" (data-pct, data-metres), "way-metres", "open-metres",
 * "forbidden-metres" (data-metres), "forbidden" (data-count), "trail-route-ok" (data-ok). Table cells carry data-leg and
 * data-field (leg | route | how | length | trail | way | open | forbidden | minutes).
 * Task: trail-route (a route from the requirements' start to its end with no forbidden stretch and at least
 * minTrailPct percent on marked trails).
 *
 * MODE 'trip' (lesson 10.3; the panel is in CivilianPanels.tsx, the engine in src/terrain/trip.ts). Editable like
 * 'build'; the `trails` layer is on. The leg table stays, and under it the hike plan: start time, breaks, hikers, the
 * Naismith factor (a field, and the `factors` chips), region (north or south), the day (normal or hot) and the IMS
 * heat-load level (the six levels, verbatim). It shows the walking time (Naismith × factor), the finish and the two
 * daylight rules each labelled with its source (MoE for schools: about an hour before dark; INPA: before dark; dark =
 * `sunset`), the water per person by each source side by side with the course's suggestion (the largest of them,
 * labelled as the course's), the heat-load warning at heavy or extreme (MoE for schools, INPA for everyone) and the
 * route note (הודעה על המסלול) with its points, grid references, start, expected finish, hikers and a phone placeholder.
 *   sunset      'HH:MM'. Default '17:00'. startTime 'HH:MM'. Default '08:00'. breaks: minutes of rest. Default 0.
 *   region      'north' | 'south'. Default 'north'. day: 'normal' | 'hot'. Default 'normal'.
 *   heat        'none' | 'light' | 'moderate' | 'medium' | 'heavy' | 'extreme' (the IMS levels). Default 'none'.
 *   hikers      the number of hikers. Default 4.
 * Readouts: "walk-minutes", "trip-minutes", "finish-time" (data-minutes), "daylight-moe" / "daylight-inpa" (data-ok),
 * "water-suggested" / "water-group" (data-litres), "water-check" (data-ok), "heat-level" (data-level), "heat-warning"
 * (data-warn), "route-note" (data-complete). Table cells of the water table carry data-source and data-field="litres".
 * Tasks: plan-daylight (a route whose finish is at least 60 minutes before sunset), plan-water (the learner types a
 * water per person at least the course's suggestion), route-note (the learner made the note and every field is filled).
 *
 * STEP-SETTABLE KEYS: center, span, route, follow (array, per leg), leg (1-based, null clears), show, aim, errDeg,
 * startTime, factor, markers, reveal ('fill': show the answers; 'review': show which cells were wrong); 'military' adds
 * controls, night, heavy, breaks, extra, overlay; 'trip' adds region, day, heat, hikers and breaks.
 * A step never ticks a task.
 *
 * READOUTS carry data-readout =
 *   "total-length" (data-metres), "total-climb" (data-metres), "total-minutes" (data-minutes; Naismith × factor +
 *   breaks), "finish-time" (data-minutes after midnight; safety), "lateral-error" (data-metres; cone),
 *   "aim-walk" (data-grid, data-mag, data-metres to the hit), "aim-along" (data-metres, data-turn),
 *   "catching" (data-metres past the end, data-feature).
 *   Table cells carry data-leg (1-based) and data-field (ref | gridAz | magAz | length | climb | descent | minutes
 *   | checks | how).
 *
 * TASKS (ticked only by the learner's own action)
 *   build-3-legs       the learner built a route of 3 legs or more
 *   follow-way         the learner set a leg to follow a way
 *   fill-table         every asked cell ✓ in one check
 *   find-errors        every wrong cell marked and no false mark, at a check
 *   aim-off            an aim-off (offset above 0) whose line meets the feature
 *   plan-safety        a start time / factor / route whose finish is within sunset − margin
 *   meet-requirements  every requirement ✓ on a route the learner built
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { toScreen, toWorld, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, WideSlider, type TaskDef } from '~/sims/core/SimShell';
import { buildMap, type GeneratedMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { compassPointHe, dist, norm360, travel, type Pt } from '~/terrain/geo';
import { formatGridRef } from '~/terrain/gridref';
import { landmarkById, landmarks } from '~/terrain/orientation';
import {
  LINEAR_HE,
  aimOff,
  catchingFeature,
  checkRequirements,
  clock,
  DIAGNOSIS_HE,
  diagnoseEntry,
  lateralError,
  linearFeatures,
  nearestWay,
  parseClock,
  pathProfile,
  pointAtArc,
  projectOnPolyline,
  refugeFrom,
  routeFacts,
  sharedWays,
  snapLandmark,
  subPolyline,
  type EntryDiagnosis,
  type LegField,
  type LegFacts,
  type RouteRequirements,
} from '~/terrain/route';
import { ALL_LAYERS, drawMap, scr, type Layers } from '~/sims/map/draw';
import { MAP, label, marker, strokePath } from '~/sims/map/symbols';
import { routeConflicts } from '~/terrain/military';
import { DEFAULT_MIN_TRAIL_PCT, mapWithTrails, routeTrailCheck, trailById, trailLabel, trailRouteOk } from '~/terrain/trails';
import type { DayType, HeatLevelId, Region } from '~/terrain/trip';
import { TripPanel, TrailsPanel, drawForbidden, initTrip, tripFacts, type TripState } from './CivilianPanels';
import { MilitaryPanel, cutoffMatches, drawConflicts, drawNumbered, drawSafetySheet, drawSector, initMil, milFacts, sectorPolygon, type MilInit, type MilState, type OverlayText, type SectorInit } from './MilitaryPanels';

export type RouteMode = 'build' | 'fill' | 'review' | 'tactics' | 'safety' | 'workshop' | 'military' | 'trails' | 'trip';
export type RouteOverlay = 'checkpoints' | 'catching' | 'cone' | 'aimoff' | 'profile' | 'refuge';

export interface RouteInit {
  points: (Pt | string)[];
  follow?: (string | null)[];
}
export interface FactorChip {
  label: string;
  value: number;
}
export interface TableCell {
  gridAz?: number;
  magAz?: number;
  length?: number;
  climb?: number;
  minutes?: number;
  ref?: string;
}
export interface AimInit {
  leg?: number;
  feature?: string;
  deg?: number;
  side?: 'left' | 'right';
}
export interface ExtraMarker {
  id: string;
  at: Pt;
  label?: string;
}

export interface RouteBuilderProps {
  id: string;
  preset?: PresetName;
  center?: Pt;
  span?: number;
  layers?: Partial<Layers>;
  mode?: RouteMode;
  route?: RouteInit;
  editable?: boolean;
  factor?: number;
  factors?: FactorChip[];
  ask?: LegField[];
  table?: TableCell[];
  leg?: number;
  show?: RouteOverlay[];
  errDeg?: number;
  aim?: AimInit;
  startTime?: string;
  sunset?: string;
  margin?: number;
  breaks?: number;
  requirements?: RouteRequirements;
  markers?: ExtraMarker[];
  digits?: number;
  tasks?: string[];
  alt?: string;
  /** 'military': see the header */
  sector?: SectorInit;
  controls?: number[];
  night?: boolean;
  heavy?: boolean;
  extra?: number;
  longest?: number;
  overlay?: boolean;
  overlayText?: OverlayText;
  /** 'trails': share of the route on marked trails the task asks for, percent. Default 80 */
  minTrailPct?: number;
  /** 'trip': see the header */
  region?: Region;
  day?: DayType;
  heat?: HeatLevelId;
  hikers?: number;
}

interface Wp {
  at: Pt;
  id?: string;
}

const TASKS: Record<string, string> = {
  'build-3-legs': 'בנו ציר של 3 רגליים לפחות: לחצו על המפה כדי להוסיף נקודות ציר.',
  'follow-way': 'קבעו שרגל אחת בציר תלך לאורך דרך, ולא באזימוט.',
  'fill-table': 'מלאו את כל התאים בטבלת הציר, ובדקו: כולם צריכים להיות נכונים בבדיקה אחת.',
  'find-errors': 'סמנו את כל התאים השגויים בטבלה, בלי לסמן תא נכון, ובדקו.',
  'aim-off': 'הטו את האזימוט כך שהקו ייפגש עם הדרך, בצד הנכון של היעד.',
  'plan-safety': 'בחרו שעת יציאה (או גורם) כך שהציר מסתיים לפחות שעה לפני השקיעה.',
  'meet-requirements': 'בנו ציר שמקיים את כל הדרישות ברשימה.',
  'clear-route': 'בנו ציר מנקודת ההתחלה לנקודת הסיום בלי להיכנס לשטח אש או לשדה מוקשים, ובלי להתקרב ל-200 מ׳ מאזור מטרות.',
  'set-cutoff': 'חשבו את שעת הגג של הציר וכתבו אותה בתיבה: ההפרש מותר עד דקה.',
  'two-controls': 'סמנו לפחות שתי נקודות בקרה בציר נקי.',
  'plan-daylight': 'בחרו שעת יציאה, הפסקות או גורם כך שהטיול מסתיים לפחות שעה לפני השקיעה.',
  'plan-water': 'כתבו כמה מים לאדם אתם לוקחים: לפחות הצעת הקורס.',
  'route-note': 'צרו הודעה על המסלול כשכל פרטיה מלאים: ציר, שעות, מספר מטיילים וטלפון.',
};

const FIELD_HE: Record<LegField, string> = {
  gridAz: 'אזימוט רשת',
  magAz: 'אזימוט מגנטי',
  length: 'מרחק (מ׳)',
  climb: 'עלייה (מ׳)',
  minutes: 'זמן (דק׳)',
};
const LEG_FIELDS: LegField[] = ['gridAz', 'magAz', 'length', 'climb', 'minutes'];
const DEFAULT_ASK: LegField[] = LEG_FIELDS;
const EDIT_MODES: RouteMode[] = ['build', 'tactics', 'safety', 'workshop', 'military', 'trails', 'trip'];

const C_COMPASS = MAP.overlay2;
const C_FOLLOW = '#0f766e';
const C_BAD = '#dc2626';
const C_AIM = '#b45309';

const deg0 = (x: number) => Math.round(norm360(x)) % 360;
const fmtKm = (m: number) => `${(m / 1000).toFixed(1)} ק״מ`;
const fmtM = (m: number) => `${Math.round(m)} מ׳`;
const pad2 = (n: number) => String(n).padStart(2, '0');
const fmtHM = (minutes: number) => {
  const r = Math.round(minutes);
  return `${Math.floor(r / 60)}:${pad2(r % 60)}`;
};

const resolvePts = (m: GeneratedMap, pts: readonly (Pt | string)[]): Wp[] =>
  pts.flatMap((p): Wp[] => {
    if (typeof p === 'string') {
      const l = landmarkById(m, p);
      return l ? [{ at: l.at, id: l.id }] : [];
    }
    return [{ at: [p[0], p[1]] as Pt }];
  });

/** A way's name in Hebrew: its kind, numbered when the map has several of that kind. */
function wayName(m: GeneratedMap, id: string): string {
  const tr = trailById(m, id);
  if (tr) return trailLabel(tr);
  const w = m.features.ways.find((x) => x.id === id);
  if (!w) return 'דרך';
  const same = m.features.ways.filter((x) => x.kind === w.kind).length;
  return same > 1 ? `${LINEAR_HE[w.kind as 'road']} ${id.split('-')[1]}` : LINEAR_HE[w.kind as 'road'];
}

const bd = (s: string | number) => <bdi dir="ltr">{s}</bdi>;

// ---------------------------------------------------------------------------------------------------------------
// elevation profile (a canvas under the map)

function Profile({ data, interval, ariaLabel }: { data: { d: number[]; z: number[] } | null; interval: number; ariaLabel: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !data) return;
    const paint = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      c.width = Math.max(1, Math.round(r.width * dpr));
      c.height = Math.max(1, Math.round(r.height * dpr));
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      const L = 34;
      const R = 8;
      const T = 8;
      const B = 18;
      const total = data.d[data.d.length - 1] || 1;
      const zlo = Math.floor(Math.min(...data.z) / interval) * interval;
      let zhi = Math.ceil(Math.max(...data.z) / interval) * interval;
      if (zhi === zlo) zhi += interval;
      const X = (d: number) => L + (d / total) * (r.width - L - R);
      const Y = (z: number) => T + (1 - (z - zlo) / (zhi - zlo)) * (r.height - T - B);
      const n = (zhi - zlo) / interval;
      const every = Math.max(1, Math.ceil(n / 24));
      const labelEvery = Math.max(1, Math.ceil(n / 4));
      ctx.font = '10px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      for (let k = 0; k <= n; k += every) {
        const z = zlo + k * interval;
        ctx.strokeStyle = 'rgba(168, 101, 58, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(L, Y(z));
        ctx.lineTo(r.width - R, Y(z));
        ctx.stroke();
        if (k % labelEvery === 0 || k === n) {
          ctx.fillStyle = '#4b4439';
          ctx.fillText(String(z), L - 4, Y(z));
        }
      }
      ctx.beginPath();
      ctx.moveTo(X(0), Y(data.z[0]));
      data.d.forEach((d, i) => ctx.lineTo(X(d), Y(data.z[i])));
      ctx.lineTo(X(total), r.height - B);
      ctx.lineTo(X(0), r.height - B);
      ctx.closePath();
      ctx.fillStyle = 'rgba(91, 63, 196, 0.13)';
      ctx.fill();
      ctx.beginPath();
      data.d.forEach((d, i) => (i === 0 ? ctx.moveTo(X(d), Y(data.z[i])) : ctx.lineTo(X(d), Y(data.z[i]))));
      ctx.strokeStyle = MAP.overlay2;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = '#4b4439';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText('0', L, r.height - 4);
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(total)), r.width - R, r.height - 4);
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(c);
    return () => ro.disconnect();
  }, [data, interval]);
  return <canvas ref={ref} class="route-profile-canvas" role="img" aria-label={ariaLabel} />;
}

// ---------------------------------------------------------------------------------------------------------------

export default function RouteBuilder(props: RouteBuilderProps) {
  const preset: PresetName = props.preset && isPreset(props.preset) ? props.preset : 'hills';
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const W = map.terrain.width;
  const H = map.terrain.height;
  const mode: RouteMode = props.mode ?? 'build';
  const editable = props.editable ?? (EDIT_MODES.includes(mode) && !props.route);
  const ask = props.ask ?? DEFAULT_ASK;
  const civilian = mode === 'trails' || mode === 'trip';
  // trails and trip: route facts and the follow choices see marked trails as ways; the map itself is drawn from `map`
  const fmap = useMemo(() => (civilian ? mapWithTrails(map) : map), [map, civilian]);
  const layers: Layers = useMemo(() => ({ ...ALL_LAYERS, ...(mode === 'military' ? { areas: true } : {}), ...(civilian ? { trails: true } : {}), ...props.layers }), []);

  const initial = () => ({
    wps: props.route ? resolvePts(map, props.route.points) : [],
    follow: props.route?.follow ?? [],
    center: props.center ?? ([W / 2, H / 2] as Pt),
    span: props.span ?? W,
    selected: props.leg !== undefined ? props.leg - 1 : props.aim?.leg !== undefined ? props.aim.leg - 1 : null,
    show: props.show ?? (mode === 'safety' ? (['refuge'] as RouteOverlay[]) : []),
    errDeg: props.errDeg ?? 5,
    aimDeg: props.aim?.deg ?? 0,
    aimSide: props.aim?.side ?? 'right',
    aimFeature: props.aim?.feature ?? null,
    startTime: props.startTime ?? '08:00',
    factor: props.factor ?? 1,
    markers: props.markers ?? [],
    mil: initMil({ controls: props.controls, night: props.night, heavy: props.heavy, breaks: props.breaks, extra: props.extra, overlay: props.overlay } satisfies MilInit),
    trip: initTrip({ breaks: props.breaks, hikers: props.hikers, region: props.region, day: props.day, heat: props.heat }),
  });
  const init = useMemo(initial, []);
  const [wps, setWps] = useState<Wp[]>(init.wps);
  const [follow, setFollow] = useState<(string | null)[]>(init.follow);
  const [center, setCenter] = useState<Pt>(init.center);
  const [span, setSpan] = useState<number>(init.span);
  const [selected, setSelected] = useState<number | null>(init.selected);
  const [show, setShow] = useState<RouteOverlay[]>(init.show);
  const [errDeg, setErrDeg] = useState<number>(init.errDeg);
  const [aimDeg, setAimDeg] = useState<number>(init.aimDeg);
  const [aimSide, setAimSide] = useState<'left' | 'right'>(init.aimSide);
  const [aimFeature, setAimFeature] = useState<string | null>(init.aimFeature);
  const [startTime, setStartTime] = useState<string>(init.startTime);
  const [factor, setFactor] = useState<number>(init.factor);
  const [markers, setMarkers] = useState<ExtraMarker[]>(init.markers);
  const [mil, setMilState] = useState<MilState>(init.mil);
  const setMil = (patch: Partial<MilState>) => {
    learner();
    setMilState((m) => ({ ...m, ...patch }));
  };
  const [trip, setTripState] = useState<TripState>(init.trip);
  const setTrip = (patch: Partial<TripState>) => {
    learner();
    setTripState((t) => ({ ...t, ...patch }));
  };
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, EntryDiagnosis | 'empty'>>({});
  const [marks, setMarks] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);
  const [revealed, setRevealed] = useState(false);
  /** true after a learner action, false after a step: only the first may tick a task */
  const byLearner = useRef(false);
  const sunsetMin = parseClock(props.sunset ?? '17:00');
  const margin = props.margin ?? 60;
  const breaks = props.breaks ?? 0;

  const learner = () => {
    byLearner.current = true;
  };

  const reset = () => {
    const s = initial();
    byLearner.current = false;
    setWps(s.wps);
    setFollow(s.follow);
    setCenter(s.center);
    setSpan(s.span);
    setSelected(s.selected);
    setShow(s.show);
    setErrDeg(s.errDeg);
    setAimDeg(s.aimDeg);
    setAimSide(s.aimSide);
    setAimFeature(s.aimFeature);
    setStartTime(s.startTime);
    setFactor(s.factor);
    setMarkers(s.markers);
    setMilState(s.mil);
    setTripState(s.trip);
    setInputs({});
    setResults({});
    setMarks([]);
    setChecked(false);
    setRevealed(false);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        byLearner.current = false;
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpan(st.span);
        if (st.route && typeof st.route === 'object') {
          const r = st.route as unknown as RouteInit;
          setWps(resolvePts(map, r.points ?? []));
          setFollow(r.follow ?? []);
          setInputs({});
          setResults({});
          setMarks([]);
          setChecked(false);
        }
        if (Array.isArray(st.follow)) setFollow(st.follow as (string | null)[]);
        if (st.leg === null) setSelected(null);
        else if (typeof st.leg === 'number') setSelected(st.leg - 1);
        if (Array.isArray(st.show)) setShow(st.show as RouteOverlay[]);
        if (st.aim && typeof st.aim === 'object') {
          const a = st.aim as AimInit;
          if (typeof a.leg === 'number') setSelected(a.leg - 1);
          if (typeof a.feature === 'string') setAimFeature(a.feature);
          if (typeof a.deg === 'number') setAimDeg(a.deg);
          if (a.side === 'left' || a.side === 'right') setAimSide(a.side);
        }
        if (typeof st.errDeg === 'number') setErrDeg(st.errDeg);
        if (typeof st.startTime === 'string') setStartTime(st.startTime);
        if (typeof st.factor === 'number') setFactor(st.factor);
        if (Array.isArray(st.markers)) setMarkers(st.markers as unknown as ExtraMarker[]);
        const mp: Partial<MilState> = {};
        if (Array.isArray(st.controls)) mp.controls = st.controls as unknown as number[];
        for (const k of ['night', 'heavy', 'overlay'] as const) if (typeof st[k] === 'boolean') mp[k] = st[k] as boolean;
        for (const k of ['breaks', 'extra'] as const) if (typeof st[k] === 'number') mp[k] = st[k] as number;
        if (Object.keys(mp).length) setMilState((m) => ({ ...m, ...mp }));
        const tp: Partial<TripState> = {};
        if (typeof st.breaks === 'number') tp.breaks = st.breaks as number;
        if (typeof st.hikers === 'number') tp.hikers = st.hikers as number;
        if (st.region === 'north' || st.region === 'south') tp.region = st.region;
        if (st.day === 'normal' || st.day === 'hot') tp.day = st.day;
        if (typeof st.heat === 'string') tp.heat = st.heat as HeatLevelId;
        if (Object.keys(tp).length) setTripState((t) => ({ ...t, ...tp }));
        if (typeof st.reveal === 'boolean') {
          setRevealed(st.reveal);
          setChecked(st.reveal);
        }
      }),
    [],
  );

  // ------------------------------------------------------------------------------------------------------------
  // the route and its numbers

  const sf = useMemo(
    () =>
      wps.slice(1).map((w, i) => {
        const f = follow[i];
        return f && sharedWays(fmap, wps[i].at, w.at).includes(f) ? f : null;
      }),
    [fmap, wps, follow],
  );
  const plan = useMemo(() => ({ points: wps.map((w) => w.at), follow: sf }), [wps, sf]);
  const rf = useMemo(() => routeFacts(fmap, plan, factor), [fmap, plan, factor]);
  const legs = rf.legs;
  const labels = useMemo(() => {
    let k = 0;
    return wps.map((w) => (w.id ? (landmarkById(map, w.id)?.label ?? w.id) : `נ${++k}`));
  }, [map, wps]);
  const selIdx = selected !== null && selected >= 0 && selected < legs.length ? selected : null;
  const tacticIdx = selIdx ?? (legs.length ? 0 : null);
  const tLeg: LegFacts | null = tacticIdx !== null ? legs[tacticIdx] : null;
  const activeLegs = selIdx !== null ? [selIdx] : legs.map((_, i) => i);
  const breaksNow = mode === 'trip' ? trip.breaks : breaks;
  const totalMinutes = rf.minutes + (mode === 'military' ? 0 : breaksNow);
  const sectorPoly = useMemo(() => sectorPolygon(props.sector), []);
  const mc = useMemo(() => (mode === 'military' ? routeConflicts(map, plan) : null), [map, plan]);
  const tc = useMemo(() => (mode === 'trails' ? routeTrailCheck(map, plan, factor) : null), [map, plan, factor]);
  const minTrailPct = props.minTrailPct ?? DEFAULT_MIN_TRAIL_PCT;
  const sunsetText = props.sunset ?? '17:00';
  const tf = useMemo(() => (mode === 'trip' ? tripFacts(map, plan.points, rf.length, rf.minutes, trip, startTime, sunsetText) : null), [map, plan, rf, trip, startTime, sunsetText]);
  const mf = useMemo(() => (mode === 'military' ? milFacts(map, plan, rf.length, rf.minutes, mil, startTime, factor, props.longest) : null), [map, plan, rf, mil, startTime, factor]);

  const catchRes = useMemo(
    () => (show.includes('catching') ? legs.map((l) => (l.follow ? null : catchingFeature(map, l.from, l.to))) : []),
    [map, legs, show],
  );
  const refuges = useMemo(
    () => (show.includes('refuge') ? wps.map((w) => refugeFrom(map, w.at)) : []),
    [map, wps, show],
  );

  // aim-off: the leg's end lies on a way (within 60 m): aim to one side of it and walk along it
  const aimWayId = aimFeature ?? (tLeg && !tLeg.follow ? (nearestWay(map, tLeg.to, 60)?.id ?? null) : null);
  const aimFeat = aimWayId ? linearFeatures(map).find((f) => f.id === aimWayId) ?? null : null;
  const aimTarget: Pt | null = tLeg && aimFeat ? projectOnPolyline(aimFeat.points, tLeg.to).at : null;
  const aimRes = useMemo(
    () => (show.includes('aimoff') && tLeg && !tLeg.follow && aimWayId && aimTarget ? aimOff(map, tLeg.from, aimTarget, aimWayId, aimDeg, aimSide) : null),
    [map, show, tLeg, aimWayId, aimTarget?.[0], aimTarget?.[1], aimDeg, aimSide],
  );

  const reqRes = useMemo(
    () => (props.requirements ? checkRequirements(map, plan, props.requirements, factor) : []),
    [map, plan, factor],
  );
  const failingLegs = useMemo(() => new Set(reqRes.flatMap((r) => (r.ok ? [] : (r.legs ?? []).map((n) => n - 1)))), [reqRes]);

  const profileData = useMemo(() => {
    if (!show.includes('profile') || !legs.length) return null;
    const ls = selIdx !== null ? [legs[selIdx]] : legs;
    const path: Pt[] = [];
    for (const l of ls) for (const p of l.path) if (!path.length || dist(path[path.length - 1], p) > 0.5) path.push(p);
    return pathProfile(map, path);
  }, [map, legs, show, selIdx]);

  // safety
  const start = parseClock(startTime);
  const finish = start === null ? null : start + totalMinutes;
  const latest = sunsetMin === null ? null : sunsetMin - margin;
  const safeOk = finish !== null && latest !== null && finish <= latest;

  // review: which shown values are wrong
  const shown = (i: number, f: LegField): number => props.table?.[i]?.[f] ?? legs[i][f];
  const wrongCells = useMemo(() => {
    const out: Record<string, EntryDiagnosis> = {};
    if (mode !== 'review') return out;
    legs.forEach((lf, i) => {
      for (const f of LEG_FIELDS) {
        const d = diagnoseEntry(lf, f, props.table?.[i]?.[f] ?? lf[f]);
        if (d !== 'ok') out[`${i}:${f}`] = d;
      }
    });
    return out;
  }, [mode, legs, props.table]);

  // ------------------------------------------------------------------------------------------------------------
  // tasks

  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);
  useEffect(() => {
    if (byLearner.current && editable && legs.length >= 3) done('build-3-legs');
  }, [wps]);
  useEffect(() => {
    if (byLearner.current && sf.some(Boolean)) done('follow-way');
  }, [sf]);
  useEffect(() => {
    if (byLearner.current && aimRes && aimDeg > 0) done('aim-off');
  }, [aimDeg, aimSide, aimWayId, tacticIdx]);
  useEffect(() => {
    if (byLearner.current && mode === 'safety' && legs.length && safeOk) done('plan-safety');
  }, [startTime, factor, wps]);
  useEffect(() => {
    if (byLearner.current && editable && wps.length >= 2 && reqRes.length && reqRes.every((r) => r.ok)) done('meet-requirements');
  }, [reqRes]);
  useEffect(() => {
    if (mode !== 'military' || !byLearner.current || !mc?.clear || wps.length < 2) return;
    const r = props.requirements;
    if (r?.start && r?.end && dist(wps[0].at, r.start) <= 80 && dist(wps[wps.length - 1].at, r.end) <= 80) done('clear-route');
    if (mil.controls.filter((n) => n > 1 && n < wps.length).length >= 2) done('two-controls');
  }, [mc, wps, mil.controls]);
  useEffect(() => {
    if (mode === 'military' && byLearner.current && mf && cutoffMatches(mil.cutInput, mf.cutMin)) done('set-cutoff');
  }, [mil.cutInput, mf]);
  useEffect(() => {
    if (mode !== 'trails' || !byLearner.current || !tc || wps.length < 2 || !trailRouteOk(tc, minTrailPct)) return;
    const r = props.requirements;
    if (r?.start && r?.end && !(dist(wps[0].at, r.start) <= 80 && dist(wps[wps.length - 1].at, r.end) <= 80)) return;
    done('trail-route');
  }, [tc, wps]);
  useEffect(() => {
    if (mode === 'trip' && byLearner.current && legs.length && tf?.times.moe?.ok) done('plan-daylight');
  }, [tf]);
  useEffect(() => {
    if (mode === 'trip' && byLearner.current && tf?.waterOk) done('plan-water');
  }, [tf]);
  useEffect(() => {
    if (mode === 'trip' && byLearner.current && trip.noteShown && tf?.note.complete) done('route-note');
  }, [tf, trip.noteShown]);

  // ------------------------------------------------------------------------------------------------------------
  // drawing

  const viewNow = useRef<View | null>(null);
  const draw = ({ ctx, view }: FrameInfo) => {
    const v: View = { ...view, ppm: view.w / span, ox: center[0], oy: center[1] };
    viewNow.current = v;
    const S = (p: Pt) => toScreen(v, p[0], p[1]);
    if (mode === 'military' && mil.overlay) {
      drawSafetySheet(ctx, v, map, { sector: sectorPoly, legs, points: wps.map((w) => w.at), controls: mil.controls, mc });
      return;
    }
    drawMap(ctx, v, map, layers);
    if (mode === 'military' && sectorPoly) drawSector(ctx, v, sectorPoly);

    // the way a catching feature or an aim-off refers to, highlighted under the legs
    if (show.includes('catching')) {
      catchRes.forEach((c, i) => {
        if (!c || !activeLegs.includes(i)) return;
        const f = linearFeatures(map).find((x) => x.id === c.feature);
        if (!f) return;
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
        ctx.lineWidth = 9;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        strokePath(ctx, scr(v, f.points));
        ctx.restore();
      });
    }
    if (show.includes('aimoff') && aimFeat && tLeg && !tLeg.follow) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      strokePath(ctx, scr(v, aimFeat.points));
      ctx.restore();
    }

    // legs
    legs.forEach((l, i) => {
      const pts = scr(v, l.path);
      const isSel = selIdx === i;
      const bad = failingLegs.has(i);
      const col = bad ? C_BAD : l.follow ? C_FOLLOW : C_COMPASS;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (isSel || bad) {
        ctx.strokeStyle = bad ? 'rgba(220, 38, 38, 0.28)' : 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = isSel ? 10 : 9;
        strokePath(ctx, pts);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = isSel ? 4.5 : 3;
      if (!l.follow) ctx.setLineDash([]);
      strokePath(ctx, pts);
      // arrow head near the end
      const len = l.length;
      if (len > 40) {
        const a = S(pointAtArc(l.path, len * 0.82));
        const b = S(pointAtArc(l.path, len * 0.86));
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(b[0] + Math.cos(ang) * 6, b[1] + Math.sin(ang) * 6);
        ctx.lineTo(b[0] + Math.cos(ang + 2.5) * 8, b[1] + Math.sin(ang + 2.5) * 8);
        ctx.lineTo(b[0] + Math.cos(ang - 2.5) * 8, b[1] + Math.sin(ang - 2.5) * 8);
        ctx.closePath();
        ctx.fill();
      }
      // leg number
      const m = S(pointAtArc(l.path, len * 0.5));
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(m[0], m[1], 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      label(ctx, String(i + 1), m[0], m[1], { size: 11, weight: 700, color: col });
    });

    if (mode === 'military' && mc) drawConflicts(ctx, v, legs, mc);
    if (mode === 'trails' && tc) drawForbidden(ctx, v, tc);

    // tactics: checkpoints
    if (show.includes('checkpoints')) {
      for (const i of activeLegs) {
        legs[i].crossings.forEach((c, k) => {
          const [x, y] = S(c.at);
          ctx.save();
          ctx.fillStyle = '#fff7e0';
          ctx.strokeStyle = C_AIM;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.rect(x - 8, y - 8, 16, 16);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          label(ctx, String(k + 1), x, y, { size: 11, weight: 700, color: C_AIM });
        });
      }
    }
    // tactics: catching feature
    if (show.includes('catching')) {
      catchRes.forEach((c, i) => {
        if (!c || !activeLegs.includes(i)) return;
        ctx.save();
        ctx.strokeStyle = C_AIM;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        strokePath(ctx, [S(legs[i].to), S(c.at)]);
        ctx.restore();
        marker(ctx, ...S(c.at), 'קו עצירה', C_AIM);
      });
    }
    // tactics: error cone
    if (show.includes('cone') && tLeg && !tLeg.follow && tLeg.air > 0) {
      const d = tLeg.air;
      const e = errDeg;
      const lat = lateralError(d, e);
      const reach = d / Math.cos((e * Math.PI) / 180);
      const a = S(travel(tLeg.from, tLeg.gridAz - e, reach));
      const b = S(travel(tLeg.from, tLeg.gridAz + e, reach));
      const f0 = S(tLeg.from);
      ctx.save();
      ctx.fillStyle = 'rgba(198, 47, 107, 0.14)';
      ctx.strokeStyle = MAP.overlay;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(f0[0], f0[1]);
      ctx.lineTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 3.5;
      strokePath(ctx, [S(travel(tLeg.to, tLeg.gridAz - 90, lat)), S(travel(tLeg.to, tLeg.gridAz + 90, lat))]);
      ctx.restore();
    }
    // tactics: aim-off
    if (show.includes('aimoff') && tLeg && !tLeg.follow && aimFeat && aimTarget) {
      ctx.save();
      ctx.strokeStyle = 'rgba(28, 36, 51, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 4]);
      strokePath(ctx, [S(tLeg.from), S(aimTarget)]);
      ctx.restore();
      if (aimRes) {
        ctx.save();
        ctx.strokeStyle = MAP.overlay;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 5]);
        strokePath(ctx, [S(tLeg.from), S(aimRes.hit)]);
        ctx.setLineDash([]);
        const sHit = projectOnPolyline(aimFeat.points, aimRes.hit).s;
        const sTgt = projectOnPolyline(aimFeat.points, aimTarget).s;
        ctx.strokeStyle = C_FOLLOW;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        strokePath(ctx, scr(v, subPolyline(aimFeat.points, sHit, sTgt)));
        ctx.restore();
        const h = S(aimRes.hit);
        ctx.save();
        ctx.fillStyle = MAP.overlay;
        ctx.beginPath();
        ctx.arc(h[0], h[1], 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const t = S(aimTarget);
      ctx.save();
      ctx.strokeStyle = C_FOLLOW;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(t[0], t[1], 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // safety: ways out
    if (show.includes('refuge')) {
      const seen = new Set<string>();
      refuges.forEach((r, i) => {
        if (r.road) {
          ctx.save();
          ctx.strokeStyle = C_FOLLOW;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([5, 4]);
          strokePath(ctx, [S(wps[i].at), S(r.road.at)]);
          ctx.restore();
        }
        for (const x of [r.village && { id: r.village.id, at: r.village.at, text: r.village.name }, r.spring && { id: r.spring.id, at: r.spring.at, text: 'מעיין' }]) {
          if (x && !seen.has(x.id)) {
            seen.add(x.id);
            marker(ctx, ...S(x.at), x.text, C_FOLLOW);
          }
        }
      });
    }

    // extra markers
    for (const m of markers) marker(ctx, ...S(m.at), m.label ?? '', MAP.overlay);

    // waypoints: in the military mode numbered נ.צ points, drawn by the panel's helper
    if (mode === 'military') {
      drawNumbered(ctx, v, wps.map((w) => w.at), mil.controls, new Set(mc?.points.filter((q) => q.inside.length || q.underBuffer).map((q) => q.index) ?? []));
      return;
    }
    wps.forEach((w, i) => {
      const [x, y] = S(w.at);
      ctx.save();
      ctx.fillStyle = i === 0 ? MAP.overlay2 : '#fff';
      ctx.strokeStyle = MAP.overlay2;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (i === wps.length - 1 && i > 0) {
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      label(ctx, labels[i], x + 13, y - 13, { size: 12, weight: 700, color: MAP.overlay2 });
    });
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: W, worldHeight: H, animate: false });
  useEffect(invalidate, [map, center, span, wps, sf, selIdx, show, errDeg, aimDeg, aimSide, aimWayId, markers, failingLegs, refuges, catchRes, tLeg, aimRes, mil, mc, tc]);

  // ------------------------------------------------------------------------------------------------------------
  // pointer: drag pans or moves a waypoint, a click adds a waypoint (or picks a leg)

  const drag = useRef<{ x: number; y: number; c: Pt; moved: boolean; wp: number | null } | null>(null);
  const local = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const worldOf = (x: number, y: number): Pt | null => {
    const v = viewNow.current;
    return v ? (toWorld(v, x, y) as Pt) : null;
  };
  const clampPt = (p: Pt): Pt => [Math.min(Math.max(p[0], 0), W), Math.min(Math.max(p[1], 0), H)];
  const clampCenter = clampPt;
  const onPointerDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    const v = viewNow.current;
    let wp: number | null = null;
    if (editable && v) {
      let best = 14;
      wps.forEach((w, i) => {
        const [sx, sy] = toScreen(v, w.at[0], w.at[1]);
        const d = Math.hypot(sx - x, sy - y);
        if (d <= best) [wp, best] = [i, d];
      });
    }
    drag.current = { x, y, c: center, moved: false, wp };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const v = viewNow.current;
    if (!d || !v) return;
    const [x, y] = local(e);
    if (!d.moved && Math.hypot(x - d.x, y - d.y) < 5) return;
    d.moved = true;
    learner();
    if (d.wp !== null) {
      const p = worldOf(x, y);
      if (p) setWps((ws) => ws.map((w, i) => (i === d.wp ? { at: clampPt(p) } : w)));
    } else {
      setCenter(clampCenter([d.c[0] - (x - d.x) / v.ppm, d.c[1] + (y - d.y) / v.ppm]));
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const [x, y] = local(e);
    if (d.moved) {
      if (d.wp !== null) {
        const idx = d.wp;
        setWps((ws) => {
          const w = ws[idx];
          const s = w ? snapLandmark(map, w.at) : null;
          return s ? ws.map((q, i) => (i === idx ? { at: s.at, id: s.id } : q)) : ws;
        });
      }
      return;
    }
    if (d.wp !== null) return;
    const p = worldOf(x, y);
    if (!p || p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) return;
    if (editable) {
      addPoint(p);
      return;
    }
    // not editable: a click near a leg selects it
    const v = viewNow.current;
    if (!v) return;
    let best = 12;
    let pick: number | null = null;
    legs.forEach((l, i) => {
      const q = projectOnPolyline(l.path, p);
      if (q.d * v.ppm < best) [pick, best] = [i, q.d * v.ppm];
    });
    if (pick !== null) setSelected(pick);
  };
  const addPoint = (p: Pt) => {
    learner();
    const s = snapLandmark(map, p);
    const w: Wp = s ? { at: s.at, id: s.id } : { at: [Math.round(p[0]), Math.round(p[1])] };
    setWps((ws) => (ws.length && dist(ws[ws.length - 1].at, w.at) < 5 ? ws : [...ws, w]));
  };
  const zoom = (f: number) => setSpan((s) => Math.min(W * 1.15, Math.max(600, s * f)));
  const onKeyDown = (e: KeyboardEvent) => {
    const step = span / 10;
    const moves: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      setCenter((c) => clampCenter([c[0] + moves[e.key][0], c[1] + moves[e.key][1]]));
    } else if (e.key === '+' || e.key === '=') zoom(0.8);
    else if (e.key === '-') zoom(1.25);
  };

  // ------------------------------------------------------------------------------------------------------------
  // actions

  const undo = () => {
    learner();
    setWps((ws) => ws.slice(0, -1));
    setSelected(null);
  };
  const clear = () => {
    learner();
    setWps([]);
    setFollow([]);
    setSelected(null);
  };
  const setLegFollow = (i: number, way: string | null) => {
    learner();
    setFollow((f) => {
      const n = [...f];
      while (n.length < wps.length - 1) n.push(null);
      n[i] = way;
      return n;
    });
  };
  const addLandmark = (id: string) => {
    const l = landmarkById(map, id);
    if (!l) return;
    learner();
    setWps((ws) => [...ws, { at: l.at, id: l.id }]);
  };
  const toggleLeg = (i: number) => setSelected((s) => (s === i ? null : i));

  const checkFill = () => {
    learner();
    const res: Record<string, EntryDiagnosis | 'empty'> = {};
    let all = legs.length > 0;
    legs.forEach((lf, i) =>
      ask.forEach((f) => {
        const key = `${i}:${f}`;
        const raw = (inputs[key] ?? '').trim().replace(',', '.');
        const val = raw === '' ? NaN : Number(raw);
        if (!Number.isFinite(val)) {
          res[key] = 'empty';
          all = false;
          return;
        }
        const d = diagnoseEntry(lf, f, val);
        res[key] = d;
        if (d !== 'ok') all = false;
      }),
    );
    setResults(res);
    if (all) done('fill-table');
  };
  const toggleMark = (key: string) => {
    if (checked) return;
    learner();
    setMarks((m) => (m.includes(key) ? m.filter((k) => k !== key) : [...m, key]));
  };
  const checkReview = () => {
    learner();
    setChecked(true);
    const wrong = Object.keys(wrongCells);
    if (wrong.length && wrong.every((k) => marks.includes(k)) && marks.every((k) => k in wrongCells)) done('find-errors');
  };

  // ------------------------------------------------------------------------------------------------------------
  // the table

  const fullTable = mode !== 'fill' && mode !== 'review';
  const anyWay = legs.some((l) => sharedWays(fmap, l.from, l.to).length > 0 || l.follow);
  const showHow = (editable || legs.some((l) => l.follow)) && anyWay;
  const cellNum = (i: number, f: LegField) => {
    const v = shown(i, f);
    return f === 'gridAz' || f === 'magAz' ? `${deg0(v)}°` : String(Math.round(v));
  };

  const fillCell = (i: number, f: LegField) => {
    const key = `${i}:${f}`;
    const res = results[key];
    if (revealed) return <span class="route-answer">{bd(cellNum(i, f))}</span>;
    return (
      <span class="route-fillcell">
        <input
          class={`route-in ${res === 'ok' ? 'ok' : res ? 'bad' : ''}`}
          type="text"
          inputMode="decimal"
          dir="ltr"
          autoComplete="off"
          value={inputs[key] ?? ''}
          aria-label={`${FIELD_HE[f]}, רגל ${i + 1}`}
          data-leg={i + 1}
          data-field={f}
          onInput={(e) => {
            const val = (e.target as HTMLInputElement).value;
            learner();
            setInputs((s) => ({ ...s, [key]: val }));
            setResults((r) => {
              const { [key]: _drop, ...rest } = r;
              return rest;
            });
          }}
        />
        {res && <span class={`route-mark ${res === 'ok' ? 'ok' : 'bad'}`} aria-hidden="true">{res === 'ok' ? '✓' : '✗'}</span>}
      </span>
    );
  };

  const reviewCell = (i: number, f: LegField) => {
    const key = `${i}:${f}`;
    const marked = marks.includes(key);
    const isWrong = key in wrongCells;
    const showRes = checked || revealed;
    const state = showRes ? (marked && isWrong ? 'right' : isWrong ? 'missed' : marked ? 'falsemark' : '') : '';
    const glyph = state === 'right' ? '✓' : state === 'missed' ? '!' : state === 'falsemark' ? '✗' : '';
    return (
      <button type="button" class={`route-cell ${marked ? 'marked' : ''} ${state}`} aria-pressed={marked} aria-label={`${FIELD_HE[f]}, רגל ${i + 1}: ${cellNum(i, f)}${marked ? ', מסומן כשגוי' : ''}`} onClick={() => toggleMark(key)} data-leg={i + 1} data-field={f}>
        {bd(cellNum(i, f))}
        {glyph && <span aria-hidden="true"> {glyph}</span>}
      </button>
    );
  };

  const fieldCell = (i: number, f: LegField) => {
    if (mode === 'fill' && ask.includes(f)) return fillCell(i, f);
    if (mode === 'review') return reviewCell(i, f);
    return bd(cellNum(i, f));
  };

  const th = (text: string, f?: string) => (
    <th scope="col" data-field={f}>
      {text}
    </th>
  );

  /** the "how to walk" select of a leg, for the trails panel (the leg table has its own copy of this cell) */
  const howCell = (i: number) => {
    const l = legs[i];
    const shared = sharedWays(fmap, l.from, l.to);
    return editable && shared.length > 0 ? (
      <select class="route-select" aria-label={`אופן ההליכה ברגל ${i + 1}`} value={l.follow ?? ''} onChange={(e) => setLegFollow(i, (e.target as HTMLSelectElement).value || null)}>
        <option value="">באזימוט</option>
        {shared.map((id) => (
          <option key={id} value={id}>
            לאורך {wayName(map, id)}
          </option>
        ))}
      </select>
    ) : l.follow ? (
      `לאורך ${wayName(map, l.follow)}`
    ) : (
      'באזימוט'
    );
  };

  const table =
    legs.length === 0 ? (
      <p class="route-empty">{editable ? 'לחצו על המפה כדי להוסיף את נקודת הציר הראשונה, ואחר כך את הבאות.' : 'אין ציר להצגה.'}</p>
    ) : (
      <div class="route-table-wrap" tabIndex={0} role="region" aria-label="טבלת ציר">
        <table class="route-table">
          <thead>
            <tr>
              {th('רגל', 'leg')}
              {th('מנקודה ← לנקודה', 'route')}
              {th('נ״צ היעד', 'ref')}
              {th(FIELD_HE.gridAz, 'gridAz')}
              {th(FIELD_HE.magAz, 'magAz')}
              {th(FIELD_HE.length, 'length')}
              {th(FIELD_HE.climb, 'climb')}
              {fullTable && th('ירידה (מ׳)', 'descent')}
              {th(FIELD_HE.minutes, 'minutes')}
              {fullTable && th('נקודות אימות', 'checks')}
              {showHow && th('אופן הליכה', 'how')}
            </tr>
          </thead>
          <tbody>
            {legs.map((l, i) => {
              const shared = sharedWays(fmap, l.from, l.to);
              return (
                <tr key={i} class={selIdx === i ? 'sel' : ''} onClick={() => setSelected(i)} data-leg={i + 1}>
                  <th scope="row" data-leg={i + 1} data-field="leg">
                    <button type="button" class="route-legbtn" aria-pressed={selIdx === i} aria-label={`רגל ${i + 1}: בחירה`} onClick={(e) => (e.stopPropagation(), toggleLeg(i))}>
                      {i + 1}
                    </button>
                  </th>
                  <td data-leg={i + 1} data-field="route">
                    {labels[i]} ← {labels[i + 1]}
                  </td>
                  <td data-leg={i + 1} data-field="ref">
                    {bd(props.table?.[i]?.ref ?? formatGridRef(map.toGrid(l.to), props.digits ?? 4))}
                  </td>
                  {(['gridAz', 'magAz', 'length', 'climb'] as LegField[]).map((f) => (
                    <td key={f} data-leg={i + 1} data-field={f}>
                      {fieldCell(i, f)}
                    </td>
                  ))}
                  {fullTable && (
                    <td data-leg={i + 1} data-field="descent">
                      {bd(Math.round(l.descent))}
                    </td>
                  )}
                  <td data-leg={i + 1} data-field="minutes">
                    {fieldCell(i, 'minutes')}
                  </td>
                  {fullTable && (
                    <td data-leg={i + 1} data-field="checks">
                      {bd(l.crossings.length)}
                    </td>
                  )}
                  {showHow && (
                    <td data-leg={i + 1} data-field="how" onClick={(e) => e.stopPropagation()}>
                      {editable && shared.length > 0 ? (
                        <select
                          class="route-select"
                          aria-label={`אופן ההליכה ברגל ${i + 1}`}
                          value={l.follow ?? ''}
                          onChange={(e) => setLegFollow(i, (e.target as HTMLSelectElement).value || null)}
                        >
                          <option value="">באזימוט</option>
                          {shared.map((id) => (
                            <option key={id} value={id}>
                              לאורך {wayName(map, id)}
                            </option>
                          ))}
                        </select>
                      ) : l.follow ? (
                        `לאורך ${wayName(map, l.follow)}`
                      ) : (
                        'באזימוט'
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          {fullTable && (
            <tfoot>
              <tr>
                <th scope="row" colSpan={5}>
                  סה״כ
                </th>
                <td>{bd(Math.round(rf.length))}</td>
                <td>{bd(Math.round(rf.climb))}</td>
                <td>{bd(Math.round(rf.descent))}</td>
                <td>{bd(fmtHM(totalMinutes))}</td>
                <td />
                {showHow && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    );

  // feedback lists under the table
  const fillFeedback =
    mode === 'fill' && !revealed
      ? Object.entries(results)
          .filter(([, r]) => r !== 'ok' && r !== 'empty')
          .map(([key, r]) => {
            const [i, f] = key.split(':');
            return (
              <li key={key}>
                <b>
                  רגל {Number(i) + 1}, {FIELD_HE[f as LegField]}:
                </b>{' '}
                {DIAGNOSIS_HE[r as EntryDiagnosis]}
              </li>
            );
          })
      : [];
  const reviewFeedback =
    mode === 'review' && (checked || revealed)
      ? Object.entries(wrongCells).map(([key, d]) => {
          const [i, f] = key.split(':');
          const hit = marks.includes(key);
          return (
            <li key={key} class={hit ? 'right' : 'missed'}>
              <b>
                {hit ? '✓ מצאתם' : '! פספסתם'} · רגל {Number(i) + 1}, {FIELD_HE[f as LegField]}:
              </b>{' '}
              {DIAGNOSIS_HE[d]}
            </li>
          );
        })
      : [];
  const emptyCells = mode === 'fill' && !revealed ? Object.values(results).filter((r) => r === 'empty').length : 0;
  const falseMarks = mode === 'review' && checked ? marks.filter((k) => !(k in wrongCells)) : [];

  // ------------------------------------------------------------------------------------------------------------
  // readouts

  const catchInfo = tacticIdx !== null ? catchRes[tacticIdx] : null;
  const lat = tLeg && !tLeg.follow ? lateralError(tLeg.air, errDeg) : 0;
  const showTotals = fullTable && legs.length > 0;
  const readout = (
    <>
      {showTotals && (
        <p>
          <span>אורך הציר: </span>
          <b data-readout="total-length" data-metres={Math.round(rf.length)}>
            {fmtKm(rf.length)}
          </b>
          <span> · עלייה: </span>
          <b data-readout="total-climb" data-metres={Math.round(rf.climb)}>
            {bd(Math.round(rf.climb))} מ׳
          </b>
          {mode !== 'safety' && (
            <>
              <span> · זמן הליכה: </span>
              <b data-readout="total-minutes" data-minutes={Math.round(totalMinutes)}>
                {bd(fmtHM(totalMinutes))} שע׳
              </b>
              {factor !== 1 && <span> (גורם {bd(factor)})</span>}
            </>
          )}
        </p>
      )}
      {show.includes('catching') && tLeg && (
        <p>
          {catchInfo ? (
            <>
              <span>קו עצירה אחרי היעד של רגל {tacticIdx! + 1}: {LINEAR_HE[catchInfo.kind]}, במרחק </span>
              <b data-readout="catching" data-metres={Math.round(catchInfo.past)} data-feature={catchInfo.feature}>
                {fmtM(catchInfo.past)}
              </b>
              <span> אחרי היעד, חוצה בזווית {bd(Math.round(catchInfo.angle))}°.</span>
            </>
          ) : (
            <span data-readout="catching" data-metres="">
              {tLeg.follow ? 'רגל לאורך דרך אינה צריכה קו עצירה.' : 'אין קו עצירה ברור עד 600 מ׳ אחרי היעד.'}
            </span>
          )}
        </p>
      )}
      {show.includes('cone') && tLeg && !tLeg.follow && (
        <p>
          <span>
            סטייה של {bd(errDeg)}° באזימוט לאורך {fmtM(tLeg.air)} מרחיקה אתכם עד{' '}
          </span>
          <b data-readout="lateral-error" data-metres={Math.round(lat)}>
            {fmtM(lat)}
          </b>
          <span> מהיעד, לצד אחד או לאחר.</span>
        </p>
      )}
      {show.includes('aimoff') && tLeg && !tLeg.follow && aimFeat && (
        <p>
          {aimRes ? (
            <>
              <span>הולכים אזימוט </span>
              <b data-readout="aim-walk" data-grid={deg0(aimRes.gridAz)} data-mag={deg0(aimRes.magAz)} data-metres={Math.round(aimRes.walk)}>
                {bd(`${deg0(aimRes.gridAz)}°`)} ברשת ({bd(`${deg0(aimRes.magAz)}°`)} מגנטי)
              </b>
              <span> עד {wayName(map, aimFeat.id)}: </span>
              <b>{fmtM(aimRes.walk)}</b>
              <span>. שם פונים {compassPointHe(aimRes.turnAz)} והולכים לאורך הדרך </span>
              <b data-readout="aim-along" data-metres={Math.round(aimRes.along)} data-turn={compassPointHe(aimRes.turnAz)}>
                {fmtM(aimRes.along)}
              </b>
              <span> עד היעד.</span>
            </>
          ) : (
            <span class="route-badge warn">הקו באזימוט הזה אינו פוגש את {wayName(map, aimFeat.id)}.</span>
          )}
        </p>
      )}
      {mode === 'safety' && legs.length > 0 && (
        <p>
          <span>זמן כולל (נייסמית × גורם + הפסקות): </span>
          <b data-readout="total-minutes" data-minutes={Math.round(totalMinutes)}>
            {bd(fmtHM(totalMinutes))} שע׳
          </b>
          <span> · יציאה: </span>
          <b>{bd(start === null ? '--:--' : clock(start))}</b>
          <span> · סיום: </span>
          <b data-readout="finish-time" data-minutes={finish === null ? '' : Math.round(finish)}>
            {bd(finish === null ? '--:--' : clock(finish))}
          </b>
          <span> · שקיעה: </span>
          <b>{bd(sunsetMin === null ? '--:--' : clock(sunsetMin))}</b>
        </p>
      )}
      {mode === 'safety' && legs.length > 0 && (
        <p>
          {start === null ? (
            <span class="route-badge warn">כתבו שעת יציאה בצורה 14:00.</span>
          ) : safeOk ? (
            <span class="route-badge ok">✓ מסיימים עד {bd(clock(latest!))}</span>
          ) : (
            <span class="route-badge warn">
              ⚠ מאוחר מדי: הסיום ב-{bd(clock(finish ?? 0))}, והמועד האחרון הוא {bd(clock(latest ?? 0))} ({margin} דק׳ לפני השקיעה)
            </span>
          )}
        </p>
      )}
    </>
  );

  // ------------------------------------------------------------------------------------------------------------
  // controls

  const landmarkOptions = useMemo(() => landmarks(map), [map]);
  const profileScope = selIdx !== null ? `רגל ${selIdx + 1}` : 'כל הציר';
  const profileLegs = selIdx !== null ? [legs[selIdx]] : legs;
  const pClimb = profileLegs.reduce((s, l) => s + l.climb, 0);
  const pDescent = profileLegs.reduce((s, l) => s + l.descent, 0);

  const controls = (
    <div class="route-panel">
      <div class="group" role="group" aria-label="הציר">
        {editable && (
          <>
            <button type="button" class="toggle" onClick={undo} disabled={wps.length === 0}>
              בטל אחרון
            </button>
            <button type="button" class="toggle" onClick={clear} disabled={wps.length === 0}>
              נקה
            </button>
            <label class="route-addlm">
              <span class="sr-only">הוספת עצם מהמפה לציר</span>
              <select
                class="route-select"
                aria-label="הוספת עצם מהמפה לציר"
                value=""
                onChange={(e) => {
                  const el = e.target as HTMLSelectElement;
                  if (el.value) addLandmark(el.value);
                  el.value = '';
                }}
              >
                <option value="">הוספת עצם מהמפה…</option>
                {landmarkOptions.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <button type="button" class="toggle" onClick={() => zoom(0.8)} aria-label="התקרבות">
          +
        </button>
        <button type="button" class="toggle" onClick={() => zoom(1.25)} aria-label="התרחקות">
          −
        </button>
      </div>

      {mode === 'military' && mf ? (
        <MilitaryPanel map={map} facts={mf} conflicts={mc} mil={mil} startTime={startTime} overlayText={props.overlayText} hasSector={!!sectorPoly} onStartTime={(t) => (learner(), setStartTime(t))} onMil={setMil} />
      ) : mode === 'trails' && tc ? (
        <TrailsPanel map={map} check={tc} labels={labels} minPct={minTrailPct} howCell={howCell} selected={selIdx} onSelect={setSelected} />
      ) : (
        table
      )}
      {mode === 'trip' && tf && (
        <TripPanel
          facts={tf}
          trip={trip}
          startTime={startTime}
          sunset={sunsetText}
          factor={factor}
          hasRoute={legs.length > 0}
          onStartTime={(t) => (learner(), setStartTime(t))}
          onFactor={(f) => (learner(), setFactor(f))}
          onTrip={setTrip}
        />
      )}
      {emptyCells > 0 && <p class="route-note">{emptyCells === 1 ? 'תא אחד נשאר ריק.' : `${emptyCells} תאים נשארו ריקים.`}</p>}
      {fillFeedback.length > 0 && <ul class="route-feedback">{fillFeedback}</ul>}
      {reviewFeedback.length > 0 && <ul class="route-feedback">{reviewFeedback}</ul>}
      {falseMarks.length > 0 && (
        <ul class="route-feedback">
          {falseMarks.map((k) => {
            const [i, f] = k.split(':');
            return (
              <li key={k} class="falsemark">
                <b>
                  ✗ סימון שגוי · רגל {Number(i) + 1}, {FIELD_HE[f as LegField]}:
                </b>{' '}
                התא נכון.
              </li>
            );
          })}
        </ul>
      )}
      {mode === 'review' && legs.length > 0 && (
        <p class="route-note">{checked || revealed ? `היו ${Object.keys(wrongCells).length} תאים שגויים.` : 'לחצו על תאים שנראים לכם שגויים כדי לסמן אותם, ואז לחצו על ״בדיקה״.'}</p>
      )}
      {(mode === 'fill' || mode === 'review') && legs.length > 0 && (
        <div class="group" role="group" aria-label="בדיקה">
          {mode === 'fill' && !revealed && (
            <button type="button" class="toggle on" onClick={checkFill}>
              בדיקה
            </button>
          )}
          {mode === 'review' && !checked && (
            <button type="button" class="toggle on" onClick={checkReview}>
              בדיקה
            </button>
          )}
          {mode === 'fill' && (
            <button type="button" class="toggle" onClick={() => (learner(), setRevealed((r) => !r))}>
              {revealed ? 'הסתר תשובות' : 'הצג תשובות'}
            </button>
          )}
          {mode === 'review' && checked && (
            <button
              type="button"
              class="toggle"
              onClick={() => (setChecked(false), setRevealed(false), setMarks([]))}
            >
              מחדש
            </button>
          )}
        </div>
      )}

      {show.includes('checkpoints') && tLeg && (
        <div class="route-block">
          <h4>נקודות אימות ברגל {tacticIdx! + 1}</h4>
          {tLeg.crossings.length === 0 ? (
            <p>אין קווים שהרגל חוצה: אין נקודות אימות. הקטע הארוך ביותר בלי אימות: {fmtM(tLeg.longestBlind)}.</p>
          ) : (
            <ol class="route-checks">
              {tLeg.crossings.map((c, k) => (
                <li key={k}>
                  {c.kind === 'wadi' ? 'ואדי' : wayName(map, c.feature)} אחרי {bd(Math.round(c.d))} מ׳
                  {' '}(זווית חציה {bd(Math.round(c.angle))}°)
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {show.includes('cone') && tLeg && !tLeg.follow && (
        <WideSlider label="שגיאת אזימוט (מעלות)" value={errDeg} min={0} max={10} step={0.5} format={(e) => `${e}°`} onChange={(e) => (learner(), setErrDeg(e))} />
      )}

      {show.includes('aimoff') && tLeg && !tLeg.follow && aimFeat && (
        <div class="route-block">
          <h4>הטיה מכוונת אל {wayName(map, aimFeat.id)}</h4>
          <WideSlider label="גודל ההטיה (מעלות)" value={aimDeg} min={0} max={15} step={1} format={(e) => `${e}°`} onChange={(e) => (learner(), setAimDeg(e))} />
          <div class="group" role="group" aria-label="צד ההטיה">
            <Toggle label="ימינה" on={aimSide === 'right'} onChange={() => (learner(), setAimSide('right'))} />
            <Toggle label="שמאלה" on={aimSide === 'left'} onChange={() => (learner(), setAimSide('left'))} />
          </div>
        </div>
      )}

      {mode === 'safety' && (
        <div class="route-block">
          <div class="group" role="group" aria-label="תכנון זמנים">
            <label class="route-time">
              <span>שעת יציאה</span>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                class="route-in route-in-time"
                value={startTime}
                placeholder="HH:MM"
                aria-label="שעת יציאה, בצורה 14:00"
                onInput={(e) => (learner(), setStartTime((e.target as HTMLInputElement).value))}
              />
            </label>
            {props.factors?.map((f) => (
              <Toggle key={f.label} label={f.label} on={factor === f.value} onChange={() => (learner(), setFactor(f.value))} />
            ))}
          </div>
        </div>
      )}
      {mode !== 'safety' && props.factors && props.factors.length > 0 && (
        <div class="group" role="group" aria-label="גורם נייסמית">
          {props.factors.map((f) => (
            <Toggle key={f.label} label={f.label} on={factor === f.value} onChange={() => (learner(), setFactor(f.value))} />
          ))}
        </div>
      )}

      {show.includes('refuge') && refuges.length > 0 && (
        <div class="route-table-wrap" tabIndex={0} role="region" aria-label="דרכי מילוט ומים">
          <table class="route-table">
            <thead>
              <tr>
                {th('נקודה')}
                {th('הכביש הקרוב')}
                {th('היישוב הקרוב')}
                {th('המעיין הקרוב')}
              </tr>
            </thead>
            <tbody>
              {refuges.map((r, i) => (
                <tr key={i}>
                  <th scope="row">{labels[i]}</th>
                  <td>{r.road ? <>{bd(Math.round(r.road.d))} מ׳</> : '—'}</td>
                  <td>{r.village ? <>{r.village.name} {bd(Math.round(r.village.d))} מ׳</> : '—'}</td>
                  <td>{r.spring ? <>{bd(Math.round(r.spring.d))} מ׳</> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {show.includes('profile') && profileData && (
        <figure class="route-profile">
          <Profile data={profileData} interval={map.interval} ariaLabel={`פרופיל גובה של ${profileScope}`} />
          <figcaption>
            {/* in fill mode the climb is an answer: hidden until the reader checks or reveals */}
            פרופיל גובה (מ׳) לאורך המרחק (מ׳): {profileScope}
            {!(mode === 'fill' && ask.includes('climb') && !checked && !revealed) && (
              <>
                {' '}· עלייה {bd(Math.round(pClimb))} מ׳ · ירידה {bd(Math.round(pDescent))} מ׳
              </>
            )}{' '}
            · קו כל {map.interval} מ׳
          </figcaption>
        </figure>
      )}

      {props.requirements && (
        <div class="route-block">
          <h4>דרישות הציר</h4>
          <ul class="route-reqs">
            {reqRes.map((r) => (
              <li key={r.id} class={r.ok ? 'ok' : 'bad'}>
                <span aria-hidden="true">{r.ok ? '✓' : '✗'}</span>
                <span class="sr-only">{r.ok ? 'מתקיים: ' : 'לא מתקיים: '}</span> {r.text}
                {!r.ok && r.legs && r.legs.length > 0 && <span> (רגלים: {bd(r.legs.join(', '))})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  const taskLabel = (t: string) => (t === 'trail-route' ? `בנו ציר מנקודת ההתחלה לנקודת הסיום, בלי קטע אסור בשמורה ולפחות ${minTrailPct}% על שבילים מסומנים.` : TASKS[t]);
  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t] || t === 'trail-route').map((t) => ({ id: t, label: taskLabel(t) }));
  const live = legs.length
    ? `ציר של ${legs.length} רגליים, אורך ${fmtKm(rf.length)}, עלייה ${Math.round(rf.climb)} מטר, זמן ${fmtHM(totalMinutes)} שעות.${selIdx !== null ? ` רגל ${selIdx + 1} נבחרה.` : ''}`
    : 'אין ציר עדיין.';
  const alt =
    props.alt ??
    (wps.length
      ? `מפה טופוגרפית מחוללת עם ציר: ${labels.join(' ← ')}.`
      : 'מפה טופוגרפית מחוללת: לחיצה על המפה מוסיפה נקודת ציר, וגרירה מזיזה את המפה.');

  return (
    <div class="route-sim">
      <SimShell
        fig={props.id}
        label={alt}
        canvasRef={canvasRef}
        aspect={W / H}
        readout={showTotals || mode === 'safety' || show.length > 0 ? readout : undefined}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor={editable ? 'crosshair' : 'grab'}
      />
    </div>
  );
}

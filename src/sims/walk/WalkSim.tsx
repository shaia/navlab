/**
 * WalkSim: walking a leg in the field. A first-person view from the walker's position and heading (top) and the map
 * (bottom). Chapter 7 (navigating in the field with the map) and, with `mapOpen` false, chapter 8 (navigating with the
 * map closed). The behaviour of the walker (heading error, pace length, marks, detours, relief walks) is the COURSE
 * MODEL of src/terrain/walk.ts: lessons say "in the simulation" and quote numbers only from scripts/walk-facts.ts.
 *
 * Use:   <Spread fig="fig-7-1a" … figure={WalkSim} figureProps={{ mode: 'azimuth', route: { points: ['village-1', 'trig'] }, tasks: ['walk-marks'] }}>
 *        <Step fig="fig-7-1a" set={{ night: true, visibility: 800 }}>
 * The canvas is LTR; Hebrew text stays outside it except the labels printed on the map.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional except `id`)
 *   preset      map preset (src/terrain/presets.ts). Default 'hills'.
 *   mode        'azimuth' (7.1) | 'detour' (7.1 obstacle) | 'track' (7.2) | 'relief' (7.3) | 'night' (7.4) |
 *               'lost' (7.5) | 'debrief' | chapter 8: 'closed' (8.1, 8.2) | 'pair' (8.3) | 'exercise' (8.4).
 *               Default 'azimuth'. In the chapter 8 modes `mapOpen` and `showMe` default to false (see below).
 *   route       { points: (Pt | landmark id)[], follow?: (way id | null)[] }: the plan (a RoutePlan). The legs are
 *               walked from their planned waypoints. Default: none (free walking from `start`).
 *   start       where the walker stands: a point or a landmark id. Default: the route's first point, else the sheet's centre.
 *   leg         the current leg, counted from 1. Default 1. The compass is set to the leg's magnetic azimuth.
 *   heading     grid azimuth the view faces, degrees. Default: the leg's grid azimuth, else 0.
 *   seed        number or string; every walk is deterministic in it (a counter of the walks is added). Default 1.
 *   method      'glance' | 'marks': how the walker keeps the bearing on a walk of N paces. Default 'marks'.
 *   pacesPer100m  the reader's calibration (double paces per 100 m). Default 65 (lessons 3.4, 5.2).
 *   biasDeg     a constant misreading of the compass, degrees (declination forgotten, interference). Default 0.
 *   correctPace the walker corrects his pace for the terrain (lesson 7.1). Default false.
 *   night       a moonless night. Default false ('night' mode: true).
 *   visibility  meteorological visibility, metres. Default 25000.
 *   mapOpen     the map panel is shown. Default true (false in the chapter 8 modes). False: the map is behind an "open
 *               the map" button that counts the openings (chapter 8); `closable` adds a "close the map" button (default:
 *               true when mapOpen is false or in the chapter 8 modes).
 *   showMe      the walker's own position and track show on the map while walking. Default: true in 'detour',
 *               'relief' and 'debrief', else false (a navigator does not see his dot); `reveal` shows them too.
 *   obstacles   polygons (arrays of points) the walker cannot enter ('detour': the walk stops at their edge).
 *   steepStopDeg  the walker stops where the slope ahead reaches this (gorge walls). Default none.
 *   stopItems   the lesson's STOP checklist: strings shown in the panel that "עצירה" opens. Default none: no panel text.
 *   lostUncertainty  'lost': how far the believed position lies from the true one, metres. Default 500.
 *   events      'track': list what the leg promises (checkpoints, relief, landmarks abeam). Default true in 'track'.
 *   center, span  the map's centre and width of ground, metres. Defaults: the route's middle / the walker, 3200.
 *   fov         field of view of the view, degrees. Default 60.
 *   reveal      show the truth: true position and track, true distance, lateral error, the lost walker's place. Default false.
 *   tasks       task ids (below)
 *   alt         accessible description
 *   Chapter 8 (src/terrain/closed.ts; every number is its COURSE MODEL):
 *   memoryError { azimuthDeg?, pacesDelta? } | (… | null)[]  the reader's memory slip: the azimuth and the count they
 *               carry (the compass starts on the remembered azimuth); an array is per leg (0-based; null: none).
 *   countSlip   { atM, paces } | (… | null)[]  the reader loses (negative) or doubles paces from true distance atM on
 *               the leg: the count and the estimate shown change, the ground does not (withCountSlip).
 *   partner     'pair': { biasDeg?, pacesPer100m?, truePacesPer100m?, slip? } the partner's compass bias, calibration,
 *               true pace and own slip (Partner). The navigator's own compass error is `biasDeg`.
 *   'closed'    a "מה שבזיכרון" card (the leg's remembered azimuth, paces, minutes, trends with pace ranges, events with
 *               expected paces and windows, the stop line) that a button hides, and readouts to compare by oneself:
 *               paces, clock, compass, the ground under the feet. The figure does not announce a mismatch: the reader
 *               presses "עצירה" and is told whether one was already noticeable and on which channel (selfCheck). Opening
 *               the map records the opening and shows its verdict (openingVerdict).
 *   'pair'      adds the partner's compass reading at the last comparison and their count, and a "השוו" button.
 *   'exercise'  the whole `route` with the map closed; "הגעתי" ends a leg and the next one starts from where the reader
 *               really stands (no snapping); the openings are counted per leg. At the end: the debrief on the map and a
 *               table: for each leg the reader first chooses the source of the error, then sees the engine's diagnosis.
 *
 * STEP-SETTABLE KEYS: mode, at, heading, center, span, night, visibility, mapOpen, reveal, leg, method, biasDeg,
 * correctPace, memoryCard (the memory card is shown). `at` moves the walker (and clears the leg's walk); `leg` selects a
 * leg, puts the walker on its start and sets the compass (on the remembered azimuth in the chapter 8 modes). A step never
 * ticks a task. `memoryError`, `countSlip` and `partner` are props only.
 *
 * READOUTS carry data-readout = "heading" (data-mag, data-grid), "compass" (data-mag), "paces" (data-count: double
 * paces counted on the leg so far), "distance-est" (data-metres: what the count says), "distance-true"
 * (data-metres, only when the truth is shown), "lateral" (data-metres, signed: + right; only when the truth is
 * shown), "clock" (data-minutes), "marks" (data-count), "thumb-error" (data-metres), "noticed-at" (data-metres),
 * "map-opens" (data-count), "leg" (data-leg), "detour" (data-lateral), "arrival" (data-metres). Chapter 8: "ground"
 * (data-trend: up | down | level, the grade over the last 60 m walked), "expected-min" (data-minutes: the remembered clock
 * at the estimated distance), "opening" (data-verdict: no-need | after-stop | without-stop | late; data-at), "stop-verdict"
 * (data-channel, data-at), "memory-azimuth" / "memory-paces" / "memory-minutes", "partner-compass" (data-az),
 * "partner-count" (data-paces), "compare-compass" / "compare-count" (data-flag), "engine-source" (data-leg, data-source).
 *
 * TASKS (ticked only by the learner's own moves)
 *   walk-marks      arrive ("הגעתי") within 50 m of a leg's end having walked it with marks only
 *   compare-glance  arrive on the same leg once with a glance only and once with marks only
 *   detour-ok       a box detour that ends back on the line within 20 m without meeting the obstacle
 *   thumb-3         three position marks on the map ("סמנו את מיקומכם"), the last three each within 100 m
 *   notice-deviation  stop ("עצירה") within 150 m (by the count) after the first sign the leg went wrong
 *   contour-ok      a contour walk of 400 m or more that never strays more than 10 m in height
 *   night-leg       arrive within 80 m of a leg's end at night
 *   relocate        'lost': walk to a catching line, then mark your position within 100 m of the true one
 *   notice-mismatch stop ("עצירה") within 150 m (by the count) after the first mismatch became noticeable, not before it
 *   open-right      open the map only after stopping at or after a mismatch (the opening verdict is "after-stop")
 *   pair-catch      compare ("השוו") after the first flag of the pair and stop within 150 m after it
 *   exercise-done   walk every leg of the exercise, the last end within 100 m of the destination
 *   debrief-source  choose the engine's main source of error for a leg that has an error
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { subscribeSteps } from "~/ui/steps";
import { markTask } from "~/progress/store";
import { motionAllowed } from "~/progress/settings";
import {
  toScreen,
  useFigureCanvas,
  type FrameInfo,
  type View,
} from "~/sims/core/canvas";
import SimShell, {
  Toggle,
  WideSlider,
  type TaskDef,
} from "~/sims/core/SimShell";
import { buildMap, type GeneratedMap } from "~/terrain/map";
import { PRESETS, isPreset, type PresetName } from "~/terrain/presets";
import { dist, norm360, pathLength, azimuth, travel, type Pt } from "~/terrain/geo";
import { gridToMagnetic, magneticToGrid } from "~/terrain/compass";
import { landmarkById, sightings, type Sighting } from "~/terrain/orientation";
import {
  clock,
  legFacts,
  linearFeatures,
  pointAtArc,
  projectOnPolyline,
  type LegFacts,
  type RoutePlan,
} from "~/terrain/route";
import { lineOfSight } from "~/terrain/relief";
import {
  NOTICE_WINDOW_M,
  diagnose,
  groundTrendAt,
  legMemory,
  openingVerdict,
  pairCheck,
  selfCheck,
  walkFromTrack,
  withCountSlip,
  type ErrorSource,
  type MemoryError,
  type OpeningVerdict,
  type Partner,
  type SelfCheck,
} from "~/terrain/closed";
import {
  ExerciseTable,
  GroundReadout,
  MemoryCard,
  OpeningReadout,
  PairPanel,
  StopVerdict,
} from "./ClosedPanels";
import { ALL_LAYERS, drawMap, type Layers } from "~/sims/map/draw";
import { MAP, label, marker, strokePath } from "~/sims/map/symbols";
import {
  frameFor,
  maxElevation,
  project,
  relAngle,
  renderLandscape,
  columnAzimuth,
  type PanoFrame,
  type PanoView,
} from "~/sims/orient/panorama";
import {
  CORRIDOR_M,
  boxDetour,
  checkTracking,
  contourWalk,
  debrief,
  expectedEvents,
  followRidge,
  followWadi,
  followWay,
  lostScenario,
  markDetour,
  markOnBearing,
  relocateToCatch,
  thumbError,
  walkBearing,
  walkRoute,
  walkToMark,
  type Blocked,
  type EventKind,
  type WalkMethod,
  type WalkOpts,
  type WalkPoint,
  type WalkResult,
} from "~/terrain/walk";

export type WalkMode =
  | "azimuth"
  | "detour"
  | "track"
  | "relief"
  | "night"
  | "lost"
  | "debrief"
  | "closed"
  | "pair"
  | "exercise";

/** The modes of chapter 8: the map starts closed and the reader works from memory. */
const CLOSED_MODES: readonly WalkMode[] = ["closed", "pair", "exercise"];

/** A value for every leg, or one per leg (0-based; null: none). */
type PerLeg<T> = T | (T | null)[];
const perLeg = <T,>(v: PerLeg<T> | undefined, i: number): T | undefined =>
  Array.isArray(v) ? (v[i] ?? undefined) : v;

interface ExState {
  walks: WalkResult[];
  /** the walked distance at which the reader first stopped after a mismatch was noticeable, per leg */
  noticed: (number | null)[];
  /** the openings of the map per leg */
  opens: number[];
  done: boolean;
  picks: Record<number, ErrorSource>;
}
const emptyEx = (): ExState => ({ walks: [], noticed: [], opens: [], done: false, picks: {} });
const NO_CHECK: SelfCheck = { mismatches: [], first: null, byChannel: {}, events: [] };

export interface WalkRouteInit {
  points: (Pt | string)[];
  follow?: (string | null)[];
}

export interface WalkSimProps {
  id: string;
  preset?: PresetName;
  mode?: WalkMode;
  route?: WalkRouteInit;
  start?: Pt | string;
  leg?: number;
  heading?: number;
  seed?: number | string;
  method?: WalkMethod;
  pacesPer100m?: number;
  biasDeg?: number;
  correctPace?: boolean;
  night?: boolean;
  visibility?: number;
  mapOpen?: boolean;
  closable?: boolean;
  showMe?: boolean;
  obstacles?: Pt[][];
  steepStopDeg?: number;
  stopItems?: string[];
  lostUncertainty?: number;
  events?: boolean;
  center?: Pt;
  span?: number;
  fov?: number;
  reveal?: boolean;
  memoryError?: PerLeg<MemoryError>;
  countSlip?: PerLeg<{ atM: number; paces: number }>;
  partner?: Partner;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  "walk-marks":
    "לכו רגל שלמה בעזרת סימני הכוונה בלבד, והגיעו (״הגעתי״) במרחק של עד 50 מ׳ מסופה.",
  "compare-glance":
    "לכו אותה רגל פעם אחת בהצצות בלבד, ופעם אחת בסימני הכוונה, והגיעו בכל פעם. השוו את הטעויות.",
  "detour-ok":
    "עקפו את המכשול בעקיפה בריבוע וחזרו אל הקו במרחק של עד 20 מ׳ ממנו, בלי להיתקל במכשול.",
  "thumb-3":
    "סמנו את מיקומכם במפה שלוש פעמים, בכל פעם במרחק של עד 100 מ׳ מהמיקום האמיתי.",
  "notice-deviation":
    "עצרו (״עצירה״) בתוך 150 מ׳ מהרגע שבו כבר אפשר היה לדעת שהרגל יצאה מהקו.",
  "contour-ok":
    "לכו לאורך הגובה לפחות 400 מ׳ בלי לסטות מגובה ההתחלה ביותר מ-10 מ׳.",
  "night-leg": "לכו רגל בלילה, והגיעו במרחק של עד 80 מ׳ מסופה.",
  relocate:
    "לכו באזימוט עד קו עצירה, וסמנו את מיקומכם במרחק של עד 100 מ׳ מהמיקום האמיתי.",
  "notice-mismatch":
    "לכו רגל בלי מפה, ועצרו (״עצירה״) בתוך 150 מ׳ מהרגע שבו כבר אפשר היה לדעת שמשהו לא מתאים לזיכרון, לא לפניו.",
  "open-right":
    "פתחו את המפה רק אחרי שעצרתם בנקודה שבה כבר היה סימן לטעות או אחריה.",
  "pair-catch":
    "השוו עם בן או בת הזוג אחרי שהופיעה אי־הסכמה, ועצרו בתוך 150 מ׳ ממנה.",
  "exercise-done":
    "לכו את כל רגלי התרגיל בלי מפה, והגיעו במרחק של עד 100 מ׳ מהיעד האחרון.",
  "debrief-source":
    "בתחקיר, בחרו את מקור הטעות העיקרי ברגל שיש בה טעות, והשוו לאבחון של הסימולציה.",
};

const METHOD_HE: Record<WalkMethod, string> = {
  glance: "הצצות במצפן",
  marks: "סימני הכוונה",
};
const EVENT_HE: Record<EventKind, string> = {
  crossing: "מחסום",
  crest: "פסגה",
  dip: "שקע",
  landmark: "עצם לצד הדרך",
};
const VIS_STEPS = [60, 100, 200, 300, 500, 750, 1000, 1500, 3000, 8000, 25000];
const HOLD_STEPS = [5, 10, 20, Infinity];
const FOV_DEFAULT = 60;

const r0 = (x: number) => Math.round(x);
const fmtM = (m: number) =>
  Math.abs(m) >= 1000 ? `${(m / 1000).toFixed(2)} ק״מ` : `${r0(m)} מ׳`;
const sideHe = (lat: number) => (lat > 0 ? "ימינה" : "שמאלה");

interface Stretch {
  label: string;
  kind:
    | "glance"
    | "marks"
    | "mark"
    | "way"
    | "wadi"
    | "ridge"
    | "contour"
    | "detour";
  track: WalkPoint[];
  end: Pt;
  trueDistance: number;
  estimated: number;
  paces: number;
  minutes: number;
  marks: number;
  blocked: Blocked | null;
  caught: boolean;
  caughtName?: string;
  lateral?: number;
  maxHeightDev?: number;
  heightLoss?: number;
}

interface Acc {
  track: WalkPoint[];
  paces: number;
  est: number;
  trueM: number;
  minutes: number;
  marks: number;
  methods: Set<string>;
}
const emptyAcc = (at: Pt): Acc => ({
  track: [{ at, s: 0, min: 0, z: 0, paces: 0, est: 0 }],
  paces: 0,
  est: 0,
  trueM: 0,
  minutes: 0,
  marks: 0,
  methods: new Set(),
});

function accAdd(a: Acc, st: Stretch): Acc {
  const last = a.track[a.track.length - 1];
  const pts = st.track
    .slice(1)
    .map((p) => ({
      ...p,
      s: p.s + last.s,
      min: p.min + last.min,
      paces: p.paces + last.paces,
      est: p.est + last.est,
    }));
  const methods = new Set(a.methods);
  methods.add(st.kind);
  return {
    track: [...a.track, ...pts],
    paces: a.paces + st.paces,
    est: a.est + st.estimated,
    trueM: a.trueM + st.trueDistance,
    minutes: a.minutes + st.minutes,
    marks: a.marks + st.marks,
    methods,
  };
}

const resolve = (m: GeneratedMap, p: Pt | string): Pt =>
  typeof p === "string"
    ? (landmarkById(m, p)?.at ?? [m.terrain.width / 2, m.terrain.height / 2])
    : p;

/** Layout of the canvas: the view on top, the map below. */
const layout = (w: number, h: number) => {
  const ph = Math.round(h * 0.42);
  return {
    pano: { x: 0, y: 0, w, h: ph },
    map: { x: 0, y: ph + 6, w, h: h - ph - 6 },
  };
};

const mapImages = new WeakMap<
  GeneratedMap,
  { key: string; c: HTMLCanvasElement }
>();
function mapImage(
  m: GeneratedMap,
  center: Pt,
  span: number,
  w: number,
  h: number,
  dpr: number,
  layers: Layers,
): HTMLCanvasElement {
  const key = `${center[0]}|${center[1]}|${span}|${w}|${h}|${dpr}`;
  const hit = mapImages.get(m);
  if (hit && hit.key === key) return hit.c;
  const c = document.createElement("canvas");
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#e9e4d4";
  ctx.fillRect(0, 0, w, h);
  drawMap(
    ctx,
    { w, h, dpr, ppm: w / span, ox: center[0], oy: center[1] },
    m,
    layers,
  );
  mapImages.set(m, { key, c });
  return c;
}

export default function WalkSim(props: WalkSimProps) {
  const [preset, setPreset] = useState<PresetName>(
    props.preset && isPreset(props.preset) ? props.preset : "hills",
  );
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const [mode, setMode] = useState<WalkMode>(props.mode ?? "azimuth");
  const layers: Layers = useMemo(
    () => ({ ...ALL_LAYERS, contourLabels: true }),
    [],
  );

  const plan: RoutePlan | null = useMemo(
    () =>
      props.route
        ? {
            points: props.route.points.map((p) => resolve(map, p)),
            follow: props.route.follow,
          }
        : null,
    [map],
  );
  const legs: LegFacts[] = useMemo(() => {
    if (!plan) return [];
    const out: LegFacts[] = [];
    for (let i = 1; i < plan.points.length; i++)
      out.push(
        legFacts(map, {
          from: plan.points[i - 1],
          to: plan.points[i],
          follow: plan.follow?.[i - 1] ?? undefined,
        }),
      );
    return out;
  }, [plan, map]);

  const initial = () => {
    const md = props.mode ?? "azimuth";
    const leg = Math.max(1, Math.min(legs.length || 1, props.leg ?? 1));
    const lf = legs[leg - 1];
    const start: Pt =
      props.start !== undefined
        ? resolve(map, props.start)
        : lf
          ? lf.from
          : plan
            ? plan.points[0]
            : [map.terrain.width / 2, map.terrain.height / 2];
    const closedFig = CLOSED_MODES.includes(md);
    const remembered =
      closedFig && plan && lf
        ? legMemory(map, plan, leg - 1, {
            pacesPer100m: props.pacesPer100m,
            error: perLeg(props.memoryError, leg - 1),
          }).magAz
        : null;
    const bearing = remembered !== null
      ? Math.round(remembered) % 360
      : lf
        ? Math.round(lf.magAz) % 360
        : Math.round(gridToMagnetic(props.heading ?? 0)) % 360;
    return {
      at: start,
      leg,
      bearing,
      heading:
        props.heading ??
        (remembered !== null
          ? magneticToGrid(bearing)
          : lf
            ? lf.gridAz
            : 0),
      method: props.method ?? ("marks" as WalkMethod),
      night: props.night ?? md === "night",
      visibility: props.visibility ?? 25000,
      mapOpen: props.mapOpen ?? !closedFig,
      reveal: props.reveal ?? false,
      center:
        props.center ??
        (plan
          ? ([
              (plan.points[0][0] + plan.points[plan.points.length - 1][0]) / 2,
              (plan.points[0][1] + plan.points[plan.points.length - 1][1]) / 2,
            ] as Pt)
          : start),
      span: props.span ?? 3200,
      bias: props.biasDeg ?? 0,
      correct: props.correctPace ?? false,
    };
  };
  const init = useMemo(initial, [map, plan]);
  const [at, setAt] = useState<Pt>(init.at);
  const [leg, setLeg] = useState<number>(init.leg);
  const [bearing, setBearing] = useState<number>(init.bearing);
  const [heading, setHeading] = useState<number>(init.heading);
  const [method, setMethod] = useState<WalkMethod>(init.method);
  const [night, setNight] = useState<boolean>(init.night);
  const [visibility, setVisibility] = useState<number>(init.visibility);
  const [mapOpen, setMapOpen] = useState<boolean>(init.mapOpen);
  const [opens, setOpens] = useState<number>(0);
  const [reveal, setReveal] = useState<boolean>(init.reveal);
  const [center, setCenter] = useState<Pt>(init.center);
  const [span, setSpan] = useState<number>(init.span);
  const [bias, setBias] = useState<number>(init.bias);
  const [correct, setCorrect] = useState<boolean>(init.correct);
  const [acc, setAcc] = useState<Acc>(() => emptyAcc(init.at));
  const [last, setLast] = useState<Stretch | null>(null);
  const [msg, setMsg] = useState<string>("");
  const [mark, setMark] = useState<{ at: Pt; label: string } | null>(null);
  const [thumbs, setThumbs] = useState<{ at: Pt; truth: Pt; err: number }[]>(
    [],
  );
  const [thumbArmed, setThumbArmed] = useState(false);
  const [stopped, setStopped] = useState<{ est: number } | null>(null);
  const [arrival, setArrival] = useState<{
    err: number;
    lateral: number;
    kind: string;
  } | null>(null);
  const [noticed, setNoticed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState({
    side: "right" as "left" | "right",
    out: 20,
    fwd: 40,
    back: 20,
  });
  const [detourRes, setDetourRes] = useState<{
    lateral: number;
    blocked: boolean;
  } | null>(null);
  const [hold, setHold] = useState<number>(5);
  const [reliefDist, setReliefDist] = useState<number>(400);
  const [caughtNow, setCaughtNow] = useState<string | null>(null);
  const [dbgLeg, setDbgLeg] = useState<number>(1);
  const [cardOn, setCardOn] = useState(true);
  const [opening, setOpening] = useState<{
    verdict: OpeningVerdict;
    at: number;
  } | null>(null);
  const [compareAt, setCompareAt] = useState<number | null>(null);
  const [ex, setEx] = useState<ExState>(emptyEx);
  const stopLog = useRef<{ est: number | null; noticedS: number | null }>({
    est: null,
    noticedS: null,
  });
  const fromStep = useRef(false);
  const walks = useRef(0);
  const dotRef = useRef<{ trail: Pt[]; dot: Pt } | null>(null);
  const arrivals = useRef<{ leg: number; kind: string }[]>([]);
  const rafRef = useRef(0);

  const lost = useMemo(
    () =>
      lostScenario(
        map,
        init.at,
        props.lostUncertainty ?? 500,
        `${props.seed ?? 1}:lost`,
      ),
    [map, init.at],
  );
  const lf: LegFacts | undefined = legs[leg - 1];
  const showMe =
    reveal ||
    (props.showMe ??
      (mode === "detour" || mode === "relief" || mode === "debrief"));
  const truth =
    reveal ||
    mode === "debrief" ||
    arrival !== null ||
    stopped !== null ||
    ex.done;
  const walkOpts = (): WalkOpts => ({
    method,
    seed: `${props.seed ?? 1}:${walks.current++}`,
    biasDeg: bias,
    night,
    visibility,
    pacesPer100m: props.pacesPer100m,
    obstacles: props.obstacles,
    steepStopDeg: props.steepStopDeg,
    correctPace: correct,
  });
  const pp = props.pacesPer100m ?? 65;

  const resetWalk = (to: Pt) => {
    cancelAnimationFrame(rafRef.current);
    dotRef.current = null;
    setBusy(false);
    setAcc(emptyAcc(to));
    setLast(null);
    setMark(null);
    setArrival(null);
    setStopped(null);
    setNoticed(null);
    setDetourRes(null);
    setOpening(null);
    setCompareAt(null);
    stopLog.current = { est: null, noticedS: null };
    setMsg("");
  };

  const selectLeg = (n: number) => {
    const f = legs[n - 1];
    if (!f) return;
    setLeg(n);
    setAt(f.from);
    const remembered = CLOSED_MODES.includes(props.mode ?? "azimuth")
      ? rememberedAz(n)
      : null;
    setBearing(Math.round(remembered ?? f.magAz) % 360);
    setHeading(remembered !== null ? magneticToGrid(Math.round(remembered)) : f.gridAz);
    resetWalk(f.from);
  };
  /** The azimuth the reader remembers for leg n (1-based), with their memory slip. */
  const rememberedAz = (n: number): number | null =>
    plan && legs[n - 1]
      ? legMemory(map, plan, n - 1, {
          pacesPer100m: props.pacesPer100m,
          error: perLeg(props.memoryError, n - 1),
        }).magAz
      : null;

  const reset = () => {
    const s = initial();
    setPreset(props.preset && isPreset(props.preset) ? props.preset : "hills");
    setMode(props.mode ?? "azimuth");
    setAt(s.at);
    setLeg(s.leg);
    setBearing(s.bearing);
    setHeading(s.heading);
    setMethod(s.method);
    setNight(s.night);
    setVisibility(s.visibility);
    setMapOpen(s.mapOpen);
    setReveal(s.reveal);
    setCenter(s.center);
    setSpan(s.span);
    setBias(s.bias);
    setCorrect(s.correct);
    setThumbs([]);
    setThumbArmed(false);
    setCaughtNow(null);
    setCardOn(true);
    setEx(emptyEx());
    arrivals.current = [];
    walks.current = 0;
    resetWalk(s.at);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (typeof st.mode === "string") setMode(st.mode as WalkMode);
        if (typeof st.leg === "number") selectLeg(st.leg);
        if (Array.isArray(st.at)) {
          setAt(st.at as unknown as Pt);
          resetWalk(st.at as unknown as Pt);
        }
        if (typeof st.heading === "number") setHeading(norm360(st.heading));
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === "number") setSpan(st.span);
        if (typeof st.night === "boolean") setNight(st.night);
        if (typeof st.visibility === "number") setVisibility(st.visibility);
        if (typeof st.mapOpen === "boolean") setMapOpen(st.mapOpen);
        if (typeof st.reveal === "boolean") setReveal(st.reveal);
        if (typeof st.method === "string") setMethod(st.method as WalkMethod);
        if (typeof st.biasDeg === "number") setBias(st.biasDeg);
        if (typeof st.correctPace === "boolean") setCorrect(st.correctPace);
        if (typeof st.memoryCard === "boolean") setCardOn(st.memoryCard);
        setMsg("");
      }),
    [legs],
  );
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  // ------------------------------------------------------------------------------------------------------------
  // chapter 8: what the reader remembers, and what the walk so far says about it

  const closedMode = CLOSED_MODES.includes(mode);
  const memory = useMemo(
    () =>
      closedMode && plan && lf
        ? legMemory(map, plan, leg - 1, {
            pacesPer100m: props.pacesPer100m,
            night,
            correctPace: correct,
            marks: method === "marks",
            error: perLeg(props.memoryError, leg - 1),
          })
        : null,
    [closedMode, plan, leg, night, correct, method, map],
  );
  const slip = perLeg(props.countSlip, leg - 1);
  /** The walk of this leg so far as the reader's count has it (the slip applied). */
  const walkNow: WalkResult | null = useMemo(() => {
    if (!closedMode || !lf || acc.track.length < 2) return null;
    const gridAz = magneticToGrid(bearing);
    const w = walkFromTrack(map, acc.track, {
      intended: [acc.track[0].at, travel(acc.track[0].at, gridAz, lf.air)],
      gridAz,
      pacesPer100m: pp,
    });
    return slip ? withCountSlip(w, slip.atM, slip.paces) : w;
  }, [closedMode, acc, lf, bearing, slip?.atM, slip?.paces]);
  const lastPt = walkNow?.track[walkNow.track.length - 1];
  const pacesNow = lastPt ? lastPt.paces : acc.paces;
  const estNow = lastPt ? lastPt.est : acc.est;
  const check: SelfCheck | null = useMemo(
    () =>
      walkNow && memory && plan ? selfCheck(map, memory, plan, walkNow) : null,
    [walkNow, memory],
  );
  const pair = useMemo(
    () =>
      mode === "pair" && walkNow
        ? pairCheck(map, walkNow, props.partner ?? {}, { pacesPer100m: pp })
        : null,
    [mode, walkNow],
  );
  const pairFirst = pair
    ? [pair.firstCompass, pair.firstCount]
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => a.noticeAt - b.noticeAt)[0]
    : undefined;
  const ground = walkNow ? groundTrendAt(walkNow.track, walkNow.track.length - 1) : null;
  const exRun = useMemo(() => {
    if (mode !== "exercise" || !ex.done || !plan) return null;
    const d = debrief(map, plan, ex.walks, { noticed: ex.noticed });
    return { rw: { plan, legs: ex.walks }, d, diag: diagnose(map, plan, ex.walks, d) };
  }, [mode, ex, plan]);

  // ------------------------------------------------------------------------------------------------------------
  // what is seen (re-computed only when the walker moves)

  const seen: Sighting[] = useMemo(() => sightings(map, at), [map, at]);
  const tanMax = useMemo(() => maxElevation(map, at, 1.7), [map, at]);
  const lights: Pt[] = useMemo(() => {
    const out: Pt[] = [];
    for (const v of map.features.villages)
      for (const b of v.buildings)
        if (
          dist(b.at, at) > 30 &&
          dist(b.at, at) < 5000 &&
          lineOfSight(map.terrain, at, b.at, {
            eyeHeight: 1.7,
            targetHeight: 5,
            step: 20,
          }).visible
        )
          out.push(b.at);
    return out;
  }, [map, at]);
  const fov = props.fov ?? FOV_DEFAULT;

  const events = useMemo(
    () =>
      lf && (props.events ?? mode === "track")
        ? expectedEvents(map, { from: lf.from, to: lf.to, follow: lf.follow })
        : [],
    [lf, mode],
  );
  const tracking = useMemo(
    () =>
      lf && acc.track.length > 1
        ? checkTracking(
            map,
            { from: lf.from, to: lf.to, follow: lf.follow },
            acc.track,
            { kinds: ["crossing", "landmark"] },
          )
        : null,
    [acc, lf],
  );
  const debriefRun0 = useMemo(() => {
    if (mode !== "debrief" || !plan) return null;
    const rw = walkRoute(map, plan, {
      method,
      seed: props.seed ?? 1,
      biasDeg: bias,
      night,
      visibility,
      pacesPer100m: props.pacesPer100m,
      correctPace: correct,
    });
    return { rw, d: debrief(map, plan, rw.legs) };
  }, [mode, plan, method, bias, night, visibility, correct, map]);
  const debriefRun = useMemo(
    () => debriefRun0 ?? (exRun ? { rw: exRun.rw, d: exRun.d } : null),
    [debriefRun0, exRun],
  );

  // ------------------------------------------------------------------------------------------------------------
  // drawing

  const panoCache = useRef<{ key: string; c: HTMLCanvasElement } | null>(null);
  const frameRef = useRef<{
    pano: PanoFrame;
    v: PanoView;
    mapRect: { x: number; y: number; w: number; h: number };
    v0: View;
  } | null>(null);
  const draw = ({ ctx, view }: FrameInfo) => {
    const L = layout(view.w, view.h);
    const v: PanoView = { at, eye: 1.7, heading, fov, visibility, night };
    const fr = frameFor(map, v, L.pano.x, L.pano.y, L.pano.w, L.pano.h, tanMax);
    // the view is rendered once per position, heading and conditions, then reused while the map dot moves
    const key = `${preset}|${at[0]}|${at[1]}|${heading}|${fov}|${night}|${visibility}|${L.pano.w}|${L.pano.h}|${view.dpr}`;
    if (!panoCache.current || panoCache.current.key !== key) {
      const c = document.createElement("canvas");
      c.width = Math.round(L.pano.w * view.dpr);
      c.height = Math.round(L.pano.h * view.dpr);
      const cx = c.getContext("2d")!;
      cx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      renderLandscape(cx, map, v, fr);
      drawLandmarks(cx, fr, v);
      drawTape(cx, fr);
      panoCache.current = { key, c };
    }
    ctx.drawImage(panoCache.current.c, 0, 0, L.pano.w, L.pano.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.pano.x, L.pano.y, L.pano.w, L.pano.h);
    ctx.clip();
    drawViewOverlay(ctx, fr, v);
    ctx.restore();

    const mr = L.map;
    const v0: View = {
      w: mr.w,
      h: mr.h,
      dpr: view.dpr,
      ppm: mr.w / span,
      ox: center[0],
      oy: center[1],
    };
    frameRef.current = { pano: fr, v, mapRect: mr, v0 };
    ctx.save();
    ctx.beginPath();
    ctx.rect(mr.x, mr.y, mr.w, mr.h);
    ctx.clip();
    if (!mapOpen) {
      ctx.fillStyle = "#6b665a";
      ctx.fillRect(mr.x, mr.y, mr.w, mr.h);
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 1;
      for (let k = 1; k < 4; k++) {
        ctx.beginPath();
        ctx.moveTo(mr.x + (mr.w * k) / 4, mr.y);
        ctx.lineTo(mr.x + (mr.w * k) / 4, mr.y + mr.h);
        ctx.stroke();
      }
      label(ctx, "המפה סגורה", mr.x + mr.w / 2, mr.y + mr.h / 2, {
        size: 16,
        weight: 700,
        color: "#f1ede0",
      });
    } else {
      ctx.drawImage(
        mapImage(map, center, span, mr.w, mr.h, view.dpr, layers),
        mr.x,
        mr.y,
        mr.w,
        mr.h,
      );
      const M = (p: Pt): [number, number] => {
        const [sx, sy] = toScreen(v0, p[0], p[1]);
        return [mr.x + sx, mr.y + sy];
      };
      drawMapOverlays(ctx, M, v0);
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(40, 40, 40, 0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(mr.x + 0.5, mr.y + 0.5, mr.w - 1, mr.h - 1);
  };

  const fogK = 3.912 / Math.max(50, visibility);

  const drawLandmarks = (
    ctx: CanvasRenderingContext2D,
    fr: PanoFrame,
    v: PanoView,
  ) => {
    ctx.save();
    for (const b of lights) {
      const z = map.terrain.at(b[0], b[1]);
      const p = project(fr, v, b, night ? z + 4 : z);
      if (!p) continue;
      const a = Math.exp(-fogK * p.d);
      if (a < 0.05) continue;
      if (night) {
        ctx.globalAlpha = Math.min(1, a * 1.2);
        ctx.fillStyle = "#ffd36b";
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(1, 3.2 - p.d / 1500), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const q = project(fr, v, b, z + 7);
        if (!q) continue;
        const hgt = Math.max(1.5, p.sy - q.sy);
        ctx.globalAlpha = Math.min(1, a + 0.2);
        ctx.fillStyle = "#efe9dc";
        ctx.fillRect(p.sx - hgt * 0.8, q.sy + hgt * 0.3, hgt * 1.6, hgt * 0.7);
        ctx.fillStyle = "#b5523b";
        ctx.fillRect(
          p.sx - hgt * 0.9,
          q.sy,
          hgt * 1.8,
          Math.max(1, hgt * 0.35),
        );
      }
    }
    ctx.restore();
    for (const s of seen) {
      const lm = s.landmark;
      if (!s.visible) continue;
      const base = project(fr, v, lm.at, lm.z);
      const top = project(fr, v, lm.at, lm.z + Math.max(lm.height, 2));
      if (!base || !top) continue;
      const a = Math.exp(-fogK * base.d);
      if (a < 0.05) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, 0.25 + a);
      if (night) {
        if (lm.kind === "antenna") {
          ctx.fillStyle = "#ff3b30";
          ctx.beginPath();
          ctx.arc(top.sx, top.sy, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (lm.kind === "antenna") {
        ctx.strokeStyle = "#b91c1c";
        ctx.lineWidth = Math.max(1, 2.4 - base.d / 2000);
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy);
        ctx.stroke();
      } else if (lm.kind === "watertower") {
        const tw = Math.max(3, Math.min(10, (base.sy - top.sy) * 0.5));
        ctx.strokeStyle = "#6b6b6b";
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy + tw * 0.6);
        ctx.stroke();
        ctx.fillStyle = "#d9d4c7";
        ctx.fillRect(top.sx - tw / 2, top.sy - tw * 0.2, tw, tw * 0.8);
      } else if (lm.kind === "building" || lm.kind === "ruin") {
        const hgt = Math.max(2, base.sy - top.sy);
        ctx.fillStyle = lm.kind === "ruin" ? "#9b8f7a" : "#e7e1d2";
        ctx.fillRect(base.sx - hgt * 0.7, top.sy, hgt * 1.4, hgt);
      } else if (lm.kind === "trig" && base.d < 1500) {
        ctx.fillStyle = "#f4f4f4";
        ctx.fillRect(base.sx - 1.5, top.sy, 3, Math.max(2, base.sy - top.sy));
      }
      ctx.restore();
    }
  };

  const drawTape = (ctx: CanvasRenderingContext2D, fr: PanoFrame) => {
    const tapeH = 22;
    ctx.save();
    ctx.fillStyle = night
      ? "rgba(10, 14, 26, 0.78)"
      : "rgba(255, 255, 255, 0.78)";
    ctx.fillRect(fr.x, fr.y, fr.w, tapeH);
    ctx.strokeStyle = night ? "#cbd5e1" : "#1f2937";
    ctx.fillStyle = night ? "#e2e8f0" : "#111827";
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const magH = gridToMagnetic(heading);
    for (
      let a = Math.floor((magH - fov / 2 - 5) / 5) * 5;
      a <= magH + fov / 2 + 5;
      a += 5
    ) {
      const rel = a - magH;
      if (Math.abs(rel) > fov / 2) continue;
      const sx = fr.x + fr.w / 2 + fr.f * Math.tan((rel * Math.PI) / 180);
      const major = norm360(a) % 15 === 0;
      ctx.lineWidth = major ? 1.3 : 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, fr.y + tapeH);
      ctx.lineTo(sx, fr.y + tapeH - (major ? 8 : 4));
      ctx.stroke();
      if (major)
        ctx.fillText(String(Math.round(norm360(a)) % 360), sx, fr.y + 2);
    }
    ctx.restore();
  };

  /** What changes with the learner's choices but not with the position: the mark, obstacles, the centre line, the compass bearing. */
  const drawViewOverlay = (
    ctx: CanvasRenderingContext2D,
    fr: PanoFrame,
    v: PanoView,
  ) => {
    // obstacles: the ground they cover, shaded
    for (const poly of props.obstacles ?? []) {
      const pts = poly.map((p) =>
        project(fr, v, p, map.terrain.at(p[0], p[1])),
      );
      const ok = pts.filter((p): p is NonNullable<typeof p> => !!p);
      if (ok.length < 2) continue;
      ctx.save();
      ctx.fillStyle = night ? "rgba(0,0,0,0.65)" : "rgba(60, 40, 20, 0.5)";
      ctx.strokeStyle = "rgba(40, 20, 10, 0.8)";
      ctx.beginPath();
      ok.forEach((p, i) =>
        i ? ctx.lineTo(p.sx, p.sy) : ctx.moveTo(p.sx, p.sy),
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // the compass bearing the walker keeps (with the misreading, if any: that is where he really faces)
    const bearGrid = magneticToGrid(bearing + bias);
    const rel = relAngle(bearGrid, heading);
    if (Math.abs(rel) < fov / 2) {
      const sx = fr.x + fr.w / 2 + fr.f * Math.tan((rel * Math.PI) / 180);
      ctx.save();
      ctx.strokeStyle = MAP.overlay2;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(sx, fr.y + 24);
      ctx.lineTo(sx, fr.y + fr.h);
      ctx.stroke();
      ctx.restore();
    }
    if (mark) {
      const z = map.terrain.at(mark.at[0], mark.at[1]);
      const base = project(fr, v, mark.at, z);
      const top = project(fr, v, mark.at, z + 3);
      if (base && top) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, 0.4 + Math.exp(-fogK * base.d));
        ctx.strokeStyle = MAP.overlay;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(
          top.sx,
          (top.sy + base.sy) / 2,
          Math.max(9, (base.sy - top.sy) / 2 + 6),
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        ctx.fillStyle = night ? "#05070c" : "#2d3b22";
        ctx.beginPath();
        ctx.ellipse(base.sx, base.sy - 3, 5, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    const cx = fr.x + fr.w / 2;
    ctx.save();
    ctx.strokeStyle = night ? "rgba(255,255,255,0.7)" : "rgba(20,20,20,0.6)";
    ctx.beginPath();
    ctx.moveTo(cx, fr.y + 24);
    ctx.lineTo(cx, fr.horizonY - 8);
    ctx.moveTo(cx, fr.horizonY + 8);
    ctx.lineTo(cx, fr.y + fr.h - 4);
    ctx.stroke();
    ctx.fillStyle = MAP.overlay;
    ctx.beginPath();
    ctx.moveTo(cx - 5, fr.y + 28);
    ctx.lineTo(cx + 5, fr.y + 28);
    ctx.lineTo(cx, fr.y + 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawMapOverlays = (
    ctx: CanvasRenderingContext2D,
    M: (p: Pt) => [number, number],
    v0: View,
  ) => {
    // the plan
    if (plan && mode !== "lost") {
      ctx.save();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = MAP.overlay2;
      legs.forEach((l, i) => {
        ctx.globalAlpha = i + 1 === leg ? 0.95 : 0.4;
        ctx.setLineDash(i + 1 === leg ? [] : [6, 4]);
        strokePath(ctx, l.path.map(M));
      });
      ctx.restore();
      plan.points.forEach((p, i) => {
        const [x, y] = M(p);
        marker(ctx, x, y, i === 0 ? "התחלה" : String(i), MAP.overlay2);
      });
    }
    for (const poly of props.obstacles ?? []) {
      ctx.save();
      ctx.fillStyle = "rgba(120, 60, 20, 0.35)";
      ctx.strokeStyle = "#7a3b12";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      poly
        .map(M)
        .forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // the debrief: planned and walked
    if (debriefRun) {
      debriefRun.rw.legs.forEach((w, i) => {
        ctx.save();
        ctx.strokeStyle =
          i + 1 === dbgLeg ? "#c62f6b" : "rgba(198, 47, 107, 0.45)";
        ctx.lineWidth = i + 1 === dbgLeg ? 3 : 2;
        strokePath(
          ctx,
          w.track.map((p) => M(p.at)),
        );
        ctx.restore();
      });
      const d = debriefRun.d.legs[dbgLeg - 1];
      if (d?.leftCorridor) {
        const [x, y] = M(d.leftCorridor.at);
        marker(ctx, x, y, "יצאתם מהמסדרון", "#b45309");
      }
      return;
    }
    if (mode === "lost") {
      const [bx, by] = M(lost.believed);
      ctx.save();
      ctx.strokeStyle = MAP.overlay;
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(bx, by, lost.uncertainty * v0.ppm, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      marker(ctx, bx, by, "נראה לי שכאן", MAP.overlay);
    }
    // the walked track and the walker
    const anim = dotRef.current;
    if (showMe) {
      const pts = [...acc.track.map((p) => p.at), ...(anim ? anim.trail : [])];
      if (pts.length > 1) {
        ctx.save();
        ctx.strokeStyle = "#0f766e";
        ctx.lineWidth = 2.4;
        strokePath(ctx, pts.map(M));
        ctx.restore();
      }
      const me = anim ? anim.dot : at;
      const [mx, my] = M(me);
      ctx.save();
      ctx.fillStyle = "rgba(15, 118, 110, 0.18)";
      ctx.strokeStyle = "#0f766e";
      ctx.beginPath();
      ctx.moveTo(mx, my);
      const a0 = ((heading - fov / 2 - 90) * Math.PI) / 180;
      const a1 = ((heading + fov / 2 - 90) * Math.PI) / 180;
      ctx.arc(mx, my, Math.min(60, 700 * v0.ppm), a0, a1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#0f766e";
      ctx.beginPath();
      ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (anim) {
      // the map hides the dot, but the walk still moves
    }
    if (mark) {
      const [x, y] = M(mark.at);
      marker(ctx, x, y, "", MAP.overlay);
    }
    // the expected events (checkpoints) of the leg, as a navigator marks them on the map
    if (mode === "track" && events.length) {
      ctx.save();
      for (const e of events.filter(
        (x) => x.kind === "crossing" || x.kind === "landmark",
      )) {
        const [x, y] = M(e.at);
        ctx.fillStyle = "#b45309";
        ctx.fillRect(x - 3, y - 3, 6, 6);
      }
      ctx.restore();
    }
    thumbs.forEach((t, i) => {
      const [x, y] = M(t.at);
      marker(ctx, x, y, String(i + 1), "#111111");
      if (truth || showMe) {
        const [tx, ty] = M(t.truth);
        ctx.save();
        ctx.strokeStyle = "#0f766e";
        ctx.setLineDash([4, 3]);
        strokePath(ctx, [
          [x, y],
          [tx, ty],
        ]);
        ctx.restore();
      }
    });
    if (reveal && mode === "lost") {
      const [x, y] = M(at);
      marker(ctx, x, y, "כאן", "#0f766e");
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [
    map,
    at,
    heading,
    bearing,
    bias,
    night,
    visibility,
    mapOpen,
    center,
    span,
    mark,
    thumbs,
    acc,
    showMe,
    reveal,
    leg,
    mode,
    debriefRun,
    dbgLeg,
    events,
  ]);

  // ------------------------------------------------------------------------------------------------------------
  // tasks: only the learner's own moves count

  const done = (task: string) =>
    props.tasks?.includes(task) && markTask(`${props.id}:${task}`);
  const learner = () => {
    fromStep.current = false;
    setMsg("");
  };

  const play = (pts: Pt[], onDone: () => void) => {
    if (!motionAllowed() || pts.length < 2) {
      onDone();
      return;
    }
    setBusy(true);
    const t0 = performance.now();
    const dur = Math.min(1500, 350 + pts.length * 14);
    const cum: number[] = [0];
    for (let i = 1; i < pts.length; i++)
      cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    const total = cum[cum.length - 1] || 1;
    const step = (t: number) => {
      const f = Math.min(1, (t - t0) / dur);
      const s = f * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const seg = cum[i] - cum[i - 1] || 1;
      const u = Math.max(0, Math.min(1, (s - cum[i - 1]) / seg));
      const dot: Pt = [
        pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u,
        pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u,
      ];
      dotRef.current = { trail: [...pts.slice(0, i), dot], dot };
      invalidate();
      if (f < 1) rafRef.current = requestAnimationFrame(step);
      else {
        dotRef.current = null;
        setBusy(false);
        onDone();
      }
    };
    rafRef.current = requestAnimationFrame(step);
  };

  const finish = (st: Stretch) => {
    play(
      st.track.map((p) => p.at),
      () => {
        setAt(st.end);
        setAcc((a) => accAdd(a, st));
        setLast(st);
        if (st.blocked)
          setMsg(
            st.blocked.kind === "obstacle"
              ? "הדרך חסומה: מכשול לפניכם."
              : st.blocked.kind === "steep"
                ? "המדרון תלול מדי להמשך בכיוון הזה."
                : "הגעתם לקצה המפה.",
          );
        if (
          st.kind === "contour" &&
          (st.maxHeightDev ?? 99) <= 10 &&
          st.trueDistance >= 400
        )
          done("contour-ok");
        if (st.caught) {
          setCaughtNow(st.caughtName ?? "קו");
          setMsg(
            `הגעתם אל ${st.caughtName ?? "קו עצירה"}. סמנו במפה את מיקומכם.`,
          );
        }
        if (mark) setMark(null);
      },
    );
  };

  const toStretch = (
    label: string,
    kind: Stretch["kind"],
    r: {
      track: WalkPoint[];
      end: Pt;
      trueDistance: number;
      pacesCounted: number;
      minutes: number;
      distanceEstimated?: number;
      marks?: Pt[];
      blocked?: Blocked | null;
      lateral?: number;
    },
    extra: Partial<Stretch> = {},
  ): Stretch => ({
    label,
    kind,
    track: r.track,
    end: r.end,
    trueDistance: r.trueDistance,
    estimated: r.distanceEstimated ?? r.track[r.track.length - 1].est,
    paces: r.track[r.track.length - 1].paces,
    minutes: r.minutes,
    marks: r.marks?.length ?? 0,
    blocked: r.blocked ?? null,
    caught: false,
    lateral: r.lateral,
    ...extra,
  });

  // learner actions ------------------------------------------------------------------------------------------

  const walkPaces = (n: number) => {
    learner();
    const r = walkBearing(map, at, bearing, { paces: n }, walkOpts());
    finish(toStretch(`${n} זוגות צעדים`, method, r, { lateral: r.lateral }));
  };
  const walkToMarkNow = () => {
    learner();
    if (!mark) return setMsg("בחרו קודם סימן הכוונה: לחצו בנוף על עצם בכיוון.");
    const r = walkToMark(map, at, mark.at, walkOpts());
    setHeading(azimuth(at, mark.at));
    finish(toStretch(`אל ${mark.label}`, "mark", r));
  };
  const nearestOf = (kind: "wadi" | "way", max: number) => {
    let best: {
      id: string;
      d: number;
      s: number;
      points: readonly Pt[];
    } | null = null;
    for (const f of linearFeatures(map)) {
      if (kind === "wadi" ? f.kind !== "wadi" : f.kind === "wadi") continue;
      const q = projectOnPolyline(f.points, at);
      if (q.d <= max && (!best || q.d < best.d))
        best = { id: f.id, d: q.d, s: q.s, points: f.points };
    }
    return best;
  };
  const walkWadi = (dir: "down" | "up") => {
    learner();
    const w = nearestOf("wadi", 80);
    if (!w) return setMsg("אין ואדי במרחק של עד 80 מ׳ מכם.");
    const r = followWadi(map, at, w.id, dir, reliefDist, walkOpts());
    finish(
      toStretch(dir === "down" ? "במורד הוואדי" : "במעלה הוואדי", "wadi", r, {
        maxHeightDev: r.maxHeightDev,
        heightLoss: r.heightLoss,
      }),
    );
  };
  const walkWayNow = () => {
    learner();
    const w = nearestOf("way", 60);
    if (!w) return setMsg("אין דרך או שביל במרחק של עד 60 מ׳ מכם.");
    const total = pathLength(w.points);
    const cands = [
      Math.min(total, w.s + reliefDist),
      Math.max(0, w.s - reliefDist),
    ].map((s) => pointAtArc(w.points, s));
    const to = cands.sort(
      (a, b) =>
        Math.abs(relAngle(azimuth(at, a), heading)) -
        Math.abs(relAngle(azimuth(at, b), heading)),
    )[0];
    const r = followWay(map, at, to, w.id, walkOpts());
    finish(toStretch("לאורך הדרך", "way", r));
  };
  const walkRidgeNow = () => {
    learner();
    const r = followRidge(map, at, heading, reliefDist, walkOpts());
    finish(
      toStretch("לאורך הרכס", "ridge", r, {
        maxHeightDev: r.maxHeightDev,
        heightLoss: r.heightLoss,
      }),
    );
  };
  const walkContourNow = () => {
    learner();
    const r = contourWalk(map, at, heading, reliefDist, {
      ...walkOpts(),
      holdErr: hold,
    });
    finish(
      toStretch("לאורך הגובה", "contour", r, {
        maxHeightDev: r.maxHeightDev,
        heightLoss: r.heightLoss,
      }),
    );
  };
  const relocate = () => {
    learner();
    const r = relocateToCatch(map, at, bearing, {
      ...walkOpts(),
      method: "marks",
    });
    const name = r.found
      ? `${r.kind === "wadi" ? "ואדי" : r.kind === "road" ? "כביש" : r.kind === "track" ? "דרך עפר" : "שביל"}`
      : undefined;
    const st = toStretch("עד קו עצירה", "marks", r.walk, {
      caught: r.found,
      caughtName: name,
    });
    finish(st);
    if (!r.found) setMsg("לא פגשתם דרך או ואדי בדרך. נסו אזימוט אחר.");
  };
  const doBox = () => {
    learner();
    const o = walkOpts();
    const b = boxDetour(
      map,
      at,
      bearing,
      box.side,
      box.out,
      box.fwd,
      box.back,
      o,
    );
    const st = toStretch(
      "עקיפה בריבוע",
      "detour",
      { ...b, pacesCounted: b.pacesCounted, distanceEstimated: undefined },
      { lateral: b.lateral },
    );
    setDetourRes({ lateral: b.lateral, blocked: !!b.blocked });
    finish(st);
    if (!b.blocked && Math.abs(b.lateral) <= 20 && b.progress > 0)
      done("detour-ok");
  };
  const doMarkDetour = () => {
    learner();
    const poly = props.obstacles?.[0];
    if (!poly) return;
    const d = markDetour(map, at, bearing, poly, box.side, walkOpts());
    setDetourRes({ lateral: d.lateral, blocked: false });
    finish(
      toStretch(
        "עקיפה בסימן",
        "detour",
        { ...d, pacesCounted: d.pacesCounted },
        { lateral: d.lateral },
      ),
    );
  };

  const arrive = () => {
    learner();
    const target = lf ? lf.to : at;
    const err = dist(at, target);
    const lateral = lf ? signedLat(lf, at) : 0;
    const methods = [...acc.methods];
    const marksOnly =
      methods.length > 0 && methods.every((x) => x === "marks" || x === "mark");
    const glanceOnly =
      methods.length > 0 && methods.every((x) => x === "glance");
    const kind = marksOnly ? "marks" : glanceOnly ? "glance" : "mixed";
    setArrival({ err, lateral, kind });
    arrivals.current.push({ leg, kind });
    if (marksOnly && err <= 50) done("walk-marks");
    if (night && err <= 80) done("night-leg");
    const mine = arrivals.current.filter((a) => a.leg === leg);
    if (
      mine.some((a) => a.kind === "glance") &&
      mine.some((a) => a.kind === "marks")
    )
      done("compare-glance");
  };
  const signedLat = (f: LegFacts, p: Pt) => {
    const q = projectOnPolyline(f.path, p);
    const rel = ((azimuth(q.at, p) - f.gridAz + 540) % 360) - 180;
    return rel > 0 ? q.d : -q.d;
  };

  const stop = () => {
    learner();
    const est = closedMode ? estNow : acc.est;
    setStopped({ est });
    setNoticed(est);
    if (closedMode) {
      stopLog.current.est = est;
      const first = check?.first;
      if (first && est >= first.noticeAt) {
        if (stopLog.current.noticedS === null) stopLog.current.noticedS = acc.trueM;
        if (est - first.noticeAt <= NOTICE_WINDOW_M) done("notice-mismatch");
      }
      if (
        mode === "pair" &&
        pairFirst &&
        compareAt !== null &&
        compareAt >= pairFirst.noticeAt &&
        est - pairFirst.noticeAt <= NOTICE_WINDOW_M
      )
        done("pair-catch");
      return;
    }
    if (
      tracking?.first &&
      est - tracking.first.noticeAt >= 0 &&
      est - tracking.first.noticeAt <= 150
    )
      done("notice-deviation");
  };

  const thumb = (p: Pt) => {
    const e = thumbError(at, p);
    const next = [...thumbs, { at: p, truth: at, err: e.metres }];
    setThumbs(next);
    setThumbArmed(false);
    if (next.length >= 3 && next.slice(-3).every((t) => t.err <= 100))
      done("thumb-3");
    if (mode === "lost" && caughtNow && e.metres <= 100) done("relocate");
  };

  const openMap = () => {
    learner();
    setMapOpen(true);
    setOpens((n) => n + 1);
    if (closedMode) {
      const verdict = openingVerdict(check ?? NO_CHECK, {
        openedAt: estNow,
        stoppedAt: stopLog.current.est,
      });
      setOpening({ verdict, at: estNow });
      if (verdict === "after-stop") done("open-right");
      if (mode === "exercise")
        setEx((e) => {
          const opens = [...e.opens];
          opens[leg - 1] = (opens[leg - 1] ?? 0) + 1;
          return { ...e, opens };
        });
    }
  };

  /** Exercise: "הגעתי" ends the leg where the reader really stands; the next leg starts from there. */
  const exerciseArrive = () => {
    learner();
    if (!walkNow || !plan) return setMsg("לכו קודם את הרגל.");
    const walks = [...ex.walks, walkNow];
    const noticedLegs = [...ex.noticed, stopLog.current.noticedS];
    const opens = [...ex.opens];
    opens[leg - 1] = opens[leg - 1] ?? 0;
    if (leg < legs.length) {
      const nextAz = rememberedAz(leg + 1);
      setEx({ ...ex, walks, noticed: noticedLegs, opens });
      setLeg(leg + 1);
      const b = Math.round(nextAz ?? 0) % 360;
      setBearing(b);
      setHeading(magneticToGrid(b));
      resetWalk(at);
      setMapOpen(false);
      setThumbArmed(false);
      return;
    }
    setEx({ ...ex, walks, noticed: noticedLegs, opens, done: true });
    setMapOpen(true);
    setStopped(null);
    if (dist(walkNow.end, plan.points[plan.points.length - 1]) <= 100)
      done("exercise-done");
  };
  const pickSource = (n: number, src: ErrorSource) => {
    learner();
    setEx((e) => ({ ...e, picks: { ...e.picks, [n]: src } }));
    const g = exRun?.diag[n - 1];
    if (g && g.sources[0] !== "none" && g.sources[0] === src) done("debrief-source");
  };

  // pointer: drag in the view turns; in the map, drag pans; a click picks a mark / marks the position
  const drag = useRef<{
    x: number;
    y: number;
    inView: boolean;
    heading0: number;
    center0: Pt;
    moved: boolean;
  } | null>(null);
  const local = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const onPointerDown = (e: PointerEvent) => {
    const f = frameRef.current;
    if (!f) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    drag.current = {
      x,
      y,
      inView: y < f.pano.y + f.pano.h,
      heading0: heading,
      center0: center,
      moved: false,
    };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const f = frameRef.current;
    if (!d || !f || busy) return;
    const [x, y] = local(e);
    if (Math.hypot(x - d.x, y - d.y) > 4) d.moved = true;
    if (!d.moved) return;
    learner();
    if (d.inView)
      setHeading(norm360(d.heading0 - ((x - d.x) * fov) / f.pano.w));
    else
      setCenter([
        d.center0[0] - (x - d.x) / f.v0.ppm,
        d.center0[1] + (y - d.y) / f.v0.ppm,
      ]);
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const f = frameRef.current;
    if (!d || !f || d.moved || busy) return;
    learner();
    const [x, y] = local(e);
    if (d.inView) {
      const az = columnAzimuth(f.pano, f.v, x);
      const tol = (8 * fov) / f.pano.w + 0.8;
      let pick: Sighting | null = null;
      let bd = tol;
      for (const s of seen) {
        if (!s.visible || s.distance < 60) continue;
        const dd = Math.abs(relAngle(s.gridAz, az));
        if (dd <= bd) [pick, bd] = [s, dd];
      }
      if (pick) {
        setMark({ at: pick.landmark.at, label: pick.landmark.label });
        setHeading(pick.gridAz);
        return;
      }
      const g = markOnBearing(map, at, az, { night, visibility });
      if (g) {
        setMark({ at: g, label: "סימן בכיוון" });
        setHeading(az);
      } else
        setMsg(
          "אין עצם נראה בכיוון הזה (רחוק מדי, מוסתר או חשוך). סובבו או בחרו כיוון אחר.",
        );
      return;
    }
    if (!mapOpen) return;
    const mr = f.mapRect;
    const p: Pt = [
      f.v0.ox + (x - mr.x - mr.w / 2) / f.v0.ppm,
      f.v0.oy - (y - mr.y - mr.h / 2) / f.v0.ppm,
    ];
    if (thumbArmed) thumb(p);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      learner();
      const step = e.shiftKey ? 1 : 5;
      setHeading((h) => norm360(h + (e.key === "ArrowRight" ? step : -step)));
    }
  };

  // ------------------------------------------------------------------------------------------------------------
  // readout and controls

  const magH = Math.round(gridToMagnetic(heading)) % 360;
  const planPaces = lf ? Math.round((lf.air / 100) * pp) : 0;
  const bearingGrid = norm360(magneticToGrid(bearing + bias));
  const lastLat = last?.lateral;
  const readout = (
    <div class="walk-panel">
      <p>
        <span>כיוון המבט: </span>
        <b data-readout="heading" data-mag={magH} data-grid={r0(heading) % 360}>
          <bdi dir="ltr">{magH}°</bdi> מגנטי
        </b>
        <span> · המצפן מכוון ל-</span>
        <b data-readout="compass" data-mag={bearing}>
          <bdi dir="ltr">{bearing}°</bdi>
        </b>
        {night && <span> · לילה</span>}
        {visibility < 25000 && <span> · טווח ראות {fmtM(visibility)}</span>}
      </p>
      {closedMode && lf && !ex.done && (
        <p data-readout="leg" data-leg={leg}>
          <b>רגל {leg}</b>
          <span> מתוך {legs.length}</span>
        </p>
      )}
      {closedMode && memory && !ex.done && (
        <MemoryCard
          memory={memory}
          est={estNow}
          shown={cardOn}
          onToggle={() => (learner(), setCardOn((on) => !on))}
          expectedMin={memory.timeAt(estNow)}
        />
      )}
      {lf && mode !== "lost" && mode !== "debrief" && !closedMode && (
        <p data-readout="leg" data-leg={leg}>
          <b>רגל {leg}</b>
          <span> מתוך {legs.length}: אזימוט מגנטי </span>
          <bdi dir="ltr">{r0(lf.magAz)}°</bdi>
          <span>
            , מרחק {fmtM(lf.air)} (כ-{planPaces} זוגות צעדים לפי {pp} ל-100 מ׳)
          </span>
        </p>
      )}
      {mode !== "debrief" && (
        <p>
          <span>זוגות צעדים: </span>
          <b data-readout="paces" data-count={r0(pacesNow)}>
            {r0(pacesNow)}
          </b>
          <span> ← הערכה </span>
          <b data-readout="distance-est" data-metres={r0(estNow)}>
            {fmtM(estNow)}
          </b>
          {truth && (
            <>
              <span> · בפועל </span>
              <b data-readout="distance-true" data-metres={r0(acc.trueM)}>
                {fmtM(acc.trueM)}
              </b>
            </>
          )}
          <span> · שעון </span>
          <b data-readout="clock" data-minutes={Math.round(acc.minutes)}>
            {clock(acc.minutes)}
          </b>
          {acc.marks > 0 && (
            <>
              <span> · סימנים </span>
              <b data-readout="marks" data-count={acc.marks}>
                {acc.marks}
              </b>
            </>
          )}
        </p>
      )}
      {closedMode && <GroundReadout trend={ground} />}
      {mode === "pair" && (
        <PairPanel
          pair={pair}
          est={estNow}
          compared={compareAt !== null}
          onCompare={() => (learner(), setCompareAt(estNow))}
          navigatorAz={bearing}
        />
      )}
      {last && (
        <p>
          <span>
            {last.label}: ספרתם {r0(last.paces)} זוגות צעדים, הערכה{" "}
            {fmtM(last.estimated)}
          </span>
          {truth && (
            <span>
              , בפועל {fmtM(last.trueDistance)}
              {lastLat !== undefined && mode !== "detour"
                ? `, סטייה ${fmtM(Math.abs(lastLat))} ${sideHe(lastLat)}`
                : ""}
            </span>
          )}
          <span>.</span>
        </p>
      )}
      {truth && lf && mode !== "lost" && mode !== "debrief" && (
        <p>
          <span>סטייה מהקו המתוכנן: </span>
          <b data-readout="lateral" data-metres={r0(signedLat(lf, at))}>
            {fmtM(Math.abs(signedLat(lf, at)))} {sideHe(signedLat(lf, at))}
          </b>
        </p>
      )}
      {detourRes && (
        <p>
          <span>אחרי העקיפה: </span>
          <b data-readout="detour" data-lateral={r0(detourRes.lateral)}>
            {detourRes.blocked
              ? "נתקעתם במכשול"
              : `${fmtM(Math.abs(detourRes.lateral))} ${sideHe(detourRes.lateral)} מהקו`}
          </b>
        </p>
      )}
      {arrival && (
        <p>
          <span
            class={`compass-badge ${arrival.err <= 50 ? "ok" : "warn"}`}
            data-readout="arrival"
            data-metres={r0(arrival.err)}
          >
            הגעתם במרחק {fmtM(arrival.err)} מסוף הרגל (
            {arrival.kind === "marks"
              ? "סימני הכוונה"
              : arrival.kind === "glance"
                ? "הצצות"
                : "שילוב"}
            )
          </span>
        </p>
      )}
      {thumbs.length > 0 && (
        <p>
          <span>סימון מיקום אחרון: טעות של </span>
          <b
            data-readout="thumb-error"
            data-metres={r0(thumbs[thumbs.length - 1].err)}
          >
            {fmtM(thumbs[thumbs.length - 1].err)}
          </b>
          <span> ({thumbs.length} סימונים)</span>
        </p>
      )}
      {noticed !== null && (
        <p>
          <span>עצרתם אחרי </span>
          <b data-readout="noticed-at" data-metres={r0(noticed)}>
            {fmtM(noticed)}
          </b>
          <span> של הליכה לפי הספירה.</span>
          {!closedMode && tracking?.first && (
            <span>
              {" "}
              {tracking.first.kind === "missed"
                ? `הסימן הראשון לטעות: ״${tracking.first.event?.label}״ שהיה צפוי ב-${fmtM(tracking.first.event?.d ?? 0)} ולא הופיע עד ${fmtM(tracking.first.noticeAt)}.`
                : "הסימן הראשון לטעות: חציית קו שלא היה צפוי בדרך."}
            </span>
          )}
        </p>
      )}
      {closedMode && stopped && check && <StopVerdict check={check} />}
      {closedMode && opening && (
        <OpeningReadout verdict={opening.verdict} at={opening.at} />
      )}
      {mode === "track" && events.length > 0 && (
        <ol class="walk-events" aria-label="מה צפוי בדרך">
          {events.map((e) => {
            const st =
              stopped || reveal
                ? tracking?.statuses.find((s) => s.event.id === e.id)
                : null;
            return (
              <li key={e.id}>
                <span>
                  {fmtM(e.d)}: {EVENT_HE[e.kind]} · {e.label}
                </span>
                {st && st.status !== "pending" && (
                  <span
                    class={`compass-badge ${st.status === "happened" ? "ok" : "warn"}`}
                  >
                    {st.status === "happened" ? "הופיע" : "לא הופיע"}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {mode === "lost" && reveal && (
        <p>
          <span>המיקום האמיתי רחוק </span>
          <b>{fmtM(dist(at, lost.believed))}</b>
          <span> ממה שחשבתם.</span>
        </p>
      )}
      {mapOpen === false || opens > 0 ? (
        <p>
          <span>המפה נפתחה </span>
          <b data-readout="map-opens" data-count={opens}>
            {opens}
          </b>
          <span> פעמים.</span>
        </p>
      ) : null}
      {debriefRun && (
        <div
          class="walk-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="תחקיר הליכה"
        >
          <table class="walk-table">
            <thead>
              <tr>
                <th>רגל</th>
                <th>מתוכנן (מ׳)</th>
                <th>הלכתם (מ׳)</th>
                <th>הערכה (מ׳)</th>
                <th>סטייה בסוף (מ׳)</th>
                <th>זמן (דק׳)</th>
                <th>יציאה מ-{CORRIDOR_M} מ׳</th>
              </tr>
            </thead>
            <tbody>
              {debriefRun.d.legs.map((l) => (
                <tr
                  key={l.leg}
                  class={l.leg === dbgLeg ? "sel" : ""}
                  onClick={() => setDbgLeg(l.leg)}
                >
                  <td>{l.leg}</td>
                  <td>{r0(l.plannedLength)}</td>
                  <td>{r0(l.walkedLength)}</td>
                  <td>{r0(l.estimatedLength)}</td>
                  <td>
                    {r0(Math.abs(l.lateralEnd))} {sideHe(l.lateralEnd)}
                  </td>
                  <td>
                    {r0(l.plannedMinutes)} / {r0(l.walkedMinutes)}
                  </td>
                  <td>
                    {l.leftCorridor
                      ? `אחרי ${r0(l.leftCorridor.s)} מ׳`
                      : "לא יצאתם"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {exRun && (
        <ExerciseTable
          debrief={exRun.d}
          diagnosis={exRun.diag}
          picks={ex.picks}
          opens={ex.opens}
          onPick={pickSource}
        />
      )}
      {stopped && props.stopItems && props.stopItems.length > 0 && (
        <div class="walk-stop" role="region" aria-label="עצירה">
          <ol>
            {props.stopItems.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      {msg && (
        <p>
          <span class="compass-badge warn">{msg}</span>
        </p>
      )}
    </div>
  );

  const visIndex = VIS_STEPS.reduce(
    (bi, v, i) =>
      Math.abs(v - visibility) < Math.abs(VIS_STEPS[bi] - visibility) ? i : bi,
    0,
  );
  const button = (text: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      class="toggle"
      onClick={onClick}
      disabled={disabled || busy}
    >
      {text}
    </button>
  );
  const canWalk = !stopped && mode !== "debrief" && !ex.done;
  const walking =
    closedMode ||
    mode === "azimuth" ||
    mode === "night" ||
    mode === "track" ||
    mode === "detour" ||
    mode === "lost" ||
    mode === "relief";
  const closable = props.closable ?? (props.mapOpen === false || closedMode);
  const controls = (
    <div class="walk-panel">
      {mode !== "debrief" && !ex.done && (
        <>
          <WideSlider
            label="המצפן: אזימוט מגנטי שנקבע"
            value={bearing}
            min={0}
            max={359}
            step={1}
            format={(v) => `${v}°`}
            onChange={(v) => (learner(), setBearing(v))}
          />
          <div class="group" role="group" aria-label="כיוון">
            {button(
              "פנו לפי המצפן",
              () => (learner(), setHeading(bearingGrid)),
            )}
            {button(
              "קבעו את המצפן לכיוון המבט",
              () => (learner(), setBearing(r0(gridToMagnetic(heading)) % 360)),
            )}
          </div>
          <WideSlider
            label="כיוון המבט (גררו את הנוף או השתמשו בחצים)"
            value={r0(heading) % 360}
            min={0}
            max={359}
            step={1}
            format={(g) => `${r0(gridToMagnetic(g)) % 360}° מגנטי`}
            onChange={(g) => (learner(), setHeading(g))}
          />
        </>
      )}
      {canWalk &&
        walking &&
        (closedMode ||
          mode === "azimuth" ||
          mode === "night" ||
          mode === "track" ||
          mode === "detour") && (
          <div class="group" role="group" aria-label="שיטת הליכה">
            <Toggle
              label={METHOD_HE.glance}
              on={method === "glance"}
              onChange={() => (learner(), setMethod("glance"))}
            />
            <Toggle
              label={METHOD_HE.marks}
              on={method === "marks"}
              onChange={() => (learner(), setMethod("marks"))}
            />
            <Toggle
              label="תיקון אורך הצעד לשטח"
              on={correct}
              onChange={(on) => (learner(), setCorrect(on))}
            />
          </div>
        )}
      {canWalk &&
        (closedMode ||
          mode === "azimuth" ||
          mode === "night" ||
          mode === "track" ||
          mode === "detour") && (
          <div class="group" role="group" aria-label="הליכה">
            {button("לכו 50 זוגות צעדים", () => walkPaces(50))}
            {button("לכו 100 זוגות צעדים", () => walkPaces(100))}
            {button("לכו אל הסימן", walkToMarkNow, !mark)}
          </div>
        )}
      {canWalk && mode === "detour" && (
        <>
          <div class="group" role="group" aria-label="עקיפה">
            <Toggle
              label="ימינה"
              on={box.side === "right"}
              onChange={() => setBox({ ...box, side: "right" })}
            />
            <Toggle
              label="שמאלה"
              on={box.side === "left"}
              onChange={() => setBox({ ...box, side: "left" })}
            />
          </div>
          <WideSlider
            label="הצידה (זוגות צעדים)"
            value={box.out}
            min={0}
            max={80}
            step={1}
            format={(v) => String(v)}
            onChange={(v) => setBox({ ...box, out: v })}
          />
          <WideSlider
            label="קדימה (זוגות צעדים)"
            value={box.fwd}
            min={0}
            max={120}
            step={1}
            format={(v) => String(v)}
            onChange={(v) => setBox({ ...box, fwd: v })}
          />
          <WideSlider
            label="בחזרה אל הקו (זוגות צעדים)"
            value={box.back}
            min={0}
            max={80}
            step={1}
            format={(v) => String(v)}
            onChange={(v) => setBox({ ...box, back: v })}
          />
          <div class="group" role="group" aria-label="בצעו עקיפה">
            {button("עקיפה בריבוע", doBox)}
            {button(
              "עקיפה לפי סימן מעבר למכשול",
              doMarkDetour,
              !props.obstacles?.length,
            )}
          </div>
        </>
      )}
      {canWalk && mode === "relief" && (
        <>
          <WideSlider
            label="אורך ההליכה (מ׳)"
            value={reliefDist}
            min={100}
            max={800}
            step={100}
            format={(v) => `${v}`}
            onChange={(v) => setReliefDist(v)}
          />
          <div class="group" role="group" aria-label="הליכה לפי תבליט">
            {button("במורד הוואדי", () => walkWadi("down"))}
            {button("במעלה הוואדי", () => walkWadi("up"))}
            {button("לאורך הרכס", walkRidgeNow)}
            {button("לאורך הדרך", walkWayNow)}
            {button("לשמור על הגובה", walkContourNow)}
          </div>
          <div class="group" role="group" aria-label="בדיקת הגובה">
            <span class="walk-lab">סטייה מותרת בגובה לפני תיקון:</span>
            {HOLD_STEPS.map((h) => (
              <Toggle
                key={h}
                label={h === Infinity ? "בלי בדיקה" : `${h} מ׳`}
                on={hold === h}
                onChange={() => setHold(h)}
              />
            ))}
          </div>
        </>
      )}
      {canWalk && mode === "lost" && (
        <div class="group" role="group" aria-label="חזרה למקום ידוע">
          {button("לכו באזימוט עד דרך או ואדי", relocate)}
        </div>
      )}
      {canWalk && mode === "exercise" && lf && (
        <div class="group" role="group" aria-label="סיום רגל">
          {button("הגעתי", exerciseArrive)}
        </div>
      )}
      {canWalk &&
        (closedMode ||
          mode === "azimuth" ||
          mode === "night" ||
          mode === "track") &&
        mode !== "exercise" &&
        lf && (
          <div class="group" role="group" aria-label="סיום רגל">
            {button("הגעתי", arrive)}
            {legs.length > 1 &&
              button(leg < legs.length ? "לרגל הבאה" : "לרגל הראשונה", () =>
                selectLeg(leg < legs.length ? leg + 1 : 1),
              )}
            {button("מחדש", () => selectLeg(leg))}
          </div>
        )}
      {mode !== "debrief" && (
        <div class="group" role="group" aria-label="מפה וקביעת מיקום">
          {mapOpen
            ? button(
                thumbArmed ? "לחצו במפה על מיקומכם" : "סמנו את מיקומכם",
                () => (learner(), setThumbArmed((a) => !a)),
              )
            : button("פתחו את המפה", openMap)}
          {mapOpen &&
            closable &&
            button(
              "סגרו את המפה",
              () => (learner(), setMapOpen(false), setThumbArmed(false)),
            )}
          {mapOpen &&
            button("הגדלת המפה", () =>
              setSpan((s) => Math.max(800, Math.round(s * 0.7))),
            )}
          {mapOpen &&
            button("הקטנת המפה", () =>
              setSpan((s) => Math.min(map.terrain.width, Math.round(s / 0.7))),
            )}
          {!stopped
            ? button("עצירה", stop)
            : button("המשך", () => (learner(), setStopped(null)))}
        </div>
      )}
      <div class="group" role="group" aria-label="תצוגה">
        {mode !== "debrief" && (
          <Toggle
            label="לילה"
            on={night}
            onChange={(on) => (learner(), setNight(on))}
          />
        )}
        <Toggle
          label={mode === "lost" ? "גלו את המיקום האמיתי" : "גלו את הטעות"}
          on={reveal}
          onChange={(on) => (learner(), setReveal(on))}
        />
        {mode === "debrief" && (
          <>
            <Toggle
              label={METHOD_HE.glance}
              on={method === "glance"}
              onChange={() => setMethod("glance")}
            />
            <Toggle
              label={METHOD_HE.marks}
              on={method === "marks"}
              onChange={() => setMethod("marks")}
            />
            <Toggle label="לילה" on={night} onChange={(on) => setNight(on)} />
            <Toggle
              label="תיקון אורך הצעד לשטח"
              on={correct}
              onChange={(on) => setCorrect(on)}
            />
          </>
        )}
      </div>
      {(mode === "night" || visibility < 25000 || night) && (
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
    </div>
  );

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((t) => TASKS[t])
    .map((t) => ({ id: t, label: TASKS[t] }));
  const seenNow = seen
    .filter((s) => s.visible && Math.abs(relAngle(s.gridAz, heading)) < fov / 2)
    .map((s) => s.landmark.label);
  const live = `מבט לאזימוט מגנטי ${magH} מעלות. ${seenNow.length ? `נראים: ${seenNow.join(", ")}.` : "אין עצם בולט בשדה הראייה."} ספרתם ${r0(pacesNow)} זוגות צעדים.${mapOpen ? "" : " המפה סגורה."}`;

  return (
    <div class={`walk-sim${night ? " night" : ""}`}>
      <SimShell
        fig={props.id}
        label={
          props.alt ?? "נוף מהנקודה שבה אתם עומדים (למעלה) ומפה של השטח (למטה)"
        }
        canvasRef={canvasRef}
        aspect={0.82}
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

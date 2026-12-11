/**
 * RouteMemory: the live figure of chapter 6 (memorising a route, לימוד ושינון ציר). A generated map (top) and under it
 * the exercise of the chosen mode, all computed by the engine (src/terrain/memory.ts, which reuses src/terrain/route.ts).
 * The route is one planned in chapter 5; the figure helps the learner carry it in the head and then tests it.
 *
 * Use:   <Spread fig="fig-6-1a" … figure={RouteMemory} figureProps={{ mode: 'study', route: { points: ['village-1', 'peak-9', 'spring-1', 'trig'] }, tasks: ['study-all-legs'] }}>
 *        <Step fig="fig-6-1a" set={{ leg: 2, cover: true }}>
 * The map canvas is LTR (north up); every Hebrew sentence, field and control lives outside it, except the names printed
 * on the map and the waypoint names.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * MODES (prop `mode`, default 'study')
 *   study     the map with the route; a story card for the selected leg (where to, azimuth, length and paces, the
 *             turn, the trends, the checkpoints, what lies beside the leg, the catching feature) and the leg's
 *             narrative. "כיסוי" hides every field: the learner recalls it and opens fields one by one.
 *   recall    the map hidden (or reduced by `layers`) and recall questions one at a time (choice, number, left/right).
 *             A wrong answer returns later in the session (RECALL_RETRY_GAP questions on). Score readout.
 *   sketch    the learner places the waypoints in order from memory: on the map without the route ('on-map') or on
 *             blank squared paper ('free', prop `sketchOn`). "בדיקה" overlays the truth and shows the errors.
 *   schedule  a strip of days from the study day to the navigation day with the review plan, a Leitner box per leg
 *             kept in the browser (localStorage `navlab:memory:<id>`), and a button to log a review session.
 *   brief     the learner puts the sections of a briefing in order (tap in order), then an examiner asks the recall
 *             questions with the map hidden: the answer is shown on demand, a timer runs.
 *
 * PROPS (all optional except `id`, which the .astro wrapper takes from the Spread)
 *   preset        map preset (src/terrain/presets.ts). Default 'hills'.
 *   route         { points: (Pt | string)[], follow?: (string | null)[] }: a string is a landmark id (village-1,
 *                 peak-9, spring-1, trig, …), a Pt is [x, y] metres from the SW corner; follow[i] is the way leg i
 *                 follows. Default: the chapter 5 anchor (village-1, peak-9, spring-1, trig).
 *   leg           the selected leg, 1-based. Default 1 (study), none elsewhere.
 *   layers        a partial Layers (src/sims/map/draw.ts) laid over the mode's default: all layers on in study,
 *                 schedule and sketch 'on-map'; all off (blank paper) in recall and brief. `{ contours: true }` in
 *                 recall gives a map reduced to its contour lines.
 *   center, span  the view (metres from the SW corner; width of ground shown). Default: the whole sheet.
 *   pacesPer100m  the reader's calibration, double paces per 100 m. Default 65 (lessons 3.4 and 5.2).
 *   factor        Naismith multiplier. Default 1.
 *   seed          seeds the questions, their choices and the order of the briefing sections. Default 1.
 *   kinds         the recall kinds asked (RECALL_KINDS in src/terrain/memory.ts). Default all that apply.
 *   count         recall and examiner: at most this many questions. Default all.
 *   sketchOn      'on-map' | 'free'. Default 'on-map'.
 *   cover         study: the fields start covered. Default false.
 *   navInDays     schedule: days from the study day to the navigation day. Default 14. The learner can change it.
 *   startTime     brief: 'HH:MM' of the model briefing. Default '08:00'.
 *   goal, safety  brief: text of the model briefing's goal and of its safety sections (src/terrain/memory.ts
 *                 BriefingOpts: escapes, rendezvous, turnaround, water); computed or generic when absent.
 *   tasks         task ids (below)
 *   alt           accessible description of the map.
 *
 * STEP-SETTABLE KEYS: center, span, leg (1-based, null clears), cover (boolean), layers (partial Layers), reveal
 * (boolean: show the whole map and the route in every mode). A step never ticks a task.
 *
 * READOUTS carry data-readout =
 *   "visited" (study; data-count, data-legs), "score" (recall; data-correct, data-answered, data-remaining),
 *   "sketch-error" (sketch; data-mean-m, data-max-m, data-mean-deg, data-verdict: good | partial | poor),
 *   "due" (schedule; data-count of legs due today, data-today, data-next: day of the next planned review or ""),
 *   "brief-order" (brief; data-picked, data-ok), "examiner" (brief; data-known, data-asked, data-seconds).
 *
 * TASKS (ticked only by the learner's own action)
 *   study-all-legs   the learner opened every leg's card (pressed each leg's button)
 *   recall-8         8 correct answers in one recall session
 *   sketch-ok        a sketch whose check says `good`
 *   plan-reviews     a review session logged with every leg rated
 *   brief-order      the briefing sections ordered correctly in one check
 *   examiner-5       5 examiner questions marked "ידעתי"
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { readItem, removeItem, writeItem } from '~/progress/safe-storage';
import { toScreen, toWorld, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, type TaskDef } from '~/sims/core/SimShell';
import { buildMap, type GeneratedMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import type { Pt } from '~/terrain/geo';
import { landmarkById } from '~/terrain/orientation';
import { pointAtArc, projectOnPolyline, routeFacts, sharedWays, type RoutePlan } from '~/terrain/route';
import {
  BRIEFING_GROUP_HE,
  BRIEFING_ORDER,
  LEITNER_BOXES,
  SIDE_HE,
  TURN_HE,
  briefingScript,
  checkBriefingOrder,
  checkRecall,
  checkpointClusters,
  leitnerInterval,
  leitnerNext,
  legStory,
  recallQuestions,
  reviewPlan,
  scoreSketch,
  storyText,
  trendPhrase,
  waypointLabel,
  type BriefingOpts,
  type LegStory,
  type RecallKind,
  type RecallQuestion,
  type SketchMode,
  type SketchScore,
} from '~/terrain/memory';
import { rng, seedOf } from '~/terrain/noise';
import { ALL_LAYERS, drawMap, scr, type Layers } from '~/sims/map/draw';
import { MAP, label, strokePath } from '~/sims/map/symbols';

export type MemoryMode = 'study' | 'recall' | 'sketch' | 'schedule' | 'brief';

export interface MemoryRouteInit {
  points: (Pt | string)[];
  follow?: (string | null)[];
}

export interface RouteMemoryProps {
  id: string;
  preset?: PresetName;
  route?: MemoryRouteInit;
  mode?: MemoryMode;
  leg?: number;
  layers?: Partial<Layers>;
  center?: Pt;
  span?: number;
  pacesPer100m?: number;
  factor?: number;
  seed?: number | string;
  kinds?: RecallKind[];
  count?: number;
  sketchOn?: SketchMode;
  cover?: boolean;
  navInDays?: number;
  startTime?: string;
  goal?: string;
  safety?: BriefingOpts['safety'];
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'study-all-legs': 'פתחו את הכרטיס של כל אחת מהרגליים: לחצו על כל כפתור רגל.',
  'recall-8': 'ענו נכון על 8 שאלות באותו סבב.',
  'sketch-ok': 'סרטטו את הציר מהזיכרון כך שהבדיקה תאמר שהשרטוט טוב.',
  'plan-reviews': 'רשמו סבב חזרה: סמנו לכל רגל אם ידעתם אותה, ולחצו ״רשמו סבב״.',
  'brief-order': 'סדרו את מקטעי התדריך בסדר הנכון ובדקו.',
  'examiner-5': 'ענו בעל פה על 5 שאלות של הבוחן וסמנו ״ידעתי״ אחרי שבדקתם את התשובה.',
};

/** In a recall session a wrong answer comes back after this many other questions. */
export const RECALL_RETRY_GAP = 3;
const RECALL_GOAL = 8;
const EXAMINER_GOAL = 5;

const NO_LAYERS: Layers = Object.fromEntries(Object.keys(ALL_LAYERS).map((k) => [k, false])) as unknown as Layers;
const ANCHOR: MemoryRouteInit = { points: ['village-1', 'peak-9', 'spring-1', 'trig'] };

const C_TRUTH = '#0f766e';
const C_DRAWN = MAP.overlay;
const C_LEG = MAP.overlay2;
const C_DUE = '#b45309';

const bd = (s: string | number) => <bdi dir="ltr">{s}</bdi>;
const fmtM = (m: number) => `${Math.round(m / 10) * 10} מ׳`;
const fmtKm = (m: number) => `${(m / 1000).toFixed(1)} ק״מ`;
const deg0 = (x: number) => `${Math.round(x)}°`;
const todayEpochDay = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

interface Wp {
  at: Pt;
  id?: string;
}

const resolvePts = (m: GeneratedMap, pts: readonly (Pt | string)[]): Wp[] =>
  pts.flatMap((p): Wp[] => {
    if (typeof p === 'string') {
      const l = landmarkById(m, p);
      return l ? [{ at: l.at, id: l.id }] : [];
    }
    return [{ at: [p[0], p[1]] as Pt }];
  });

interface Card {
  box: number;
  /** day (epoch day) the leg is next due */
  due: number;
}
interface Saved {
  v: 1;
  studyDay: number;
  navDay: number;
  cards: Card[];
  log: number[];
}

function loadSaved(key: string, legs: number): Saved | null {
  try {
    const raw = readItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Saved;
    if (s?.v !== 1 || !Array.isArray(s.cards) || typeof s.studyDay !== 'number' || typeof s.navDay !== 'number') return null;
    const cards = Array.from({ length: legs }, (_, i) => {
      const c = s.cards[i];
      return c && Number.isFinite(c.box) && Number.isFinite(c.due) ? { box: Math.min(LEITNER_BOXES, Math.max(1, Math.round(c.box))), due: c.due } : { box: 1, due: s.studyDay + 1 };
    });
    return { v: 1, studyDay: s.studyDay, navDay: s.navDay, cards, log: Array.isArray(s.log) ? s.log.filter((d) => Number.isFinite(d)) : [] };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------

export default function RouteMemory(props: RouteMemoryProps) {
  const preset: PresetName = props.preset && isPreset(props.preset) ? props.preset : 'hills';
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const W = map.terrain.width;
  const H = map.terrain.height;
  const mode: MemoryMode = props.mode ?? 'study';
  const seed = props.seed ?? 1;
  const p100 = props.pacesPer100m ?? 65;
  const factor = props.factor ?? 1;
  const sketchOn: SketchMode = props.sketchOn ?? 'on-map';
  const hiddenByDefault = mode === 'recall' || mode === 'brief';
  const baseLayers = (): Layers => ({ ...(hiddenByDefault ? NO_LAYERS : ALL_LAYERS), ...props.layers });

  const wps = useMemo(() => resolvePts(map, (props.route ?? ANCHOR).points), [map]);
  const follow = useMemo(
    () => wps.slice(1).map((w, i) => {
      const f = (props.route ?? ANCHOR).follow?.[i];
      return f && sharedWays(map, wps[i].at, w.at).includes(f) ? f : null;
    }),
    [map, wps],
  );
  const plan: RoutePlan = useMemo(() => ({ points: wps.map((w) => w.at), follow }), [wps, follow]);
  const rf = useMemo(() => routeFacts(map, plan, factor), [map, plan, factor]);
  const legs = rf.legs;
  const stories = useMemo(() => legs.map((_, i) => legStory(map, plan, i, { pacesPer100m: p100, factor })), [map, plan, p100, factor]);
  const labels = useMemo(() => wps.map((w) => waypointLabel(map, w.at)), [map, wps]);

  const [center, setCenter] = useState<Pt>(props.center ?? [W / 2, H / 2]);
  const [span, setSpan] = useState<number>(props.span ?? W);
  const [sel, setSel] = useState<number | null>(props.leg !== undefined ? props.leg - 1 : mode === 'study' ? 0 : null);
  const [layers, setLayers] = useState<Layers>(baseLayers);
  const [cover, setCover] = useState<boolean>(props.cover ?? false);
  const [opened, setOpened] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [visited, setVisited] = useState<number[]>([]);
  const [live, setLive] = useState('');
  /** true after a learner action, false after a step: only the first may tick a task */
  const byLearner = useRef(false);
  const learner = () => {
    byLearner.current = true;
  };
  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);

  // recall
  const questions = useMemo(() => {
    const all = recallQuestions(map, plan, { seed, kinds: props.kinds, pacesPer100m: p100, factor });
    return props.count ? all.slice(0, props.count) : all;
  }, [map, plan, seed, props.kinds, p100, factor, props.count]);
  const [queue, setQueue] = useState<string[]>(() => questions.map((q) => q.id));
  const [score, setScore] = useState({ correct: 0, wrong: 0 });
  const [feedback, setFeedback] = useState<{ q: RecallQuestion; ok: boolean; diag?: string; given: string } | null>(null);
  const [input, setInput] = useState('');

  // sketch
  const [drawn, setDrawn] = useState<Pt[]>([]);
  const [result, setResult] = useState<SketchScore | null>(null);

  // schedule
  const storeKey = `navlab:memory:${props.id}`;
  const [saved, setSaved] = useState<Saved | null>(null);
  const [today, setToday] = useState<number>(0);
  const [staged, setStaged] = useState<Record<number, boolean>>({});

  // brief
  const [phase, setPhase] = useState<'order' | 'examiner'>('order');
  const pool = useMemo(() => {
    const keys = BRIEFING_ORDER.map((b) => b.key);
    const r = rng(seedOf(`${seed}:brief`));
    let a = keys;
    for (let t = 0; t < 20; t++) {
      a = [...keys];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      if (a.some((k, i) => k !== keys[i])) break;
    }
    return a;
  }, [seed]);
  const [picked, setPicked] = useState<string[]>([]);
  const [orderChecked, setOrderChecked] = useState(false);
  const exam = useMemo(() => [...questions].sort((a, b) => seedOf(`${seed}:exam:${a.id}`) - seedOf(`${seed}:exam:${b.id}`)), [questions, seed]);
  const [examIdx, setExamIdx] = useState(0);
  const [examShown, setExamShown] = useState(false);
  const [known, setKnown] = useState(0);
  const [secs, setSecs] = useState(0);
  const [totalSecs, setTotalSecs] = useState(0);

  const reset = () => {
    const l = baseLayers();
    byLearner.current = false;
    setCenter(props.center ?? [W / 2, H / 2]);
    setSpan(props.span ?? W);
    setSel(props.leg !== undefined ? props.leg - 1 : mode === 'study' ? 0 : null);
    setLayers(l);
    setCover(props.cover ?? false);
    setOpened([]);
    setRevealed(false);
    setVisited([]);
    setQueue(questions.map((q) => q.id));
    setScore({ correct: 0, wrong: 0 });
    setFeedback(null);
    setInput('');
    setDrawn([]);
    setResult(null);
    setStaged({});
    setPicked([]);
    setOrderChecked(false);
    setPhase('order');
    setExamIdx(0);
    setExamShown(false);
    setKnown(0);
    setSecs(0);
    setTotalSecs(0);
    setLive('');
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        byLearner.current = false;
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpan(st.span);
        if (st.leg === null) setSel(null);
        else if (typeof st.leg === 'number') setSel(st.leg - 1);
        if (typeof st.cover === 'boolean') {
          setCover(st.cover);
          setOpened([]);
        }
        if (st.layers && typeof st.layers === 'object') setLayers((l) => ({ ...l, ...(st.layers as Partial<Layers>) }));
        if (typeof st.reveal === 'boolean') setRevealed(st.reveal);
      }),
    [],
  );

  // schedule: load once mounted (storage is not read during the server render)
  useEffect(() => {
    if (mode !== 'schedule') return;
    const t = todayEpochDay();
    setToday(t);
    const s = loadSaved(storeKey, legs.length);
    if (s) setSaved(s);
    else setSaved({ v: 1, studyDay: t, navDay: t + Math.max(1, Math.round(props.navInDays ?? 14)), cards: legs.map(() => ({ box: 1, due: t + 1 })), log: [] });
  }, [mode, storeKey, legs.length]);
  const persist = (s: Saved) => {
    setSaved(s);
    writeItem(storeKey, JSON.stringify(s));
  };

  // examiner timer
  useEffect(() => {
    if (mode !== 'brief' || phase !== 'examiner') return;
    const t = setInterval(() => {
      setSecs((s) => s + 1);
      setTotalSecs((s) => s + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [mode, phase]);

  // ------------------------------------------------------------------------------------------------------------
  // tasks that follow state

  useEffect(() => {
    if (byLearner.current && mode === 'study' && legs.length > 0 && visited.length >= legs.length) done('study-all-legs');
  }, [visited]);

  // ------------------------------------------------------------------------------------------------------------
  // drawing

  const selIdx = sel !== null && sel >= 0 && sel < legs.length ? sel : null;
  const showRoute = mode === 'study' || mode === 'schedule' || revealed || (mode === 'sketch' && result !== null);
  const freePaper = mode === 'sketch' && sketchOn === 'free';
  const viewNow = useRef<View | null>(null);
  const shownLayers: Layers = revealed ? { ...ALL_LAYERS, ...props.layers } : layers;
  const dueLegs = saved ? saved.cards.map((c) => c.due <= today) : [];

  const draw = ({ ctx, view }: FrameInfo) => {
    const free = freePaper;
    const v: View = free ? { ...view, ppm: Math.min(view.w / W, view.h / H), ox: W / 2, oy: H / 2 } : { ...view, ppm: view.w / span, ox: center[0], oy: center[1] };
    viewNow.current = v;
    const S = (p: Pt) => toScreen(v, p[0], p[1]);
    if (free) {
      drawPaper(ctx, v, W, H);
    } else {
      drawMap(ctx, v, map, shownLayers);
    }
    const strokeLeg = (path: readonly Pt[], col: string, width: number, dash?: number[]) => {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      if (dash) ctx.setLineDash(dash);
      strokePath(ctx, scr(v, path));
      ctx.restore();
    };
    const dot = (p: Pt, col: string, i: number, text?: string) => {
      const [x, y] = S(p);
      ctx.save();
      ctx.fillStyle = i === 0 ? col : '#fff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      if (text) label(ctx, text, x + 13, y - 13, { size: 12, weight: 700, color: col });
    };

    // the true route: study, schedule, and after a reveal or a sketch check
    if (showRoute && !free) {
      legs.forEach((l, i) => {
        const isSel = selIdx === i;
        const due = mode === 'schedule' && dueLegs[i];
        const col = mode === 'sketch' ? C_TRUTH : due ? C_DUE : l.follow ? C_TRUTH : C_LEG;
        if (isSel) strokeLeg(l.path, 'rgba(255,255,255,0.85)', 10);
        strokeLeg(l.path, col, isSel ? 4.5 : 3);
        const m = S(pointAtArc(l.path, l.length * 0.5));
        ctx.save();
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
      wps.forEach((w, i) => dot(w.at, mode === 'sketch' ? C_TRUTH : C_LEG, i, labels[i]));
    }
    // study: the checkpoints and the catching feature of the selected leg are part of the card, not the map
    if (mode === 'study' && selIdx !== null) {
      for (const c of stories[selIdx].checkpoints) {
        const cr = legs[selIdx].crossings.find((x) => x.feature === c.feature && Math.abs(x.d - c.d) < 1);
        if (!cr) continue;
        const [x, y] = S(cr.at);
        ctx.save();
        ctx.fillStyle = '#fff7e0';
        ctx.strokeStyle = C_DUE;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.rect(x - 6, y - 6, 12, 12);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // the learner's sketch
    if (mode === 'sketch') {
      if (result && !free) {
        // the truth drawn above; error whiskers from each drawn point to its true point
        drawn.forEach((p, i) => {
          if (i < wps.length) strokeLeg([p, wps[i].at], 'rgba(198,47,107,0.55)', 1.5, [3, 3]);
        });
      }
      if (free && result?.fit) {
        const f = result.fit;
        const back = (p: Pt): Pt => [(p[0] - f.tx) / f.scale, (p[1] - f.ty) / f.scale];
        const t = wps.map((w) => back(w.at));
        strokeLeg(t, C_TRUTH, 2.5, [8, 5]);
        t.forEach((p, i) => dot(p, C_TRUTH, i));
      }
      if (drawn.length > 1) strokeLeg(drawn, C_DRAWN, 3);
      drawn.forEach((p, i) => dot(p, C_DRAWN, i, String(i + 1)));
      if (!result && drawn.length < wps.length) {
        // the crosshair of the keyboard: Enter places the next waypoint here
        const cx = free ? W / 2 : center[0];
        const cy = free ? H / 2 : center[1];
        const [x, y] = S([cx, cy]);
        ctx.save();
        ctx.strokeStyle = 'rgba(28,36,51,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - 9, y);
        ctx.lineTo(x + 9, y);
        ctx.moveTo(x, y - 9);
        ctx.lineTo(x, y + 9);
        ctx.stroke();
        ctx.restore();
      }
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: W, worldHeight: H, animate: false });
  useEffect(invalidate, [map, center, span, sel, layers, revealed, drawn, result, saved, today, showRoute, selIdx, wps, labels]);

  // ------------------------------------------------------------------------------------------------------------
  // pointer: drag pans, a click places a sketch point or picks a leg

  const drag = useRef<{ x: number; y: number; c: Pt; moved: boolean } | null>(null);
  const local = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const clampPt = (p: Pt): Pt => [Math.min(Math.max(p[0], 0), W), Math.min(Math.max(p[1], 0), H)];
  const canPan = !freePaper;
  const onPointerDown = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    drag.current = { x, y, c: center, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const v = viewNow.current;
    if (!d || !v || !canPan) return;
    const [x, y] = local(e);
    if (!d.moved && Math.hypot(x - d.x, y - d.y) < 5) return;
    d.moved = true;
    learner();
    setCenter(clampPt([d.c[0] - (x - d.x) / v.ppm, d.c[1] + (y - d.y) / v.ppm]));
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const v = viewNow.current;
    if (!d || d.moved || !v) return;
    const [x, y] = local(e);
    const p = toWorld(v, x, y) as Pt;
    if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) return;
    if (mode === 'sketch') {
      placePoint(p);
      return;
    }
    if (showRoute) {
      let best = 12;
      let pick: number | null = null;
      legs.forEach((l, i) => {
        const q = projectOnPolyline(l.path, p);
        if (q.d * v.ppm < best) [pick, best] = [i, q.d * v.ppm];
      });
      if (pick !== null) selectLeg(pick);
    }
  };
  const zoom = (f: number) => setSpan((s) => Math.min(W * 1.15, Math.max(600, s * f)));
  const onKeyDown = (e: KeyboardEvent) => {
    const step = span / 10;
    const moves: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key] && canPan) {
      e.preventDefault();
      setCenter((c) => clampPt([c[0] + moves[e.key][0], c[1] + moves[e.key][1]]));
    } else if (e.key === '+' || e.key === '=') zoom(0.8);
    else if (e.key === '-') zoom(1.25);
    else if ((e.key === 'Enter' || e.key === ' ') && mode === 'sketch') {
      e.preventDefault();
      placePoint(freePaper ? [W / 2, H / 2] : center);
    }
  };

  // ------------------------------------------------------------------------------------------------------------
  // actions

  const selectLeg = (i: number) => {
    learner();
    setSel(i);
    setVisited((v) => (v.includes(i) ? v : [...v, i]));
    setOpened([]);
  };
  const toggleCover = () => {
    learner();
    setCover((c) => !c);
    setOpened([]);
  };
  const toggleField = (key: string) => {
    learner();
    setOpened((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key]));
    if (selIdx !== null) setVisited((v) => (v.includes(selIdx) ? v : [...v, selIdx]));
  };

  // recall
  const current: RecallQuestion | null = feedback ? feedback.q : (questions.find((q) => q.id === queue[0]) ?? null);
  const answer = (value: string | number, shown?: string) => {
    if (!current || feedback) return;
    learner();
    const r = checkRecall(current, value);
    const given = shown ?? String(value);
    setFeedback({ q: current, ok: r.ok, diag: r.diagnosisHe, given });
    setLive(r.ok ? 'נכון.' : `לא נכון. ${r.diagnosisHe ?? ''} התשובה: ${current.answerHe}`);
    setQueue((qu) => {
      const rest = qu.slice(1);
      if (r.ok) return rest;
      rest.splice(Math.min(RECALL_RETRY_GAP, rest.length), 0, current.id);
      return rest;
    });
    setScore((s) => {
      const n = r.ok ? { correct: s.correct + 1, wrong: s.wrong } : { correct: s.correct, wrong: s.wrong + 1 };
      if (r.ok && n.correct >= RECALL_GOAL) done('recall-8');
      return n;
    });
  };
  const nextQuestion = () => {
    setFeedback(null);
    setInput('');
    setLive('');
  };

  // sketch
  const placePoint = (p: Pt) => {
    if (result || drawn.length >= wps.length) return;
    learner();
    setDrawn((d) => [...d, clampPt([Math.round(p[0]), Math.round(p[1])])]);
  };
  const checkSketch = () => {
    learner();
    const r = scoreSketch(plan.points, drawn, sketchOn);
    setResult(r);
    if (r.ok) done('sketch-ok');
  };
  const clearSketch = () => {
    learner();
    setDrawn([]);
    setResult(null);
  };

  // schedule
  const rate = (i: number, ok: boolean) => {
    learner();
    setStaged((s) => ({ ...s, [i]: ok }));
  };
  const commitSession = () => {
    if (!saved) return;
    learner();
    const cards = saved.cards.map((c, i) => {
      if (staged[i] === undefined) return c;
      const box = leitnerNext(c.box, staged[i]);
      return { box, due: today + leitnerInterval(box) };
    });
    const all = legs.length > 0 && legs.every((_, i) => staged[i] !== undefined);
    persist({ ...saved, cards, log: saved.log.includes(today) ? saved.log : [...saved.log, today] });
    setStaged({});
    if (all) done('plan-reviews');
  };
  const setNav = (days: number) => {
    if (!saved || !Number.isFinite(days)) return;
    learner();
    persist({ ...saved, navDay: saved.studyDay + Math.min(120, Math.max(1, Math.round(days))) });
  };
  const forget = () => {
    removeItem(storeKey);
    setSaved(null);
    const t = todayEpochDay();
    setToday(t);
    setStaged({});
    setSaved({ v: 1, studyDay: t, navDay: t + Math.max(1, Math.round(props.navInDays ?? 14)), cards: legs.map(() => ({ box: 1, due: t + 1 })), log: [] });
  };

  // brief
  const pick = (k: string) => {
    learner();
    setOrderChecked(false);
    setPicked((p) => (p.includes(k) ? p : [...p, k]));
  };
  const unpick = (k: string) => {
    learner();
    setOrderChecked(false);
    setPicked((p) => p.filter((x) => x !== k));
  };
  const briefCheck = useMemo(() => checkBriefingOrder(picked), [picked]);
  const checkOrder = () => {
    learner();
    setOrderChecked(true);
    if (briefCheck.ok) done('brief-order');
  };
  const examQ = exam[examIdx] ?? null;
  const markExam = (ok: boolean) => {
    learner();
    if (ok) {
      const n = known + 1;
      setKnown(n);
      if (n >= EXAMINER_GOAL) done('examiner-5');
    }
    setExamIdx((i) => i + 1);
    setExamShown(false);
    setSecs(0);
  };

  // ------------------------------------------------------------------------------------------------------------
  // panels

  const legButtons = (
    <div class="group" role="group" aria-label="רגלים">
      {legs.map((_, i) => (
        <button key={i} type="button" class={`toggle ${selIdx === i ? 'on' : ''}`} aria-pressed={selIdx === i} onClick={() => selectLeg(i)}>
          רגל {i + 1}
        </button>
      ))}
    </div>
  );

  const field = (key: string, name: string, value: preact.ComponentChildren) => {
    const hidden = cover && !opened.includes(key);
    return (
      <div class={`mem-field ${hidden ? 'covered' : ''}`} key={key}>
        <dt>{name}</dt>
        <dd>
          {hidden ? (
            <button type="button" class="mem-open" onClick={() => toggleField(key)} aria-label={`הציגו: ${name}`}>
              <span aria-hidden="true">▢ </span>זכרו, ואז לחצו
            </button>
          ) : cover ? (
            <button type="button" class="mem-shown" onClick={() => toggleField(key)} aria-label={`כסו שוב: ${name}`}>
              {value}
            </button>
          ) : (
            value
          )}
        </dd>
      </div>
    );
  };

  const studyPanel = (s: LegStory) => (
    <div class="mem-block">
      <h4>
        רגל {s.index + 1}: יוצאים מ{s.fromLabel} ({bd(s.fromRef)})
      </h4>
      <dl class="mem-card">
        {field('to', 'יעד', <>{s.toLabel} ({bd(s.toRef)})</>)}
        {s.turn && field('turn', 'הפנייה בתחילת הרגל', s.turn.dir === 'straight' ? 'ממשיכים ישר' : <>פונים {TURN_HE[s.turn.dir]}{s.turn.sharp ? ' בחדות' : ''}, כ-{bd(Math.round(s.turn.deg))}°</>)}
        {field(
          'az',
          'אזימוט',
          <>
            מגנטי {bd(deg0(s.magAz))} (רשת {bd(deg0(s.gridAz))}), {s.dirHe}
            {s.followHe ? `, לאורך ${s.followHe}` : ''}
          </>,
        )}
        {field(
          'len',
          'מרחק, צעדים וזמן',
          <>
            {bd(fmtM(s.length))}, כ-{bd(Math.round(s.paces))} צעדים כפולים, כ-{bd(Math.round(s.minutes))} דק׳
          </>,
        )}
        {field('trends', 'מגמות', s.trends.length ? <>{s.trends.map((t, k) => <span class="mem-line" key={k}>{trendPhrase(t, s.dirHe)}</span>)}</> : '—')}
        {field(
          'checks',
          'נקודות אימות',
          s.checkpoints.length ? (
            <>
              {checkpointClusters(s.checkpoints).map((g, k) => (
                <span class="mem-line" key={k}>
                  אחרי כ-{bd(fmtM(g[0].d))}: {g.map((c) => c.nameHe).join(' ו')}
                  {g.length > 1 ? ' באותה נקודה' : g[0].weak ? ' (זווית חדה: לא לסמוך עליו לבד)' : ''}
                </span>
              ))}
            </>
          ) : (
            'אין: סומכים על התבליט ועל הזמן'
          ),
        )}
        {field(
          'beside',
          'לצד הרגל',
          s.beside.length ? <>{s.beside.map((b) => <span class="mem-line" key={b.id}>אחרי כ-{bd(fmtM(b.along))}: {b.label} {SIDE_HE[b.side]}</span>)}</> : '—',
        )}
        {field('catch', 'קו עצירה', s.catching ? <>{s.catching.nameHe}, כ-{bd(fmtM(s.catching.past))} אחרי היעד</> : s.followHe ? 'רגל לאורך דרך: הדרך עצמה מובילה' : 'אין ברור')}
      </dl>
      {field('story', 'הסיפור', storyText(s))}
    </div>
  );

  const recallPanel = (
    <div class="mem-block">
      {!current ? (
        <p class="mem-done">
          סיימתם את הסבב: {bd(score.correct)} תשובות נכונות, {bd(score.wrong)} שגויות (שאלה שגויה חזרה בהמשך הסבב).
        </p>
      ) : (
        <>
          <h4>שאלה על רגל {current.leg + 1}</h4>
          <p class="mem-q" id={`${props.id}-q`}>
            {current.promptHe}
          </p>
          {current.input === 'choice' && (
            <div class="group" role="group" aria-labelledby={`${props.id}-q`}>
              {current.choices!.map((c) => {
                const good = feedback && (c.value === current.answer || current.accept?.includes(c.value));
                const bad = feedback && !feedback.ok && feedback.given === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    class={`toggle mem-choice ${good ? 'ok' : ''} ${bad ? 'bad' : ''}`}
                    disabled={!!feedback}
                    onClick={() => answer(c.value, c.value)}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          )}
          {current.input === 'number' && (
            <form
              class="group"
              onSubmit={(e) => {
                e.preventDefault();
                if (input.trim() !== '' && !feedback) answer(input.trim().replace(',', '.'));
              }}
            >
              <label class="mem-num">
                <span class="sr-only">התשובה</span>
                <input
                  class={`mem-in ${feedback ? (feedback.ok ? 'ok' : 'bad') : ''}`}
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  autoComplete="off"
                  value={input}
                  disabled={!!feedback}
                  aria-labelledby={`${props.id}-q`}
                  onInput={(e) => setInput((e.target as HTMLInputElement).value)}
                />
                <span>{current.unitHe}</span>
              </label>
              <button type="submit" class="toggle on" disabled={!!feedback || input.trim() === ''}>
                בדיקה
              </button>
            </form>
          )}
          {feedback && (
            <div class={`mem-feedback ${feedback.ok ? 'ok' : 'bad'}`} role="status">
              <b>{feedback.ok ? '✓ נכון.' : '✗ לא נכון.'}</b> התשובה: {current.answerHe}.
              {feedback.diag && <> {feedback.diag}</>}
              {!feedback.ok && <> השאלה תחזור בהמשך הסבב.</>}
              <div class="group">
                <button type="button" class="toggle on" onClick={nextQuestion}>
                  {queue.length ? 'הבאה' : 'סיום'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  const placed = drawn.length;
  const nextLabel = placed < wps.length ? labels[placed] : null;
  const sketchPanel = (
    <div class="mem-block">
      <p>
        {result
          ? 'הבדיקה: האיור מראה את הציר האמיתי (ירוק) ואת השרטוט שלכם (ורוד).'
          : nextLabel
            ? `סרטטו מהזיכרון, לפי הסדר. הנקודה הבאה: נקודה ${placed + 1}, ${nextLabel}. ${freePaper ? 'לחצו על הדף' : 'לחצו על המפה'} (או הזיזו את הצלב עם החצים ולחצו Enter).`
            : 'כל הנקודות הונחו. לחצו ״בדיקה״.'}
      </p>
      <div class="group" role="group" aria-label="שרטוט">
        <button type="button" class="toggle on" onClick={checkSketch} disabled={!!result || placed < wps.length}>
          בדיקה
        </button>
        <button type="button" class="toggle" onClick={() => (learner(), setDrawn((d) => d.slice(0, -1)))} disabled={!!result || placed === 0}>
          בטל אחרונה
        </button>
        <button type="button" class="toggle" onClick={clearSketch} disabled={placed === 0 && !result}>
          מחדש
        </button>
      </div>
      {result && sketchReport(result)}
    </div>
  );

  function sketchReport(r: SketchScore) {
    const verdictHe = r.verdict === 'good' ? 'טוב: אפשר ללכת לפי שרטוט כזה.' : r.verdict === 'partial' ? 'חלקי: יש נקודות או רגליים שסטו.' : 'חלש: חזרו לכרטיס הרגליים.';
    return (
      <div class="mem-report">
        <p>
          <span class={`mem-badge ${r.verdict}`}>{verdictHe}</span>
        </p>
        {!r.orderOk && r.swapped && (
          <p class="mem-warn">
            הסדר: נראה שנקודות {bd(r.swapped[0] + 1)} ו-{bd(r.swapped[1] + 1)} התחלפו.
          </p>
        )}
        {r.mode === 'on-map' ? (
          <ul class="mem-list">
            {r.waypoints.map((w) => (
              <li key={w.index} class={w.ok ? 'ok' : 'bad'}>
                <span aria-hidden="true">{w.ok ? '✓' : '✗'}</span> נקודה {w.index + 1}, {labels[w.index]}: סטייה של {bd(Math.round(w.errorM))} מ׳
              </li>
            ))}
          </ul>
        ) : (
          <>
            <ul class="mem-list">
              {r.legs.map((l) => (
                <li key={l.index} class={l.ok ? 'ok' : 'bad'}>
                  <span aria-hidden="true">{l.ok ? '✓' : '✗'}</span> רגל {l.index + 1}: אזימוט סוטה ב-{bd(Math.round(l.azErrDeg))}°, אורך {l.lenErrRel >= 0 ? 'ארוך' : 'קצר'} ב-{bd(Math.round(Math.abs(l.lenErrRel) * 100))}% מהמידה
                </li>
              ))}
              {r.turns.map((t) => (
                <li key={`t${t.index}`} class={t.ok ? 'ok' : 'bad'}>
                  <span aria-hidden="true">{t.ok ? '✓' : '✗'}</span> הפנייה בנקודה {t.index + 1}: {t.ok ? 'כיוון נכון' : `ציירתם ${TURN_HE[t.drawn]}, והיא ${TURN_HE[t.truth]}`}
                </li>
              ))}
            </ul>
            {r.fit && Math.abs(r.fit.rotationDeg) >= 10 && (
              <p class="mem-note">
                הצפון נשאר למעלה בשרטוט נכון. השרטוט שלכם מסובב בערך {bd(Math.round(Math.abs(r.fit.rotationDeg)))}° {r.fit.rotationDeg > 0 ? 'נגד' : 'עם'} כיוון השעון ביחס לציר האמיתי.
              </p>
            )}
            {r.fit?.mirrored && <p class="mem-warn">נראה שהשרטוט הפוך מזרח–מערב: בדקו איפה מזרח.</p>}
          </>
        )}
      </div>
    );
  }

  const nav = saved ? saved.navDay - saved.studyDay : 0;
  const plannedDays = saved ? reviewPlan(0, nav) : [];
  const todayOff = saved ? today - saved.studyDay : 0;
  const loggedOff = saved ? saved.log.map((d) => d - saved.studyDay) : [];
  const nextPlanned = plannedDays.find((d) => d >= todayOff);
  const dueCount = saved ? saved.cards.filter((c) => c.due <= today).length : 0;
  const stagedAll = legs.length > 0 && legs.every((_, i) => staged[i] !== undefined);
  const schedulePanel = !saved ? (
    <p class="mem-note">טוענים את תוכנית החזרה…</p>
  ) : (
    <div class="mem-block">
      <h4>
        מהיום ללימוד (יום {bd(0)}) ועד יום הניווט (יום {bd(nav)})
      </h4>
      <ol class="mem-days" aria-label="ימים">
        {Array.from({ length: nav + 1 }, (_, d) => {
          const kind = d === 0 ? 'study' : d === nav ? 'nav' : plannedDays.includes(d) ? 'plan' : '';
          const did = loggedOff.includes(d);
          const isToday = d === todayOff;
          const name = d === 0 ? 'יום הלימוד' : d === nav ? 'יום הניווט' : plannedDays.includes(d) ? 'חזרה מתוכננת' : 'יום';
          return (
            <li key={d} class={`mem-day ${kind} ${did ? 'did' : ''} ${isToday ? 'today' : ''}`} aria-label={`יום ${d}: ${name}${did ? ', נרשם סבב' : ''}${isToday ? ', היום' : ''}`}>
              <span aria-hidden="true">{d}</span>
            </li>
          );
        })}
      </ol>
      <p class="mem-note">
        חזרות מתוכננות: ימים {bd(plannedDays.join(', ') || '—')}. החזרות מפוזרות לאורך הזמן עד הניווט, והאחרונה ביום שלפניו. היום: יום {bd(Math.max(0, todayOff))}
        {todayOff > nav ? ' (יום הניווט עבר)' : ''}.
      </p>
      <label class="mem-num">
        <span>ימים עד הניווט</span>
        <input
          class="mem-in"
          type="number"
          min={1}
          max={120}
          dir="ltr"
          value={nav}
          onInput={(e) => setNav(Number((e.target as HTMLInputElement).value))}
          aria-label="מספר הימים מיום הלימוד עד יום הניווט"
        />
      </label>
      <div class="mem-table-wrap" tabIndex={0} role="region" aria-label="קופסאות לייטנר לפי רגל">
        <table class="mem-table">
          <thead>
            <tr>
              <th scope="col">רגל</th>
              <th scope="col">קופסה</th>
              <th scope="col">הבאה</th>
              <th scope="col">סבב עכשיו</th>
            </tr>
          </thead>
          <tbody>
            {legs.map((_, i) => {
              const c = saved.cards[i];
              const dueIn = c.due - today;
              return (
                <tr key={i} class={dueIn <= 0 ? 'due' : ''}>
                  <th scope="row">{i + 1}</th>
                  <td>
                    {bd(c.box)} מתוך {bd(LEITNER_BOXES)} (כל {bd(leitnerInterval(c.box))} י׳)
                  </td>
                  <td>{dueIn <= 0 ? 'היום' : `בעוד ${dueIn} י׳`}</td>
                  <td>
                    <div class="group" role="group" aria-label={`רגל ${i + 1}`}>
                      <Toggle label="ידעתי" on={staged[i] === true} onChange={() => rate(i, true)} />
                      <Toggle label="לא ידעתי" on={staged[i] === false} onChange={() => rate(i, false)} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div class="group" role="group" aria-label="סבב חזרה">
        <button type="button" class="toggle on" onClick={commitSession} disabled={Object.keys(staged).length === 0}>
          רשמו סבב
        </button>
        <button type="button" class="toggle" onClick={forget}>
          התחלה מחדש
        </button>
      </div>
      <p class="mem-note">סבב אמיתי: חוזרים על כל רגל בלי המפה (מצב ״זיכרון״ או ״שרטוט״), ורק אחר כך מסמנים ״ידעתי״. שיטת הקופסאות היא נוהג תרגול של הקורס: ״ידעתי״ מעלה רגל קופסה אחת, ״לא ידעתי״ מחזיר אותה לקופסה 1.{stagedAll ? ' כל הרגליים סומנו.' : ''}</p>
    </div>
  );

  const briefPanel = (
    <div class="mem-block">
      <div class="group" role="group" aria-label="שלב">
        <Toggle label="סדר התדריך" on={phase === 'order'} onChange={() => setPhase('order')} />
        <Toggle label="הבוחן" on={phase === 'examiner'} onChange={() => (learner(), setPhase('examiner'))} />
      </div>
      {phase === 'order' ? (
        <>
          <p>לחצו על מקטעי התדריך לפי הסדר שבו אומרים אותם: קודם הכללי, אחר כך מה אומרים על כל רגל, ובסוף הבטיחות. אפשר להחזיר מקטע שנבחר בלחיצה עליו.</p>
          <div class="group" role="group" aria-label="מקטעים לבחירה">
            {pool
              .filter((k) => !picked.includes(k))
              .map((k) => {
                const b = BRIEFING_ORDER.find((x) => x.key === k)!;
                return (
                  <button key={k} type="button" class="toggle" onClick={() => pick(k)}>
                    {b.labelHe}
                  </button>
                );
              })}
          </div>
          <ol class="mem-picked" aria-label="הסדר שבחרתם">
            {picked.map((k, i) => {
              const b = BRIEFING_ORDER.find((x) => x.key === k)!;
              const bad = orderChecked && (briefCheck.misplaced.includes(k) || briefCheck.duplicates.includes(k));
              return (
                <li key={k} class={bad ? 'bad' : orderChecked ? 'ok' : ''}>
                  <button type="button" class="mem-pickedbtn" onClick={() => unpick(k)} aria-label={`${b.labelHe}, מקום ${i + 1}. לחצו להחזרה`}>
                    {b.labelHe}
                  </button>
                </li>
              );
            })}
          </ol>
          <div class="group">
            <button type="button" class="toggle on" onClick={checkOrder} disabled={picked.length === 0}>
              בדיקה
            </button>
            <button type="button" class="toggle" onClick={() => (learner(), setPicked([]), setOrderChecked(false))} disabled={picked.length === 0}>
              נקה
            </button>
          </div>
          {orderChecked && (
            <div class={`mem-feedback ${briefCheck.ok ? 'ok' : 'bad'}`} role="status">
              {briefCheck.ok ? (
                <b>✓ הסדר נכון: כללי, לכל רגל, בטיחות.</b>
              ) : (
                <>
                  <b>✗ הסדר עדיין לא נכון.</b>
                  {briefCheck.misplaced.length > 0 && <> לא במקום: {briefCheck.misplaced.map((k) => BRIEFING_ORDER.find((x) => x.key === k)!.labelHe).join(', ')}.</>}
                  {briefCheck.missing.length > 0 && <> חסרים: {briefCheck.missing.map((k) => BRIEFING_ORDER.find((x) => x.key === k)!.labelHe).join(', ')}.</>}
                </>
              )}
            </div>
          )}
          {orderChecked && briefCheck.ok && (
            <div class="mem-script">
              <h4>תדריך לדוגמה על הציר הזה</h4>
              {briefingScript(map, plan, { pacesPer100m: p100, factor, startTime: props.startTime, goal: props.goal, safety: props.safety }).map((b) => (
                <div key={b.key} class="mem-script-sec">
                  <b>
                    {BRIEFING_GROUP_HE[b.group]} · {b.labelHe}
                  </b>
                  {b.lines.map((l, k) => (
                    <span class="mem-line" key={k}>
                      {l}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {!examQ ? (
            <p class="mem-done">
              הבוחן סיים: ידעתם {bd(known)} מתוך {bd(exam.length)} שאלות, בזמן כולל {bd(`${Math.floor(totalSecs / 60)}:${String(totalSecs % 60).padStart(2, '0')}`)}.
            </p>
          ) : (
            <>
              <p class="mem-note">
                הבוחן שואל בעל פה, בלי מפה. ענו בקול, הציגו את התשובה, וסמנו אם ידעתם. שאלה {bd(examIdx + 1)} מתוך {bd(exam.length)}.
              </p>
              <p class="mem-q">{examQ.promptHe}</p>
              <p class="mem-timer" aria-hidden="true">
                זמן לשאלה: {bd(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`)}
              </p>
              {!examShown ? (
                <div class="group">
                  <button type="button" class="toggle on" onClick={() => (learner(), setExamShown(true))}>
                    הציגו תשובה
                  </button>
                </div>
              ) : (
                <div class="mem-feedback" role="status">
                  <b>התשובה:</b> {examQ.answerHe}
                  <div class="group" role="group" aria-label="ידעתם?">
                    <button type="button" class="toggle on" onClick={() => markExam(true)}>
                      ידעתי
                    </button>
                    <button type="button" class="toggle" onClick={() => markExam(false)}>
                      לא ידעתי
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );

  const selStory = selIdx !== null ? stories[selIdx] : null;
  const controls = (
    <div class="mem-panel">
      <div class="group" role="group" aria-label="תצוגה">
        {mode === 'study' && (
          <Toggle label="כיסוי" on={cover} onChange={toggleCover} />
        )}
        {(mode === 'recall' || mode === 'brief' || mode === 'sketch') && !freePaper && (
          <Toggle label="הצגת המפה והציר" on={revealed} onChange={(v) => (learner(), setRevealed(v))} />
        )}
        {!freePaper && (
          <>
            <button type="button" class="toggle" onClick={() => zoom(0.8)} aria-label="התקרבות">
              +
            </button>
            <button type="button" class="toggle" onClick={() => zoom(1.25)} aria-label="התרחקות">
              −
            </button>
          </>
        )}
      </div>
      {(mode === 'study' || mode === 'schedule') && legButtons}
      {mode === 'study' && (selStory ? studyPanel(selStory) : <p class="mem-note">בחרו רגל כדי לראות את הכרטיס שלה.</p>)}
      {mode === 'recall' && recallPanel}
      {mode === 'sketch' && sketchPanel}
      {mode === 'schedule' && schedulePanel}
      {mode === 'brief' && briefPanel}
    </div>
  );

  const readout = (
    <>
      {mode === 'study' && (
        <p>
          <span>רגליים שפתחתם: </span>
          <b data-readout="visited" data-count={visited.length} data-legs={legs.length}>
            {bd(visited.length)} מתוך {bd(legs.length)}
          </b>
          <span> · אורך הציר: {fmtKm(rf.length)}, עלייה {Math.round(rf.climb)} מ׳, כ-{Math.round(rf.minutes)} דק׳.</span>
        </p>
      )}
      {mode === 'recall' && (
        <p>
          <span>ניקוד: </span>
          <b data-readout="score" data-correct={score.correct} data-answered={score.correct + score.wrong} data-remaining={queue.length}>
            {bd(score.correct)} נכונות מתוך {bd(score.correct + score.wrong)} תשובות
          </b>
          <span> · נותרו {bd(queue.length)} שאלות</span>
        </p>
      )}
      {mode === 'sketch' && (
        <p>
          <span>שגיאת השרטוט: </span>
          <b
            data-readout="sketch-error"
            data-mean-m={result && Number.isFinite(result.meanErrorM) ? Math.round(result.meanErrorM) : ''}
            data-max-m={result && Number.isFinite(result.maxErrorM) ? Math.round(result.maxErrorM) : ''}
            data-mean-deg={result && Number.isFinite(result.meanAzErrDeg) ? Math.round(result.meanAzErrDeg) : ''}
            data-verdict={result?.verdict ?? ''}
          >
            {!result
              ? `הונחו ${placed} מתוך ${wps.length} נקודות`
              : result.countMismatch
                ? 'חסרות נקודות'
                : result.mode === 'on-map'
                  ? `ממוצע ${Math.round(result.meanErrorM)} מ׳, מקסימום ${Math.round(result.maxErrorM)} מ׳`
                  : `סטיית אזימוט ממוצעת ${Math.round(result.meanAzErrDeg)}°`}
          </b>
        </p>
      )}
      {mode === 'schedule' && saved && (
        <p>
          <span>רגליים לחזרה היום: </span>
          <b data-readout="due" data-count={dueCount} data-today={Math.max(0, todayOff)} data-next={nextPlanned ?? ''}>
            {bd(dueCount)} מתוך {bd(legs.length)}
          </b>
          <span> · חזרה מתוכננת הבאה: {nextPlanned === undefined ? '—' : `יום ${nextPlanned}`}</span>
        </p>
      )}
      {mode === 'brief' && (
        <p>
          <span>סדר התדריך: </span>
          <b data-readout="brief-order" data-picked={picked.length} data-ok={orderChecked && briefCheck.ok ? 'true' : 'false'}>
            {bd(picked.length)} מתוך {bd(BRIEFING_ORDER.length)}
          </b>
          <span> · הבוחן: </span>
          <b data-readout="examiner" data-known={known} data-asked={examIdx} data-seconds={totalSecs}>
            ידעתם {bd(known)} מתוך {bd(examIdx)}
          </b>
        </p>
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const alt =
    props.alt ??
    (revealed || mode === 'study' || mode === 'schedule'
      ? `מפה טופוגרפית מחוללת עם ציר: ${labels.join(' ← ')}.`
      : mode === 'sketch' && freePaper
        ? 'דף משבצות ריק לשרטוט הציר מהזיכרון. לחצו כדי להניח נקודות לפי הסדר.'
        : 'המפה מכוסה: התרגיל הוא להיזכר בציר בלי לראות אותו.');
  const liveText = live || (legs.length ? `ציר של ${legs.length} רגליים, אורך ${fmtKm(rf.length)}.` : 'אין ציר.');

  return (
    <div class="memory-sim">
      <SimShell
        fig={props.id}
        label={alt}
        canvasRef={canvasRef}
        aspect={W / H}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={liveText}
        onReset={reset}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor={mode === 'sketch' ? 'crosshair' : 'grab'}
      />
    </div>
  );
}

/** Blank squared paper for a sketch without a map: squares of 500 m of the sheet, a north arrow, nothing else. */
function drawPaper(ctx: CanvasRenderingContext2D, v: View, W: number, H: number) {
  const [x0, y0] = toScreen(v, 0, H);
  const [x1, y1] = toScreen(v, W, 0);
  ctx.save();
  ctx.fillStyle = '#fbfaf3';
  ctx.fillRect(0, 0, v.w, v.h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.strokeStyle = 'rgba(42, 79, 122, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W + 1; x += 500) {
    const [sx] = toScreen(v, x, 0);
    ctx.moveTo(sx, y0);
    ctx.lineTo(sx, y1);
  }
  for (let y = 0; y <= H + 1; y += 500) {
    const [, sy] = toScreen(v, 0, y);
    ctx.moveTo(x0, sy);
    ctx.lineTo(x1, sy);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(42, 79, 122, 0.6)';
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  // north arrow
  const ax = x0 + 22;
  const ay = y0 + 44;
  ctx.strokeStyle = '#1d1d1d';
  ctx.fillStyle = '#1d1d1d';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax, ay - 22);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ax, ay - 28);
  ctx.lineTo(ax - 5, ay - 18);
  ctx.lineTo(ax + 5, ay - 18);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  label(ctx, 'N', ax, ay + 8, { size: 12, weight: 700, color: '#1d1d1d' });
}

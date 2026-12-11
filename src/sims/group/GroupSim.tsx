/**
 * GroupSim: lesson 10.4, leading a group. The map, zoomed on a path, with a column of walkers as numbered dots (the leader
 * a diamond, the sweep a square), a time slider, the toggles of the model (the leader's pace, a sweep, waiting at
 * junctions), a head-count button, and, in the straggler scene, the place where one walker was last seen and a panel
 * where the reader orders the steps for a missing participant.
 *
 * THE GROUP IS A COURSE MODEL (src/terrain/group.ts; the numbers of the lesson come from scripts/group-facts.ts): it
 * illustrates a mechanism, it is not a procedure and not a measurement. "The pace of the slowest" is the course's
 * illustration, NOT an Israeli rule: the Israeli text says the leader sets the pace and is not overtaken (facts 10.4).
 * THERE IS NO PROCEDURE TEXT IN THIS FILE: the steps for a missing participant are passed by the lesson as `steps`.
 *
 * Use:   <Spread fig="fig-10-4a" … figure={GroupSim} figureProps={{ route: { points: ['village-1', 'trig'], follow: ['path-1'] }, scene: 'straggler', steps: [...], tasks: ['count-found', 'procedure-order'] }}>
 *        <Step fig="fig-10-4a" set={{ t: 40, pace: 'own' }}>
 * The canvas is LTR; Hebrew text stays outside it.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional except `id`)
 *   preset      map preset (src/terrain/presets.ts). Default 'hills'.
 *   route       { points: (Pt | landmark id)[], follow?: (way id | null)[] }: the path the column walks (a route's path).
 *               Default: the longest footpath of the map.
 *   scene       'free' | 'straggler'. 'straggler': one slow walker (`slow`), the toggles start off, and, once a head count
 *               shows someone missing (or `reveal`), the place and minute where they left the route and where they were
 *               last seen are drawn. Default 'free'.
 *   walkers     number of walkers in the group (the leader included). A sweep is one more person behind them. Default 8.
 *   seed        seed of the walkers' speeds. Default 1.
 *   speeds      each walker's fraction of Naismith's pace, instead of the seeded draw (one per walker).
 *   slow        { index?, frac? }: one slow walker. Default in the straggler scene: the last walker, half of Naismith's pace.
 *   pace        'own' | 'slowest': the leader's pace at the start. Default 'own'.
 *   sweep, waitAtJunctions   the toggles at the start. Default false.
 *   countEveryMin  head counts every this many minutes (the model counts without simulating the halt). Default 60.
 *   steps       the lesson's steps for a missing participant, in the lesson's order (strings). The figure shuffles them
 *               for the reader, records the reader's order and shows the lesson's after a check. No default: without it
 *               the panel is not shown.
 *   reveal      draw the lost walker's junction and last-seen place from the start. Default false.
 *   tasks       task ids (below)
 *   alt         accessible description
 *
 * STEP-SETTABLE KEYS: t (minutes), pace, sweep, waitAtJunctions, reveal, showCount (take a head count at t). A step never
 * ticks a task.
 *
 * READOUTS carry data-readout = "clock" (data-minutes), "column" (data-metres, data-max-gap), "walkers" (data-on-route),
 * "at-risk" (data-count, data-first-walker,
 * data-first-t), "count" (data-present, data-expected, data-missing), "stray" (data-walker, data-t, data-s,
 * data-last-seen-t, data-reveal-t), "order" (data-state: unchecked | wrong | right).
 *
 * TASKS (ticked only by the learner's own moves)
 *   no-gaps          after changing a toggle, a walk to its end in which no walker was at risk
 *   count-found      a head count that shows the missing walker
 *   procedure-order  the reader's order of the lesson's steps matches the lesson's
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { motionAllowed } from '~/progress/settings';
import { toScreen, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, WideSlider, type TaskDef } from '~/sims/core/SimShell';
import { buildMap, type GeneratedMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { dist, pathLength, type Pt } from '~/terrain/geo';
import { landmarkById } from '~/terrain/orientation';
import { routeFacts } from '~/terrain/route';
import { rng, seedOf } from '~/terrain/noise';
import { ALL_LAYERS, drawMap, type Layers } from '~/sims/map/draw';
import {
  CONTACT_M,
  DEFAULT_WALKERS,
  columnLength,
  frameAt,
  gaps,
  headCount,
  inContact,
  simulateGroup,
  type GroupOpts,
  type HeadCount,
  type LeaderPace,
} from '~/terrain/group';

export type GroupScene = 'free' | 'straggler';

export interface GroupSimProps {
  id: string;
  preset?: PresetName;
  route?: { points: (Pt | string)[]; follow?: (string | null)[] };
  scene?: GroupScene;
  walkers?: number;
  seed?: number | string;
  speeds?: number[];
  slow?: { index?: number; frac?: number };
  pace?: LeaderPace;
  sweep?: boolean;
  waitAtJunctions?: boolean;
  countEveryMin?: number;
  steps?: string[];
  reveal?: boolean;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'no-gaps': 'שנו הגדרה אחת או יותר, והריצו את ההליכה עד סופה בלי שאף משתתף יישאר בלי קשר עין בצומת.',
  'count-found': 'בצעו ספירה ברגע שבו היא מגלה שחסר משתתף.',
  'procedure-order': 'סדרו את הצעדים למקרה של משתתף חסר, כך שיתאימו לסדר שבשיעור.',
};

/** Playing the walk: ticks over the whole run, and their period, ms. */
const PLAY_TICKS = 160;
const PLAY_MS = 50;
/** Dots closer than this on screen are not numbered, px. */
const LABEL_MIN_PX = 15;

const r0 = (x: number) => Math.round(x);
const fmtM = (m: number) => (m >= 1000 ? `${(Math.round(m / 10) / 100).toLocaleString('he-IL')} ק״מ` : `${r0(m)} מ׳`);

const resolve = (m: GeneratedMap, p: Pt | string): Pt =>
  typeof p === 'string' ? (landmarkById(m, p)?.at ?? [m.terrain.width / 2, m.terrain.height / 2]) : p;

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

/** The lesson's steps in a seeded order that is not the lesson's own. */
function shuffled(n: number, seed: string): number[] {
  const r = rng(seedOf(seed));
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  if (n > 1 && idx.every((v, i) => v === i)) idx.push(idx.shift()!);
  return idx;
}

export default function GroupSim(props: GroupSimProps) {
  const [preset] = useState<PresetName>(props.preset && isPreset(props.preset) ? props.preset : 'hills');
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const scene: GroupScene = props.scene ?? 'free';
  const n = props.walkers ?? DEFAULT_WALKERS;

  const path: Pt[] = useMemo(() => {
    if (props.route) {
      const pts = props.route.points.map((p) => resolve(map, p));
      return routeFacts(map, { points: pts, follow: props.route.follow }).legs.flatMap((l, i) => (i ? l.path.slice(1) : l.path));
    }
    const foot = map.features.ways.filter((w) => w.kind === 'path').sort((a, b) => pathLength(b.points) - pathLength(a.points))[0];
    return foot ? [...foot.points] : [[0, 0], [map.terrain.width, map.terrain.height]];
  }, [map]);

  const [pace, setPace] = useState<LeaderPace>(props.pace ?? 'own');
  const [sweep, setSweep] = useState(props.sweep ?? false);
  const [wait, setWait] = useState(props.waitAtJunctions ?? false);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState<HeadCount | null>(null);
  const [reveal, setReveal] = useState(props.reveal ?? false);
  const toggled = useRef(false);

  const opts: GroupOpts = useMemo(
    () => ({
      walkers: n,
      seed: props.seed,
      speeds: props.speeds,
      pace,
      sweep,
      waitAtJunctions: wait,
      countEveryMin: props.countEveryMin,
      slow: props.slow ?? (scene === 'straggler' ? {} : undefined),
    }),
    [n, pace, sweep, wait],
  );
  const run = useMemo(() => simulateGroup(map, path, opts), [map, path, opts]);
  const endT = run.frames[run.frames.length - 1].t;
  const tt = Math.min(t, endT);
  const frame = frameAt(run, tt);
  // walkers of the group on the route (a sweep, an extra person behind the group, is not counted)
  const on = frame.strayed.slice(0, n).map((s, i) => (s ? -1 : i)).filter((i) => i >= 0);

  const steps = props.steps;
  const [order, setOrder] = useState<number[]>(() => (steps ? shuffled(steps.length, `${props.id}:order`) : []));
  const [orderState, setOrderState] = useState<'unchecked' | 'wrong' | 'right'>('unchecked');

  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);

  const reset = () => {
    setPace(props.pace ?? 'own');
    setSweep(props.sweep ?? false);
    setWait(props.waitAtJunctions ?? false);
    setT(0);
    setPlaying(false);
    setCount(null);
    setReveal(props.reveal ?? false);
    toggled.current = false;
    setOrder(steps ? shuffled(steps.length, `${props.id}:order`) : []);
    setOrderState('unchecked');
  };

  const [stepCount, setStepCount] = useState<number | null>(null);
  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (st.pace === 'own' || st.pace === 'slowest') setPace(st.pace);
        if (typeof st.sweep === 'boolean') setSweep(st.sweep);
        if (typeof st.waitAtJunctions === 'boolean') setWait(st.waitAtJunctions);
        if (typeof st.reveal === 'boolean') setReveal(st.reveal);
        if (typeof st.t === 'number') {
          setT(Math.max(0, st.t));
          setPlaying(false);
        }
        setStepCount(st.showCount === true && typeof st.t === 'number' ? st.t : null);
        setCount(null);
      }),
    [],
  );
  // a step that asks for a head count shows it at its time, for the run its toggles give
  useEffect(() => {
    if (stepCount !== null) setCount(headCount(run, Math.min(stepCount, endT)));
  }, [stepCount, run]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setT((cur) => {
        const nxt = cur + endT / PLAY_TICKS;
        if (nxt >= endT) {
          setPlaying(false);
          return endT;
        }
        return nxt;
      });
    }, PLAY_MS);
    return () => clearInterval(id);
  }, [playing, endT]);

  // ------------------------------------------------------------------------------------------------------------
  // the reader's moves

  const checkNoGaps = (r = run, time = tt) => {
    if (toggled.current && r.atRisk.length === 0 && r.finishedAt !== null && time >= r.finishedAt - 0.05) done('no-gaps');
  };
  const changeToggle = () => {
    toggled.current = true;
    setStepCount(null);
    setCount(null);
  };
  const doCount = () => {
    const c = headCount(run, tt);
    setCount(c);
    if (c.missing.length > 0) done('count-found');
  };
  const setTime = (v: number) => {
    setPlaying(false);
    setCount(null);
    setT(v);
    checkNoGaps(run, v);
  };
  const play = () => {
    if (!motionAllowed()) {
      setT(endT);
      checkNoGaps(run, endT);
      return;
    }
    if (tt >= endT) setT(0);
    setPlaying((p) => !p);
  };
  // reaching the end by playing counts as walking the run to its end
  useEffect(() => {
    if (!playing && tt >= endT - 1e-6 && t > 0) checkNoGaps(run, endT);
  }, [playing]);

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    setOrderState('unchecked');
  };
  const checkOrder = () => {
    const ok = order.every((v, i) => v === i);
    setOrderState(ok ? 'right' : 'wrong');
    if (ok) done('procedure-order');
  };

  // ------------------------------------------------------------------------------------------------------------
  // drawing

  const viewBox = useMemo(() => {
    const xs = path.map((p) => p[0]);
    const ys = path.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const pad = Math.max(300, 0.12 * Math.max(x1 - x0, y1 - y0));
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, bw: x1 - x0 + 2 * pad, bh: y1 - y0 + 2 * pad };
  }, [path]);

  const shown = reveal || (count !== null && count.missing.length > 0);
  const stray = run.stray;

  const draw = ({ ctx, view: cv }: FrameInfo) => {
    const ppm = Math.min(cv.w / viewBox.bw, cv.h / viewBox.bh);
    const v: View = { w: cv.w, h: cv.h, dpr: cv.dpr, ppm, ox: viewBox.cx, oy: viewBox.cy };
    ctx.drawImage(mapImage(map, v), 0, 0, cv.w, cv.h);
    const S = (p: Pt) => toScreen(v, p[0], p[1]);

    // the path
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(122, 46, 142, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    path.forEach((p, i) => {
      const [x, y] = S(p);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();

    // junctions
    run.junctions.forEach((j, k) => {
      const [x, y] = S(j.at);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#7a2e8e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7a2e8e';
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(k + 1), x, y + 0.5);
    });

    // where it went wrong (revealed): the wrong branch from the junction, the junction, the last place seen
    if (shown && stray) {
      const J = run.junctions[stray.junction];
      ctx.strokeStyle = 'rgba(198, 47, 107, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      J.wrong.forEach((p, i) => {
        const [x, y] = S(p);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      const [sx, sy] = S(stray.lastSeen.at);
      ctx.strokeStyle = '#c62f6b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx - 7, sy - 7);
      ctx.lineTo(sx + 7, sy + 7);
      ctx.moveTo(sx + 7, sy - 7);
      ctx.lineTo(sx - 7, sy + 7);
      ctx.stroke();
    }

    // contact between neighbours on the route: a green line, or a dashed red one when they cannot see each other
    const onNow = frame.strayed.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0);
    for (let k = 1; k < onNow.length; k++) {
      const a = frame.at[onNow[k - 1]];
      const b = frame.at[onNow[k]];
      if (dist(a, b) < 12) continue;
      const seen = inContact(map, a, b);
      const [ax, ay] = S(a);
      const [bx, by] = S(b);
      ctx.strokeStyle = seen ? 'rgba(25, 135, 84, 0.9)' : 'rgba(198, 47, 107, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash(seen ? [] : [3, 4]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // the walkers
    const pts = frame.at.map((p) => S(p));
    for (let i = run.walkers.length - 1; i >= 0; i--) {
      const [x, y] = pts[i];
      const role = run.walkers[i].role;
      const lost = frame.strayed[i];
      ctx.fillStyle = lost ? '#c62f6b' : role === 'leader' ? '#1d4ed8' : role === 'sweep' ? '#146c43' : '#374151';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (role === 'leader') {
        ctx.moveTo(x, y - 8);
        ctx.lineTo(x + 8, y);
        ctx.lineTo(x, y + 8);
        ctx.lineTo(x - 8, y);
        ctx.closePath();
      } else if (role === 'sweep') {
        ctx.rect(x - 6.5, y - 6.5, 13, 13);
      } else {
        ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      // number it unless a neighbour on screen is too close
      const crowded = pts.some(([ox, oy], j) => j !== i && j < i && Math.hypot(ox - x, oy - y) < LABEL_MIN_PX);
      if (!crowded) {
        ctx.fillStyle = '#fff';
        ctx.font = '600 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x, y + 0.5);
      }
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [map, run, tt, shown, viewBox]);

  // ------------------------------------------------------------------------------------------------------------
  // readout and controls

  const col = columnLength(frame);
  const gp = gaps(frame);
  const maxGap = gp.length ? Math.max(...gp) : 0;
  const first = run.atRisk[0];
  const relevantRisk = run.atRisk.filter((a) => a.t <= tt + 1e-9);

  const readout = (
    <div class="group-panel">
      <p class="group-note">
        הקבוצה כאן היא <b>מודל של הקורס להמחשה</b>, לא נוהל ולא מדידה של קבוצות אמיתיות. ״קצב האיטי ביותר״ הוא המחשה של הקורס, לא כלל ישראלי.
      </p>
      <p>
        <span>זמן: </span>
        <b data-readout="clock" data-minutes={Math.round(tt * 10) / 10}>
          {r0(tt)} דק׳ מהיציאה
        </b>
        <span> · אורך הטור: </span>
        <b data-readout="column" data-metres={r0(col)} data-max-gap={r0(maxGap)}>
          {fmtM(col)}
        </b>
        <span> · הפער הגדול: {fmtM(maxGap)}</span>
        <span> · על המסלול: </span>
        <b data-readout="walkers" data-on-route={on.length}>
          {on.length} מתוך {n}
        </b>
      </p>
      <p>
        <span>מרחק קשר עין: {CONTACT_M} מ׳ בקו ראייה פתוח (ערך של המודל). קו ירוק: רואים זה את זה; קו אדום מקווקו: לא.</span>
      </p>
      <p>
        <b data-readout="at-risk" data-count={run.atRisk.length} data-first-walker={first ? first.walker + 1 : ''} data-first-t={first ? Math.round(first.t * 10) / 10 : ''}>
          {run.atRisk.length === 0
            ? 'בהליכה הזאת אין משתתף שמגיע לצומת בלי אף אחד בטווח ראייה.'
            : `בהליכה הזאת ${run.atRisk.length} משתתפים מגיעים לצומת בלי אף אחד לפניהם בטווח ראייה (הראשון: משתתף ${first.walker + 1}, אחרי ${r0(first.t)} דק׳).`}
        </b>
        {relevantRisk.length > 0 && <span> עד כה: {relevantRisk.length}.</span>}
      </p>
      {count && (
        <p>
          <span>ספירה ב-{r0(count.t)} דק׳: </span>
          <b data-readout="count" data-present={count.present} data-expected={count.expected} data-missing={count.missing.map((i) => i + 1).join(',')}>
            נספרו {count.present} מתוך {count.expected}
            {count.missing.length > 0 ? `; חסר: ${count.missing.map((i) => i + 1).join(', ')}` : '; כולם כאן'}
          </b>
        </p>
      )}
      {shown && stray && (
        <p class="group-msg">
          <b
            data-readout="stray"
            data-walker={stray.walker + 1}
            data-t={Math.round(stray.t * 10) / 10}
            data-s={r0(stray.s)}
            data-last-seen-t={Math.round(stray.lastSeen.t * 10) / 10}
            data-reveal-t={stray.revealed ? Math.round(stray.revealed.t * 10) / 10 : ''}
          >
            משתתף {stray.walker + 1} עזב את המסלול בצומת {stray.junction + 1}, אחרי {r0(stray.t)} דק׳. ראו אותו לאחרונה אחרי {r0(stray.lastSeen.t)} דק׳, בנקודה המסומנת ב-✕
            {stray.revealed
              ? `. הספירה הבאה (${r0(stray.revealed.t)} דק׳) גילתה שחסר: ${r0(stray.revealed.minutesAfter)} דק׳ אחרי שעזב, כשהיה כ-${fmtM(stray.revealed.metresFromJunction)} מהצומת על הענף.`
              : '. לא הייתה ספירה לפני סוף ההליכה.'}
          </b>
        </p>
      )}
      <p class="group-legend">
        ◆ המוביל · ■ המאסף · ● משתתף · ✕ המקום שבו ראו אותו לאחרונה · מספרים: המשתתפים לפי הסדר בטור
      </p>
    </div>
  );

  const tasks: TaskDef[] | undefined = props.tasks?.map((id) => ({ id, label: TASKS[id] ?? id }));

  const controls = (
    <div class="group-panel">
      <WideSlider label="זמן מהיציאה" value={Math.round(tt)} min={0} max={Math.ceil(endT)} step={1} format={(v) => `${v} דק׳`} onChange={setTime} />
      <div class="group" role="group" aria-label="הליכה וספירה">
        <button type="button" class="toggle" onClick={play}>
          {playing ? 'עצירה' : tt >= endT ? 'מההתחלה' : 'הליכה'}
        </button>
        <button type="button" class="toggle" onClick={doCount}>
          ספירה
        </button>
        <Toggle label="הצגת מה קרה" on={reveal} onChange={setReveal} />
      </div>
      <div class="group" role="group" aria-label="הגדרות הטור">
        <Toggle
          label="המוביל בקצב שלו"
          on={pace === 'own'}
          onChange={() => {
            changeToggle();
            setPace('own');
          }}
        />
        <Toggle
          label="קצב האיטי ביותר (המחשה של הקורס)"
          on={pace === 'slowest'}
          onChange={() => {
            changeToggle();
            setPace('slowest');
          }}
        />
        <Toggle
          label="מאסף בסוף הטור"
          on={sweep}
          onChange={(v) => {
            changeToggle();
            setSweep(v);
          }}
        />
        <Toggle
          label="המתנה בצמתים"
          on={wait}
          onChange={(v) => {
            changeToggle();
            setWait(v);
          }}
        />
      </div>
      {steps && (
        <div class="group-steps">
          <p class="group-steps-title">משתתף חסר: סדרו את הצעדים (↑ ↓)</p>
          <ol>
            {order.map((si, i) => (
              <li key={si}>
                <span class="group-step-text">{steps[si]}</span>
                <span class="group-step-btns">
                  <button type="button" class="toggle" aria-label="למעלה" disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" class="toggle" aria-label="למטה" disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <div class="group">
            <button type="button" class="toggle" onClick={checkOrder}>
              בדיקה
            </button>
            <b data-readout="order" data-state={orderState}>
              {orderState === 'unchecked' ? '' : orderState === 'right' ? 'הסדר שלכם זהה לסדר שבשיעור.' : 'הסדר שלכם שונה מהסדר שבשיעור. הסדר שבשיעור:'}
            </b>
          </div>
          {orderState === 'wrong' && (
            <ol class="group-lesson-order">
              {steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );

  const live = `${on.length} מתוך ${n} משתתפים על המסלול, אחרי ${r0(tt)} דקות. אורך הטור ${fmtM(col)}.${count ? ` ספירה: ${count.present} מתוך ${count.expected}.` : ''}`;

  return (
    <div class="group-sim compass-sim">
      <SimShell
        fig={props.id}
        label={props.alt ?? 'מפה של השטח ובה טור של משתתפים הולכים לאורך מסלול, עם צמתים ועם קווי קשר עין בין השכנים'}
        canvasRef={canvasRef}
        aspect={1.15}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
      />
    </div>
  );
}

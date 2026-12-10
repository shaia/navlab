/**
 * ProfileSim: interactive topographic cross-section (חתך טופוגרפי) and line-of-sight (קו ראייה) simulator.
 * Top panel: 2D topographic map with draggable endpoints א (observer) and ב (target), plus dead-ground overlay
 * painted directly onto the line א → ב. Bottom panel: live elevation profile with 10 m / 100 m horizontal grid,
 * optional vertical contour-crossing construction lines, straight sightline ray, obstruction marker, and red
 * dead-ground shading.
 *
 * PROPS
 *   id             figure id (from Spread)
 *   preset         map preset ('ridges' | 'hills' | 'desert' | 'hills2')
 *   landform       optional synthetic landform ('convex' | 'concave' | 'uniform' | 'ridge-saddle' | 'cliff' | …)
 *   landforms      optional switcher chips for synthetic landforms
 *   center         map view centre [x, y] (metres)
 *   span           map view width (metres)
 *   a              initial observer point [x, y]
 *   b              initial target point [x, y]
 *   layers         partial Layers override
 *   showLos        show straight sightline A → B and visibility verdict. Default true.
 *   showDead       shade dead-ground segments hidden from A (both on profile and map). Default false.
 *   showCrossings  draw contour-crossing ticks and construction drop-lines on the profile. Default false.
 *   showSlope      show slope % / degrees / curvature shape in readout. Default false.
 *   eyeHeight      observer eye height above ground at A, metres. Default 0.
 *   tasks          task ids: 'drag-profile' | 'find-clear-los' | 'compare-slopes'
 *   alt            accessible description
 *
 * STEP-SETTABLE KEYS: preset, landform, center, span, a, b, layers, showLos, showDead, showCrossings, showSlope, eyeHeight.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { toScreen, toWorld, useFigureCanvas, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Toggle, type TaskDef } from '~/sims/core/SimShell';
import { buildMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { buildLandformMap, isLandform, LANDFORM_LABEL, type LandformId } from '~/terrain/landforms';
import type { Pt } from '~/terrain/geo';
import { classifySlope, contourCrossings, lineOfSight, slopeDeg, slopePercent } from '~/terrain/relief';
import { ALL_LAYERS, drawMap, type Layers } from '~/sims/map/draw';
import { MAP, label, marker } from '~/sims/map/symbols';

export interface ProfileSimProps {
  id: string;
  preset?: PresetName;
  landform?: LandformId;
  landforms?: LandformId[];
  center?: Pt;
  span?: number;
  a?: Pt;
  b?: Pt;
  layers?: Partial<Layers>;
  showLos?: boolean;
  showDead?: boolean;
  showCrossings?: boolean;
  showSlope?: boolean;
  eyeHeight?: number;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'drag-profile': 'גררו את הנקודות א או ב על המפה ובדקו איך החתך משתנה.',
  'find-clear-los': 'מצאו במפה זוג נקודות א ו-ב (במרחק 400 מ׳ לפחות) שיש ביניהן קו ראייה פתוח, וזוג אחר שבו קו הראייה חסום.',
  'compare-slopes': 'השוו בין מדרון קמור, מדרון קעור ומדרון אחיד: בדקו באיזה מהם רואים מ-א את תחתית המדרון ב-ב.',
};

const SHAPE_HE: Record<'convex' | 'concave' | 'uniform', string> = {
  convex: 'קמור',
  concave: 'קעור',
  uniform: 'אחיד',
};

export default function ProfileSim(props: ProfileSimProps) {
  const [preset, setPreset] = useState<PresetName>(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
  const [landform, setLandform] = useState<LandformId | null>(props.landform && isLandform(props.landform) ? props.landform : null);
  const map = useMemo(() => (landform ? buildLandformMap(landform) : buildMap(PRESETS[preset])), [preset, landform]);
  const W = map.terrain.width;
  const H = map.terrain.height;

  const initA: Pt = props.a ?? (landform ? [100, 500] : [W * 0.25, H * 0.5]);
  const initB: Pt = props.b ?? (landform ? [900, 500] : [W * 0.75, H * 0.5]);

  const [center, setCenter] = useState<Pt>(props.center ?? [W / 2, H / 2]);
  const [span, setSpan] = useState<number>(props.span ?? W);
  const [a, setA] = useState<Pt>(initA);
  const [b, setB] = useState<Pt>(initB);
  const [layers, setLayers] = useState<Layers>({ ...ALL_LAYERS, hillshade: true, ...props.layers });
  const [showLos, setShowLos] = useState<boolean>(props.showLos ?? true);
  const [showDead, setShowDead] = useState<boolean>(props.showDead ?? false);
  const [showCrossings, setShowCrossings] = useState<boolean>(props.showCrossings ?? false);
  const [showSlope, setShowSlope] = useState<boolean>(props.showSlope ?? false);
  const [eyeHeight, setEyeHeight] = useState<number>(props.eyeHeight ?? 0);

  const fromStep = useRef(false);
  const losSeen = useRef<{ clear: boolean; blocked: boolean }>({ clear: false, blocked: false });
  const slopesVisited = useRef<Set<string>>(new Set(landform ? [landform] : []));

  const activeCenter: Pt = landform ? [500, 500] : center;
  const activeSpan = landform ? 1000 : span;

  const reset = () => {
    const lf = props.landform && isLandform(props.landform) ? props.landform : null;
    setPreset(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
    setLandform(lf);
    setCenter(props.center ?? (lf ? [500, 500] : [W / 2, H / 2]));
    setSpan(props.span ?? (lf ? 1000 : W));
    setA(initA);
    setB(initB);
    setLayers({ ...ALL_LAYERS, hillshade: true, ...props.layers });
    setShowLos(props.showLos ?? true);
    setShowDead(props.showDead ?? false);
    setShowCrossings(props.showCrossings ?? false);
    setShowSlope(props.showSlope ?? false);
    setEyeHeight(props.eyeHeight ?? 0);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (typeof st.preset === 'string' && isPreset(st.preset)) {
          setPreset(st.preset);
          setLandform(null);
        }
        if (typeof st.landform === 'string' && isLandform(st.landform)) setLandform(st.landform);
        else if (st.landform === null) setLandform(null);
        if (Array.isArray(st.center)) setCenter(st.center as unknown as Pt);
        if (typeof st.span === 'number') setSpan(st.span);
        if (Array.isArray(st.a)) setA(st.a as unknown as Pt);
        if (Array.isArray(st.b)) setB(st.b as unknown as Pt);
        if (st.layers && typeof st.layers === 'object') setLayers({ ...ALL_LAYERS, hillshade: true, ...props.layers, ...(st.layers as Partial<Layers>) });
        if (typeof st.showLos === 'boolean') setShowLos(st.showLos);
        if (typeof st.showDead === 'boolean') setShowDead(st.showDead);
        if (typeof st.showCrossings === 'boolean') setShowCrossings(st.showCrossings);
        if (typeof st.showSlope === 'boolean') setShowSlope(st.showSlope);
        if (typeof st.eyeHeight === 'number') setEyeHeight(st.eyeHeight);
      }),
    [],
  );

  // Compute profile, crossings & LOS
  const los = useMemo(() => lineOfSight(map.terrain, a, b, { eyeHeight, step: landform ? 5 : 10 }), [map, a[0], a[1], b[0], b[1], eyeHeight, landform]);
  const crossings = useMemo(
    () => (showCrossings ? contourCrossings(map.terrain, a, b, map.interval, map.indexEvery, landform ? 4 : 8) : []),
    [map, a[0], a[1], b[0], b[1], showCrossings, landform],
  );
  const slopeShape = useMemo(() => classifySlope(los.samples), [los]);

  const run = los.distance;
  const zA = los.samples[0]?.z ?? 0;
  const zB = los.samples[los.samples.length - 1]?.z ?? 0;
  const dh = zB - zA;
  const pct = slopePercent(dh, run);
  const deg = slopeDeg(dh, run);

  // Tasks
  const done = (task: string) => props.tasks?.includes(task) && markTask(`${props.id}:${task}`);
  useEffect(() => {
    if (fromStep.current) return;
    if (run >= 400) {
      if (los.visible) losSeen.current.clear = true;
      else losSeen.current.blocked = true;
      if (losSeen.current.clear && losSeen.current.blocked) done('find-clear-los');
    }
  }, [los.visible, run]);
  useEffect(() => {
    if (fromStep.current || !landform) return;
    slopesVisited.current.add(landform);
    if (slopesVisited.current.has('convex') && slopesVisited.current.has('concave') && slopesVisited.current.has('uniform')) {
      done('compare-slopes');
    }
  }, [landform]);

  // Top canvas: 2D map with draggable A & B and dead-ground segments on the line
  const viewNow = useRef<View | null>(null);
  const drawMapPanel = ({ ctx, view }: FrameInfo) => {
    const v: View = { ...view, ppm: view.w / activeSpan, ox: activeCenter[0], oy: activeCenter[1] };
    viewNow.current = v;
    drawMap(ctx, v, map, layers);

    // Draw line A -> B
    const [ax, ay] = toScreen(v, a[0], a[1]);
    const [bx, by] = toScreen(v, b[0], b[1]);
    ctx.save();
    ctx.strokeStyle = showLos ? (los.visible ? '#157347' : '#334155') : MAP.overlay2;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    // Paint dead-ground segments directly onto the map line
    if (showDead && los.deadSegments.length > 0 && run > 0) {
      ctx.strokeStyle = '#c62f6b';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'butt';
      for (const [d0, d1] of los.deadSegments) {
        const f0 = d0 / run;
        const f1 = d1 / run;
        const [x0, y0] = toScreen(v, a[0] + (b[0] - a[0]) * f0, a[1] + (b[1] - a[1]) * f0);
        const [x1, y1] = toScreen(v, a[0] + (b[0] - a[0]) * f1, a[1] + (b[1] - a[1]) * f1);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }

    // Blocker point on map
    if (showLos && los.blocker) {
      const [mx, my] = toScreen(v, los.blocker.x, los.blocker.y);
      ctx.fillStyle = '#c62f6b';
      ctx.beginPath();
      ctx.arc(mx, my, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = MAP.paper;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Contour crossing ticks along the line
    if (showCrossings) {
      for (const c of crossings) {
        const [cx, cy] = toScreen(v, c.x, c.y);
        ctx.fillStyle = c.index ? MAP.contourIndex : MAP.contour;
        ctx.beginPath();
        ctx.arc(cx, cy, c.index ? 3 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    marker(ctx, ax, ay, 'א', '#1d4ed8');
    marker(ctx, bx, by, 'ב', MAP.overlay);
  };

  // Bottom canvas: elevation profile chart
  const drawChart = ({ ctx, view }: FrameInfo) => {
    const w = view.w;
    const h = view.h;
    const padL = 44;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const pw = Math.max(10, w - padL - padR);
    const ph = Math.max(10, h - padT - padB);

    ctx.fillStyle = '#fbf8f0';
    ctx.fillRect(0, 0, w, h);

    let zLo = Infinity;
    let zHi = -Infinity;
    for (const s of los.samples) {
      if (s.z < zLo) zLo = s.z;
      if (s.z > zHi) zHi = s.z;
    }
    zLo = Math.floor((zLo - 15) / 20) * 20;
    zHi = Math.ceil((zHi + 25) / 20) * 20;
    if (zHi - zLo < 60) zHi = zLo + 60;

    const sxOf = (d: number) => padL + (run > 0 ? (d / run) * pw : 0);
    const syOf = (z: number) => padT + ph - ((z - zLo) / (zHi - zLo)) * ph;

    // Horizontal elevation grid (every 10 m or 20 m, bold every 100 m)
    const stepZ = zHi - zLo > 260 ? 50 : zHi - zLo > 140 ? 20 : 10;
    ctx.save();
    for (let z = Math.ceil(zLo / 10) * 10; z <= zHi; z += 10) {
      const isIdx = z % 100 === 0;
      if (!isIdx && z % stepZ !== 0) continue;
      const sy = syOf(z);
      ctx.strokeStyle = isIdx ? 'rgba(143, 79, 38, 0.45)' : 'rgba(168, 101, 58, 0.16)';
      ctx.lineWidth = isIdx ? 1.2 : 0.7;
      ctx.beginPath();
      ctx.moveTo(padL, sy);
      ctx.lineTo(padL + pw, sy);
      ctx.stroke();
      if (isIdx || z % Math.max(50, stepZ * 2) === 0) {
        ctx.fillStyle = isIdx ? '#7c3f18' : '#7b6d5e';
        ctx.font = `${isIdx ? 700 : 500} 10px Heebo, system-ui, sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(z), padL - 6, sy);
      }
    }

    // Vertical distance ticks
    const tickD = run > 2400 ? 500 : run > 900 ? 250 : 200;
    ctx.fillStyle = '#5c5349';
    ctx.font = '500 10px Heebo, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let d = 0; d <= run + 1; d += tickD) {
      const sx = sxOf(Math.min(d, run));
      ctx.strokeStyle = 'rgba(100, 90, 80, 0.14)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(sx, padT);
      ctx.lineTo(sx, padT + ph);
      ctx.stroke();
      ctx.fillText(`${Math.round(d)}`, sx, padT + ph + 6);
    }

    // Terrain fill
    if (los.samples.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(sxOf(los.samples[0].d), padT + ph);
      for (const s of los.samples) ctx.lineTo(sxOf(s.d), syOf(s.z));
      ctx.lineTo(sxOf(los.samples[los.samples.length - 1].d), padT + ph);
      ctx.closePath();
      ctx.fillStyle = 'rgba(168, 101, 58, 0.18)';
      ctx.fill();

      // Dead-ground fills under the profile curve
      if (showDead && los.deadSegments.length > 0) {
        ctx.fillStyle = 'rgba(198, 47, 107, 0.25)';
        for (const [d0, d1] of los.deadSegments) {
          const seg = los.samples.filter((s) => s.d >= d0 - 1 && s.d <= d1 + 1);
          if (seg.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(sxOf(seg[0].d), padT + ph);
          for (const s of seg) ctx.lineTo(sxOf(s.d), syOf(s.z));
          ctx.lineTo(sxOf(seg[seg.length - 1].d), padT + ph);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Contour crossing construction lines
      if (showCrossings) {
        ctx.setLineDash([3, 3]);
        for (const c of crossings) {
          const sx = sxOf(c.d);
          const sy = syOf(c.level);
          ctx.strokeStyle = c.index ? 'rgba(143, 79, 38, 0.65)' : 'rgba(168, 101, 58, 0.35)';
          ctx.lineWidth = c.index ? 1.2 : 0.7;
          ctx.beginPath();
          ctx.moveTo(sx, padT);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          ctx.fillStyle = c.index ? MAP.contourIndex : MAP.contour;
          ctx.beginPath();
          ctx.arc(sx, sy, c.index ? 3 : 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.setLineDash([]);
      }

      // Terrain profile stroke (crimson on dead ground, brown on visible ground)
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      for (let i = 1; i < los.samples.length; i++) {
        const s0 = los.samples[i - 1];
        const s1 = los.samples[i];
        const dead = showDead && !s1.visibleFromA;
        ctx.strokeStyle = dead ? '#c62f6b' : MAP.contourIndex;
        ctx.beginPath();
        ctx.moveTo(sxOf(s0.d), syOf(s0.z));
        ctx.lineTo(sxOf(s1.d), syOf(s1.z));
        ctx.stroke();
      }
    }

    // Straight Line-of-Sight ray from A to B
    if (showLos && los.samples.length >= 2) {
      const x0 = sxOf(0);
      const y0 = syOf(los.observerZ);
      const x1 = sxOf(run);
      const y1 = syOf(los.targetZ);
      ctx.strokeStyle = los.visible ? '#157347' : '#c62f6b';
      ctx.lineWidth = 2;
      ctx.setLineDash(los.visible ? [] : [6, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);

      if (los.blocker) {
        const bx = sxOf(los.blocker.d);
        const by = syOf(los.blocker.z);
        ctx.fillStyle = '#c62f6b';
        ctx.beginPath();
        ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, 'חסימה', bx, Math.max(padT + 10, by - 12), { size: 11, weight: 700, color: '#a61e4d' });
      }
    }

    // Endpoints A and B markers on profile
    const aX = sxOf(0);
    const aY = syOf(los.observerZ);
    const bX = sxOf(run);
    const bY = syOf(los.targetZ);
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(aX, aY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    label(ctx, 'א', aX + 10, Math.max(padT + 10, aY - 10), { size: 12, weight: 700, color: '#1d4ed8' });

    ctx.fillStyle = MAP.overlay;
    ctx.beginPath();
    ctx.arc(bX, bY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    label(ctx, 'ב', bX - 10, Math.max(padT + 10, bY - 10), { size: 12, weight: 700, color: MAP.overlay });

    // Axes frame
    ctx.strokeStyle = '#8b7e6d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + ph);
    ctx.lineTo(padL + pw, padT + ph);
    ctx.stroke();
    ctx.restore();
  };

  const { canvasRef: mapCanvasRef, invalidate: invalidateMap } = useFigureCanvas(drawMapPanel, { worldWidth: W, worldHeight: H, animate: false });
  const { canvasRef: chartCanvasRef, invalidate: invalidateChart } = useFigureCanvas(drawChart, { worldWidth: 16, worldHeight: 7, animate: false });

  useEffect(() => {
    invalidateMap();
    invalidateChart();
  }, [map, activeCenter[0], activeCenter[1], activeSpan, a[0], a[1], b[0], b[1], layers, showLos, showDead, showCrossings, eyeHeight]);

  // Pointer dragging for A / B (or panning map when not near A/B)
  const drag = useRef<{ kind: 'a' | 'b' | 'pan'; x: number; y: number; c: Pt } | null>(null);
  const clampPt = (p: Pt): Pt => [Math.min(Math.max(p[0], 0), W), Math.min(Math.max(p[1], 0), H)];
  const worldOf = (e: PointerEvent): Pt | null => {
    const v = viewNow.current;
    const c = mapCanvasRef.current;
    if (!v || !c) return null;
    const r = c.getBoundingClientRect();
    return toWorld(v, e.clientX - r.left, e.clientY - r.top);
  };
  const onPointerDown = (e: PointerEvent) => {
    const v = viewNow.current;
    const c = mapCanvasRef.current;
    if (!v || !c) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = c.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const [ax, ay] = toScreen(v, a[0], a[1]);
    const [bx, by] = toScreen(v, b[0], b[1]);
    const da = Math.hypot(px - ax, py - ay);
    const db = Math.hypot(px - bx, py - by);
    if (da <= 26 && da <= db) {
      drag.current = { kind: 'a', x: e.clientX, y: e.clientY, c: activeCenter };
    } else if (db <= 26) {
      drag.current = { kind: 'b', x: e.clientX, y: e.clientY, c: activeCenter };
    } else if (!landform) {
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, c: activeCenter };
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const v = viewNow.current;
    if (!d || !v) return;
    fromStep.current = false;
    if (d.kind === 'a' || d.kind === 'b') {
      const p = worldOf(e);
      if (!p) return;
      const clamped = clampPt(p);
      if (d.kind === 'a') setA(clamped);
      else setB(clamped);
      done('drag-profile');
    } else if (d.kind === 'pan') {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      setCenter(clampPt([d.c[0] - dx / v.ppm, d.c[1] + dy / v.ppm]));
    }
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const deadMetres = los.deadSegments.reduce((s, [d0, d1]) => s + (d1 - d0), 0);
  const deadPct = run > 0 ? Math.round((deadMetres / run) * 100) : 0;

  const readout = (
    <p>
      <span>א: </span>
      <b>
        <bdi dir="ltr">{Math.round(zA)}</bdi> מ׳
      </b>
      <span> → ב: </span>
      <b>
        <bdi dir="ltr">{Math.round(zB)}</bdi> מ׳
      </b>
      <span> · מרחק אופקי: </span>
      <b data-readout="profile-dist">
        <bdi dir="ltr">{Math.round(run)}</bdi> מ׳
      </b>
      <span> · הפרש: </span>
      <b data-readout="profile-dh">
        <bdi dir="ltr">{dh >= 0 ? `+${Math.round(dh)}` : `${Math.round(dh)}`}</bdi> מ׳
      </b>
      {showSlope && (
        <>
          <span> · שיפוע ממוצע: </span>
          <b data-readout="profile-slope">
            <bdi dir="ltr">{pct.toFixed(1)}%</bdi> (<bdi dir="ltr">{deg.toFixed(1)}°</bdi>)
          </b>
          <span> · צורה: </span>
          <b>{SHAPE_HE[slopeShape]}</b>
        </>
      )}
      {showLos && (
        <>
          <span> · </span>
          <span class={`relief-badge ${los.visible ? 'ok' : 'blocked'}`} data-readout="los">
            {los.visible
              ? 'יש קו ראייה בין א ל-ב'
              : `קו הראייה חסום (עודף גובה ${Math.round(los.blocker?.excess ?? 0)} מ׳)`}
          </span>
        </>
      )}
      {showDead && (
        <>
          <span> · שטח מת: </span>
          <b data-readout="dead-pct">
            <bdi dir="ltr">{deadPct}%</bdi> מהקו
          </b>
        </>
      )}
    </p>
  );

  const controls = (
    <>
      <div class="group" role="group" aria-label="תצוגת חתך">
        <Toggle label="קו ראייה" on={showLos} onChange={(v) => ((fromStep.current = false), setShowLos(v))} />
        <Toggle label="שטח מת" on={showDead} onChange={(v) => ((fromStep.current = false), setShowDead(v))} />
        <Toggle label="קווי בנייה מקווי הגובה" on={showCrossings} onChange={(v) => ((fromStep.current = false), setShowCrossings(v))} />
        <Toggle label="נתוני שיפוע" on={showSlope} onChange={(v) => ((fromStep.current = false), setShowSlope(v))} />
      </div>
      {props.landforms && props.landforms.length > 0 && (
        <div class="group" role="group" aria-label="צורת מדרון">
          {props.landforms.map((lf) => (
            <Toggle
              key={lf}
              label={LANDFORM_LABEL[lf]}
              on={landform === lf}
              onChange={() => {
                fromStep.current = false;
                setLandform(lf);
                setA([100, 500]);
                setB([900, 500]);
              }}
            />
          ))}
        </div>
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const live = `חתך מ-א בגובה ${Math.round(zA)} מטר אל ב בגובה ${Math.round(zB)} מטר, מרחק ${Math.round(run)} מטר, ${los.visible ? 'יש קו ראייה' : 'קו הראייה חסום'}`;

  return (
    <div class="profile-sim relief-sim">
      <div class="profile-split">
        <SimShell
          fig={props.id}
          label={props.alt ?? 'מפה טופוגרפית עם קו חתך בין א ל-ב, ומתחתיה החתך הטופוגרפי וקו הראייה'}
          canvasRef={mapCanvasRef}
          aspect={landform ? 4 / 3 : 16 / 10}
          readout={readout}
          controls={controls}
          tasks={tasks}
          live={live}
          onReset={reset}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          cursor="crosshair"
        />
        <div class="profile-chart-wrap" aria-label="גרף החתך הטופוגרפי: ציר אופקי מרחק במטרים, ציר אנכי גובה במטרים">
          <canvas ref={chartCanvasRef} role="img" aria-label={live} />
        </div>
      </div>
    </div>
  );
}

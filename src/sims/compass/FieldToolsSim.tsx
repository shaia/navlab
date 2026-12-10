/**
 * FieldToolsSim: interactive lab for Chapter 3 lessons 3.4 & 3.5:
 *   - mode 'natural' (3.4): Finding direction without a compass:
 *       * 'watch'   — Analog watch & sun (winter standard time 12 vs summer DST 1), showing real error vs True South.
 *       * 'shadow'  — Shadow-stick method: watch shadow tip move West → East over 0..60 min and build perpendicular North.
 *       * 'polaris' — Night sky with Ursa Major (העגלה הגדולה) rotating around Polaris (כוכב הצפון), 5× pointer-star rule.
 *   - mode 'gps'     (3.5): GPS/GNSS trilateration & accuracy limits:
 *       * Satellite count (3, 4, 6, 8) + environment (open sky, dense forest, narrow canyon, urban) showing
 *         satellite range circles, multipath bounces, true position vs reported fix, and horizontal error radius.
 *       * Datum/grid selector (ITM רשת ישראל החדשה vs WGS84 degrees vs ICS רשת ישנה) illustrating coordinate mismatch.
 *
 * STEP-SETTABLE KEYS: mode, sub, hour, dst, minutes, skyRot, satellites, env, coordFmt.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { useFigureCanvas, type FrameInfo } from '~/sims/core/canvas';
import SimShell, { Slider, Toggle, type TaskDef } from '~/sims/core/SimShell';
import { estimateGpsFix, watchMethodEstimate, type GpsEnv } from '~/terrain/compass';
import { label } from '~/sims/map/symbols';

export type FieldToolsMode = 'natural' | 'gps';
export type NaturalSub = 'watch' | 'shadow' | 'polaris';
export type CoordFormat = 'itm' | 'wgs84' | 'ics';

export interface FieldToolsSimProps {
  id: string;
  mode?: FieldToolsMode;
  sub?: NaturalSub;
  hour?: number;
  dst?: boolean;
  minutes?: number;
  skyRot?: number;
  satellites?: number;
  env?: GpsEnv;
  coordFmt?: CoordFormat;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'try-natural': 'נסו את שלוש השיטות למציאת כיוון בלי מצפן: שעון ושמש, מקל וצל, וכוכב הצפון.',
  'gps-canyon': 'בדקו במצב GPS את ההבדל בין שמיים פתוחים (6+ לוויינים) לבין קניון צר ו-3 לוויינים.',
};

const ENV_LABEL: Record<GpsEnv, string> = {
  open: 'שמיים פתוחים',
  forest: 'חורש צפוף',
  canyon: 'קניון צר / מצוקים',
  urban: 'שטח בנוי',
};

const FMT_LABEL: Record<CoordFormat, string> = {
  itm: 'ITM (רשת ישראל החדשה)',
  wgs84: 'WGS84 (מעלות)',
  ics: 'ICS (רשת ישנה)',
};

const cAng = (deg: number) => -Math.PI / 2 + (deg * Math.PI) / 180;

export default function FieldToolsSim(props: FieldToolsSimProps) {
  const [mode, setMode] = useState<FieldToolsMode>(props.mode ?? 'natural');
  const [sub, setSub] = useState<NaturalSub>(props.sub ?? 'watch');
  const [hour, setHour] = useState<number>(props.hour ?? 9.5);
  const [dst, setDst] = useState<boolean>(props.dst ?? false);
  const [minutes, setMinutes] = useState<number>(props.minutes ?? 30);
  const [skyRot, setSkyRot] = useState<number>(props.skyRot ?? 20);
  const [satellites, setSatellites] = useState<number>(props.satellites ?? 6);
  const [env, setEnv] = useState<GpsEnv>(props.env ?? 'open');
  const [coordFmt, setCoordFmt] = useState<CoordFormat>(props.coordFmt ?? 'itm');

  const fromStep = useRef(false);
  const seenSubs = useRef<Set<NaturalSub>>(new Set([props.sub ?? 'watch']));
  const seenGps = useRef<{ open: boolean; degraded: boolean }>({ open: false, degraded: false });

  const reset = () => {
    setMode(props.mode ?? 'natural');
    setSub(props.sub ?? 'watch');
    setHour(props.hour ?? 9.5);
    setDst(props.dst ?? false);
    setMinutes(props.minutes ?? 30);
    setSkyRot(props.skyRot ?? 20);
    setSatellites(props.satellites ?? 6);
    setEnv(props.env ?? 'open');
    setCoordFmt(props.coordFmt ?? 'itm');
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (st.mode === 'natural' || st.mode === 'gps') setMode(st.mode);
        if (st.sub === 'watch' || st.sub === 'shadow' || st.sub === 'polaris') setSub(st.sub);
        if (typeof st.hour === 'number') setHour(st.hour);
        if (typeof st.dst === 'boolean') setDst(st.dst);
        if (typeof st.minutes === 'number') setMinutes(st.minutes);
        if (typeof st.skyRot === 'number') setSkyRot(st.skyRot);
        if (typeof st.satellites === 'number') setSatellites(st.satellites);
        if (st.env === 'open' || st.env === 'forest' || st.env === 'canyon' || st.env === 'urban') setEnv(st.env);
        if (st.coordFmt === 'itm' || st.coordFmt === 'wgs84' || st.coordFmt === 'ics') setCoordFmt(st.coordFmt);
      }),
    [],
  );

  const done = (t: string) => props.tasks?.includes(t) && markTask(`${props.id}:${t}`);
  useEffect(() => {
    if (fromStep.current || mode !== 'natural') return;
    seenSubs.current.add(sub);
    if (seenSubs.current.size >= 3) done('try-natural');
  }, [mode, sub]);
  useEffect(() => {
    if (fromStep.current || mode !== 'gps') return;
    if (env === 'open' && satellites >= 6) seenGps.current.open = true;
    if (env === 'canyon' || satellites < 4) seenGps.current.degraded = true;
    if (seenGps.current.open && seenGps.current.degraded) done('gps-canyon');
  }, [mode, env, satellites]);

  const watchRes = watchMethodEstimate(hour, dst);
  const gpsRes = estimateGpsFix(satellites, env);

  const draw = ({ ctx, view }: FrameInfo) => {
    const w = view.w;
    const h = view.h;
    const cx = w * 0.5;
    const cy = h * 0.52;

    if (mode === 'natural') {
      if (sub === 'watch') {
        ctx.fillStyle = '#f5f0e2';
        ctx.fillRect(0, 0, w, h);
        const R = Math.min(w, h) * 0.31;

        // Cardinal axes (True North up, True South down)
        ctx.save();
        ctx.strokeStyle = 'rgba(42, 79, 122, 0.28)';
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, cy - R - 30);
        ctx.lineTo(cx, cy + R + 30);
        ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, 'צפון אמיתי', cx, cy - R - 20, { size: 11, weight: 700, color: '#2a4f7a' });
        label(ctx, 'דרום אמיתי', cx, cy + R + 20, { size: 11, weight: 700, color: '#2a4f7a' });

        // Sun direction arrow
        const sa = cAng(watchRes.sunAz);
        const sunX = cx + Math.cos(sa) * (R + 36);
        const sunY = cy + Math.sin(sa) * (R + 36);
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(sunX, sunY, 10, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, 'שמש', sunX, sunY - 17, { size: 11, weight: 700, color: '#b45309' });

        // Watch face rotated so hour hand points directly at the sun!
        // Hour hand angle on dial = (hour % 12) * 30° clockwise from 12.
        // We want dial12Angle + hourDialAngle = sunAz  =>  dial12Angle = sunAz - (hour % 12)*30
        const hourDialDeg = (hour % 12) * 30;
        const dial12Deg = watchRes.sunAz - hourDialDeg;

        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Watch numerals 1..12
        for (let n = 1; n <= 12; n++) {
          const a = cAng(dial12Deg + n * 30);
          const isRef = dst ? n === 1 : n === 12;
          ctx.fillStyle = isRef ? '#dc2626' : '#334155';
          ctx.font = `${isRef ? 700 : 600} ${isRef ? 13 : 11}px Heebo, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(n), cx + Math.cos(a) * (R * 0.79), cy + Math.sin(a) * (R * 0.79));
        }

        // Reference line to 12 (winter) or 1 (summer DST)
        const refA = cAng(dial12Deg + (dst ? 30 : 0));
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(refA) * (R * 0.9), cy + Math.sin(refA) * (R * 0.9));
        ctx.stroke();
        ctx.setLineDash([]);

        // Hour hand pointing to Sun
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(sa) * (R * 0.62), cy + Math.sin(sa) * (R * 0.62));
        ctx.stroke();

        // Bisector arrow (Estimated South)
        const estA = cAng(watchRes.southEstimateAz);
        ctx.strokeStyle = '#157347';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(estA) * (R * 1.15), cy + Math.sin(estA) * (R * 1.15));
        ctx.stroke();
        label(ctx, 'דרום משוער', cx + Math.cos(estA) * (R * 1.24), cy + Math.sin(estA) * (R * 1.24), {
          size: 11,
          weight: 700,
          color: '#157347',
        });

        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (sub === 'shadow') {
        ctx.fillStyle = '#f5f0e2';
        ctx.fillRect(0, 0, w, h);
        const stickX = cx;
        const stickY = cy + h * 0.14;
        const scale = Math.min(w, h) * 0.34;

        // First shadow tip (West) & second shadow tip (East) as time advances 0..60 min
        const p1x = stickX - scale * 0.55;
        const p1y = stickY - scale * 0.68;
        const p2x = p1x + (minutes / 60) * scale * 1.18;
        const p2y = p1y + Math.sin((minutes / 60) * Math.PI) * 6;

        ctx.save();
        // Ground shadow line from stick to p1 (initial) and p2 (current)
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.38)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(stickX, stickY);
        ctx.lineTo(p1x, p1y);
        ctx.stroke();

        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(stickX, stickY);
        ctx.lineTo(p2x, p2y);
        ctx.stroke();

        // West-East line connecting mark 1 and mark 2
        if (minutes >= 10) {
          ctx.strokeStyle = '#b45309';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(p1x - 20, p1y);
          ctx.lineTo(p2x + 26, p2y);
          ctx.stroke();

          // Perpendicular North arrow from midpoint
          const mx = (p1x + p2x) / 2;
          const my = (p1y + p2y) / 2;
          ctx.strokeStyle = '#157347';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(mx, my + 24);
          ctx.lineTo(mx, my - 58);
          ctx.stroke();
          ctx.fillStyle = '#157347';
          ctx.beginPath();
          ctx.moveTo(mx, my - 66);
          ctx.lineTo(mx - 6, my - 53);
          ctx.lineTo(mx + 6, my - 53);
          ctx.closePath();
          ctx.fill();
          label(ctx, 'צפון (90° לקו)', mx, my - 78, { size: 11.5, weight: 700, color: '#157347' });
        }

        // Mark 1 (West) & Mark 2 (East)
        ctx.fillStyle = '#1d4ed8';
        ctx.beginPath();
        ctx.arc(p1x, p1y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, 'סימון 1 (מערב)', p1x - 16, p1y + 18, { size: 11, weight: 700, color: '#1d4ed8' });

        if (minutes >= 10) {
          ctx.fillStyle = '#c62f6b';
          ctx.beginPath();
          ctx.arc(p2x, p2y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          label(ctx, 'סימון 2 (מזרח)', p2x + 16, p2y + 18, { size: 11, weight: 700, color: '#c62f6b' });
        }

        // Stick base
        ctx.fillStyle = '#78350f';
        ctx.beginPath();
        ctx.arc(stickX, stickY, 6, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, 'מקל אנכי', stickX, stickY + 18, { size: 11, weight: 700, color: '#78350f' });
        ctx.restore();
        return;
      }

      // sub === 'polaris'
      ctx.fillStyle = '#0b1322';
      ctx.fillRect(0, 0, w, h);
      const px = cx;
      const py = h * 0.42;
      const sc = Math.min(w, h) * 0.022;

      // Horizon line & True North drop
      const horY = h * 0.86;
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(20, horY);
      ctx.lineTo(w - 20, horY);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, horY);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'צפון אמיתי על האופק', px, horY + 14, { size: 11, weight: 700, color: '#4ade80' });

      // Big Dipper (Ursa Major) relative to Polaris, rotated by skyRot!
      // Coordinates chosen so the two outer bowl stars (Merak, Dubhe) point straight at Polaris (0, 0) at 5× their gap.
      const stars: [number, number][] = [
        [-14, 9], // Alkaid (handle tip)
        [-10.5, 8], // Mizar
        [-7.5, 7.5], // Alioth
        [-4.8, 7.5], // Megrez
        [-4.5, 10.5], // Phecda
        [-0.3, 10.5], // Merak (pointer 1)
        [-0.3, 8.2], // Dubhe (pointer 2) -> distance 2.3, 5× ≈ 11.5 to Polaris at (0,0)
      ];
      const rRad = (skyRot * Math.PI) / 180;
      const rot = ([x, y]: [number, number]): [number, number] => [
        px + (x * Math.cos(rRad) - y * Math.sin(rRad)) * sc,
        py + (x * Math.sin(rRad) + y * Math.cos(rRad)) * sc,
      ];
      const sPts = stars.map(rot);

      // Constellation lines
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      [0, 1, 2, 3, 4, 5, 6, 3].forEach((idx, i) => {
        const [x, y] = sPts[idx];
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Pointer ray 5× from Merak (5) through Dubhe (6) to Polaris
      ctx.strokeStyle = '#fde047';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sPts[5][0], sPts[5][1]);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw Big Dipper stars
      sPts.forEach(([x, y], i) => {
        ctx.fillStyle = i >= 5 ? '#fde047' : '#e2e8f0';
        ctx.beginPath();
        ctx.arc(x, y, i >= 5 ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      });
      label(ctx, 'העגלה הגדולה', sPts[2][0], sPts[2][1] + 18, { size: 11, weight: 600, color: '#93c5fd' });
      label(ctx, '×5', (sPts[6][0] + px) / 2 + 12, (sPts[6][1] + py) / 2, { size: 11, weight: 700, color: '#fde047' });

      // Polaris
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      label(ctx, 'כוכב הצפון (~32° מעל האופק בישראל)', px, py - 16, { size: 11.5, weight: 700, color: '#4ade80' });
      ctx.restore();
      return;
    }

    // mode === 'gps'
    ctx.fillStyle = '#f5f0e2';
    ctx.fillRect(0, 0, w, h);
    const groundY = h * 0.72;
    const recX = cx;
    const recY = groundY;

    ctx.save();
    // Environment backdrop: canyon walls / trees / buildings
    if (env === 'canyon') {
      ctx.fillStyle = '#b08968';
      ctx.beginPath();
      ctx.moveTo(0, groundY + 40);
      ctx.lineTo(0, h * 0.16);
      ctx.lineTo(w * 0.28, h * 0.18);
      ctx.lineTo(w * 0.36, groundY);
      ctx.lineTo(w * 0.64, groundY);
      ctx.lineTo(w * 0.72, h * 0.18);
      ctx.lineTo(w, h * 0.16);
      ctx.lineTo(w, groundY + 40);
      ctx.closePath();
      ctx.fill();
    } else if (env === 'urban') {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(w * 0.08, h * 0.2, w * 0.22, groundY - h * 0.2);
      ctx.fillRect(w * 0.7, h * 0.16, w * 0.22, groundY - h * 0.16);
    } else if (env === 'forest') {
      ctx.fillStyle = 'rgba(79, 143, 63, 0.35)';
      for (const tx of [0.22, 0.34, 0.46, 0.56, 0.68, 0.78]) {
        ctx.beginPath();
        ctx.arc(w * tx, groundY - 34, 34, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Ground line
    ctx.strokeStyle = '#6b5e4c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(w, groundY);
    ctx.stroke();

    // Satellites across the sky arc
    const satCount = Math.max(3, Math.min(8, satellites));
    for (let i = 0; i < satCount; i++) {
      const f = (i + 0.5) / satCount;
      const sx = w * (0.1 + 0.8 * f);
      const sy = h * (0.12 + 0.08 * Math.pow((f - 0.5) * 2, 2));
      const blocked = (env === 'canyon' || env === 'urban') && (f < 0.26 || f > 0.74);

      // Signal ray
      ctx.strokeStyle = blocked ? 'rgba(198, 47, 107, 0.55)' : 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = blocked ? 1.4 : 1.6;
      ctx.setLineDash(blocked ? [4, 4] : []);
      ctx.beginPath();
      if (blocked) {
        // Multipath bounce off canyon/building wall!
        const wallX = f < 0.5 ? w * 0.31 : w * 0.69;
        const wallY = h * 0.42;
        ctx.moveTo(sx, sy);
        ctx.lineTo(wallX, wallY);
        ctx.lineTo(recX, recY);
      } else {
        ctx.moveTo(sx, sy);
        ctx.lineTo(recX, recY);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Satellite icon
      ctx.fillStyle = blocked ? '#c62f6b' : '#1d4ed8';
      ctx.fillRect(sx - 6, sy - 4, 12, 8);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - 12, sy - 2, 6, 4);
      ctx.strokeRect(sx + 6, sy - 2, 6, 4);
    }

    // Uncertainty circle around receiver
    if (gpsRes.hasFix) {
      const errPx = Math.min(w * 0.24, Math.max(10, gpsRes.errorMetres * 2.1));
      ctx.fillStyle = gpsRes.errorMetres > 15 ? 'rgba(198, 47, 107, 0.18)' : 'rgba(21, 115, 71, 0.18)';
      ctx.strokeStyle = gpsRes.errorMetres > 15 ? '#c62f6b' : '#157347';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(recX, recY, errPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      label(ctx, `אי-ודאות ±${gpsRes.errorMetres} מ׳`, recX, recY + errPx + 14, {
        size: 11.5,
        weight: 700,
        color: gpsRes.errorMetres > 15 ? '#a61e4d' : '#146c43',
      });
    } else {
      label(ctx, 'אין נעילת מיקום (פחות מ-4 לוויינים)', recX, recY + 24, { size: 12, weight: 700, color: '#a61e4d' });
    }

    // Receiver dot
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(recX, recY, 5, 0, Math.PI * 2);
    ctx.fill();

    // Coordinate readout box showing the SAME point (הר הנץ in ridges: E 190900 N 642575) in chosen format
    const boxText =
      coordFmt === 'itm'
        ? 'ITM (חדשה): E 190900  N 642575  →  נ״צ 1909/6425'
        : coordFmt === 'wgs84'
          ? 'WGS84: 31.874° N, 34.901° E  (מעלות — לא ישיר לרשת במפה!)'
          : 'ICS (ישנה): E 140900  N 142575  (הסטה של ~50 / 500 ק״מ!)';
    ctx.fillStyle = 'rgba(255, 253, 248, 0.92)';
    ctx.strokeStyle = coordFmt === 'itm' ? '#157347' : '#c62f6b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(14, h - 38, w - 28, 28, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = coordFmt === 'itm' ? '#146c43' : '#a61e4d';
    ctx.font = '600 11.5px Heebo, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.fillText(boxText, w / 2, h - 24);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 4, worldHeight: 3, animate: false });
  useEffect(invalidate, [mode, sub, hour, dst, minutes, skyRot, satellites, env, coordFmt]);

  const readout = (
    <p>
      {mode === 'natural' && sub === 'watch' && (
        <>
          <span>שעה: </span>
          <b>
            <bdi dir="ltr">
              {String(Math.floor(hour)).padStart(2, '0')}:{hour % 1 === 0.5 ? '30' : '00'}
            </bdi>
          </b>
          <span> ({dst ? 'שעון קיץ — חוצים מול 1' : 'שעון חורף — חוצים מול 12'}) · </span>
          <span>שגיאה מול דרום אמיתי: </span>
          <b data-readout="watch-error">
            <bdi dir="ltr">{Math.abs(Math.round(watchRes.errorDeg))}°</bdi>
          </b>
        </>
      )}
      {mode === 'natural' && sub === 'shadow' && (
        <>
          <span>זמן המתנה: </span>
          <b>
            <bdi dir="ltr">{minutes}</bdi> דקות
          </b>
          <span> · קו מסימון 1 לסימון 2 פונה מערב→מזרח; האנך אליו (הרחק מהמקל) מצביע צפונה (דיוק כ-5°–10°).</span>
        </>
      )}
      {mode === 'natural' && sub === 'polaris' && (
        <>
          <span>כוכב הצפון: </span>
          <b>עד כ-1° מהצפון האמיתי</b>
          <span> · מאריכים את הקו שבין שני הכוכבים החיצוניים של העגלה הגדולה פי 5.</span>
        </>
      )}
      {mode === 'gps' && (
        <>
          <span>לוויינים: </span>
          <b>
            <bdi dir="ltr">{satellites}</bdi>
          </b>
          <span> · סביבה: </span>
          <b>{ENV_LABEL[env]}</b>
          <span> · </span>
          <span class={`compass-badge ${gpsRes.hasFix && gpsRes.errorMetres <= 10 ? 'ok' : 'warn'}`} data-readout="gps-status">
            {gpsRes.hasFix ? `שגיאה מוערכת ±${gpsRes.errorMetres} מ׳ — ${gpsRes.statusHe}` : gpsRes.statusHe}
          </span>
        </>
      )}
    </p>
  );

  const controls = (
    <>
      {mode === 'natural' && (
        <>
          <div class="group" role="group" aria-label="שיטה למציאת כיוון">
            <Toggle label="שעון ושמש" on={sub === 'watch'} onChange={() => ((fromStep.current = false), setSub('watch'))} />
            <Toggle label="מקל וצל" on={sub === 'shadow'} onChange={() => ((fromStep.current = false), setSub('shadow'))} />
            <Toggle label="כוכב הצפון" on={sub === 'polaris'} onChange={() => ((fromStep.current = false), setSub('polaris'))} />
          </div>
          {sub === 'watch' && (
            <>
              <div class="group" role="group" aria-label="שעון חורף או קיץ">
                <Toggle label="שעון חורף (מול 12)" on={!dst} onChange={() => ((fromStep.current = false), setDst(false))} />
                <Toggle label="שעון קיץ (מול 1)" on={dst} onChange={() => ((fromStep.current = false), setDst(true))} />
              </div>
              <Slider
                label="שעה ביום"
                value={hour}
                min={7}
                max={17}
                step={0.5}
                format={(v) => `${String(Math.floor(v)).padStart(2, '0')}:${v % 1 === 0.5 ? '30' : '00'}`}
                onChange={(v) => ((fromStep.current = false), setHour(v))}
              />
            </>
          )}
          {sub === 'shadow' && (
            <Slider
              label="זמן שחלף בין שני סימוני קצה הצל"
              value={minutes}
              min={0}
              max={60}
              step={5}
              format={(v) => `${v} דק׳`}
              onChange={(v) => ((fromStep.current = false), setMinutes(v))}
            />
          )}
          {sub === 'polaris' && (
            <Slider
              label="שעת הלילה / עונה (סיבוב העגלה הגדולה)"
              value={skyRot}
              min={0}
              max={350}
              step={10}
              format={(v) => `${v}°`}
              onChange={(v) => ((fromStep.current = false), setSkyRot(v))}
            />
          )}
        </>
      )}
      {mode === 'gps' && (
        <>
          <div class="group" role="group" aria-label="סביבת קליטה">
            {(['open', 'forest', 'canyon', 'urban'] as GpsEnv[]).map((e) => (
              <Toggle key={e} label={ENV_LABEL[e]} on={env === e} onChange={() => ((fromStep.current = false), setEnv(e))} />
            ))}
          </div>
          <div class="group" role="group" aria-label="מספר לוויינים">
            {[3, 4, 6, 8].map((n) => (
              <Toggle key={n} label={`${n} לוויינים`} on={satellites === n} onChange={() => ((fromStep.current = false), setSatellites(n))} />
            ))}
          </div>
          <div class="group" role="group" aria-label="רשת ודאטום במכשיר">
            {(['itm', 'wgs84', 'ics'] as CoordFormat[]).map((f) => (
              <Toggle key={f} label={FMT_LABEL[f]} on={coordFmt === f} onChange={() => ((fromStep.current = false), setCoordFmt(f))} />
            ))}
          </div>
        </>
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const live = mode === 'natural' ? `מציאת כיוון ללא מצפן בשיטת ${sub}` : `GPS עם ${satellites} לוויינים ב${ENV_LABEL[env]}`;

  return (
    <div class={`compass-sim ${mode === 'natural' && sub === 'polaris' ? 'night' : ''}`}>
      <SimShell
        fig={props.id}
        label={props.alt ?? 'מעבדת כלי ניווט אינטראקטיבית'}
        canvasRef={canvasRef}
        aspect={4 / 3}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
      />
    </div>
  );
}

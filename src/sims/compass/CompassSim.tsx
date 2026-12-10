/**
 * CompassSim: interactive compass simulator for Chapter 3 (lessons 3.1–3.3) with three modes:
 *   - 'field'     (3.1): Magnetic North vs Grid North (declination slider, Israel default +5° E),
 *                        grid ↔ magnetic azimuth converter, and magnetic interference sources (phone, rifle,
 *                        barbed-wire fence, vehicle, high-tension power line, basalt rock) with distance slider.
 *   - 'lensatic'  (3.2): Top-down lensatic compass (מצפן עדשה) with rotating cover/sighting wire, floating dial
 *                        (degrees + mils), eyepiece lens magnifier inset, 120-click bezel (3°/click), day/night
 *                        luminous tritium mode, part highlighting, and target sighting.
 *   - 'baseplate' (3.3): Transparent baseplate compass (מצפן פלטה) over a live generated map (`ridges`/`hills`)
 *                        for taking a grid azimuth without a protractor, plus field mode ("אדום בתוך החץ") with
 *                        declination correction and part highlighting.
 *
 * STEP-SETTABLE KEYS: mode, declination, gridAz, source, distance, heading, bezelClicks, night, targetAz,
 *                     onMap, bezelDeg, from, to, preset, highlightPart.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { subscribeSteps } from '~/ui/steps';
import { markTask } from '~/progress/store';
import { useFigureCanvas, toScreen, type FrameInfo, type View } from '~/sims/core/canvas';
import SimShell, { Slider, Toggle, type TaskDef } from '~/sims/core/SimShell';
import { buildMap } from '~/terrain/map';
import { PRESETS, isPreset, type PresetName } from '~/terrain/presets';
import { angleDiff, azimuth, degToMils, norm360, type Pt } from '~/terrain/geo';
import {
  gridToMagnetic,
  INTERFERENCE_SOURCES,
  ISRAEL_DECLINATION_DEG,
  lensaticClicks,
  magneticDeflectionDeg,
  magneticToGrid,
  type InterferenceKind,
} from '~/terrain/compass';
import { ALL_LAYERS, drawMap } from '~/sims/map/draw';
import { MAP, label, marker } from '~/sims/map/symbols';

export type CompassMode = 'field' | 'lensatic' | 'baseplate';
export type HighlightPart =
  | 'wire'
  | 'lens'
  | 'dial'
  | 'bezel'
  | 'thumb'
  | 'luminous'
  | 'baseplate'
  | 'travel'
  | 'needle'
  | 'orienting'
  | 'scale'
  | null;

export interface CompassSimProps {
  id: string;
  mode?: CompassMode;
  declination?: number;
  gridAz?: number;
  source?: InterferenceKind | 'none';
  distance?: number;
  /** compass body heading in degrees clockwise from Magnetic North (lensatic/baseplate field) */
  heading?: number;
  /** lensatic bezel clicks CCW from front index (0..119, 1 click = 3°) */
  bezelClicks?: number;
  night?: boolean;
  targetAz?: number;
  /** baseplate mode: true = placed on map, false = held in field */
  onMap?: boolean;
  /** baseplate bezel reading at front index line (0..359°) */
  bezelDeg?: number;
  preset?: PresetName;
  from?: Pt;
  to?: Pt;
  highlightPart?: HighlightPart;
  tasks?: string[];
  alt?: string;
}

const TASKS: Record<string, string> = {
  'safe-distance': 'הרחיקו מקור הפרעה (רכב או קו מתח גבוה) עד שהסטייה תרד מתחת ל-2°.',
  'lensatic-sight': 'כוונו את חוט הכוונת של מצפן העדשה אל המטרה וקראו את האזימוט שלה.',
  'lensatic-night': 'במצב לילה, כוונו קליקים בטבעת וסובבו את הגוף עד שהחץ הזוהר יושב מתחת לקו הזוהר.',
  'baseplate-map': 'על המפה: סובבו את החוגה של מצפן הפלטה עד שקווי הכיוון מקבילים לקווי הרשת והחץ מצביע צפונה.',
  'baseplate-field': 'בשטח: סובבו את הגוף עד שהמחט האדומה יושבת בדיוק בתוך חץ הצפון ("אדום בתוך החץ").',
};

const SOURCE_LIST: (InterferenceKind | 'none')[] = ['none', 'phone', 'fence', 'vehicle', 'powerline', 'basalt'];
const SOURCE_SHORT: Record<InterferenceKind | 'none', string> = {
  none: 'ללא הפרעה',
  phone: 'טלפון/מתכת',
  rifle: 'נשק/קסדה',
  fence: 'גדר תיל',
  vehicle: 'רכב',
  powerline: 'מתח גבוה',
  basalt: 'בזלת',
};

const rad = (d: number) => (d * Math.PI) / 180;
/** Canvas angle (rad) where 0° = up (−π/2), clockwise positive. */
const cAng = (deg: number) => -Math.PI / 2 + rad(deg);

export default function CompassSim(props: CompassSimProps) {
  const [mode, setMode] = useState<CompassMode>(props.mode ?? 'field');
  const [decl, setDecl] = useState<number>(props.declination ?? ISRAEL_DECLINATION_DEG);
  const [gridAz, setGridAz] = useState<number>(props.gridAz ?? 90);
  const [source, setSource] = useState<InterferenceKind | 'none'>(props.source ?? 'none');
  const [distance, setDistance] = useState<number>(props.distance ?? 8);
  const [heading, setHeading] = useState<number>(props.heading ?? 0);
  const [bezelClicks, setBezelClicks] = useState<number>(props.bezelClicks ?? 0);
  const [night, setNight] = useState<boolean>(props.night ?? false);
  const [targetAz, setTargetAz] = useState<number>(props.targetAz ?? 126);
  const [onMap, setOnMap] = useState<boolean>(props.onMap ?? true);
  const [bezelDeg, setBezelDeg] = useState<number>(props.bezelDeg ?? 0);
  const [preset, setPreset] = useState<PresetName>(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
  const [fromPt, setFromPt] = useState<Pt>(props.from ?? [2050, 1425]);
  const [toPt, setToPt] = useState<Pt>(props.to ?? [2900, 2575]);
  const [highlightPart, setHighlightPart] = useState<HighlightPart>(props.highlightPart ?? null);

  const fromStep = useRef(false);
  const map = useMemo(() => buildMap(PRESETS[preset]), [preset]);
  const trueMapGridAz = useMemo(() => azimuth(fromPt, toPt), [fromPt[0], fromPt[1], toPt[0], toPt[1]]);

  const reset = () => {
    setMode(props.mode ?? 'field');
    setDecl(props.declination ?? ISRAEL_DECLINATION_DEG);
    setGridAz(props.gridAz ?? 90);
    setSource(props.source ?? 'none');
    setDistance(props.distance ?? 8);
    setHeading(props.heading ?? 0);
    setBezelClicks(props.bezelClicks ?? 0);
    setNight(props.night ?? false);
    setTargetAz(props.targetAz ?? 126);
    setOnMap(props.onMap ?? true);
    setBezelDeg(props.bezelDeg ?? 0);
    setPreset(props.preset && isPreset(props.preset) ? props.preset : 'ridges');
    setFromPt(props.from ?? [2050, 1425]);
    setToPt(props.to ?? [2900, 2575]);
    setHighlightPart(props.highlightPart ?? null);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        fromStep.current = true;
        if (st.mode === 'field' || st.mode === 'lensatic' || st.mode === 'baseplate') setMode(st.mode);
        if (typeof st.declination === 'number') setDecl(st.declination);
        if (typeof st.gridAz === 'number') setGridAz(st.gridAz);
        if (typeof st.source === 'string') setSource(st.source as InterferenceKind | 'none');
        if (typeof st.distance === 'number') setDistance(st.distance);
        if (typeof st.heading === 'number') setHeading(st.heading);
        if (typeof st.bezelClicks === 'number') setBezelClicks(((st.bezelClicks % 120) + 120) % 120);
        if (typeof st.night === 'boolean') setNight(st.night);
        if (typeof st.targetAz === 'number') setTargetAz(st.targetAz);
        if (typeof st.onMap === 'boolean') setOnMap(st.onMap);
        if (typeof st.bezelDeg === 'number') setBezelDeg(norm360(st.bezelDeg));
        if (typeof st.preset === 'string' && isPreset(st.preset)) setPreset(st.preset);
        if (Array.isArray(st.from)) setFromPt(st.from as unknown as Pt);
        if (Array.isArray(st.to)) setToPt(st.to as unknown as Pt);
        if (st.highlightPart === null || typeof st.highlightPart === 'string') setHighlightPart(st.highlightPart as HighlightPart);
      }),
    [],
  );

  // Derived quantities
  const deflection = source === 'none' ? 0 : magneticDeflectionDeg(source, distance);
  const magAz = gridToMagnetic(gridAz, decl);
  const bezelTargetDeg = norm360(bezelClicks * 3);
  const nightAligned = angleDiff(heading, bezelTargetDeg) <= 3;
  const targetAimed = angleDiff(heading, targetAz) <= 3;
  const baseplateMapAligned = angleDiff(bezelDeg, trueMapGridAz) <= 3;
  // In field mode, magnetic north is at 0°; orienting arrow sits at (heading - bezelDeg).
  // Aligned ("red in the shed") when heading === bezelDeg (both in magnetic space).
  const baseplateFieldAligned = angleDiff(heading, bezelDeg) <= 3;

  // Tasks
  const done = (t: string) => props.tasks?.includes(t) && markTask(`${props.id}:${t}`);
  useEffect(() => {
    if (fromStep.current) return;
    if ((source === 'vehicle' || source === 'powerline') && deflection < 2) done('safe-distance');
  }, [source, deflection]);
  useEffect(() => {
    if (fromStep.current || mode !== 'lensatic') return;
    if (!night && targetAimed) done('lensatic-sight');
    if (night && bezelClicks > 0 && nightAligned) done('lensatic-night');
  }, [mode, night, targetAimed, bezelClicks, nightAligned]);
  useEffect(() => {
    if (fromStep.current || mode !== 'baseplate') return;
    if (onMap && baseplateMapAligned) done('baseplate-map');
    if (!onMap && baseplateFieldAligned && bezelDeg > 0) done('baseplate-field');
  }, [mode, onMap, baseplateMapAligned, baseplateFieldAligned, bezelDeg]);

  // Draw function
  const draw = ({ ctx, view }: FrameInfo) => {
    const w = view.w;
    const h = view.h;
    const cx = w * 0.5;
    const cy = h * 0.52;
    const R = Math.min(w, h) * 0.34;

    if (mode === 'field') {
      ctx.fillStyle = '#f5f0e2';
      ctx.fillRect(0, 0, w, h);

      // Safe separation zone ring when source is active
      if (source !== 'none') {
        const spec = INTERFERENCE_SOURCES[source];
        const safePx = R * 1.18;
        ctx.save();
        ctx.strokeStyle = deflection >= 2 ? 'rgba(198, 47, 107, 0.35)' : 'rgba(21, 115, 71, 0.35)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, safePx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Source icon on the right at scaled radius
        const frac = Math.min(1.5, distance / spec.safeMetres);
        const srcX = cx + safePx * (0.35 + 0.65 * Math.min(1.35, frac));
        const srcY = cy;
        ctx.fillStyle = deflection >= 2 ? '#c62f6b' : '#475569';
        ctx.beginPath();
        ctx.roundRect(srcX - 18, srcY - 14, 36, 28, 6);
        ctx.fill();
        label(ctx, SOURCE_SHORT[source], srcX, srcY - 24, { size: 11, weight: 700, color: deflection >= 2 ? '#a61e4d' : '#334155' });
        label(ctx, `${distance} מ׳`, srcX, srcY + 24, { size: 10.5, weight: 600, color: '#334155' });
        ctx.restore();
      }

      // Compass housing ring
      ctx.save();
      ctx.fillStyle = '#fffdf8';
      ctx.strokeStyle = '#3d362e';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Degree ticks every 10°, bold every 30°
      for (let d = 0; d < 360; d += 10) {
        const a = cAng(d);
        const major = d % 30 === 0;
        const r0 = R - (major ? 10 : 5);
        ctx.strokeStyle = major ? '#3d362e' : '#9c9284';
        ctx.lineWidth = major ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1));
        ctx.stroke();
      }

      // Grid North arrow (vertical blue dashed)
      ctx.strokeStyle = MAP.grid;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - R - 26);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'צפון רשת 0°', cx - 44, cy - R - 18, { size: 11, weight: 700, color: MAP.grid });

      // Magnetic North direction (declination from Grid North)
      const magA = cAng(decl);
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(magA) * (R + 24), cy + Math.sin(magA) * (R + 24));
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, `צפון מגנטי (${decl >= 0 ? `+${decl}°` : `${decl}°`})`, cx + Math.cos(magA) * (R + 30) + 38, cy + Math.sin(magA) * (R + 24), {
        size: 10.5,
        weight: 700,
        color: '#b45309',
      });

      // Target azimuth ray
      const tgtA = cAng(gridAz);
      ctx.strokeStyle = MAP.overlay2;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(tgtA) * (R * 0.9), cy + Math.sin(tgtA) * (R * 0.9));
      ctx.stroke();
      // Arc from Grid North to target
      ctx.strokeStyle = 'rgba(42, 79, 122, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.42, cAng(0), tgtA);
      ctx.stroke();
      // Arc from Magnetic North to target
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.55, magA, tgtA);
      ctx.stroke();

      // Compass needle: points to Magnetic North + deflection toward source
      const needleAng = cAng(decl + deflection);
      const nLen = R * 0.76;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(needleAng + Math.PI / 2);
      // Red north half
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(0, -nLen);
      ctx.lineTo(7, 0);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      // White/slate south half
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, nLen);
      ctx.lineTo(7, 0);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Pivot cap
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
      return;
    }

    if (mode === 'lensatic') {
      ctx.fillStyle = night ? '#0e1620' : '#f3eee2';
      ctx.fillRect(0, 0, w, h);

      const glow = '#4ade80';
      const ink = night ? '#cbd5e1' : '#1f2937';
      const cX = w * 0.44;
      const cY = h * 0.53;
      const rDial = Math.min(w, h) * 0.25;

      // World horizon ring with magnetic north & target landmark
      const rHor = rDial * 1.72;
      ctx.save();
      ctx.strokeStyle = night ? 'rgba(148, 163, 184, 0.25)' : 'rgba(60, 52, 44, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cX, cY, rHor, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'צפון מגנטי', cX, cY - rHor - 10, { size: 11, weight: 700, color: night ? glow : '#b45309' });

      // Target landmark on horizon (day mode)
      if (!night) {
        const ta = cAng(targetAz);
        const tx = cX + Math.cos(ta) * rHor;
        const ty = cY + Math.sin(ta) * rHor;
        ctx.fillStyle = targetAimed ? '#157347' : MAP.overlay;
        ctx.beginPath();
        ctx.arc(tx, ty, 6.5, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, 'מטרה', tx + (Math.cos(ta) >= 0 ? 22 : -22), ty, {
          size: 11.5,
          weight: 700,
          color: targetAimed ? '#157347' : MAP.overlay,
        });
      }

      // Draw compass body rotated by `heading`
      ctx.save();
      ctx.translate(cX, cY);
      ctx.rotate(rad(heading));

      // Sighting ray extending forward from cover
      ctx.strokeStyle = night ? 'rgba(74, 222, 128, 0.35)' : targetAimed ? '#157347' : 'rgba(198, 47, 107, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(0, -rDial);
      ctx.lineTo(0, -rHor);
      ctx.stroke();
      ctx.setLineDash([]);

      // Cover (top/front) with sighting wire
      const hi = (p: HighlightPart) => highlightPart === p;
      ctx.fillStyle = night ? '#1b2633' : '#3a4a3b';
      ctx.strokeStyle = hi('wire') ? '#f59e0b' : '#1f2937';
      ctx.lineWidth = hi('wire') ? 3 : 1.8;
      ctx.beginPath();
      ctx.roundRect(-rDial * 0.42, -rDial * 1.62, rDial * 0.84, rDial * 0.52, 6);
      ctx.fill();
      ctx.stroke();
      // Window cutout inside cover + sighting wire
      ctx.fillStyle = night ? '#0f172a' : '#e7e2d3';
      ctx.fillRect(-rDial * 0.24, -rDial * 1.54, rDial * 0.48, rDial * 0.36);
      ctx.strokeStyle = hi('wire') ? '#f59e0b' : night ? '#94a3b8' : '#111827';
      ctx.lineWidth = hi('wire') ? 2.6 : 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -rDial * 1.54);
      ctx.lineTo(0, -rDial * 1.18);
      ctx.stroke();
      // Two luminous dots on cover
      ctx.fillStyle = hi('luminous') ? '#fde047' : glow;
      ctx.beginPath();
      ctx.arc(0, -rDial * 1.58, night ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.arc(0, -rDial * 1.14, night ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Rear eyepiece lens + thumb ring
      ctx.fillStyle = night ? '#1b2633' : '#3a4a3b';
      ctx.strokeStyle = hi('lens') ? '#f59e0b' : '#1f2937';
      ctx.lineWidth = hi('lens') ? 3 : 1.6;
      ctx.beginPath();
      ctx.roundRect(-rDial * 0.26, rDial * 1.04, rDial * 0.52, rDial * 0.34, 5);
      ctx.fill();
      ctx.stroke();
      // Lens glass circle
      ctx.fillStyle = night ? '#1e3a5f' : '#bae6fd';
      ctx.beginPath();
      ctx.arc(0, rDial * 1.2, rDial * 0.12, 0, Math.PI * 2);
      ctx.fill();
      // Thumb ring
      ctx.strokeStyle = hi('thumb') ? '#f59e0b' : '#4b5563';
      ctx.lineWidth = hi('thumb') ? 4.5 : 3;
      ctx.beginPath();
      ctx.ellipse(0, rDial * 1.58, rDial * 0.28, rDial * 0.2, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Main compass housing + serrated bezel ring
      ctx.fillStyle = night ? '#16202b' : '#2d3b2e';
      ctx.strokeStyle = hi('bezel') ? '#f59e0b' : '#111827';
      ctx.lineWidth = hi('bezel') ? 3.5 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, rDial * 1.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Fixed black index line on glass (points to front = 0 in body coords)
      ctx.strokeStyle = night ? '#64748b' : '#111827';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -rDial * 1.08);
      ctx.lineTo(0, -rDial * 0.72);
      ctx.stroke();

      // Floating magnetic dial: stays aligned with Magnetic North! So rotate by -heading inside body coords
      ctx.save();
      ctx.rotate(-rad(heading));
      ctx.fillStyle = night ? '#0b1118' : '#18181b';
      ctx.strokeStyle = hi('dial') ? '#f59e0b' : '#3f3f46';
      ctx.lineWidth = hi('dial') ? 2.5 : 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, rDial * 0.94, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Dial ticks (degrees red inner, mils white outer)
      if (!night) {
        for (let d = 0; d < 360; d += 15) {
          const a = cAng(d);
          ctx.strokeStyle = d % 90 === 0 ? '#ef4444' : 'rgba(239, 68, 68, 0.55)';
          ctx.lineWidth = d % 90 === 0 ? 1.8 : 0.9;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rDial * 0.62, Math.sin(a) * rDial * 0.62);
          ctx.lineTo(Math.cos(a) * rDial * 0.76, Math.sin(a) * rDial * 0.76);
          ctx.stroke();
        }
        ctx.fillStyle = '#e5e7eb';
        ctx.font = '700 10px Heebo, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('E', rDial * 0.78, 0);
        ctx.fillText('S', 0, rDial * 0.78);
        ctx.fillText('W', -rDial * 0.78, 0);
      }

      // Glowing Magnetic North arrow on the floating dial
      ctx.fillStyle = night || hi('luminous') ? glow : '#facc15';
      ctx.beginPath();
      ctx.moveTo(0, -rDial * 0.82);
      ctx.lineTo(7, -rDial * 0.35);
      ctx.lineTo(2.5, -rDial * 0.35);
      ctx.lineTo(2.5, rDial * 0.25);
      ctx.lineTo(-2.5, rDial * 0.25);
      ctx.lineTo(-2.5, -rDial * 0.35);
      ctx.lineTo(-7, -rDial * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Rotating bezel's short luminous line: rotated CCW by bezelClicks * 3° from front index!
      ctx.save();
      ctx.rotate(-rad(bezelTargetDeg));
      ctx.strokeStyle = hi('bezel') || hi('luminous') ? '#fde047' : glow;
      ctx.lineWidth = night ? 4 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -rDial * 1.06);
      ctx.lineTo(0, -rDial * 0.76);
      ctx.stroke();
      ctx.restore();

      ctx.restore(); // end compass body

      // Lens magnifier inset (right side): shows the exact reading under the index line
      const lx = w * 0.83;
      const ly = h * 0.53;
      const lr = Math.min(w, h) * 0.14;
      ctx.save();
      ctx.fillStyle = night ? '#0f172a' : '#18181b';
      ctx.strokeStyle = highlightPart === 'lens' ? '#f59e0b' : night ? glow : '#4b5563';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Fixed index line inside lens
      ctx.strokeStyle = night ? glow : '#ef4444';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lx, ly - lr + 4);
      ctx.lineTo(lx, ly - lr * 0.35);
      ctx.stroke();
      ctx.fillStyle = night ? glow : '#f87171';
      ctx.font = '700 17px Heebo, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(heading)}°`, lx, ly + 2);
      ctx.fillStyle = night ? '#94a3b8' : '#e5e7eb';
      ctx.font = '600 11px Heebo, system-ui, sans-serif';
      ctx.fillText(`${Math.round(degToMils(heading))} אלפיות`, lx, ly + 22);
      label(ctx, 'מבט בעדשה', lx, ly - lr - 12, { size: 11, weight: 700, color: ink });
      ctx.restore();
      ctx.restore();
      return;
    }

    // mode === 'baseplate'
    if (onMap) {
      // Draw generated map zoomed cleanly around midpoint of fromPt & toPt
      const midX = (fromPt[0] + toPt[0]) / 2;
      const midY = (fromPt[1] + toPt[1]) / 2;
      const span = Math.max(2200, Math.hypot(toPt[0] - fromPt[0], toPt[1] - fromPt[1]) * 1.9);
      const v: View = { ...view, ppm: w / span, ox: midX, oy: midY };
      drawMap(ctx, v, map, { ...ALL_LAYERS, hillshade: true });

      const [ax, ay] = toScreen(v, fromPt[0], fromPt[1]);
      const [bx, by] = toScreen(v, toPt[0], toPt[1]);
      marker(ctx, ax, ay, 'א', '#1d4ed8');
      marker(ctx, bx, by, 'ב', MAP.overlay);

      // Draw translucent baseplate compass aligned from א → ב
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      drawBaseplateOverlay(ctx, mx, my, Math.min(w, h) * 0.22, trueMapGridAz, bezelDeg, decl, true, highlightPart, baseplateMapAligned);
    } else {
      // Field mode: compass rotates with `heading`, magnetic north fixed at top (0° magnetic)
      ctx.fillStyle = '#f3eee2';
      ctx.fillRect(0, 0, w, h);
      label(ctx, 'צפון מגנטי', cx, 22, { size: 12, weight: 700, color: '#b45309' });
      drawBaseplateOverlay(ctx, cx, cy, Math.min(w, h) * 0.24, heading, bezelDeg, 0, false, highlightPart, baseplateFieldAligned);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 4, worldHeight: 3, animate: false });
  useEffect(invalidate, [mode, decl, gridAz, source, distance, heading, bezelClicks, night, targetAz, onMap, bezelDeg, preset, fromPt, toPt, highlightPart]);

  // Dragging canvas rotates heading (lensatic/baseplate-field) or bezel (baseplate-map)
  const drag = useRef<{ x: number; y: number; val0: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if (mode === 'field') return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const val0 = mode === 'baseplate' && onMap ? bezelDeg : heading;
    drag.current = { x: e.clientX, y: e.clientY, val0 };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    fromStep.current = false;
    const dx = e.clientX - d.x;
    const next = norm360(Math.round(d.val0 + dx * 0.6));
    if (mode === 'baseplate' && onMap) setBezelDeg(next);
    else setHeading(next);
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const readout = (
    <p>
      {mode === 'field' && (
        <>
          <span>אזימוט רשת: </span>
          <b data-readout="grid-az">
            <bdi dir="ltr">{Math.round(gridAz)}°</bdi>
          </b>
          <span> · סטייה מגנטית: </span>
          <b>
            <bdi dir="ltr">{decl >= 0 ? `${decl}° מזרחה` : `${Math.abs(decl)}° מערבה`}</bdi>
          </b>
          <span> · אזימוט מגנטי: </span>
          <b data-readout="mag-az">
            <bdi dir="ltr">{Math.round(magAz)}°</bdi>
          </b>
          {source !== 'none' && (
            <>
              <span> · הפרעה ({SOURCE_SHORT[source]}, {distance} מ׳): </span>
              <span class={`compass-badge ${deflection >= 2 ? 'warn' : 'ok'}`} data-readout="deflection">
                סטייה <bdi dir="ltr">{deflection.toFixed(1)}°</bdi>{' '}
                {deflection >= 2 ? `(מרחק בטוח: ${INTERFERENCE_SOURCES[source].safeMetres} מ׳)` : '(מרחק בטוח)'}
              </span>
            </>
          )}
        </>
      )}
      {mode === 'lensatic' && (
        <>
          <span>כיוון המצפן (מגנטי): </span>
          <b data-readout="lensatic-heading">
            <bdi dir="ltr">{Math.round(heading)}°</bdi>
          </b>
          <span> (</span>
          <b>
            <bdi dir="ltr">{Math.round(degToMils(heading))}</bdi> אלפיות
          </b>
          <span>) · קליקים בטבעת: </span>
          <b data-readout="clicks">
            <bdi dir="ltr">{bezelClicks}</bdi> (×3° = <bdi dir="ltr">{bezelTargetDeg}°</bdi>)
          </b>
          {night ? (
            <>
              <span> · </span>
              <span class={`compass-badge ${nightAligned ? 'ok' : 'info'}`}>
                {nightAligned ? 'מיושר בלילה: החץ הזוהר מתחת לקו!' : `סובבו את הגוף אל ${bezelTargetDeg}°`}
              </span>
            </>
          ) : (
            <>
              <span> · </span>
              <span class={`compass-badge ${targetAimed ? 'ok' : 'info'}`}>
                {targetAimed ? `המטרה על הכוונת (${targetAz}° מגנטי / ${Math.round(magneticToGrid(targetAz, decl))}° רשת)` : 'כוונו את חוט הכוונת אל המטרה'}
              </span>
            </>
          )}
        </>
      )}
      {mode === 'baseplate' && (
        <>
          <span>חוגה: </span>
          <b data-readout="bezel-deg">
            <bdi dir="ltr">{Math.round(bezelDeg)}°</bdi>
          </b>
          {onMap ? (
            <>
              <span> · אזימוט רשת א→ב: </span>
              <b>
                <bdi dir="ltr">{Math.round(trueMapGridAz)}°</bdi>
              </b>
              <span> · </span>
              <span class={`compass-badge ${baseplateMapAligned ? 'ok' : 'info'}`}>
                {baseplateMapAligned
                  ? `מיושר לקווי הרשת! למגנטי הפחיתו ${decl}° → ${Math.round(gridToMagnetic(bezelDeg, decl))}°`
                  : 'סובבו את החוגה עד שקווי הכיוון מקבילים לקווי הרשת (חץ לצפון)'}
              </span>
            </>
          ) : (
            <>
              <span> · כיוון גוף (מגנטי): </span>
              <b>
                <bdi dir="ltr">{Math.round(heading)}°</bdi>
              </b>
              <span> · </span>
              <span class={`compass-badge ${baseplateFieldAligned ? 'ok' : 'info'}`}>
                {baseplateFieldAligned ? 'אדום בתוך החץ! חץ ההתקדמות מורה ליעד.' : 'סובבו את הגוף עד שהמחט האדומה בתוך חץ הצפון'}
              </span>
            </>
          )}
        </>
      )}
    </p>
  );

  const controls = (
    <>
      {mode === 'field' && (
        <>
          <Slider
            label="סטייה מגנטית (ישראל ≈ 5°+ מזרחה)"
            value={decl}
            min={-15}
            max={15}
            step={1}
            format={(v) => (v === 0 ? '0°' : v > 0 ? `${v}° מזרחה` : `${Math.abs(v)}° מערבה`)}
            onChange={(v) => ((fromStep.current = false), setDecl(v))}
          />
          <Slider
            label="אזימוט רשת (במפה)"
            value={gridAz}
            min={0}
            max={355}
            step={5}
            format={(v) => `${v}°`}
            onChange={(v) => ((fromStep.current = false), setGridAz(v))}
          />
          <div class="group" role="group" aria-label="מקור הפרעה מגנטית">
            {SOURCE_LIST.map((s) => (
              <Toggle
                key={s}
                label={SOURCE_SHORT[s]}
                on={source === s}
                onChange={() => {
                  fromStep.current = false;
                  setSource(s);
                  if (s !== 'none') setDistance(Math.max(0.2, Math.round(INTERFERENCE_SOURCES[s].safeMetres * 0.4 * 10) / 10));
                }}
              />
            ))}
          </div>
          {source !== 'none' && (
            <Slider
              label={`מרחק ממקור ההפרעה (${SOURCE_SHORT[source]})`}
              value={distance}
              min={source === 'phone' || source === 'rifle' ? 0.1 : 1}
              max={INTERFERENCE_SOURCES[source].maxSlider}
              step={source === 'phone' || source === 'rifle' ? 0.1 : 1}
              format={(v) => `${v} מ׳`}
              onChange={(v) => ((fromStep.current = false), setDistance(v))}
            />
          )}
        </>
      )}
      {mode === 'lensatic' && (
        <>
          <Slider
            label="סיבוב הגוף והמצפן (כיוון הכוונת)"
            value={heading}
            min={0}
            max={359}
            step={1}
            format={(v) => `${v}°`}
            onChange={(v) => ((fromStep.current = false), setHeading(v))}
          />
          <div class="group" role="group" aria-label="טבעת קליקים ומצב לילה">
            <Toggle label={night ? 'מצב לילה (זוהר)' : 'מצב יום'} on={night} onChange={(v) => ((fromStep.current = false), setNight(v))} />
            <button type="button" class="toggle" onClick={() => ((fromStep.current = false), setBezelClicks((c) => (c + 1) % 120))}>
              +1 קליק (3° נגד השעון)
            </button>
            <button type="button" class="toggle" onClick={() => ((fromStep.current = false), setBezelClicks((c) => (c + 10) % 120))}>
              +10 קליקים (30°)
            </button>
            <button type="button" class="toggle" onClick={() => ((fromStep.current = false), setBezelClicks((c) => (c + 119) % 120))}>
              −1 קליק
            </button>
            <button type="button" class="toggle" onClick={() => ((fromStep.current = false), setBezelClicks(0))}>
              איפוס קליקים
            </button>
          </div>
          {night && (
            <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: 'var(--ink-2)' }}>
              {(() => {
                const plan = lensaticClicks(bezelTargetDeg);
                return `כדי לכוון ל-${bezelTargetDeg}° בחושך: ${plan.clicks} קליקים ${plan.direction === 'ccw' ? 'נגד כיוון השעון' : 'בכיוון השעון'}.`;
              })()}
            </p>
          )}
        </>
      )}
      {mode === 'baseplate' && (
        <>
          <div class="group" role="group" aria-label="שלב עבודה במצפן פלטה">
            <Toggle label="1. על המפה (מדידת אזימוט)" on={onMap} onChange={() => ((fromStep.current = false), setOnMap(true))} />
            <Toggle label="2. בשטח (אדום בתוך החץ)" on={!onMap} onChange={() => ((fromStep.current = false), setOnMap(false))} />
            {!onMap && (
              <button
                type="button"
                class="toggle"
                onClick={() => ((fromStep.current = false), setBezelDeg(Math.round(gridToMagnetic(bezelDeg, decl))))}
              >
                תקן סטייה (−{decl}°)
              </button>
            )}
          </div>
          <Slider
            label="סיבוב החוגה (אזימוט על קו הקריאה)"
            value={bezelDeg}
            min={0}
            max={359}
            step={1}
            format={(v) => `${v}°`}
            onChange={(v) => ((fromStep.current = false), setBezelDeg(v))}
          />
          {!onMap && (
            <Slider
              label="סיבוב הגוף בשטח"
              value={heading}
              min={0}
              max={359}
              step={1}
              format={(v) => `${v}°`}
              onChange={(v) => ((fromStep.current = false), setHeading(v))}
            />
          )}
        </>
      )}
    </>
  );

  const tasks: TaskDef[] = (props.tasks ?? []).filter((t) => TASKS[t]).map((t) => ({ id: t, label: TASKS[t] }));
  const live =
    mode === 'field'
      ? `אזימוט רשת ${gridAz} מעלות, אזימוט מגנטי ${Math.round(magAz)} מעלות, סטייה מהפרעה ${deflection.toFixed(1)} מעלות`
      : mode === 'lensatic'
        ? `מצפן עדשה בכיוון ${heading} מעלות, ${bezelClicks} קליקים`
        : `מצפן פלטה חוגה ${bezelDeg} מעלות, ${onMap ? 'על המפה' : `בשטח כיוון ${heading} מעלות`}`;

  return (
    <div class={`compass-sim ${mode === 'lensatic' && night ? 'night' : ''}`}>
      <SimShell
        fig={props.id}
        label={props.alt ?? 'סימולטור מצפן אינטראקטיבי'}
        canvasRef={canvasRef}
        aspect={4 / 3}
        readout={readout}
        controls={controls}
        tasks={tasks}
        live={live}
        onReset={reset}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        cursor={mode === 'field' ? 'default' : 'grab'}
      />
    </div>
  );
}

/** Draws a translucent baseplate compass centred at (cx, cy) oriented at `plateAngle` deg clockwise from top. */
function drawBaseplateOverlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rHousing: number,
  plateAngle: number,
  bezelDeg: number,
  needleWorldDeg: number,
  onMap: boolean,
  highlightPart: HighlightPart,
  aligned: boolean,
) {
  const hi = (p: HighlightPart) => highlightPart === p;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rad(plateAngle));

  // Transparent rectangular baseplate
  const bpW = rHousing * 2.25;
  const bpTop = -rHousing * 2.15;
  const bpBot = rHousing * 1.35;
  ctx.fillStyle = onMap ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.72)';
  ctx.strokeStyle = hi('baseplate') ? '#f59e0b' : '#334155';
  ctx.lineWidth = hi('baseplate') ? 3.2 : 1.8;
  ctx.beginPath();
  ctx.roundRect(-bpW / 2, bpTop, bpW, bpBot - bpTop, 10);
  ctx.fill();
  ctx.stroke();

  // Scale ruler ticks along left edge of baseplate
  ctx.strokeStyle = hi('scale') ? '#f59e0b' : '#475569';
  ctx.lineWidth = hi('scale') ? 2 : 1;
  for (let y = bpTop + 14; y < bpBot - 10; y += 10) {
    ctx.beginPath();
    ctx.moveTo(-bpW / 2, y);
    ctx.lineTo(-bpW / 2 + (y % 20 === 0 ? 10 : 6), y);
    ctx.stroke();
  }

  // Direction-of-travel arrow (front of baseplate)
  ctx.strokeStyle = hi('travel') ? '#f59e0b' : aligned ? '#157347' : '#dc2626';
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = hi('travel') ? 4 : 2.8;
  ctx.beginPath();
  ctx.moveTo(0, -rHousing * 1.15);
  ctx.lineTo(0, bpTop + 14);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, bpTop + 8);
  ctx.lineTo(-7, bpTop + 21);
  ctx.lineTo(7, bpTop + 21);
  ctx.closePath();
  ctx.fill();

  // Rotating bezel housing (rotated CCW by bezelDeg so `bezelDeg` sits at the front index line!)
  ctx.save();
  ctx.rotate(-rad(bezelDeg));

  // Bezel circle
  ctx.fillStyle = 'rgba(255, 253, 245, 0.45)';
  ctx.strokeStyle = hi('bezel') ? '#f59e0b' : '#1e293b';
  ctx.lineWidth = hi('bezel') ? 3.2 : 2;
  ctx.beginPath();
  ctx.arc(0, 0, rHousing, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Parallel orienting (meridian) lines inside housing
  ctx.strokeStyle = hi('orienting') ? '#f59e0b' : aligned && onMap ? '#157347' : 'rgba(220, 38, 38, 0.55)';
  ctx.lineWidth = hi('orienting') ? 2.4 : 1.3;
  for (const xOff of [-0.52, -0.26, 0.26, 0.52]) {
    const x = xOff * rHousing;
    const ySpan = Math.sqrt(Math.max(0, rHousing * rHousing - x * x)) * 0.85;
    ctx.beginPath();
    ctx.moveTo(x, -ySpan);
    ctx.lineTo(x, ySpan);
    ctx.stroke();
  }

  // Orienting arrow ("the shed" / חץ הצפון בתוך החוגה) pointing to N of housing
  ctx.strokeStyle = hi('orienting') ? '#f59e0b' : aligned ? '#157347' : '#dc2626';
  ctx.lineWidth = hi('orienting') ? 3 : 2.2;
  ctx.beginPath();
  ctx.moveTo(0, rHousing * 0.45);
  ctx.lineTo(0, -rHousing * 0.65);
  ctx.moveTo(-10, -rHousing * 0.38);
  ctx.lineTo(0, -rHousing * 0.72);
  ctx.lineTo(10, -rHousing * 0.38);
  ctx.stroke();

  // Degree ticks & cardinal letters on bezel
  for (let d = 0; d < 360; d += 15) {
    const a = cAng(d);
    const major = d % 45 === 0;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = major ? 1.5 : 0.8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (rHousing - (major ? 8 : 4)), Math.sin(a) * (rHousing - (major ? 8 : 4)));
    ctx.lineTo(Math.cos(a) * rHousing, Math.sin(a) * rHousing);
    ctx.stroke();
  }
  ctx.fillStyle = '#1e293b';
  ctx.font = '700 11px Heebo, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -rHousing * 0.84);
  ctx.fillText('E', rHousing * 0.84, 0);
  ctx.fillText('S', 0, rHousing * 0.84);
  ctx.fillText('W', -rHousing * 0.84, 0);
  ctx.restore();

  // Magnetic needle (in world space, points to needleWorldDeg; relative to baseplate: needleWorldDeg - plateAngle)
  ctx.save();
  ctx.rotate(rad(needleWorldDeg - plateAngle));
  const nl = rHousing * 0.72;
  ctx.fillStyle = hi('needle') ? '#f59e0b' : '#dc2626';
  ctx.beginPath();
  ctx.moveTo(0, -nl);
  ctx.lineTo(5.5, 0);
  ctx.lineTo(-5.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, nl);
  ctx.lineTo(5.5, 0);
  ctx.lineTo(-5.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Front index line marker
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(0, -rHousing - 2);
  ctx.lineTo(-5, -rHousing - 11);
  ctx.lineTo(5, -rHousing - 11);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

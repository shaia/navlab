/**
 * The military mode of RouteBuilder (chapter 9): the panel under the map and the drawing it needs.
 *
 *   MilitaryPanel     the points table (מס׳ נ.צ, תיאור, נ״צ, אזימוט מגנטי in degrees and mils, distance, estimated
 *                     time, a נקודת בקרה checkbox), the cut-off (שעת גג) and safety cut-off (שעת גג בטיחותית),
 *                     the conflicts of the route with the training areas, the safety-overlay toggle and its text box.
 *   milFacts          every number the panel shows, in one object (also read by the tasks in RouteBuilder).
 *   drawConflicts     the stretches of legs that lie inside an area, drawn red over the legs.
 *   drawSafetySheet   the safety overlay (שקף בטיחות) on the map canvas: a blank sheet with the grid, the sector
 *                     boundary, the areas, the route and its numbered points [IDF011 §1כה, §13ג(2)].
 *
 * The estimated time of each point is the course's own: Naismith × factor. The IDF paces serve only the cut-off
 * (src/terrain/military.ts); the panel labels each time with what it is for.
 *
 * The state, props and step keys are described in the header of RouteBuilder.tsx (mode 'military').
 */

import type { ComponentChildren } from 'preact';
import { Toggle } from '~/sims/core/SimShell';
import { toScreen, type View } from '~/sims/core/canvas';
import type { GeneratedMap } from '~/terrain/map';
import type { Pt } from '~/terrain/geo';
import { parseClock, subPolyline, type LegFacts, type RoutePlan } from '~/terrain/route';
import {
  describeConflicts,
  cutoff,
  pointTable,
  roundMils,
  safetyCutoff,
  trainingAreas,
  type CutoffResult,
  type PointRow,
  type RouteConflicts,
} from '~/terrain/military';
import { drawMap, scr, type Layers } from '~/sims/map/draw';
import { MAP, label, strokePath } from '~/sims/map/symbols';

/** A sector (גבולות גזרה): a polygon of 3 or more points, or two points: the south-west and north-east corners of a rectangle. */
export type SectorInit = Pt[];

export interface OverlayText {
  names?: string;
  team?: string;
  phone?: string;
}

export interface MilState {
  /** numbers (1-based) of the points marked as control points */
  controls: number[];
  night: boolean;
  heavy: boolean;
  /** minutes of rest in the cut-off, and of halt at each control point in the table */
  breaks: number;
  /** minutes for heat or cold in the cut-off */
  extra: number;
  /** the safety overlay is shown instead of the map */
  overlay: boolean;
  /** what the learner typed as the cut-off */
  cutInput: string;
}

export interface MilInit {
  controls?: number[];
  night?: boolean;
  heavy?: boolean;
  breaks?: number;
  extra?: number;
  overlay?: boolean;
}

export const initMil = (p: MilInit): MilState => ({
  controls: p.controls ?? [],
  night: p.night ?? false,
  heavy: p.heavy ?? false,
  breaks: p.breaks ?? 0,
  extra: p.extra ?? 0,
  overlay: p.overlay ?? false,
  cutInput: '',
});

export interface MilFacts {
  /** the start time parses */
  startOk: boolean;
  rows: PointRow[];
  /** the route's own length, metres */
  lengthM: number;
  /** the longest route for the safety cut-off: this route or the `longest` prop, metres */
  longestM: number;
  cut: CutoffResult | null;
  safety: { longestM: number; cutoff: string; safety: string } | null;
  /** the cut-off in minutes after midnight, for the learner's answer */
  cutMin: number | null;
  /** Naismith minutes of the whole route (× factor), for the side-by-side comparison */
  naismithMin: number;
}

/** Everything the panel shows. `routeMinutes` is the route's Naismith time × factor, without halts. */
export function milFacts(map: GeneratedMap, plan: RoutePlan, lengthM: number, routeMinutes: number, mil: MilState, startTime: string, factor: number, longest: number | undefined): MilFacts {
  const start = parseClock(startTime);
  const startOk = start !== null;
  const rows = plan.points.length ? pointTable(map, plan, { start: startOk ? startTime : '00:00', factor, controls: mil.controls, breaksMin: mil.breaks }) : [];
  const longestM = Math.max(lengthM, longest ?? 0);
  // `breaks` is the halt at each control point (not the first or last point, as in pointTable); the cut-off adds every halt
  const halts = rows.filter((r) => r.control && r.n > 1 && r.n < rows.length).length;
  const opts = { night: mil.night, heavy: mil.heavy, start: startTime, breaksMin: mil.breaks * halts, extraMin: mil.extra };
  const have = startOk && plan.points.length >= 2;
  const cut = have ? cutoff({ ...opts, lengthM }) : null;
  const safety = have ? safetyCutoff([{ lengthM }, { lengthM: longestM }], opts) : null;
  return { startOk, rows, lengthM, longestM, cut, safety, cutMin: cut ? parseClock(cut.cutoff) : null, naismithMin: routeMinutes };
}

/** Does what the learner typed equal the cut-off, to within one minute (round the clock)? */
export function cutoffMatches(input: string, cutMin: number | null): boolean {
  const t = parseClock(input);
  if (t === null || cutMin === null) return false;
  const d = Math.abs(t - cutMin);
  return Math.min(d, 1440 - d) <= 1;
}

/** The corners of a sector as a polygon (two points are the opposite corners of a rectangle). */
export function sectorPolygon(sector: SectorInit | undefined): Pt[] | null {
  if (!sector || sector.length < 2) return null;
  if (sector.length === 2) {
    const [a, b] = sector;
    return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
  }
  return sector;
}

// ---------------------------------------------------------------------------------------------------------------
// drawing

const C_ROUTE = MAP.overlay2;
const C_BAD = '#dc2626';
const C_SECTOR = '#14532d';

const NONE: Layers = {
  cover: false,
  contours: false,
  contourLabels: false,
  water: false,
  ways: false,
  villages: false,
  points: false,
  heights: false,
  names: false,
  grid: true,
  gridLabels: true,
  hillshade: false,
  divides: false,
  areas: true,
  trails: false,
};

function strokeClosed(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.stroke();
}

/** The sector boundary as a dashed outline with its label. */
export function drawSector(ctx: CanvasRenderingContext2D, v: View, sector: Pt[]) {
  ctx.save();
  ctx.strokeStyle = C_SECTOR;
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 6]);
  ctx.lineJoin = 'round';
  strokeClosed(ctx, scr(v, sector));
  ctx.restore();
  const top = sector.reduce((a, p) => (p[1] > a[1] ? p : a), sector[0]);
  const [x, y] = toScreen(v, top[0], top[1]);
  label(ctx, 'גבול גזרה', x, y + 12, { size: 12, weight: 700, color: C_SECTOR });
}

/** The legs' stretches inside an area, in red over the route. */
export function drawConflicts(ctx: CanvasRenderingContext2D, v: View, legs: readonly LegFacts[], mc: RouteConflicts) {
  mc.legs.forEach((lc, i) => {
    const leg = legs[i];
    if (!leg) return;
    for (const sp of lc.spans) {
      const pts = scr(v, subPolyline(leg.path, sp.from, sp.to));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 9;
      strokePath(ctx, pts);
      ctx.strokeStyle = C_BAD;
      ctx.lineWidth = 5;
      strokePath(ctx, pts);
      ctx.restore();
    }
  });
}

/** Numbered points: a circle, a square for a control point; the first one filled. */
export function drawNumbered(ctx: CanvasRenderingContext2D, v: View, points: readonly Pt[], controls: readonly number[], flagged: ReadonlySet<number>) {
  points.forEach((p, i) => {
    const [x, y] = toScreen(v, p[0], p[1]);
    const col = flagged.has(i) ? C_BAD : C_ROUTE;
    ctx.save();
    ctx.fillStyle = i === 0 ? col : '#fff';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (controls.includes(i + 1)) ctx.rect(x - 8, y - 8, 16, 16);
    else ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    label(ctx, String(i + 1), x + 14, y - 13, { size: 13, weight: 700, color: col });
  });
}

/** The safety overlay: a blank sheet with the grid, the sector, the areas, the route and its numbered points. */
export function drawSafetySheet(ctx: CanvasRenderingContext2D, v: View, map: GeneratedMap, o: { sector: Pt[] | null; legs: readonly LegFacts[]; points: readonly Pt[]; controls: readonly number[]; mc: RouteConflicts | null }) {
  drawMap(ctx, v, map, NONE);
  if (o.sector) drawSector(ctx, v, o.sector);
  for (const l of o.legs) {
    ctx.save();
    ctx.strokeStyle = C_ROUTE;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    strokePath(ctx, scr(v, l.path));
    ctx.restore();
  }
  if (o.mc) drawConflicts(ctx, v, o.legs, o.mc);
  drawNumbered(ctx, v, o.points, o.controls, new Set(o.mc?.points.filter((p) => p.inside.length || p.underBuffer).map((p) => p.index) ?? []));
}

// ---------------------------------------------------------------------------------------------------------------
// the panel

const bd = (s: string | number) => <bdi dir="ltr">{s}</bdi>;
const fmtHM = (minutes: number) => {
  const r = Math.round(minutes);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
};
const fmtKm = (m: number) => `${(m / 1000).toFixed(1)} ק״מ`;

export interface MilitaryPanelProps {
  map: GeneratedMap;
  facts: MilFacts;
  conflicts: RouteConflicts | null;
  mil: MilState;
  startTime: string;
  overlayText?: OverlayText;
  hasSector: boolean;
  onStartTime: (s: string) => void;
  onMil: (patch: Partial<MilState>) => void;
}

function NumberField(p: { label: string; value: number; onChange: (n: number) => void; max?: number }): ComponentChildren {
  return (
    <label class="route-time">
      <span>{p.label}</span>
      <input
        type="text"
        inputMode="numeric"
        dir="ltr"
        class="route-in route-in-time"
        value={String(p.value)}
        aria-label={p.label}
        onInput={(e) => {
          const n = Number((e.target as HTMLInputElement).value.replace(/[^\d]/g, ''));
          p.onChange(Number.isFinite(n) ? Math.min(n, p.max ?? 600) : 0);
        }}
      />
    </label>
  );
}

export function MilitaryPanel(p: MilitaryPanelProps) {
  const { facts: f, mil, conflicts } = p;
  const areas = trainingAreas(p.map);
  const lines = conflicts ? describeConflicts(conflicts, areas) : [];
  const last = f.rows.length;
  const ready = f.rows.length >= 2;
  const cutOk = cutoffMatches(mil.cutInput, f.cutMin);
  const typed = mil.cutInput.trim() !== '';
  const toggleControl = (n: number) => p.onMil({ controls: mil.controls.includes(n) ? mil.controls.filter((c) => c !== n) : [...mil.controls, n].sort((a, b) => a - b) });

  return (
    <div class="route-mil">
      {!ready ? (
        <p class="route-empty">לחצו על המפה כדי להוסיף את נקודת הציר הראשונה, ואחר כך את הבאות.</p>
      ) : (
        <div class="route-table-wrap" tabIndex={0} role="region" aria-label="טבלת נקודות ציר">
          <table class="route-table">
            <thead>
              <tr>
                <th scope="col">מס׳ נ.צ</th>
                <th scope="col">תיאור</th>
                <th scope="col">נ״צ</th>
                <th scope="col">אזימוט מגנטי (° · אלפיות)</th>
                <th scope="col">מרחק (מ׳)</th>
                <th scope="col">זמן משוער (נייסמית)</th>
                <th scope="col">נ.ב</th>
              </tr>
            </thead>
            <tbody>
              {f.rows.map((r) => (
                <tr key={r.n} data-point={r.n}>
                  <th scope="row" data-field="n">
                    {r.n}
                  </th>
                  <td data-field="label">{r.label}</td>
                  <td data-field="ref">{bd(r.ref)}</td>
                  <td data-field="mag">{r.magAz === undefined ? '—' : bd(`${Math.round(r.magAz) % 360}° · ${roundMils(r.magMils!) % 6400}`)}</td>
                  <td data-field="legM">{r.legM === undefined ? '—' : bd(Math.round(r.legM))}</td>
                  <td data-field="eta">
                    <b data-readout="eta" data-n={r.n} data-minutes={Math.round(r.etaMin)}>
                      {bd(r.eta)}
                    </b>
                  </td>
                  <td data-field="control">
                    {r.n === 1 || r.n === last ? (
                      <span>{r.n === 1 ? 'נ.ה' : 'נ.ס'}</span>
                    ) : (
                      <input
                        type="checkbox"
                        checked={r.control}
                        aria-label={`נקודה ${r.n}: נקודת בקרה`}
                        data-point={r.n}
                        onChange={() => toggleControl(r.n)}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p class="route-note">אלפיות: 6400 במעגל, מעלה אחת היא כ-17.8 אלפיות. הזמן המשוער הוא הערכה של הקורס (נייסמית כפול גורם, וכן עצירה בכל נקודת בקרה).</p>

      <div class="route-block">
        <h4>שעת גג</h4>
        <div class="group" role="group" aria-label="חישוב שעת גג">
          <label class="route-time">
            <span>שעת יציאה</span>
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              class="route-in route-in-time"
              value={p.startTime}
              placeholder="HH:MM"
              aria-label="שעת יציאה, בצורה 20:00"
              onInput={(e) => p.onStartTime((e.target as HTMLInputElement).value)}
            />
          </label>
          <Toggle label="יום" on={!mil.night} onChange={() => p.onMil({ night: false })} />
          <Toggle label="לילה" on={mil.night} onChange={() => p.onMil({ night: true })} />
          <Toggle label="משא עד 40% ממשקל הגוף" on={!mil.heavy} onChange={() => p.onMil({ heavy: false })} />
          <Toggle label="משא מעל 40% ממשקל הגוף" on={mil.heavy} onChange={() => p.onMil({ heavy: true })} />
        </div>
        <div class="group" role="group" aria-label="הפסקות ותוספת">
          <NumberField label="עצירה בכל נקודת בקרה (דק׳)" value={mil.breaks} onChange={(n) => p.onMil({ breaks: n })} />
          <NumberField label="תוספת חום או קור (דק׳)" value={mil.extra} onChange={(n) => p.onMil({ extra: n })} />
        </div>
        {!f.startOk && <p><span class="route-badge warn">כתבו שעת יציאה בצורה 20:00.</span></p>}
        {f.startOk && f.cut && f.safety && (
          <>
            <p>
              <span>אורך הציר: </span>
              <b data-readout="route-length" data-metres={Math.round(f.lengthM)}>
                {fmtKm(f.lengthM)}
              </b>
              <span> · קצב לחישוב שעת גג בלבד: </span>
              <b data-readout="idf-pace" data-kmh={f.cut.paceKmh}>
                {bd(f.cut.paceKmh)} קמ״ש
              </b>
              <span> · זמן הליכה בקצב הזה: </span>
              <b data-readout="idf-minutes" data-minutes={Math.round(f.cut.walkMin)}>
                {bd(fmtHM(f.cut.walkMin))} שע׳
              </b>
            </p>
            <p>
              <span>לתכנון הציר, זמן הליכה לפי נייסמית: </span>
              <b data-readout="naismith-minutes" data-minutes={Math.round(f.naismithMin)}>
                {bd(fmtHM(f.naismithMin))} שע׳
              </b>
            </p>
            <p>
              <span>שעת גג (יציאה + הליכה + הפסקות + תוספת): </span>
              <b data-readout="cutoff" data-minutes={f.cutMin ?? ''}>
                {bd(f.cut.cutoff)}
              </b>
            </p>
            <p>
              <span>שעת גג בטיחותית (הציר הארוך ביותר, {fmtKm(f.safety.longestM)}, ועוד שעה): </span>
              <b data-readout="safety-cutoff" data-minutes={parseClock(f.safety.safety) ?? ''}>
                {bd(f.safety.safety)}
              </b>
            </p>
            <label class="route-time">
              <span>שעת הגג שחישבתם</span>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                class={`route-in route-in-time ${typed ? (cutOk ? 'ok' : 'bad') : ''}`}
                value={mil.cutInput}
                placeholder="HH:MM"
                aria-label="שעת הגג שחישבתם, בצורה 01:30"
                data-field="cutoff-input"
                onInput={(e) => p.onMil({ cutInput: (e.target as HTMLInputElement).value })}
              />
            </label>
            {typed && (
              <span class={`route-badge ${cutOk ? 'ok' : 'warn'}`} data-readout="cutoff-check" data-ok={cutOk ? '1' : '0'}>
                {cutOk ? '✓ שעת הגג נכונה' : '✗ לא תואם: בדקו את הקצב, ההפסקות והתוספת'}
              </span>
            )}
          </>
        )}
      </div>

      <div class="route-block">
        <h4>התנגשויות עם שטחי אימונים</h4>
        {lines.length === 0 ? (
          <p>
            <span class={`route-badge ${ready ? 'ok' : ''}`} data-readout="conflicts" data-count="0">
              {ready ? '✓ הציר נקי: אין כניסה לשטח אש או לשדה מוקשים, ואין נקודה או רגל במרחק קטן מ-200 מ׳ מאזור מטרות' : 'אין ציר עדיין'}
            </span>
          </p>
        ) : (
          <>
            <p class="sr-only" data-readout="conflicts" data-count={lines.length}>
              {lines.length} התנגשויות
            </p>
            <ul class="route-reqs">
              {lines.map((l, k) => (
                <li key={k} class="bad">
                  <span aria-hidden="true">✗</span> {l.text}
                </li>
              ))}
            </ul>
          </>
        )}
        <p class="route-note">השטחים על המפה מומצאים. בניווט אמיתי נכנסים לשטח אש רק בתיאום.</p>
      </div>

      <div class="group" role="group" aria-label="שקף בטיחות">
        <Toggle label="שקף בטיחות" on={mil.overlay} onChange={(v) => p.onMil({ overlay: v })} />
      </div>
      {mil.overlay && (
        <div class="route-block" data-field="overlay-text">
          <h4>שקף בטיחות</h4>
          <p>
            שמות המנווטים: <b>{p.overlayText?.names ?? '(שמות המנווטים)'}</b> · מספר חוליה: <b>{p.overlayText?.team ?? '(מספר חוליה)'}</b> · טלפון לחירום:{' '}
            <b>{bd(p.overlayText?.phone ?? '(טלפון לחירום)')}</b>
          </p>
          {!p.hasSector && <p class="route-note">לא הוגדרו גבולות גזרה לשקף הזה.</p>}
        </div>
      )}
    </div>
  );
}

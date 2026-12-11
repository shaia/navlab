/**
 * The civilian modes of RouteBuilder (chapter 10): the panels under the map and the drawing they need.
 *
 *   TrailsPanel   mode 'trails' (lesson 10.1): the route's legs against the marked trails and the nature reserve
 *                 (src/terrain/trails.ts): per leg the metres on a marked trail, on an unmarked way and cross-country,
 *                 every forbidden stretch (inside the reserve and not on a marked trail), and a total line.
 *   TripPanel     mode 'trip' (lesson 10.3): the hike plan (src/terrain/trip.ts): the inputs, the finish time and the
 *                 two daylight rules, the water by each source side by side with the course's suggestion, the heat-load
 *                 warning, and the written route note.
 *   tripFacts     every number the trip panel shows, in one object (also read by the tasks in RouteBuilder).
 *   drawForbidden the forbidden stretches, in red over the legs.
 *
 * Every source is named next to what it says. The figure presents no single number as "the Israeli rule", and it
 * labels the MoE's rules (schools) as the school standard, not as binding on private hikers.
 *
 * The state, props and step keys are described in the header of RouteBuilder.tsx (modes 'trails' and 'trip').
 */

import type { ComponentChildren } from 'preact';
import { Toggle } from '~/sims/core/SimShell';
import type { View } from '~/sims/core/canvas';
import type { GeneratedMap } from '~/terrain/map';
import type { Pt } from '~/terrain/geo';
import { subPolyline } from '~/terrain/route';
import { describeTrailCheck, natureReserves, type RouteTrailCheck } from '~/terrain/trails';
import {
  HEAT_LEVELS,
  INPA_WATER_L_PER_HOUR,
  effectiveDayType,
  heatAdvice,
  routeNote,
  tripTimes,
  waterBySource,
  type DayType,
  type HeatAdvice,
  type HeatLevelId,
  type Region,
  type RouteNote,
  type TripTimes,
  type WaterResult,
} from '~/terrain/trip';
import { scr } from '~/sims/map/draw';
import { strokePath } from '~/sims/map/symbols';

const C_BAD = '#dc2626';

/** The forbidden stretches of a route (inside a reserve, off every marked trail), in red over the legs. */
export function drawForbidden(ctx: CanvasRenderingContext2D, v: View, check: RouteTrailCheck) {
  for (const l of check.legs) {
    for (const s of l.forbidden) {
      const pts = scr(v, subPolyline(l.path, s.from, s.to));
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
  }
}

const bd = (s: string | number) => <bdi dir="ltr">{s}</bdi>;
const fmtHM = (minutes: number) => {
  const r = Math.round(minutes);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
};
const fmtKm = (m: number) => `${(m / 1000).toFixed(1)} ק״מ`;
const m0 = (m: number) => Math.round(m);

// ---------------------------------------------------------------------------------------------------------------
// trails

export interface TrailsPanelProps {
  map: GeneratedMap;
  check: RouteTrailCheck;
  labels: string[];
  /** the share of the route on marked trails the task asks for, percent */
  minPct: number;
  /** the "how to walk" cell of a leg (0-based): the select that sets the leg to follow a way or trail */
  howCell: (i: number) => ComponentChildren;
  selected: number | null;
  onSelect: (i: number) => void;
}

export function TrailsPanel(p: TrailsPanelProps) {
  const { check: c } = p;
  const reserves = natureReserves(p.map);
  const lines = describeTrailCheck(p.map, c);
  const ready = c.legs.length > 0;
  const pct = Math.round(c.trailShare * 100);
  return (
    <div class="route-civ">
      {!ready ? (
        <p class="route-empty">לחצו על המפה כדי להוסיף את נקודת הציר הראשונה, ואחר כך את הבאות.</p>
      ) : (
        <div class="route-table-wrap" tabIndex={0} role="region" aria-label="טבלת הציר מול השבילים המסומנים">
          <table class="route-table">
            <thead>
              <tr>
                <th scope="col">רגל</th>
                <th scope="col">מנקודה ← לנקודה</th>
                <th scope="col">אופן הליכה</th>
                <th scope="col">אורך (מ׳)</th>
                <th scope="col">על שביל מסומן (מ׳)</th>
                <th scope="col">על דרך לא מסומנת (מ׳)</th>
                <th scope="col">בשטח פתוח (מ׳)</th>
                <th scope="col">אסור, בשמורה (מ׳)</th>
                <th scope="col">זמן (דק׳)</th>
              </tr>
            </thead>
            <tbody>
              {c.legs.map((l, i) => (
                <tr key={i} class={`${p.selected === i ? 'sel' : ''} ${l.forbidden.length ? 'bad' : ''}`} onClick={() => p.onSelect(i)} data-leg={l.leg}>
                  <th scope="row" data-leg={l.leg} data-field="leg">
                    {l.leg}
                  </th>
                  <td data-leg={l.leg} data-field="route">
                    {p.labels[i]} ← {p.labels[i + 1]}
                  </td>
                  <td data-leg={l.leg} data-field="how" onClick={(e) => e.stopPropagation()}>
                    {p.howCell(i)}
                  </td>
                  <td data-leg={l.leg} data-field="length">
                    {bd(m0(l.length))}
                  </td>
                  <td data-leg={l.leg} data-field="trail" data-metres={m0(l.trailM)}>
                    {bd(m0(l.trailM))} ({bd(Math.round(l.trailShare * 100))}%)
                  </td>
                  <td data-leg={l.leg} data-field="way" data-metres={m0(l.wayM)}>
                    {bd(m0(l.wayM))}
                  </td>
                  <td data-leg={l.leg} data-field="open" data-metres={m0(l.openM)}>
                    {bd(m0(l.openM))}
                  </td>
                  <td data-leg={l.leg} data-field="forbidden" data-metres={m0(l.forbiddenM)}>
                    {l.forbiddenM > 0 ? (
                      <b class="route-bad">
                        <span aria-hidden="true">✗ </span>
                        {bd(m0(l.forbiddenM))}
                      </b>
                    ) : (
                      bd(0)
                    )}
                  </td>
                  <td data-leg={l.leg} data-field="minutes">
                    {bd(m0(l.minutes))}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  סה״כ
                </th>
                <td>{bd(m0(c.length))}</td>
                <td>{bd(m0(c.trailM))}</td>
                <td>{bd(m0(c.wayM))}</td>
                <td>{bd(m0(c.openM))}</td>
                <td>{bd(m0(c.forbiddenM))}</td>
                <td>{bd(m0(c.minutes))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {ready && (
        <p>
          <span>אורך הציר: </span>
          <b data-readout="route-length" data-metres={m0(c.length)}>
            {fmtKm(c.length)}
          </b>
          <span> · על שביל מסומן: </span>
          <b data-readout="trail-share" data-pct={pct} data-metres={m0(c.trailM)}>
            {bd(pct)}%
          </b>
          <span> · על דרך לא מסומנת: </span>
          <b data-readout="way-metres" data-metres={m0(c.wayM)}>
            {bd(m0(c.wayM))} מ׳
          </b>
          <span> · בשטח פתוח: </span>
          <b data-readout="open-metres" data-metres={m0(c.openM)}>
            {bd(m0(c.openM))} מ׳
          </b>
          <span> · בשמורה שלא על שביל מסומן: </span>
          <b data-readout="forbidden-metres" data-metres={m0(c.forbiddenM)}>
            {bd(m0(c.forbiddenM))} מ׳
          </b>
        </p>
      )}

      <div class="route-block">
        <h4>הליכה בשמורת טבע</h4>
        {lines.length === 0 ? (
          <p>
            <span class={`route-badge ${ready ? 'ok' : ''}`} data-readout="forbidden" data-count="0">
              {ready ? '✓ אין בציר קטע אסור: כל מה שבתוך שמורה הוא על שביל מסומן' : 'אין ציר עדיין'}
            </span>
          </p>
        ) : (
          <>
            <p class="sr-only" data-readout="forbidden" data-count={lines.length}>
              {lines.length} קטעים אסורים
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
        <p class="route-note">
          {reserves.length
            ? 'בתוך שמורת טבע מותר ללכת רק בשבילים ובדרכים שהרשות סימנה להולכי רגל (תקנות שמורות הטבע, תקנה 10). דרך עפר או כביש בתוך השמורה אינם שביל מסומן.'
            : 'במפה הזאת אין שמורת טבע.'}{' '}
          מחוץ לשמורה לא נמצא חוק כללי שאוסר לצאת משביל מסומן, אבל כל המקורות הרשמיים אומרים ללכת בשבילים מסומנים בלבד.
        </p>
      </div>
      {ready && (
        <p>
          <span class={`route-badge ${pct >= p.minPct && c.allowed ? 'ok' : 'warn'}`} data-readout="trail-route-ok" data-ok={pct >= p.minPct && c.allowed ? '1' : '0'}>
            {pct >= p.minPct && c.allowed ? `✓ ${pct}% על שבילים מסומנים, ואין קטע אסור` : `✗ נדרשים לפחות ${p.minPct}% על שבילים מסומנים ובלי קטע אסור (יש ${pct}%)`}
          </span>
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// the trip

export interface TripState {
  /** minutes of rest added to the walking time */
  breaks: number;
  hikers: number;
  region: Region;
  /** the reader's day type; at heavy or extreme load the MoE's "heat load" day applies */
  day: DayType;
  heat: HeatLevelId;
  /** what the learner typed as the water per person, litres (text) */
  waterInput: string;
  /** the learner pressed "create the note" */
  noteShown: boolean;
}

export interface TripInit {
  breaks?: number;
  hikers?: number;
  region?: Region;
  day?: DayType;
  heat?: HeatLevelId;
}

export const initTrip = (p: TripInit): TripState => ({
  breaks: p.breaks ?? 0,
  hikers: p.hikers ?? 4,
  region: p.region ?? 'north',
  day: p.day ?? 'normal',
  heat: p.heat ?? 'none',
  waterInput: '',
  noteShown: false,
});

export interface TripFacts {
  times: TripTimes;
  water: WaterResult;
  /** the suggestion for the whole group, litres */
  groupL: number;
  heat: HeatAdvice;
  note: RouteNote;
  /** the water per person the learner typed, litres, or null */
  typedL: number | null;
  /** the typed water is at least the course's suggestion */
  waterOk: boolean;
}

/** Everything the panel shows. `walkMin` is the route's Naismith time × factor, without breaks. */
export function tripFacts(map: GeneratedMap, points: readonly Pt[], lengthM: number, walkMin: number, trip: TripState, startTime: string, sunset: string): TripFacts {
  const times = tripTimes({ start: startTime, sunset, walkMin, breaksMin: trip.breaks });
  const water = waterBySource({ walkMin, region: trip.region, day: trip.day, heat: trip.heat });
  const raw = trip.waterInput.trim().replace(',', '.');
  const typed = raw === '' ? NaN : Number(raw);
  const typedL = Number.isFinite(typed) && typed >= 0 ? typed : null;
  return {
    times,
    water,
    groupL: Math.round(water.suggested * trip.hikers * 10) / 10,
    heat: heatAdvice(trip.heat),
    note: routeNote(map, { points, lengthM, start: startTime, finish: times.finish, hikers: trip.hikers }),
    typedL,
    waterOk: points.length >= 2 && typedL !== null && typedL >= water.suggested - 1e-9,
  };
}

export interface TripPanelProps {
  facts: TripFacts;
  trip: TripState;
  startTime: string;
  sunset: string;
  factor: number;
  hasRoute: boolean;
  onStartTime: (s: string) => void;
  onFactor: (f: number) => void;
  onTrip: (patch: Partial<TripState>) => void;
}

function NumberField(p: { label: string; value: number; onChange: (n: number) => void; max?: number; min?: number }): ComponentChildren {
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
          p.onChange(Number.isFinite(n) ? Math.max(p.min ?? 0, Math.min(n, p.max ?? 600)) : p.min ?? 0);
        }}
      />
    </label>
  );
}

const SOURCE_NOTE =
  'המקורות שונים זה מזה, ולכן אין כאן מספר אחד שהוא ״הכלל בישראל״. משרד החינוך קובע כללים לבתי ספר; רשות הטבע והגנים נותנת הנחיות לכל המטיילים.';

export function TripPanel(p: TripPanelProps) {
  const { facts: f, trip } = p;
  const t = f.times;
  const ready = p.hasRoute;
  const heavyDay = trip.heat === 'heavy' || trip.heat === 'extreme';
  const lvl = HEAT_LEVELS.find((l) => l.id === trip.heat)!;
  const dayUsed = effectiveDayType(trip.day, trip.heat);
  const typed = trip.waterInput.trim() !== '';
  const mark = (ok: boolean | undefined) => (ok === undefined ? '' : ok ? '✓' : '✗');
  return (
    <div class="route-trip">
      <div class="route-block">
        <h4>תכנון הטיול</h4>
        <div class="group" role="group" aria-label="נתוני הטיול">
          <label class="route-time">
            <span>שעת יציאה</span>
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              class="route-in route-in-time"
              value={p.startTime}
              placeholder="HH:MM"
              aria-label="שעת יציאה, בצורה 08:00"
              data-field="start"
              onInput={(e) => p.onStartTime((e.target as HTMLInputElement).value)}
            />
          </label>
          <NumberField label="הפסקות (דק׳)" value={trip.breaks} onChange={(n) => p.onTrip({ breaks: n })} />
          <NumberField label="מספר מטיילים" value={trip.hikers} min={1} max={60} onChange={(n) => p.onTrip({ hikers: n })} />
          <label class="route-time">
            <span>גורם נייסמית</span>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              class="route-in route-in-time"
              value={String(p.factor)}
              aria-label="גורם נייסמית"
              data-field="factor"
              onInput={(e) => {
                const n = Number((e.target as HTMLInputElement).value.replace(',', '.'));
                if (Number.isFinite(n) && n >= 0.5 && n <= 4) p.onFactor(n);
              }}
            />
          </label>
        </div>
        <div class="group" role="group" aria-label="אזור">
          <Toggle label="צפון הארץ" on={trip.region === 'north'} onChange={() => p.onTrip({ region: 'north' })} />
          <Toggle label="דרום הארץ" on={trip.region === 'south'} onChange={() => p.onTrip({ region: 'south' })} />
        </div>
        <div class="group" role="group" aria-label="סוג היום">
          <Toggle label="יום רגיל" on={dayUsed === 'normal'} onChange={() => p.onTrip({ day: 'normal' })} />
          <Toggle label="יום חם" on={dayUsed === 'hot'} onChange={() => p.onTrip({ day: 'hot' })} />
        </div>
        {heavyDay && <p class="route-note">בעומס חום כבד או קיצוני חל על המים היום של ״עומס חום״ (4.5 ליטר לפי משרד החינוך), בלי קשר לבחירה כאן.</p>}
        <label class="route-time">
          <span>עומס חום (השירות המטאורולוגי)</span>
          <select class="route-select" aria-label="עומס חום" data-field="heat" value={trip.heat} onChange={(e) => p.onTrip({ heat: (e.target as HTMLSelectElement).value as HeatLevelId })}>
            {HEAT_LEVELS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.he}: {l.rangeHe}
              </option>
            ))}
          </select>
        </label>
        <p class="route-note">המדד נמדד ביחידות יא״נ ומחושב מטמפרטורה ולחות יחד (הוא בשימוש צה״ל, ואימץ אותו השירות המטאורולוגי).</p>
      </div>

      <div class="route-block">
        <h4>זמנים ואור יום</h4>
        {!ready ? (
          <p class="route-empty">בנו ציר כדי לראות את זמן ההליכה.</p>
        ) : t.finish === null ? (
          <p>
            <span class="route-badge warn">כתבו שעת יציאה בצורה 08:00.</span>
          </p>
        ) : (
          <>
            <p>
              <span>זמן הליכה (נייסמית × גורם): </span>
              <b data-readout="walk-minutes" data-minutes={Math.round(t.totalMin - trip.breaks)}>
                {bd(fmtHM(t.totalMin - trip.breaks))} שע׳
              </b>
              <span> · הפסקות: {bd(trip.breaks)} דק׳ · סה״כ: </span>
              <b data-readout="trip-minutes" data-minutes={Math.round(t.totalMin)}>
                {bd(fmtHM(t.totalMin))} שע׳
              </b>
            </p>
            <p>
              <span>יציאה: </span>
              <b>{bd(p.startTime.trim())}</b>
              <span> · סיום משוער: </span>
              <b data-readout="finish-time" data-minutes={Math.round(t.finishMin ?? 0)}>
                {bd(t.finish)}
              </b>
              <span> · שקיעה: </span>
              <b>{bd(p.sunset)}</b>
            </p>
            {t.moe && t.inpa ? (
              <ul class="route-reqs">
                <li class={t.moe.ok ? 'ok' : 'bad'} data-readout="daylight-moe" data-ok={t.moe.ok ? '1' : '0'}>
                  <span aria-hidden="true">{mark(t.moe.ok)}</span>
                  <span class="sr-only">{t.moe.ok ? 'מתקיים: ' : 'לא מתקיים: '}</span> משרד החינוך (בתי ספר): לסיים כשעה לפני החשכה, כלומר עד {bd(t.moe.latest)}
                </li>
                <li class={t.inpa.ok ? 'ok' : 'bad'} data-readout="daylight-inpa" data-ok={t.inpa.ok ? '1' : '0'}>
                  <span aria-hidden="true">{mark(t.inpa.ok)}</span>
                  <span class="sr-only">{t.inpa.ok ? 'מתקיים: ' : 'לא מתקיים: '}</span> רשות הטבע והגנים: לסיים לפני החשכה, כלומר עד {bd(t.inpa.latest)}
                </li>
              </ul>
            ) : (
              <p>
                <span class="route-badge warn">כתבו שעת שקיעה בצורה 17:00.</span>
              </p>
            )}
            <p class="route-note">בקורס, חשכה היא שעת השקיעה. לא נמצא מקור ישראלי לשעת חזרה שמחייבת לפנות חזרה גם כשלא הגעתם ליעד.</p>
          </>
        )}
      </div>

      <div class="route-block">
        <h4>מים לאדם</h4>
        {!ready ? (
          <p class="route-empty">בנו ציר כדי לחשב מים.</p>
        ) : (
          <>
            <div class="route-table-wrap" tabIndex={0} role="region" aria-label="כמות המים לפי כל מקור">
              <table class="route-table">
                <thead>
                  <tr>
                    <th scope="col">מקור</th>
                    <th scope="col">הבסיס</th>
                    <th scope="col">ליטרים לאדם</th>
                  </tr>
                </thead>
                <tbody>
                  {f.water.sources.map((s) => (
                    <tr key={s.id} data-source={s.id} class={f.water.basis === s.id ? 'sel' : ''}>
                      <th scope="row">{s.sourceHe}</th>
                      <td>{s.basisHe}</td>
                      <td data-field="litres" data-litres={Math.round(s.litres * 100) / 100}>
                        {bd(s.litres.toFixed(1))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <span>הצעת הקורס (הגדול משלושת המספרים, מעוגל כלפי מעלה): </span>
              <b data-readout="water-suggested" data-litres={f.water.suggested}>
                {bd(f.water.suggested.toFixed(1))} ליטר לאדם
              </b>
              <span>
                {' '}
                · לקבוצה של {trip.hikers}:{' '}
              </span>
              <b data-readout="water-group" data-litres={f.groupL}>
                {bd(f.groupL.toFixed(1))} ליטר
              </b>
            </p>
            <p class="route-note">
              ההצעה היא של הקורס; אף מקור לא אומר לקחת את המקסימום. {SOURCE_NOTE} רשות הטבע והגנים: לא פחות מ-{INPA_WATER_L_PER_HOUR} ליטר לאדם לכל שעת הליכה.
            </p>
            <label class="route-time">
              <span>כמה מים לאדם אתם לוקחים (ליטר)</span>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                class={`route-in route-in-time ${typed ? (f.waterOk ? 'ok' : 'bad') : ''}`}
                value={trip.waterInput}
                aria-label="כמה ליטר מים לאדם אתם לוקחים"
                data-field="water-input"
                onInput={(e) => p.onTrip({ waterInput: (e.target as HTMLInputElement).value })}
              />
            </label>
            {typed && (
              <span class={`route-badge ${f.waterOk ? 'ok' : 'warn'}`} data-readout="water-check" data-ok={f.waterOk ? '1' : '0'}>
                {f.typedL === null ? '✗ כתבו מספר' : f.waterOk ? '✓ לפחות הצעת הקורס' : `✗ פחות מהצעת הקורס (${f.water.suggested.toFixed(1)} ליטר)`}
              </span>
            )}
          </>
        )}
      </div>

      <div class="route-block">
        <h4>עומס חום: {lvl.he}</h4>
        <p>
          <span data-readout="heat-level" data-level={trip.heat}>
            {lvl.he}
          </span>
          <span>, {lvl.rangeHe}</span>
        </p>
        {f.heat.warn ? (
          <>
            <p>
              <span class="route-badge warn" data-readout="heat-warning" data-warn="1">
                ⚠ אזהרה: עומס חום {lvl.he}
              </span>
            </p>
            <ul class="route-reqs">
              {f.heat.lines.map((l) => (
                <li key={l.source} class={l.source === 'course' ? '' : 'bad'}>
                  <b>{l.sourceHe}:</b> {l.text}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p class="route-note" data-readout="heat-warning" data-warn="0">
            בעומס חום כבד או קיצוני יופיעו כאן אזהרות המקורות.
          </p>
        )}
      </div>

      <div class="route-block">
        <h4>הודעה על המסלול</h4>
        <p class="route-note">רשות הטבע והגנים: להשאיר הודעה בכתב על חלון הרכב או באתר הרשות, ולעדכן את הקרובים בפרטי המסלול. לא נמצא שירות רשמי לרישום מסלולים של אזרחים.</p>
        <div class="group" role="group" aria-label="הודעה על המסלול">
          <button type="button" class="toggle on" data-field="make-note" disabled={!ready} onClick={() => p.onTrip({ noteShown: true })}>
            יצירת הודעה
          </button>
        </div>
        {trip.noteShown && (
          <>
            <pre class="route-notetext" dir="rtl" data-readout="route-note" data-complete={f.note.complete ? '1' : '0'}>
              {f.note.text}
            </pre>
            {!f.note.complete && <p class="route-note">בהודעה חסרים פרטים: ציר, שעת יציאה, שעת סיום ומספר מטיילים.</p>}
          </>
        )}
      </div>
    </div>
  );
}

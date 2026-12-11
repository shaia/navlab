/**
 * Planning a hike (chapter 10, lesson 10.3): the daylight check, the water per person by each source side by side,
 * the heat-load warning, and the written route note. The route itself (its length, climb and Naismith time) comes
 * from src/terrain/route.ts and src/terrain/trails.ts; this module adds what the lesson adds on top of it.
 *
 * MODEL SPECIFICATION
 *   System      A route with a walking time (Naismith × a factor, minutes), a start and the time of sunset ("HH:MM"),
 *               minutes of breaks, a region (north or south), a day type, an IMS heat-load level and a number of hikers.
 *   Dynamics    - Finish = start + walking time + breaks. Daylight: the Ministry of Education requires a walking trip to
 *                 end about an hour before dark [TEY16 4.12.2]; the Nature and Parks Authority says to finish before
 *                 dark [MAPBACK r.4, IAS21]. The course takes "dark" to be the time of sunset: the figure is given the
 *                 sunset and does not model twilight (DARK_AFTER_SUNSET_MIN). Each rule is reported on its own line.
 *                 A civilian turnaround time is NOT sourced (facts addendum 10.3): the module has none.
 *               - Water per person by each source, never one number as "the Israeli rule":
 *                 · MoE [TEY16 4.16.2]: at least 1.5 L on a normal day, 3 L on a hot day, 4.5 L under heat load, for the
 *                   whole day including the drinking before and after the walk;
 *                 · INPA [MAPBACK r.9; IAS]: 3 L per person in the north, 5 L in the south;
 *                 · INPA [IAS21]: not less than 1 L per person for each hour of walking (the walking time, breaks left out).
 *                 The course's suggestion is the largest of the three, rounded up to WATER_ROUND_L, and is labelled as the
 *                 course's own: no source says to take the maximum.
 *               - The MoE's three day types are the MoE's wording. The course reads a heavy or extreme IMS level as the
 *                 MoE's "heat load" day (the MoE's own trip rule names heavy load [TEY16 4.15.1]); below heavy the
 *                 reader says whether the day is normal or hot. This reading is the course's, not a sourced mapping.
 *               - Heat load (עומס חום): the six IMS levels with their index ranges, verbatim [IMS-HEAT]. At heavy or
 *                 extreme the module returns a warning with each source's own line: the MoE for schools (no field trips
 *                 under heavy load [TEY16 4.15.1]) and INPA for everyone (give up the hike on שרב days [INPA-S, INPA-B]).
 *                 INPA speaks of שרב days, not of a heat-load level, and the course does not equate them. The MoE's rule
 *                 binds schools, not private hikers [addendum, "Must NOT teach"].
 *               - The route note (הודעה בכתב על המסלול): the text to leave on the car window or at the reserve's site
 *                 [MAPBACK r.16; IAS21] and to give relatives [INPA-S]: the route's points with grid references, the
 *                 start and the expected finish, the number of hikers and a phone placeholder. No official registration
 *                 service for civilians was found, so the note does not claim one.
 *   Boundary    The finish is kept as minutes after midnight and may pass 24 h; clock() shows it as a time of day, but
 *               the daylight check compares the unwrapped number, so a finish on the next day is never called safe.
 *   Ignored     Twilight, the date, weather other than the heat level, flash floods (the lesson says so), the walkers' age
 *               and fitness, a night walk.
 *   Valid when  start and sunset parse as "HH:MM"; walking time and breaks are not negative; hikers is a whole number ≥ 1.
 *   Failure     An unparseable start or sunset gives null times and `ok: null` checks; the water does not depend on them.
 *   modes
 */

import type { GeneratedMap } from './map';
import type { Pt } from './geo';
import { formatGridRef } from './gridref';
import { waypointLabel } from './memory';
import { clock, parseClock } from './route';

// ---------------------------------------------------------------------------------------------------------------
// constants

/** The MoE: a walking trip ends about an hour before dark, minutes [TEY16 4.12.2: "כשעה לפני החשכה"]. */
export const MOE_DAYLIGHT_MARGIN_MIN = 60;
/** INPA: the hike ends before dark, with no margin named, minutes [MAPBACK r.4: "טרם חשכה"; IAS21]. */
export const INPA_DAYLIGHT_MARGIN_MIN = 0;
/** The course takes dark to be the time of sunset, minutes after it (the figure does not model twilight). */
export const DARK_AFTER_SUNSET_MIN = 0;

/** MoE minimum drinking water per hiker for the day by day type, litres [TEY16 4.16.2]. */
export const MOE_WATER_L = { normal: 1.5, hot: 3, heat: 4.5 } as const;
/** INPA water per person by region, litres [MAPBACK r.9; IAS (Chapter 5 addendum)]. */
export const INPA_REGION_WATER_L = { north: 3, south: 5 } as const;
/** INPA: not less than this much per person for each hour of walking, litres [IAS21]. */
export const INPA_WATER_L_PER_HOUR = 1;
/** The course's suggestion is rounded up to this step, litres. */
export const WATER_ROUND_L = 0.1;

export type Region = 'north' | 'south';
export type DayType = 'normal' | 'hot' | 'heat';
export const REGION_HE: Record<Region, string> = { north: 'צפון הארץ', south: 'דרום הארץ' };
export const DAY_TYPE_HE: Record<DayType, string> = { normal: 'יום רגיל', hot: 'יום חם', heat: 'עומס חום' };

export type HeatLevelId = 'none' | 'light' | 'moderate' | 'medium' | 'heavy' | 'extreme';
export interface HeatLevel {
  id: HeatLevelId;
  /** the IMS's name of the level, verbatim [IMS-HEAT] */
  he: string;
  /** the index range as the IMS words it, verbatim, in units of יא״נ */
  rangeHe: string;
}

/** The six heat-load levels of the IMS, in order [IMS-HEAT: "על פי ההגדרות החדשות של צה״ל"]. */
export const HEAT_LEVELS: readonly HeatLevel[] = [
  { id: 'none', he: 'ללא עומס חום', rangeHe: 'מדד אי-הנוחות קטן מ-22.0' },
  { id: 'light', he: 'קל', rangeHe: 'בין 22.0 ל-23.9' },
  { id: 'moderate', he: 'מתון', rangeHe: 'בין 24.0 ל-25.9' },
  { id: 'medium', he: 'בינוני', rangeHe: 'בין 26.0 ל-27.9' },
  { id: 'heavy', he: 'כבד', rangeHe: 'בין 28.0 ל-29.9' },
  { id: 'extreme', he: 'קיצוני', rangeHe: '30.0 ומעלה' },
];

export const heatLevel = (id: HeatLevelId): HeatLevel => HEAT_LEVELS.find((l) => l.id === id)!;

/** Levels at which the module warns: the MoE names heavy load, and extreme is above it [IMS-HEAT; TEY16 4.15.1]. */
export const HEAT_WARN_FROM: HeatLevelId = 'heavy';

// ---------------------------------------------------------------------------------------------------------------
// daylight

export interface DaylightCheck {
  /** the latest finish by this rule, "HH:MM" */
  latest: string;
  latestMin: number;
  /** finish ≤ latest */
  ok: boolean;
}

export interface TripTimes {
  startMin: number | null;
  sunsetMin: number | null;
  /** walking + breaks, minutes */
  totalMin: number;
  finishMin: number | null;
  finish: string | null;
  /** minutes between the finish and sunset (negative: after sunset) */
  marginMin: number | null;
  /** the MoE rule: finish about an hour before dark [TEY16 4.12.2] */
  moe: DaylightCheck | null;
  /** the INPA rule: finish before dark [MAPBACK r.4, IAS21] */
  inpa: DaylightCheck | null;
}

export function tripTimes(o: { start: string; sunset: string; walkMin: number; breaksMin: number }): TripTimes {
  const startMin = parseClock(o.start);
  const sunsetMin = parseClock(o.sunset);
  const totalMin = Math.max(0, o.walkMin) + Math.max(0, o.breaksMin);
  const finishMin = startMin === null ? null : startMin + totalMin;
  const check = (marginMin: number): DaylightCheck | null => {
    if (sunsetMin === null || finishMin === null) return null;
    const latestMin = sunsetMin + DARK_AFTER_SUNSET_MIN - marginMin;
    return { latest: clock(latestMin), latestMin, ok: finishMin <= latestMin };
  };
  return {
    startMin,
    sunsetMin,
    totalMin,
    finishMin,
    finish: finishMin === null ? null : clock(finishMin),
    marginMin: finishMin === null || sunsetMin === null ? null : sunsetMin + DARK_AFTER_SUNSET_MIN - finishMin,
    moe: check(MOE_DAYLIGHT_MARGIN_MIN),
    inpa: check(INPA_DAYLIGHT_MARGIN_MIN),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// water

export interface WaterSource {
  id: 'moe' | 'inpa-region' | 'inpa-hour';
  /** who says it */
  sourceHe: string;
  /** the basis of the figure, in words */
  basisHe: string;
  /** litres per person */
  litres: number;
}

export interface WaterResult {
  sources: WaterSource[];
  /** the course's suggestion: the largest of the sources, rounded up, litres per person */
  suggested: number;
  /** the source that gives the suggestion */
  basis: WaterSource['id'];
  /** the MoE day type used */
  moeDay: DayType;
}

/** The MoE day type: heavy or extreme load is the MoE's "heat load"; below it, the day the reader chose. */
export const effectiveDayType = (day: DayType, heat: HeatLevelId): DayType => (heat === 'heavy' || heat === 'extreme' ? 'heat' : day === 'heat' ? 'hot' : day);

export function waterBySource(o: { walkMin: number; region: Region; day: DayType; heat: HeatLevelId }): WaterResult {
  const moeDay = effectiveDayType(o.day, o.heat);
  const hours = Math.max(0, o.walkMin) / 60;
  const sources: WaterSource[] = [
    {
      id: 'moe',
      sourceHe: 'משרד החינוך (בתי ספר)',
      basisHe: `לפחות לכל מטייל ליום: ${DAY_TYPE_HE[moeDay]}`,
      litres: MOE_WATER_L[moeDay],
    },
    {
      id: 'inpa-region',
      sourceHe: 'רשות הטבע והגנים',
      basisHe: `לכל אדם לפי אזור: ${REGION_HE[o.region]}`,
      litres: INPA_REGION_WATER_L[o.region],
    },
    {
      id: 'inpa-hour',
      sourceHe: 'רשות הטבע והגנים',
      basisHe: `לא פחות מליטר לאדם לכל שעת הליכה (${hours.toFixed(1)} שעות הליכה)`,
      litres: INPA_WATER_L_PER_HOUR * hours,
    },
  ];
  const best = sources.reduce((a, s) => (s.litres > a.litres ? s : a));
  return { sources, suggested: Number((Math.ceil(best.litres / WATER_ROUND_L - 1e-9) * WATER_ROUND_L).toFixed(6)), basis: best.id, moeDay };
}

// ---------------------------------------------------------------------------------------------------------------
// heat

export interface HeatAdvice {
  level: HeatLevel;
  warn: boolean;
  /** one line per source, each labelled with whose it is and whom it binds; empty when there is no warning */
  lines: { source: 'moe' | 'inpa' | 'course'; sourceHe: string; text: string }[];
}

export function heatAdvice(id: HeatLevelId): HeatAdvice {
  const level = heatLevel(id);
  const warn = HEAT_LEVELS.findIndex((l) => l.id === id) >= HEAT_LEVELS.findIndex((l) => l.id === HEAT_WARN_FROM);
  return {
    level,
    warn,
    lines: warn
      ? [
          { source: 'moe', sourceHe: 'משרד החינוך (בתי ספר)', text: 'כשהחזאי מודיע על עומס חום כבד באזור הטיול, אין לבצע טיולי שטח.' },
          { source: 'inpa', sourceHe: 'רשות הטבע והגנים (לכל המטיילים)', text: 'ויתרו על הטיול בימי שרב.' },
          { source: 'course', sourceHe: 'הקורס', text: 'רשות הטבע והגנים מדברת על ימי שרב ולא על רמת עומס חום, והקורס אינו משווה ביניהם. הכלל של משרד החינוך מחייב בתי ספר, ולמטיילים פרטיים הוא נקודת התייחסות סבירה.' },
        ]
      : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// the route note

export interface RouteNote {
  /** the lines of the note, in order */
  lines: string[];
  /** the lines joined with newlines */
  text: string;
  /** every field is filled: points, length, start, finish, hikers, phone placeholder */
  complete: boolean;
}

/** The phone line of the note: the reader writes their own number; the course has none. */
export const PHONE_PLACEHOLDER = '(מספר טלפון של אחד המטיילים)';

export function routeNote(m: GeneratedMap, o: { points: readonly Pt[]; lengthM: number; start: string; finish: string | null; hikers: number }): RouteNote {
  const startOk = parseClock(o.start) !== null;
  const pointLines = o.points.map((p, i) => `  ${i + 1}. ${waypointLabel(m, p)} · נ״צ ${formatGridRef(m.toGrid(p), 4)}`);
  const lines = [
    'הודעה על המסלול',
    'המסלול המתוכנן, לפי הסדר:',
    ...pointLines,
    `אורך המסלול: ${(o.lengthM / 1000).toFixed(1)} ק״מ`,
    `שעת יציאה: ${startOk ? o.start.trim() : '(שעת יציאה)'} · סיום משוער: ${o.finish ?? '(שעת סיום)'}`,
    `מספר משתתפים: ${Number.isFinite(o.hikers) && o.hikers >= 1 ? Math.round(o.hikers) : '(מספר משתתפים)'}`,
    `טלפון: ${PHONE_PLACEHOLDER}`,
  ];
  const complete = o.points.length >= 2 && startOk && o.finish !== null && Number.isFinite(o.hikers) && o.hikers >= 1;
  return { lines, text: lines.join('\n'), complete };
}

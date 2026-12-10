/**
 * Compass, declination, magnetic interference, pace-count, natural direction-finding, and GPS accuracy math.
 *
 * MODEL SPECIFICATION
 *   System      Horizontal magnetic navigation in Israel (WMM-2025, 2026: declination ≈ +5° East; grid
 *               convergence < 0.5°, ignored for hand compasses).
 *   Dynamics    - Declination conversion (east positive):
 *                   θ_mag  = norm360(θ_grid - δ)   (map → compass: subtract 5° in Israel)
 *                   θ_grid = norm360(θ_mag  + δ)   (compass → map: add 5° in Israel)
 *               - Lensatic bezel clicks: 120 clicks per 360° → 3° per click.
 *                 For θ < 180°, rotate counter-clockwise round(θ/3) clicks; for θ ≥ 180°, clockwise round((360-θ)/3).
 *               - Magnetic interference: vector sum of Earth's horizontal field B_E = 30 μT (pointing to magnetic
 *                 north) and a disturbing field B_d(r) from a nearby source perpendicular to B_E (worst-case
 *                 deflection Δθ = atan2(B_d, B_E)), calibrated to TC 3-25.26 safe separation distances so that
 *                 deflection drops below ~1° at the manual's recommended distance.
 *               - Pace count: double paces per 100 m scaled by a terrain/slope factor (>1 for uphill/rough/night,
 *                 <1 for gentle downhill).
 *               - Watch solar South (Northern Hemisphere): hour hand aimed at sun; bisector to 12 (winter) or 1
 *                 (summer DST). Compared against simplified solar azimuth at latitude 32° N (Israel) on equinox.
 *   Boundary    Angles normalized to [0, 360). Separation distance r clamped ≥ 0.1 m.
 *   Ignored     Vertical magnetic dip (inclination ~48° in Israel — handled mechanically by compass needle
 *               balancing), local iron ore anomalies beyond explicit rock source, equation of time (~±16 min).
 *   Valid when  Declination |δ| < 45°; pace count > 0; daytime watch hours 06:00–18:00.
 */

import { norm360 } from './geo';

/** Teaching declination in Israel (WMM-2025, 2026): +5° East. */
export const ISRAEL_DECLINATION_DEG = 5;

/** Convert grid (map) azimuth to magnetic (compass) azimuth. East declination is positive. */
export const gridToMagnetic = (gridAzDeg: number, declDeg = ISRAEL_DECLINATION_DEG): number => norm360(gridAzDeg - declDeg);

/** Convert magnetic (compass) azimuth to grid (map) azimuth. East declination is positive. */
export const magneticToGrid = (magAzDeg: number, declDeg = ISRAEL_DECLINATION_DEG): number => norm360(magAzDeg + declDeg);

export interface BezelClickPlan {
  clicks: number;
  direction: 'ccw' | 'cw';
  /** actual angle set by whole clicks (multiple of 3°) */
  setDeg: number;
}

/** Lensatic bezel click plan (120 clicks = 360°, 1 click = 3°). */
export function lensaticClicks(targetAzDeg: number): BezelClickPlan {
  const az = norm360(targetAzDeg);
  if (az === 0) return { clicks: 0, direction: 'ccw', setDeg: 0 };
  if (az < 180) {
    const clicks = Math.round(az / 3);
    return { clicks, direction: 'ccw', setDeg: norm360(clicks * 3) };
  }
  const clicks = Math.round((360 - az) / 3);
  return { clicks, direction: 'cw', setDeg: norm360(360 - clicks * 3) };
}

export type InterferenceKind = 'phone' | 'rifle' | 'fence' | 'vehicle' | 'powerline' | 'basalt';

export interface InterferenceSpec {
  id: InterferenceKind;
  label: string;
  /** recommended safe separation distance, metres (TC 3-25.26; basalt = local rock warning) */
  safeMetres: number;
  /** power law exponent of field decay: 3 for compact dipole, 1 for long wire */
  exponent: number;
  /** default distance for the slider, metres */
  maxSlider: number;
}

export const INTERFERENCE_SOURCES: Record<InterferenceKind, InterferenceSpec> = {
  phone: { id: 'phone', label: 'טלפון / שעון מתכת / מפתחות', safeMetres: 0.5, exponent: 3, maxSlider: 3 },
  rifle: { id: 'rifle', label: 'נשק / קסדת פלדה', safeMetres: 0.5, exponent: 3, maxSlider: 3 },
  fence: { id: 'fence', label: 'גדר תיל / קו טלפון', safeMetres: 10, exponent: 2, maxSlider: 25 },
  vehicle: { id: 'vehicle', label: 'רכב / משאית / טנק', safeMetres: 18, exponent: 3, maxSlider: 35 },
  powerline: { id: 'powerline', label: 'קו מתח גבוה', safeMetres: 55, exponent: 1, maxSlider: 80 },
  basalt: { id: 'basalt', label: 'סלע בזלת עשיר בברזל', safeMetres: 2, exponent: 3, maxSlider: 10 },
};

/**
 * Worst-case compass needle deflection (degrees, 0..88°) from a magnetic interference source at `distanceM` metres.
 * Calibrated so deflection is ~1° at `safeMetres` and grows rapidly inside the unsafe zone.
 */
export function magneticDeflectionDeg(kind: InterferenceKind, distanceM: number): number {
  const spec = INTERFERENCE_SOURCES[kind];
  const r = Math.max(0.08, distanceM);
  // ratio of disturbing field to Earth's horizontal field B_E: ~tan(1°) = 0.0175 at safeMetres
  const ratio = 0.0175 * Math.pow(spec.safeMetres / r, spec.exponent);
  const deg = (Math.atan(ratio) * 180) / Math.PI;
  return Math.min(88, deg);
}

/** Expected double paces to walk `distanceM` metres, given calibrated double paces per 100 m and a terrain factor. */
export const pacesForDistance = (distanceM: number, pacesPer100m: number, factor = 1): number =>
  (distanceM / 100) * pacesPer100m * factor;

/** Ground distance (metres) walked from `paces` double paces, given calibrated double paces per 100 m and factor. */
export const distanceFromPaces = (paces: number, pacesPer100m: number, factor = 1): number =>
  pacesPer100m > 0 && factor > 0 ? (paces / (pacesPer100m * factor)) * 100 : 0;

/**
 * Simplified solar azimuth (degrees clockwise from True North) in Israel (lat ~32° N, equinox) at civil clock
 * hour `clockHour` (Israel standard time UTC+2: solar noon ≈ 11:40; DST UTC+3: solar noon ≈ 12:40).
 */
export function israelSolarAzimuth(clockHour: number, isDst = false): number {
  const solarNoon = isDst ? 12.67 : 11.67;
  // hour angle H in degrees: 15° per hour from solar noon (negative morning, positive afternoon)
  const H = ((clockHour - solarNoon) * 15 * Math.PI) / 180;
  const lat = (32 * Math.PI) / 180;
  // Equinox (declination = 0): tan(Az from South) = sin(H) / (cos(H)*sin(lat))
  const azFromSouth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat));
  return norm360(180 + (azFromSouth * 180) / Math.PI);
}

/**
 * Estimated True South azimuth (degrees) given by the analog watch method when the hour hand is pointed at the sun.
 * Returns both the watch estimate of South (ideal = 180°) and the resulting error in degrees.
 */
export function watchMethodEstimate(clockHour: number, isDst = false): { sunAz: number; southEstimateAz: number; errorDeg: number } {
  const sunAz = israelSolarAzimuth(clockHour, isDst);
  const refHour = isDst ? 13 : 12;
  // On a 12-hour dial, the hour hand moves 30° per hour; angle from hour hand to refHour (clockwise):
  const diffHours = refHour - clockHour;
  // Halfway between hour hand and refHour is diffHours * 15° clockwise from the sun!
  const southEstimateAz = norm360(sunAz + diffHours * 15);
  let err = southEstimateAz - 180;
  if (err > 180) err -= 360;
  if (err < -180) err += 360;
  return { sunAz, southEstimateAz, errorDeg: err };
}

export type GpsEnv = 'open' | 'forest' | 'canyon' | 'urban';

export interface GpsFixEstimate {
  hasFix: boolean;
  /** estimated horizontal error radius (metres, 95% CEP-like teaching value) */
  errorMetres: number;
  statusHe: string;
}

/** Pedagogical horizontal accuracy model for a handheld GPS / smartphone receiver. */
export function estimateGpsFix(satellites: number, env: GpsEnv): GpsFixEstimate {
  if (satellites < 4) {
    return {
      hasFix: false,
      errorMetres: Infinity,
      statusHe: satellites === 3 ? '3 לוויינים בלבד — חסר לוויין רביעי לתיקון שעון המקלט ולקביעת מיקום תלת-ממדי אמין' : 'אין קליטת מיקום (נדרשים לפחות 4 לוויינים)',
    };
  }
  const baseByEnv: Record<GpsEnv, number> = {
    open: 4,
    forest: 12,
    canyon: 32,
    urban: 28,
  };
  const satBonus = Math.max(0.65, 1.35 - satellites * 0.08);
  const errorMetres = Math.round(baseByEnv[env] * satBonus);
  const statusHe =
    env === 'open'
      ? 'שמיים פתוחים: קליטה ישירה ודיוק גבוה'
      : env === 'forest'
        ? 'חופת עצים צפופה: הנחתת אות וירידה בדיוק'
        : env === 'canyon'
          ? 'קניון צר / מצוקים: החזרות אות (Multipath) וחסימת שמיים'
          : 'שטח בנוי צפוף: החזרות מבניינים ושגיאת מיקום גדולה';
  return { hasFix: true, errorMetres, statusHe };
}

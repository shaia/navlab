/**
 * Named maps. A lesson, a question or a workbook problem names a preset, never a raw spec, so a map can be tuned
 * in one place. Changing a preset changes every question on it: the tests in tests/terrain/presets.test.ts pin
 * what the questions rely on (heights, distances, which features exist).
 */

import type { MapSpec } from './map';

export const PRESETS = {
  /** chapter 1: rolling hill country, two villages, a road, tracks and a footpath */
  hills: {
    terrain: { seed: 'navlab-hills-1', width: 6000, height: 4500 },
    origin: { e: 201_000, n: 612_000 },
  },
  /** a second sheet of the same kind, for practice */
  hills2: {
    terrain: { seed: 'navlab-hills-2', width: 6000, height: 4500 },
    origin: { e: 214_000, n: 598_000 },
  },
  /** steeper, ridged country with deep wadis */
  ridges: {
    terrain: { seed: 'navlab-ridges-1', width: 6000, height: 4500, relief: 420, ridge: 0.6, wavelength: 2600, erodibility: 0.006 },
    origin: { e: 188_000, n: 640_000 },
  },
  /** desert benches and cliffs */
  desert: {
    terrain: { seed: 'navlab-desert-1', width: 6000, height: 4500, base: 150, relief: 360, terrace: 40, ridge: 0.25, tilt: 160, tiltToward: 90 },
    origin: { e: 232_000, n: 560_000 },
    features: { villages: 1, woodCover: 0 },
  },
  /** chapter 4: a low, nearly flat plain of fields and orchards, where little stands out (lesson 4.5) */
  plain: {
    terrain: { seed: 'navlab-plain-1', width: 6000, height: 4500, base: 40, relief: 40, wavelength: 3200, ridge: 0.05, tilt: 25, tiltToward: 270, erodibility: 0.002 },
    origin: { e: 178_000, n: 655_000 },
    features: { villages: 2, woodCover: 0.03 },
  },
} satisfies Record<string, MapSpec>;

export type PresetName = keyof typeof PRESETS;

export const isPreset = (s: string): s is PresetName => s in PRESETS;

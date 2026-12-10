import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { pathLength } from '~/terrain/geo';

/**
 * The answer keys of chapter 1 (banks, workbooks, exam) were computed from these maps: the position and printed
 * height of every named feature and the length of every way. A change to the engine or a preset that moves any of
 * them fails here, so the keys are recomputed (scripts/map-facts.ts) before the change ships.
 */
const facts = (name: keyof typeof PRESETS) => {
  const m = buildMap(PRESETS[name]);
  return {
    villages: m.features.villages.map((v) => ({ id: v.id, name: v.name, at: v.at })),
    points: m.features.points.map((p) => ({ id: p.id, kind: p.kind, at: p.at.map(Math.round), z: p.z, name: p.name })),
    ways: m.features.ways.map((w) => ({ id: w.id, kind: w.kind, length: Math.round(pathLength(w.points)) })),
    range: [Math.round(m.terrain.min * 10) / 10, Math.round(m.terrain.max * 10) / 10],
  };
};

describe('the maps the questions rely on', () => {
  for (const name of ['hills', 'hills2', 'ridges', 'desert', 'plain'] as const) {
    it(`${name} is unchanged`, () => {
      expect(facts(name)).toMatchSnapshot();
    });
  }
});

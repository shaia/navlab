import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { azimuth, dist, norm360, type Pt } from '~/terrain/geo';
import {
  crossLines,
  cutAngle,
  fixErrorForReadingError,
  intersection,
  landmarkById,
  landmarks,
  lineOfPosition,
  needleOnMap,
  orientationError,
  resection,
  sightings,
} from '~/terrain/orientation';

const close = (a: Pt | null, b: Pt, tol = 1e-6) => {
  expect(a).not.toBeNull();
  expect(dist(a!, b)).toBeLessThan(tol);
};

describe('lines and cuts', () => {
  it('crosses two lines through their points in any direction', () => {
    // a line north through (0,0) and a line east through (−5, 3) cross at (0, 3)
    close(crossLines({ through: [0, 0], dir: 0 }, { through: [-5, 3], dir: 90 }), [0, 3]);
    // the same lines drawn the other way
    close(crossLines({ through: [0, 0], dir: 180 }, { through: [-5, 3], dir: 270 }), [0, 3]);
  });

  it('returns null for near-parallel lines', () => {
    expect(crossLines({ through: [0, 0], dir: 10 }, { through: [100, 0], dir: 190.5 })).toBeNull();
  });

  it('measures the acute angle between lines', () => {
    expect(cutAngle(0, 90)).toBe(90);
    expect(cutAngle(10, 200)).toBe(10);
    expect(cutAngle(350, 20)).toBe(30);
    expect(cutAngle(30, 180)).toBe(30);
  });
});

describe('resection, intersection and line of position (declination +5°)', () => {
  const observer: Pt = [1000, 1000];
  const A: Pt = [1000, 3000]; // due north
  const B: Pt = [3000, 1000]; // due east
  const C: Pt = [0, 0]; // south-west
  const mag = (to: Pt) => norm360(azimuth(observer, to) - 5);

  it('recovers the observer from exact magnetic bearings to two landmarks', () => {
    const f = resection([
      { landmark: A, magAz: mag(A) },
      { landmark: B, magAz: mag(B) },
    ]);
    close(f.at, observer, 1e-6);
    expect(f.spread).toBe(0);
    expect(f.worstCut).toBeCloseTo(90, 6);
  });

  it('three exact bearings meet in one point; a misread one opens a triangle of error', () => {
    const exact = resection([A, B, C].map((p) => ({ landmark: p, magAz: mag(p) })));
    close(exact.at, observer, 1e-6);
    expect(exact.spread).toBeLessThan(1e-6);
    const off = resection([
      { landmark: A, magAz: mag(A) },
      { landmark: B, magAz: mag(B) },
      { landmark: C, magAz: norm360(mag(C) + 3) },
    ]);
    expect(off.spread).toBeGreaterThan(10);
  });

  it('forgetting the declination shifts the fix', () => {
    const f = resection([
      { landmark: A, magAz: azimuth(observer, A) },
      { landmark: B, magAz: azimuth(observer, B) },
    ]);
    expect(dist(f.at!, observer)).toBeGreaterThan(150);
  });

  it('intersection locates an object from two known stations', () => {
    const obj: Pt = [2200, 2600];
    const S1: Pt = [0, 1000];
    const S2: Pt = [3500, 900];
    const f = intersection([
      { station: S1, magAz: norm360(azimuth(S1, obj) - 5) },
      { station: S2, magAz: norm360(azimuth(S2, obj) - 5) },
    ]);
    close(f.at, obj, 1e-6);
  });

  it('a line of position crosses the road the observer stands on', () => {
    const road: Pt[] = [
      [0, 1000],
      [2000, 1000],
    ];
    const hits = lineOfPosition(road, A, mag(A));
    expect(hits).toHaveLength(1);
    close(hits[0].at, observer, 1e-6);
    expect(hits[0].cut).toBeCloseTo(90, 6);
  });

  it('a poor cut magnifies a reading error', () => {
    const near: Pt = [1300, 3000]; // 8.5° from A as seen from the observer
    expect(fixErrorForReadingError(observer, A, near, 1)).toBeGreaterThan(5 * fixErrorForReadingError(observer, A, B, 1));
  });
});

describe('orienting the map', () => {
  it('signs the orientation error', () => {
    expect(orientationError(0)).toBe(0);
    expect(orientationError(30)).toBe(30);
    expect(orientationError(330)).toBe(-30);
  });

  it('an oriented map shows the needle 5° east of its north lines', () => {
    expect(needleOnMap(0)).toBe(5);
    expect(needleOnMap(5)).toBe(0);
  });
});

/** Chapter 4's lessons and banks rely on these sightings (computed with scripts/view-facts.ts). */
describe('what is seen on the chapter 4 maps', () => {
  const ridges = buildMap(PRESETS.ridges);

  it('names every water tower after its village', () => {
    expect(landmarkById(ridges, 'watertower-2')!.label).toBe('מגדל המים ברמת אשחר');
    expect(landmarks(ridges).every((l) => l.label.length > 0)).toBe(true);
  });

  it('from ridges (3500, 1000): the antenna, הר הנץ and the water tower of רמת אשחר are in view', () => {
    const s = Object.fromEntries(sightings(ridges, [3500, 1000]).map((x) => [x.landmark.id, x]));
    expect(s.antenna.visible && s.trig.visible && s['watertower-2'].visible).toBe(true);
    expect(s['village-1'].visible).toBe(false);
    expect(s.antenna.gridAz).toBeCloseTo(265.3, 1);
    expect(s.trig.gridAz).toBeCloseTo(339.1, 1);
    expect(s['watertower-2'].gridAz).toBeCloseTo(31.8, 1);
  });

  it('from הר הנץ (2900, 2575) both villages are in view', () => {
    const s = Object.fromEntries(sightings(ridges, [2900, 2575]).map((x) => [x.landmark.id, x]));
    expect(s['village-1'].visible && s['village-2'].visible && s.antenna.visible).toBe(true);
  });

  const at = (m: ReturnType<typeof buildMap>, p: Pt) => Object.fromEntries(sightings(m, p).map((x) => [x.landmark.id, x]));

  it('lessons 4.1, 4.2, 4.5: from הר הנץ the springs are hidden and the rest is seen at the stated azimuths', () => {
    const s = at(ridges, [2900, 2575]);
    const want: [string, number, number][] = [
      ['ruin-1', 36.4, 1037],
      ['peak-2', 37.6, 1105],
      ['village-2', 85.2, 1505],
      ['watertower-2', 82.8, 1723],
      ['antenna', 189.0, 1665],
      ['peak-1', 190.2, 1702],
      ['village-1', 262.5, 2118],
      ['peak-4', 300.4, 1681],
    ];
    for (const [id, az, d] of want) {
      expect(s[id].visible, id).toBe(true);
      expect(s[id].gridAz).toBeCloseTo(az, 1);
      expect(Math.round(s[id].distance)).toBe(d);
    }
    expect(s['spring-1'].visible).toBe(false);
    expect(s['spring-2'].visible).toBe(false);
  });

  it('lesson 4.2: from רמת אשחר the trig point is hidden; from [3500, 1000] הר אשחר is hidden behind its own shoulder', () => {
    expect(at(ridges, [4400, 2700]).trig.visible).toBe(false);
    expect(at(ridges, [3500, 1000])['peak-1'].visible).toBe(false);
  });

  it('lesson 4.4: a line of position on road-2 at [2570, 1700] from the antenna', () => {
    const s = at(ridges, [2570, 1700]);
    expect(s.antenna.visible).toBe(true);
    expect(s.antenna.gridAz).toBeCloseTo(174.8, 1);
    const road = ridges.features.ways.find((w) => w.id === 'road-2')!;
    const hits = lineOfPosition(road.points, landmarkById(ridges, 'antenna')!.at, 170);
    expect(hits.some((h) => dist(h.at, [2570, 1700]) < 5)).toBe(true);
  });

  it('lesson 4.4: intersection of the smoke at [3650, 1460] from הר הנץ and הר אשחר', () => {
    const f = intersection([
      { station: [2900, 2575], magAz: 141 },
      { station: [2600, 900], magAz: 57 },
    ]);
    expect(dist(f.at!, [3650, 1460])).toBeLessThan(5);
  });

  it('lessons 4.4, 4.5: the plain sheet seen from [3050, 2250] and [2500, 2000]', () => {
    const plain = buildMap(PRESETS.plain);
    const a = at(plain, [3050, 2250]);
    expect(a.antenna.gridAz).toBeCloseTo(86.4, 1);
    expect(a['watertower-1'].gridAz).toBeCloseTo(208.3, 1);
    expect(a['ruin-1'].gridAz).toBeCloseTo(324.6, 1);
    const b = at(plain, [2500, 2000]);
    expect(b.antenna.visible).toBe(true);
    expect(b.antenna.gridAz).toBeCloseTo(79.7, 1);
    expect(Math.round(b.antenna.distance)).toBe(1845);
    expect(b['watertower-1'].gridAz).toBeCloseTo(192.5, 1);
  });

  it('lesson 4.3: the hidden observer at ridges [4250, 2000] and the decoy at [3750, 1575]', () => {
    const p = at(ridges, [4250, 2000]);
    for (const id of ['village-2', 'watertower-2', 'antenna', 'trig']) expect(p[id].visible, id).toBe(true);
    expect(p['ruin-1'].visible).toBe(false);
    expect(p['village-2'].gridAz).toBeCloseTo(12.1, 1);
    expect(p.trig.gridAz).toBeCloseTo(293.1, 1);
    const q = at(ridges, [3750, 1575]);
    expect(q.trig.visible && q.antenna.visible).toBe(true);
    expect(q['village-2'].visible || q['watertower-2'].visible).toBe(false);
  });
});


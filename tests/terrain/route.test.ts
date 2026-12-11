import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { dist, pathLength, type Pt } from '~/terrain/geo';
import { landmarkById } from '~/terrain/orientation';
import {
  aimOff,
  catchingFeature,
  checkRequirements,
  clock,
  contourCount,
  diagnoseEntry,
  lateralError,
  legFacts,
  naismithMinutes,
  parseClock,
  projectOnPolyline,
  routeFacts,
  sharedWays,
  subPolyline,
} from '~/terrain/route';

const hills = buildMap(PRESETS.hills);
const at = (id: string): Pt => landmarkById(hills, id)!.at;

describe('polylines', () => {
  const line: Pt[] = [
    [0, 0],
    [100, 0],
    [100, 100],
  ];
  it('projects a point on the nearest segment with its arc length', () => {
    const q = projectOnPolyline(line, [50, 10]);
    expect(q.at).toEqual([50, 0]);
    expect(q.s).toBeCloseTo(50);
    expect(q.d).toBeCloseTo(10);
    expect(projectOnPolyline(line, [110, 60]).s).toBeCloseTo(160);
  });
  it('cuts a sub-polyline in either direction', () => {
    expect(pathLength(subPolyline(line, 50, 150))).toBeCloseTo(100);
    const back = subPolyline(line, 150, 50);
    expect(back[0]).toEqual([100, 50]);
    expect(back[back.length - 1]).toEqual([50, 0]);
  });
});

describe('counting contours and Naismith', () => {
  it('counts every contour crossed up and down, again after a dip', () => {
    // 95 → 125 → 105 → 131: up 9.5→12.5 (3: 100, 110, 120), down to 10.5 (2: 120, 110), up to 13.1 (3: 110, 120, 130)
    expect(contourCount([95, 125, 105, 131], 10)).toEqual({ up: 6, down: 2 });
  });
  it('gives 5 km/h plus 10 min per 100 m of climb', () => {
    expect(naismithMinutes(5000, 0)).toBeCloseTo(60);
    expect(naismithMinutes(3000, 300)).toBeCloseTo(36 + 30);
    expect(naismithMinutes(1000, 600)).toBeCloseTo(12 + 60);
    expect(naismithMinutes(2000, 100, 1.5)).toBeCloseTo((24 + 10) * 1.5);
  });
  it('puts a 1 km leg walked 5° off course 87 m to the side', () => {
    expect(lateralError(1000, 5)).toBeCloseTo(87.5, 0);
    expect(lateralError(1000, 1)).toBeCloseTo(17.5, 0);
  });
  it('formats and parses clock times', () => {
    expect(clock(6 * 60 + 5)).toBe('06:05');
    expect(clock(25 * 60)).toBe('01:00');
    expect(parseClock('16:42')).toBe(16 * 60 + 42);
    expect(parseClock('24:00')).toBeNull();
  });
});

describe('legs on the hills sheet', () => {
  it('measures a compass leg: azimuths, climb by contours, crossings', () => {
    const l = legFacts(hills, { from: at('village-1'), to: at('peak-9') });
    expect(l.gridAz).toBeCloseTo(60.9, 1);
    expect(l.magAz).toBeCloseTo(55.9, 1);
    expect(Math.round(l.length)).toBe(1746);
    expect(l.climb).toBe(160);
    expect(l.descent).toBe(140);
    // the counted climb agrees with the profile to within a contour interval per rise
    expect(Math.abs(l.climb - l.climbExact)).toBeLessThan(10);
    // net is not the climb: the leg goes down into wadis and up again
    expect(l.net).toBeCloseTo(23.6, 1);
    expect(l.minutes).toBeCloseTo(37.0, 1);
    expect(l.crossings.map((c) => c.feature)).toEqual(['path-1', 'road-2', 'wadi-73']);
  });

  it('follows a way: longer than the air line, crossings of the corridor it shares are not checkpoints', () => {
    const l = legFacts(hills, { from: at('village-1'), to: at('trig'), follow: 'path-1' });
    expect(l.follow).toBe('path-1');
    expect(Math.round(l.air)).toBe(3680);
    expect(Math.round(l.length)).toBe(4598);
    expect(l.climb).toBe(360);
    expect(l.crossings.map((c) => c.feature)).toEqual(['wadi-73', 'wadi-39', 'wadi-5']);
    expect(sharedWays(hills, at('village-1'), at('trig'))).toContain('path-1');
  });

  it('falls back to the straight line when an end is off the way', () => {
    const l = legFacts(hills, { from: at('village-1'), to: at('peak-9'), follow: 'path-1' });
    expect(l.offWay).toBe(true);
    expect(l.path).toHaveLength(2);
  });

  it('finds the catching feature past a leg end', () => {
    const cf = catchingFeature(hills, at('trig'), at('peak-9'), 800);
    expect(cf?.feature).toBe('road-2');
    expect(Math.round(cf!.past)).toBe(463);
  });

  it('aims off to a known side of a target on a road', () => {
    const target = projectOnPolyline(hills.features.ways.find((w) => w.id === 'road-2')!.points, at('building-1')).at;
    const a = aimOff(hills, at('peak-4'), target, 'road-2', 8, 'right');
    expect(a).not.toBeNull();
    expect(a!.along).toBeGreaterThan(50);
    expect(dist(a!.hit, target)).toBeGreaterThan(50);
  });

  it('sums a route', () => {
    const rf = routeFacts(hills, { points: [at('village-1'), at('peak-9'), at('spring-1'), at('trig')] });
    expect(rf.legs).toHaveLength(3);
    expect(Math.round(rf.length)).toBe(3900);
    expect(rf.climb).toBe(480);
    expect(rf.minutes).toBeCloseTo(94.8, 1);
  });
});

describe('diagnosing a table entry', () => {
  const l = legFacts(hills, { from: at('village-1'), to: at('peak-9') });
  const w = legFacts(hills, { from: at('village-1'), to: at('trig'), follow: 'path-1' });
  it('accepts values within tolerance', () => {
    expect(diagnoseEntry(l, 'gridAz', 61)).toBe('ok');
    expect(diagnoseEntry(l, 'magAz', 56)).toBe('ok');
    expect(diagnoseEntry(l, 'length', 1750)).toBe('ok');
    expect(diagnoseEntry(l, 'climb', 160)).toBe('ok');
    expect(diagnoseEntry(l, 'minutes', 37)).toBe('ok');
  });
  it('names the usual mistakes', () => {
    expect(diagnoseEntry(l, 'gridAz', 56)).toBe('magnetic-for-grid');
    expect(diagnoseEntry(l, 'magAz', 61)).toBe('grid-for-magnetic');
    expect(diagnoseEntry(l, 'magAz', 66)).toBe('declination-reversed');
    expect(diagnoseEntry(l, 'gridAz', 241)).toBe('back-azimuth');
    expect(diagnoseEntry(l, 'length', 3.5)).toBe('map-cm');
    expect(diagnoseEntry(w, 'length', 3680)).toBe('air-for-path');
    expect(diagnoseEntry(l, 'climb', 20)).toBe('net-for-climb');
    expect(diagnoseEntry(l, 'climb', 140)).toBe('descent-for-climb');
    expect(diagnoseEntry(l, 'climb', 300)).toBe('climb-plus-descent');
    expect(diagnoseEntry(l, 'minutes', 21)).toBe('no-climb-time');
    expect(diagnoseEntry(l, 'minutes', 181)).toBe('climb-per-10');
  });
});

describe('requirements', () => {
  it('reports each requirement and the legs that break it', () => {
    const route = { points: [at('village-1'), at('peak-9'), at('spring-1'), at('trig')] };
    const res = checkRequirements(hills, route, { start: at('village-1'), end: at('trig'), visit: ['spring-1', 'ruin-1'], maxLegLength: 1500, maxClimb: 600 });
    const by = Object.fromEntries(res.map((r) => [r.id, r]));
    expect(by.start.ok).toBe(true);
    expect(by.end.ok).toBe(true);
    expect(by.visit.ok).toBe(false);
    expect(by.maxLegLength.legs).toEqual([1]);
    expect(by.maxClimb.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Scenes chapter 5 states (lessons, banks, workbooks). A change here means the content must be recomputed.

describe('chapter 5 scenes', () => {
  const ridges = buildMap(PRESETS.ridges);
  const rAt = (id: string): Pt => landmarkById(ridges, id)!.at;
  const r1 = (x: number) => Math.round(x * 10) / 10;

  it('5.1: the straight leg and the path between כפר שקדייה and הר כרכום', () => {
    const s = legFacts(hills, { from: at('village-1'), to: at('trig') });
    expect(r1(s.gridAz)).toBe(53.3);
    expect(Math.round(s.length)).toBe(3680);
    expect([s.climb, s.descent]).toEqual([490, 250]);
    expect(r1(s.minutes)).toBe(93.2);
    expect(Math.round(s.longestBlind)).toBe(1555);
    expect(catchingFeature(hills, at('village-1'), at('trig'), 800)).toBeNull();
    expect(Math.round(lateralError(s.length, 5))).toBe(322);
  });

  it('5.1: building-1 → spring-1 straight, and along road-2 to the fork', () => {
    const s = legFacts(hills, { from: at('building-1'), to: at('spring-1') });
    expect(Math.round(s.gridAz)).toBe(66);
    expect(Math.round(s.length)).toBe(1956);
    expect(catchingFeature(hills, s.from, s.to, 600)?.feature).toBe('path-1');
    const fork: Pt = [4870, 1695];
    const w = legFacts(hills, { from: at('building-1'), to: fork, follow: 'road-2' });
    expect(Math.round(w.length)).toBe(2132);
    const last = legFacts(hills, { from: fork, to: at('spring-1') });
    expect(Math.round(last.length)).toBe(437);
    expect(Math.round(last.gridAz)).toBe(11);
  });

  it('5.1: aim-off from פסגה 579 onto road-2', () => {
    const T: Pt = [3165, 1292];
    const l = legFacts(hills, { from: at('peak-4'), to: T });
    expect(Math.round(l.gridAz)).toBe(115);
    expect(Math.round(l.length)).toBe(923);
    expect(catchingFeature(hills, at('peak-4'), T, 600)?.feature).toBe('wadi-73');
    const a10 = aimOff(hills, at('peak-4'), T, 'road-2', 10, 'right')!;
    expect(Math.round(a10.gridAz)).toBe(125);
    expect(Math.round(a10.walk)).toBe(736);
    expect(Math.round(a10.along)).toBe(239);
    expect(Math.round(aimOff(hills, at('peak-4'), T, 'road-2', 5, 'right')!.along)).toBe(144);
    expect(Math.round(aimOff(hills, at('peak-4'), T, 'road-2', 15, 'right')!.along)).toBe(330);
    expect(aimOff(hills, at('peak-4'), T, 'road-2', 10, 'left')).toBeNull();
  });

  it('5.1: peak-7 → peak-9 and its catching feature', () => {
    const l = legFacts(hills, { from: at('peak-7'), to: at('peak-9') });
    expect(r1(l.gridAz)).toBe(136.8);
    expect(Math.round(l.length)).toBe(1716);
    expect(catchingFeature(hills, l.from, l.to, 600)?.feature).toBe('road-2');
    expect(catchingFeature(hills, at('village-1'), at('peak-9'), 600)?.feature).toBe('wadi-79');
  });

  it('5.2: the anchor route and its time factors', () => {
    const pts = [at('village-1'), at('peak-9'), at('spring-1'), at('trig')];
    expect(r1(routeFacts(hills, { points: pts }, 1.25).minutes)).toBe(118.5);
    expect(r1(routeFacts(hills, { points: pts }, 1.6).minutes)).toBe(151.7);
    const l3 = legFacts(hills, { from: at('spring-1'), to: at('trig'), follow: 'path-1' });
    expect(Math.round(l3.length)).toBe(886);
    expect(l3.climb).toBe(200);
    expect(r1(l3.minutes)).toBe(30.6);
  });

  it('5.2: the fill route village-2 → peak-7 → peak-4 → building-1', () => {
    const rf = routeFacts(hills, { points: [at('village-2'), at('peak-7'), at('peak-4'), at('building-1')] });
    expect(Math.round(rf.length)).toBe(3051);
    expect([rf.climb, rf.descent]).toEqual([390, 400]);
    expect(r1(rf.minutes)).toBe(75.6);
    expect(rf.legs.map((l) => Math.round(l.gridAz))).toEqual([108, 191, 112]);
    expect(rf.legs.map((l) => l.climb)).toEqual([160, 150, 80]);
  });

  it('5.3: the review route and its planted errors', () => {
    const rf = routeFacts(hills, { points: [at('village-1'), at('village-2'), at('peak-7'), at('peak-4')], follow: ['track-1'] });
    const [l1, l2, l3] = rf.legs;
    expect(Math.round(l1.air)).toBe(2474);
    expect(Math.round(l1.length)).toBe(3935);
    expect(l1.climb).toBe(250);
    expect(r1(rf.minutes)).toBe(128.9);
    expect(diagnoseEntry(l1, 'length', 2474)).toBe('air-for-path');
    expect(diagnoseEntry(l1, 'minutes', 47)).toBe('no-climb-time');
    expect(diagnoseEntry(l2, 'magAz', 112)).toBe('declination-reversed');
    expect(diagnoseEntry(l2, 'climb', 90)).toBe('descent-for-climb');
    expect(diagnoseEntry(l3, 'gridAz', 11)).toBe('back-azimuth');
    expect(diagnoseEntry(l3, 'climb', 70)).toBe('net-for-climb');
  });

  it('5.3: route C and the copied rows', () => {
    const c = routeFacts(hills, { points: [at('village-1'), at('peak-6'), at('spring-2')] });
    expect(c.legs.map((l) => Math.round(l.length))).toEqual([1025, 903]);
    expect(c.legs.map((l) => l.climb)).toEqual([110, 30]);
    expect(catchingFeature(hills, at('peak-6'), at('spring-2'), 600)?.feature).toBe('wadi-15');
    const s1 = legFacts(hills, { from: at('village-1'), to: at('spring-1') });
    expect([Math.round(s1.length), s1.climb]).toEqual([3097, 310]);
  });

  it('5.4: the round route on hills, its latest start and its escapes', () => {
    const round = { points: [at('village-1'), at('peak-9'), at('spring-1'), at('trig'), at('village-1')], follow: [null, null, null, 'path-1'] };
    const rf = routeFacts(hills, round);
    expect(rf.legs.map((l) => r1(l.minutes))).toEqual([37.0, 29.2, 28.6, 67.2]);
    expect(Math.round(rf.length)).toBe(8498);
    expect([rf.climb, rf.descent]).toEqual([600, 600]);
    expect(r1(rf.minutes)).toBe(162.0);
    expect(r1(routeFacts(hills, round, 1.25).minutes)).toBe(202.5);
    expect(r1(routeFacts(hills, round, 1.67).minutes)).toBe(270.5);
    // finish one hour before a 16:34 sunset, with 30 min of breaks; a latest start rounds down (the safe side)
    const latest = (f: number) => clock(Math.floor(parseClock('16:34')! - 60 - 30 - routeFacts(hills, round, f).minutes));
    expect([latest(1), latest(1.25), latest(1.67)]).toEqual(['12:22', '11:41', '10:33']);
    const home = legFacts(hills, { from: at('spring-1'), to: at('village-1'), follow: 'path-1' });
    expect([Math.round(home.length), home.climb, r1(home.minutes)]).toEqual([3825, 130, 58.9]);
    const toRoad = routeFacts(hills, { points: [at('peak-9'), [3775, 1222], at('village-1')], follow: [null, 'road-2'] });
    expect([Math.round(toRoad.length), r1(toRoad.minutes)]).toEqual([2257, 35.1]);
    const down = legFacts(hills, { from: at('trig'), to: [5169, 1700] });
    expect([Math.round(down.length), r1(down.minutes), r1(down.steepestDeg)]).toEqual([1200, 20.4, 26.4]);
  });

  it('5.4: the desert route along the wadi', () => {
    const desert = buildMap(PRESETS.desert);
    const dAt = (id: string): Pt => landmarkById(desert, id)!.at;
    const pts: Pt[] = [dAt('village-1'), [3300, 2475], [3125, 2075], [2900, 1575], dAt('spring-1'), dAt('peak-3'), dAt('spring-2'), [860, 1480]];
    const rf = routeFacts(desert, { points: pts });
    expect(rf.legs.map((l) => r1(l.minutes))).toEqual([8.0, 10.2, 12.6, 10.9, 27.4, 12.4, 13.6]);
    expect(Math.round(rf.length)).toBe(4511);
    expect(rf.climb).toBe(410);
    expect(r1(rf.minutes)).toBe(95.1);
    expect(r1(routeFacts(desert, { points: pts }, 1.67).minutes)).toBe(158.9);
  });

  it('5.5: the workshop loop on ridges meets every requirement; the straight lines do not', () => {
    const J: Pt = [1509, 2014];
    const R: Pt = [2130, 1541];
    const P: Pt = [1634, 1991];
    const v = rAt('village-1');
    const req = {
      start: v,
      end: v,
      visit: ['spring-1', 'trig'],
      maxLegLength: 1500,
      maxLength: 8000,
      maxClimb: 500,
      maxMinutes: 150,
      maxBlind: 700,
      maxSlopeDeg: 30,
      catchWithin: 400,
    };
    const G = { points: [v, J, R, rAt('spring-1'), P, rAt('trig'), P, v], follow: ['road-2', 'road-2', null, null, 'path-1', 'path-1', 'path-1'] };
    const gf = routeFacts(ridges, G);
    expect(Math.round(gf.length)).toBe(6780);
    expect(gf.climb).toBe(440);
    expect(r1(gf.minutes)).toBe(125.4);
    expect(checkRequirements(ridges, G, req).every((r) => r.ok)).toBe(true);
    const W1 = { points: [v, rAt('spring-1'), rAt('trig'), v] };
    const bad = checkRequirements(ridges, W1, req).filter((r) => !r.ok).map((r) => r.id);
    expect(bad).toEqual(expect.arrayContaining(['maxLegLength', 'maxBlind', 'maxSlopeDeg', 'catchWithin']));
    const D = { points: [v, J, rAt('spring-1'), rAt('trig'), P, v], follow: ['road-2', null, null, 'path-1', 'path-1'] };
    const df = routeFacts(ridges, D);
    expect(Math.round(df.length)).toBe(5648);
    expect(r1(df.minutes)).toBe(104.8);
  });

  it('review: רמת אשחר → הר הנץ straight and by the road, and onward to הר אשחר', () => {
    const s = legFacts(ridges, { from: rAt('village-2'), to: rAt('trig') });
    expect([r1(s.gridAz), Math.round(s.length), s.climb, r1(s.minutes)]).toEqual([265.2, 1505, 220, 40.1]);
    const road = routeFacts(ridges, { points: [rAt('village-2'), [3006, 2141], rAt('trig')], follow: ['road-2', null] });
    expect([Math.round(road.length), road.climb, r1(road.minutes)]).toEqual([2028, 210, 45.3]);
    const on = legFacts(ridges, { from: rAt('trig'), to: rAt('peak-1') });
    expect([on.climb, on.descent, r1(on.net)]).toEqual([100, 130, -32.8]);
  });

  it('review: aim-off from הר אשחר onto road-2, the workshop route × 1.25, and a catching wadi on desert', () => {
    const a = aimOff(ridges, rAt('peak-1'), [2386, 1564], 'road-2', 10, 'right')!;
    expect([r1(a.magAz), Math.round(a.walk), Math.round(a.along)]).toEqual([347.1, 745, 138]);
    const G = {
      points: [rAt('village-1'), [1509, 2014], [2130, 1541], rAt('spring-1'), [1634, 1991], rAt('trig'), [1634, 1991], rAt('village-1')] as Pt[],
      follow: ['road-2', 'road-2', null, null, 'path-1', 'path-1', 'path-1'],
    };
    expect(r1(routeFacts(ridges, G, 1.25).minutes)).toBe(156.7);
    const desert = buildMap(PRESETS.desert);
    const dAt = (id: string): Pt => landmarkById(desert, id)!.at;
    const d = legFacts(desert, { from: dAt('peak-2'), to: dAt('spring-2') });
    expect(Math.round(d.length)).toBe(1028);
    expect(catchingFeature(desert, d.from, d.to, 600)?.feature).toBe('wadi-35');
  });

  it('exam 1: רמת אשחר → הר אשחר straight, against track-2 and an attack point', () => {
    const s = legFacts(ridges, { from: rAt('village-2'), to: rAt('peak-1') });
    expect([r1(s.gridAz), Math.round(s.length), s.climb, s.descent, r1(s.minutes)]).toEqual([225.0, 2546, 290, 120, 59.5]);
    expect(Math.round(s.longestBlind)).toBe(1679);
    expect(catchingFeature(ridges, s.from, s.to, 800)?.feature).toBe('wadi-12');
    const t = routeFacts(ridges, { points: [rAt('village-2'), [2688, 988], rAt('peak-1')], follow: ['track-2', null] });
    expect([Math.round(t.length), t.climb, r1(t.minutes)]).toEqual([2992, 210, 56.9]);
  });

  it('exam 2: the friend\'s table on hills and its planted errors', () => {
    const rf = routeFacts(hills, { points: [at('village-1'), at('peak-5'), at('peak-4'), at('village-1')] });
    const [l1, l2, l3] = rf.legs;
    expect(rf.legs.map((l) => r1(l.gridAz))).toEqual([304.6, 80.9, 187.3]);
    expect(rf.legs.map((l) => l.climb)).toEqual([240, 80, 120]);
    expect([Math.round(rf.length), r1(rf.minutes)]).toEqual([3615, 87.4]);
    expect(diagnoseEntry(l1, 'magAz', 310)).toBe('declination-reversed');
    expect(diagnoseEntry(l2, 'climb', 16)).toBe('net-for-climb');
    expect(diagnoseEntry(l3, 'gridAz', 7)).toBe('back-azimuth');
    expect(diagnoseEntry(l3, 'minutes', 12)).toBe('no-climb-time');
  });

  it('exam 3: out and back on the desert path to הר אשחר, and its latest start', () => {
    const desert = buildMap(PRESETS.desert);
    const dAt = (id: string): Pt => landmarkById(desert, id)!.at;
    const plan = { points: [dAt('village-1'), dAt('trig'), dAt('village-1')], follow: ['path-1', 'path-1'] };
    const rf = routeFacts(desert, plan);
    expect([Math.round(rf.length), rf.climb, r1(rf.minutes)]).toEqual([3439, 320, 73.3]);
    const slow = routeFacts(desert, plan, 1.25).minutes;
    expect(r1(slow)).toBe(91.6);
    expect(clock(Math.floor(parseClock('16:34')! - 60 - 20 - slow))).toBe('13:42');
  });
});

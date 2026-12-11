import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { degToMils, type Pt } from '~/terrain/geo';
import { landmarkById, landmarks } from '~/terrain/orientation';
import { routeFacts } from '~/terrain/route';
import {
  BOUNDARY_OFFSET_M,
  DECLINATION_MILS,
  IDF_PACE_KMH,
  MIL_EXACT_M_PER_KM,
  SAFETY_HOUR_MIN,
  TARGET_BUFFER_M,
  backMils,
  boundarySupport,
  bufferOutline,
  correctionMils,
  cutoff,
  describeConflicts,
  gridToMagneticMils,
  isConvexPolygon,
  isSimplePolygon,
  magneticToGridMils,
  milRule,
  milWidth,
  normMils,
  pathPolygonDistance,
  pointInPolygon,
  pointPolygonDistance,
  pointTable,
  roundMils,
  routeClear,
  routeConflicts,
  safetyCutoff,
  trainingAreas,
} from '~/terrain/military';

const desert = buildMap(PRESETS.desert);
const ridges = buildMap(PRESETS.ridges);
const at = (id: string): Pt => landmarkById(desert, id)!.at;

describe('mils', () => {
  it('has the exact width of one mil: 0.982 m at 1 km', () => {
    expect(MIL_EXACT_M_PER_KM).toBeCloseTo(0.98175, 4);
    expect(milWidth(1, 1000)).toBeCloseTo(0.98175, 4);
    expect(milWidth(100, 5000)).toBeCloseTo(492.46, 1);
  });
  it('rule of thumb: mils × km = metres, 1.86 % high', () => {
    expect(milRule(10, 2000)).toBe(20);
    expect(milRule(1, 1000)).toBe(1);
    expect((milRule(1, 1000) - milWidth(1, 1000)) / milWidth(1, 1000)).toBeCloseTo(0.0186, 3);
  });
  it('back azimuth ± 3200 into [0, 6400)', () => {
    expect(backMils(1000)).toBe(4200);
    expect(backMils(5000)).toBe(1800);
    expect(backMils(3200)).toBe(0);
    expect(backMils(0)).toBe(3200);
    expect(normMils(-100)).toBe(6300);
  });
  it('declination in mils: 5° = 88.9, read as 90', () => {
    expect(DECLINATION_MILS).toBeCloseTo(88.89, 2);
    expect(DECLINATION_MILS).toBeCloseTo(degToMils(5), 10);
    expect(roundMils(DECLINATION_MILS)).toBe(90);
    expect(roundMils(1234, 100)).toBe(1200);
  });
  it('grid ↔ magnetic mils', () => {
    expect(gridToMagneticMils(1600)).toBeCloseTo(1511.11, 2);
    expect(magneticToGridMils(gridToMagneticMils(2345))).toBeCloseTo(2345, 8);
    expect(gridToMagneticMils(50)).toBeCloseTo(6400 + 50 - 88.89, 2);
  });
  it('correction: exact and by the rule', () => {
    const c = correctionMils(60, 1500);
    expect(c.rule).toBe(40);
    expect(c.exact).toBeCloseTo(40.72, 2);
    expect(() => correctionMils(10, 0)).toThrow(RangeError);
  });
});

describe('polygons', () => {
  const sq: Pt[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
  it('inside, distance, simple, convex', () => {
    expect(pointInPolygon(sq, [50, 50])).toBe(true);
    expect(pointInPolygon(sq, [150, 50])).toBe(false);
    expect(pointPolygonDistance(sq, [130, 50])).toBeCloseTo(30);
    expect(pointPolygonDistance(sq, [50, 50])).toBe(0);
    expect(isSimplePolygon(sq)).toBe(true);
    expect(isSimplePolygon([[0, 0], [100, 100], [100, 0], [0, 100]])).toBe(false);
    expect(isConvexPolygon(sq)).toBe(true);
    expect(isConvexPolygon([[0, 0], [100, 0], [50, 40], [100, 100], [0, 100]])).toBe(false);
  });
  it('path distance to a polygon', () => {
    expect(pathPolygonDistance([[-100, 50], [-30, 50]], sq).d).toBeCloseTo(30);
    expect(pathPolygonDistance([[-100, 50], [200, 50]], sq).d).toBe(0);
    expect(pathPolygonDistance([[-100, 50], [200, 50]], sq).s).toBeCloseTo(100);
    expect(pathPolygonDistance([[50, 50], [200, 50]], sq)).toEqual({ d: 0, s: 0 });
  });
  it('builds the buffer outline of a convex polygon', () => {
    const out = bufferOutline(sq, 20, 32);
    expect(out.length).toBeGreaterThan(8);
    for (const p of out) expect(pointPolygonDistance(sq, p)).toBeGreaterThan(19.5);
    for (const p of out) expect(pointPolygonDistance(sq, p)).toBeLessThan(20.5);
  });
});

describe('training areas', () => {
  it('exist on desert and ridges, none elsewhere', () => {
    expect(trainingAreas(desert).map((a) => a.id)).toEqual(['fz-a', 'fz-b', 'mf-1']);
    expect(trainingAreas(ridges).map((a) => a.id)).toEqual(['fz-a', 'fz-b', 'mf-1']);
    expect(trainingAreas(buildMap(PRESETS.hills))).toEqual([]);
  });
  for (const [name, m] of [['desert', desert], ['ridges', ridges]] as const) {
    describe(name, () => {
      const areas = trainingAreas(m);
      it('has simple polygons inside the sheet, with convex target areas inside their zones', () => {
        for (const a of areas) {
          expect(isSimplePolygon(a.polygon), a.id).toBe(true);
          for (const [x, y] of a.polygon) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(m.terrain.width);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(m.terrain.height);
          }
          if (a.kind === 'firing') {
            expect(a.targets?.length, a.id).toBeGreaterThan(0);
            for (const t of a.targets!) {
              expect(isConvexPolygon(t)).toBe(true);
              expect(t.every((p) => pointInPolygon(a.polygon, p))).toBe(true);
            }
          } else expect(a.targets).toBeUndefined();
        }
      });
      it('has firing zones bounded mostly by roads, tracks and wadis', () => {
        for (const a of areas.filter((x) => x.kind === 'firing')) expect(boundarySupport(m, a).share, a.id).toBeGreaterThan(0.5);
      });
      it('has no village, spring or trig point inside a zone, and a minefield off every way', () => {
        for (const a of areas) {
          const bad = landmarks(m).filter((l) => ['village', 'spring', 'trig'].includes(l.kind) && pointInPolygon(a.polygon, l.at));
          expect(bad.map((l) => l.id), a.id).toEqual([]);
        }
        const mf = areas.find((a) => a.kind === 'minefield')!;
        for (const w of m.features.ways) for (const p of w.points) expect(pointPolygonDistance(mf.polygon, p), w.id).toBeGreaterThan(100);
      });
      it('keeps the target areas TARGET_BUFFER_M from the ways round the zone', () => {
        for (const a of areas.filter((x) => x.kind === 'firing')) {
          for (const t of a.targets!) for (const w of m.features.ways) for (const p of w.points) expect(pointPolygonDistance(t, p), `${a.id} ${w.id}`).toBeGreaterThan(TARGET_BUFFER_M);
        }
      });
    });
  }
  it('names the zones with fictional letters, not numbers', () => {
    expect(trainingAreas(desert).map((a) => a.nameHe)).toEqual(['שטח אש א׳', 'שטח אש ב׳', 'שדה מוקשים']);
    expect(BOUNDARY_OFFSET_M).toBe(60);
  });
});

describe('route conflicts', () => {
  const a = trainingAreas(desert)[0];
  it('finds the entry and exit of a leg through a zone', () => {
    const c = routeConflicts(desert, { points: [[800, 2000], [2600, 2000]] });
    const sp = c.legs[0].spans;
    expect(sp).toHaveLength(1);
    expect(sp[0].areaId).toBe('fz-a');
    expect(sp[0].startsInside).toBe(false);
    expect(sp[0].endsInside).toBe(false);
    expect(pointInPolygon(a.polygon, [800 + (sp[0].from + sp[0].to) / 2, 2000])).toBe(true);
    expect(c.clear).toBe(false);
  });
  it('knows a leg that starts or ends inside', () => {
    const c = routeConflicts(desert, { points: [[1400, 1980], [900, 1980]] });
    expect(c.legs[0].spans[0].startsInside).toBe(true);
    expect(c.legs[0].spans[0].from).toBe(0);
    expect(c.points[0].inside).toEqual(['fz-a']);
    const d = routeConflicts(desert, { points: [[900, 1980], [1400, 1980]] });
    expect(d.legs[0].spans[0].endsInside).toBe(true);
  });
  it('flags a waypoint closer than the buffer to a target area', () => {
    const c = routeConflicts(desert, { points: [[1400, 1980], [1000, 1980]] });
    expect(c.points[0].nearest?.d).toBeCloseTo(160);
    expect(c.points[0].underBuffer).toBe(true);
  });
  it('flags a leg that passes under the buffer without entering the zone', () => {
    // 150 m south of the target area's edge, inside the zone: a synthetic zone with the target at its edge
    const z = { id: 'z', kind: 'firing' as const, nameHe: 'שטח אש א׳', polygon: [[0, 0], [100, 0], [100, 100], [0, 100]] as Pt[], targets: [[[0, 0], [100, 0], [100, 100], [0, 100]] as Pt[]] };
    const c = routeConflicts(desert, { points: [[-150, -300], [-150, 500]] }, [z]);
    expect(c.legs[0].spans).toEqual([]);
    expect(c.legs[0].closest?.d).toBeCloseTo(150);
    expect(c.legs[0].underBuffer).toBe(true);
    expect(describeConflicts(c, [z]).map((x) => x.text)).toEqual(['רגל 1 עוברת במרחק 150 מ׳ מאזור מטרות (שטח אש א׳)']);
    expect(routeClear(desert, { points: [[-300, -300], [-300, 500]] }, [z])).toBe(true);
  });
  it('finds the minefield', () => {
    const c = routeConflicts(desert, { points: [at('spring-1'), at('village-1')] });
    expect(c.legs[0].spans.map((s) => s.areaId)).toEqual(['mf-1']);
    expect(c.legs[0].spans[0].kind).toBe('minefield');
  });
  it('returns nothing on a map without areas', () => {
    const hills = buildMap(PRESETS.hills);
    expect(routeConflicts(hills, { points: [[0, 0], [5000, 4000]] }).clear).toBe(true);
  });
  it('writes the conflicts in Hebrew, with ״ and ׳', () => {
    const c = routeConflicts(desert, { points: [[800, 2000], [2600, 2000]] });
    const lines = describeConflicts(c, trainingAreas(desert));
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toMatch(/^רגל 1 נכנסת לשטח אש א׳ אחרי \d+ מ׳ ויוצאת אחרי \d+ מ׳$/);
    expect(lines[0].text).not.toContain('"');
  });
});

describe('cut-off time', () => {
  it('holds the four IDF paces', () => {
    expect(IDF_PACE_KMH).toEqual({ day: 4, night: 2.5, dayHeavy: 3.5, nightHeavy: 2 });
    expect(SAFETY_HOUR_MIN).toBe(60);
  });
  it('adds walking at the IDF pace, breaks and the allowance to the start', () => {
    const c = cutoff({ lengthM: 10000, night: true, heavy: false, start: '21:00', breaksMin: 30, extraMin: 15 });
    expect(c.paceKmh).toBe(2.5);
    expect(c.walkMin).toBeCloseTo(240);
    expect(c.totalMin).toBeCloseTo(285);
    expect(c.cutoff).toBe('01:45');
  });
  it('rejects a start that is not HH:MM', () => {
    expect(() => cutoff({ lengthM: 1000, night: false, heavy: false, start: '9' })).toThrow(RangeError);
  });
  it('takes the longest route and adds an hour', () => {
    const s = safetyCutoff([{ lengthM: 6000 }, { lengthM: 8000 }], { night: false, heavy: false, start: '08:00' });
    expect(s.longestM).toBe(8000);
    expect(s.cutoff).toBe('10:00');
    expect(s.safety).toBe('11:00');
    expect(() => safetyCutoff([], { night: false, heavy: false, start: '08:00' })).toThrow(RangeError);
  });
});

describe('points table', () => {
  const plan = { points: [at('trig'), at('village-1'), [3125, 1790] as Pt, at('spring-1')] };
  it('numbers the points, with bearings in degrees and mils, distances and arrival times', () => {
    const rows = pointTable(desert, plan, { start: '20:00', factor: 1.25, controls: [2, 3], breaksMin: 10 });
    const rf = routeFacts(desert, plan, 1.25);
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3, 4]);
    expect(rows.map((r) => r.control)).toEqual([false, true, true, false]);
    expect(rows[0].magAz).toBeUndefined();
    expect(rows[0].eta).toBe('20:00');
    expect(rows[1].label).toBe('רמת אשחר');
    expect(rows[1].ref).toBe('2357/5626');
    expect(rows[1].magAz).toBeCloseTo(rf.legs[0].magAz, 8);
    expect(rows[1].magMils).toBeCloseTo(degToMils(rf.legs[0].magAz), 8);
    expect(rows[3].cumM).toBeCloseTo(rf.length, 6);
    // halts of 10 min at the two control points push the later arrivals
    expect(rows[1].etaMin).toBeCloseTo(rf.legs[0].minutes, 8);
    expect(rows[2].etaMin).toBeCloseTo(rf.legs[0].minutes + 10 + rf.legs[1].minutes, 8);
    expect(rows[3].etaMin).toBeCloseTo(rf.minutes + 20, 8);
  });
  it('puts no halt at the last point', () => {
    const rows = pointTable(desert, plan, { start: '08:00', controls: [4], breaksMin: 10 });
    expect(rows[3].etaMin).toBeCloseTo(routeFacts(desert, plan).minutes, 8);
  });
});

describe('chapter 9 scenes', () => {
  it('mil rule against exact at 1, 2 and 5 km (a 10-mil width)', () => {
    const rows = [1000, 2000, 5000].map((d) => [milRule(10, d), Math.round(milWidth(10, d) * 100) / 100]);
    expect(rows).toEqual([[10, 9.82], [20, 19.64], [50, 49.09]]);
  });
  it('correction: 60 m off the line, 1.5 km to go → 40 mils by the rule, 41 exactly', () => {
    const c = correctionMils(60, 1500);
    expect([c.rule, Math.round(c.exact)]).toEqual([40, 41]);
    const d = correctionMils(100, 500);
    expect([d.rule, Math.round(d.exact)]).toEqual([200, 201]);
  });
  it('desert: ruin-1 → village-1 straight crosses שטח אש א׳; the road-1 detour is clear and 1.0 km longer', () => {
    const straight = { points: [at('ruin-1'), at('village-1')] };
    const c = routeConflicts(desert, straight);
    expect(c.clear).toBe(false);
    expect(c.legs[0].spans).toHaveLength(1);
    expect(Math.round(c.legs[0].spans[0].from)).toBe(496);
    expect(Math.round(c.legs[0].spans[0].to)).toBe(1336);
    expect(Math.round(c.legs[0].closest!.d)).toBe(84);
    expect(describeConflicts(c, trainingAreas(desert)).map((x) => x.text)).toEqual(['רגל 1 נכנסת לשטח אש א׳ אחרי 500 מ׳ ויוצאת אחרי 1340 מ׳']);
    // the detour: one extra waypoint on road-1 west of the zone, then along road-1 to the village
    const detour = { points: [at('ruin-1'), [947, 1470] as Pt, at('village-1')], follow: [null, 'road-1'] };
    expect(routeClear(desert, detour)).toBe(true);
    const fs = routeFacts(desert, straight);
    const fd = routeFacts(desert, detour);
    expect(Math.round(fs.length)).toBe(3205);
    expect(Math.round(fd.length)).toBe(4237);
    expect(Math.round(fd.length - fs.length)).toBe(1033);
    expect(fs.minutes).toBeCloseTo(58.5, 1);
    expect(fd.minutes).toBeCloseTo(60.8, 1);
    expect(fs.climb).toBe(200);
    expect(fd.climb).toBe(100);
    // the clear route stays at least the buffer from every target area
    for (const l of routeConflicts(desert, detour).legs) expect(l.closest!.d).toBeGreaterThan(TARGET_BUFFER_M);
  });
  it('desert: spring-1 → village-1 meets the minefield at 893–949 m', () => {
    const c = routeConflicts(desert, { points: [at('spring-1'), at('village-1')] });
    expect(c.legs[0].spans.map((s) => [s.areaId, Math.round(s.from), Math.round(s.to)])).toEqual([['mf-1', 893, 949]]);
  });
  it('cut-off of a 12 km route starting at 20:00 with 30 min of breaks', () => {
    const run = (night: boolean, heavy: boolean) => cutoff({ lengthM: 12000, night, heavy, start: '20:00', breaksMin: 30 });
    expect(run(false, false).cutoff).toBe('23:30');
    expect(run(false, true).cutoff).toBe('23:56');
    expect(run(true, false).cutoff).toBe('01:18');
    expect(run(true, true).cutoff).toBe('02:30');
    expect(Math.round(run(true, false).walkMin)).toBe(288);
  });
  it('safety cut-off of three routes (9.0, 11.5, 10.2 km) at night from 21:00 with 40 min of breaks', () => {
    const s = safetyCutoff([{ lengthM: 9000 }, { lengthM: 11500 }, { lengthM: 10200 }], { night: true, heavy: false, start: '21:00', breaksMin: 40 });
    expect(s).toEqual({ longestM: 11500, cutoff: '02:16', safety: '03:16' });
  });
  it('points table of a 4-point desert route with two control points', () => {
    const plan = { points: [at('trig'), at('village-1'), [3125, 1790] as Pt, at('spring-1')] };
    const rows = pointTable(desert, plan, { start: '20:00', factor: 1.25, controls: [2, 3], breaksMin: 10 });
    expect(rows.map((r) => [r.n, r.ref, Math.round(r.magAz ?? -1), Math.round(r.magMils ?? -1), Math.round(r.cumM), r.eta, r.control])).toEqual([
      [1, '2345/5633', -1, -1, 0, '20:00', false],
      [2, '2357/5626', 116, 2065, 1402, '20:24', true],
      [3, '2351/5617', 210, 3740, 2395, '21:02', true],
      [4, '2348/5611', 201, 3573, 3080, '21:27', false],
    ]);
  });

  it('lessons 9.2 and 9.3: the night plan trig → village-1 → (3125, 1790) → spring-1 at the course night factor 1.6, from 20:00', () => {
    const plan = { points: [at('trig'), at('village-1'), [3125, 1790] as Pt, at('spring-1')] };
    const eta = (controls: number[]) => pointTable(desert, plan, { start: '20:00', factor: 1.6, controls, breaksMin: 10 }).map((r) => r.eta);
    expect(eta([3])).toEqual(['20:00', '20:30', '21:07', '21:36']);
    expect(eta([2, 3])).toEqual(['20:00', '20:30', '21:17', '21:46']);
    // the IDF cut-off for its 3080 m at night, with one or two 10-minute halts; heavier load; by day
    const cut = (o: { night?: boolean; heavy?: boolean; breaksMin: number }) =>
      cutoff({ lengthM: 3080, night: o.night ?? true, heavy: o.heavy ?? false, start: '20:00', breaksMin: o.breaksMin }).cutoff;
    expect([cut({ breaksMin: 10 }), cut({ breaksMin: 20 }), cut({ breaksMin: 20, heavy: true }), cut({ breaksMin: 20, night: false })]).toEqual(['21:24', '21:34', '21:52', '21:06']);
    expect(routeClear(desert, plan)).toBe(true);
    // a clear route can still pass close to a hazard: leg 2 passes 29 m from the minefield; along track-2, 179 m
    const mf = trainingAreas(desert).find((a) => a.kind === 'minefield')!;
    const leg2 = (p: { points: Pt[]; follow?: (string | null)[] }) => pathPolygonDistance(routeFacts(desert, p).legs[0].path, mf.polygon).d;
    expect(Math.round(leg2({ points: [at('village-1'), [3125, 1790]] }))).toBe(29);
    expect(Math.round(leg2({ points: [at('village-1'), [3125, 1790]], follow: ['track-2'] }))).toBe(179);
    expect(safetyCutoff([{ lengthM: 3080 }, { lengthM: 3650 }, { lengthM: 4240 }], { night: true, heavy: false, start: '20:00', breaksMin: 10 }).safety).toBe('22:52');
  });

  it('exam scenes (ridges): a night route past two controls against its cut-off; רמת אשחר → עין הנקרה through שטח אש א׳ and its clear detour', () => {
    const R = (id: string): Pt => landmarkById(ridges, id)!.at;
    // exam 1: village-1 along path-1 to trig, then village-2 and ruin-1; Naismith × 1.6 from 19:30 with 10-minute halts
    const p1 = { points: [R('village-1'), R('trig'), R('village-2'), R('ruin-1')], follow: ['path-1', null, null] };
    const rows = pointTable(ridges, p1, { start: '19:30', factor: 1.6, controls: [2, 3], breaksMin: 10 });
    expect(rows.map((r) => r.eta)).toEqual(['19:30', '21:03', '21:45', '22:39']);
    expect(Math.round(routeFacts(ridges, p1).length)).toBe(5158);
    expect(routeClear(ridges, p1)).toBe(true);
    expect(cutoff({ lengthM: 5158, night: true, heavy: false, start: '19:30', breaksMin: 20 }).cutoff).toBe('21:54');
    // exam 2: the straight leg is inside fz-a from 2114 to 2382 m; along track-2 via (2625, 1163) it is clear, 3707 m, 64.5 min
    const straight = { points: [R('village-2'), R('spring-2')] };
    const c = routeConflicts(ridges, straight);
    expect([Math.round(c.legs[0].spans[0].from), Math.round(c.legs[0].spans[0].to)]).toEqual([2114, 2382]);
    const detour = { points: [R('village-2'), [2625, 1163] as Pt, R('spring-2')], follow: ['track-2', null] };
    expect(routeClear(ridges, detour)).toBe(true);
    const fd = routeFacts(ridges, detour);
    expect([Math.round(fd.length), Math.round(fd.minutes * 10) / 10]).toEqual([3707, 64.5]);
    expect(Math.round(routeFacts(ridges, straight).minutes * 10) / 10).toBe(69.1);
  });
});

import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { pathLength, type Pt } from '~/terrain/geo';
import { landmarkById, landmarks } from '~/terrain/orientation';
import { naismithMinutes, SNAP_TO_WAY, projectOnPolyline } from '~/terrain/route';
import { isSimplePolygon, pathPolygonDistance, pointInPolygon, trainingAreas, TARGET_BUFFER_M } from '~/terrain/military';
import {
  DEFAULT_MIN_TRAIL_PCT,
  ON_TRAIL_M,
  ON_WAY_M,
  SAMPLE_M,
  SAME_COLOUR_GAP_M,
  TRAIL_COLOURS,
  classifyPath,
  describeTrailCheck,
  mapWithTrails,
  markedTrails,
  natureReserves,
  polylineGap,
  reserveAt,
  routeTrailCheck,
  sameColourMeetings,
  trailById,
  trailFullName,
  trailLabel,
  trailPath,
  trailRouteOk,
} from '~/terrain/trails';

const hills = buildMap(PRESETS.hills);
const hills2 = buildMap(PRESETS.hills2);
const desert = buildMap(PRESETS.desert);
const ridges = buildMap(PRESETS.ridges);
const plain = buildMap(PRESETS.plain);
const at = (m: typeof desert, id: string): Pt => landmarkById(m, id)!.at;

describe('the course trails', () => {
  it('has 2 to 4 trails on hills, hills2 and desert, none elsewhere', () => {
    expect(markedTrails(hills).map((t) => t.id)).toEqual(['trail-1', 'trail-2', 'trail-3', 'trail-4']);
    expect(markedTrails(hills2).map((t) => t.id)).toEqual(['trail-1', 'trail-2', 'trail-3', 'trail-4']);
    expect(markedTrails(desert).map((t) => t.id)).toEqual(['trail-1', 'trail-2', 'trail-3']);
    expect(markedTrails(ridges)).toEqual([]);
    expect(markedTrails(plain)).toEqual([]);
  });

  it('pins the trail lengths (a change to the generator or the data shows here)', () => {
    expect(markedTrails(hills).map((t) => Math.round(t.length))).toEqual([4573, 2237, 2202, 1989]);
    expect(markedTrails(hills2).map((t) => Math.round(t.length))).toEqual([3577, 4719, 1598, 2780]);
    expect(markedTrails(desert).map((t) => Math.round(t.length))).toEqual([1695, 4257, 1305]);
  });

  it('gives every trail a local colour, its own number, an id no way has, and a polyline of its length', () => {
    for (const m of [hills, hills2, desert]) {
      const ts = markedTrails(m);
      expect(new Set(ts.map((t) => t.number)).size).toBe(ts.length);
      expect(new Set(ts.map((t) => t.id)).size).toBe(ts.length);
      for (const t of ts) {
        expect(TRAIL_COLOURS).toContain(t.colour);
        expect(m.features.ways.some((w) => w.id === t.id)).toBe(false);
        expect(t.points.length).toBeGreaterThan(10);
        expect(t.length).toBeCloseTo(pathLength(t.points), 6);
        expect(trailLabel(t)).toMatch(/^שביל /);
        expect(trailFullName(t)).toContain(t.nameHe!);
      }
    }
  });

  it('records the segments: they tile the trail, and a followed way is one of the map\'s', () => {
    for (const m of [hills, hills2, desert]) {
      for (const t of markedTrails(m)) {
        expect(t.segments[0].from).toBe(0);
        expect(t.segments[t.segments.length - 1].to).toBeCloseTo(t.length, 6);
        for (let i = 1; i < t.segments.length; i++) expect(t.segments[i].from).toBeCloseTo(t.segments[i - 1].to, 6);
        for (const s of t.segments) if (s.on) expect(m.features.ways.some((w) => w.id === s.on)).toBe(true);
      }
    }
  });

  it('builds a trail that follows a way from that way: hills trail-1 is path-1, desert trail-2 starts on track-2', () => {
    const t1 = trailById(hills, 'trail-1')!;
    expect(t1.segments).toEqual([{ from: 0, to: expect.closeTo(4573.2, 0), on: 'path-1' }]);
    const path1 = hills.features.ways.find((w) => w.id === 'path-1')!;
    expect(t1.length).toBeCloseTo(pathLength(path1.points), 0);
    const t2 = trailById(desert, 'trail-2')!;
    expect(t2.segments.map((s) => s.on)).toEqual(['track-2', null]);
    expect(t2.segments[0].to).toBeCloseTo(2814, 0);
  });

  it('makes new footpaths with the generator\'s least-cost search: they climb gently and cross a wadi rarely', () => {
    const t = trailById(hills, 'trail-3')!;
    expect(t.segments.every((s) => s.on === null)).toBe(true);
    // 2202 m for an air distance of 1997 m: a footpath, not a straight line
    expect(t.length / Math.hypot(at(hills, 'ruin-1')[0] - at(hills, 'village-2')[0], at(hills, 'ruin-1')[1] - at(hills, 'village-2')[1])).toBeGreaterThan(1.02);
    expect(t.length).toBeLessThan(2400);
  });

  it('starts and ends each trail at the landmarks the data names', () => {
    const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const t = trailById(hills2, 'trail-3')!;
    expect(near(t.points[0], at(hills2, 'spring-1'))).toBeLessThan(40);
    expect(near(t.points[t.points.length - 1], at(hills2, 'peak-4'))).toBeLessThan(40);
    const d = trailById(desert, 'trail-3')!;
    expect(near(d.points[0], at(desert, 'peak-5'))).toBeLessThan(40);
    expect(near(d.points[d.points.length - 1], at(desert, 'peak-1'))).toBeLessThan(40);
  });

  it('never lets two trails of one colour meet (facts §4)', () => {
    for (const m of [hills, hills2, desert, ridges, plain]) expect(sameColourMeetings(m)).toEqual([]);
    // the helper does find a meeting: two parallel lines 100 m apart are under the gap
    const a: Pt[] = [[0, 0], [1000, 0]];
    const b: Pt[] = [[0, 100], [1000, 100]];
    expect(polylineGap(a, b)).toBeCloseTo(100, 6);
    expect(polylineGap(a, b)).toBeLessThan(SAME_COLOUR_GAP_M);
    expect(polylineGap(a, [[0, 400], [900, 400]])).toBeCloseTo(400, 6);
  });

  it('keeps every trail out of the chapter 9 training areas and 200 m from the target areas', () => {
    for (const m of [desert, ridges, hills, hills2]) {
      for (const a of trainingAreas(m)) {
        for (const t of markedTrails(m)) {
          expect(t.points.some((p) => pointInPolygon(a.polygon, p))).toBe(false);
          for (const tg of a.targets ?? []) expect(pathPolygonDistance(t.points, tg).d).toBeGreaterThan(TARGET_BUFFER_M);
        }
      }
    }
  });
});

describe('nature reserves', () => {
  it('has one fictional reserve on hills, hills2 and desert, none elsewhere', () => {
    for (const m of [hills, hills2, desert]) {
      const rs = natureReserves(m);
      expect(rs).toHaveLength(1);
      expect(rs[0].nameHe).toMatch(/^שמורת טבע /);
      expect(isSimplePolygon(rs[0].polygon)).toBe(true);
    }
    expect(natureReserves(ridges)).toEqual([]);
    expect(natureReserves(plain)).toEqual([]);
  });

  it('keeps villages and training areas out, and lies inside the sheet', () => {
    for (const m of [hills, hills2, desert]) {
      const r = natureReserves(m)[0];
      for (const v of m.features.villages) expect(pointInPolygon(r.polygon, v.at)).toBe(false);
      for (const [x, y] of r.polygon) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(m.terrain.width);
        expect(y).toBeLessThanOrEqual(m.terrain.height);
      }
      for (const a of trainingAreas(m)) {
        expect(a.polygon.some((p) => pointInPolygon(r.polygon, p))).toBe(false);
        expect(r.polygon.some((p) => pointInPolygon(a.polygon, p))).toBe(false);
      }
    }
  });

  it('contains parts of trails, and says which landmarks lie inside', () => {
    const inside = (m: typeof desert) => landmarks(m).filter((l) => reserveAt(m, l.at)).map((l) => l.id).sort();
    expect(inside(hills)).toEqual(['antenna', 'peak-1', 'spring-1', 'trig']);
    expect(inside(hills2)).toEqual(['peak-2', 'peak-4', 'ruin-1', 'spring-1', 'spring-2']);
    expect(inside(desert)).toEqual(['antenna', 'peak-1']);
    for (const m of [hills, hills2, desert]) {
      const r = natureReserves(m)[0];
      const some = markedTrails(m).filter((t) => t.points.some((p) => pointInPolygon(r.polygon, p)));
      expect(some.length).toBeGreaterThanOrEqual(1);
    }
    // a trail lies wholly inside the reserve on each sheet
    expect(markedTrails(hills)[1].points.every((p) => pointInPolygon(natureReserves(hills)[0].polygon, p))).toBe(true);
    expect(markedTrails(hills2)[2].points.every((p) => pointInPolygon(natureReserves(hills2)[0].polygon, p))).toBe(true);
  });
});

describe('trail helpers', () => {
  it('cuts the part of a trail between two points on it, in the direction of walking', () => {
    const t = trailById(hills, 'trail-2')!;
    const a = t.points[10];
    const b = t.points[40];
    const sub = trailPath(hills, 'trail-2', a, b);
    expect(sub[0][0]).toBeCloseTo(a[0], 6);
    expect(sub[sub.length - 1][0]).toBeCloseTo(b[0], 6);
    const sa = projectOnPolyline(t.points, a).s;
    const sb = projectOnPolyline(t.points, b).s;
    expect(pathLength(sub)).toBeCloseTo(sb - sa, 3);
    const back = trailPath(hills, 'trail-2', b, a);
    expect(back[0][0]).toBeCloseTo(b[0], 6);
    expect(() => trailPath(hills, 'trail-9', a, b)).toThrow(RangeError);
  });

  it('lists each trail as a way of the derived map, and leaves the original map alone', () => {
    const n = hills.features.ways.length;
    const fm = mapWithTrails(hills);
    expect(fm.features.ways).toHaveLength(n + 4);
    expect(fm.features.ways.slice(n).map((w) => w.id)).toEqual(['trail-1', 'trail-2', 'trail-3', 'trail-4']);
    expect(hills.features.ways).toHaveLength(n);
    expect(mapWithTrails(hills)).toBe(fm);
    expect(mapWithTrails(ridges)).toBe(ridges);
  });

  it('classifies a path by the nearest trail, then way, and joins neighbours', () => {
    const t = trailById(desert, 'trail-1')!;
    const st = classifyPath(desert, t.points);
    expect(st.every((s) => s.kind === 'trail')).toBe(true);
    expect(st[st.length - 1].to).toBeCloseTo(t.length, 6);
    // 100 m off the trail is open ground, and the stretch is one piece
    const off: Pt[] = [[0, 0], [100, 0]];
    expect(classifyPath(desert, off)).toEqual([{ kind: 'open', id: undefined, from: 0, to: 100, reserve: null, forbidden: false }]);
    expect(ON_TRAIL_M).toBe(20);
    expect(ON_WAY_M).toBe(20);
    expect(SAMPLE_M).toBe(5);
  });
});

describe('recorded scenes: the route check', () => {
  it('scene A, all on marked trails (desert village-1 → trig along trail-1)', () => {
    const c = routeTrailCheck(desert, { points: [at(desert, 'village-1'), at(desert, 'trig')], follow: ['trail-1'] });
    expect(c.legs).toHaveLength(1);
    expect(c.length).toBeCloseTo(1719.7, 0);
    expect(c.climb).toBe(320);
    expect(c.minutes).toBeCloseTo(52.64, 1);
    expect(c.minutes).toBeCloseTo(naismithMinutes(c.length, c.climb), 6);
    expect(c.trailM).toBeCloseTo(1714.7, 0);
    expect(c.wayM).toBe(0);
    expect(c.openM).toBeCloseTo(5, 0);
    expect(c.trailShare).toBeGreaterThan(0.99);
    expect(c.forbiddenM).toBe(0);
    expect(c.allowed).toBe(true);
    expect(trailRouteOk(c)).toBe(true);
    expect(describeTrailCheck(desert, c)).toEqual([]);
  });

  it('scene A on hills: 4.6 km along trail-1 is all on the trail, 28 % of it inside the reserve, and allowed', () => {
    const c = routeTrailCheck(hills, { points: [at(hills, 'village-1'), at(hills, 'trig')], follow: ['trail-1'] });
    expect(c.length).toBeCloseTo(4598.2, 0);
    expect(c.climb).toBe(360);
    expect(c.minutes).toBeCloseTo(91.18, 1);
    expect(c.trailShare).toBe(1);
    const inReserve = c.legs[0].stretches.filter((s) => s.reserve).reduce((a, s) => a + s.to - s.from, 0);
    expect(inReserve).toBeGreaterThan(1000);
    expect(c.allowed).toBe(true);
  });

  it('scene B, a dirt road outside the reserve (desert: trail-2 to building-1, then track-2 on)', () => {
    const c = routeTrailCheck(desert, { points: [at(desert, 'village-1'), at(desert, 'building-1'), [4238, 175]], follow: ['trail-2', 'track-2'] });
    expect(c.legs.map((l) => Math.round(l.length))).toEqual([2871, 623]);
    expect(c.length).toBeCloseTo(3494, 0);
    expect(c.climb).toBe(210);
    expect(c.minutes).toBeCloseTo(62.93, 1);
    expect(c.legs[0].trailShare).toBe(1);
    expect(c.legs[1].wayM).toBeCloseTo(558.1, 0);
    expect(c.legs[1].stretches.some((s) => s.kind === 'way' && s.id === 'track-2')).toBe(true);
    expect(c.trailM).toBeCloseTo(2935.9, 0);
    expect(c.wayM).toBeCloseTo(558.1, 0);
    expect(c.openM).toBe(0);
    expect(c.trailShare).toBeCloseTo(0.8403, 3);
    expect(c.forbiddenM).toBe(0);
    expect(c.allowed).toBe(true);
    // a dirt road is not a marked trail: with the default 80 % the route passes, with 90 % it does not
    expect(trailRouteOk(c, DEFAULT_MIN_TRAIL_PCT)).toBe(true);
    expect(trailRouteOk(c, 90)).toBe(false);
  });

  it('scene C, straight across the reserve off every trail: forbidden (desert peak-5 → peak-1)', () => {
    const c = routeTrailCheck(desert, { points: [at(desert, 'peak-5'), at(desert, 'peak-1')] });
    expect(c.length).toBeCloseTo(1252.2, 0);
    expect(c.climb).toBe(100);
    expect(c.minutes).toBeCloseTo(25.03, 1);
    expect(c.trailM).toBeCloseTo(474, 0);
    expect(c.openM).toBeCloseTo(778.3, 0);
    expect(c.forbiddenM).toBeCloseTo(733.4, 0);
    expect(c.allowed).toBe(false);
    expect(trailRouteOk(c, 0)).toBe(false);
    const f = c.legs[0].forbidden;
    expect(f.map((s) => [Math.round(s.from), Math.round(s.to)])).toEqual([[284, 319], [364, 918], [1063, 1207]]);
    expect(f.every((s) => s.kind === 'open' && s.reserve === 'reserve-1')).toBe(true);
    const lines = describeTrailCheck(desert, c);
    expect(lines).toHaveLength(3);
    expect(lines[1].text).toBe('רגל 1: מ-360 מ׳ עד 920 מ׳ בשמורת טבע גבעת הסלעים, מחוץ לשביל מסומן');
    // the same two points along trail-3 are all on the trail and allowed
    const ok = routeTrailCheck(desert, { points: [at(desert, 'peak-5'), at(desert, 'peak-1')], follow: ['trail-3'] });
    expect(ok.trailShare).toBe(1);
    expect(ok.allowed).toBe(true);
    expect(ok.length).toBeCloseTo(1305, 0);
  });

  it('scene C on hills: spring-2 → peak-1 enters the reserve for 385 m', () => {
    const c = routeTrailCheck(hills, { points: [at(hills, 'spring-2'), at(hills, 'peak-1')] });
    expect(c.length).toBeCloseTo(1698.5, 0);
    expect(c.climb).toBe(300);
    expect(c.forbiddenM).toBeCloseTo(384.7, 0);
    expect(c.legs[0].forbidden).toHaveLength(1);
    expect(c.allowed).toBe(false);
  });

  it('keeps the three kinds and the stretches consistent on any route', () => {
    const plan = { points: [at(hills, 'village-2'), at(hills, 'village-1'), at(hills, 'trig')], follow: ['track-1', 'trail-1'] };
    const c = routeTrailCheck(hills, plan);
    for (const l of c.legs) {
      expect(l.trailM + l.wayM + l.openM).toBeCloseTo(l.length, 6);
      expect(l.stretches[0].from).toBe(0);
      expect(l.stretches[l.stretches.length - 1].to).toBeCloseTo(l.length, 6);
      for (let i = 1; i < l.stretches.length; i++) expect(l.stretches[i].from).toBeCloseTo(l.stretches[i - 1].to, 6);
      for (const s of l.stretches) expect(s.forbidden).toBe(s.reserve !== null && s.kind !== 'trail');
    }
    expect(c.length).toBeCloseTo(c.legs.reduce((a, l) => a + l.length, 0), 6);
    expect(c.trailM + c.wayM + c.openM).toBeCloseTo(c.length, 6);
    // track-1 leaves the village beside trail-3 and ends beside path-1: only the middle is an unmarked way
    expect(c.legs[0].wayM).toBeGreaterThan(2000);
    expect(c.legs[0].trailM).toBeGreaterThan(1500);
  });

  it('applies the Naismith factor to the time', () => {
    const plan = { points: [at(desert, 'village-1'), at(desert, 'trig')], follow: ['trail-1'] };
    expect(routeTrailCheck(desert, plan, 1.5).minutes).toBeCloseTo(routeTrailCheck(desert, plan).minutes * 1.5, 6);
  });

  it('flags a leg planned along a trail that its ends are not on, and walks it straight', () => {
    const c = routeTrailCheck(desert, { points: [at(desert, 'village-1'), at(desert, 'peak-5')], follow: ['trail-3'] });
    expect(c.legs[0].offWay).toBe(true);
    expect(c.legs[0].follow).toBeUndefined();
    expect(c.legs[0].path).toHaveLength(2);
    expect(SNAP_TO_WAY).toBe(60);
  });

  it('treats a road inside the reserve as forbidden to walk on (REG79 r.10)', () => {
    // hills road-2 east of the trail-2 crossing: follow the road from inside the reserve to its end at the sheet edge
    const road = hills.features.ways.find((w) => w.id === 'road-2')!;
    const end = road.points[road.points.length - 1];
    const start = road.points.find((p) => pointInPolygon(natureReserves(hills)[0].polygon, p))!;
    const c = routeTrailCheck(hills, { points: [start, end], follow: ['road-2'] });
    expect(c.legs[0].stretches.some((s) => s.kind === 'way' && s.id === 'road-2' && s.forbidden)).toBe(true);
    expect(c.allowed).toBe(false);
  });

  it('has no leg and no share for a route of one point', () => {
    const c = routeTrailCheck(hills, { points: [at(hills, 'village-1')] });
    expect(c.legs).toEqual([]);
    expect(c.trailShare).toBe(0);
    expect(trailRouteOk(c)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { buildMap } from "~/terrain/map";
import { PRESETS } from "~/terrain/presets";
import { dist, pathLength, type Pt } from "~/terrain/geo";
import { landmarkById } from "~/terrain/orientation";
import { routeFacts } from "~/terrain/route";
import {
  COVERAGE_RANGE_M,
  MAST_HEIGHT_M,
  OFFLINE_MARGIN_M,
  antennaOf,
  batteryInputProblem,
  batteryLevelAt,
  batteryPlan,
  coverageAlong,
  coverageAt,
  coverageGrid,
  gpsFix,
  offlineCovers,
  positionAt,
  recordTrack,
  rectOf,
  routeTimeline,
  shareMessage,
  tileState,
} from "~/terrain/phone";

const hills = buildMap(PRESETS.hills);
const at = (id: string): Pt => landmarkById(hills, id)!.at;
const toTrig = [at("village-1"), at("trig")];

describe("coverage (the course's simplified model)", () => {
  it("the antenna of hills stands at the antenna landmark; the mast is 40 m", () => {
    expect(antennaOf(hills)!.at).toEqual([5390, 1580]);
    expect(MAST_HEIGHT_M).toBe(40);
  });
  it("covered within range with a clear line to the mast; blocked by a ridge; out of range", () => {
    expect(coverageAt(hills, at("antenna")).covered).toBe(true);
    expect(coverageAt(hills, at("trig"))).toMatchObject({ covered: true, reason: "covered" });
    expect(coverageAt(hills, at("trig")).distance).toBeCloseTo(1342, -1);
    const spring = coverageAt(hills, at("spring-1"));
    expect(spring.covered).toBe(false);
    expect(spring.reason).toBe("blocked");
    expect(spring.distance).toBeLessThan(COVERAGE_RANGE_M);
    const far = coverageAt(hills, at("village-1"));
    expect(far.distance).toBeLessThan(COVERAGE_RANGE_M);
    expect(coverageAt(hills, [100, 100]).reason).toBe("range");
    expect(coverageAt(hills, [-5, 100]).reason).toBe("off-sheet");
  });
  it("a map without an antenna has no coverage anywhere", () => {
    const bare = { ...hills, features: { ...hills.features, points: hills.features.points.filter((p) => p.kind !== "antenna") } };
    expect(antennaOf(bare)).toBeUndefined();
    expect(coverageAt(bare, at("trig")).reason).toBe("no-mast");
  });
  it("the grid: about 31 % of the hills sheet has coverage, and it is cached", () => {
    const g = coverageGrid(hills);
    expect(g.share).toBeCloseTo(0.311, 2);
    expect(g.nx).toBe(60);
    expect(g.ny).toBe(45);
    expect(coverageGrid(hills)).toBe(g);
    // the cell holding the antenna is covered, the corner far away is not
    expect(g.covered[Math.floor(5390 / 100) + Math.floor(1580 / 100) * g.nx]).toBe(1);
    expect(g.covered[0]).toBe(0);
  });
  it("recorded scene: village-1 to the trig point, 3680 m, 2417 m with coverage in 4 pieces, longest gap 592 m", () => {
    const c = coverageAlong(hills, toTrig);
    expect(c.length).toBeCloseTo(3680, -1);
    expect(c.coveredM).toBeCloseTo(2417, -1);
    expect(c.uncoveredM).toBeCloseTo(1263, -1);
    expect(c.share).toBeCloseTo(0.657, 2);
    expect(c.longestGapM).toBeCloseTo(592, -1);
    expect(c.stretches[0]).toMatchObject({ from: 0, covered: false });
    expect(c.stretches[0].to).toBeCloseTo(592, -1);
    expect(c.stretches.filter((s) => s.covered)).toHaveLength(4);
    // the stretches tile the path with no hole
    for (let i = 1; i < c.stretches.length; i++) expect(c.stretches[i].from).toBeCloseTo(c.stretches[i - 1].to, 6);
    expect(c.stretches[c.stretches.length - 1].to).toBeCloseTo(c.length, 6);
    // an edge is where the model says it is, to a metre or so
    const edge = c.stretches[0].to;
    const pAt = (s: number): Pt => [at("village-1")[0] + ((at("trig")[0] - at("village-1")[0]) * s) / c.length, at("village-1")[1] + ((at("trig")[1] - at("village-1")[1]) * s) / c.length];
    expect(coverageAt(hills, pAt(edge - 2)).covered).toBe(false);
    expect(coverageAt(hills, pAt(edge + 2)).covered).toBe(true);
  });
  it("a path wholly with coverage has one stretch", () => {
    const c = coverageAlong(hills, [at("antenna"), at("peak-1")]);
    expect(c.stretches).toHaveLength(1);
    expect(c.share).toBe(1);
    expect(c.longestGapM).toBe(0);
  });
});

describe("offline map", () => {
  const path = toTrig;
  it("recorded scene: 2000,500 to 5400,3100 (8.8 km²) covers the route; 2250 on the west does not", () => {
    const ok = offlineCovers(rectOf([2000, 500], [5400, 3100]), path);
    expect(ok).toMatchObject({ covers: true, outsideM: 0, worstM: 0 });
    const bad = offlineCovers(rectOf([2250, 500], [5400, 3100]), path);
    expect(bad.covers).toBe(false);
    expect(bad.worstM).toBeCloseTo(150, 0);
    expect(bad.outsideM).toBeCloseTo(189, -1);
  });
  it("the margin counts: a rectangle that just contains the route does not cover it", () => {
    const tight = rectOf([2200, 700], [5150, 2900]);
    expect(offlineCovers(tight, path).covers).toBe(false);
    expect(offlineCovers(tight, path, 0).covers).toBe(true);
    expect(OFFLINE_MARGIN_M).toBe(100);
  });
  it("no rectangle covers nothing; the order of the corners does not matter", () => {
    expect(offlineCovers(null, path).covers).toBe(false);
    expect(rectOf([5400, 3100], [2000, 500])).toEqual(rectOf([2000, 500], [5400, 3100]));
  });
  it("tiles: online with coverage, offline inside the download, none elsewhere", () => {
    const r = rectOf([2000, 500], [3000, 1500]);
    expect(tileState(hills, at("trig"), r)).toBe("online");
    expect(tileState(hills, at("village-1"), r)).toBe("offline");
    expect(tileState(hills, at("village-1"), null)).toBe("none");
  });
  it("GPS gives a fix wherever there is no coverage: it is not the antenna's", () => {
    expect(coverageAt(hills, at("village-1")).covered).toBe(false);
    const f = gpsFix();
    expect(f.hasFix).toBe(true);
    expect(f.errorMetres).toBe(3);
    expect(gpsFix("canyon", 3).hasFix).toBe(false);
  });
});

describe("battery plan (the numbers are the reader's inputs)", () => {
  it("100 %, 10 %/h, 5 h, reserve 20: ends at 50 %, stays, 8 h available", () => {
    const p = batteryPlan({ startPct: 100, drainPctPerHour: 10, hours: 5, reservePct: 20 });
    expect(p).toMatchObject({ endPct: 50, usedPct: 50, marginPct: 30, stays: true, hoursAvailable: 8, averageDrain: 10, budgetPct: 100 });
  });
  it("20 %/h over 5 h ends at 0 and falls below the reserve; a bank of 50 % saves it", () => {
    const a = batteryPlan({ startPct: 100, drainPctPerHour: 20, hours: 5, reservePct: 20 });
    expect(a).toMatchObject({ endPct: 0, stays: false, hoursAvailable: 4 });
    const b = batteryPlan({ startPct: 100, drainPctPerHour: 20, hours: 5, reservePct: 20, bankPct: 50 });
    expect(b).toMatchObject({ endPct: 50, stays: true, hoursAvailable: 6.5, budgetPct: 150 });
  });
  it("a low drain for some hours: 6 h with 3 h at 5 %/h and 3 h at 20 %/h uses 75 %", () => {
    const p = batteryPlan({ startPct: 100, drainPctPerHour: 20, hours: 6, reservePct: 20, lowDrainPctPerHour: 5, lowHours: 3 });
    expect(p).toMatchObject({ usedPct: 75, endPct: 25, stays: true, highHours: 3, lowHours: 3, averageDrain: 12.5 });
    expect(p.hoursAvailable).toBeCloseTo(6.4, 6);
  });
  it("the end may be negative (the phone ran out); a reserve exactly met stays", () => {
    expect(batteryPlan({ startPct: 50, drainPctPerHour: 20, hours: 5, reservePct: 0 }).endPct).toBe(-50);
    expect(batteryPlan({ startPct: 100, drainPctPerHour: 20, hours: 4, reservePct: 20 }).stays).toBe(true);
  });
  it("no drain: unlimited hours; level along the walk falls linearly and stops at 0", () => {
    expect(batteryPlan({ startPct: 80, drainPctPerHour: 0, hours: 3, reservePct: 10 }).hoursAvailable).toBe(Infinity);
    const i = { startPct: 100, drainPctPerHour: 10, hours: 5, reservePct: 20 };
    expect(batteryLevelAt(i, 0)).toBe(100);
    expect(batteryLevelAt(i, 2.5)).toBe(75);
    expect(batteryLevelAt(i, 50)).toBe(0);
  });
  it("bad input: a problem is named and batteryPlan throws", () => {
    expect(batteryInputProblem({ startPct: 100, drainPctPerHour: 10, hours: 5, reservePct: 20 })).toBeNull();
    expect(batteryInputProblem({ startPct: 100, drainPctPerHour: -1, hours: 5, reservePct: 20 })).toMatch(/drainPctPerHour/);
    expect(batteryInputProblem({ startPct: 120, drainPctPerHour: 1, hours: 5, reservePct: 20 })).toMatch(/startPct/);
    expect(batteryInputProblem({ startPct: 100, drainPctPerHour: 10, hours: 2, reservePct: 20, lowDrainPctPerHour: 1, lowHours: 3 })).toMatch(/lowHours/);
    expect(batteryInputProblem({ startPct: 100, drainPctPerHour: NaN, hours: 2, reservePct: 20 })).not.toBeNull();
    expect(() => batteryPlan({ startPct: 100, drainPctPerHour: 10, hours: -1, reservePct: 20 })).toThrow(RangeError);
  });
});

describe("track and message", () => {
  it("a path every 100 m: 38 points for 3680 m, first and last kept; every 50 m: 75", () => {
    const t = recordTrack(toTrig, 100);
    expect(t).toHaveLength(38);
    expect(t[0]).toEqual(toTrig[0]);
    expect(t[t.length - 1]).toEqual(toTrig[1]);
    expect(recordTrack(toTrig, 50)).toHaveLength(75);
    expect(pathLength(t)).toBeCloseTo(3680, 0);
  });
  it("a winding path: the recorded track is shorter than the path (corners cut)", () => {
    const zig: Pt[] = [[0, 0], [60, 0], [60, 60], [120, 60], [120, 0], [180, 0]];
    const t = recordTrack(zig, 100);
    expect(pathLength(t)).toBeLessThan(pathLength(zig));
  });
  it("a walk's samples are thinned to one per everyM, ends kept", () => {
    const walk = Array.from({ length: 101 }, (_, i) => ({ at: [i * 10, 0] as Pt }));
    const t = recordTrack(walk, 100);
    expect(t).toHaveLength(11);
    expect(t[10]).toEqual([1000, 0]);
    expect(() => recordTrack(toTrig, 0)).toThrow(RangeError);
    expect(recordTrack([], 50)).toEqual([]);
  });
  it("the message: a landmark within 40 m is named, the 4+4 reference and the time follow", () => {
    expect(shareMessage(hills, at("trig"), 600)).toEqual({
      text: "המיקום שלי: ליד הר כרכום, נ״צ 2061/6149 (ריבוע של 100 מ׳), בשעה 10:00.",
      place: "הר כרכום",
      ref: "2061/6149",
      time: "10:00",
    });
    const far = shareMessage(hills, [2000, 900], 600);
    expect(far.place).toBeNull();
    expect(far.text).toBe("המיקום שלי: נ״צ 2030/6129 (ריבוע של 100 מ׳), בשעה 10:00.");
  });
  it("no latitude or longitude in the message", () => {
    expect(shareMessage(hills, at("trig"), 600).text).not.toMatch(/\d\.\d{3,}/);
  });
});

describe("timeline", () => {
  const plan = { points: [at("village-1"), at("peak-9"), at("spring-1")] };
  const tl = routeTimeline(hills, plan)!;
  it("the minutes are the route's Naismith minutes; the start and the end are the route's ends", () => {
    expect(tl.minutes).toBeCloseTo(routeFacts(hills, plan).minutes, 9);
    expect(tl.legs).toHaveLength(2);
    expect(tl.legs[1].from).toBeCloseTo(tl.legs[0].to, 9);
    expect(positionAt(tl, 0)).toEqual(at("village-1"));
    expect(dist(positionAt(tl, tl.minutes), at("spring-1"))).toBeLessThan(0.01);
    expect(dist(positionAt(tl, tl.legs[0].to), at("peak-9"))).toBeLessThan(0.01);
    expect(dist(positionAt(tl, 1e6), at("spring-1"))).toBeLessThan(0.01);
    expect(dist(positionAt(tl, -5), at("village-1"))).toBeLessThan(0.01);
  });
  it("fewer than two points: no timeline", () => {
    expect(routeTimeline(hills, { points: [at("trig")] })).toBeNull();
  });
});

describe('a plan that runs out (lesson 10.2)', () => {
  it('60 % at 15 %/h for 5 h: the phone dies after 4 h; a plan that lasts has no death time', () => {
    const p = batteryPlan({ startPct: 60, drainPctPerHour: 15, hours: 5, reservePct: 20 });
    expect(p.endPct).toBeLessThan(0);
    expect(p.diesAfterHours).toBeCloseTo(4, 9);
    expect(batteryPlan({ startPct: 100, drainPctPerHour: 10, hours: 5, reservePct: 20 }).diesAfterHours).toBeNull();
  });
});

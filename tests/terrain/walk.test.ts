import { describe, expect, it } from "vitest";
import { buildMap } from "~/terrain/map";
import { PRESETS } from "~/terrain/presets";
import { dist, type Pt } from "~/terrain/geo";
import { landmarkById } from "~/terrain/orientation";
import { legFacts, routeFacts } from "~/terrain/route";
import {
  boxDetour,
  checkTracking,
  contourWalk,
  debrief,
  expectedEvents,
  followRidge,
  followWadi,
  lostScenario,
  markDetour,
  paceLength,
  relocateToCatch,
  steepOnLine,
  thumbError,
  walkBearing,
  walkLeg,
  walkRoute,
} from "~/terrain/walk";

const hills = buildMap(PRESETS.hills);
const plain = buildMap(PRESETS.plain);
const at = (id: string): Pt => landmarkById(hills, id)!.at;
const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe("determinism", () => {
  const leg = legFacts(hills, { from: at("village-1"), to: at("trig") });
  it("the same seed walks the same track; another seed does not", () => {
    const a = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1000 },
      { method: "glance", seed: 7 },
    );
    const b = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1000 },
      { method: "glance", seed: 7 },
    );
    const c = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1000 },
      { method: "glance", seed: 8 },
    );
    expect(b.track).toEqual(a.track);
    expect(c.end).not.toEqual(a.end);
  });
  it("the leg is the planned one: 3680 m on magnetic 48.3", () => {
    expect(leg.length).toBeCloseTo(3680, -1);
    expect(leg.magAz).toBeCloseTo(48.3, 1);
  });
});

describe("steering on a bearing", () => {
  const leg = legFacts(hills, { from: at("village-1"), to: at("trig") });
  const lateral = (method: "glance" | "marks") =>
    Array.from({ length: 15 }, (_, i) =>
      Math.abs(
        walkBearing(
          hills,
          leg.from,
          leg.magAz,
          { distance: leg.air },
          { method, seed: i + 1, correctPace: true },
        ).lateral,
      ),
    );
  it("marks beat a glance on a long leg: the median error is under a third", () => {
    expect(median(lateral("marks"))).toBeLessThan(
      median(lateral("glance")) / 3,
    );
  });
  it("marks erase wander but not a bias: 6° of bias still shows at 1 km", () => {
    const r = walkBearing(
      hills,
      at("peak-9"),
      100,
      { distance: 1000 },
      { method: "marks", seed: 3, biasDeg: 6, correctPace: true },
    );
    expect(r.lateral).toBeGreaterThan(60);
    expect(r.lateral).toBeLessThan(150);
  });
  it("a mark cannot be taken in thick fog: the walker glances", () => {
    const r = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 800 },
      { method: "marks", seed: 2, visibility: 60 },
    );
    expect(r.marks.length).toBe(0);
  });
  it("at night marks are nearer and fewer in kilometres per mark", () => {
    const day = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1200 },
      { method: "marks", seed: 2 },
    );
    const night = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1200 },
      { method: "marks", seed: 2, night: true },
    );
    expect(night.marks.length).toBeGreaterThan(day.marks.length);
    expect(night.minutes).toBeGreaterThan(day.minutes * 1.1);
  });
  it("time is Naismith on the true path: a flat 1 km on the plain takes about 12 minutes by day", () => {
    const r = walkBearing(
      plain,
      [1000, 1000],
      90,
      { distance: 1000 },
      { method: "glance", seed: 1 },
    );
    expect(r.minutes).toBeGreaterThan(11.5);
    expect(r.minutes).toBeLessThan(15);
  });
});

describe("pace length and the count", () => {
  // a hillside of the hills sheet: 20° up to the north, 20° down to the south
  const SLOPE: Pt = [2000, 1250];
  const best = (sign: 1 | -1) => {
    let a = 0;
    let s = 0;
    for (let d = 0; d < 360; d += 10) {
      const v = sign * paceLength(hills, SLOPE, d).slopeDeg;
      if (v > s) [a, s] = [d, v];
    }
    return { a, s };
  };
  it("is shorter up and longer down than on the flat", () => {
    const up = best(1);
    const down = paceLength(hills, SLOPE, (up.a + 180) % 360);
    const upInfo = paceLength(hills, SLOPE, up.a);
    expect(upInfo.slopeDeg).toBeGreaterThan(5);
    expect(down.slopeDeg).toBeLessThan(-5);
    expect(upInfo.factor).toBeLessThan(1);
    expect(down.factor).toBeGreaterThan(1);
    const flat = paceLength(plain, [1000, 1000], 90);
    expect(flat.factor).toBeGreaterThan(0.97);
    expect(flat.length).toBeCloseTo(100 / 65, 1);
  });
  it("is shorter at night, in fog and in a wood", () => {
    expect(
      paceLength(plain, [1000, 1000], 90, { visibility: 500 }).factor /
        paceLength(plain, [1000, 1000], 90).factor,
    ).toBeCloseTo(0.95, 2);
    const k = hills.features.wood.findIndex((v) => v === 1);
    const p = hills.terrain.pointOf(k);
    expect(paceLength(hills, p, 0).cover).toBe("wood");
    const day = paceLength(plain, [1000, 1000], 90);
    const night = paceLength(plain, [1000, 1000], 90, { night: true });
    expect(night.factor / day.factor).toBeCloseTo(0.92, 2);
  });
  it("the count suggests a different distance than the true one, and the breakdown adds up", () => {
    const leg = legFacts(hills, { from: at("village-1"), to: at("trig") });
    const r = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1500 },
      { method: "marks", seed: 1 },
    );
    expect(r.distanceEstimated).toBeCloseTo(1500, 0);
    expect(r.pacesCounted).toBeCloseTo(975, 0);
    expect(Math.abs(r.distanceError)).toBeGreaterThan(30);
    expect(r.breakdown.reduce((s, b) => s + b.trueM, 0)).toBeCloseTo(
      r.trueDistance,
      3,
    );
    expect(r.breakdown.reduce((s, b) => s + b.estimatedM, 0)).toBeCloseTo(
      r.distanceEstimated,
      3,
    );
  });
  it("a walker who corrects his pace for the terrain ends nearer the intended distance", () => {
    const leg = legFacts(hills, { from: at("village-1"), to: at("trig") });
    const raw = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1500 },
      { method: "marks", seed: 1 },
    );
    const fixed = walkBearing(
      hills,
      leg.from,
      leg.magAz,
      { distance: 1500 },
      { method: "marks", seed: 1, correctPace: true },
    );
    expect(Math.abs(fixed.trueDistance - 1500)).toBeLessThan(
      Math.abs(raw.trueDistance - 1500) / 3,
    );
  });
});

describe("obstacles", () => {
  it("a box detour with equal counts on flat ground comes back to the line, unequal counts do not", () => {
    const eq = boxDetour(plain, [1000, 1000], 90, "right", 20, 40, 20, {
      seed: 1,
    });
    const un = boxDetour(plain, [1000, 1000], 90, "right", 20, 40, 16, {
      seed: 1,
    });
    expect(Math.abs(eq.lateral)).toBeLessThan(5);
    expect(eq.progress).toBeGreaterThan(55);
    expect(un.lateral).toBeGreaterThan(eq.lateral + 4);
    expect(un.lateral).toBeLessThan(eq.lateral + 9);
    expect(un.legs).toHaveLength(3);
  });
  it("the same counts on a slope give another lateral error (the pace length applies)", () => {
    const leg = legFacts(hills, { from: at("village-1"), to: at("trig") });
    const sloped = boxDetour(hills, at("peak-9"), 100, "left", 25, 40, 25, {
      seed: 1,
    });
    const flat = boxDetour(plain, [1000, 1000], 100, "left", 25, 40, 25, {
      seed: 1,
    });
    expect(Math.abs(sloped.lateral - flat.lateral)).toBeGreaterThan(1.5);
    void leg;
  });
  const gorge = [
    [2100, 1100],
    [2300, 1100],
    [2300, 1300],
    [2100, 1300],
  ] as unknown as Pt[];
  it("a polygon on the line stops a walk; a mark detour goes round it and meets the line again", () => {
    const stopped = walkBearing(
      hills,
      [1800, 1200],
      90,
      { distance: 800 },
      { method: "marks", seed: 1, obstacles: [gorge] },
    );
    expect(stopped.blocked?.kind).toBe("obstacle");
    const d = markDetour(hills, [1800, 1200], 90, gorge, "right", { seed: 1 });
    expect(d.hit).toBe(true);
    expect(d.via).toHaveLength(3);
    expect(d.extraDistance).toBeGreaterThan(20);
    expect(Math.abs(d.lateral)).toBeLessThan(30);
  });
  it("finds the gorge walls on a line and stops the walker before them", () => {
    const segs = steepOnLine(hills, [1900, 1200], [2500, 1200], 50);
    expect(segs.length).toBeGreaterThanOrEqual(1);
    expect(segs[0].maxDeg).toBeGreaterThan(55);
    expect(steepOnLine(plain, [500, 500], [3000, 500], 30)).toHaveLength(0);
    const w = walkBearing(
      hills,
      [1900, 1200],
      95,
      { distance: 600 },
      { method: "marks", seed: 1, steepStopDeg: 50 },
    );
    expect(w.blocked?.kind).toBe("steep");
  });
});

describe("tracking", () => {
  const leg = { from: at("village-1"), to: at("trig") };
  it("lists the checkpoints, relief and landmarks a leg promises, in order", () => {
    const ev = expectedEvents(hills, leg);
    const crossings = ev.filter((e) => e.kind === "crossing");
    expect(crossings.map((e) => e.feature)).toContain("road-2");
    expect(
      ev.some((e) => e.kind === "landmark" && e.landmark === "watertower-1"),
    ).toBe(true);
    expect(ev.some((e) => e.kind === "crest")).toBe(true);
    expect([...ev].sort((a, b) => a.d - b.d)).toEqual(ev);
  });
  it("a clean walk with the pace corrected has nothing missed", () => {
    const w = walkLeg(hills, leg, {
      method: "marks",
      seed: 1,
      correctPace: true,
    });
    const c = checkTracking(hills, leg, w, { kinds: ["crossing", "landmark"] });
    expect(c.first).toBeNull();
    expect(c.statuses.every((s) => s.status === "happened")).toBe(true);
  });
  it("a walk 10° off the bearing misses its first road crossing: the moment to notice", () => {
    const w = walkLeg(hills, leg, {
      method: "marks",
      seed: 1,
      biasDeg: 10,
      correctPace: true,
    });
    const c = checkTracking(hills, leg, w, { kinds: ["crossing", "landmark"] });
    expect(c.firstMissed?.event?.kind).toBe("crossing");
    expect(c.firstMissed!.noticeAt).toBeGreaterThan(c.firstMissed!.event!.d);
    expect(c.firstMissed!.offPath).toBeGreaterThan(100);
  });
  it("without correcting the pace the estimate departs from the true distance on the line", () => {
    const w = walkLeg(hills, leg, { method: "marks", seed: 1 });
    expect(Math.abs(w.distanceError)).toBeGreaterThan(20);
    expect(checkTracking(hills, leg, w).statuses.length).toBeGreaterThan(0);
  });
  it("a thumb error is the distance and the direction of the mark from the truth", () => {
    const e = thumbError([100, 100], [100, 160]);
    expect(e.metres).toBeCloseTo(60);
    expect(e.az).toBeCloseTo(0);
  });
});

describe("relief", () => {
  it("a contour walk keeps the height of the start within its tolerance; an unchecked walk drifts, up or down", () => {
    const start: Pt = [3425, 1250];
    const held = contourWalk(hills, start, 90, 600, { holdErr: 5, seed: 1 });
    const loose = contourWalk(hills, start, 90, 600, {
      holdErr: Infinity,
      seed: 1,
    });
    expect(held.maxHeightDev).toBeLessThan(8);
    expect(loose.maxHeightDev).toBeGreaterThan(2 * held.maxHeightDev);
    const signs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) =>
      Math.sign(
        contourWalk(hills, start, 90, 600, { holdErr: Infinity, seed })
          .heightLoss,
      ),
    );
    expect(signs).toContain(1);
    expect(signs).toContain(-1);
    expect(held.trueDistance).toBeCloseTo(600, 0);
  });
  it("a walk down a wadi stays on its bed, goes downhill and runs on into the next reach", () => {
    const w = followWadi(hills, [4575, 1175], "wadi-39", "down", 900, {
      seed: 2,
    });
    expect(w.maxOff).toBeLessThan(20);
    expect(w.heights[0] - w.heights[w.heights.length - 1]).toBeGreaterThan(30);
    expect(w.reaches!.length).toBeGreaterThan(1);
    expect(w.trueDistance).toBeCloseTo(900, 0);
    const up = followWadi(hills, [4400, 400], "wadi-15", "up", 300, {
      seed: 2,
    });
    expect(up.heights[up.heights.length - 1]).toBeGreaterThan(up.heights[0]);
  });
  it("a ridge walk stays near the crest line of the ridged sheet", () => {
    const rr = buildMap(PRESETS.ridges);
    const p = rr.features.points.find((x) => x.kind === "peak")!;
    const w = followRidge(rr, p.at, 0, 600, { seed: 2 });
    expect(w.meanOff).toBeLessThan(12);
    expect(w.trueDistance).toBeCloseTo(600, 0);
  });
});

describe("lost", () => {
  it("walking a bearing from peak-9 reaches road-2 at about 565 m on magnetic 120", () => {
    const r = relocateToCatch(hills, at("peak-9"), 120, { seed: 1 });
    expect(r.found).toBe(true);
    expect(r.feature).toBe("road-2");
    expect(r.s).toBeGreaterThan(500);
    expect(r.s).toBeLessThan(640);
    expect(r.angle).toBeGreaterThanOrEqual(30);
  });
  it("a walk that crosses nothing within the range reports not found", () => {
    expect(
      relocateToCatch(plain, [1000, 1000], 90, { seed: 1, maxDistance: 100 })
        .found,
    ).toBe(false);
  });
  it("a lost walker believes himself the stated distance from the truth", () => {
    const s = lostScenario(hills, at("trig"), 400, 5);
    expect(dist(s.truePos, s.believed)).toBeCloseTo(400, 3);
    expect(lostScenario(hills, at("trig"), 400, 5)).toEqual(s);
  });
});

describe("debrief", () => {
  const plan = {
    points: [at("village-1"), at("peak-9"), at("spring-1"), at("trig")],
    follow: [null, null, null],
  };
  it("a careful walk ends each leg close to its waypoint, the planned numbers are the route facts", () => {
    const w = walkRoute(hills, plan, {
      method: "marks",
      seed: 5,
      correctPace: true,
    });
    const d = debrief(hills, plan, w.legs);
    const rf = routeFacts(hills, plan);
    expect(d.legs).toHaveLength(3);
    d.legs.forEach((l, i) => {
      expect(l.plannedLength).toBeCloseTo(rf.legs[i].length, 3);
      expect(Math.abs(l.lateralEnd)).toBeLessThan(40);
      expect(l.endError).toBeLessThan(60);
      expect(Math.abs(l.distanceError)).toBeLessThan(15);
    });
    expect(d.plannedMinutes).toBeCloseTo(rf.minutes, 3);
  });
  it("a walk with a bias leaves the corridor, and the debrief says how far it went on after leaving it", () => {
    const w = walkRoute(hills, plan, { method: "glance", seed: 5, biasDeg: 8 });
    const d = debrief(hills, plan, w.legs, { noticed: [900, null, null] });
    expect(d.legs[0].leftCorridor).not.toBeNull();
    expect(d.legs[0].lateBy).toBeCloseTo(900 - d.legs[0].leftCorridor!.s, 6);
    expect(d.legs[1].lateBy).toBeNull();
    expect(Math.abs(d.legs[0].lateralEnd)).toBeGreaterThan(100);
  });
});

describe("the reader's own calibration", () => {
  it("changes the count, not the ground covered", () => {
    const leg = { from: at("village-1"), to: at("peak-9") };
    const a = walkLeg(hills, leg, { night: true });
    const b = walkLeg(hills, leg, { night: true, pacesPer100m: 71 });
    expect(b.pacesCounted).toBeGreaterThan(a.pacesCounted * 1.05);
    expect(Math.abs(b.trueDistance - a.trueDistance)).toBeLessThan(5);
  });
});

describe("chapter 7 scenes (numbers the lessons quote, 'in the simulation')", () => {
  const plain = buildMap(PRESETS.plain);
  const leg = { from: at("village-1"), to: at("trig") };

  it("7.1: an uncorrected pace count on the hills leg, and the box detour counts", () => {
    const w = walkLeg(hills, leg, { method: "marks", seed: 1 });
    expect(w.pacesCounted).toBe(2392);
    expect(Math.round(w.trueDistance)).toBe(3342);
    const even = boxDetour(plain, [1000, 1000], 90, "right", 25, 70, 25, { seed: 1 });
    const short = boxDetour(plain, [1000, 1000], 90, "right", 25, 70, 20, { seed: 1 });
    expect(Math.round(even.lateral * 10) / 10).toBe(3.8);
    expect(Math.round(short.lateral * 10) / 10).toBe(11.4);
  });

  it("7.2: with a 10° bias the first sign is noticeable at ≈ 1038 m", () => {
    const w = walkLeg(hills, leg, { method: "marks", seed: 1, correctPace: true, biasDeg: 10 });
    const c = checkTracking(hills, leg, w, { kinds: ["crossing", "landmark"] });
    expect(Math.round(c.first!.noticeAt)).toBe(1038);
  });

  it("7.3: up wadi-66 from the confluence to עין חרוב", () => {
    const r = followWadi(hills, [4100, 1800], "wadi-66", "up", 1050, { seed: 1 });
    expect(dist(r.end, at("spring-1"))).toBeLessThan(15);
  });

  it("7.4: a short night leg counted without correction", () => {
    const short = { from: [3119, 1297] as Pt, to: at("peak-9") };
    const day = walkLeg(hills, short, { method: "marks", seed: 1 });
    const night = walkLeg(hills, short, { method: "marks", seed: 1, night: true });
    expect([day.pacesCounted, Math.round(day.trueDistance), Math.round(night.trueDistance)]).toEqual([427, 598, 551]);
  });

  it("7.5: the lost walk trig → peak-9 with a 10° bias, and relocation to road-2", () => {
    const lostLeg = { from: at("trig"), to: at("peak-9") };
    const w = walkLeg(hills, lostLeg, { method: "marks", seed: 1, biasDeg: 10 });
    expect(dist(w.end, [3506, 1831])).toBeLessThan(2);
    expect(Math.round(checkTracking(hills, lostLeg, w).first!.noticeAt)).toBe(1096);
    const r = relocateToCatch(hills, [3506, 1831], 175, { seed: 1 });
    expect([r.feature, Math.round(r.s ?? 0)]).toEqual(["road-2", 681]);
  });
});

describe("chapter 7 review and exam scenes", () => {
  const ridges = buildMap(PRESETS.ridges);
  const rAt = (id: string): Pt => landmarkById(ridges, id)!.at;

  it("exam 1: רמת אשחר → פסגה 616, the flat count stops short on the climb", () => {
    const leg = { from: rAt("village-2"), to: rAt("peak-2") };
    const flat = walkLeg(ridges, leg, { method: "marks", seed: 1 });
    expect([flat.pacesCounted, Math.round(flat.trueDistance)]).toEqual([725, 1014]);
    expect(walkLeg(ridges, leg, { method: "marks", seed: 1, correctPace: true }).pacesCounted).toBe(797);
  });

  it("exam 3: כפר שקדייה → הר אשחר with a 10° error, noticed and relocated to track-2", () => {
    const leg = { from: rAt("village-1"), to: rAt("peak-1") };
    const w = walkLeg(ridges, leg, { method: "marks", seed: 1, biasDeg: 10, correctPace: true });
    expect(Math.round(checkTracking(ridges, leg, w, { kinds: ["crossing"] }).first!.noticeAt)).toBe(1045);
    expect(dist(w.end, [2324, 604])).toBeLessThan(2);
    const r = relocateToCatch(ridges, [2324, 604], 85, { seed: 1 });
    expect([r.feature, Math.round(r.s ?? 0)]).toEqual(["track-2", 483]);
  });
});

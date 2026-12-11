import { describe, expect, it } from "vitest";
import { buildMap } from "~/terrain/map";
import { PRESETS } from "~/terrain/presets";
import { dist, type Pt } from "~/terrain/geo";
import { landmarkById } from "~/terrain/orientation";
import { debrief, trackTolerance, walkBearing, type WalkResult } from "~/terrain/walk";
import { legStory } from "~/terrain/memory";
import {
  DIAG_ALONG_MIN_M,
  END_FOUND_M,
  NOTICE_WINDOW_M,
  OPEN_LATE_M,
  PAIR_AZ_TOL_DEG,
  SOURCE_HE,
  countSlipsOf,
  diagnose,
  groundTrendAt,
  legMemory,
  openingVerdict,
  pairCheck,
  selfCheck,
  walkClosedRoute,
  walkFromTrack,
  walkRemembered,
  withCountSlip,
  type SelfCheck,
} from "~/terrain/closed";

const hills = buildMap(PRESETS.hills);
const hills2 = buildMap(PRESETS.hills2);
const ridges = buildMap(PRESETS.ridges);
const desert = buildMap(PRESETS.desert);
const r0 = (x: number) => Math.round(x);

/** The scene leg of lessons 8.1–8.3: hills2, building-1 → village-1 (1258 m, two crossings, up and down). */
const route = {
  points: [landmarkById(hills2, "building-1")!.at, landmarkById(hills2, "village-1")!.at],
  follow: [null],
};
const LEG = legStory(hills2, route, 0).length;
const SCENE = { method: "marks", seed: 1, correctPace: true } as const;
const memoryOf = (error?: { azimuthDeg?: number; pacesDelta?: number }, night = false) =>
  legMemory(hills2, route, 0, { correctPace: true, marks: true, night, error });
const scene = (
  o: { error?: { azimuthDeg?: number }; biasDeg?: number; slip?: number; seed?: number } = {},
) => {
  const mem = memoryOf(o.error);
  const walk = walkRemembered(hills2, mem, {
    ...SCENE,
    seed: o.seed ?? 1,
    biasDeg: o.biasDeg ?? 0,
    slips: o.slip ? [{ atS: 0.4 * LEG, paces: o.slip }] : [],
  });
  return { mem, walk, check: selfCheck(hills2, mem, route, walk) };
};

describe("legMemory", () => {
  const mem = memoryOf();
  it("carries the story: azimuth, flat paces, events with their tolerance windows, the stop line", () => {
    const flat = legMemory(hills2, route, 0);
    expect(flat.magAz).toBeCloseTo(mem.story.magAz, 9);
    expect(flat.paces).toBeCloseTo((LEG / 100) * 65, 6);
    expect(mem.stopLine).toEqual(mem.story.catching);
    expect(mem.trends).toHaveLength(mem.story.trends.length);
    for (const e of mem.events) {
      expect(e.tol).toBe(trackTolerance(e.d));
      expect(e.pacesFrom).toBeLessThanOrEqual(e.paces);
      expect(e.pacesTo).toBeGreaterThanOrEqual(e.paces);
    }
  });
  it("a memory slip moves the azimuth and the count, not the clock", () => {
    const e = legMemory(hills2, route, 0, { error: { azimuthDeg: -5, pacesDelta: 30 } });
    const flat = legMemory(hills2, route, 0);
    expect(e.magAz).toBeCloseTo(flat.magAz - 5, 9);
    expect(e.paces).toBeCloseTo(flat.paces + 30, 9);
    expect(e.minutes).toBeCloseTo(flat.minutes, 9);
  });
  it("the corrected count differs from the flat one on a slope; the clock is cumulative, near Naismith and longer at night", () => {
    const flat = legMemory(hills2, route, 0);
    expect(Math.abs(mem.paces - flat.paces)).toBeGreaterThan(5);
    expect(mem.timeAt(0)).toBe(0);
    for (let d = 0; d < LEG; d += 50) expect(mem.timeAt(d + 50)).toBeGreaterThanOrEqual(mem.timeAt(d));
    expect(mem.timeAt(LEG + 500)).toBe(mem.minutes);
    expect(legMemory(hills2, route, 0, { correctPace: true }).minutes).toBeCloseTo(mem.story.minutes, -1);
    expect(memoryOf(undefined, true).minutes).toBeGreaterThan(mem.minutes * 1.25);
    expect(mem.pacesAt(LEG)).toBeCloseTo(mem.paces, 9);
  });
});

describe("withCountSlip", () => {
  const w = walkRemembered(hills2, memoryOf(), SCENE);
  it("is a pure copy: positions, clock and true distance are unchanged, the count and the estimate move from atS on", () => {
    const before = JSON.stringify(w);
    const s = withCountSlip(w, 500, -65);
    expect(JSON.stringify(w)).toBe(before);
    expect(s.track.map((p) => p.at)).toEqual(w.track.map((p) => p.at));
    s.track.forEach((p, i) => {
      const was = w.track[i];
      expect(p.paces).toBeCloseTo(was.paces + (was.s >= 500 ? -65 : 0), 9);
      expect(p.est).toBeCloseTo(was.est + (was.s >= 500 ? -100 : 0), 9);
      expect(p.min).toBe(was.min);
    });
    expect(s.pacesCounted).toBe(w.pacesCounted - 65);
    expect(s.distanceEstimated).toBeCloseTo(w.distanceEstimated - 100, 6);
    expect(s.distanceError).toBeCloseTo(s.distanceEstimated - s.trueDistance, 9);
    expect(countSlipsOf(s)).toEqual([{ atS: 500, paces: -65 }]);
    expect(countSlipsOf(w)).toEqual([]);
  });
  it("a slip after the end of the walk changes nothing; a positive slip adds paces", () => {
    expect(withCountSlip(w, 1e6, -65).pacesCounted).toBe(w.pacesCounted);
    expect(withCountSlip(w, 0, 20).pacesCounted).toBe(w.pacesCounted + 20);
  });
});

describe("selfCheck", () => {
  it("an honest walk with the pace corrected shows no mismatch, on seeds 1 to 6", () => {
    for (let seed = 1; seed <= 6; seed++) expect(scene({ seed }).check.mismatches).toEqual([]);
  });
  it("a compass bias or a wrongly remembered azimuth (either side) shows on events and the end, and the clock stays quiet", () => {
    for (const o of [{ biasDeg: 5 }, { error: { azimuthDeg: -5 } }, { error: { azimuthDeg: 5 } }]) {
      const c = scene(o).check;
      expect(c.byChannel.event).toBeDefined();
      expect(c.byChannel.end).toBeDefined();
      expect(c.byChannel.time).toBeUndefined();
      expect(c.first!.channel).toBe("event");
      expect(c.byChannel.end!.detail.distanceFromEnd as number).toBeGreaterThan(END_FOUND_M);
    }
  });
  it("a lost bead shows on the clock first, before any event or shape, and then at the end", () => {
    const c = scene({ slip: -65 }).check;
    expect(c.first!.channel).toBe("time");
    expect(c.first!.kind).toBe("time-over");
    expect(c.byChannel.shape).toBeUndefined();
    expect(c.byChannel.end).toBeDefined();
    expect(c.byChannel.time!.noticeAt).toBeLessThan(c.byChannel.event?.noticeAt ?? Infinity);
  });
  it("is sorted, has the first of each channel, and can be limited to channels and event kinds", () => {
    const c = scene({ biasDeg: 5 }).check;
    expect(c.mismatches.map((x) => x.noticeAt)).toEqual([...c.mismatches.map((x) => x.noticeAt)].sort((a, b) => a - b));
    expect(c.first).toBe(c.mismatches[0]);
    for (const x of c.mismatches) expect(c.byChannel[x.channel]!.noticeAt).toBeLessThanOrEqual(x.noticeAt);
    const { mem, walk } = scene({ biasDeg: 5 });
    expect(selfCheck(hills2, mem, route, walk, { channels: ["end"] }).mismatches.map((x) => x.channel)).toEqual(["end"]);
    expect(selfCheck(hills2, mem, route, walk, { kinds: ["landmark"] }).byChannel.event).toBeUndefined();
    expect(c.events.length).toBeGreaterThan(0);
  });
  it("the shape channel needs ground opposite to the memory for a run; level against up or down is never one", () => {
    const { mem, walk } = scene();
    const flip = { up: "down", down: "up", level: "level" } as const;
    const opposite = { ...mem, trends: mem.trends.map((t) => ({ ...t, type: flip[t.type] })) };
    const c = selfCheck(hills2, opposite, route, walk, { channels: ["shape"] });
    expect(c.first!.kind).toBe("shape-opposite");
    expect(c.first!.detail.runFrom as number).toBeLessThan(c.first!.noticeAt);
    const level = { ...mem, trends: mem.trends.map((t) => ({ ...t, type: "level" as const })) };
    expect(selfCheck(hills2, level, route, walk, { channels: ["shape"] }).mismatches).toEqual([]);
  });
  it("the time channel is two-sided: slower than remembered is over, faster is under", () => {
    const { mem, walk } = scene();
    const half = { ...mem, timeAt: (d: number) => mem.timeAt(d) * 0.5 };
    const twice = { ...mem, timeAt: (d: number) => mem.timeAt(d) * 2 };
    expect(selfCheck(hills2, half, route, walk, { channels: ["time"] }).first!.kind).toBe("time-over");
    expect(selfCheck(hills2, twice, route, walk, { channels: ["time"] }).first!.kind).toBe("time-under");
  });
  it("an unexpected crossing of a way or a wadi is an event mismatch", () => {
    const m2 = legMemory(ridges, { points: [landmarkById(ridges, "trig")!.at, landmarkById(ridges, "village-1")!.at], follow: [null] }, 0, { correctPace: true, marks: true });
    const r = { points: [landmarkById(ridges, "trig")!.at, landmarkById(ridges, "village-1")!.at], follow: [null] };
    const w = walkRemembered(ridges, legMemory(ridges, r, 0, { correctPace: true, marks: true, error: { azimuthDeg: 12 } }), { ...SCENE, biasDeg: 0 });
    const c = selfCheck(ridges, m2, r, w, { channels: ["event"] });
    expect(c.mismatches.length).toBeGreaterThan(0);
    expect(c.mismatches.every((x) => x.channel === "event")).toBe(true);
  });
});

describe("openingVerdict", () => {
  const first = { channel: "event", kind: "missed-event", noticeAt: 800, minute: 15, position: [0, 0] as Pt, offPath: 70, detail: {} } as const;
  const check: SelfCheck = { mismatches: [first], first, byChannel: { event: first }, events: [] };
  const none: SelfCheck = { mismatches: [], first: null, byChannel: {}, events: [] };
  it("classifies the four ways of opening the map", () => {
    expect(openingVerdict(check, { openedAt: 700 })).toBe("no-need");
    expect(openingVerdict(none, { openedAt: 900, stoppedAt: 880 })).toBe("no-need");
    expect(openingVerdict(check, { openedAt: 900, stoppedAt: 850 })).toBe("after-stop");
    expect(openingVerdict(check, { openedAt: 900 })).toBe("without-stop");
    expect(openingVerdict(check, { openedAt: 900, stoppedAt: 700 })).toBe("without-stop");
    expect(openingVerdict(check, { openedAt: 800 + OPEN_LATE_M + 1, stoppedAt: 850 })).toBe("late");
    expect(openingVerdict(check, { openedAt: 800 + OPEN_LATE_M, stoppedAt: 850 })).toBe("after-stop");
  });
});

describe("pairCheck", () => {
  it("the partner reads the walked heading: one biased compass is caught at the first comparison, the same bias in both is not", () => {
    const { mem } = scene();
    const walkB = (biasDeg: number, extra = {}) => walkRemembered(hills2, mem, { ...SCENE, biasDeg, ...extra });
    const one = pairCheck(hills2, walkB(5), {});
    expect(one.compass[0].flagged).toBe(true);
    expect(one.firstCompass!.noticeAt).toBe(0);
    expect(one.compass[0].diff).toBeGreaterThan(PAIR_AZ_TOL_DEG);
    expect(pairCheck(hills2, walkB(0), { biasDeg: 5 }).firstCompass!.noticeAt).toBe(0);
    const both = pairCheck(hills2, walkB(5), { biasDeg: 5 });
    expect(both.firstCompass).toBeNull();
    expect(both.compass.every((c) => !c.flagged)).toBe(true);
    expect(pairCheck(hills2, walkB(0), {}).firstCompass).toBeNull();
  });
  it("with right calibrations the counts agree exactly even where both are wrong (an uncorrected count, at night)", () => {
    for (const night of [false, true]) {
      const mem = legMemory(hills2, route, 0, { night, marks: true });
      const w = walkRemembered(hills2, mem, { method: "marks", seed: 1, night });
      expect(Math.abs(w.distanceError)).toBeGreaterThan(20);
      const p = pairCheck(hills2, w, {});
      expect(p.counts.length).toBeGreaterThan(3);
      for (const c of p.counts) expect(c.diff).toBeCloseTo(0, 6);
      expect(p.firstCount).toBeNull();
    }
  });
  it("a wrong calibration or a slip of the partner is caught by the counts; so is the navigator's own slip", () => {
    const { mem, walk } = scene();
    const cal = pairCheck(hills2, walk, { truePacesPer100m: 70 });
    expect(cal.firstCount!.channel).toBe("count");
    expect(cal.counts.at(-1)!.partnerEst).toBeGreaterThan(cal.counts.at(-1)!.navigatorEst);
    const slip = pairCheck(hills2, walk, { slip: { atS: 500, paces: -65 } });
    expect(slip.firstCount!.noticeAt).toBeGreaterThan(400);
    expect(slip.counts.at(-1)!.diff).toBeCloseTo(-100, 6);
    const navSlip = walkRemembered(hills2, mem, { ...SCENE, slips: [{ atS: 500, paces: -65 }] });
    const ns = pairCheck(hills2, navSlip, {});
    expect(ns.firstCount).not.toBeNull();
    expect(ns.counts.at(-1)!.diff).toBeCloseTo(100, 6);
  });
  it("compares every compareEveryM of estimated distance", () => {
    const { walk } = scene();
    const p = pairCheck(hills2, walk, {}, { compareEveryM: 100 });
    expect(p.counts.length).toBeGreaterThanOrEqual(12);
  });
});

describe("diagnose", () => {
  const plan = { points: ["building-1", "village-1"].map((id) => landmarkById(hills2, id)!.at), follow: [null] };
  const run = (w: WalkResult, noticed: (number | null)[] = [null]) => {
    const d = debrief(hills2, plan, [w], { noticed });
    return diagnose(hills2, plan, [w], d)[0];
  };
  const { mem } = scene();
  it("a constant bias is an azimuth error, with the implied angle and the side", () => {
    const g = run(walkRemembered(hills2, mem, { ...SCENE, biasDeg: 6 }));
    expect(g.sources[0]).toBe("azimuth");
    expect(g.consistentSide).toBe(true);
    expect(g.impliedAngleDeg).toBeGreaterThan(5);
    expect(g.impliedAngleDeg).toBeLessThan(7.5);
    expect(run(walkRemembered(hills2, mem, { ...SCENE, biasDeg: -6 })).impliedAngleDeg).toBeLessThan(-5);
  });
  it("a lost bead is a leg walked too long; a bead counted twice is too short; the pace ratio is not 1", () => {
    const long = run(walkRemembered(hills2, mem, { ...SCENE, slips: [{ atS: 500, paces: -65 }] }));
    expect(long.sources).toEqual(["long"]);
    expect(long.alongError).toBeGreaterThan(DIAG_ALONG_MIN_M);
    const short = run(walkRemembered(hills2, mem, { ...SCENE, slips: [{ atS: 500, paces: 65 }] }));
    expect(short.sources).toEqual(["short"]);
    expect(short.alongError).toBeLessThan(-DIAG_ALONG_MIN_M);
    const flat = walkRemembered(hills2, legMemory(hills2, route, 0, { marks: true }), { method: "marks", seed: 1 });
    expect(Math.abs(run(flat).paceRatio - 1)).toBeGreaterThan(0.01);
  });
  it("a zigzag that changes sides is wander, not azimuth", () => {
    const w = walkRemembered(hills2, mem, SCENE);
    const L = w.trueDistance;
    const zig: WalkResult = {
      ...w,
      track: w.track.map((p) => {
        const off = 80 * Math.sin((p.s / L) * 3 * Math.PI) * Math.sin((p.s / L) * Math.PI) ** 0.2;
        const next = w.track[Math.min(w.track.length - 1, w.track.indexOf(p) + 1)].at;
        const dx = next[0] - p.at[0] || 1e-9;
        const dy = next[1] - p.at[1];
        const n = Math.hypot(dx, dy);
        return { ...p, at: [p.at[0] + (dy / n) * off, p.at[1] - (dx / n) * off] as Pt };
      }),
    };
    const g = run(zig);
    expect(g.consistentSide).toBe(false);
    expect(g.sources).toContain("wander");
  });
  it("noticing late is its own source, and an honest leg is none", () => {
    const biased = walkRemembered(hills2, mem, { ...SCENE, biasDeg: 6 });
    const late = run(biased, [1250]);
    expect(late.sources).toContain("late-notice");
    expect(late.evidence.some((e) => e.includes("עצרתם"))).toBe(true);
    const good = run(walkRemembered(hills2, mem, SCENE));
    expect(good.sources).toEqual(["none"]);
    expect(good.evidence).toEqual([]);
    expect(SOURCE_HE.none.label.length).toBeGreaterThan(0);
  });
  it("every source has a Hebrew label and a conclusion", () => {
    for (const k of Object.keys(SOURCE_HE) as (keyof typeof SOURCE_HE)[]) {
      expect(SOURCE_HE[k].label).toMatch(/[֐-׿]/);
      expect(SOURCE_HE[k].conclusion).toMatch(/[֐-׿]/);
    }
  });
});

describe("chapter 8 scenes (numbers the lessons quote, 'in the simulation')", () => {
  it("8.1/8.2: hills2, בניין → כפר: 1258 m, 839 paces, 22.7 minutes, magnetic 323.2", () => {
    const mem = memoryOf();
    expect([r0(LEG), r0(mem.paces), Math.round(mem.minutes * 10) / 10, Math.round(mem.magAz * 10) / 10]).toEqual([1258, 839, 22.7, 323.2]);
    expect(mem.events.filter((e) => e.kind === "crossing").map((e) => r0(e.d))).toEqual([791, 791]);
  });

  it("8.2 (a) honest: no mismatch; (b) azimuth remembered 5° too low (−5°): the first sign is a missed crossing noticeable at 870 m, 72 m off the path; the end is 101 m away", () => {
    expect(scene().check.first).toBeNull();
    const c = scene({ error: { azimuthDeg: -5 } }).check;
    expect(c.first!.kind).toBe("missed-event");
    expect([r0(c.first!.noticeAt), r0(c.first!.offPath)]).toEqual([870, 72]);
    expect([c.byChannel.end!.kind, r0(c.byChannel.end!.noticeAt), r0(c.byChannel.end!.detail.distanceFromEnd as number)]).toEqual(["end-not-found", 1258, 101]);
    expect(c.byChannel.time).toBeUndefined();
  });

  it("8.2 (b1) the grid azimuth remembered instead of the magnetic one (+5°): the dip is missed first at 389 m, 38 m off the path; the end is 126 m away", () => {
    const c = scene({ error: { azimuthDeg: 5 } }).check;
    expect([c.first!.kind, r0(c.first!.noticeAt), r0(c.first!.offPath)]).toEqual(["missed-event", 389, 38]);
    expect(r0(c.byChannel.end!.detail.distanceFromEnd as number)).toBe(126);
    expect(c.byChannel.time).toBeUndefined();
  });

  it("8.2 (b2) compass bias 5°: the dip is missed first, noticeable at 389 m", () => {
    const c = scene({ biasDeg: 5 }).check;
    expect([c.first!.kind, r0(c.first!.noticeAt)]).toEqual(["missed-event", 389]);
  });

  it("8.2 (c) a bead lost at 40 % (−65 paces): the clock shows 2 minutes too many at 410 m, long before the end", () => {
    const c = scene({ slip: -65 }).check;
    expect([c.first!.channel, r0(c.first!.noticeAt)]).toEqual(["time", 410]);
    expect([Math.round(c.first!.detail.plannedMinutes as number * 10) / 10, Math.round(c.first!.detail.actualMinutes as number * 10) / 10]).toEqual([9.5, 11.6]);
    expect(c.byChannel.shape).toBeUndefined();
  });

  it("8.2 (d) the opening verdicts for the −5° walk: before the sign, after a stop, without a stop, late", () => {
    const c = scene({ error: { azimuthDeg: -5 } }).check;
    const at = c.first!.noticeAt;
    expect(openingVerdict(c, { openedAt: at - 100 })).toBe("no-need");
    expect(openingVerdict(c, { openedAt: at + 50, stoppedAt: at + 20 })).toBe("after-stop");
    expect(openingVerdict(c, { openedAt: at + 50 })).toBe("without-stop");
    expect(openingVerdict(c, { openedAt: at + 300, stoppedAt: at + 250 })).toBe("late");
    expect(NOTICE_WINDOW_M).toBe(150);
  });

  it("8.3: the pair on the same leg: biased navigator caught at 0 m; both biased never; the partner's 70/65 calibration at 400 m; the partner's lost bead at 600 m; night counts agree", () => {
    const mem = memoryOf();
    const w = (biasDeg: number) => walkRemembered(hills2, mem, { ...SCENE, biasDeg });
    expect(pairCheck(hills2, w(5), {}).firstCompass!.noticeAt).toBe(0);
    expect(pairCheck(hills2, w(5), { biasDeg: 5 }).firstCompass).toBeNull();
    const cal = pairCheck(hills2, w(0), { truePacesPer100m: 70 });
    expect([r0(cal.firstCount!.noticeAt), r0(Math.max(...cal.counts.map((c) => Math.abs(c.diff))))]).toEqual([400, 97]);
    const slip = pairCheck(hills2, w(0), { slip: { atS: 500, paces: -65 } });
    expect(r0(slip.firstCount!.noticeAt)).toBe(600);
    const nm = legMemory(hills2, route, 0, { night: true, marks: true });
    const nw = walkRemembered(hills2, nm, { method: "marks", seed: 1, night: true });
    const night = pairCheck(hills2, nw, {});
    expect(Math.max(...night.counts.map((c) => Math.abs(c.diff)))).toBeLessThan(1e-6);
    expect(r0(nw.distanceError)).toBe(135);
  });

  it("8.4: hills2 כפר 1 → בניין → פסגה 3 → פסגה 4, closed map: leg 1 with 6° bias (azimuth), leg 2 with a lost bead (long), leg 3 honest (none)", () => {
    const ids = ["village-1", "building-1", "peak-3", "peak-4"];
    const plan = { points: ids.map((id) => landmarkById(hills2, id)!.at), follow: ids.slice(1).map(() => null) };
    const r = walkClosedRoute(hills2, plan, { method: "marks", seed: 1, correctPace: true }, [{ biasDeg: 6 }, { slip: { atS: 400, paces: -65 } }, {}]);
    expect(r.walks).toHaveLength(3);
    expect(r.walks[1].track[0].at).toEqual(r.walks[0].end);
    const noticed = r.checks.map((c, i) => {
      const f = c.first;
      return f ? (r.walks[i].track.find((p) => p.est >= f.noticeAt)?.s ?? null) : null;
    });
    const d = debrief(hills2, plan, r.walks, { noticed });
    const g = diagnose(hills2, plan, r.walks, d);
    expect(g.map((x) => x.sources)).toEqual([["azimuth"], ["long"], ["none"]]);
    expect(g.map((x) => r0(x.impliedAngleDeg * 10) / 10)).toEqual([5.8, -0.1, 0.5]);
    expect([r0(g[1].alongError), r0(g[1].startOffset)]).toEqual([100, 127]);
    expect(g.map((x) => r0(x.startOffset))).toEqual([0, 127, 31]);
    expect(d.legs.map((l) => r0(l.endError))).toEqual([127, 31, 31]);
    expect(dist(r.walks[2].end, plan.points[3])).toBeLessThan(40);
  });

  it("8.2 figure: a bead lost at 500 m true (the figure's countSlip): the clock fires first at 400 m, 9.3 expected against 11.4", () => {
    const mem = memoryOf();
    const walk = walkRemembered(hills2, mem, { ...SCENE, slips: [{ atS: 500, paces: -65 }] });
    const c = selfCheck(hills2, mem, route, walk);
    expect([c.first!.channel, r0(c.first!.noticeAt)]).toEqual(["time", 400]);
    expect([Math.round((c.first!.detail.plannedMinutes as number) * 10) / 10, Math.round((c.first!.detail.actualMinutes as number) * 10) / 10]).toEqual([9.3, 11.4]);
  });

  it("8.4 figure: the same exercise with the azimuth remembered 6° off on leg 1 (memoryError) and a bead lost on leg 2", () => {
    const ids = ["village-1", "building-1", "peak-3", "peak-4"];
    const plan = { points: ids.map((id) => landmarkById(hills2, id)!.at), follow: ids.slice(1).map(() => null) };
    const r = walkClosedRoute(hills2, plan, { method: "marks", seed: 1, correctPace: true }, [{ error: { azimuthDeg: 6 } }, { slip: { atS: 400, paces: -65 } }, {}]);
    expect(r.walks[0].end.map(r0)).toEqual([1152, 1770]);
    const d = debrief(hills2, plan, r.walks);
    expect(d.legs.map((l) => r0(l.endError))).toEqual([127, 31, 31]);
    expect(r0(d.legs[1].lateralEnd)).toBe(-16);
    const f2 = r.checks[1].first!;
    expect([f2.kind, r0(f2.noticeAt)]).toEqual(["unexpected-crossing", 72]);
    expect(r0(r.checks[0].first!.noticeAt)).toBe(514);
    // the self-check did warn on leg 2 (the lost bead): the clock at 300 m and the shape at 330 m by the count; leg 3: the clock at 110 m
    expect([r0(r.checks[1].byChannel.time!.noticeAt), r0(r.checks[1].byChannel.shape!.noticeAt)]).toEqual([300, 330]);
    expect(r0(r.checks[2].byChannel.time!.noticeAt)).toBe(110);
    expect(diagnose(hills2, plan, r.walks, d).map((x) => x.sources)).toEqual([["azimuth"], ["long"], ["none"]]);
  });

  it("the debrief measures an overshoot along the line, not as a sideways error (a lost bead alone on leg 2: 111 m past, under 25 m to the side)", () => {
    const ids = ["village-1", "building-1", "peak-3", "peak-4"];
    const plan = { points: ids.map((id) => landmarkById(hills2, id)!.at), follow: ids.slice(1).map(() => null) };
    const r = walkClosedRoute(hills2, plan, { method: "marks", seed: 1, correctPace: true }, [{}, { slip: { atS: 400, paces: -65 } }, {}]);
    const d = debrief(hills2, plan, r.walks);
    expect(r0(d.legs[1].endError)).toBe(111);
    expect(Math.abs(d.legs[1].lateralEnd)).toBeLessThan(25);
  });

  it("exam scenes (hills2): 1 peak-3 → peak-4 with the grid azimuth remembered; 2 building-1 → peak-3 as a pair; 3 the exercise with '-;memaz -5;slip 600,65'", () => {
    const P = (id: string) => landmarkById(hills2, id)!.at;
    const leg = (a: string, b: string) => ({ points: [P(a), P(b)], follow: [null] });
    // exam 1: the road crossing missed, noticeable at 875 m by the count, 82 m off; the end 117 m from the peak
    const r1 = leg("peak-3", "peak-4");
    const m1 = legMemory(hills2, r1, 0, { correctPace: true, marks: true, error: { azimuthDeg: 5 } });
    const c1 = selfCheck(hills2, m1, r1, walkRemembered(hills2, m1, SCENE));
    expect([c1.first!.kind, r0(c1.first!.noticeAt), r0(c1.first!.offPath)]).toEqual(["missed-event", 875, 82]);
    expect(r0(c1.byChannel.end!.detail.distanceFromEnd as number)).toBe(117);
    // exam 2: a 5° compass bias shows first on the clock (running fast, other ground) at 430 m; the pair flags it at 0 m;
    // the partner's 70/65 count is first flagged at 400 m
    const r2 = leg("building-1", "peak-3");
    const m2 = legMemory(hills2, r2, 0, { correctPace: true, marks: true });
    const w2 = walkRemembered(hills2, m2, { ...SCENE, biasDeg: 5 });
    const c2 = selfCheck(hills2, m2, r2, w2);
    expect([c2.first!.kind, r0(c2.first!.noticeAt)]).toEqual(["time-under", 430]);
    expect(pairCheck(hills2, w2, {}).firstCompass!.noticeAt).toBe(0);
    expect(r0(pairCheck(hills2, walkRemembered(hills2, m2, SCENE), { truePacesPer100m: 70 }).firstCount!.noticeAt)).toBe(400);
    // exam 3: none / azimuth (145 m left, 4.6°) / short (−100 m)
    const ids = ["village-1", "building-1", "peak-3", "peak-4"];
    const plan = { points: ids.map(P), follow: ids.slice(1).map(() => null) };
    const r = walkClosedRoute(hills2, plan, SCENE, [{}, { error: { azimuthDeg: -5 } }, { slip: { atS: 600, paces: 65 } }]);
    const d = debrief(hills2, plan, r.walks);
    const g = diagnose(hills2, plan, r.walks, d);
    expect(g.map((x) => x.sources)).toEqual([["none"], ["azimuth"], ["short"]]);
    expect([r0(g[1].impliedAngleDeg * 10) / 10, r0(g[2].alongError)]).toEqual([-4.6, -100]);
    expect(d.legs.map((l) => r0(l.endError))).toEqual([9, 144, 209]);
  });

  it("a second preset: the pair and the self-check also run on ridges and desert legs without a false alarm when honest", () => {
    for (const [m, a, b] of [
      [ridges, "peak-3", "peak-4"],
      [desert, "spring-1", "village-1"],
    ] as const) {
      const rt = { points: [landmarkById(m, a)!.at, landmarkById(m, b)!.at], follow: [null] };
      const mem = legMemory(m, rt, 0, { correctPace: true, marks: true });
      const w = walkRemembered(m, mem, SCENE);
      expect(selfCheck(m, mem, rt, w).first).toBeNull();
      expect(pairCheck(m, w, {}).firstCount).toBeNull();
    }
  });
});

describe("what the figure assembles from a track", () => {
  it("walkFromTrack reads the totals off a track and the ground's height at its start; groundTrendAt reads the grade", () => {
    const { walk } = scene();
    const bare = walk.track.map((p, i) => (i === 0 ? { ...p, z: 0 } : p));
    const w = walkFromTrack(hills2, bare, { intended: walk.intended, gridAz: walk.gridAz, pacesPer100m: 65 });
    expect(w.track[0].z).toBeCloseTo(hills2.terrain.at(w.start[0], w.start[1]), 9);
    expect(w.trueDistance).toBe(walk.trueDistance);
    expect(w.pacesCounted).toBe(walk.pacesCounted);
    expect(w.distanceEstimated).toBe(walk.distanceEstimated);
    expect(w.endError).toBeCloseTo(walk.endError, 6);
    const first = groundTrendAt(w.track, 10);
    expect(first).toBe("up");
    expect(groundTrendAt(w.track, 30)).toBe("down");
  });
});

describe("walkBearing stays what chapter 7 made it", () => {
  it("walkRemembered with no error is walkBearing on the remembered azimuth", () => {
    const mem = memoryOf();
    const a = walkRemembered(hills2, mem, SCENE);
    const b = walkBearing(hills2, mem.story.facts.from, mem.magAz, { distance: mem.story.facts.air }, SCENE);
    expect(a.end).toEqual(b.end);
    expect(hills).toBeDefined();
  });
});

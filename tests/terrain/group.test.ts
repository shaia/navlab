import { describe, expect, it } from "vitest";
import { buildMap } from "~/terrain/map";
import { PRESETS } from "~/terrain/presets";
import { dist, pathLength, type Pt } from "~/terrain/geo";
import { landmarkById } from "~/terrain/orientation";
import { projectOnPolyline, routeFacts } from "~/terrain/route";
import {
  CONTACT_M,
  DT_MIN,
  SPACING_M,
  STRAGGLER_SPEED_FRAC,
  columnLength,
  frameAt,
  gaps,
  groupJunctions,
  headCount,
  inContact,
  runStats,
  simulateGroup,
  stragglerScene,
} from "~/terrain/group";

const hills = buildMap(PRESETS.hills);
const at = (id: string): Pt => landmarkById(hills, id)!.at;
/** village-1 to the trig point along path-1: 4598 m, junctions at 1200 m (track-1) and 3319 m (road-2) */
const path = routeFacts(hills, { points: [at("village-1"), at("trig")], follow: ["path-1"] }).legs.flatMap((l) => l.path);
/** the leader fast (1.2), six at 1.0, the last 0.8: fractions of Naismith's pace */
const SPEEDS = [1.2, 1, 1, 1, 1, 1, 1, 0.8];
const EVEN = [1, 1, 1, 1, 1, 1, 1, 1];

describe("junctions", () => {
  const js = groupJunctions(hills, path);
  it("recorded scene: path-1 from village-1 to the trig point, 4598 m, has two junctions, at 1200 m and 3319 m", () => {
    expect(pathLength(path)).toBeCloseTo(4598, -1);
    expect(js).toHaveLength(2);
    expect(js[0].s).toBeCloseTo(1200, -1);
    expect(js[0].feature).toBe("track-1");
    expect(js[1].s).toBeCloseTo(3319, -1);
    expect(js[1].feature).toBe("road-2");
    expect(dist(js[0].at, [3125, 1291])).toBeLessThan(10);
  });
  it("every junction has a wrong branch that leaves the path and a place on the path", () => {
    for (const j of js) {
      expect(j.branches).toContain(j.wrong);
      expect(pathLength(j.wrong)).toBeGreaterThan(40);
      expect(projectOnPolyline(path, j.at).d).toBeLessThan(1);
      expect(projectOnPolyline(path, j.wrong[Math.min(j.wrong.length - 1, 5)]).d).toBeGreaterThan(0);
    }
  });
  it("no way near the path, no junction; none within 40 m of an end", () => {
    expect(groupJunctions(hills, [[10, 10], [100, 10]])).toEqual([]);
    for (const j of js) {
      expect(j.s).toBeGreaterThan(40);
      expect(j.s).toBeLessThan(pathLength(path) - 40);
    }
  });
});

describe("the walk", () => {
  it("is deterministic in the options; another seed gives other speeds", () => {
    const a = simulateGroup(hills, path, { seed: 3 });
    const b = simulateGroup(hills, path, { seed: 3 });
    const c = simulateGroup(hills, path, { seed: 4 });
    expect(b.frames).toEqual(a.frames);
    expect(c.walkers.map((w) => w.speedFrac)).not.toEqual(a.walkers.map((w) => w.speedFrac));
  });
  it("a sweep is one more person behind the group: nobody's speed changes and nobody is removed", () => {
    const off = simulateGroup(hills, path, { seed: 5 });
    const on = simulateGroup(hills, path, { seed: 5, sweep: true });
    expect(on.walkers).toHaveLength(9);
    expect(on.walkers.slice(0, 8).map((w) => w.speedFrac)).toEqual(off.walkers.map((w) => w.speedFrac));
    expect(on.walkers[8].role).toBe("sweep");
    expect(on.walkers[7].role).toBe("walker");
    expect(on.walkers[8].speedFrac).toBe(Math.max(...off.walkers.map((w) => w.speedFrac)));
    expect(on.walkers[0].role).toBe("leader");
  });
  it("speeds stay within the limits of the model", () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const w of simulateGroup(hills, path, { seed, walkers: 12 }).walkers) {
        expect(w.speedFrac).toBeGreaterThanOrEqual(0.6);
        expect(w.speedFrac).toBeLessThanOrEqual(1.4);
      }
    }
  });
  it("nobody overtakes and nobody comes closer than the spacing", () => {
    const run = simulateGroup(hills, path, { speeds: SPEEDS, waitAtJunctions: true });
    for (const f of run.frames) {
      for (const g of gaps(f)) expect(g).toBeGreaterThanOrEqual(SPACING_M - 1e-6);
    }
    const f0 = run.frames[0];
    expect(f0.arcs).toEqual([0, -3, -6, -9, -12, -15, -18, -21]);
  });
  it("the run ends when the column has closed up at the end of the path", () => {
    const run = simulateGroup(hills, path, { speeds: SPEEDS, pace: "slowest" });
    expect(run.finishedAt).not.toBeNull();
    const last = run.frames[run.frames.length - 1];
    expect(last.arcs[0]).toBeCloseTo(pathLength(path), 6);
    expect(columnLength(last)).toBeLessThanOrEqual(7 * SPACING_M + 1e-6);
  });
  it("a group needs two walkers; speeds one per walker; the slow walker is one of the group", () => {
    expect(() => simulateGroup(hills, path, { walkers: 1 })).toThrow(RangeError);
    expect(() => simulateGroup(hills, path, { speeds: [1, 1] })).toThrow(RangeError);
    expect(() => simulateGroup(hills, path, { sweep: true, slow: { index: 8 } })).toThrow(RangeError);
  });
});

describe("recorded scene: the column with the leader's own pace and with the pace of the slowest", () => {
  const own = simulateGroup(hills, path, { speeds: SPEEDS, pace: "own" });
  const slowest = simulateGroup(hills, path, { speeds: SPEEDS, pace: "slowest" });
  it("own pace: the column stretches to about 590 m, 17 minutes in", () => {
    const st = runStats(own);
    expect(st.maxColumnM).toBeCloseTo(590, -1);
    expect(st.maxColumnAt).toBeCloseTo(17, 0);
    expect(st.minutes).toBeCloseTo(77.3, 0);
  });
  it("the pace of the slowest (the course's illustration): the column stays about 120 m or less, and the walk takes longer", () => {
    const st = runStats(slowest);
    expect(st.maxColumnM).toBeLessThan(130);
    expect(st.maxColumnM).toBeLessThan(runStats(own).maxColumnM / 4);
    expect(st.minutes).toBeCloseTo(117.2, 0);
    expect(st.atRisk).toBe(0);
  });
  it("own pace without waiting or a sweep: the walkers behind the leader are cut off at the first junction", () => {
    expect(own.atRisk.length).toBe(7);
    expect(own.atRisk[0]).toMatchObject({ walker: 1, junction: 0 });
    expect(own.atRisk[0].t).toBeCloseTo(17.4, 0);
    expect(own.atRisk[0].nearestAhead).toBeGreaterThan(CONTACT_M);
    expect(own.stray?.walker).toBe(1);
  });
});

describe("recorded scene: waiting at junctions and a sweep keep everyone in contact", () => {
  const waiting = simulateGroup(hills, path, { speeds: SPEEDS, pace: "own", waitAtJunctions: true, sweep: true });
  it("no walker is at risk, and every head count has all eight", () => {
    expect(waiting.atRisk).toEqual([]);
    expect(waiting.stray).toBeNull();
    expect(waiting.counts.every((c) => c.present === 8)).toBe(true);
  });
  it("the leader waits, and when they go on the column has closed up behind them (21 m and a step)", () => {
    expect(waiting.frames.some((f) => f.waiting)).toBe(true);
    for (const j of waiting.junctions) {
      const f = waiting.frames.find((fr) => fr.arcs[0] > j.s + 1e-6)!;
      expect(columnLength(f)).toBeLessThanOrEqual(8 * SPACING_M + 12);
    }
  });
  it("the column still stretches between junctions (about 620 m), because each walks at their own pace", () => {
    const st = runStats(waiting);
    expect(st.maxColumnM).toBeCloseTo(624, -1);
    expect(st.minutes).toBeCloseTo(115.9, 0);
  });
  it("a sweep without waiting does not help the walkers behind a fast leader: six are cut off at the first junction", () => {
    const swept = simulateGroup(hills, path, { speeds: SPEEDS, pace: "own", sweep: true });
    expect(swept.atRisk.filter((a) => a.junction === 0).length).toBe(6);
    expect(swept.counts[0].present).toBe(2);
  });
  it("waiting alone (no sweep) also keeps everyone, and the walk takes about 116 minutes", () => {
    const w = simulateGroup(hills, path, { speeds: SPEEDS, waitAtJunctions: true });
    expect(w.atRisk).toEqual([]);
    expect(runStats(w).minutes).toBeCloseTo(115.9, 0);
  });
});

describe("recorded scene: the straggler", () => {
  const run = stragglerScene(hills, path, { speeds: EVEN });
  it("one walker at half the pace, nobody waiting, no sweep: only they are cut off, at the first junction, 35.5 minutes in", () => {
    expect(run.walkers[7].speedFrac).toBe(STRAGGLER_SPEED_FRAC);
    expect(run.atRisk).toHaveLength(1);
    expect(run.atRisk[0]).toMatchObject({ walker: 7, junction: 0 });
    expect(run.atRisk[0].s).toBeCloseTo(1200, -1);
    expect(run.atRisk[0].t).toBeCloseTo(35.5, 0);
    expect(run.atRisk[0].nearestAhead).toBeCloseTo(870, -2);
  });
  it("the last place anyone saw them is near the start, 3 minutes in, long before the junction", () => {
    const s = run.stray!;
    expect(s.walker).toBe(7);
    expect(s.lastSeen.t).toBeCloseTo(3.1, 0);
    expect(s.lastSeen.by).toBe(6);
    expect(dist(s.lastSeen.at, [2248, 748])).toBeLessThan(25);
    expect(dist(s.lastSeen.at, s.at)).toBeGreaterThan(1000);
  });
  it("the head count at 60 minutes shows seven of eight, 24.5 minutes after they left, 389 m down the branch", () => {
    const r = run.stray!.revealed!;
    expect(r.kind).toBe("scheduled");
    expect(r.t).toBe(60);
    expect(r.minutesAfter).toBeCloseTo(24.5, 0);
    expect(r.metresFromJunction).toBeCloseTo(389, -1);
    expect(run.counts[0]).toMatchObject({ t: 60, present: 7, expected: 8, missing: [7] });
  });
  it("a count before the junction has all eight; one just after it has seven", () => {
    expect(headCount(run, 30)).toMatchObject({ present: 8, missing: [] });
    expect(headCount(run, 40)).toMatchObject({ present: 7, missing: [7] });
  });
  it("the walker who left walks the branch: their last position is on it and away from the path", () => {
    const last = run.frames[run.frames.length - 1];
    expect(last.strayed[7]).toBe(true);
    const branch = run.junctions[0].wrong;
    expect(projectOnPolyline(branch, last.at[7]).d).toBeLessThan(1);
    expect(projectOnPolyline(path, last.at[7]).d).toBeGreaterThan(100);
  });
  it("a count every 30 minutes would show it sooner: 30 minutes is too early, the next at 60 is the same; every 20 it is 40", () => {
    const every20 = stragglerScene(hills, path, { speeds: EVEN, countEveryMin: 20 });
    expect(every20.stray!.revealed!.t).toBe(40);
    expect(every20.stray!.revealed!.minutesAfter).toBeCloseTo(4.5, 0);
  });
  it("with a sweep behind the slow walker, nobody is cut off", () => {
    const swept = simulateGroup(hills, path, { speeds: EVEN, sweep: true, slow: {} });
    expect(swept.walkers[7].speedFrac).toBe(STRAGGLER_SPEED_FRAC);
    expect(swept.walkers[8].role).toBe("sweep");
    expect(swept.atRisk).toEqual([]);
    expect(swept.counts.every((c) => c.present === 8)).toBe(true);
  });
});

describe("contact", () => {
  it("further than CONTACT_M is out of contact; close and in the open is in contact", () => {
    expect(inContact(hills, at("village-1"), [at("village-1")[0] + CONTACT_M + 5, at("village-1")[1]])).toBe(false);
    expect(inContact(hills, at("trig"), [at("trig")[0] + 20, at("trig")[1]])).toBe(true);
  });
  it("frameAt reads the nearest frame", () => {
    const run = simulateGroup(hills, path, { speeds: SPEEDS });
    expect(frameAt(run, 10).t).toBeCloseTo(10, 6);
    expect(frameAt(run, 1e6)).toBe(run.frames[run.frames.length - 1]);
    expect(DT_MIN).toBe(0.1);
  });
});

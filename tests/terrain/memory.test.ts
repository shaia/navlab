import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { landmarkById } from '~/terrain/orientation';
import { azimuth, dist, travel, type Pt } from '~/terrain/geo';
import type { RoutePlan } from '~/terrain/route';
import {
  BRIEFING_ORDER,
  LEITNER_BOXES,
  LEITNER_INTERVAL_DAYS,
  RECALL_KINDS,
  briefingScript,
  checkBriefingOrder,
  checkRecall,
  checkpointClusters,
  leitnerInterval,
  leitnerNext,
  legStory,
  recallQuestions,
  reviewPlan,
  routeStory,
  scoreSketch,
  storyText,
  trendsOf,
  turnOf,
} from '~/terrain/memory';

const hills = buildMap(PRESETS.hills);
const at = (id: string): Pt => landmarkById(hills, id)!.at;
/** the chapter 5 anchor: village-1 → peak-9 → spring-1 → trig */
const anchor: RoutePlan = { points: [at('village-1'), at('peak-9'), at('spring-1'), at('trig')], follow: [null, null, null] };

describe('leg story of the chapter 5 anchor route', () => {
  const s = [0, 1, 2].map((i) => legStory(hills, anchor, i));

  it('names the waypoints and gives the table numbers', () => {
    expect(s.map((x) => [x.fromLabel, x.toLabel])).toEqual([
      ['כפר שקדייה', 'פסגה 445'],
      ['פסגה 445', 'עין חרוב'],
      ['עין חרוב', 'הר כרכום'],
    ]);
    expect(s.map((x) => Math.round(x.gridAz))).toEqual([61, 65, 14]);
    expect(s.map((x) => Math.round(x.magAz))).toEqual([56, 60, 9]);
    expect(s.map((x) => Math.round(x.length))).toEqual([1746, 1353, 800]);
    expect(s.map((x) => Math.round(x.paces))).toEqual([1135, 880, 520]);
    expect(s.map((x) => Math.round(x.minutes))).toEqual([37, 29, 29]);
    expect(s.map((x) => x.climb)).toEqual([160, 130, 190]);
    expect(s.map((x) => x.descent)).toEqual([140, 100, 0]);
    expect(s[0].fromRef).toBe('2032/6127');
    expect(s[0].toRef).toBe('2047/6135');
  });

  it('keeps magnetic = grid − 5°', () => {
    for (const x of s) expect(x.magAz).toBeCloseTo(x.gridAz - 5, 9);
  });

  it('describes the turn at the start of each leg', () => {
    expect(s[0].turn).toBeNull();
    expect(s[1].turn?.dir).toBe('straight');
    expect(s[2].turn?.dir).toBe('left');
    expect(Math.round(s[2].turn!.deg)).toBe(50);
    expect(s[2].turn!.sharp).toBe(false);
  });

  it('cuts leg 1 into the three trends of lesson 5.3', () => {
    const t = s[0].trends;
    expect(t.map((x) => [x.type, x.slopeClass])).toEqual([
      ['up', 'gentle'],
      ['down', 'medium'],
      ['up', 'steep'],
    ]);
    expect(t.map((x) => Math.round(x.air / 10) * 10)).toEqual([720, 600, 430]);
    expect(t.map((x) => x.dirHe)).toEqual(['צפון-מזרח', 'צפון-מזרח', 'צפון-מזרח']);
    expect(t.reduce((a, x) => a + x.length, 0)).toBeCloseTo(s[0].length, 6);
    expect(s[1].trends.map((x) => [x.type, x.slopeClass])).toEqual([
      ['down', 'steep'],
      ['up', 'medium'],
    ]);
    expect(s[2].trends.map((x) => [x.type, x.slopeClass])).toEqual([['up', 'steep']]);
  });

  it('lists the checkpoints in order, with the weak one flagged', () => {
    expect(s[0].checkpoints.map((c) => [c.kind, Math.round(c.d)])).toEqual([
      ['path', 1193],
      ['road', 1194],
      ['wadi', 1316],
    ]);
    expect(checkpointClusters(s[0].checkpoints).map((g) => g.length)).toEqual([2, 1]);
    expect(s[1].checkpoints.map((c) => [Math.round(c.d), Math.round(c.angle), c.weak])).toEqual([
      [467, 89, false],
      [716, 52, false],
      [1041, 20, true],
    ]);
    expect(s[2].checkpoints).toEqual([]);
  });

  it('finds the catching feature and what lies beside the leg', () => {
    expect(s[0].catching && [s[0].catching.kind, Math.round(s[0].catching.past)]).toEqual(['wadi', 459]);
    expect(s[1].catching && [s[1].catching.kind, Math.round(s[1].catching.past)]).toEqual(['path', 74]);
    expect(s[2].catching).toBeNull();
    const b = s[0].beside.find((x) => x.id === 'building-1')!;
    expect([b.side, Math.round(b.offset), Math.round(b.along)]).toEqual(['left', 79, 1148]);
  });

  it('writes the narrative from the story only', () => {
    const t = storyText(s[0]);
    expect(t).toContain('יוצאים מכפר שקדייה באזימוט מגנטי 56°');
    expect(t).toContain('1750 מ׳');
    expect(t).toContain('אחרי כ-1190 מ׳ חוצים שביל וכביש 2 באותה נקודה');
    expect(t).toContain('מבנה בודד משמאל');
    expect(t).toContain('עברתם');
    expect(storyText(s[1])).toContain('לא לסמוך עליו לבד');
    expect(storyText(s[2])).toContain('פונים שמאלה כ-50°');
    expect(storyText(s[2])).toContain('אין נקודות אימות קוויות');
  });

  it('uses the reader\'s own pace count and a Naismith factor', () => {
    const own = legStory(hills, anchor, 0, { pacesPer100m: 70, factor: 1.5 });
    expect(Math.round(own.paces)).toBe(Math.round((s[0].length / 100) * 70));
    expect(own.minutes).toBeCloseTo(s[0].minutes * 1.5, 6);
  });

  it('names a point that is no landmark by its 4+4 reference', () => {
    const r: RoutePlan = { points: [[3000, 1500], at('peak-9')] };
    expect(legStory(hills, r, 0).fromLabel).toMatch(/^נקודה \d{4}\/\d{4}$/);
  });

  it('follows a way when told to', () => {
    const r: RoutePlan = { points: [at('village-1'), at('trig')], follow: ['path-1'] };
    const w = legStory(hills, r, 0);
    expect(w.follow).toBe('path-1');
    expect(w.followHe).toBe('שביל');
    expect(w.catching).toBeNull();
    expect(w.length).toBeGreaterThan(w.air);
    expect(storyText(w)).toContain('לאורך שביל');
  });

  it('totals the route', () => {
    const r = routeStory(hills, anchor);
    expect(r.legs).toHaveLength(3);
    expect(Math.round(r.length)).toBe(3900);
    expect(r.climb).toBe(480);
    expect(Math.round(r.minutes)).toBe(95);
  });

  it('refuses a leg that does not exist', () => {
    expect(() => legStory(hills, anchor, 3)).toThrow(RangeError);
  });
});

describe('turns and trends', () => {
  it('turns by the signed difference, clockwise = right', () => {
    expect(turnOf(350, 10)).toMatchObject({ dir: 'right', signed: 20 });
    expect(turnOf(10, 350)).toMatchObject({ dir: 'left', signed: -20 });
    expect(turnOf(0, 90)).toMatchObject({ dir: 'right', deg: 90, sharp: false });
    expect(turnOf(90, 0)).toMatchObject({ dir: 'left', deg: 90 });
    expect(turnOf(10, 170)).toMatchObject({ dir: 'right', deg: 160, sharp: true });
    expect(turnOf(10, 5).dir).toBe('straight');
    expect(turnOf(350, 340).dir).toBe('straight');
  });

  it('merges short trends and joins neighbours', () => {
    // a 40 m rise on a long descent is not a trend
    const t = trendsOf(hills, [at('peak-9'), at('spring-1')]);
    expect(t.every((x) => x.length >= 100)).toBe(true);
    const joined = trendsOf(hills, [at('village-1'), at('peak-9')]);
    for (let k = 1; k < joined.length; k++) expect(joined[k].type).not.toBe(joined[k - 1].type);
  });
});

describe('recall questions', () => {
  const qs = recallQuestions(hills, anchor, { seed: 1 });
  const get = (id: string) => qs.find((q) => q.id === id)!;

  it('is deterministic in the seed and ordered by leg', () => {
    expect(recallQuestions(hills, anchor, { seed: 1 }).map((q) => q.id)).toEqual(qs.map((q) => q.id));
    expect(recallQuestions(hills, anchor, { seed: 2 }).map((q) => q.id)).not.toEqual(qs.map((q) => q.id));
    const legs = qs.map((q) => q.leg);
    expect([...legs].sort()).toEqual(legs);
    expect(new Set(qs.map((q) => q.id)).size).toBe(qs.length);
  });

  it('asks every kind of the anchor route that applies', () => {
    const kinds = new Set(qs.map((q) => q.kind));
    for (const k of RECALL_KINDS) {
      if (k === 'checkpoint-order') continue; // no leg has two checkpoints that stand alone and differ
      expect(kinds.has(k)).toBe(true);
    }
    expect(qs).toHaveLength(25);
  });

  it('does not reshuffle the others when the kinds are narrowed', () => {
    const some = recallQuestions(hills, anchor, { seed: 1, kinds: ['turn', 'time'] });
    expect(some.map((q) => q.kind).every((k) => k === 'turn' || k === 'time')).toBe(true);
    expect(get('q-2-turn')).toEqual(some.find((q) => q.id === 'q-2-turn'));
  });

  it('pins the answers', () => {
    expect(get('q-1-mag-azimuth')).toMatchObject({ answer: 56, tolerance: 2.5 });
    expect(get('q-3-mag-azimuth').answer).toBe(9);
    expect(get('q-1-distance')).toMatchObject({ answer: 1750 });
    expect(get('q-1-distance').tolerance).toBeCloseTo(174.6, 0);
    expect(get('q-1-paces').answer).toBe(1135);
    expect(get('q-2-paces').answer).toBe(880);
    expect(get('q-1-time').answer).toBe(37);
    expect(get('q-3-time').answer).toBe(29);
    expect(get('q-1-next-waypoint').answer).toBe('פסגה 445');
    expect(get('q-2-turn').answer).toBe('straight');
    expect(get('q-3-turn').answer).toBe('left');
    expect(get('q-1-first-checkpoint')).toMatchObject({ answer: 'path', accept: ['path', 'road'] });
    expect(get('q-2-first-checkpoint').answer).toBe('wadi');
    expect(get('q-1-first-trend').answer).toBe('up');
    expect(get('q-2-first-trend').answer).toBe('down');
    expect(get('q-1-catching-feature').answer).toBe('wadi');
    expect(get('q-2-catching-feature').answer).toBe('path');
    expect(get('q-1-side').answer).toBe('left');
    expect(get('q-1-next-waypoint').choices).toHaveLength(4);
    expect(get('q-1-next-waypoint').choices!.some((c) => c.value === 'פסגה 445')).toBe(true);
    expect(qs.find((q) => q.kind === 'turn' && q.leg === 0)).toBeUndefined();
  });

  it('checks a choice, with the accepted alternates, and a swapped side', () => {
    expect(checkRecall(get('q-1-first-checkpoint'), 'road').ok).toBe(true);
    expect(checkRecall(get('q-1-first-checkpoint'), 'wadi').ok).toBe(false);
    expect(checkRecall(get('q-3-turn'), 'left').ok).toBe(true);
    const bad = checkRecall(get('q-3-turn'), 'right');
    expect(bad.ok).toBe(false);
    expect(bad.diagnosisHe).toContain('ימין לשמאל');
    expect(checkRecall(get('q-1-side'), 'right').diagnosisHe).toContain('ימין לשמאל');
    expect(checkRecall(get('q-2-turn'), 'left').diagnosisHe).toBeUndefined();
  });

  it('checks an azimuth within ±2.5° (half the declination) and names the usual mistakes', () => {
    const q = get('q-1-mag-azimuth'); // magnetic 55.9, grid 60.9
    expect(checkRecall(q, 56).ok).toBe(true);
    expect(checkRecall(q, 58).ok).toBe(true);
    expect(checkRecall(q, 59).ok).toBe(false);
    const grid = checkRecall(q, 61);
    expect(grid.ok).toBe(false); // the grid azimuth is never accepted as the magnetic one
    expect(grid.diagnosisHe).toContain('הרשת');
    expect(checkRecall(q, 236).diagnosisHe).toContain('חוזר');
    expect(checkRecall(q, 66).diagnosisHe).toContain('הפוך');
    const q2 = get('q-3-mag-azimuth'); // magnetic 9.46, grid 14.46
    expect(checkRecall(q2, 190).diagnosisHe).toContain('חוזר');
    expect(checkRecall(q2, 7).ok).toBe(true);
    expect(checkRecall(q2, 14).diagnosisHe).toContain('הרשת');
    expect(checkRecall(q2, 19).diagnosisHe).toContain('הפוך');
    const qn = { ...q2, answer: 2 };
    expect(checkRecall(qn, 0).ok).toBe(true); // circular: 0° is 2° from 2°
  });

  it('checks distance, paces and time within 10 % and names the usual mistakes', () => {
    expect(checkRecall(get('q-1-distance'), 1800).ok).toBe(true);
    expect(checkRecall(get('q-1-distance'), 1500).ok).toBe(false);
    expect(checkRecall(get('q-1-distance'), '1,75').diagnosisHe).toContain('היחידות');
    expect(checkRecall(get('q-1-distance'), 'abc')).toEqual({ ok: false, diagnosisHe: 'כתבו מספר.' });
    expect(checkRecall(get('q-1-paces'), 1100).ok).toBe(true);
    expect(checkRecall(get('q-1-paces'), 1750).diagnosisHe).toContain('מטרים');
    expect(checkRecall(get('q-1-paces'), 2270).diagnosisHe).toContain('בודדים');
    expect(checkRecall(get('q-1-time'), 40).ok).toBe(true);
    expect(checkRecall(get('q-1-time'), 21).diagnosisHe).toContain('מישור');
  });

  it('uses the reader\'s own paces', () => {
    const own = recallQuestions(hills, anchor, { seed: 1, pacesPer100m: 70, kinds: ['paces'] });
    expect(own.map((q) => q.answer)).toEqual([1222, 947, 560]);
  });
});

describe('sketch from memory', () => {
  const truth = anchor.points;

  it('on the map: perfect, shifted, one wrong, swapped', () => {
    const perfect = scoreSketch(truth, truth, 'on-map');
    expect(perfect).toMatchObject({ verdict: 'good', ok: true, orderOk: true, meanErrorM: 0, swapped: null });

    const shifted = scoreSketch(truth, truth.map((p) => [p[0] + 60, p[1] - 40] as Pt), 'on-map');
    expect(shifted.verdict).toBe('good');
    expect(shifted.waypoints.every((w) => Math.abs(w.errorM - dist([0, 0], [60, -40])) < 1e-9)).toBe(true);

    const far = scoreSketch(truth, truth.map((p) => [p[0] + 400, p[1]] as Pt), 'on-map');
    expect(far.verdict).toBe('poor');

    const oneWrong = truth.map((p, i) => (i === 2 ? ([p[0] + 500, p[1]] as Pt) : p));
    const partial = scoreSketch(truth, oneWrong, 'on-map');
    expect(partial.verdict).toBe('partial');
    expect(partial.waypoints.map((w) => w.ok)).toEqual([true, true, false, true]);
    expect(Math.round(partial.maxErrorM)).toBe(500);

    const swap = truth.slice();
    [swap[1], swap[2]] = [swap[2], swap[1]];
    const sw = scoreSketch(truth, swap, 'on-map');
    expect(sw.orderOk).toBe(false);
    expect(sw.swapped).toEqual([1, 2]);
    expect(sw.verdict).not.toBe('good');
  });

  it('rejects a drawing with the wrong number of points', () => {
    const r = scoreSketch(truth, truth.slice(0, 3), 'free');
    expect(r.countMismatch).toBe(true);
    expect(r.verdict).toBe('poor');
  });

  const shape = (f: (p: Pt) => Pt) => truth.map(f);

  it('free: translation and uniform scale cost nothing', () => {
    const moved = scoreSketch(truth, shape((p) => [(p[0] - 3000) * 0.05 + 40, (p[1] - 1500) * 0.05 + 10]), 'free');
    expect(moved.verdict).toBe('good');
    expect(moved.fit!.scale).toBeCloseTo(20, 6);
    expect(moved.fit!.rotationDeg).toBeCloseTo(0, 6);
    expect(moved.fit!.mirrored).toBe(false);
    expect(moved.legs.every((l) => l.azErrDeg < 1e-6 && Math.abs(l.lenErrRel) < 1e-9)).toBe(true);
    expect(moved.turns.every((t) => t.ok)).toBe(true);
    expect(moved.maxErrorM).toBeLessThan(1e-6);
  });

  it('free: a wobbly but sound sketch is good, a stretched one is not', () => {
    const c = truth[0];
    const wob = scoreSketch(
      truth,
      truth.map((p, i) => [p[0] + (i % 2 ? 70 : -70), p[1] + (i % 2 ? -60 : 60)] as Pt),
      'free',
    );
    expect(wob.verdict).toBe('good');
    const stretched = scoreSketch(truth, truth.map((p) => [c[0] + (p[0] - c[0]) * 3, c[1] + (p[1] - c[1])] as Pt), 'free');
    expect(stretched.verdict).not.toBe('good');
  });

  it('free: a rotated drawing keeps its azimuth errors and reports the best rotation', () => {
    const c = truth[0];
    const rot = (deg: number) => shape((p) => travel(c, azimuth(c, p) + deg, dist(c, p)) as Pt);
    const r = scoreSketch(truth, rot(30), 'free');
    expect(r.fit!.rotationDeg).toBeCloseTo(-30, 0);
    expect(r.fit!.mirrored).toBe(false);
    expect(r.verdict).not.toBe('good');
    expect(r.legs.some((l) => l.azErrDeg > 25)).toBe(true);
    expect(scoreSketch(truth, rot(-45), 'free').fit!.rotationDeg).toBeCloseTo(45, 0);
  });

  it('free: a mirrored drawing is flagged and its turns are wrong', () => {
    const r = scoreSketch(truth, shape((p) => [-p[0], p[1]]), 'free');
    expect(r.fit!.mirrored).toBe(true);
    expect(r.turns.some((t) => !t.ok)).toBe(true);
    expect(r.verdict).not.toBe('good');
  });

  it('free: swapped waypoints are an order error', () => {
    const swap = truth.slice();
    [swap[2], swap[3]] = [swap[3], swap[2]];
    const r = scoreSketch(truth, swap, 'free');
    expect(r.orderOk).toBe(false);
    expect(r.swapped).toEqual([2, 3]);
    expect(r.verdict).not.toBe('good');
  });
});

describe('spaced review', () => {
  it('moves a Leitner card up when right and to box 1 when wrong', () => {
    expect(LEITNER_BOXES).toBe(5);
    expect(LEITNER_INTERVAL_DAYS).toEqual([1, 2, 4, 7, 14]);
    expect(leitnerNext(1, true)).toBe(2);
    expect(leitnerNext(4, true)).toBe(5);
    expect(leitnerNext(5, true)).toBe(5);
    expect(leitnerNext(4, false)).toBe(1);
    expect(leitnerNext(0, true)).toBe(2);
    expect([1, 2, 3, 4, 5].map(leitnerInterval)).toEqual([1, 2, 4, 7, 14]);
  });

  it('plans equally spaced reviews and a last one the day before', () => {
    expect(reviewPlan(0, 0)).toEqual([]);
    expect(reviewPlan(5, 3)).toEqual([]);
    expect(reviewPlan(0, 1)).toEqual([1]);
    expect(reviewPlan(0, 2)).toEqual([1]);
    expect(reviewPlan(0, 3)).toEqual([2]);
    expect(reviewPlan(0, 7)).toEqual([2, 4, 6]);
    expect(reviewPlan(0, 10)).toEqual([3, 6, 9]);
    expect(reviewPlan(0, 30)).toEqual([9, 18, 27, 29]);
    expect(reviewPlan(100, 107)).toEqual([102, 104, 106]);
    for (const nav of [4, 9, 14, 21, 40, 90]) {
      const p = reviewPlan(0, nav);
      expect(p[p.length - 1]).toBe(nav - 1);
      expect(p.every((d, i) => i === 0 || d > p[i - 1])).toBe(true);
    }
  });
});

describe('briefing', () => {
  const keys = BRIEFING_ORDER.map((b) => b.key);

  it('has the sections in the order of the course', () => {
    expect(keys).toEqual([
      'goal',
      'start-end',
      'totals',
      'clock',
      'azimuth',
      'distance-paces',
      'relief',
      'checkpoints',
      'catching',
      'dangers',
      'escape',
      'rendezvous',
      'turnaround',
      'water',
      'emergency',
    ]);
  });

  it('accepts the right order and names the misplaced and missing', () => {
    expect(checkBriefingOrder(keys).ok).toBe(true);
    const moved = keys.filter((k) => k !== 'water');
    moved.splice(1, 0, 'water');
    const r = checkBriefingOrder(moved);
    expect(r.ok).toBe(false);
    expect(r.misplaced).toEqual(['water']);
    expect(r.missing).toEqual([]);
    const missing = checkBriefingOrder(keys.filter((k) => k !== 'catching' && k !== 'emergency'));
    expect(missing.missing).toEqual(['catching', 'emergency']);
    expect(missing.misplaced).toEqual([]);
    const reversed = checkBriefingOrder([...keys].reverse());
    expect(reversed.misplaced).toHaveLength(keys.length - 1);
    expect(checkBriefingOrder([...keys, 'goal', 'x'])).toMatchObject({ duplicates: ['goal'], unknown: ['x'], ok: false });
  });

  it('writes a model briefing in that order', () => {
    const b = briefingScript(hills, anchor, { startTime: '08:00' });
    expect(b.map((x) => x.key)).toEqual(keys);
    expect(b.find((x) => x.key === 'clock')!.lines[0]).toBe('יציאה ב-08:00, סיום משוער ב-09:35');
    expect(b.find((x) => x.key === 'azimuth')!.lines).toHaveLength(3);
    expect(b.find((x) => x.key === 'emergency')!.lines[0]).toContain('100');
    expect(b.find((x) => x.key === 'emergency')!.lines[0]).toContain('101');
    expect(b.find((x) => x.key === 'emergency')!.lines[0]).toContain('102');
  });
});

describe('chapter 6 scenes', () => {
  const r1 = (x: number) => Math.round(x * 10) / 10;

  it('6.2: ridges הר אשחר → הר הנץ → פסגה 616', () => {
    const ridges = buildMap(PRESETS.ridges);
    const rAt = (id: string): Pt => landmarkById(ridges, id)!.at;
    const plan: RoutePlan = { points: [rAt('peak-1'), rAt('trig'), rAt('peak-2')], follow: [null, null] };
    const [a, b] = [0, 1].map((i) => legStory(ridges, plan, i));
    expect([r1(a.gridAz), r1(a.magAz), Math.round(a.length), Math.round(a.paces), a.climb, a.descent]).toEqual([10.2, 5.2, 1702, 1106, 130, 100]);
    expect(a.trends.map((t) => t.type)).toEqual(expect.arrayContaining(['down', 'level', 'up']));
    expect(b.turn).toMatchObject({ dir: 'right' });
    expect(r1(b.turn!.deg)).toBe(27.5);
    expect([Math.round(b.length), Math.round(b.paces), b.checkpoints.length]).toEqual([1105, 718, 0]);
  });

  it('6.3: route D on hills, village-2 → peak-7 → peak-2 → peak-3', () => {
    const plan: RoutePlan = { points: [at('village-2'), at('peak-7'), at('peak-2'), at('peak-3')], follow: [null, null, null] };
    const s = [0, 1, 2].map((i) => legStory(hills, plan, i));
    expect(s.map((l) => Math.round(l.magAz))).toEqual([103, 31, 110]);
    expect(s.map((l) => Math.round(l.length))).toEqual([996, 1520, 1376]);
    expect(s.map((l) => Math.round(l.paces))).toEqual([648, 988, 894]);
    expect(s.map((l) => l.climb)).toEqual([160, 180, 150]);
    expect([s[1].turn!.dir, r1(s[1].turn!.deg), s[2].turn!.dir, r1(s[2].turn!.deg)]).toEqual(['left', 71.2, 'right', 78.4]);
    // a landmark behind the start is not "beside" the leg
    expect(s[2].beside.every((x) => x.along >= 40)).toBe(true);
  });

  it('6.4: the 5.4 round route, its last leg along path-1', () => {
    const plan: RoutePlan = { points: [at('village-1'), at('peak-9'), at('spring-1'), at('trig'), at('village-1')], follow: [null, null, null, 'path-1'] };
    const l4 = legStory(hills, plan, 3);
    expect([r1(l4.magAz), Math.round(l4.length), r1(l4.minutes)]).toEqual([228.3, 4598, 67.2]);
    expect(l4.turn).toMatchObject({ dir: 'left', sharp: true });
    expect(r1(l4.turn!.deg)).toBe(141.2);
    expect(Math.round(routeStory(hills, plan).length)).toBe(8498);
  });
});

describe('a mirrored sketch', () => {
  it('is reported as mirrored, not as swapped waypoints (ch6 exam 2, desert loop)', () => {
    const desert = buildMap(PRESETS.desert);
    const dAt = (id: string): Pt => landmarkById(desert, id)!.at;
    const truth = [dAt('village-1'), dAt('peak-4'), dAt('peak-1'), dAt('village-1')];
    const drawn: Pt[] = [[0, 0], [0, -4.4], [-3.5, -4.5], [0, 0]];
    const s = scoreSketch(truth, drawn, 'free');
    expect(s.fit?.mirrored).toBe(true);
    expect(s.orderOk).toBe(true);
    expect(s.verdict).toBe('poor');
  });
});

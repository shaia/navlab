import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { landmarkById } from '~/terrain/orientation';
import { routeTrailCheck } from '~/terrain/trails';
import {
  DARK_AFTER_SUNSET_MIN,
  HEAT_LEVELS,
  INPA_REGION_WATER_L,
  INPA_WATER_L_PER_HOUR,
  MOE_DAYLIGHT_MARGIN_MIN,
  MOE_WATER_L,
  PHONE_PLACEHOLDER,
  effectiveDayType,
  heatAdvice,
  routeNote,
  tripTimes,
  waterBySource,
} from '~/terrain/trip';

const desert = buildMap(PRESETS.desert);
const at = (id: string) => landmarkById(desert, id)!.at;

describe('the daylight check', () => {
  it('ends an hour before dark for the MoE and before dark for INPA, each on its own line', () => {
    // 08:00 start, 5 h of walking, 30 min of breaks, sunset 17:00 → finish 13:30
    const t = tripTimes({ start: '08:00', sunset: '17:00', walkMin: 300, breaksMin: 30 });
    expect(t.finish).toBe('13:30');
    expect(t.totalMin).toBe(330);
    expect(t.marginMin).toBe(210);
    expect(t.moe).toEqual({ latest: '16:00', latestMin: 960, ok: true });
    expect(t.inpa).toEqual({ latest: '17:00', latestMin: 1020, ok: true });
    expect(MOE_DAYLIGHT_MARGIN_MIN).toBe(60);
    expect(DARK_AFTER_SUNSET_MIN).toBe(0);
  });
  it('can pass the INPA rule and fail the MoE rule', () => {
    const t = tripTimes({ start: '12:00', sunset: '17:00', walkMin: 270, breaksMin: 0 });
    expect(t.finish).toBe('16:30');
    expect(t.moe!.ok).toBe(false);
    expect(t.inpa!.ok).toBe(true);
    expect(tripTimes({ start: '12:00', sunset: '17:00', walkMin: 240, breaksMin: 0 }).moe!.ok).toBe(true);
  });
  it('never calls a finish after midnight safe', () => {
    const t = tripTimes({ start: '23:00', sunset: '17:00', walkMin: 180, breaksMin: 0 });
    expect(t.finish).toBe('02:00');
    expect(t.inpa!.ok).toBe(false);
    expect(t.moe!.ok).toBe(false);
  });
  it('gives null times for an unparseable start or sunset', () => {
    const t = tripTimes({ start: '8', sunset: '17:00', walkMin: 60, breaksMin: 0 });
    expect(t.finish).toBeNull();
    expect(t.moe).toBeNull();
    expect(tripTimes({ start: '08:00', sunset: 'x', walkMin: 60, breaksMin: 0 }).inpa).toBeNull();
  });
});

describe('water by source', () => {
  it('quotes each source with its basis and takes the largest as the course suggestion', () => {
    // 4 h of walking, north, hot day: MoE 3 L; INPA 3 L north; INPA 4 × 1 L = 4 L
    const w = waterBySource({ walkMin: 240, region: 'north', day: 'hot', heat: 'light' });
    expect(w.sources.map((s) => [s.id, s.litres])).toEqual([['moe', 3], ['inpa-region', 3], ['inpa-hour', 4]]);
    expect(w.suggested).toBe(4);
    expect(w.basis).toBe('inpa-hour');
    expect(w.sources.every((s) => s.basisHe.length > 0 && s.sourceHe.length > 0)).toBe(true);
  });
  it('is the regional floor on a short walk in the south', () => {
    const w = waterBySource({ walkMin: 90, region: 'south', day: 'normal', heat: 'none' });
    expect(w.sources.map((s) => s.litres)).toEqual([1.5, 5, 1.5]);
    expect(w.suggested).toBe(5);
    expect(w.basis).toBe('inpa-region');
  });
  it('uses the MoE heat-load figure at heavy and extreme load', () => {
    expect(waterBySource({ walkMin: 60, region: 'north', day: 'normal', heat: 'heavy' }).sources[0].litres).toBe(4.5);
    expect(waterBySource({ walkMin: 60, region: 'north', day: 'normal', heat: 'extreme' }).moeDay).toBe('heat');
    expect(effectiveDayType('heat', 'medium')).toBe('hot');
    expect(effectiveDayType('normal', 'medium')).toBe('normal');
    expect(waterBySource({ walkMin: 60, region: 'north', day: 'normal', heat: 'heavy' }).suggested).toBe(4.5);
  });
  it('rounds the suggestion up to 0.1 L and keeps the per-hour figure exact', () => {
    const w = waterBySource({ walkMin: 7 * 60 + 20, region: 'north', day: 'normal', heat: 'none' });
    expect(w.sources[2].litres).toBeCloseTo(7.3333, 3);
    expect(w.suggested).toBe(7.4);
  });
  it('holds the verified figures', () => {
    expect(MOE_WATER_L).toEqual({ normal: 1.5, hot: 3, heat: 4.5 });
    expect(INPA_REGION_WATER_L).toEqual({ north: 3, south: 5 });
    expect(INPA_WATER_L_PER_HOUR).toBe(1);
  });
});

describe('heat load', () => {
  it('lists the six IMS levels verbatim', () => {
    expect(HEAT_LEVELS.map((l) => l.he)).toEqual(['ללא עומס חום', 'קל', 'מתון', 'בינוני', 'כבד', 'קיצוני']);
    expect(HEAT_LEVELS.map((l) => l.rangeHe)).toEqual(['מדד אי-הנוחות קטן מ-22.0', 'בין 22.0 ל-23.9', 'בין 24.0 ל-25.9', 'בין 26.0 ל-27.9', 'בין 28.0 ל-29.9', '30.0 ומעלה']);
  });
  it('warns at heavy and extreme only, with the MoE and INPA lines labelled by source', () => {
    for (const l of HEAT_LEVELS) expect(heatAdvice(l.id).warn).toBe(l.id === 'heavy' || l.id === 'extreme');
    const a = heatAdvice('heavy');
    expect(a.lines.map((l) => l.source)).toEqual(['moe', 'inpa', 'course']);
    expect(a.lines[0].text).toContain('עומס חום כבד');
    expect(a.lines[1].text).toContain('שרב');
    expect(heatAdvice('medium').lines).toEqual([]);
  });
});

describe('the route note', () => {
  it('names the points with grid references, the times, the hikers and a phone placeholder', () => {
    const check = routeTrailCheck(desert, { points: [at('village-1'), at('trig')], follow: ['trail-1'] });
    const n = routeNote(desert, { points: [at('village-1'), at('trig')], lengthM: check.length, start: '08:00', finish: '08:53', hikers: 6 });
    expect(n.complete).toBe(true);
    expect(n.lines[0]).toBe('הודעה על המסלול');
    expect(n.text).toContain('1. רמת אשחר · נ״צ 2357/5626');
    expect(n.text).toContain('2. הר אשחר · נ״צ 2345/5633');
    expect(n.text).toContain('אורך המסלול: 1.7 ק״מ');
    expect(n.text).toContain('שעת יציאה: 08:00 · סיום משוער: 08:53');
    expect(n.text).toContain('מספר משתתפים: 6');
    expect(n.text).toContain(`טלפון: ${PHONE_PLACEHOLDER}`);
  });
  it('is incomplete without a route, a start, a finish or hikers', () => {
    const base = { points: [at('village-1'), at('trig')], lengthM: 1700, start: '08:00', finish: '09:00', hikers: 4 };
    expect(routeNote(desert, base).complete).toBe(true);
    expect(routeNote(desert, { ...base, points: [at('village-1')] }).complete).toBe(false);
    expect(routeNote(desert, { ...base, start: '8' }).complete).toBe(false);
    expect(routeNote(desert, { ...base, finish: null }).complete).toBe(false);
    expect(routeNote(desert, { ...base, hikers: 0 }).complete).toBe(false);
    expect(routeNote(desert, { ...base, hikers: 0 }).text).toContain('(מספר משתתפים)');
  });
});

describe('lesson 10.3 scene (hills, village-1 along trail-1 to trig and back)', () => {
  it('158.4 min by Naismith; × 1.25 with 45 min of breaks from 12:00 it ends at 16:03 against a 16:34 sunset; water 3.3 L north', () => {
    const hills = buildMap(PRESETS.hills);
    const H = (id: string) => landmarkById(hills, id)!.at;
    const c = routeTrailCheck(hills, { points: [H('village-1'), H('trig'), H('village-1')], follow: ['trail-1', 'trail-1'] }, 1);
    expect(Math.round(c.length)).toBe(9196);
    expect(Math.round(c.minutes * 10) / 10).toBe(158.4);
    const t = tripTimes({ start: '12:00', sunset: '16:34', walkMin: c.minutes * 1.25, breaksMin: 45 });
    expect([t.finish, t.moe!.ok, t.inpa!.ok, t.moe!.latest]).toEqual(['16:03', false, true, '15:34']);
    expect(waterBySource({ walkMin: c.minutes * 1.25, region: 'north', day: 'normal', heat: 'none' }).suggested).toBe(3.3);
  });
});

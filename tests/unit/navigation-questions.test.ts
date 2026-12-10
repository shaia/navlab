import { describe, expect, it } from 'vitest';
import { grade, probesOf } from '~/assessment/check';
import type { Question } from '~/content.config';

const base = { objectives: ['OBJ-1.5-2'], qualitative: false, level: 'basic' as const, hints: [], confidence: true, shuffle: true, prompt: 'p' };

describe('azimuth questions', () => {
  const q: Question = { ...base, id: 'Q-1.5-az', type: 'azimuth', answer: 358, unit: 'deg', correctFeedback: 'ok', wrongFeedback: 'no', commonWrong: [{ value: 268, feedback: 'quarter', misconception: 'MC-quarter' }], backMisconception: 'MC-back' };
  it('is graded on the circle', () => {
    expect(grade(q, { type: 'azimuth', value: 1 }).correct).toBe(true);
    expect(grade(q, { type: 'azimuth', value: 355.5 }).correct).toBe(true);
    expect(grade(q, { type: 'azimuth', value: 350 }).correct).toBe(false);
  });
  it('recognises the back azimuth and listed mistakes', () => {
    expect(grade(q, { type: 'azimuth', value: 178 }).misconception).toBe('MC-back');
    expect(grade(q, { type: 'azimuth', value: 269 }).misconception).toBe('MC-quarter');
    expect(probesOf(q).sort()).toEqual(['MC-back', 'MC-quarter']);
  });
  it('mils: tolerance in mils, compared as angles', () => {
    const m: Question = { ...base, id: 'Q-1.5-mils', type: 'azimuth', answer: 6380, unit: 'mils', correctFeedback: 'ok', wrongFeedback: 'no', commonWrong: [] };
    expect(grade(m, { type: 'azimuth', value: 20 }).correct).toBe(true);
    expect(grade(m, { type: 'azimuth', value: 6300 }).correct).toBe(false);
  });
});

describe('grid reference questions', () => {
  const q: Question = { ...base, id: 'Q-1.4-gr', type: 'gridref', answer: { e: 203_480, n: 614_760 }, digits: 4, correctFeedback: 'ok', wrongFeedback: 'no', swapMisconception: 'MC-swap', roundMisconception: 'MC-round' };
  it('accepts the square that holds the point', () => {
    expect(grade(q, { type: 'gridref', e: '2034', n: '6147' }).correct).toBe(true);
  });
  it('names the northing-first mistake and the rounding mistake', () => {
    expect(grade(q, { type: 'gridref', e: '6147', n: '2034' }).misconception).toBe('MC-swap');
    expect(grade(q, { type: 'gridref', e: '2035', n: '6148' }).misconception).toBe('MC-round');
    expect(grade(q, { type: 'gridref', e: '2040', n: '6150' }).misconception).toBe(null);
  });
  it('asks for the right precision', () => {
    const v = grade(q, { type: 'gridref', e: '203', n: '614' });
    expect(v.correct).toBe(false);
    expect(v.feedback[0]).toContain('4');
  });
});

describe('map point questions', () => {
  const q: Question = { ...base, id: 'Q-1.3-mp', type: 'mappoint', answer: [1000, 1000], radius: 100, correctFeedback: 'ok', wrongFeedback: 'no', wrong: [{ at: [2000, 1000], radius: 150, feedback: 'the other hill', misconception: 'MC-hill' }] };
  it('grades within the radius and traces known wrong places', () => {
    expect(grade(q, { type: 'mappoint', at: [1060, 1050] }).correct).toBe(true);
    expect(grade(q, { type: 'mappoint', at: [1990, 1100] }).misconception).toBe('MC-hill');
    expect(grade(q, { type: 'mappoint', at: [500, 500] }).misconception).toBe(null);
  });
});

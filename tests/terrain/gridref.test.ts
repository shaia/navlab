import { describe, expect, it } from 'vitest';
import { formatGridRef, parseGridRef, precisionMetres, refContains, squareOf } from '~/terrain/gridref';

describe('grid references', () => {
  const p = { e: 203_456.7, n: 614_789.2 };
  it('truncates, never rounds', () => {
    expect(formatGridRef(p, 3)).toBe('203/614');
    expect(formatGridRef(p, 4)).toBe('2034/6147');
    expect(formatGridRef(p, 5)).toBe('20345/61478');
  });
  it('k digits per axis name a square of 10^(6−k) metres', () => {
    expect(precisionMetres(3)).toBe(1000);
    expect(precisionMetres(4)).toBe(100);
    expect(squareOf({ e: '2034', n: '6147' })).toEqual({ sw: { e: 203_400, n: 614_700 }, centre: { e: 203_450, n: 614_750 }, size: 100 });
  });
  it('a reference contains exactly the points of its square', () => {
    expect(refContains({ e: '2034', n: '6147' }, p)).toBe(true);
    expect(refContains({ e: '2035', n: '6148' }, p)).toBe(false);
    expect(refContains({ e: '2034', n: '6147' }, { e: 203_500, n: 614_750 })).toBe(false);
  });
  it('reads what learners type', () => {
    expect(parseGridRef('2034/6147')).toEqual({ e: '2034', n: '6147' });
    expect(parseGridRef(' 2034 6147 ')).toEqual({ e: '2034', n: '6147' });
    expect(parseGridRef('20346147')).toEqual({ e: '2034', n: '6147' });
    expect(parseGridRef('2034-6147')).toEqual({ e: '2034', n: '6147' });
    expect('error' in parseGridRef('2034/614')).toBe(true);
    expect('error' in parseGridRef('abc')).toBe(true);
  });
  it('the formatted reference of a point contains the point', () => {
    for (let i = 0; i < 50; i++) {
      const q = { e: 150_000 + i * 2_371.3, n: 550_000 + i * 3_917.9 };
      for (const d of [3, 4, 5]) {
        const r = parseGridRef(formatGridRef(q, d));
        expect('error' in r).toBe(false);
        expect(refContains(r as { e: string; n: string }, q)).toBe(true);
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { breachDepressions, fillDepressions, flowReceivers } from '~/terrain/drainage';
import { makeTerrain } from '~/terrain/heightmap';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { rng, seedOf } from '~/terrain/noise';

const small = { width: 2000, height: 1500 };

describe('noise', () => {
  it('is deterministic in the seed', () => {
    const a = rng(seedOf('x'));
    const b = rng(seedOf('x'));
    for (let i = 0; i < 5; i++) expect(a()).toBe(b());
    expect(seedOf('x')).not.toBe(seedOf('y'));
  });
});

describe('drainage', () => {
  // a bowl: every interior node is a closed basin before routing
  const nx = 21;
  const ny = 21;
  const bowl = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) bowl[i + j * nx] = 100 - 50 * Math.cos(((i - 10) / 10) * Math.PI / 2) * Math.cos(((j - 10) / 10) * Math.PI / 2);
  for (const [name, route] of [['fill', fillDepressions], ['breach', breachDepressions]] as const) {
    it(`${name}: every interior node has a strictly lower receiver`, () => {
      const h = route(bowl, nx, ny);
      const rec = flowReceivers(h, nx, ny);
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = i + j * nx;
        expect(rec[k]).toBeGreaterThanOrEqual(0);
        expect(h[rec[k]]).toBeLessThan(h[k]);
      }
    });
  }
  it('fill only raises, breach only lowers', () => {
    const f = fillDepressions(bowl, nx, ny);
    const b = breachDepressions(bowl, nx, ny);
    for (let k = 0; k < bowl.length; k++) {
      expect(f[k]).toBeGreaterThanOrEqual(bowl[k]);
      expect(b[k]).toBeLessThanOrEqual(bowl[k]);
    }
  });
});

describe('terrain', () => {
  const t = makeTerrain({ seed: 'test', ...small });
  it('is the same map for the same seed', () => {
    const u = makeTerrain({ seed: 'test', ...small });
    expect(u.h).toEqual(t.h);
    expect(makeTerrain({ seed: 'other', ...small }).h).not.toEqual(t.h);
  });
  it('drains: water from every node reaches the edge downhill', () => {
    let worst = 0;
    for (let k = 0; k < t.h.length; k++) {
      let c = k;
      let steps = 0;
      while (t.rec[c] >= 0) {
        if (t.h[t.rec[c]] >= t.h[c]) worst++;
        c = t.rec[c];
        if (++steps > t.h.length) throw new Error('a drainage loop');
      }
    }
    expect(worst).toBe(0);
  });
  it('samples heights between nodes and stays in its range', () => {
    expect(t.at(t.cell, t.cell)).toBeCloseTo(t.h[1 + t.nx], 3);
    for (let i = 0; i < 100; i++) {
      const z = t.at((i * 37.1) % t.width, (i * 53.3) % t.height);
      expect(z).toBeGreaterThanOrEqual(t.min - 1e-3);
      expect(z).toBeLessThanOrEqual(t.max + 1e-3);
    }
  });
});

describe('maps', () => {
  const m = buildMap(PRESETS.hills);
  it('contours are every 10 m, index contours every 100 m, each line at its height', () => {
    for (const c of m.contours.slice(0, 40)) {
      expect(c.level % 10).toBe(0);
      expect(c.index).toBe(c.level % 100 === 0);
      for (const p of c.points.slice(0, 5)) expect(m.terrain.at(p[0], p[1])).toBeCloseTo(c.level, 0);
    }
  });
  it('wadis descend', () => {
    for (const w of m.features.wadis.filter((w) => w.points.length > 6)) {
      const first = m.terrain.at(...(w.points[0] as [number, number]));
      const last = m.terrain.at(...(w.points[w.points.length - 1] as [number, number]));
      expect(last).toBeLessThan(first);
    }
  });
  it('has what chapter 1 relies on: a trig point, villages, a road, tracks and a path', () => {
    const kinds = new Set(m.features.ways.map((w) => w.kind));
    expect(kinds).toEqual(new Set(['road', 'track', 'path']));
    expect(m.features.points.filter((p) => p.kind === 'trig')).toHaveLength(1);
    expect(m.features.villages.length).toBeGreaterThanOrEqual(2);
  });
  it('grid coordinates round-trip', () => {
    const g = m.toGrid([1234, 567]);
    expect(m.fromGrid(g.e, g.n)).toEqual([1234, 567]);
  });
});

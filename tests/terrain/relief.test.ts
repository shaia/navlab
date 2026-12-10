import { describe, expect, it } from 'vitest';
import { buildMap } from '~/terrain/map';
import { PRESETS } from '~/terrain/presets';
import { buildLandformMap } from '~/terrain/landforms';
import {
  classifySlope,
  contourCrossings,
  degToPercent,
  drainageBasins,
  lineOfSight,
  percentToDeg,
  sampleProfile,
  slopeDeg,
  slopePercent,
  traceFlow,
} from '~/terrain/relief';

describe('slope conversions', () => {
  it('computes rise/run percentage and degrees consistently', () => {
    expect(slopePercent(100, 100)).toBeCloseTo(100, 6);
    expect(slopeDeg(100, 100)).toBeCloseTo(45, 6);
    expect(slopePercent(50, 500)).toBeCloseTo(10, 6);
    expect(slopeDeg(50, 500)).toBeCloseTo(5.7106, 3);
    expect(degToPercent(percentToDeg(25))).toBeCloseTo(25, 6);
    expect(percentToDeg(degToPercent(30))).toBeCloseTo(30, 6);
  });
});

describe('synthetic landforms', () => {
  it('convex slope hides the bottom from the top; concave slope reveals it', () => {
    const convex = buildLandformMap('convex').terrain;
    const concave = buildLandformMap('concave').terrain;
    const uniform = buildLandformMap('uniform').terrain;

    const top: [number, number] = [100, 500];
    const bottom: [number, number] = [900, 500];

    expect(classifySlope(sampleProfile(convex, top, bottom))).toBe('convex');
    expect(classifySlope(sampleProfile(concave, top, bottom))).toBe('concave');
    expect(classifySlope(sampleProfile(uniform, top, bottom))).toBe('uniform');

    const losConvex = lineOfSight(convex, top, bottom);
    const losConcave = lineOfSight(concave, top, bottom);
    expect(losConvex.visible).toBe(false);
    expect(losConvex.deadSegments.length).toBeGreaterThan(0);
    expect(losConcave.visible).toBe(true);
    expect(losConcave.deadSegments.length).toBe(0);
  });

  it('depression landform marks inward closed contours as depression contours', () => {
    const dep = buildLandformMap('depression');
    const marked = dep.contours.filter((c) => c.depression);
    expect(marked.length).toBeGreaterThanOrEqual(4);
    expect(dep.terrain.at(500, 500)).toBeLessThan(dep.terrain.at(100, 500) - 50);
  });

  it('spur-wadi exhibits opposite curvature across east and west sides', () => {
    const m = buildLandformMap('spur-wadi').terrain;
    // at y = 500, x = 300 (spur) is higher than its east/west flanks; x = 700 (wadi) is lower than its flanks
    expect(m.at(300, 500)).toBeGreaterThan(m.at(150, 500) + 20);
    expect(m.at(300, 500)).toBeGreaterThan(m.at(450, 500) + 20);
    expect(m.at(700, 500)).toBeLessThan(m.at(550, 500) - 20);
    expect(m.at(700, 500)).toBeLessThan(m.at(850, 500) - 20);
  });

  it('contour crossings along a uniform slope match every 10 m level', () => {
    const m = buildLandformMap('uniform').terrain;
    const xs = contourCrossings(m, [80, 500], [920, 500], 10, 10);
    // descends monotonically from 535 m to 355 m: 530, 520, ..., 360 -> 18 crossings
    expect(xs.length).toBe(18);
    expect(xs[0].level).toBe(530);
    expect(xs[xs.length - 1].level).toBe(360);
    expect(xs.filter((c) => c.index).map((c) => c.level)).toEqual([500, 400]);
  });
});

describe('flow tracing and drainage basins on ridges', () => {
  it('traces every drop monotonically downhill to the sheet edge', () => {
    const ridges = buildMap(PRESETS.ridges).terrain;
    const trace = traceFlow(ridges, [2900, 2575]); // הר הנץ
    expect(trace.points.length).toBeGreaterThan(5);
    expect(trace.drop).toBeGreaterThan(100);
    for (let i = 1; i < trace.points.length; i++) {
      const zPrev = ridges.at(trace.points[i - 1][0], trace.points[i - 1][1]);
      const zCur = ridges.at(trace.points[i][0], trace.points[i][1]);
      expect(zCur).toBeLessThanOrEqual(zPrev + 0.05);
    }
  });

  it('extracts drainage basins and watershed divides on ridges', () => {
    const ridges = buildMap(PRESETS.ridges).terrain;
    const basins = drainageBasins(ridges);
    const total = basins.edgeShares.north + basins.edgeShares.east + basins.edgeShares.south + basins.edgeShares.west;
    expect(total).toBeCloseTo(1, 5);
    expect(basins.divides.length).toBeGreaterThan(50);
  });
});

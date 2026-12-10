import { describe, expect, it } from 'vitest';
import {
  distanceFromPaces,
  estimateGpsFix,
  gridToMagnetic,
  ISRAEL_DECLINATION_DEG,
  lensaticClicks,
  magneticDeflectionDeg,
  magneticToGrid,
  pacesForDistance,
  watchMethodEstimate,
} from '~/terrain/compass';

describe('declination conversions (Israel +5° East)', () => {
  it('subtracts declination for grid → magnetic and adds for magnetic → grid', () => {
    expect(ISRAEL_DECLINATION_DEG).toBe(5);
    expect(gridToMagnetic(90)).toBe(85);
    expect(magneticToGrid(85)).toBe(90);
    // wrap-around across north (0° / 360°)
    expect(gridToMagnetic(2)).toBe(357);
    expect(magneticToGrid(357)).toBe(2);
    expect(gridToMagnetic(0)).toBe(355);
    expect(magneticToGrid(355)).toBe(0);
  });

  it('supports west declination (negative) cleanly', () => {
    expect(gridToMagnetic(90, -10)).toBe(100);
    expect(magneticToGrid(100, -10)).toBe(90);
  });
});

describe('lensatic bezel clicks (3° per click)', () => {
  it('uses counter-clockwise clicks for azimuth < 180° and clockwise for ≥ 180°', () => {
    expect(lensaticClicks(51)).toEqual({ clicks: 17, direction: 'ccw', setDeg: 51 });
    expect(lensaticClicks(90)).toEqual({ clicks: 30, direction: 'ccw', setDeg: 90 });
    expect(lensaticClicks(300)).toEqual({ clicks: 20, direction: 'cw', setDeg: 300 });
    expect(lensaticClicks(270)).toEqual({ clicks: 30, direction: 'cw', setDeg: 270 });
    expect(lensaticClicks(0)).toEqual({ clicks: 0, direction: 'ccw', setDeg: 0 });
  });
});

describe('magnetic interference deflection', () => {
  it('is ~1° at safe distance and much larger close to the source', () => {
    expect(magneticDeflectionDeg('vehicle', 18)).toBeCloseTo(1.0, 1);
    expect(magneticDeflectionDeg('vehicle', 2)).toBeGreaterThan(45);
    expect(magneticDeflectionDeg('powerline', 55)).toBeCloseTo(1.0, 1);
    expect(magneticDeflectionDeg('powerline', 5)).toBeGreaterThan(8);
    expect(magneticDeflectionDeg('phone', 0.5)).toBeCloseTo(1.0, 1);
    expect(magneticDeflectionDeg('phone', 0.1)).toBeGreaterThan(50);
  });
});

describe('pace counting', () => {
  it('converts between double paces and ground metres with slope factor', () => {
    expect(pacesForDistance(500, 64)).toBeCloseTo(320, 6);
    expect(pacesForDistance(500, 64, 1.15)).toBeCloseTo(368, 6);
    expect(distanceFromPaces(368, 64, 1.15)).toBeCloseTo(500, 6);
  });
});

describe('watch method and GPS fix', () => {
  it('watch method finds approximate south (~10–25° error at Israel latitude 32° N)', () => {
    const w = watchMethodEstimate(9, false);
    expect(Math.abs(w.errorDeg)).toBeLessThan(25);
    const s = watchMethodEstimate(15, true);
    expect(Math.abs(s.errorDeg)).toBeLessThan(25);
    // Near solar noon, error is tiny
    const noon = watchMethodEstimate(12, false);
    expect(Math.abs(noon.errorDeg)).toBeLessThan(12);
  });

  it('GPS requires at least 4 satellites and degrades in canyons', () => {
    expect(estimateGpsFix(3, 'open').hasFix).toBe(false);
    const open = estimateGpsFix(8, 'open');
    const canyon = estimateGpsFix(5, 'canyon');
    expect(open.hasFix).toBe(true);
    expect(open.errorMetres).toBeLessThanOrEqual(5);
    expect(canyon.errorMetres).toBeGreaterThan(open.errorMetres * 4);
  });
});

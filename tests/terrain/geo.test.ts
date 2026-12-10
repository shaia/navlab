import { describe, expect, it } from 'vitest';
import { angleDiff, azimuth, backAzimuth, compassPointHe, degToMils, groundMetres, mapCm, milsToDeg, pathLength, travel } from '~/terrain/geo';

describe('azimuths', () => {
  it('measures clockwise from grid north', () => {
    expect(azimuth([0, 0], [0, 100])).toBeCloseTo(0);
    expect(azimuth([0, 0], [100, 0])).toBeCloseTo(90);
    expect(azimuth([0, 0], [0, -100])).toBeCloseTo(180);
    expect(azimuth([0, 0], [-100, 0])).toBeCloseTo(270);
    expect(azimuth([0, 0], [100, 100])).toBeCloseTo(45);
  });
  it('the back azimuth is the azimuth from the other end', () => {
    for (const [a, b] of [[[0, 0], [37, -81]], [[5, 5], [-200, 40]]] as const) {
      expect(backAzimuth(azimuth(a, b))).toBeCloseTo(azimuth(b, a));
    }
    expect(backAzimuth(300)).toBe(120);
    expect(backAzimuth(10)).toBe(190);
  });
  it('travel inverts azimuth and distance', () => {
    const p = travel([100, 200], 237, 1500);
    expect(azimuth([100, 200], p)).toBeCloseTo(237);
    expect(Math.hypot(p[0] - 100, p[1] - 200)).toBeCloseTo(1500);
  });
  it('angles are compared on the circle', () => {
    expect(angleDiff(359, 1)).toBeCloseTo(2);
    expect(angleDiff(90, 270)).toBeCloseTo(180);
  });
  it('6400 mils to the circle', () => {
    expect(degToMils(360)).toBe(6400);
    expect(degToMils(90)).toBe(1600);
    expect(milsToDeg(3200)).toBe(180);
  });
  it('names the eight compass points', () => {
    expect(compassPointHe(0)).toBe('צפון');
    expect(compassPointHe(135)).toBe('דרום-מזרח');
    expect(compassPointHe(350)).toBe('צפון');
  });
});

describe('scale', () => {
  it('2 cm on a 1:50,000 map is a kilometre', () => {
    expect(groundMetres(2, 50_000)).toBe(1000);
    expect(mapCm(1000, 50_000)).toBe(2);
    expect(mapCm(1000, 25_000)).toBe(4);
  });
  it('measures a polyline', () => {
    expect(pathLength([[0, 0], [300, 0], [300, 400]])).toBe(700);
  });
});

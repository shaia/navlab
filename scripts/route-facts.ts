/**
 * Leg and route facts on a generated map, for writing chapter 5 (route planning): per leg the grid and magnetic
 * azimuth, straight and walked distance, climb and descent counted from contours, net height difference, Naismith
 * time, steepest slope, the features crossed (checkpoints), the longest stretch without one, and the catching
 * feature past the end; and from each waypoint the nearest road, way, village and spring.
 *
 *   npx tsx scripts/route-facts.ts hills village-1 1800 1400 trig        # waypoints: landmark ids or x y pairs
 *   npx tsx scripts/route-facts.ts hills village-1 @path-1 trig          # @way: the next leg follows that way
 *   npx tsx scripts/route-facts.ts hills village-1 trig --aim road-2 8 right
 *                                                                        # aim off 8° right of the last point,
 *                                                                        # which lies on road-2
 *   npx tsx scripts/route-facts.ts hills --factor 1.5 village-1 trig     # Naismith × 1.5 (night, load …)
 *
 * Every azimuth, distance, climb, time and checkpoint a lesson, question or workbook problem of chapter 5 states
 * comes from here (or from src/terrain/route.ts in a test), never from eyeballing.
 */

import { buildMap } from '../src/terrain/map.ts';
import { PRESETS, isPreset } from '../src/terrain/presets.ts';
import { landmarkById } from '../src/terrain/orientation.ts';
import { formatGridRef } from '../src/terrain/gridref.ts';
import { aimOff, catchingFeature, clock, LINEAR_HE, refugeFrom, routeFacts, type RoutePlan } from '../src/terrain/route.ts';
import type { Pt } from '../src/terrain/geo.ts';

const args = process.argv.slice(2);
const name = args.shift() ?? 'hills';
if (!isPreset(name)) {
  console.error(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(', ')}`);
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

let factor = 1;
let aim: { way: string; deg: number; side: 'left' | 'right' } | null = null;
const points: Pt[] = [];
const labels: string[] = [];
const follow: (string | null)[] = [];
let pendingFollow: string | null = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--factor') factor = Number(args[++i]);
  else if (a === '--aim') aim = { way: args[++i], deg: Number(args[++i]), side: args[++i] as 'left' | 'right' };
  else if (a.startsWith('@')) pendingFollow = a.slice(1);
  else if (/^-?\d/.test(a)) {
    points.push([Number(a), Number(args[++i])]);
    labels.push(`(${points[points.length - 1].join(', ')})`);
    if (points.length > 1) follow.push(pendingFollow);
    pendingFollow = null;
  } else {
    const l = landmarkById(m, a);
    if (!l) {
      console.error(`unknown landmark ${a}`);
      process.exit(1);
    }
    points.push(l.at);
    labels.push(`${l.id} "${l.label}"`);
    if (points.length > 1) follow.push(pendingFollow);
    pendingFollow = null;
  }
}

const ref = (p: Pt) => formatGridRef(m.toGrid(p), 4);
console.log(`# ${name}: Naismith 5 km/h + 10 min / 100 m climb${factor !== 1 ? `, × ${factor}` : ''}; magnetic = grid − 5°`);
const route: RoutePlan = { points, follow };
const rf = routeFacts(m, route, factor);
points.forEach((p, i) => {
  const r = refugeFrom(m, p);
  console.log(`\n${i === 0 ? 'START' : `P${i}`} ${labels[i]} at (${Math.round(p[0])}, ${Math.round(p[1])}) ref ${ref(p)} h ${r1(m.terrain.at(p[0], p[1]))}`);
  console.log(
    `  nearest: road ${r.road ? `${r.road.id} ${Math.round(r.road.d)} m` : '—'} · way ${r.anyWay ? `${r.anyWay.id} ${Math.round(r.anyWay.d)} m` : '—'} · village ${r.village ? `${r.village.name} ${Math.round(r.village.d)} m` : '—'} · spring ${r.spring ? `${r.spring.label} ${Math.round(r.spring.d)} m` : '—'}`,
  );
  const l = rf.legs[i];
  if (!l) return;
  console.log(
    `  LEG ${i + 1}${l.follow ? ` along ${l.follow}` : ''}${l.offWay ? ' (OFF WAY: walked straight)' : ''}: grid ${r1(l.gridAz)}° mag ${r1(l.magAz)}° · air ${Math.round(l.air)} m · walked ${Math.round(l.length)} m`,
  );
  console.log(
    `    h ${r1(l.zFrom)} → ${r1(l.zTo)} (net ${r1(l.net)}) · contours up ${l.contoursUp} down ${l.contoursDown} → climb ${l.climb} m, descent ${l.descent} m (profile ${r1(l.climbExact)} / ${r1(l.descentExact)}) · steepest ${r1(l.steepestDeg)}°`,
  );
  console.log(`    time ${r1(l.minutes)} min (flat part ${r1((l.length / 5000) * 60 * factor)}) · longest stretch without a checkpoint ${Math.round(l.longestBlind)} m · wood ${Math.round(l.wood * 100)}% orchard ${Math.round(l.orchard * 100)}%`);
  for (const c of l.crossings) {
    console.log(`    × ${c.feature} (${LINEAR_HE[c.kind]}${c.order ? ` order ${c.order}` : ''}) at ${Math.round(c.d)} m, angle ${Math.round(c.angle)}°, ref ${ref(c.at)}`);
  }
  if (!l.follow) {
    const cf = catchingFeature(m, l.from, l.to, 800);
    console.log(`    catching feature: ${cf ? `${cf.feature} (${LINEAR_HE[cf.kind]}) ${Math.round(cf.past)} m past the end, angle ${Math.round(cf.angle)}°` : 'none within 800 m'}`);
  }
});
console.log(`\nTOTAL ${rf.legs.length} legs · ${Math.round(rf.length)} m · climb ${rf.climb} m · descent ${rf.descent} m · ${r1(rf.minutes)} min (${clock(rf.minutes)} h:mm)`);

if (aim && points.length >= 2) {
  const from = points[points.length - 2];
  const target = points[points.length - 1];
  const a = aimOff(m, from, target, aim.way, aim.deg, aim.side);
  console.log(`\nAIM-OFF ${aim.deg}° ${aim.side} toward ${aim.way}:`);
  if (!a) console.log('  the aimed line does not meet the feature');
  else
    console.log(
      `  walk grid ${r1(a.gridAz)}° mag ${r1(a.magAz)}° for ${Math.round(a.walk)} m, meet ${aim.way} at ref ${ref(a.hit)}, then ${Math.round(a.along)} m along it, first step grid ${r1(a.turnAz)}°`,
    );
}

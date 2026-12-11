/**
 * Facts for chapter 9 (the military module): mils, the fictional training areas, route conflicts and the points
 * table, and the IDF cut-off times. Every number a chapter 9 lesson, question or workbook problem states comes from
 * here (or from src/terrain/military.ts in a test), never from eyeballing.
 *
 *   npx tsx scripts/military-facts.ts mils                     # conversions, back azimuth, mil width exact vs rule, correction
 *   npx tsx scripts/military-facts.ts mils 1600 --dist 2500    # one azimuth (mils) and one distance (metres)
 *   npx tsx scripts/military-facts.ts areas desert             # each area, its outline, what bounds it, its targets
 *   npx tsx scripts/military-facts.ts route desert ruin-1 village-1
 *   npx tsx scripts/military-facts.ts route desert ruin-1 947 1470 @road-1 village-1 --start 20:00 --controls 2 --factor 1.25 --breaks 10
 *                                                              # waypoints: landmark ids or x y pairs; @way: the next leg follows it
 *   npx tsx scripts/military-facts.ts cutoff --length 12000 --night --heavy --start 20:00 --breaks 30 --extra 15
 *   npx tsx scripts/military-facts.ts safety --lengths 9000,11500,10200 --night --start 21:00 --breaks 40
 *
 * The IDF paces here are for the cut-off time and water only; leg times in the route table are Naismith.
 */

import { buildMap } from '../src/terrain/map.ts';
import { PRESETS, isPreset } from '../src/terrain/presets.ts';
import { landmarkById } from '../src/terrain/orientation.ts';
import { degToMils, milsToDeg, type Pt } from '../src/terrain/geo.ts';
import { routeFacts, type RoutePlan } from '../src/terrain/route.ts';
import {
  DECLINATION_MILS,
  IDF_PACE_KMH,
  MIL_EXACT_M_PER_KM,
  TARGET_BUFFER_M,
  backMils,
  boundarySupport,
  correctionMils,
  cutoff,
  describeConflicts,
  gridToMagneticMils,
  magneticToGridMils,
  milRule,
  milWidth,
  pointTable,
  roundMils,
  routeConflicts,
  safetyCutoff,
  trainingAreas,
} from '../src/terrain/military.ts';

const args = process.argv.slice(2);
const cmd = args.shift() ?? '';
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const r2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

function flag(name: string): string | null {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1] ?? '';
  args.splice(i, 2);
  return v;
}
function bool(name: string): boolean {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
}
const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

function mapOf(name: string | undefined) {
  if (!name || !isPreset(name)) return fail(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(', ')}`);
  return buildMap(PRESETS[name]);
}

if (cmd === 'mils') {
  const dist = Number(flag('--dist') ?? 0);
  const given = args.length ? args.map(Number) : [0, 400, 800, 1600, 3200, 4800];
  console.log(`# 6400 mils to the circle; 1° = ${r2(degToMils(1))} mils; declination 5° east = ${r1(DECLINATION_MILS)} mils (read: ${roundMils(DECLINATION_MILS)})`);
  console.log(`# exact width of 1 mil at 1 km: ${MIL_EXACT_M_PER_KM.toFixed(5)} m; the rule says 1 m (${r1(((1 - MIL_EXACT_M_PER_KM) / MIL_EXACT_M_PER_KM) * 100)} % high)`);
  console.log('\nazimuth: mils → degrees · back azimuth · magnetic (grid − δ) · grid from that magnetic');
  for (const g of given) {
    console.log(`  ${g} → ${r2(milsToDeg(g))}° · back ${backMils(g)} · magnetic ${r1(gridToMagneticMils(g))} (read ${roundMils(gridToMagneticMils(g))}) · back to grid ${r1(magneticToGridMils(gridToMagneticMils(g)))}`);
  }
  console.log('\nwidth subtended by n mils at d metres: exact vs rule');
  for (const d of dist ? [dist] : [1000, 2000, 5000]) {
    for (const n of [1, 10, 50]) console.log(`  ${n} mil at ${d} m: exact ${r2(milWidth(n, d))} m · rule ${r2(milRule(n, d))} m`);
  }
  console.log('\ncorrection: lateral m off the line, remaining m → mils exact · rule');
  for (const [lat, rem] of [[60, 1500], [100, 500], [30, 1000]]) {
    const c = correctionMils(lat, rem);
    console.log(`  ${lat} m off, ${rem} m to go: exact ${r1(c.exact)} · rule ${c.rule}`);
  }
} else if (cmd === 'areas') {
  const m = mapOf(args[0]);
  const areas = trainingAreas(m);
  if (!areas.length) console.log(`no training areas on ${args[0]}`);
  console.log(`# ${args[0]}: target buffer ${TARGET_BUFFER_M} m; y up = north; coordinates are metres from the SW corner`);
  for (const a of areas) {
    const sup = boundarySupport(m, a);
    console.log(`\n${a.id} ${a.nameHe} (${a.kind})`);
    console.log(`  outline: ${a.polygon.map((p) => `(${p[0]},${p[1]})`).join(' ')}`);
    console.log(`  bounded by roads / tracks / wadis: ${Math.round(sup.share * 100)} % of the outline: ${sup.features.map((f) => `${f.id} ${Math.round(f.metres)} m`).join(', ') || '—'}`);
    for (const t of a.targets ?? []) console.log(`  target area: ${t.map((p) => `(${p[0]},${p[1]})`).join(' ')}`);
  }
} else if (cmd === 'route') {
  const start = flag('--start') ?? '08:00';
  const factor = Number(flag('--factor') ?? 1);
  const controls = (flag('--controls') ?? '').split(',').filter(Boolean).map(Number);
  const breaks = Number(flag('--breaks') ?? 0);
  const name = args.shift();
  const m = mapOf(name);
  const points: Pt[] = [];
  const follow: (string | null)[] = [];
  let pending: string | null = null;
  const add = (p: Pt) => {
    points.push(p);
    if (points.length > 1) follow.push(pending);
    pending = null;
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('@')) pending = a.slice(1);
    else if (/^-?\d/.test(a)) add([Number(a), Number(args[++i])]);
    else {
      const l = landmarkById(m, a);
      if (!l) fail(`unknown landmark ${a}`);
      else add(l.at);
    }
  }
  const plan: RoutePlan = { points, follow };
  const areas = trainingAreas(m);
  const c = routeConflicts(m, plan, areas);
  const rf = routeFacts(m, plan, factor);
  console.log(`# ${name}: ${points.length} points, ${rf.legs.length} legs, ${Math.round(rf.length)} m, climb ${rf.climb} m, Naismith × ${factor} = ${r1(rf.minutes)} min`);
  console.log(`\nPOINTS TABLE (start ${start}, controls ${controls.join(',') || '—'}, halt ${breaks} min at each control)`);
  for (const r of pointTable(m, plan, { start, factor, controls, breaksMin: breaks })) {
    console.log(
      `  ${r.n}${r.control ? ' [control]' : ''} ${r.label} · ${r.ref}` +
        (r.magAz === undefined ? '' : ` · mag ${r1(r.magAz)}° = ${Math.round(r.magMils!)} mils (read ${roundMils(r.magMils!)}) · leg ${Math.round(r.legM!)} m`) +
        ` · from start ${Math.round(r.cumM)} m · ETA +${Math.round(r.etaMin)} min = ${r.eta}`,
    );
  }
  console.log(`\nCONFLICTS (${areas.length} areas on this sheet): ${c.clear ? 'CLEAR' : 'NOT CLEAR'}`);
  for (const l of c.legs) {
    for (const s of l.spans) console.log(`  leg ${l.leg}: inside ${s.areaId} from ${r1(s.from)} to ${r1(s.to)} m${s.startsInside ? ' (starts inside)' : ''}${s.endsInside ? ' (ends inside)' : ''}`);
    for (const a of l.approaches) console.log(`  leg ${l.leg}: closest to targets of ${a.areaId}: ${r1(a.d)} m at ${r1(a.s)} m along${a.under ? ' (UNDER the buffer)' : ''}`);
  }
  for (const p of c.points) {
    if (p.inside.length) console.log(`  point ${p.index + 1}: inside ${p.inside.join(', ')}`);
    if (p.nearest) console.log(`  point ${p.index + 1}: ${r1(p.nearest.d)} m from the targets of ${p.nearest.areaId}${p.underBuffer ? ' (UNDER the buffer)' : ''}`);
  }
  console.log('\nHEBREW LINES');
  for (const l of describeConflicts(c, areas)) console.log(`  ${l.text}`);
} else if (cmd === 'cutoff') {
  const lengthM = Number(flag('--length') ?? NaN);
  const night = bool('--night');
  const heavy = bool('--heavy');
  const start = flag('--start') ?? '';
  const breaksMin = Number(flag('--breaks') ?? 0);
  const extraMin = Number(flag('--extra') ?? 0);
  if (!Number.isFinite(lengthM) || !start) fail('usage: cutoff --length M [--night] [--heavy] --start HH:MM [--breaks N] [--extra N]');
  const c = cutoff({ lengthM, night, heavy, start, breaksMin, extraMin });
  console.log(`# IDF paces (cut-off and water only): ${JSON.stringify(IDF_PACE_KMH)}`);
  console.log(`${lengthM} m, ${night ? 'night' : 'day'}, ${heavy ? '> 40 %' : '≤ 40 %'} of body weight: pace ${c.paceKmh} km/h → walking ${r1(c.walkMin)} min + breaks ${breaksMin} + extra ${extraMin} = ${r1(c.totalMin)} min`);
  console.log(`start ${start} → cut-off (שעת גג) ${c.cutoff}`);
} else if (cmd === 'safety') {
  const lengths = (flag('--lengths') ?? '').split(',').filter(Boolean).map(Number);
  const night = bool('--night');
  const heavy = bool('--heavy');
  const start = flag('--start') ?? '';
  const breaksMin = Number(flag('--breaks') ?? 0);
  const extraMin = Number(flag('--extra') ?? 0);
  if (!lengths.length || !start) fail('usage: safety --lengths M,M,… [--night] [--heavy] --start HH:MM [--breaks N] [--extra N]');
  const s = safetyCutoff(lengths.map((lengthM) => ({ lengthM })), { night, heavy, start, breaksMin, extraMin });
  console.log(`routes ${lengths.join(', ')} m; the longest is ${s.longestM} m`);
  console.log(`cut-off of the longest ${s.cutoff} · safety cut-off (שעת גג בטיחותית, + 60 min) ${s.safety}`);
} else {
  fail('commands: mils [azimuth…] [--dist M] | areas <preset> | route <preset> <points…> [--start HH:MM --controls n,n --factor f --breaks N] | cutoff … | safety …');
}

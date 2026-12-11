/**
 * Facts for chapter 10 (the civilian module), part A: the fictional marked trails and nature reserves of each
 * generated map, and the check of a route against them. Every number a chapter 10 lesson, question or workbook
 * problem states about trails comes from here (or from src/terrain/trails.ts in a test), never from eyeballing.
 *
 *   npx tsx scripts/trails-facts.ts trails hills                 # each trail: colour, number, length, climb, segments, ends; the reserve and what is inside
 *   npx tsx scripts/trails-facts.ts check hills village-1 @trail-1 trig
 *   npx tsx scripts/trails-facts.ts check hills village-2 @track-1 village-1 @trail-1 trig --factor 1.2
 *                                                                # waypoints: landmark ids or x y pairs; @id: the next leg follows that way or trail
 */

import { buildMap } from '../src/terrain/map.ts';
import { PRESETS, isPreset } from '../src/terrain/presets.ts';
import { landmarkById } from '../src/terrain/orientation.ts';
import type { Pt } from '../src/terrain/geo.ts';
import type { RoutePlan } from '../src/terrain/route.ts';
import { pointInPolygon } from '../src/terrain/military.ts';
import { legFactsWithTrails, markedTrails, natureReserves, routeTrailCheck, describeTrailCheck, sameColourMeetings, trailFullName, trailRefs, ON_TRAIL_M, ON_WAY_M, SAMPLE_M, trailRouteOk } from '../src/terrain/trails.ts';

const args = process.argv.slice(2);
const cmd = args.shift() ?? '';
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

function flag(name: string): string | null {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1] ?? '';
  args.splice(i, 2);
  return v;
}
const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};
function mapOf(name: string | undefined) {
  if (!name || !isPreset(name)) return fail(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(', ')}`);
  return buildMap(PRESETS[name]);
}

if (cmd === 'trails') {
  const m = mapOf(args[0]);
  const trails = markedTrails(m);
  const reserves = natureReserves(m);
  if (!trails.length) console.log(`no marked trails on ${args[0]}`);
  console.log(`# ${args[0]}: on a trail = within ${ON_TRAIL_M} m of it; y up = north; coordinates are metres from the SW corner`);
  for (const t of trails) {
    const refs = trailRefs(m, t);
    console.log(`\n${t.id} ${trailFullName(t)} · ${t.colour} · number ${t.number} · ${Math.round(t.length)} m · ${t.points.length} points`);
    console.log(`  from (${t.points[0].map(Math.round)}) ${refs.start} to (${t.points[t.points.length - 1].map(Math.round)}) ${refs.end}`);
    for (const s of t.segments) console.log(`  ${Math.round(s.from)}–${Math.round(s.to)} m: ${s.on ? `along ${s.on}` : 'new footpath'}`);
    const f = legFactsWithTrails(m, { from: t.points[0], to: t.points[t.points.length - 1], follow: t.id }, 1);
    console.log(`  walked end to end: ${Math.round(f.length)} m, climb ${f.climb} m, Naismith ${r1(f.minutes)} min`);
    for (const r of reserves) {
      const inside = t.points.filter((p) => pointInPolygon(r.polygon, p)).length;
      if (inside) console.log(`  ${Math.round((100 * inside) / t.points.length)} % of its points lie in ${r.nameHe}`);
    }
  }
  for (const r of reserves) {
    console.log(`\n${r.id} ${r.nameHe}: ${r.polygon.map((p) => `(${p[0]},${p[1]})`).join(' ')}`);
    const lm = ['village-1', 'village-2', 'trig', 'peak-1', 'antenna', 'spring-1', 'spring-2', 'ruin-1', 'building-1'].map((id) => landmarkById(m, id)).filter(Boolean);
    console.log(`  landmarks inside: ${lm.filter((l) => pointInPolygon(r.polygon, l!.at)).map((l) => l!.id).join(', ') || '—'}`);
    console.log(`  ways: ${m.features.ways.map((w) => `${w.id} ${w.points.filter((p) => pointInPolygon(r.polygon, p)).length}/${w.points.length} points inside`).join(' · ')}`);
  }
  const meet = sameColourMeetings(m);
  console.log(`\nsame-colour meetings: ${meet.length ? meet.map((x) => `${x.a}/${x.b} ${r1(x.gap)} m`).join(', ') : 'none'}`);
} else if (cmd === 'check') {
  const factor = Number(flag('--factor') ?? 1);
  const minPct = Number(flag('--min') ?? 80);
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
  const c = routeTrailCheck(m, plan, factor);
  console.log(`# ${name}: ${points.length} points, ${c.legs.length} legs, ${Math.round(c.length)} m, climb ${c.climb} m, Naismith × ${factor} = ${r1(c.minutes)} min (interval ${SAMPLE_M} m, on a trail ≤ ${ON_TRAIL_M} m, on a way ≤ ${ON_WAY_M} m)`);
  for (const l of c.legs) {
    console.log(`\nleg ${l.leg}${l.follow ? ` along ${l.follow}` : ''}${l.offWay ? ' (OFF the way: walked straight)' : ''}: ${Math.round(l.length)} m, climb ${l.climb} m, ${r1(l.minutes)} min`);
    console.log(`  on marked trail ${Math.round(l.trailM)} m (${Math.round(l.trailShare * 100)} %) · on unmarked way ${Math.round(l.wayM)} m · cross-country ${Math.round(l.openM)} m · forbidden ${Math.round(l.forbiddenM)} m`);
    for (const s of l.stretches) console.log(`    ${Math.round(s.from)}–${Math.round(s.to)} m ${s.kind}${s.id ? ` ${s.id}` : ''}${s.reserve ? ` [in ${s.reserve}]` : ''}${s.forbidden ? ' FORBIDDEN' : ''}`);
  }
  console.log(`\nTOTAL: trail ${Math.round(c.trailM)} m (${Math.round(c.trailShare * 100)} %) · way ${Math.round(c.wayM)} m · open ${Math.round(c.openM)} m · forbidden ${Math.round(c.forbiddenM)} m · allowed ${c.allowed} · task (≥ ${minPct} % and allowed) ${trailRouteOk(c, minPct)}`);
  console.log('HEBREW LINES');
  for (const l of describeTrailCheck(m, c)) console.log(`  ${l.text}`);
} else {
  fail('commands: trails <preset> | check <preset> <points…> [@way|@trail-id] [--factor f --min pct]');
}

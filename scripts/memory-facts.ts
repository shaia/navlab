/**
 * Leg stories, narratives and recall questions of a route on a generated map, for writing chapter 6 (memorising a
 * route): per leg what a navigator carries in the head (labels, azimuths, length, double paces, Naismith minutes, the
 * turn at the start, trends, checkpoints, landmarks beside the leg, the catching feature), the Hebrew narrative
 * (storyText), the recall questions with their answers for a seed, the review plan and the briefing script.
 *
 *   npx tsx scripts/memory-facts.ts hills village-1 @path-1 trig             # waypoints: landmark ids or x y pairs
 *   npx tsx scripts/memory-facts.ts hills village-1 peak-9 spring-1 trig --seed 7
 *   npx tsx scripts/memory-facts.ts hills --paces 70 --factor 1.5 village-1 trig
 *   npx tsx scripts/memory-facts.ts hills --nav 10 village-1 trig            # review plan for a navigation in 10 days
 *   npx tsx scripts/memory-facts.ts hills --kinds turn,time village-1 peak-9 trig
 *
 * Same point syntax as scripts/route-facts.ts (@way: the next leg follows that way). Every number a lesson, question or
 * workbook problem of chapter 6 quotes about a route comes from here (or from src/terrain/memory.ts in a test).
 */

import { buildMap } from '../src/terrain/map.ts';
import { PRESETS, isPreset } from '../src/terrain/presets.ts';
import { landmarkById } from '../src/terrain/orientation.ts';
import type { Pt } from '../src/terrain/geo.ts';
import type { RoutePlan } from '../src/terrain/route.ts';
import {
  BRIEFING_GROUP_HE,
  RECALL_KINDS,
  SLOPE_CLASS_HE,
  SIDE_HE,
  TREND_HE,
  briefingScript,
  legStory,
  recallQuestions,
  reviewPlan,
  storyText,
  type RecallKind,
} from '../src/terrain/memory.ts';

const args = process.argv.slice(2);
const name = args.shift() ?? 'hills';
if (!isPreset(name)) {
  console.error(`unknown preset ${name}; presets: ${Object.keys(PRESETS).join(', ')}`);
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

let factor = 1;
let paces = 65;
let seed: number | string = 1;
let nav = 0;
let kinds: RecallKind[] | undefined;
const points: Pt[] = [];
const follow: (string | null)[] = [];
let pendingFollow: string | null = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--factor') factor = Number(args[++i]);
  else if (a === '--paces') paces = Number(args[++i]);
  else if (a === '--seed') seed = args[++i];
  else if (a === '--nav') nav = Number(args[++i]);
  else if (a === '--kinds') kinds = args[++i].split(',') as RecallKind[];
  else if (a.startsWith('@')) pendingFollow = a.slice(1);
  else if (/^-?\d/.test(a)) {
    points.push([Number(a), Number(args[++i])]);
    if (points.length > 1) follow.push(pendingFollow);
    pendingFollow = null;
  } else {
    const l = landmarkById(m, a);
    if (!l) {
      console.error(`unknown landmark ${a}`);
      process.exit(1);
    }
    points.push(l.at);
    if (points.length > 1) follow.push(pendingFollow);
    pendingFollow = null;
  }
}
if (kinds?.some((k) => !RECALL_KINDS.includes(k))) {
  console.error(`unknown kind; kinds: ${RECALL_KINDS.join(', ')}`);
  process.exit(1);
}
if (points.length < 2) {
  console.error('need at least two waypoints');
  process.exit(1);
}

const route: RoutePlan = { points, follow };
console.log(`# ${name}: ${paces} double paces / 100 m, Naismith × ${factor}, magnetic = grid − 5°, seed ${seed}`);
for (let i = 0; i < points.length - 1; i++) {
  const s = legStory(m, route, i, { pacesPer100m: paces, factor });
  console.log(`\nLEG ${i + 1}: ${s.fromLabel} (${s.fromRef}) → ${s.toLabel} (${s.toRef})${s.follow ? ` along ${s.follow} (${s.followHe})` : ''}`);
  console.log(
    `  grid ${r1(s.gridAz)}° mag ${r1(s.magAz)}° (${s.dirHe}) · walked ${Math.round(s.length)} m (air ${Math.round(s.air)}) · paces ${r1(s.paces)} · ${r1(s.minutes)} min · climb ${s.climb} descent ${s.descent}`,
  );
  console.log(`  turn at start: ${s.turn ? `${s.turn.dir} ${r1(s.turn.deg)}° (signed ${r1(s.turn.signed)})${s.turn.sharp ? ' SHARP' : ''}` : '— (first leg)'}`);
  for (const t of s.trends) {
    console.log(
      `  trend ${TREND_HE[t.type]}${t.slopeClass ? ` ${SLOPE_CLASS_HE[t.slopeClass]}` : ''} ${t.dirHe}: ${Math.round(t.from)}–${Math.round(t.to)} m along (air ${Math.round(t.air)} m), h ${r1(t.zFrom)} → ${r1(t.zTo)}, slope ${r1(t.slope * 100)} %`,
    );
  }
  for (const c of s.checkpoints) {
    console.log(`  checkpoint ${c.feature} (${c.nameHe}${c.order ? ` order ${c.order}` : ''}) at ${Math.round(c.d)} m, angle ${Math.round(c.angle)}°${c.weak ? ' WEAK' : ''}, ref ${c.ref}`);
  }
  for (const b of s.beside) console.log(`  beside ${b.id} "${b.label}" ${SIDE_HE[b.side]} ${Math.round(b.offset)} m, abeam at ${Math.round(b.along)} m`);
  console.log(`  catching: ${s.catching ? `${s.catching.feature} (${s.catching.nameHe}) ${Math.round(s.catching.past)} m past the end, angle ${Math.round(s.catching.angle)}°` : s.follow ? '— (way leg)' : 'none within 600 m'}`);
  console.log(`  TEXT: ${storyText(s)}`);
}

console.log(`\nRECALL QUESTIONS (seed ${seed})`);
for (const q of recallQuestions(m, route, { seed, kinds, pacesPer100m: paces, factor })) {
  console.log(`  ${q.id} [${q.input}${q.tolerance !== undefined ? ` ±${r1(q.tolerance)}` : ''}] ${q.promptHe}`);
  if (q.choices) console.log(`      choices: ${q.choices.map((c) => c.label).join(' | ')}`);
  console.log(`      answer: ${q.answerHe}`);
}

if (nav > 0) console.log(`\nREVIEW PLAN study day 0, navigation day ${nav}: days ${reviewPlan(0, nav).join(', ')}`);

console.log('\nBRIEFING SCRIPT');
for (const b of briefingScript(m, route, {})) {
  console.log(`  [${BRIEFING_GROUP_HE[b.group]}] ${b.labelHe}`);
  for (const l of b.lines) console.log(`      ${l}`);
}

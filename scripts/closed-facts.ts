/**
 * Closed-map facts on a generated map, for writing chapter 8 (navigating with the map closed): what the reader remembers of a
 * leg, the self-check on its channels, the verdict of an opening of the map, a pair that checks each other, and the debrief
 * of a whole route with its diagnosis. Every number a lesson, question or workbook problem of chapter 8 quotes comes from
 * here (or from src/terrain/closed.ts in a test), never from guessing. Lessons say "in the simulation": the behaviour is a
 * COURSE MODEL (constants at the top of src/terrain/closed.ts and src/terrain/walk.ts).
 *
 *   npx tsx scripts/closed-facts.ts hills2 memory building-1 village-1 --correct                  # azimuth, paces, minutes, trends, events
 *   npx tsx scripts/closed-facts.ts hills2 check building-1 village-1 --memaz -5                  # self-check per channel
 *   npx tsx scripts/closed-facts.ts hills2 check building-1 village-1 --bias 5 --many 20          # share of walks per first channel, median noticeAt
 *   npx tsx scripts/closed-facts.ts hills2 check building-1 village-1 --slip 500,-65              # a lost bead at 500 m (true distance)
 *   npx tsx scripts/closed-facts.ts hills2 open building-1 village-1 --memaz -5 --opened 920 --stopped 890
 *   npx tsx scripts/closed-facts.ts hills2 pair building-1 village-1 --bias 5 --pbias 0 --ptrue 70 --pslip 500,-65
 *   npx tsx scripts/closed-facts.ts hills2 exercise village-1 building-1 peak-3 peak-4 --script "bias 6;slip 400,-65;-"
 *
 * A point is a landmark id (village-1, trig, peak-9 …) or an x y pair (metres from the sheet's SW corner).
 * Options: --method glance|marks (default marks) --seed N (default 1) --bias DEG (the compass error) --memaz DEG (the
 * reader's memory slip of the azimuth) --mempaces N (and of the paces) --slip AT,PACES (a count slip at a true distance)
 * --night --visibility M --pp N (double paces per 100 m, default 65) --correct (the pace is corrected for the terrain)
 * --many N (check, pair: statistics over seeds 1..N) --kinds crossing,landmark,crest,dip (events checked)
 * --opened M --stopped M (open: estimated distances) ; pair: --pbias DEG --ppp N (the partner's calibration)
 * --ptrue N (the partner's true pace) --pslip AT,PACES ; exercise: --script "<leg>;<leg>…" with each leg "-" or
 * "bias D", "slip AT,PACES", "memaz D" joined by "+" (e.g. "bias 6+slip 400,-65").
 */

import { buildMap } from "../src/terrain/map.ts";
import { PRESETS, isPreset } from "../src/terrain/presets.ts";
import { landmarkById } from "../src/terrain/orientation.ts";
import { formatGridRef } from "../src/terrain/gridref.ts";
import type { Pt } from "../src/terrain/geo.ts";
import type { RoutePlan } from "../src/terrain/route.ts";
import { debrief, type EventKind, type WalkOpts } from "../src/terrain/walk.ts";
import {
  SOURCE_HE,
  diagnose,
  legMemory,
  openingVerdict,
  pairCheck,
  selfCheck,
  walkClosedRoute,
  walkRemembered,
  type LegScript,
  type Mismatch,
  type Partner,
} from "../src/terrain/closed.ts";

const args = process.argv.slice(2);
const name = args.shift() ?? "hills2";
if (!isPreset(name)) {
  console.error(
    `unknown preset ${name}; presets: ${Object.keys(PRESETS).join(", ")}`,
  );
  process.exit(1);
}
const m = buildMap(PRESETS[name]);
const cmd = args.shift() ?? "";

const opts: WalkOpts = { method: "marks", seed: 1 };
let many = 0;
let kinds: EventKind[] | undefined;
let memaz = 0;
let mempaces = 0;
let slip: { atS: number; paces: number } | undefined;
let opened: number | undefined;
let stopped: number | null = null;
let script = "";
const partner: Partner = {};
const pair = (s: string) => {
  const [a, b] = s.split(",").map(Number);
  return { atS: a, paces: b };
};
const rest: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--method") opts.method = args[++i] as "glance" | "marks";
  else if (a === "--seed") opts.seed = Number(args[++i]);
  else if (a === "--bias") opts.biasDeg = Number(args[++i]);
  else if (a === "--night") opts.night = true;
  else if (a === "--visibility") opts.visibility = Number(args[++i]);
  else if (a === "--pp") opts.pacesPer100m = Number(args[++i]);
  else if (a === "--correct") opts.correctPace = true;
  else if (a === "--many") many = Number(args[++i]);
  else if (a === "--kinds") kinds = args[++i].split(",") as EventKind[];
  else if (a === "--memaz") memaz = Number(args[++i]);
  else if (a === "--mempaces") mempaces = Number(args[++i]);
  else if (a === "--slip") slip = pair(args[++i]);
  else if (a === "--opened") opened = Number(args[++i]);
  else if (a === "--stopped") stopped = Number(args[++i]);
  else if (a === "--script") script = args[++i];
  else if (a === "--pbias") partner.biasDeg = Number(args[++i]);
  else if (a === "--ppp") partner.pacesPer100m = Number(args[++i]);
  else if (a === "--ptrue") partner.truePacesPer100m = Number(args[++i]);
  else if (a === "--pslip") partner.slip = pair(args[++i]);
  else rest.push(a);
}
let cursor = 0;
const next = () => rest[cursor++];
const num = () => Number(next());
const point = (): Pt => {
  const t = next();
  if (/^-?\d/.test(t)) return [Number(t), num()];
  const l = landmarkById(m, t);
  if (!l) {
    console.error(`unknown landmark ${t}`);
    process.exit(1);
  }
  return l.at;
};
const r0 = (x: number) => String(Math.round(x));
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
const ref = (p: Pt) => formatGridRef(m.toGrid(p), 4);
const pt = (p: Pt) => `(${r0(p[0])}, ${r0(p[1])}) ref ${ref(p)}`;
const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

console.log(
  `# ${name}: method ${opts.method}, seed ${opts.seed}, compass bias ${opts.biasDeg ?? 0}°, memory slip ${memaz}° / ${mempaces} paces, ${opts.night ? "night" : "day"}, ${opts.pacesPer100m ?? 65} paces/100 m${opts.correctPace ? ", pace corrected for the terrain" : ""}${slip ? `, count slip ${slip.paces} paces at ${slip.atS} m` : ""}`,
);

const memOpts = () => ({
  pacesPer100m: opts.pacesPer100m,
  night: opts.night,
  correctPace: opts.correctPace,
  marks: opts.method !== "glance",
  error: { azimuthDeg: memaz, pacesDelta: mempaces },
});
const show = (x: Mismatch) =>
  `${x.channel.padEnd(7)} ${x.kind.padEnd(20)} noticeable at ${r0(x.noticeAt)} m (by the count), minute ${r1(x.minute)}, ${r0(x.offPath)} m off the path at ${pt(x.position)} ${JSON.stringify(
    Object.fromEntries(
      Object.entries(x.detail).map(([k, v]) => [
        k,
        typeof v === "number" ? Math.round(v * 10) / 10 : v,
      ]),
    ),
  )}`;

if (cmd === "memory") {
  const route: RoutePlan = { points: [point(), point()], follow: [null] };
  const mem = legMemory(m, route, 0, memOpts());
  console.log(
    `\nLEG ${pt(route.points[0])} -> ${pt(route.points[1])}: ${mem.story.fromLabel} -> ${mem.story.toLabel}`,
  );
  console.log(
    `  remembered magnetic azimuth ${r1(mem.magAz)}° (story ${r1(mem.story.magAz)}°), ${r0(mem.story.length)} m, expected ${r0(mem.paces)} paces, ${r1(mem.minutes)} min`,
  );
  console.log("  trends (by estimated distance and paces):");
  for (const t of mem.trends)
    console.log(
      `    ${t.type.padEnd(5)} ${r0(t.from)}-${r0(t.to)} m, paces ${r0(t.pacesFrom)}-${r0(t.pacesTo)}, slope ${r1(t.slope * 100)}%`,
    );
  console.log("  events (map distance, window, paces):");
  for (const e of mem.events)
    console.log(
      `    ${e.kind.padEnd(8)} ${r0(e.d)} m ±${r0(e.tol)} (${r0(e.d - e.tol)}-${r0(e.d + e.tol)}) paces ${r0(e.pacesFrom)}-${r0(e.pacesTo)}, expected clock ${r1(mem.timeAt(e.d))} min  ${e.label}`,
    );
  console.log(
    mem.stopLine
      ? `  stop line: ${mem.stopLine.nameHe}, ${r0(mem.stopLine.past)} m past the end`
      : "  no stop line",
  );
} else if (cmd === "check" || cmd === "open") {
  const route: RoutePlan = { points: [point(), point()], follow: [null] };
  const mem = legMemory(m, route, 0, memOpts());
  const run = (seed: number) =>
    walkRemembered(m, mem, {
      ...opts,
      seed,
      slips: slip ? [slip] : [],
    });
  if (cmd === "check" && many > 0) {
    const firsts: Record<string, number[]> = {};
    const anyChannel: Record<string, number> = {};
    let quiet = 0;
    for (let s = 1; s <= many; s++) {
      const sc = selfCheck(m, mem, route, run(s), { kinds });
      if (!sc.first) quiet++;
      else (firsts[sc.first.channel] ??= []).push(sc.first.noticeAt);
      for (const ch of Object.keys(sc.byChannel))
        anyChannel[ch] = (anyChannel[ch] ?? 0) + 1;
    }
    console.log(`\nSELF-CHECK over seeds 1..${many}: no mismatch in ${quiet}`);
    for (const [ch, xs] of Object.entries(firsts))
      console.log(
        `  first channel ${ch}: ${xs.length} of ${many}, median noticeAt ${r0(median(xs))} m`,
      );
    console.log(
      `  fires at all: ${Object.entries(anyChannel).map(([c, n]) => `${c} ${n}`).join(", ") || "none"}`,
    );
  } else {
    const w = run(Number(opts.seed));
    const sc = selfCheck(m, mem, route, w, { kinds });
    if (cmd === "check") {
      console.log(
        `\nWALK end ${pt(w.end)}: ${r0(w.trueDistance)} m true, ${r0(w.distanceEstimated)} m by the count, ${w.pacesCounted} paces, ${r1(w.minutes)} min; ${r0(w.endError)} m from the intended end`,
      );
      console.log("\nSELF-CHECK (sorted by noticeAt):");
      for (const x of sc.mismatches) console.log("  " + show(x));
      if (!sc.mismatches.length) console.log("  no mismatch");
      console.log("  first of each channel:");
      for (const [ch, x] of Object.entries(sc.byChannel))
        console.log(`    ${ch}: ${r0(x.noticeAt)} m`);
    } else {
      const at = opened ?? (sc.first ? sc.first.noticeAt + 50 : 500);
      console.log(
        `\nOPENING at ${r0(at)} m, stopped ${stopped === null ? "never" : r0(stopped) + " m"}; first mismatch ${sc.first ? `${sc.first.channel} at ${r0(sc.first.noticeAt)} m` : "none"}`,
      );
      console.log(
        `  verdict: ${openingVerdict(sc, { openedAt: at, stoppedAt: stopped })}`,
      );
    }
  }
} else if (cmd === "pair") {
  const route: RoutePlan = { points: [point(), point()], follow: [null] };
  const mem = legMemory(m, route, 0, memOpts());
  const run = (seed: number) =>
    walkRemembered(m, mem, { ...opts, seed, slips: slip ? [slip] : [] });
  if (many > 0) {
    let comp = 0;
    let cnt = 0;
    const at: number[] = [];
    for (let s = 1; s <= many; s++) {
      const p = pairCheck(m, run(s), partner);
      if (p.firstCompass) comp++;
      if (p.firstCount) {
        cnt++;
        at.push(p.firstCount.noticeAt);
      }
    }
    console.log(
      `\nPAIR over seeds 1..${many}: compass flagged in ${comp}, count flagged in ${cnt}${at.length ? `, median count flag at ${r0(median(at))} m` : ""}`,
    );
  } else {
    const p = pairCheck(m, run(Number(opts.seed)), partner);
    console.log(`\nPAIR partner ${JSON.stringify(partner)}`);
    console.log("  compass (true distance, navigator, partner, diff):");
    for (const c of p.compass)
      console.log(
        `    ${r0(c.s)} m: ${r1(c.navigatorAz)}° vs ${r1(c.partnerAz)}°, diff ${r1(c.diff)}°${c.flagged ? "  FLAG" : ""}`,
      );
    console.log("  counts (navigator estimate, partner estimate, diff):");
    for (const c of p.counts)
      console.log(
        `    ${r0(c.navigatorEst)} m: ${r0(c.partnerEst)} m (${r0(c.partnerPaces)} paces), diff ${r1(c.diff)} m${c.flagged ? "  FLAG" : ""}`,
      );
    console.log(
      `  first compass flag: ${p.firstCompass ? r0(p.firstCompass.noticeAt) + " m" : "none"}; first count flag: ${p.firstCount ? r0(p.firstCount.noticeAt) + " m" : "none"}`,
    );
  }
} else if (cmd === "exercise") {
  const pts: Pt[] = [];
  while (cursor < rest.length) pts.push(point());
  const plan: RoutePlan = { points: pts, follow: pts.slice(1).map(() => null) };
  const legs: LegScript[] = script
    ? script.split(";").map((leg) => {
        const sc: LegScript = {};
        for (const part of leg.split("+")) {
          const [k, v] = part.trim().split(/\s+/);
          if (k === "bias") sc.biasDeg = Number(v);
          else if (k === "memaz") sc.error = { azimuthDeg: Number(v) };
          else if (k === "slip") sc.slip = pair(v);
        }
        return sc;
      })
    : [];
  const r = walkClosedRoute(m, plan, opts, legs);
  const noticed = r.checks.map((c, i) => {
    const f = c.first;
    return f
      ? (r.walks[i].track.find((p) => p.est >= f.noticeAt)?.s ?? null)
      : null;
  });
  const d = debrief(m, plan, r.walks, { noticed });
  const g = diagnose(m, plan, r.walks, d);
  r.memories.forEach((mem, i) => {
    const l = d.legs[i];
    console.log(
      `\nLEG ${i + 1}: ${mem.story.fromLabel} -> ${mem.story.toLabel}, planned ${r0(l.plannedLength)} m ${r1(l.plannedMinutes)} min, magnetic ${r1(mem.magAz)}°, ${r0(mem.paces)} paces`,
    );
    console.log(
      `  walked ${r0(l.walkedLength)} m ${r1(l.walkedMinutes)} min, estimated ${r0(l.estimatedLength)} m; lateral at end ${r1(l.lateralEnd)} m, ${r0(l.endError)} m from the waypoint; first mismatch ${r.checks[i].first ? `${r.checks[i].first!.channel} at ${r0(r.checks[i].first!.noticeAt)} m` : "none"}; noticed at ${noticed[i] === null ? "never" : r0(noticed[i]!) + " m"}${l.lateBy !== null ? ` (${r0(l.lateBy)} m after leaving the corridor)` : ""}`,
    );
    const x = g[i];
    console.log(
      `  DIAGNOSIS: ${x.sources.map((s) => SOURCE_HE[s].label).join(" | ")}; implied angle ${r1(x.impliedAngleDeg)}°, consistent side ${x.consistentSide}, along error ${r0(x.alongError)} m, pace ratio ${x.paceRatio.toFixed(3)}, start offset ${r0(x.startOffset)} m`,
    );
    for (const e of x.evidence) console.log(`    - ${e}`);
    console.log(`    conclusion: ${SOURCE_HE[x.sources[0]].conclusion}`);
  });
  console.log(
    `\nTOTAL planned ${r0(d.plannedLength)} m ${r1(d.plannedMinutes)} min, walked ${r0(d.walkedLength)} m ${r1(d.walkedMinutes)} min`,
  );
} else {
  console.error(
    "commands: memory, check, open, pair, exercise (see the header of this file)",
  );
  process.exit(1);
}

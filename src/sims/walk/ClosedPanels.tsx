/**
 * Panels of WalkSim for chapter 8 (navigating with the map closed): the card of what the reader remembers about the leg,
 * what the ground is doing under their feet, the verdict of a stop, the partner's side of a pair, and the debrief table of
 * the exercise with the reader's choice of the source of each error. All logic is the engine's (src/terrain/closed.ts);
 * these components only show it. Hebrew outside the canvas only.
 */

import type { JSX } from "preact";
import {
  OPEN_LATE_M,
  SOURCE_HE,
  type Channel,
  type ErrorSource,
  type LegDiagnosis,
  type LegMemory,
  type Mismatch,
  type OpeningVerdict,
  type PairCheck,
  type SelfCheck,
} from "~/terrain/closed";
import { SLOPE_CLASS_HE, TREND_HE } from "~/terrain/memory";
import type { Debrief } from "~/terrain/walk";

const r0 = (x: number) => Math.round(x);
const fmtM = (m: number) => `${r0(m)} מ׳`;
const sideHe = (lat: number) => (lat > 0 ? "מימין" : "משמאל");

export const GROUND_HE = { up: "עולה", down: "יורד", level: "מישורי" } as const;

export const CHANNEL_HE: Record<Channel, string> = {
  event: "אירועים בדרך (חציות, פסגות, שקעים)",
  shape: "צורת השטח",
  time: "השעון",
  end: "סוף הרגל",
  compass: "המצפן",
  count: "ספירת הצעדים",
};

export const OPENING_HE: Record<OpeningVerdict, string> = {
  "no-need": "פתחתם לפני שהיה סימן לטעות: לא היה צורך.",
  "after-stop": "עצרתם אחרי הסימן ורק אז פתחתם: כך עושים.",
  "without-stop": "פתחתם בלי לעצור קודם: עצרו, חשבו איפה אתם, ורק אז פתחו.",
  late: `פתחתם מאוחר: עברו יותר מ-${OPEN_LATE_M} מ׳ מהסימן הראשון לטעות.`,
};

/** One sentence naming a mismatch and where it became noticeable. */
export function mismatchText(x: Mismatch): string {
  const at = `אחרי ${fmtM(x.noticeAt)} לפי הספירה`;
  switch (x.kind) {
    case "missed-event":
      return `״${x.detail.event}״ שהיה צפוי ב-${fmtM(Number(x.detail.expected))} לא הופיע (${at}).`;
    case "unexpected-crossing":
      return `חציתם קו שלא היה צפוי בדרך (${at}).`;
    case "shape-opposite":
      return `השטח ${GROUND_HE[x.detail.actual as "up" | "down" | "level"]} והזיכרון אומר ${GROUND_HE[x.detail.expected as "up" | "down" | "level"]} (${at}).`;
    case "time-over":
      return `השעון מראה ${r0(Number(x.detail.actualMinutes))} דק׳ והזיכרון אומר ${r0(Number(x.detail.plannedMinutes))}: איטי מדי (${at}).`;
    case "time-under":
      return `השעון מראה ${r0(Number(x.detail.actualMinutes))} דק׳ והזיכרון אומר ${r0(Number(x.detail.plannedMinutes))}: מהיר מדי (${at}).`;
    case "end-not-found":
      return `הספירה הגיעה למספר הצעדים שבזיכרון והיעד לא כאן: הוא ${fmtM(Number(x.detail.distanceFromEnd))} מכם.`;
    case "compass-disagree":
      return `המצפנים לא מסכימים: ${r0(Number(x.detail.diff))}° הפרש (${at}).`;
    case "count-disagree":
      return `הספירות לא מסכימות: ${fmtM(Math.abs(Number(x.detail.diff)))} הפרש (${at}).`;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// the card of what is remembered

export function MemoryCard(p: {
  memory: LegMemory;
  est: number;
  shown: boolean;
  onToggle: () => void;
  expectedMin: number;
}): JSX.Element {
  const m = p.memory;
  return (
    <div class="walk-card" data-readout="memory-card">
      <p class="walk-card-head">
        <b>מה שבזיכרון: רגל {m.index + 1}</b>
        <button
          type="button"
          class="toggle"
          aria-pressed={p.shown}
          onClick={p.onToggle}
        >
          {p.shown ? "הסתירו (לשחזר מהזיכרון)" : "הראו מהזיכרון"}
        </button>
      </p>
      {p.shown && (
        <>
          <p>
            <span>אזימוט מגנטי </span>
            <b data-readout="memory-azimuth" data-mag={r0(m.magAz)}>
              <bdi dir="ltr">{r0(m.magAz)}°</bdi>
            </b>
            <span> · עד הסוף </span>
            <b data-readout="memory-paces" data-count={r0(m.paces)}>
              {r0(m.paces)} זוגות צעדים
            </b>
            <span> · </span>
            <b data-readout="memory-minutes" data-minutes={r0(m.minutes)}>
              {r0(m.minutes)} דק׳
            </b>
          </p>
          <p>
            <span>זמן שצפוי עד כאן (לפי הספירה): </span>
            <b data-readout="expected-min" data-minutes={r0(p.expectedMin)}>
              {r0(p.expectedMin)} דק׳
            </b>
          </p>
          {m.trends.length > 0 && (
            <>
              <p class="walk-lab">מגמות הדרך (בזוגות צעדים מההתחלה):</p>
              <ul class="walk-card-list">
                {m.trends.map((t, i) => (
                  <li key={i}>
                    {t.type === "level"
                      ? TREND_HE.level
                      : `${TREND_HE[t.type]} ${SLOPE_CLASS_HE[t.slopeClass!]}`}
                    : {r0(t.pacesFrom)}–{r0(t.pacesTo)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {m.events.length > 0 && (
            <>
              <p class="walk-lab">מה צפוי בדרך (צעדים צפויים, וטווח):</p>
              <ul class="walk-card-list">
                {m.events.map((e) => (
                  <li key={e.id}>
                    {e.label}: {r0(e.paces)} ({r0(e.pacesFrom)}–{r0(e.pacesTo)})
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>
            {m.stopLine ? (
              <span>
                קו עצירה: {m.stopLine.nameHe}, כ-{fmtM(m.stopLine.past)} אחרי
                היעד.
              </span>
            ) : (
              <span>אין קו עצירה לרגל הזאת.</span>
            )}
          </p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// the ground, the stop and the opening

export function GroundReadout(p: {
  trend: "up" | "down" | "level" | null;
}): JSX.Element | null {
  if (!p.trend) return null;
  return (
    <p>
      <span>השטח תחת הרגליים: </span>
      <b data-readout="ground" data-trend={p.trend}>
        {GROUND_HE[p.trend]}
      </b>
    </p>
  );
}

/** What a stop shows: whether a mismatch was already noticeable, and on which channel. */
export function StopVerdict(p: { check: SelfCheck }): JSX.Element {
  const f = p.check.first;
  return (
    <p>
      {f ? (
        <span
          class="compass-badge warn"
          data-readout="stop-verdict"
          data-channel={f.channel}
          data-at={r0(f.noticeAt)}
        >
          כבר היה אפשר לדעת: {CHANNEL_HE[f.channel]}. {mismatchText(f)}
        </span>
      ) : (
        <span
          class="compass-badge ok"
          data-readout="stop-verdict"
          data-channel="none"
        >
          עד עכשיו אין אי־התאמה בין מה שבזיכרון לבין מה שעובר עליכם.
        </span>
      )}
    </p>
  );
}

export function OpeningReadout(p: {
  verdict: OpeningVerdict;
  at: number;
}): JSX.Element {
  return (
    <p>
      <span
        class={`compass-badge ${p.verdict === "after-stop" ? "ok" : "warn"}`}
        data-readout="opening"
        data-verdict={p.verdict}
        data-at={r0(p.at)}
      >
        פתחתם את המפה אחרי {fmtM(p.at)} לפי הספירה. {OPENING_HE[p.verdict]}
      </span>
    </p>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// a pair

export function PairPanel(p: {
  pair: PairCheck | null;
  est: number;
  compared: boolean;
  onCompare: () => void;
  navigatorAz: number;
}): JSX.Element {
  const compass = p.pair?.compass.filter((c) => c.est <= p.est + 1e-9) ?? [];
  const counts = p.pair?.counts.filter((c) => c.navigatorEst <= p.est + 1e-9) ?? [];
  const lastC = compass[compass.length - 1];
  const lastN = counts[counts.length - 1];
  return (
    <div class="walk-card" data-readout="pair-panel">
      <p class="walk-card-head">
        <b>בן או בת הזוג</b>
        <button type="button" class="toggle" onClick={p.onCompare}>
          השוו
        </button>
      </p>
      <p>
        <span>המצפן של בן/בת הזוג, בבדיקה האחרונה: </span>
        <b data-readout="partner-compass" data-az={lastC ? r0(lastC.partnerAz) : ""}>
          {lastC ? <bdi dir="ltr">{r0(lastC.partnerAz)}°</bdi> : "עוד לא נבדק"}
        </b>
      </p>
      <p>
        <span>הספירה של בן/בת הזוג: </span>
        <b data-readout="partner-count" data-paces={lastN ? r0(lastN.partnerPaces) : ""}>
          {lastN ? `${r0(lastN.partnerPaces)} זוגות צעדים` : "עוד לא נספרו"}
        </b>
      </p>
      {p.compared && (
        <div data-readout="pair-compare">
          <p>
            <span>ההשוואה: </span>
            {lastC ? (
              <span
                class={`compass-badge ${lastC.flagged ? "warn" : "ok"}`}
                data-readout="compare-compass"
                data-flag={lastC.flagged ? "1" : "0"}
              >
                מצפן: שלכם <bdi dir="ltr">{r0(lastC.navigatorAz)}°</bdi>, של בן/בת הזוג{" "}
                <bdi dir="ltr">{r0(lastC.partnerAz)}°</bdi>
                {lastC.flagged ? ": אין הסכמה" : ": מסכימים"}
              </span>
            ) : (
              <span>אין עדיין קריאת מצפן להשוות.</span>
            )}
          </p>
          <p>
            {lastN ? (
              <span
                class={`compass-badge ${lastN.flagged ? "warn" : "ok"}`}
                data-readout="compare-count"
                data-flag={lastN.flagged ? "1" : "0"}
              >
                ספירה: שלכם {r0(lastN.navigatorEst)} מ׳, של בן/בת הזוג {r0(lastN.partnerEst)}{" "}
                מ׳{lastN.flagged ? ": אין הסכמה" : ": מסכימים"}
              </span>
            ) : (
              <span>אין עדיין ספירה להשוות.</span>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// the exercise: the debrief and the reader's choice of the source of the error

const PICKABLE: ErrorSource[] = ["azimuth", "wander", "long", "short", "late-notice", "none"];

export function ExerciseTable(p: {
  debrief: Debrief;
  diagnosis: LegDiagnosis[];
  picks: Record<number, ErrorSource>;
  opens: number[];
  onPick: (leg: number, s: ErrorSource) => void;
}): JSX.Element {
  return (
    <div
      class="walk-table-wrap"
      tabIndex={0}
      role="region"
      aria-label="תחקיר התרגיל: מקור הטעות בכל רגל"
      data-readout="exercise-debrief"
    >
      <table class="walk-table walk-diag">
        <thead>
          <tr>
            <th>רגל</th>
            <th>תכנון / הלכתם (מ׳)</th>
            <th>סטייה בסוף</th>
            <th>פתיחות</th>
            <th>המקור לדעתכם</th>
            <th>המקור בסימולציה</th>
          </tr>
        </thead>
        <tbody>
          {p.diagnosis.map((g, i) => {
            const l = p.debrief.legs[i];
            const pick = p.picks[g.leg];
            return (
              <tr key={g.leg}>
                <td>{g.leg}</td>
                <td>
                  {r0(l.plannedLength)} / {r0(l.walkedLength)}
                </td>
                <td>
                  {r0(Math.abs(l.lateralEnd))} {sideHe(l.lateralEnd)}
                </td>
                <td>{p.opens[i] ?? 0}</td>
                <td class="walk-pick">
                  {pick ? (
                    <span>{SOURCE_HE[pick].label}</span>
                  ) : (
                    <span role="group" aria-label={`בחרו את מקור הטעות ברגל ${g.leg}`}>
                      {PICKABLE.map((s) => (
                        <button
                          key={s}
                          type="button"
                          class="toggle"
                          data-pick={`${g.leg}:${s}`}
                          onClick={() => p.onPick(g.leg, s)}
                        >
                          {SOURCE_HE[s].label}
                        </button>
                      ))}
                    </span>
                  )}
                </td>
                <td
                  data-readout="engine-source"
                  data-leg={g.leg}
                  data-source={pick ? g.sources[0] : ""}
                >
                  {pick ? (
                    <>
                      <b>{g.sources.map((s) => SOURCE_HE[s].label).join(" · ")}</b>
                      {pick === g.sources[0] ? (
                        <span class="compass-badge ok"> נכון</span>
                      ) : (
                        <span class="compass-badge warn"> שונה</span>
                      )}
                      <ul class="walk-card-list">
                        {g.evidence.map((e, k) => (
                          <li key={k}>{e}</li>
                        ))}
                        <li>{SOURCE_HE[g.sources[0]].conclusion}</li>
                      </ul>
                    </>
                  ) : (
                    <span class="walk-lab">בחרו קודם</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

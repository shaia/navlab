/**
 * Math inside Hebrew text, as plain strings (no DOM): a formula is wrapped in an LTR isolate (U+2066 LRI … U+2069
 * PDI) and its spaces become no-break spaces, so a plain-text consumer (aria-live, a label) keeps it whole.
 * A no-break space alone does not stop every break (Chromium breaks `)′` with no space at all): a readout renders
 * such a string through `MathText` (./MathText.tsx), which turns each isolate into an LTR <bdi> that never wraps.
 */

export const LRI = '\u2066';
export const PDI = '\u2069';

/** LTR isolate for math inside Hebrew text; no-break spaces keep it on one line */
export const iso = (t: string) => `${LRI}${t.replace(/ /g, '\u00a0')}${PDI}`;

/** every isolate in a string: an LRI, then no LRI or PDI, then a PDI (isolates are never nested) */
export const ISOLATE = /\u2066[^\u2066\u2069]*\u2069/g;

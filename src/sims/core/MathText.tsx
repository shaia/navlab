/**
 * Math inside Hebrew readouts, for the DOM. `M` is an LTR island that never wraps; `MathText` renders a string whose
 * math sits in LTR isolates (./iso.ts) with every isolate in an `M`, so the line may wrap between formulas and
 * words but never inside one formula. The isolate characters stay in the text, so its textContent equals the string.
 */

import type { ComponentChildren } from 'preact';
import { ISOLATE } from './iso';

/** math in a DOM readout: an LTR island that never wraps */
export const M = (p: { children: ComponentChildren }) => (
  <bdi dir="ltr" style={{ whiteSpace: 'nowrap' }}>
    {p.children}
  </bdi>
);

/** Hebrew text with its isolated math unbreakable */
export function MathText(p: { text: string }) {
  const out: ComponentChildren[] = [];
  let last = 0;
  for (const m of p.text.matchAll(ISOLATE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(p.text.slice(last, at));
    out.push(<M key={at}>{m[0].replace(/ /g, '\u00a0')}</M>);
    last = at + m[0].length;
  }
  if (last < p.text.length) out.push(p.text.slice(last));
  return <>{out}</>;
}

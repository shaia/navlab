/**
 * The map of a question, a workbook problem or an exam setting: a TopoMap (src/sims/map/TopoMap.tsx) built from
 * the question's MapRef. In a mappoint question it also takes the learner's answer point.
 */

import type { MapRef } from '~/lib/schemas';
import TopoMap, { type Tool } from '~/sims/map/TopoMap';
import { isPreset } from '~/terrain/presets';
import type { Pt } from '~/terrain/geo';
import '~/sims/map/map.css';

interface Props {
  id: string;
  map: MapRef;
  pick?: Pt | null;
  onPick?: (p: [number, number]) => void;
}

export default function QuestionMap({ id, map, pick, onPick }: Props) {
  if (!isPreset(map.preset)) return <p class="q-error">מפה לא מוכרת: {map.preset}</p>;
  return (
    <div class="q-map">
      <TopoMap
        id={id}
        preset={map.preset}
        center={map.center}
        span={map.span}
        layers={map.layers}
        markers={map.markers}
        routes={map.routes}
        tools={map.tools as Tool[]}
        digits={map.digits}
        gridReadout={map.gridReadout}
        alt={map.alt}
        pick={pick}
        onPick={onPick}
      />
    </div>
  );
}

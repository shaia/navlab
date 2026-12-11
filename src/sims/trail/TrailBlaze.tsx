/**
 * TrailBlaze: a static figure of Israeli trail marks, drawn to the dimensions the facts file verifies (§4): a mark
 * is a rectangle 20 cm high and 15 cm wide made of three vertical columns of 5 cm; on a local trail the middle
 * column is the trail's colour and the sides are white. The Israel National Trail (שביל ישראל) is three staggered
 * vertical stripes, white, blue and orange (right to left); white higher means walking north, orange higher means
 * walking south. The figure draws no turn, junction, start, end or side-path shapes: they are not sourced
 * (facts addendum 10.1, "Must NOT teach"), and it is the course's own drawing, not any published map's or mark's design.
 *
 * Use:   <TrailBlaze marks={[{ colour: 'red' }, { colour: 'blue' }, { kind: 'national', north: true }]} caption="…" />
 *        <TrailBlaze kind="national" north={false} size={160} alt="…" />
 * The drawing is LTR; every Hebrew sentence is outside the drawing or a label under a mark.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * PROPS (all optional)
 *   kind        'local' | 'national': the single mark drawn when `marks` is not given. Default 'local'.
 *   colour      the local mark's middle colour: 'red' | 'blue' | 'green' | 'black' (local trails) | 'purple' | 'orange'
 *               (long regional trails). Default 'red'.
 *   north       the national mark: true = white higher (walking north), false = orange higher (walking south). Default true.
 *   marks       several marks side by side: [{ kind?, colour?, north?, label? }]. `label` is the text under a mark;
 *               by default the colour's name, or the direction of walking for the national mark.
 *   size        the height of one mark in pixels at full width. Default 140. The figure shrinks to fit a narrow screen.
 *   dimensions  show the dimension lines (20 cm, 15 cm, 5 cm) beside the first mark. Default true.
 *   alt         the accessible description. Default: one sentence per mark.
 *   caption     the figure's caption.
 * No step keys, readouts or tasks: the figure is static.
 */

export type MarkColour = 'red' | 'blue' | 'green' | 'black' | 'purple' | 'orange';

export interface TrailMark {
  kind?: 'local' | 'national';
  colour?: MarkColour;
  north?: boolean;
  label?: string;
}

export interface TrailBlazeProps {
  id?: string;
  kind?: 'local' | 'national';
  colour?: MarkColour;
  north?: boolean;
  marks?: TrailMark[];
  size?: number;
  dimensions?: boolean;
  alt?: string;
  caption?: string;
}

/** Fill of each trail colour. The national mark's blue and orange are the same two. */
export const MARK_FILL: Record<MarkColour, string> = {
  red: '#d12c2c',
  blue: '#1f5fbf',
  green: '#2c8a3c',
  black: '#1d1d1d',
  purple: '#7a3fa8',
  orange: '#e8892b',
};
export const MARK_COLOUR_HE: Record<MarkColour, string> = { red: 'אדום', blue: 'כחול', green: 'ירוק', black: 'שחור', purple: 'סגול', orange: 'כתום' };

/** One unit is one millimetre: a mark is 150 wide (three columns of 50) and 200 high. */
const COL = 50;
const MARK_H = 200;
const PAD = 16;
const SLOT_GAP = 40;
/** Room left of the first mark for the dimension lines. */
const DIM_ROOM = 62;
/** Vertical step between the stripes of the national mark: the stripes are 110 high, staggered by this step. */
const STRIPE_H = 110;
const STRIPE_STEP = (MARK_H - STRIPE_H) / 2;
const LABEL_ROOM = 34;
const ROCK = '#d8d2c2';
const WHITE = '#ffffff';
const INK = '#4b4439';

function describe(m: TrailMark): string {
  if (m.kind === 'national') return m.north === false ? 'סימון שביל ישראל: שלושה פסים אנכיים מדורגים, לבן, כחול וכתום, והכתום גבוה, כלומר הולכים דרומה' : 'סימון שביל ישראל: שלושה פסים אנכיים מדורגים, לבן, כחול וכתום, והלבן גבוה, כלומר הולכים צפונה';
  return `סימון שביל מקומי: עמודת ${MARK_COLOUR_HE[m.colour ?? 'red']} באמצע ולבן משני הצדדים`;
}

function defaultLabel(m: TrailMark): string {
  if (m.kind === 'national') return m.north === false ? 'הכתום גבוה: דרומה' : 'הלבן גבוה: צפונה';
  return MARK_COLOUR_HE[m.colour ?? 'red'];
}

function Mark({ m, x }: { m: TrailMark; x: number }) {
  const y = PAD;
  const national = m.kind === 'national';
  // stripes right to left: white, blue, orange. White higher (north) puts white at the top and orange at the bottom.
  const north = m.north !== false;
  const order: { fill: string; top: number }[] = [
    { fill: WHITE, top: north ? 0 : 2 },
    { fill: MARK_FILL.blue, top: 1 },
    { fill: MARK_FILL.orange, top: north ? 2 : 0 },
  ];
  return (
    <g data-mark={national ? 'national' : (m.colour ?? 'red')}>
      <rect x={x - PAD} y={0} width={3 * COL + 2 * PAD} height={MARK_H + 2 * PAD} rx="14" fill={ROCK} />
      {national ? (
        order.map((s, i) => (
          // right to left: i = 0 is the rightmost column
          <rect key={i} x={x + (2 - i) * COL} y={y + s.top * STRIPE_STEP} width={COL} height={STRIPE_H} fill={s.fill} />
        ))
      ) : (
        <>
          <rect x={x} y={y} width={3 * COL} height={MARK_H} fill={WHITE} />
          <rect x={x + COL} y={y} width={COL} height={MARK_H} fill={MARK_FILL[m.colour ?? 'red']} />
        </>
      )}
    </g>
  );
}

function Dimensions({ x }: { x: number }) {
  const y = PAD;
  const tick = 5;
  return (
    <g class="tb-dim" stroke={INK} stroke-width="1.4" fill="none">
      {/* height, left of the mark */}
      <line x1={x - PAD - 14} y1={y} x2={x - PAD - 14} y2={y + MARK_H} />
      <line x1={x - PAD - 14 - tick} y1={y} x2={x - PAD - 14 + tick} y2={y} />
      <line x1={x - PAD - 14 - tick} y1={y + MARK_H} x2={x - PAD - 14 + tick} y2={y + MARK_H} />
      <text x={x - PAD - 20} y={y + MARK_H / 2} text-anchor="middle" transform={`rotate(-90 ${x - PAD - 20} ${y + MARK_H / 2})`} fill={INK} stroke="none" class="tb-dim-t">
        20 ס״מ
      </text>
      {/* width and the 5 cm column, above the mark */}
      <line x1={x} y1={y - 8} x2={x + 3 * COL} y2={y - 8} />
      <line x1={x} y1={y - 8 - tick} x2={x} y2={y - 8 + tick} />
      <line x1={x + 3 * COL} y1={y - 8 - tick} x2={x + 3 * COL} y2={y - 8 + tick} />
      <line x1={x + COL} y1={y - 8 - tick} x2={x + COL} y2={y - 8 + tick} />
      <line x1={x + 2 * COL} y1={y - 8 - tick} x2={x + 2 * COL} y2={y - 8 + tick} />
    </g>
  );
}

export default function TrailBlaze(props: TrailBlazeProps) {
  const marks: TrailMark[] = props.marks?.length ? props.marks : [{ kind: props.kind, colour: props.colour, north: props.north }];
  const dims = props.dimensions !== false;
  const slot = 3 * COL + 2 * PAD;
  const left = dims ? DIM_ROOM : PAD;
  const width = left + marks.length * slot + (marks.length - 1) * SLOT_GAP + PAD;
  const height = MARK_H + 2 * PAD + LABEL_ROOM;
  const size = props.size ?? 140;
  const alt = props.alt ?? marks.map(describe).join('. ');
  return (
    <figure class="trail-blaze">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt} style={{ width: `${(width * size) / (MARK_H + 2 * PAD)}px` }}>
        {marks.map((m, i) => {
          const x = left + PAD + i * (slot + SLOT_GAP);
          return (
            <g key={i}>
              <Mark m={m} x={x} />
              <text x={x + (3 * COL) / 2} y={MARK_H + 2 * PAD + 22} text-anchor="middle" class="tb-label">
                {m.label ?? defaultLabel(m)}
              </text>
            </g>
          );
        })}
        {dims && <Dimensions x={left + PAD} />}
        {dims && (
          <text x={left + PAD + (3 * COL) / 2} y={PAD - 16} text-anchor="middle" class="tb-dim-t" fill={INK}>
            3 × 5 ס״מ
          </text>
        )}
      </svg>
      {props.caption && <figcaption>{props.caption}</figcaption>}
    </figure>
  );
}

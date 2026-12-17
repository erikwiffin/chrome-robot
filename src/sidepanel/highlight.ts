// Splits a text into segments for rendering two highlight layers at once:
// non-overlapping background shades (sentences or chunks, from the model)
// and possibly overlapping marks (writing cues). Offsets are UTF-16 indices.

export interface Shade {
  start: number;
  end: number;
  color: string;
  title: string;
  /** DOM id put on the shade's first segment, to scroll to it. */
  id?: string;
}

export interface Mark {
  start: number;
  end: number;
  color: string;
  label: string;
}

export interface Segment {
  start: number;
  end: number;
  shade?: Shade;
  marks: Mark[];
  /** Set on the first segment of a shade that has an id. */
  anchor?: string;
}

export function segments(length: number, shades: Shade[], marks: Mark[]): Segment[] {
  const clamp = (n: number) => Math.max(0, Math.min(length, n));
  const cuts = new Set([0, length]);
  for (const r of [...shades, ...marks]) {
    cuts.add(clamp(r.start));
    cuts.add(clamp(r.end));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [start, end] = [points[i], points[i + 1]];
    const shade = shades.find((s) => s.start <= start && start < s.end);
    out.push({
      start,
      end,
      shade,
      marks: marks.filter((m) => m.start <= start && start < m.end),
      anchor: shade?.id && shade.start === start ? shade.id : undefined,
    });
  }
  return out;
}

/** Red for "pushes towards AI", green for "pushes towards human". */
export function deltaColor(delta: number): string {
  const strength = Math.min(Math.abs(delta) / 3, 1) * 0.45;
  return delta >= 0 ? `rgba(220, 38, 38, ${strength.toFixed(3)})` : `rgba(22, 163, 74, ${strength.toFixed(3)})`;
}

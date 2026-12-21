// Labels never cover a bubble or another label: each one takes the first side of its bubble that is
// free, its preferred side first (away from what the task hangs from), then below, above, right,
// left, then the corners between them; where none is, the same a step further from the bubble. The
// labels of your tasks with an agent choose first. Pure: the stage runs it on the bubbles' places
// once they settle, and applies the places it gives.

export type Side = "below" | "above" | "right" | "left" | "above-right" | "above-left" | "below-right" | "below-left";

/** The order sides are tried in, after the preferred one. */
export const SIDES: readonly Side[] = ["below", "above", "right", "left", "above-right", "below-right", "above-left", "below-left"];

export type Box = { x0: number; y0: number; x1: number; y1: number };

/** A bubble that labels must not cover: its centre and radius (its Board ring included). */
export type Disc = { id: string; x: number; y: number; r: number };

/** A label to place beside its bubble: its size, its preferred side, and whether it chooses first. */
export type Label = { id: string; x: number; y: number; r: number; w: number; h: number; prefer: Side; first: boolean };

/** The distance between a bubble's edge and its label. */
export const LABEL_OFFSET = 4;

/** The side that faces away from what a bubble hangs from, at `angle` degrees. */
export function sideOf(angle: number): Side {
  const c = Math.cos((angle * Math.PI) / 180);
  const s = Math.sin((angle * Math.PI) / 180);
  return Math.abs(c) < 0.42 ? (s < 0 ? "above" : "below") : c < 0 ? "left" : "right";
}

/** Where a label stands: its side, and how much further than the usual offset. */
export type Place = { side: Side; push: number };

/** How much further a label may stand from its bubble when no side is free nearer. */
export const PUSHES = [0, 10, 20, 32, 48, 64, 88];

/** A label's box on one side of its bubble, `push` px further than the usual offset. */
export function boxOf(label: Label, side: Side, push = 0): Box {
  const { x, y, r, w, h } = label;
  const o = r + LABEL_OFFSET + push;
  if (side === "below") return { x0: x - w / 2, y0: y + o, x1: x + w / 2, y1: y + o + h };
  if (side === "above") return { x0: x - w / 2, y0: y - o - h, x1: x + w / 2, y1: y - o };
  if (side === "right") return { x0: x + o, y0: y - h / 2, x1: x + o + w, y1: y + h / 2 };
  if (side === "left") return { x0: x - o - w, y0: y - h / 2, x1: x - o, y1: y + h / 2 };
  // A corner: the label's nearest corner at 45° from the bubble's centre.
  const d = o * Math.SQRT1_2;
  const right = side.endsWith("right");
  const up = side.startsWith("above");
  const cx = right ? x + d : x - d;
  const cy = up ? y - d : y + d;
  return { x0: right ? cx : cx - w, y0: up ? cy - h : cy, x1: right ? cx + w : cx, y1: up ? cy : cy + h };
}

export function boxesMeet(a: Box, b: Box): boolean {
  return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5;
}

/** Whether a box covers part of a disc. */
export function boxMeetsDisc(box: Box, disc: Disc): boolean {
  const nx = Math.max(box.x0, Math.min(disc.x, box.x1));
  const ny = Math.max(box.y0, Math.min(disc.y, box.y1));
  return Math.hypot(disc.x - nx, disc.y - ny) < disc.r - 0.5;
}

/** A label's width in px: its text at 10.5 px (monospace id, the "→ N" part and padding). */
export function labelWidth(text: string, priority = false): number {
  const [id, rest] = text.split(" → ");
  return Math.ceil(id.length * 6.6 + (rest ? 12 + rest.length * 6 : 0) + (priority ? 14 : 0) + 8);
}

export const LABEL_HEIGHT = 14;

/**
 * Where each label stands: the first side, in order, where it covers no bubble (but its own) and
 * no label placed before it, nearest first; where none is free, the place that covers the fewest.
 */
export function placeLabels(labels: readonly Label[], discs: readonly Disc[]): Map<string, Place> {
  const order = [...labels].sort((a, b) => Number(b.first) - Number(a.first));
  const placed: Box[] = [];
  const places = new Map<string, Place>();
  for (const label of order) {
    const tries: Side[] = [label.prefer, ...SIDES.filter((s) => s !== label.prefer)];
    let best: Place = { side: label.prefer, push: 0 };
    let bestScore = Infinity;
    search: for (const push of PUSHES)
      for (const side of tries) {
        const box = boxOf(label, side, push);
        let score = 0;
        for (const disc of discs) if (disc.id !== label.id && boxMeetsDisc(box, disc)) score += 1;
        for (const other of placed) if (boxesMeet(box, other)) score += 1;
        if (score < bestScore) {
          best = { side, push };
          bestScore = score;
        }
        if (score === 0) break search;
      }
    places.set(label.id, best);
    placed.push(boxOf(label, best.side, best.push));
  }
  return places;
}

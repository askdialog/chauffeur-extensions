// A project as a horizontal tree: its card on top, a row per milestone, each task a block placed
// in the column of its depth among the tasks that block it within the row; sub-issues go inside
// their parent's block. Coordinates are computed here, not measured, so that wires are drawn in
// the same pass and the layout can be tested.

import type { LinearGraphIssue, LinearProjectGraph } from "@chauffeur/protocol";

export const BLOCK_WIDTH = 204;
export const COLUMN_GAP = 48;
export const STACK_GAP = 8;
export const ROW_GAP = 24;
export const ROW_LABEL = 26;
export const PAD = 16;
/** Room left of the first column: the project card's spine, then a gutter for wires coming in. */
export const INDENT = 34;
export const ROOT_HEIGHT = 38;
const SUB_HEADER = 22;
const SUB_ROW = 24;

export type LaidBlock = {
  issue: LinearGraphIssue;
  subs: LinearGraphIssue[];
  x: number;
  y: number;
  width: number;
  height: number;
  column: number;
};

/** A milestone's row: its id (none for the tasks without one), its name, where it starts. */
export type LaidRow = { key: string | null; label: string; y: number };

type Point = [number, number];

/**
 * What a wire says: `open`, a blocker not done yet; `unblocked`, a done blocker of a task still to
 * do (drawn quiet); `done`, between two done tasks (hidden unless one end is hovered or selected).
 */
/** The length of the arrow a hidden cross-row wire leaves at its target. */
export const STUB = 12;

export type WireKind = "open" | "unblocked" | "done";

/**
 * A wire from a blocker to what it holds back, routed orthogonally where no block stands: out of
 * the blocker's right edge into the gutter beside it, along a gap between rows when it must change
 * row or skip columns, down the gutter left of the target, into its left edge. `elbow` holds its
 * corners; `points` its two ends (start, start, end, end).
 */
export type Wire = {
  from: string;
  to: string;
  d: string;
  points: [Point, Point, Point, Point];
  elbow: Point[];
  kind: WireKind;
  /** Between two milestone rows: drawn whole only while an end is hovered or selected, or on the
   * critical path; otherwise only `stub`, a short arrow into the target, says something waits. */
  cross: boolean;
  stub: string;
};

/** The point a share `t` (0 to 1) along a wire, for the glowing head of its fill. */
export function pointAt(wire: Wire, t: number): Point {
  return alongPolyline(wire.elbow, t);
}

/** An orthogonal path through `points`, its corners rounded. */
export function roundedPath(points: readonly Point[], radius = 6): string {
  const clean = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  if (clean.length < 2) return "";
  let d = `M${clean[0][0]} ${clean[0][1]}`;
  for (let i = 1; i < clean.length - 1; i++) {
    const [px, py] = clean[i - 1];
    const [cx, cy] = clean[i];
    const [nx, ny] = clean[i + 1];
    const r = Math.min(radius, Math.hypot(cx - px, cy - py) / 2, Math.hypot(nx - cx, ny - cy) / 2);
    const ax = cx - Math.sign(cx - px) * r;
    const ay = cy - Math.sign(cy - py) * r;
    const bx = cx + Math.sign(nx - cx) * r;
    const by = cy + Math.sign(ny - cy) * r;
    d += ` L${ax} ${ay} Q${cx} ${cy} ${bx} ${by}`;
  }
  const last = clean[clean.length - 1];
  return `${d} L${last[0]} ${last[1]}`;
}

/** The n-th lane of a channel: its middle, then alternately either side, within `half` of it. */
function lane(middle: number, n: number, spacing: number, half: number): number {
  const k = Math.ceil(n / 2) * (n % 2 === 1 ? 1 : -1);
  return middle + Math.max(-half, Math.min(half, k * spacing));
}

function alongPolyline(points: readonly Point[], t: number): Point {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = Math.max(0, Math.min(1, t)) * lengths.reduce((sum, one) => sum + one, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const k = lengths[i] ? Math.min(1, left / lengths[i]) : 0;
      return [points[i][0] + k * (points[i + 1][0] - points[i][0]), points[i][1] + k * (points[i + 1][1] - points[i][1])];
    }
    left -= lengths[i];
  }
  return points[points.length - 1];
}


export type ProjectLayout = {
  width: number;
  height: number;
  rows: LaidRow[];
  blocks: LaidBlock[];
  wires: Wire[];
  /** Elbows from the project card down to each row's first tasks. */
  rootLinks: string[];
  done: number;
  total: number;
};

/** A block's height: one line, a second for its state when it has one, its sub-issues below. */
export function blockHeight(withWord: boolean, subs: number): number {
  return (withWord ? 46 : 34) + (subs > 0 ? 1 + SUB_HEADER + subs * SUB_ROW + 4 : 0);
}

/** Each issue's column within its row: 0 without a blocker in the row, else one past its deepest. */
export function columns(issues: readonly LinearGraphIssue[]): Map<string, number> {
  const ids = new Set(issues.map((issue) => issue.identifier));
  const held = new Map<string, string[]>();
  for (const issue of issues)
    for (const target of issue.blocks)
      if (ids.has(target)) held.set(target, [...(held.get(target) ?? []), issue.identifier]);
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const of = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // A cycle: Linear allows one; it is drawn, not followed.
    visiting.add(id);
    const value = Math.max(-1, ...(held.get(id) ?? []).map(of)) + 1;
    visiting.delete(id);
    depth.set(id, value);
    return value;
  };
  for (const issue of issues) of(issue.identifier);
  return depth;
}

export function layoutProject(
  graph: LinearProjectGraph,
  options: { hasWord: (issue: LinearGraphIssue) => boolean; rootWidth?: number },
): ProjectLayout {
  const ids = new Set(graph.issues.map((issue) => issue.identifier));
  const subsOf = new Map<string, LinearGraphIssue[]>();
  const top: LinearGraphIssue[] = [];
  for (const issue of graph.issues) {
    if (issue.parent && ids.has(issue.parent)) subsOf.set(issue.parent, [...(subsOf.get(issue.parent) ?? []), issue]);
    else top.push(issue);
  }
  const rowsOf = new Map<string | null, LinearGraphIssue[]>();
  for (const issue of top) rowsOf.set(issue.milestone ?? null, [...(rowsOf.get(issue.milestone ?? null) ?? []), issue]);
  const order: Array<{ key: string | null; label: string }> = graph.milestones.map((m) => ({ key: m.id, label: m.name }));
  if (rowsOf.has(null)) order.push({ key: null, label: graph.milestones.length > 0 ? "No milestone" : "Tasks" });
  // A milestone Linear named on an issue but did not list still gets its row.
  for (const key of rowsOf.keys()) if (key !== null && !order.some((row) => row.key === key)) order.push({ key, label: "Milestone" });

  const blocks: LaidBlock[] = [];
  const rows: LaidRow[] = [];
  let y = PAD + ROOT_HEIGHT + PAD;
  let width = PAD + (options.rootWidth ?? 360) + PAD;
  const left = PAD + INDENT;
  const rowOf = new Map<string, number>();
  for (const row of order) {
    const issues = rowsOf.get(row.key);
    if (!issues?.length) continue;
    for (const issue of issues) rowOf.set(issue.identifier, rows.length);
    rows.push({ key: row.key, label: row.label, y });
    const top0 = y + ROW_LABEL;
    const depth = columns(issues);
    const stacks = new Map<number, number>();
    let bottom = top0;
    for (const issue of issues) {
      const column = depth.get(issue.identifier) ?? 0;
      const subs = subsOf.get(issue.identifier) ?? [];
      const height = blockHeight(options.hasWord(issue), subs.length);
      const at = stacks.get(column) ?? top0;
      const x = left + column * (BLOCK_WIDTH + COLUMN_GAP);
      blocks.push({ issue, subs, x, y: at, width: BLOCK_WIDTH, height, column });
      stacks.set(column, at + height + STACK_GAP);
      bottom = Math.max(bottom, at + height);
      width = Math.max(width, x + BLOCK_WIDTH + PAD);
    }
    y = bottom + ROW_GAP;
  }
  const height = Math.max(y - ROW_GAP + PAD, PAD + ROOT_HEIGHT + PAD);

  const at = new Map(blocks.map((block) => [block.issue.identifier, block]));
  // Where wires may run: the gutter right of each column (-1: left of the first, by the spine), and
  // the gap above each row (and below the last). Each wire takes the next lane of each it uses.
  const rowBottom = rows.map((_, r) => Math.max(...blocks.filter((block) => rowOf.get(block.issue.identifier) === r).map((block) => block.y + block.height)));
  const gapAbove = (r: number) => {
    const top = r === 0 ? PAD + ROOT_HEIGHT : rowBottom[r - 1];
    return { middle: (top + rows[r].y) / 2, half: (rows[r].y - top) / 2 - 3 };
  };
  const gapBelow = (r: number) => (r + 1 < rows.length ? gapAbove(r + 1) : { middle: rowBottom[r] + PAD / 2, half: PAD / 2 - 3 });
  const gutter = (c: number) =>
    c < 0 ? { middle: PAD + 18 + (INDENT - 18) / 2, half: (INDENT - 18) / 2 - 3 } : { middle: left + c * (BLOCK_WIDTH + COLUMN_GAP) + BLOCK_WIDTH + COLUMN_GAP / 2, half: COLUMN_GAP / 2 - 6 };
  const used = new Map<string, number>();
  const take = (key: string) => {
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    return n;
  };
  const inGutter = (c: number) => {
    const g = gutter(c);
    return lane(g.middle, take(`g${c}`), 4, g.half);
  };
  const inGap = (gap: { middle: number; half: number }, key: string) => lane(gap.middle, take(key), 3, gap.half);
  const doneOf = (issue: LinearGraphIssue) => issue.state_type === "completed" || issue.state_type === "canceled";
  const wires: Wire[] = [];
  for (const block of blocks) {
    for (const target of block.issue.blocks) {
      const to = at.get(target);
      if (!to) continue;
      const x1 = block.x + block.width;
      const y1 = block.y + Math.min(22, block.height / 2);
      const x2 = to.x - 3;
      const y2 = to.y + Math.min(22, to.height / 2);
      const rs = rowOf.get(block.issue.identifier) ?? 0;
      const rt = rowOf.get(to.issue.identifier) ?? 0;
      const gx1 = inGutter(block.column);
      let elbow: Point[];
      if (rs === rt && to.column === block.column + 1) {
        // Neighbours: across the gutter between them.
        elbow = [[x1, y1], [gx1, y1], [gx1, y2], [x2, y2]];
      } else {
        // Along a gap between rows: below the row to skip columns or go back in it; beside the
        // target's row when changing row, on the side the wire comes from.
        const gap = rs === rt ? gapBelow(rs) : rt > rs ? gapAbove(rt) : gapBelow(rt);
        const key = rs === rt ? `b${rs}` : rt > rs ? `a${rt}` : `b${rt}`;
        const y = inGap(gap, key);
        const gx2 = inGutter(to.column - 1);
        elbow = [[x1, y1], [gx1, y1], [gx1, y], [gx2, y], [gx2, y2], [x2, y2]];
      }
      const kind: WireKind = doneOf(block.issue) ? (doneOf(to.issue) ? "done" : "unblocked") : "open";
      const stub = `M${x2 - STUB} ${y2} H${x2}`;
      wires.push({ from: block.issue.identifier, to: target, d: roundedPath(elbow), points: [[x1, y1], [x1, y1], [x2, y2], [x2, y2]], elbow, kind, cross: rs !== rt, stub });
    }
  }
  const rootX = PAD + 18;
  const rootBottom = PAD + ROOT_HEIGHT;
  const rootLinks = blocks
    .filter((block) => block.column === 0)
    .map((block) => {
      const ty = block.y + Math.min(16, block.height / 2);
      return `M${rootX} ${rootBottom} V${ty - 6} Q${rootX} ${ty} ${rootX + 6} ${ty} H${block.x - 2}`;
    });
  const all = graph.issues.filter((issue) => !(issue.parent && ids.has(issue.parent)));
  return {
    width,
    height,
    rows,
    blocks,
    wires,
    rootLinks,
    done: all.filter((issue) => issue.state_type === "completed").length,
    total: all.length,
  };
}

/**
 * The link between two blocks whose agents change the same files. Blocking wires leave a block on
 * its right and enter the next on its left; this link uses the blocks' bottoms and tops instead,
 * so that it never runs along a wire: a curve under both blocks when they share a band, else from
 * the upper block's bottom to the lower block's top, bowed sideways.
 */
export function conflictLinkPath(a: Pick<LaidBlock, "x" | "y" | "width" | "height">, b: Pick<LaidBlock, "x" | "y" | "width" | "height">): string {
  const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
  const ux = upper.x + upper.width * 0.35;
  const lx = lower.x + lower.width * 0.35;
  if (lower.y >= upper.y + upper.height + 8) {
    const y1 = upper.y + upper.height;
    const y2 = lower.y;
    const bow = 28 + Math.min(40, Math.abs(lx - ux) * 0.1);
    return `M${ux} ${y1} C${ux - bow} ${y1 + (y2 - y1) * 0.5}, ${lx - bow} ${y2 - (y2 - y1) * 0.5}, ${lx} ${y2}`;
  }
  const y1 = upper.y + upper.height;
  const y2 = lower.y + lower.height;
  const depth = Math.max(y1, y2) + 18 + Math.min(30, Math.abs(lx - ux) * 0.08);
  return `M${ux} ${y1} C${ux} ${depth}, ${lx} ${depth}, ${lx} ${y2}`;
}

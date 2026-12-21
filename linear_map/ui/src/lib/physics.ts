// The Bubbles' movement, pure: every bubble sits on a spring. A person rests on its own seat, a
// project's root at an offset from the mean of its people, a task at an offset from its root (or
// from its person, for a task without a project). Dragging a bubble moves what hangs from it with a
// lag; let go, it stays where it was put (its offset is taken again). Bubbles of one group (a tree,
// or a person and their loose tasks) never push each other: the layout placed them. Bubbles of two
// groups push each other apart, so that a tree dragged onto another settles beside it.

export const DAMPING = 0.8;
/** The room two bubbles of different groups keep between them. */
const ROOM = 8;
/** Contacts are resolved this many times per frame. */
const PASSES = 2;

export type Body = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  parents: readonly string[];
  group: string;
  stiffness: number;
  /** Where it rests from its parents' mean (from 0,0 without parents). */
  off: { x: number; y: number };
  /** Its seat as the scene placed it: what Tidy puts back. */
  home: { x: number; y: number };
};

export type World = { bodies: Body[]; byId: Map<string, Body> };

/** The mean of a body's parents' positions; 0,0 without parents. */
export function base(body: Body, byId: ReadonlyMap<string, Body>): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const id of body.parents) {
    const parent = byId.get(id);
    if (!parent) continue;
    x += parent.x;
    y += parent.y;
    n += 1;
  }
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}

/**
 * A world from seeded bodies: each one's offset is where the scene put it from its parents, unless
 * the user had moved it (`moved`, its offset then).
 */
export function world(
  seeds: ReadonlyArray<{ id: string; x: number; y: number; r: number; parents: readonly string[]; group?: string; stiffness: number }>,
  moved: Readonly<Record<string, { x: number; y: number }>> = {},
): World {
  const bodies: Body[] = seeds.map((s) => ({ ...s, group: s.group ?? s.id, vx: 0, vy: 0, off: { x: 0, y: 0 }, home: { x: 0, y: 0 } }));
  const byId = new Map(bodies.map((b) => [b.id, b]));
  for (const body of bodies) {
    const b = base(body, byId);
    body.home = { x: body.x - b.x, y: body.y - b.y };
    body.off = moved[body.id] ? { ...moved[body.id] } : { ...body.home };
  }
  // Bodies moved by the user rest where they were put: place them there before the first frame.
  for (const body of bodies) {
    if (!moved[body.id]) continue;
    const b = base(body, byId);
    body.x = b.x + body.off.x;
    body.y = b.y + body.off.y;
  }
  return { bodies, byId };
}

/**
 * One frame: springs, then bubbles of different groups pushed apart. `held` (being dragged) is left
 * where the pointer puts it. Returns what moved, to stop the loop once it is settled.
 */
export function step(w: World, held: string | null = null): number {
  const before = w.bodies.map((body) => [body.x, body.y]);
  for (const body of w.bodies) {
    if (body.id === held) continue;
    const b = base(body, w.byId);
    body.vx = (body.vx + (b.x + body.off.x - body.x) * body.stiffness) * DAMPING;
    body.vy = (body.vy + (b.y + body.off.y - body.y) * body.stiffness) * DAMPING;
    body.x += body.vx;
    body.y += body.vy;
  }
  for (let pass = 0; pass < PASSES; pass++) collide(w.bodies, held);
  let motion = 0;
  w.bodies.forEach((body, i) => (motion += Math.abs(body.x - before[i][0]) + Math.abs(body.y - before[i][1])));
  return motion;
}

/** Bubbles of two groups pushed a little room apart, each by half the overlap (all of it beside a held one). */
function collide(bodies: readonly Body[], held: string | null) {
  // Sorted by x: only bubbles near each other on x are compared.
  const order = [...bodies].sort((a, b) => a.x - a.r - (b.x - b.r));
  for (let i = 0; i < order.length; i++) {
    const a = order[i];
    for (let j = i + 1; j < order.length; j++) {
      const c = order[j];
      if (c.x - c.r - (a.x + a.r) > ROOM) break;
      if (a.group === c.group) continue;
      let dx = c.x - a.x;
      let dy = c.y - a.y;
      let d = Math.hypot(dx, dy);
      const min = a.r + c.r + ROOM;
      if (d >= min) continue;
      if (d < 0.01) {
        dx = 1;
        dy = 0;
        d = 1;
      }
      const push = min - d;
      const fa = a.id === held ? 0 : c.id === held ? 1 : 0.5;
      const fc = c.id === held ? 0 : a.id === held ? 1 : 0.5;
      a.x -= (dx / d) * push * fa;
      a.y -= (dy / d) * push * fa;
      c.x += (dx / d) * push * fc;
      c.y += (dy / d) * push * fc;
    }
  }
}

/** Settled: the bubbles move by less than this, summed over all of them, per frame. */
export function settled(motion: number, bodies: number): boolean {
  return motion < 0.02 * Math.max(1, bodies);
}

/** A dropped bubble stays where it is: its offset is taken from where it now stands. */
export function drop(w: World, id: string) {
  const body = w.byId.get(id);
  if (!body) return;
  const b = base(body, w.byId);
  body.off = { x: body.x - b.x, y: body.y - b.y };
  body.vx = 0;
  body.vy = 0;
}

/** Tidy: every bubble goes back to its seat. */
export function tidy(w: World) {
  for (const body of w.bodies) body.off = { ...body.home };
}

/** Each task starts at its root and blooms out to its place (not under reduced motion). */
export function bloom(w: World) {
  for (const body of w.bodies) {
    const parent = body.parents.length === 1 ? w.byId.get(body.parents[0]) : undefined;
    if (!parent || parent.group !== body.group) continue;
    body.x = parent.x + (Math.random() - 0.5) * 10;
    body.y = parent.y + (Math.random() - 0.5) * 10;
  }
}

/** The box holding every bubble, for "All". */
export function bounds(w: World): { x: number; y: number; w: number; h: number } | null {
  if (w.bodies.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const body of w.bodies) {
    x0 = Math.min(x0, body.x - body.r);
    y0 = Math.min(y0, body.y - body.r);
    x1 = Math.max(x1, body.x + body.r);
    y1 = Math.max(y1, body.y + body.r);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** From 20 % (a big team shows whole) to 220 %. */
export const ZOOM = { min: 0.2, max: 2.2 };

export type View = { x: number; y: number; z: number };

/** Zooms about a point of the canvas, kept under the pointer. */
export function zoomAt(view: View, at: { x: number; y: number }, z: number): View {
  const next = Math.max(ZOOM.min, Math.min(ZOOM.max, z));
  return { x: at.x - ((at.x - view.x) * next) / view.z, y: at.y - ((at.y - view.y) * next) / view.z, z: next };
}

/** The view that shows a box whole in a canvas, within the zoom's range, never above 100 %. */
export function fit(box: { x: number; y: number; w: number; h: number }, canvas: { w: number; h: number }, pad = 40): View {
  const z = Math.max(ZOOM.min, Math.min(ZOOM.max, 1, Math.min((canvas.w - 2 * pad) / box.w, (canvas.h - 2 * pad) / box.h)));
  return { x: canvas.w / 2 - (box.x + box.w / 2) * z, y: canvas.h / 2 - (box.y + box.h / 2) * z, z };
}

/**
 * What the load view centres on: you and the projects you are linked to (with their tasks) when
 * they fit the canvas at 100 %, else you alone; everything when you are not on the map.
 */
export function focusBox(
  bodies: ReadonlyArray<{ id: string; x: number; y: number; r: number }>,
  groupOf: (id: string) => string | undefined,
  you: string,
  yours: ReadonlySet<string>,
  canvas: { w: number; h: number },
): { x: number; y: number; w: number; h: number } | null {
  const me = bodies.find((body) => body.id === you);
  if (!me) return null;
  const box = (list: ReadonlyArray<{ x: number; y: number; r: number }>) => {
    const x0 = Math.min(...list.map((b) => b.x - b.r));
    const y0 = Math.min(...list.map((b) => b.y - b.r));
    const x1 = Math.max(...list.map((b) => b.x + b.r));
    const y1 = Math.max(...list.map((b) => b.y + b.r));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  const mine = bodies.filter((body) => body.id === you || yours.has(body.id) || yours.has(groupOf(body.id) ?? ""));
  const all = box(mine);
  return all.w <= canvas.w - 40 && all.h <= canvas.h - 40 ? all : box([me]);
}

/** The view at 100 % centred on a box: what Bubbles shows on load. */
export function centre(box: { x: number; y: number; w: number; h: number }, canvas: { w: number; h: number }): View {
  return { x: canvas.w / 2 - (box.x + box.w / 2), y: canvas.h / 2 - (box.y + box.h / 2), z: 1 };
}

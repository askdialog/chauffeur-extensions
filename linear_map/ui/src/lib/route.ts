// A person's line to the root of a project goes around the other roots and people on its way
// rather than through them: a straight line when nothing stands in the way, else a quadratic curve
// bowed to pass beside what it would cross. Pure: the stage calls it on the bubbles' places.

export type Pt = { x: number; y: number };
export type Disc = Pt & { r: number };

function onQuad(s: Pt, c: Pt, e: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, y: u * u * s.y + 2 * u * t * c.y + t * t * e.y };
}

/** The closest a path comes to a disc's centre, minus its radius (negative: it goes through). */
export function clearance(s: Pt, c: Pt | null, e: Pt, disc: Disc, samples = 24): number {
  let best = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = c ? onQuad(s, c, e, t) : { x: s.x + (e.x - s.x) * t, y: s.y + (e.y - s.y) * t };
    best = Math.min(best, Math.hypot(p.x - disc.x, p.y - disc.y) - disc.r);
  }
  return best;
}

/**
 * The control point of a curve from `s` to `e` that keeps `margin` px clear of every disc, or null
 * when the straight line already does. It bows away from the disc that blocks the most, further
 * each try; past a few tries it keeps the best it found.
 */
export function routeAround(s: Pt, e: Pt, discs: readonly Disc[], margin = 10): Pt | null {
  const worst = (c: Pt | null) => {
    let found: { disc: Disc; gap: number } | null = null;
    for (const disc of discs) {
      const gap = clearance(s, c, e, disc) - margin;
      if (gap < 0 && (!found || gap < found.gap)) found = { disc, gap };
    }
    return found;
  };
  let blocking = worst(null);
  if (!blocking) return null;
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const length = Math.hypot(dx, dy) || 1;
  // The side of the line the blocking disc is not on.
  const nx = -dy / length;
  const ny = dx / length;
  const side = (blocking.disc.x - s.x) * nx + (blocking.disc.y - s.y) * ny > 0 ? -1 : 1;
  const mid = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
  let best: { c: Pt; gap: number } | null = null;
  let offset = blocking.disc.r + margin;
  for (let tries = 0; tries < 6; tries++) {
    // A quadratic passes its control's half-way point at t = ½: twice the wanted bow.
    const c = { x: mid.x + 2 * side * nx * offset, y: mid.y + 2 * side * ny * offset };
    blocking = worst(c);
    if (!blocking) return c;
    if (!best || blocking.gap > best.gap) best = { c, gap: blocking.gap };
    offset += Math.max(12, -blocking.gap);
  }
  return best?.c ?? null;
}

import { expect, test } from "bun:test";
import { clearance, routeAround } from "./route";

test("a line with nothing in its way stays straight", () => {
  expect(routeAround({ x: 0, y: 0 }, { x: 400, y: 0 }, [{ x: 200, y: 120, r: 46 }])).toBeNull();
});

test("a line through another root bows around it, clear of it and of the others", () => {
  const s = { x: 0, y: 0 };
  const e = { x: 600, y: 0 };
  const roots = [
    { x: 300, y: 10, r: 46 },
    { x: 450, y: -150, r: 46 },
  ];
  const c = routeAround(s, e, roots, 10);
  expect(c).not.toBeNull();
  for (const root of roots) expect(clearance(s, c, e, root)).toBeGreaterThanOrEqual(10 - 0.5);
  // It bows away from the side the root leans to: the root sits a little below, the curve goes above.
  expect((c?.y ?? 0) < 0).toBe(true);
});

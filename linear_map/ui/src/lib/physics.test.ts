import { describe, expect, test } from "bun:test";
import { bounds, centre, drop, fit, focusBox, settled, step, tidy, world, zoomAt } from "./physics";

const seed = (id: string, x: number, y: number, r: number, parents: string[] = [], group = id, stiffness = 0.075) => ({ id, x, y, r, parents, group, stiffness });

function run(w: ReturnType<typeof world>, frames: number, held: string | null = null) {
  let motion = 0;
  for (let i = 0; i < frames; i++) motion = step(w, held);
  return motion;
}

describe("springs", () => {
  test("a task follows its root with a lag, and keeps its offset", () => {
    const w = world([seed("p", 0, 0, 46, [], "t", 0.045), seed("a", 80, 0, 5, ["p"], "t")]);
    const root = w.byId.get("p")!;
    const task = w.byId.get("a")!;
    root.off = { x: 300, y: 0 };
    step(w);
    expect(task.x).toBeLessThan(root.x + 80);
    run(w, 600);
    expect(root.x).toBeCloseTo(300, 0);
    expect(task.x - root.x).toBeCloseTo(80, 0);
  });

  test("a dropped bubble stays where it was put, and Tidy puts it back", () => {
    const w = world([seed("p", 0, 0, 46, [], "t", 0.045), seed("a", 80, 0, 5, ["p"], "t")]);
    const task = w.byId.get("a")!;
    task.x = -50;
    task.y = 120;
    drop(w, "a");
    run(w, 300);
    expect(task.x).toBeCloseTo(-50, 0);
    tidy(w);
    run(w, 400);
    expect(task.x).toBeCloseTo(80, 0);
  });

  test("a bubble the user moved earlier starts where it was put; a held one stays under the pointer", () => {
    const w = world([seed("a", 0, 0, 20, [], "a", 0.08)], { a: { x: 120, y: -40 } });
    expect(w.byId.get("a")!.x).toBe(120);
    const a = w.byId.get("a")!;
    a.x = 500;
    run(w, 50, "a");
    expect(a.x).toBe(500);
  });
});

describe("contacts", () => {
  test("bubbles of one tree never push each other; of two trees they part", () => {
    const same = world([seed("a", 0, 0, 10, [], "t", 0), seed("b", 5, 0, 10, [], "t", 0)]);
    run(same, 50);
    expect(same.byId.get("b")!.x).toBe(5);
    const two = world([seed("a", 0, 0, 10, [], "t", 0), seed("b", 5, 0, 10, [], "u", 0)]);
    run(two, 50);
    expect(two.byId.get("b")!.x - two.byId.get("a")!.x).toBeGreaterThanOrEqual(28 - 0.5);
  });
});

describe("settling and the view", () => {
  test("a still world is settled", () => {
    const w = world([seed("a", 0, 0, 20), seed("b", 100, 0, 20)]);
    expect(settled(run(w, 5), w.bodies.length)).toBe(true);
    w.byId.get("a")!.off = { x: 300, y: 0 };
    expect(settled(step(w), w.bodies.length)).toBe(false);
  });

  test("All fits everything, never above 100 %; load centres at 100 %", () => {
    const w = world([seed("a", -100, 0, 50), seed("b", 900, 0, 50)]);
    const box = bounds(w)!;
    expect(box).toEqual({ x: -150, y: -50, w: 1100, h: 100 });
    expect(fit(box, { w: 1000, h: 800 }).z).toBeLessThan(1);
    expect(fit({ x: 0, y: 0, w: 10, h: 10 }, { w: 1000, h: 800 }).z).toBe(1);
    expect(centre(box, { w: 1000, h: 800 })).toEqual({ x: 500 - 400, y: 400, z: 1 });
  });

  test("zoom stays between 20 and 220 % and keeps the point under the pointer", () => {
    const view = zoomAt({ x: 0, y: 0, z: 1 }, { x: 100, y: 100 }, 5);
    expect(view.z).toBe(2.2);
    expect((100 - view.x) / view.z).toBeCloseTo(100, 5);
    expect(zoomAt({ x: 0, y: 0, z: 1 }, { x: 0, y: 0 }, 0.05).z).toBe(0.2);
  });
});

describe("the load view's focus", () => {
  const bodies = [
    { id: "user:you", x: 0, y: 0, r: 32 },
    { id: "project:a", x: 0, y: -300, r: 46 },
    { id: "task:A-1", x: 0, y: -400, r: 11 },
    { id: "project:far", x: 2000, y: 2000, r: 46 },
  ];
  const groups: Record<string, string> = { "task:A-1": "project:a" };
  test("you and your projects with their tasks when they fit, never the rest", () => {
    const box = focusBox(bodies, (id) => groups[id], "user:you", new Set(["project:a"]), { w: 1000, h: 800 });
    expect(box).toEqual({ x: -46, y: -411, w: 92, h: 443 });
  });
  test("you alone when your projects do not fit; nothing without you", () => {
    expect(focusBox(bodies, (id) => groups[id], "user:you", new Set(["project:a", "project:far"]), { w: 1000, h: 800 })).toEqual({ x: -32, y: -32, w: 64, h: 64 });
    expect(focusBox(bodies.slice(1), () => undefined, "user:you", new Set(), { w: 1000, h: 800 })).toBeNull();
  });
});

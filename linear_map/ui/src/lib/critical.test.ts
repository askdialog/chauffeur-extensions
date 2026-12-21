import { describe, expect, test } from "bun:test";
import { criticalPath, criticalPaths, criticalSet, toDo } from "./critical";
import { issue } from "./fixtures";

describe("criticalPath", () => {
  test("the longest chain of tasks to do", () => {
    const issues = [
      issue("ENG-1", { blocks: ["ENG-2", "ENG-4"] }),
      issue("ENG-2", { blocks: ["ENG-3"] }),
      issue("ENG-3"),
      issue("ENG-4"),
    ];
    expect(criticalPath(issues)).toEqual(["ENG-1", "ENG-2", "ENG-3"]);
  });

  test("completed tasks weigh nothing but still link, and are trimmed at the ends", () => {
    const done = { state_type: "completed" as const };
    const issues = [
      issue("ENG-1", { ...done, blocks: ["ENG-2"] }),
      issue("ENG-2", { blocks: ["ENG-3"] }),
      issue("ENG-3", { ...done, blocks: ["ENG-4"] }),
      issue("ENG-4"),
      issue("ENG-5", { blocks: ["ENG-6"] }),
      issue("ENG-6", done),
    ];
    expect(criticalPath(issues)).toEqual(["ENG-2", "ENG-3", "ENG-4"]);
  });

  test("ties: Linear's higher priority, then identifier", () => {
    const urgent = [issue("ENG-1", { blocks: ["ENG-2"] }), issue("ENG-2"), issue("ENG-3", { blocks: ["ENG-4"], priority: 1 }), issue("ENG-4")];
    expect(criticalPath(urgent)).toEqual(["ENG-3", "ENG-4"]);
    const same = [issue("ENG-3", { blocks: ["ENG-4"] }), issue("ENG-4"), issue("ENG-1", { blocks: ["ENG-2"] }), issue("ENG-2")];
    expect(criticalPath(same)).toEqual(["ENG-1", "ENG-2"]);
  });

  test("a cycle ends, and nothing left to do gives no path", () => {
    const cycle = [issue("ENG-1", { blocks: ["ENG-2"] }), issue("ENG-2", { blocks: ["ENG-1"] })];
    expect(criticalPath(cycle).length).toBe(2);
    expect(criticalPath([issue("ENG-1", { state_type: "completed" })])).toEqual([]);
    expect(criticalPath([])).toEqual([]);
  });
});

describe("criticalPaths", () => {
  test("one per milestone row, sub-issues left in their parent", () => {
    const issues = [
      issue("ENG-1", { milestone: "m1", blocks: ["ENG-2"] }),
      issue("ENG-2", { milestone: "m1" }),
      issue("ENG-3", { milestone: "m1", parent: "ENG-1" }),
      issue("ENG-4", { milestone: null }),
    ];
    const paths = criticalPaths(issues);
    expect(paths.get("m1")).toEqual(["ENG-1", "ENG-2"]);
    expect(paths.get(null)).toEqual(["ENG-4"]);
    expect([...criticalSet(issues)].sort()).toEqual(["ENG-1", "ENG-2", "ENG-4"]);
    expect(toDo(["ENG-1", "ENG-2"], new Map(issues.map((i) => [i.identifier, i])))).toBe(2);
  });
});

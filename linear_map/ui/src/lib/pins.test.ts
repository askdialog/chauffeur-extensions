import { describe, expect, test } from "bun:test";
import { movePin, readPins, shortcutOf, withoutPin, withPin } from "./pins";

const a = { kind: "project" as const, id: "a", title: "A" };
const b = { kind: "task" as const, id: "B-1", title: "B" };

describe("pins", () => {
  test("pinning twice keeps one, unpinning removes it", () => {
    expect(withPin(withPin([], a), a)).toEqual([a]);
    expect(withoutPin([a, b], "task", "B-1")).toEqual([a]);
  });

  test("moving keeps the pin within the list, the ⌘n follows the order", () => {
    expect(movePin([a, b], 1, -1)).toEqual([b, a]);
    expect(movePin([a, b], 1, 1)).toEqual([a, b]);
    expect(shortcutOf([b, a], "project", "a")).toBe(2);
    expect(shortcutOf([a], "task", "x")).toBeNull();
  });

  test("what the engine gives back is checked", () => {
    expect(readPins([a, { kind: "milestone", id: "m" }, null, { kind: "task", id: "C-1" }])).toEqual([a, { kind: "task", id: "C-1", title: "C-1" }]);
    expect(readPins("nope")).toEqual([]);
  });
});

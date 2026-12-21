import { describe, expect, test } from "bun:test";
import { chat, issue, pr, workspace } from "./fixtures";
import { changedInLinear, changedKeys, debounceKeys, signature } from "./live";
import { blockedBy, taskStatus } from "./status";

describe("signature", () => {
  test("changes with a chat's status, a PR's state or the Board, not otherwise", () => {
    const ws = workspace("w", ["A-1"]);
    const base = signature(ws, [chat("c", "w", "working")], [pr()]);
    expect(signature(ws, [chat("c", "w", "working"), chat("x", "other", "idle")], [pr()])).toBe(base);
    expect(signature(ws, [chat("c", "w", "needs_input")], [pr()])).not.toBe(base);
    expect(signature(ws, [chat("c", "w", "working")], [pr({ state: "MERGED" })])).not.toBe(base);
    expect(signature(workspace("w", ["A-1"], { board_progress: { done: 1, total: 3 } }), [chat("c", "w", "working")], [pr()])).not.toBe(base);
  });

  test("changed keys include new and removed ones", () => {
    expect(changedKeys(new Map([["a", "1"], ["b", "1"]]), new Map([["a", "1"], ["b", "2"], ["c", "1"]]))).toEqual(["b", "c"]);
    expect(changedKeys(new Map([["a", "1"]]), new Map())).toEqual(["a"]);
  });
});

describe("debounceKeys", () => {
  test("runs once after the last call, with every key asked", () => {
    const timers: Array<() => void> = [];
    const fake = {
      setTimeout: ((fn: () => void) => {
        timers.push(fn);
        return timers.length as unknown as ReturnType<typeof setTimeout>;
      }) as unknown as typeof setTimeout,
      clearTimeout: ((id: number) => {
        timers[id - 1] = () => {};
      }) as unknown as typeof clearTimeout,
    };
    const runs: string[][] = [];
    const ask = debounceKeys((keys) => runs.push(keys.sort()), 2000, fake);
    ask(["p1"]);
    ask(["p2", "p1"]);
    for (const fn of timers) fn();
    expect(runs).toEqual([["p1", "p2"]]);
  });
});

describe("changedInLinear", () => {
  test("a later updatedAt in Linear than the one read, with a second's leeway", () => {
    expect(changedInLinear({ updated_at: "2026-12-01T10:00:00.000Z" }, "2026-12-01T10:05:00.000Z")).toBe(true);
    expect(changedInLinear({ updated_at: "2026-12-01T10:00:00.000Z" }, "2026-12-01T10:00:00.500Z")).toBe(false);
    expect(changedInLinear({ updated_at: undefined }, "2026-12-01T10:05:00.000Z")).toBe(false);
    expect(changedInLinear({ updated_at: "2026-12-01T10:00:00.000Z" }, null)).toBe(false);
  });

  test("a task's status says so from its workspace's ticket", () => {
    const one = issue("A-1", { updated_at: "2026-12-02T00:00:00Z" });
    const ws = workspace("w", [], { tickets: [{ identifier: "A-1", title: "t", url: null, updated_at: "2026-12-01T00:00:00Z" }] });
    const context = { workspaces: [ws], chats: [chat("c", "w", "working")], prs: {}, issues: new Map([["A-1", one]]), blockers: blockedBy([one]) };
    expect(taskStatus(one, context).changed).toBe(true);
  });
});

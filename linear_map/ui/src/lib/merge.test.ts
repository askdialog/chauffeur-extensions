import { describe, expect, test } from "bun:test";
import { pr } from "./fixtures";
import { defaultMethod, mergeOrder, methodsOf, readyToMerge } from "./merge";

describe("readyToMerge", () => {
  test("open PRs passing, mergeable and approved or without review", () => {
    expect(readyToMerge([pr()])).toBe(true);
    expect(readyToMerge([pr({ review_decision: "APPROVED" })])).toBe(true);
    expect(readyToMerge([pr({ review_decision: "REVIEW_REQUIRED" })])).toBe(false);
    expect(readyToMerge([pr({ checks: "PENDING" })])).toBe(false);
    expect(readyToMerge([pr({ is_draft: true })])).toBe(false);
    expect(readyToMerge([pr({ mergeable: "CONFLICTING" })])).toBe(false);
    expect(readyToMerge([pr({ state: "MERGED" })])).toBe(false);
    expect(readyToMerge([])).toBe(false);
  });
});

describe("mergeOrder", () => {
  test("a blocker before what it blocks, then priority, then identifier", () => {
    const items = [
      { identifier: "A-3", priority: 1 },
      { identifier: "A-1", priority: 4 },
      { identifier: "A-2", priority: 2 },
      { identifier: "A-10", priority: 2 },
    ];
    const blocked = new Map([["A-3", ["A-1"]]]);
    expect(mergeOrder(items, blocked).map((i) => i.identifier)).toEqual(["A-2", "A-10", "A-1", "A-3"]);
  });

  test("a cycle is broken rather than lost", () => {
    const items = [
      { identifier: "A-1", priority: 0 },
      { identifier: "A-2", priority: 0 },
    ];
    const blocked = new Map([
      ["A-1", ["A-2"]],
      ["A-2", ["A-1"]],
    ]);
    expect(mergeOrder(items, blocked)).toHaveLength(2);
  });
});

describe("methods", () => {
  test("squash when every PR allows it, else what they share", () => {
    expect(defaultMethod([pr()])).toBe("squash");
    expect(defaultMethod([pr({ merge_methods: ["merge", "rebase"] }), pr({ merge_methods: ["rebase"] })])).toBe("rebase");
    expect(methodsOf([pr({ merge_methods: ["squash", "merge"] }), pr({ merge_methods: ["merge"] })])).toEqual(["merge"]);
  });
});

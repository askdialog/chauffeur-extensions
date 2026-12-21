import { describe, expect, test } from "bun:test";
import { pr } from "./fixtures";
import { failuresOf, followupMessage, followupPlan, followupToast, readFollowups } from "./followups";

describe("failuresOf", () => {
  test("an open PR's failing checks and requested changes, nothing else", () => {
    const found = failuresOf("w", [
      pr({ number: 4n, checks: "FAILURE", review_decision: "CHANGES_REQUESTED" }),
      pr({ number: 5n, checks: "PENDING" }),
      pr({ number: 6n, checks: "FAILURE", state: "MERGED" }),
      pr({ number: null, checks: "FAILURE" }),
    ]);
    expect(found.map((f) => f.key)).toEqual(["w|shop|4|ci", "w|shop|4|review"]);
  });
});

describe("followupPlan", () => {
  const ci = failuresOf("w", [pr({ number: 4n, checks: "FAILURE" })]);

  test("a new failure is sent once, never twice while it lasts", () => {
    const first = followupPlan({ active: {}, failing: ci, waiting: new Set() });
    expect(first.send.map((f) => f.key)).toEqual(["w|shop|4|ci"]);
    const again = followupPlan({ active: first.active, failing: ci, waiting: new Set() });
    expect(again.send).toEqual([]);
  });

  test("over, then back: told again", () => {
    const told = followupPlan({ active: {}, failing: ci, waiting: new Set() }).active;
    const over = followupPlan({ active: told, failing: [], waiting: new Set() });
    expect(over.active).toEqual({});
    expect(followupPlan({ active: over.active, failing: ci, waiting: new Set() }).send.length).toBe(1);
  });

  test("an agent waiting on the user is told once it no longer waits", () => {
    const waiting = followupPlan({ active: {}, failing: ci, waiting: new Set(["w"]) });
    expect(waiting.send).toEqual([]);
    expect(waiting.active).toEqual({});
    expect(followupPlan({ active: waiting.active, failing: ci, waiting: new Set() }).send.length).toBe(1);
  });

  test("the messages, the toast, and the engine's value", () => {
    expect(followupMessage({ kind: "ci", number: 4, repo: "shop" })).toBe(
      "The CI of your PR #4 (shop) fails: read the failing checks with `gh pr checks 4` and their logs, fix them, push, and check the CI again.",
    );
    expect(followupMessage({ kind: "review", number: 4, repo: "shop" })).toContain("`gh pr view 4 --comments`");
    expect(followupToast("ENG-418", "ci")).toBe("ENG-418: CI failure sent to its agent");
    expect(readFollowups(null)).toEqual({ enabled: true, active: {} });
    expect(readFollowups({ enabled: false })).toEqual({ enabled: false, active: {} });
  });
});

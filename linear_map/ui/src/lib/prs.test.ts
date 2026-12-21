import { describe, expect, test } from "bun:test";
import type { PrInfo } from "@chauffeur/protocol";
import { github, prSummary, shortNumber } from "./prs";

const pr = (extra: Partial<PrInfo>): PrInfo =>
  ({
    repo: "shop",
    group: null,
    branch: "eng-412-cards",
    base_branch: "main",
    ahead: 3,
    dirty: false,
    number: null,
    pr_base_branch: null,
    url: null,
    state: null,
    title: null,
    is_draft: false,
    checks: null,
    review_decision: null,
    mergeable: null,
    merge_methods: [],
    ...extra,
  }) as PrInfo;

test("one PR: its number, CI, review and what stands out", () => {
  const s = prSummary([pr({ number: 123 as never, url: "u", state: "OPEN", checks: "FAILURE", review_decision: "APPROVED", mergeable: "CONFLICTING" })]);
  expect(s).toMatchObject({ label: "#123", ci: "failure", review: "approved", flag: "Conflicts", url: "u" });
  expect(prSummary([pr({ number: 7 as never, state: "MERGED", checks: "FAILURE" })])).toMatchObject({ label: "#7", flag: "Merged", ci: null });
  expect(prSummary([pr({ number: 8 as never, state: "OPEN", is_draft: true, checks: "PENDING" })])).toMatchObject({ flag: "Draft", ci: "pending" });
});

test("several PRs: their count and the worst of the open ones", () => {
  const s = prSummary([
    pr({ repo: "a", number: 1 as never, state: "OPEN", checks: "SUCCESS", review_decision: "APPROVED" }),
    pr({ repo: "b", number: 2 as never, state: "OPEN", checks: "PENDING", review_decision: "CHANGES_REQUESTED" }),
    pr({ repo: "c", number: 3 as never, state: "MERGED" }),
  ]);
  expect(s).toMatchObject({ label: "3 PRs", ci: "pending", review: "changes", flag: null });
  expect(s?.items.map((item) => item.number)).toEqual([1, 2, 3]);
});

test("before any PR: the branch's commits, else nothing", () => {
  expect(prSummary([pr({ ahead: 1 })])?.label).toBe("1 commit");
  expect(prSummary([pr({ ahead: 4 })])?.label).toBe("4 commits");
  expect(prSummary([pr({ ahead: 0 })])).toBeNull();
  expect(prSummary(undefined)).toBeNull();
});

test("a bubble's number is its identifier's", () => {
  expect(shortNumber("ENG-412")).toBe("412");
  expect(shortNumber("new:abc")).toBe("new:");
});

describe("the GitHub icon", () => {
  test("its state at a glance, for one PR", () => {
    expect(github(undefined)).toMatchObject({ state: "none", title: "No pull request yet" });
    expect(github([pr({ ahead: 3, branch: "eng-1" })])).toMatchObject({ state: "none", title: "3 commits on eng-1, no PR" });
    expect(github([pr({ number: 1 as never, state: "OPEN", checks: "FAILURE" })]).state).toBe("failing");
    expect(github([pr({ number: 1 as never, state: "OPEN", checks: "SUCCESS", mergeable: "CONFLICTING" })]).state).toBe("conflicts");
    expect(github([pr({ number: 1 as never, state: "OPEN", checks: "SUCCESS" })]).state).toBe("passing");
    expect(github([pr({ number: 1 as never, state: "OPEN", checks: "PENDING" })]).state).toBe("pending");
    expect(github([pr({ number: 1 as never, state: "OPEN", checks: null })]).state).toBe("pending");
    expect(github([pr({ number: 1 as never, state: "MERGED" })]).state).toBe("merged");
    expect(github([pr({ number: 1 as never, state: "OPEN", is_draft: true, checks: "PENDING" })]).state).toBe("draft");
  });

  test("several PRs: the worst open one, merged once every one merged; a line each", () => {
    const g = github([
      pr({ repo: "a", number: 1 as never, state: "OPEN", checks: "SUCCESS", review_decision: "APPROVED" }),
      pr({ repo: "b", number: 2 as never, state: "OPEN", checks: "FAILURE" }),
      pr({ repo: "c", number: 3 as never, state: "MERGED" }),
    ]);
    expect(g.state).toBe("failing");
    expect(g.title.split("\n")[0]).toBe("#1 a · CI passing · Approved");
    expect(github([pr({ number: 1 as never, state: "MERGED" }), pr({ repo: "b", number: 2 as never, state: "MERGED" })]).state).toBe("merged");
  });
});

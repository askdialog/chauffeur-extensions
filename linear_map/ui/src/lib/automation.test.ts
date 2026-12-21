import { describe, expect, test } from "bun:test";
import type { LinearGraphIssue, PrInfo, WorkspaceInfo } from "@chauffeur/protocol";
import { candidates, cleared, NO_AUTOMATION, readAutomation, startedText } from "./automation";
import { issue, pr, workspace } from "./fixtures";
import { blockedBy } from "./status";

function context(issues: LinearGraphIssue[], automation = NO_AUTOMATION, workspaces: WorkspaceInfo[] = [], prs: Record<string, PrInfo[]> = {}) {
  return {
    automation,
    issues: new Map(issues.map((one) => [one.identifier, one])),
    blockers: blockedBy(issues),
    workspaceOf: (identifier: string) => workspaces.find((w) => w.tickets.some((t) => t.identifier === identifier)) ?? null,
    prs,
  };
}

describe("cleared", () => {
  test("a blocker done in Linear, or whose PRs all merged, no longer holds its task", () => {
    expect(cleared(issue("A-1", { state_type: "completed" }), [])).toBe("A-1 done");
    expect(cleared(issue("A-1", { state_type: "started" }), [pr({ state: "MERGED" })])).toBe("A-1 merged");
    expect(cleared(issue("A-1", { state_type: "started" }), [pr({ state: "MERGED" }), pr({ state: "OPEN", repo: "api" })])).toBeNull();
    expect(cleared(issue("A-1", { state_type: "started" }), [])).toBeNull();
    expect(cleared(undefined, [])).toBeNull();
  });
});

describe("candidates", () => {
  const blocker = issue("A-1", { blocks: ["A-2"], state_type: "started" });
  const held = issue("A-2", { milestone: "m" });

  test("a task asked for starts once its blocker's PR merged, saying why", () => {
    const automation = { ...NO_AUTOMATION, tasks: { "A-2": { project: "p" } } };
    expect(candidates(context([blocker, held], automation))).toEqual([]);
    const ws = workspace("w1", ["A-1"]);
    const found = candidates(context([blocker, held], automation, [ws], { w1: [pr({ state: "MERGED" })] }));
    expect(found.map((c) => c.issue.identifier)).toEqual(["A-2"]);
    expect(startedText(found[0])).toBe("A-2 started: A-1 merged");
  });

  test("a milestone asked for starts each of its ready tasks, never one started already", () => {
    const free = issue("A-3", { milestone: "m" });
    const automation = { ...NO_AUTOMATION, milestones: { m: { project: "p" } } };
    expect(candidates(context([blocker, held, free], automation)).map((c) => c.issue.identifier)).toEqual(["A-3"]);
    expect(candidates(context([blocker, held, free], { ...automation, started: { "A-3": "t" } }))).toEqual([]);
    expect(candidates(context([blocker, held, free], automation, [workspace("w", ["A-3"])]))).toEqual([]);
    expect(candidates(context([blocker, held, issue("A-3", { milestone: "m", state_type: "started" })], automation))).toEqual([]);
  });

  test("an engine value of another shape reads as no automation", () => {
    expect(readAutomation(null)).toEqual(NO_AUTOMATION);
    expect(readAutomation({ tasks: [], started: { "A-1": "t" } }).started).toEqual({ "A-1": "t" });
  });
});

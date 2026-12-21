import { describe, expect, test } from "bun:test";
import { chat, issue, workspace } from "./fixtures";
import { agentKind, blockedBy, needsYou, priorityRank, taskStatus, wireProgress } from "./status";

function context(issues = [issue("A-1")], workspaces = [] as ReturnType<typeof workspace>[], chats = [] as ReturnType<typeof chat>[]) {
  return { workspaces, chats, prs: {}, issues: new Map(issues.map((one) => [one.identifier, one])), blockers: blockedBy(issues) };
}

describe("taskStatus", () => {
  test("a task nothing blocks and nobody works on is ready", () => {
    expect(taskStatus(issue("A-1"), context()).kind).toBe("ready");
  });

  test("an open blocker holds a task back, a done one does not", () => {
    const blocker = issue("A-1", { blocks: ["A-2"] });
    const held = issue("A-2");
    expect(taskStatus(held, context([blocker, held])).kind).toBe("blocked");
    expect(taskStatus(held, context([blocker, held])).blockers).toEqual(["A-1"]);
    const done = issue("A-1", { blocks: ["A-2"], state_type: "completed" });
    expect(taskStatus(held, context([done, held])).kind).toBe("ready");
  });

  test("the agent's chats say whether it runs, waits for its user or is paused", () => {
    const one = issue("A-1");
    const ws = workspace("w", ["A-1"]);
    expect(taskStatus(one, context([one], [ws], [chat("c", "w", "working")])).kind).toBe("working");
    expect(taskStatus(one, context([one], [ws], [chat("c", "w", "working"), chat("d", "w", "needs_input")])).kind).toBe("you");
    expect(taskStatus(one, context([one], [ws], [chat("c", "w", "idle")])).kind).toBe("idle");
  });

  test("an archived workspace serves no task", () => {
    const one = issue("A-1");
    const ws = workspace("w", ["A-1"], { state: "archived" });
    expect(taskStatus(one, context([one], [ws], [chat("c", "w", "working")])).kind).toBe("ready");
  });

  test("done in Linear wins over everything", () => {
    const one = issue("A-1", { state_type: "completed" });
    expect(taskStatus(one, context([one], [workspace("w", ["A-1"])], [chat("c", "w", "working")])).kind).toBe("done");
  });
});

describe("agentKind", () => {
  test("a failing PR shows once no chat runs or asks", () => {
    const pr = { state: "OPEN", checks: "FAILURE" } as never;
    expect(agentKind([chat("c", "w", "idle")], [pr])).toBe("ci");
    expect(agentKind([chat("c", "w", "working")], [pr])).toBe("working");
    expect(agentKind([], [])).toBeNull();
  });
});

describe("needsYou", () => {
  test("tasks waiting for the user come by Linear priority, none last", () => {
    const you = (identifier: string, priority: number) => ({ issue: issue(identifier, { priority }), status: { kind: "you" as const, workspace: null, board: null, blockers: [], changed: false } });
    const running = { issue: issue("A-9", { priority: 1 }), status: { kind: "working" as const, workspace: null, board: null, blockers: [], changed: false } };
    const order = needsYou([you("A-3", 0), you("A-2", 3), running, you("A-1", 1)]).map((task) => task.issue.identifier);
    expect(order).toEqual(["A-1", "A-2", "A-3"]);
    expect(priorityRank(0)).toBeGreaterThan(priorityRank(4));
  });
});

describe("wireProgress", () => {
  test("a done blocker fills its wire, a running one by its Board", () => {
    expect(wireProgress(issue("A-1", { state_type: "completed" }), undefined)).toBe(1);
    expect(wireProgress(issue("A-1"), { kind: "working", workspace: null, board: { done: 1, total: 4 }, blockers: [], changed: false })).toBe(0.25);
    expect(wireProgress(undefined, undefined)).toBe(0);
  });
});

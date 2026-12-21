import { expect, test } from "bun:test";
import { projectPhase, promptFor, routeOf, sendingLine, suggestionsFor, taskList, taskPhase, typedRoute } from "./suggestions";

const mine = { kind: "task" as const, mine: true, agent: false, exploration: false };

test("a task's phase: done in Linear, started in Linear or with a workspace, else not started", () => {
  expect(taskPhase({ state_type: "completed" }, true)).toBe("done");
  expect(taskPhase({ state_type: "canceled" }, false)).toBe("done");
  expect(taskPhase({ state_type: "started" }, false)).toBe("started");
  expect(taskPhase({ state_type: "unstarted" }, true)).toBe("started");
  expect(taskPhase({ state_type: "backlog" }, false)).toBe("not_started");
  expect(taskPhase({ state_type: "triage" }, false)).toBe("not_started");
});

test("a project's phase: every task finished, some begun, or none", () => {
  expect(projectPhase([{ state_type: "completed" }, { state_type: "canceled" }])).toBe("done");
  expect(projectPhase([{ state_type: "completed" }, { state_type: "unstarted" }])).toBe("started");
  expect(projectPhase([{ state_type: "unstarted" }, { state_type: "backlog" }])).toBe("not_started");
  expect(projectPhase([{ state_type: "unstarted" }], true)).toBe("started");
  expect(projectPhase([])).toBe("not_started");
});

test("suggestions by phase, worded after the selection, the first one primary", () => {
  const labels = (s: ReturnType<typeof suggestionsFor>) => s.map((one) => `${one.label}${one.primary ? "*" : ""}`);
  expect(labels(suggestionsFor(mine, "not_started"))).toEqual(["Start the task*", "Explain this task"]);
  expect(labels(suggestionsFor(mine, "started"))).toEqual(["Continue the task*", "What's the current state?"]);
  expect(labels(suggestionsFor(mine, "done"))).toEqual(["What's the current state?*", "Explain this task"]);
  const project = { kind: "project" as const, mine: true, agent: false, exploration: false };
  expect(labels(suggestionsFor(project, "not_started"))).toEqual(["Start the tasks*", "Explain this project"]);
  expect(labels(suggestionsFor(project, "started"))).toEqual(["Continue the project*", "What's the current state?"]);
});

test("a colleague's task gets the questions only, never Start or Continue", () => {
  const mate = { ...mine, mine: false };
  for (const phase of ["not_started", "started", "done"] as const) {
    expect(suggestionsFor(mate, phase).every((one) => one.kind === "explain" || one.kind === "state")).toBe(true);
    expect(suggestionsFor(mate, phase).every((one) => one.route === "exploration")).toBe(true);
  }
  expect(typedRoute(mate, "started")).toBe("exploration");
});

test("routes: the agent on it first, else an exploration for questions, a workspace or the project's agent for work", () => {
  expect(routeOf("explain", mine)).toBe("exploration");
  expect(routeOf("explain", { ...mine, exploration: true })).toBe("chat");
  expect(routeOf("state", { ...mine, agent: true })).toBe("chat");
  expect(routeOf("start", mine)).toBe("workspace");
  expect(routeOf("continue", mine)).toBe("workspace");
  expect(routeOf("continue", { ...mine, agent: true })).toBe("chat");
  // An exploration answers questions; work still needs a workspace.
  expect(routeOf("continue", { ...mine, exploration: true })).toBe("workspace");
  const project = { kind: "project" as const, mine: true, agent: false, exploration: false };
  expect(routeOf("start", project)).toBe("start_ready");
  expect(routeOf("continue", project)).toBe("project_agent");
  expect(routeOf("continue", { ...project, agent: true })).toBe("chat");
});

test("typed text and the line that says what it does", () => {
  expect(typedRoute(mine, "not_started")).toBe("workspace");
  expect(typedRoute(mine, "done")).toBe("exploration");
  expect(typedRoute({ ...mine, kind: "project" }, "started")).toBe("project_agent");
  expect(sendingLine(mine, "not_started", "ENG-412")).toContain("new workspace");
  expect(sendingLine(mine, "done", "ENG-412")).toContain("read-only exploration about ENG-412");
  expect(sendingLine({ ...mine, kind: "project" }, "started", "Checkout")).toContain("project's agent");
});

test("prompts name what they are about and what to find", () => {
  const about = { identifier: "ENG-412", title: "Variant cards" };
  expect(promptFor("explain", "task", about)).toContain("Explain ENG-412 (Variant cards)");
  expect(promptFor("state", "task", about)).toContain("what blocks it");
  expect(promptFor("continue", "task", about)).toBe("Continue ENG-412: read the Board and tickets.md, then pick up the next step.");
  expect(promptFor("continue", "task", about, true)).toContain("its branch already holds work");
  const list = taskList(
    [
      { identifier: "A-1", title: "One", state: "Done", milestone: "m" },
      { identifier: "A-2", title: "Two", state: "Todo", milestone: null },
    ],
    [{ id: "m", name: "First" }],
  );
  expect(list).toBe("First:\n- A-1 One (Done)\nNo milestone:\n- A-2 Two (Todo)");
  expect(promptFor("explain", "project", { title: "Checkout", url: "u", list })).toContain('the project "Checkout" (u)');
});

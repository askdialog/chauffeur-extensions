import { expect, test } from "bun:test";
import type { LinearProjectSummary } from "@chauffeur/protocol";
import { livePins, multitaskColumns, readHidden, withHidden, withoutHidden } from "./mine";

const project = (id: string): LinearProjectSummary => ({
  id,
  name: `Project ${id}`,
  url: "",
  status: "In Progress",
  status_type: "started",
  progress: 0,
  target_date: null,
  lead: null,
  lead_id: null,
  lead_avatar_url: null,
});

test("Live shows the pins first, then my projects neither pinned nor hidden, in Linear's order", () => {
  const pins = [
    { kind: "task" as const, id: "ENG-1", title: "A task" },
    { kind: "project" as const, id: "b", title: "B" },
  ];
  const live = livePins(pins, [project("a"), project("b"), project("c"), project("d")], ["c"]);
  expect(live.map((pin) => `${pin.kind}:${pin.id}`)).toEqual(["task:ENG-1", "project:b", "project:a", "project:d"]);
  expect(livePins([], null, [])).toEqual([]);
});

test("hiding is kept once, shown again on demand, and only strings are read back", () => {
  expect(withHidden(withHidden([], "a"), "a")).toEqual(["a"]);
  expect(withoutHidden(["a", "b"], "a")).toEqual(["b"]);
  expect(readHidden(["a", 3, null, "b"])).toEqual(["a", "b"]);
  expect(readHidden("x")).toEqual([]);
});

test("Multitasks without pins shows my projects with an agent, then the lone tasks with one", () => {
  const live = [
    { kind: "project" as const, id: "a", title: "A" },
    { kind: "project" as const, id: "b", title: "B" },
  ];
  const tasks = [
    { identifier: "ENG-1", title: "one", project: "b", agent: true },
    { identifier: "ENG-2", title: "two", project: "a", agent: false },
    { identifier: "ENG-3", title: "three", project: null, agent: true },
    { identifier: "ENG-4", title: "four", project: null, agent: false },
  ];
  expect(multitaskColumns([], live, tasks).map((pin) => `${pin.kind}:${pin.id}`)).toEqual(["project:b", "task:ENG-3"]);
  // With pins: the pins first, then what has agents, never twice.
  const pins = [{ kind: "task" as const, id: "ENG-3", title: "three" }];
  expect(multitaskColumns(pins, live, tasks).map((pin) => `${pin.kind}:${pin.id}`)).toEqual(["task:ENG-3", "project:b"]);
});

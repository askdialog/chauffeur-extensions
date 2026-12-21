import { describe, expect, test } from "bun:test";
import type { LinearGraphIssue, LinearProjectGraph } from "@chauffeur/protocol";
import { buildScene, initials, inWindow, litFor, radial, ringRadii, type SceneInput, TREE, treeOf, type Viewer, waitingFor } from "./bubbles";
import { issue, workspace } from "./fixtures";
import type { TaskStatus } from "./status";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const CYCLE = { id: "c", number: 12, starts_at: "2026-12-10T00:00:00Z", ends_at: "2026-12-24T00:00:00Z" };
const ME: Viewer = { id: "me", name: "Ada Lovelace", avatar: null };

function status(kind: TaskStatus["kind"], ws = false): TaskStatus {
  return { kind, workspace: ws ? workspace("w", []) : null, board: null, blockers: [], changed: false };
}

function graph(id: string, issues: LinearGraphIssue[], extra: Partial<LinearProjectGraph["project"]> = {}, milestones: LinearProjectGraph["milestones"] = []): LinearProjectGraph {
  return {
    project: { id, name: `Project ${id}`, url: "", status: null, status_type: null, progress: 0, target_date: null, lead: null, lead_id: null, lead_avatar_url: null, ...extra },
    milestones,
    issues,
    truncated: false,
  };
}

function input(extra: Partial<SceneInput>): SceneInput {
  return { graphs: [], lone: [], statuses: new Map(), viewer: ME, window: "cycle", now: NOW, repos: () => ["shop"], ...extra };
}

describe("the time window", () => {
  const open = (extra: Partial<LinearGraphIssue> = {}) => ({ issue: issue("A-1", extra), status: status("ready") });
  test("Now, This cycle, Last 7 days", () => {
    expect(inWindow(open(), "now", NOW, true)).toBe(false);
    expect(inWindow({ issue: issue("A-1"), status: status("working", true) }, "now", NOW, true)).toBe(true);
    expect(inWindow(open({ cycle: CYCLE }), "cycle", NOW, true)).toBe(true);
    expect(inWindow(open({ state_type: "completed", completed_at: "2026-12-01T00:00:00Z" }), "week", NOW, true)).toBe(false);
  });
});

describe("people", () => {
  test("initials", () => {
    expect(initials("Grace Hopper")).toBe("GH");
    expect(initials("Jean-Luc")).toBe("JL");
  });
});

describe("a project's tree", () => {
  test("a task nothing blocks is on ring 1; a blocked one, one ring past the latest of its blockers", () => {
    // A → B → D, C → D: D waits for two, B is the later one.
    const tree = treeOf([issue("A", { blocks: ["B"] }), issue("B", { blocks: ["D"] }), issue("C", { blocks: ["D"] }), issue("D")]);
    expect([tree.level.get("A"), tree.level.get("B"), tree.level.get("C"), tree.level.get("D")]).toEqual([1, 2, 1, 3]);
    expect(tree.parent.get("D")).toBe("B");
    expect(tree.parent.get("B")).toBe("A");
    expect(tree.parent.get("A")).toBeNull();
  });

  test("of two blockers on the same ring, the task hangs from the one Linear lists last", () => {
    const tree = treeOf([issue("A", { blocks: ["C"] }), issue("B", { blocks: ["C"] }), issue("C")]);
    expect(tree.level.get("C")).toBe(2);
    expect(tree.parent.get("C")).toBe("B");
  });

  test("a cycle is broken, never infinite", () => {
    const tree = treeOf([issue("X", { blocks: ["Y"] }), issue("Y", { blocks: ["X"] })]);
    expect(tree.level.size).toBe(2);
    const parents = [tree.parent.get("X"), tree.parent.get("Y")];
    expect(parents.filter((p) => p === null).length).toBeGreaterThanOrEqual(1);
  });

  test("each branch gets a share of the circle in proportion to the tasks it carries", () => {
    // Root → A (with 3 below it) and B alone: A's branch weighs 4, B's 1.
    const angles = radial(
      [
        { id: "A", parent: null },
        { id: "A1", parent: "A" },
        { id: "A2", parent: "A" },
        { id: "A3", parent: "A2" },
        { id: "B", parent: null },
      ],
      0,
    );
    expect(angles.get("A")).toBeCloseTo((360 * 4) / 5 / 2, 5);
    expect(angles.get("B")).toBeCloseTo((360 * 4) / 5 + 360 / 5 / 2, 5);
    // Inside A's share (0°–288°): A1 weighs 1, A2 two.
    expect(angles.get("A1")).toBeCloseTo(288 / 3 / 2, 5);
    expect(angles.get("A2")).toBeCloseTo(288 / 3 + (288 * 2) / 3 / 2, 5);
    expect(angles.get("A3")).toBe(angles.get("A2"));
  });
});

describe("the scene", () => {
  const g = graph(
    "p",
    [
      issue("P-1", { blocks: ["P-2"], state_type: "completed", completed_at: "2026-12-12T00:00:00Z", assignee: "Ada", assignee_id: "me" }),
      issue("P-2", { blocks: ["P-3", "P-4"], assignee: "Ada", assignee_id: "me" }),
      issue("P-3", { assignee: "Grace Hopper", assignee_id: "t", state_type: "started" }),
      issue("P-4", { assignee: "Ada", assignee_id: "me" }),
      issue("P-5", { assignee: "Ada", assignee_id: "me" }),
      ...Array.from({ length: 8 }, (_, i) => issue(`OLD-${i}`, { milestone: "m0", state_type: "completed", completed_at: "2026-11-01T00:00:00Z" })),
    ],
    { lead: "Ada Lovelace", lead_id: "me" },
    [{ id: "m0", name: "Foundations", target_date: null }],
  );
  const statuses = new Map([["P-2", status("working", true)]]);
  const scene = buildScene(input({ graphs: [g], statuses, window: "week" }));
  const node = (id: string) => scene.nodes.find((n) => n.id === id);

  test("tasks sit on their rings, the fixed spacing from the root", () => {
    const root = node("project:p")!;
    const ring = (id: string) => Math.round(Math.hypot(node(id)!.x - root.x, node(id)!.y - root.y));
    expect(ring("task:P-1")).toBe(TREE.ring1);
    expect(ring("task:P-2")).toBe(TREE.ring1 + TREE.step);
    expect(ring("task:P-3")).toBe(TREE.ring1 + 2 * TREE.step);
    expect(ring("task:P-5")).toBe(TREE.ring1);
  });

  test("the glyphs: done, live (yours with an agent), a colleague's in progress, ready, waiting", () => {
    expect(node("task:P-1")?.task?.look).toBe("done");
    expect(node("task:P-2")?.task?.look).toBe("live");
    expect(node("task:P-3")?.task).toMatchObject({ look: "mate", initials: "GH", mine: false });
    expect(node("task:P-5")?.task?.look).toBe("ready");
  });

  test("only tasks in progress carry their id, with → N when N tasks wait on them", () => {
    expect(node("task:P-2")?.task?.label).toBe("P-2 → 2");
    expect(node("task:P-3")?.task?.label).toBe("P-3");
    expect(node("task:P-5")?.task?.label).toBeNull();
    expect(node("task:P-1")?.task?.label).toBeNull();
  });

  test("a milestone finished before the window is one bubble with its count, on the first ring", () => {
    const done = scene.nodes.find((n) => n.kind === "milestone");
    expect(done?.milestone).toEqual({ name: "Foundations", count: 8 });
    expect(scene.nodes.some((n) => n.id === "task:OLD-0")).toBe(false);
  });

  test("the root: done/total, the lead, what needs you; a solid link from its lead", () => {
    expect(node("project:p")?.root).toMatchObject({ done: 9, total: 13, needs: 0 });
    expect(node("project:p")?.root?.lead?.you).toBe(true);
    expect(scene.links.find((l) => l.to === "project:p" && l.from === "user:you")?.kind).toBe("lead");
    expect(scene.links.find((l) => l.to === "project:p" && l.from === "user:t")?.kind).toBe("member");
  });

  test("hovering a task lights the tasks waiting on it; picking a person keeps theirs lit", () => {
    expect([...waitingFor(scene, [g], "P-2")].sort()).toEqual(["task:P-3", "task:P-4"]);
    const lit = litFor(scene, "user:t");
    expect(lit.has("task:P-3")).toBe(true);
    expect(lit.has("project:p")).toBe(true);
    expect(lit.has("task:P-4")).toBe(false);
  });

  test("a task started from a project's + shows on its first ring before it has a ticket", () => {
    const withDraft = buildScene(input({ graphs: [g], statuses, window: "week", drafts: [{ id: "new:w9", title: "Preview a card rule", kind: "you", project: "p" }] }));
    const draft = withDraft.nodes.find((n) => n.id === "task:new:w9")!;
    const root = withDraft.nodes.find((n) => n.id === "project:p")!;
    expect(Math.round(Math.hypot(draft.x - root.x, draft.y - root.y))).toBe(TREE.ring1);
    expect(draft.task?.label).toBe("New task");
  });

  test("tasks without a project hang from their person; the count line", () => {
    const s = buildScene(input({ graphs: [g], window: "week", lone: [issue("L-1", { project: null, assignee: "Jean-Luc", assignee_id: "jl" }), issue("L-2", { project: null })] }));
    expect(s.nodes.find((n) => n.id === "task:L-1")?.parents).toEqual(["user:jl"]);
    expect(s.nodes.some((n) => n.id === "task:L-2")).toBe(false);
    expect(s.links.find((l) => l.to === "task:L-1")?.kind).toBe("loose");
    expect(s.counts).toEqual({ projects: 1, people: 3, loose: 1 });
  });

  test("Now keeps what moves and the chain it hangs from", () => {
    const now = buildScene(input({ graphs: [g], statuses, window: "now" }));
    const ids = now.nodes.filter((n) => n.kind === "task").map((n) => n.task?.identifier).sort();
    expect(ids).toEqual(["P-1", "P-2", "P-3"]);
  });

  test("an empty window is said", () => {
    expect(buildScene(input({ graphs: [graph("q", [issue("Q-1")])], window: "now" })).empty).toBe(true);
  });
});

describe("rings", () => {
  test("a crowded ring widens until its bubbles do not touch, and stays a step beyond the one inside", () => {
    // Forty bubbles of 9 px on the first ring: 80 px would put them 12.6 px apart, centre to centre.
    const crowded = Array.from({ length: 40 }, (_, i) => ({ level: 1, angle: i * 9, r: TREE.small }));
    const radii = ringRadii([...crowded, { level: 2, angle: 0, r: TREE.live }]);
    const R1 = radii.get(1) ?? 0;
    expect(2 * R1 * Math.sin((9 * Math.PI) / 360)).toBeGreaterThanOrEqual(2 * TREE.small + TREE.gap - 0.01);
    expect(radii.get(2)).toBeGreaterThanOrEqual(R1 + TREE.step);
    // A ring with room keeps its default radius.
    expect(ringRadii([{ level: 1, angle: 0, r: 9 }, { level: 1, angle: 180, r: 9 }]).get(1)).toBe(TREE.ring1);
  });
});

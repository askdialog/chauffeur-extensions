// A dense team as trees: projects of 37 and 60 tasks with realistic chains (some tasks waiting on
// two), a small one, 4 people, 20 tasks without a project. Every label takes a side where it covers
// no bubble and no other label; trees and people are seated without overlapping each other.

import { describe, expect, test } from "bun:test";
import type { LinearGraphIssue, LinearProjectGraph } from "@chauffeur/protocol";
import { buildScene, type Scene, type SceneInput, type SceneNode, type Viewer } from "./bubbles";
import { issue, workspace } from "./fixtures";
import { boxesMeet, boxMeetsDisc, boxOf, type Disc, type Label, LABEL_HEIGHT, labelWidth, placeLabels, sideOf } from "./labels";
import type { TaskStatus } from "./status";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const CYCLE = { id: "c", number: 12, starts_at: "2026-12-10T00:00:00Z", ends_at: "2026-12-24T00:00:00Z" };
const ME: Viewer = { id: "me", name: "Ada Lovelace", avatar: null };
const PEOPLE = [
  { id: "me", name: "Ada Lovelace" },
  { id: "gh", name: "Grace Hopper" },
  { id: "jl", name: "Jean-Luc" },
  { id: "kj", name: "Katherine Johnson" },
];

/**
 * A project's tasks in chains, as teams cut them: each chain of 1 to 6 tasks, every 4th task also
 * waiting on the previous chain's last one (a task waiting on two). The first ones done.
 */
function project(id: string, name: string, n: number, lead: string): LinearProjectGraph {
  const ids = Array.from({ length: n }, (_, i) => `${id.toUpperCase()}-${i + 1}`);
  const lengths = [1, 3, 2, 6, 1, 4, 2, 5, 3, 1];
  const issues: LinearGraphIssue[] = [];
  let at = 0;
  let previousLast: string | null = null;
  for (let c = 0; at < n; c++) {
    const len = Math.min(lengths[c % lengths.length], n - at);
    const chain = ids.slice(at, at + len);
    chain.forEach((identifier, k) => {
      const who = PEOPLE[(at + k) % PEOPLE.length];
      const index = at + k;
      issues.push(
        issue(identifier, {
          title: `A rather long title for ${identifier}`,
          project: id,
          project_name: name,
          assignee: who.name,
          assignee_id: who.id,
          blocks: k + 1 < chain.length ? [chain[k + 1]] : [],
          state_type: index < n * 0.25 ? "completed" : index % 7 === 3 ? "started" : "unstarted",
          completed_at: index < n * 0.25 ? "2026-12-14T00:00:00Z" : null,
          cycle: CYCLE,
        }),
      );
    });
    // Every 4th chain's first task also waits on the previous chain's last one.
    if (previousLast && c % 4 === 3) {
      const blocker = issues.find((one) => one.identifier === previousLast);
      if (blocker) blocker.blocks = [...blocker.blocks, chain[0]];
    }
    previousLast = chain[chain.length - 1];
    at += len;
  }
  const l = PEOPLE.find((p) => p.id === lead);
  return {
    project: { id, name, url: "", status: null, status_type: null, progress: 0, target_date: null, lead: l?.name ?? null, lead_id: l?.id ?? null, lead_avatar_url: null },
    milestones: [],
    issues,
    truncated: false,
  };
}

const graphs = [project("chk", "Checkout page redesign", 37, "me"), project("sub", "Annual subscriptions", 60, "gh"), project("kpi", "Sales KPI dashboard", 5, "jl")];

const lone = Array.from({ length: 20 }, (_, i) => {
  const who = PEOPLE[i % PEOPLE.length];
  return issue(`L-${i + 1}`, { title: `Loose task ${i + 1}`, project: null, project_name: null, assignee: who.name, assignee_id: who.id, state_type: i % 3 === 0 ? "started" : "unstarted", cycle: CYCLE });
});

/** Agents on some of your open tasks, and on a few loose ones of yours. */
function statuses(): Map<string, TaskStatus> {
  const map = new Map<string, TaskStatus>();
  const all = [...graphs.flatMap((g) => g.issues), ...lone];
  all
    .filter((one) => one.assignee_id === "me" && one.state_type !== "completed")
    .filter((_, i) => i % 2 === 0)
    .forEach((one, i) => map.set(one.identifier, { kind: i % 3 === 0 ? "you" : "working", workspace: workspace(`w-${one.identifier}`, [one.identifier]), board: { done: 1, total: 3 }, blockers: [], changed: false }));
  return map;
}

const input: SceneInput = { graphs, lone, statuses: statuses(), viewer: ME, window: "cycle", now: NOW, repos: () => ["shop"] };

/** What labels must not cover: every bubble, a Board ring or a badge counted. */
function discs(scene: Scene): Disc[] {
  return scene.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, r: n.r + (n.task?.board && n.task.look === "live" ? 6 : n.task?.initials ? 4 : 1) }));
}

function labelsOf(scene: Scene): Label[] {
  return scene.nodes
    .filter((n): n is SceneNode & { task: NonNullable<SceneNode["task"]> } => !!n.task?.label)
    .map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      r: n.r + (n.task.board && n.task.look === "live" ? 6 : 2),
      w: labelWidth(n.task.label ?? ""),
      h: LABEL_HEIGHT,
      prefer: sideOf(n.task.angle),
      first: n.task.look === "live",
    }));
}

describe("a dense team, as trees", () => {
  const scene = buildScene(input);

  test("is big enough to mean something", () => {
    expect(scene.nodes.filter((n) => n.kind === "root")).toHaveLength(3);
    expect(scene.nodes.filter((n) => n.kind === "person")).toHaveLength(4);
    expect(scene.nodes.filter((n) => n.task && !n.task.lone).length).toBe(102);
    expect(scene.nodes.filter((n) => n.task?.lone)).toHaveLength(20);
    expect(scene.nodes.filter((n) => n.task?.label).length).toBeGreaterThan(20);
  });

  test("every label takes a side where it covers no bubble and no other label", () => {
    const labels = labelsOf(scene);
    const all = discs(scene);
    const sides = placeLabels(labels, all);
    const placed: Array<{ id: string; box: ReturnType<typeof boxOf> }> = [];
    const problems: string[] = [];
    for (const label of labels) {
      const place = sides.get(label.id) ?? { side: label.prefer, push: 0 };
      const box = boxOf(label, place.side, place.push);
      for (const disc of all) if (disc.id !== label.id && boxMeetsDisc(box, disc)) problems.push(`${label.id}'s label covers ${disc.id}`);
      for (const other of placed) if (boxesMeet(box, other.box)) problems.push(`${label.id}'s label covers ${other.id}'s`);
      placed.push({ id: label.id, box });
    }
    expect(problems).toEqual([]);
  });

  test("labels of your tasks with an agent choose first: they get their preferred side when it is free", () => {
    const labels = labelsOf(scene);
    const sides = placeLabels(labels, discs(scene));
    const live = labels.filter((l) => l.first);
    const preferred = live.filter((l) => sides.get(l.id)?.side === l.prefer && sides.get(l.id)?.push === 0).length;
    expect(preferred / live.length).toBeGreaterThan(0.6);
  });

  test("trees and people are seated without overlapping one another", () => {
    const groups = new Map<string, SceneNode[]>();
    for (const n of scene.nodes) groups.set(n.group, [...(groups.get(n.group) ?? []), n]);
    const list = [...groups.values()];
    const problems: string[] = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        for (const a of list[i])
          for (const b of list[j]) if (Math.hypot(a.x - b.x, a.y - b.y) + 0.5 < a.r + b.r) problems.push(`${a.id} overlaps ${b.id}`);
    expect(problems).toEqual([]);
  });

  test("tasks without a project stay close to their person: their dotted lines are short", () => {
    for (const n of scene.nodes.filter((one) => one.task?.lone)) {
      const person = scene.nodes.find((one) => one.id === n.parents[0]);
      if (!person) throw new Error(`${n.id} hangs from nobody`);
      expect(Math.hypot(n.x - person.x, n.y - person.y) - person.r - n.r).toBeLessThanOrEqual(50);
    }
  });

  test("a project's bubbles do not overlap on their rings", () => {
    const problems: string[] = [];
    for (const root of scene.nodes.filter((n) => n.kind === "root")) {
      const tree = scene.nodes.filter((n) => n.group === root.id);
      for (let i = 0; i < tree.length; i++)
        for (let j = i + 1; j < tree.length; j++) {
          const a = tree[i];
          const b = tree[j];
          if (Math.hypot(a.x - b.x, a.y - b.y) + 0.5 < a.r + b.r) problems.push(`${a.id} overlaps ${b.id}`);
        }
    }
    expect(problems).toEqual([]);
  });
});

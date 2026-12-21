// Live · Bubbles: the scene, pure. Each project is a tree of bubbles: the project at the root, its
// tasks that nothing blocks on the first ring, a blocked task one ring further out, hanging from
// the latest of its blockers (its level is one more than theirs); each branch gets a share of the
// circle in proportion to the tasks it carries. People are bubbles linked to their projects' roots,
// their tasks without a project hanging from them. What shows depends on a time window. The view
// (components/Bubbles.tsx) seats every bubble where this file says, then lets them move on springs
// (lib/physics.ts); labels take the first free side (lib/labels.ts).

import type { LinearGraphIssue, LinearProjectGraph, LinearProjectSummary } from "@chauffeur/protocol";
import { isDone, type TaskKind, type TaskStatus } from "./status";

export type TimeWindow = "now" | "cycle" | "week";

export const WINDOWS: ReadonlyArray<{ id: TimeWindow; label: string }> = [
  { id: "now", label: "Now" },
  { id: "cycle", label: "This cycle" },
  { id: "week", label: "Last 7 days" },
];

export function readWindow(value: unknown): TimeWindow {
  return value === "now" || value === "week" ? value : "cycle";
}

const WEEK = 7 * 24 * 3600 * 1000;

/** The Linear user the map shows as "You". */
export type Viewer = { id: string | null; name: string; avatar: string | null };

export type SceneTask = { issue: LinearGraphIssue; status: TaskStatus };

function time(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

/** A task an agent of this Chauffeur holds, or Linear says started: what "Now" shows. */
export function isActive(task: SceneTask): boolean {
  return !isDone(task.issue) && (task.status.workspace !== null || task.issue.state_type === "started");
}

export function inCurrentCycle(issue: LinearGraphIssue, now: number): boolean {
  const starts = time(issue.cycle?.starts_at);
  const ends = time(issue.cycle?.ends_at);
  return starts !== null && ends !== null && starts <= now && now <= ends;
}

function completedWithin(issue: LinearGraphIssue, now: number, span: number): boolean {
  const at = time(issue.completed_at);
  return at !== null && now - at <= span;
}

/**
 * Whether a task shows in the window. "This cycle" is the team's current Linear cycle; a team that
 * runs no cycle (`cycles` false) gets its open tasks and those completed this week instead.
 */
export function inWindow(task: SceneTask, window: TimeWindow, now: number, cycles: boolean): boolean {
  const { issue } = task;
  if (window === "now") return isActive(task);
  if (window === "week") return !isDone(issue) || completedWithin(issue, now, WEEK);
  if (cycles) return inCurrentCycle(issue, now) || isActive(task);
  return !isDone(issue) || completedWithin(issue, now, WEEK);
}

// ——— People ———

export type Person = {
  key: string;
  name: string;
  initials: string;
  avatar: string | null;
  you: boolean;
  /** Open tasks shown that they carry. */
  open: number;
};

export function initials(name: string): string {
  const words = name.trim().split(/[\s.\-_]+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export function personKey(id: string | null | undefined, name: string | null | undefined): string | null {
  if (id) return `user:${id}`;
  if (name) return `user:name:${name}`;
  return null;
}

/** The user's own task: assigned to them, or held by one of their agents here. */
export function isMine(task: SceneTask, viewer: Viewer | null): boolean {
  if (task.status.workspace) return true;
  if (!viewer) return false;
  if (viewer.id && task.issue.assignee_id) return task.issue.assignee_id === viewer.id;
  return !!task.issue.assignee && task.issue.assignee === viewer.name;
}


// ——— Trees ———

/** The tree of a project's tasks: each one's level, the task it hangs from (null: the root). */
export type Tree = { level: Map<string, number>; parent: Map<string, string | null> };

/**
 * Levels and parents from the blocking relations among `issues`: a task nothing blocks is on level
 * 1; a blocked one is one level further than the latest of its blockers, and hangs from it (ties:
 * the blocker listed last in Linear's order of the issues). A cycle is broken where it is met.
 */
export function treeOf(issues: readonly LinearGraphIssue[]): Tree {
  const ids = new Set(issues.map((issue) => issue.identifier));
  const order = new Map(issues.map((issue, i) => [issue.identifier, i]));
  const blockers = new Map<string, string[]>();
  for (const issue of issues)
    for (const held of issue.blocks)
      if (ids.has(held) && held !== issue.identifier) blockers.set(held, [...(blockers.get(held) ?? []), issue.identifier]);
  const level = new Map<string, number>();
  const visiting = new Set<string>();
  const of = (id: string): number => {
    const known = level.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // a cycle: this edge does not count
    visiting.add(id);
    let l = 1;
    for (const b of blockers.get(id) ?? []) l = Math.max(l, of(b) + 1);
    visiting.delete(id);
    level.set(id, l);
    return l;
  };
  for (const issue of issues) of(issue.identifier);
  const parent = new Map<string, string | null>();
  for (const issue of issues) {
    const mine = level.get(issue.identifier) ?? 1;
    // The latest blocker: the one on the level just inside (a cycle's broken edge never is).
    const candidates = (blockers.get(issue.identifier) ?? []).filter((b) => (level.get(b) ?? 0) === mine - 1);
    candidates.sort((a, b) => (order.get(b) ?? 0) - (order.get(a) ?? 0));
    parent.set(issue.identifier, mine > 1 ? (candidates[0] ?? null) : null);
  }
  return { level, parent };
}

/**
 * Each node's angle (degrees) around the root: every branch gets a share of the circle in
 * proportion to the tasks it carries (itself and all that hang from it), in the order given.
 */
export function radial(nodes: ReadonlyArray<{ id: string; parent: string | null }>, start = -90): Map<string, number> {
  const kids = new Map<string, string[]>();
  for (const node of nodes) kids.set(node.parent ?? "", [...(kids.get(node.parent ?? "") ?? []), node.id]);
  const weights = new Map<string, number>();
  const weight = (id: string): number => {
    const known = weights.get(id);
    if (known !== undefined) return known;
    const w = 1 + (kids.get(id) ?? []).reduce((sum, child) => sum + weight(child), 0);
    weights.set(id, w);
    return w;
  };
  const angle = new Map<string, number>();
  const place = (id: string, a0: number, a1: number) => {
    const list = kids.get(id) ?? [];
    const total = list.reduce((sum, child) => sum + weight(child), 0);
    let a = a0;
    for (const child of list) {
      const share = ((a1 - a0) * weight(child)) / total;
      angle.set(child, a + share / 2);
      place(child, a, a + share);
      a += share;
    }
  };
  place("", start, start + 360);
  return angle;
}

/** The mockup's fixed spacing: the root, the first ring, the step between rings, the bubbles. */
/**
 * A tree's sizes: ring radii and bubble radii. Every task bubble carries its number, so the done,
 * ready and waiting ones are large enough for three or four digits; a ring widens past its
 * default radius when its bubbles would otherwise touch (`ringRadii`).
 */
export const TREE = { root: 46, ring1: 80, step: 36, live: 11, small: 9, done: 9, milestone: 11.5, you: 32, person: 26, loose: 30, gap: 5 };

/**
 * Each level's ring radius: the default (first ring, then a step further each level), widened so
 * that the two closest bubbles of a ring do not touch, and always a step beyond the ring inside.
 */
export function ringRadii(nodes: ReadonlyArray<{ level: number; angle: number; r: number }>): Map<number, number> {
  const byLevel = new Map<number, Array<{ angle: number; r: number }>>();
  for (const node of nodes) byLevel.set(node.level, [...(byLevel.get(node.level) ?? []), node]);
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  const radii = new Map<number, number>();
  let inner = 0;
  const top = levels.at(-1) ?? 1;
  for (let level = 1; level <= top; level++) {
    let R = Math.max(TREE.ring1 + (level - 1) * TREE.step, inner + TREE.step);
    const ring = (byLevel.get(level) ?? []).slice().sort((a, b) => a.angle - b.angle);
    for (let i = 0; i < ring.length && ring.length > 1; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const gap = ((((b.angle - a.angle) % 360) + 360) % 360 || 360) * (Math.PI / 180);
      // Two neighbours a chord apart: R·2·sin(gap/2) ≥ their radii and the gap between them.
      const need = (a.r + b.r + TREE.gap) / (2 * Math.sin(Math.min(gap, Math.PI) / 2));
      R = Math.max(R, need);
    }
    radii.set(level, R);
    inner = R;
  }
  return radii;
}

/** What a task looks like on its tree. */
export type Look = "live" | "mate" | "ready" | "blocked" | "done";

export type NodeKind = "person" | "root" | "task" | "milestone";

export type SceneNode = {
  id: string;
  kind: NodeKind;
  r: number;
  x: number;
  y: number;
  /** What it rests on: its spring pulls it to their mean, at its offset. None: its own seat. */
  parents: string[];
  /** Its tree (or a person and their loose tasks): bubbles of one group never push each other. */
  group: string;
  stiffness: number;
  person?: Person;
  root?: { summary: LinearProjectSummary; done: number; total: number; needs: number; lead: Person | null; repos: string[] };
  milestone?: { name: string; count: number };
  task?: {
    identifier: string;
    look: Look;
    kind: TaskKind;
    mine: boolean;
    owner: string | null;
    initials: string | null;
    /** In-progress tasks carry their id, and "→ N" when N tasks wait for them. */
    label: string | null;
    waiting: number;
    /** Its angle from what it hangs from, for its label's preferred side. */
    angle: number;
    lone: boolean;
    board: { done: number; total: number } | null;
    priority: number;
  };
};

export type LinkKind = "branch" | "lead" | "member" | "loose";

export type SceneLink = { id: string; kind: LinkKind; from: string; to: string; faded?: boolean };

export type Scene = {
  nodes: SceneNode[];
  links: SceneLink[];
  people: Person[];
  /** Nothing in the window. */
  empty: boolean;
  counts: { projects: number; people: number; loose: number };
};

export type SceneInput = {
  graphs: readonly LinearProjectGraph[];
  /** Tasks in no project: the team's and the ones pinned. */
  lone: readonly LinearGraphIssue[];
  /** Every task's status, by identifier. */
  statuses: ReadonlyMap<string, TaskStatus>;
  viewer: Viewer | null;
  window: TimeWindow;
  now: number;
  /** Each project's repos (its + menu's foot). */
  repos: (project: string) => string[];
  /** Tasks started from a project's +, whose ticket is not written yet: on its first ring. */
  drafts?: ReadonlyArray<{ id: string; title: string; kind: TaskKind; project: string | null }>;
};

const STIFF = { person: 0.08, root: 0.045, task: 0.075 };
/** Loose tasks to a row of the arc beside their person. */
const LOOSE_ROW = 7;

/** Where the window starts: the current cycle's start, else a week ago. */
export function windowStart(issues: readonly LinearGraphIssue[], window: TimeWindow, now: number): number {
  if (window === "cycle")
    for (const issue of issues) if (inCurrentCycle(issue, now)) return Date.parse(issue.cycle?.starts_at ?? "") || now - WEEK;
  return now - WEEK;
}

/** A task's look: an agent of yours, a colleague's (or Linear's) work in progress, ready, waiting, done. */
export function lookOf(task: SceneTask, mine: boolean): Look {
  if (isDone(task.issue)) return "done";
  if (mine && task.status.workspace) return "live";
  if (task.issue.state_type === "started") return "mate";
  return task.status.kind === "ready" ? "ready" : "blocked";
}

/** Whether a task is drawn in the window; `kept` are those a shown task hangs from. */
function shownIn(task: SceneTask, window: TimeWindow, start: number): boolean {
  if (window === "now") return isActive(task);
  if (!isDone(task.issue)) return true;
  const at = Date.parse(task.issue.completed_at ?? "");
  return !Number.isNaN(at) && at >= start;
}

export function buildScene(input: SceneInput): Scene {
  const { now, window } = input;
  const statusOf = (issue: LinearGraphIssue): TaskStatus =>
    input.statuses.get(issue.identifier) ?? { kind: isDone(issue) ? "done" : "ready", workspace: null, board: null, blockers: [], changed: false };
  const sceneTask = (issue: LinearGraphIssue): SceneTask => ({ issue, status: statusOf(issue) });
  const viewer = input.viewer;
  const youKey = "user:you";
  const people = new Map<string, Person & { tasks: SceneTask[]; loose: number }>();
  const you = { key: youKey, name: "You", initials: initials(viewer?.name ?? "You"), avatar: viewer?.avatar ?? null, you: true, open: 0, tasks: [] as SceneTask[], loose: 0 };
  people.set(youKey, you);
  const personOf = (key: string, name: string, avatar: string | null) => {
    if (viewer?.id && key === `user:${viewer.id}`) return you;
    let person = people.get(key);
    if (!person) {
      person = { key, name, initials: initials(name), avatar, you: false, open: 0, tasks: [], loose: 0 };
      people.set(key, person);
    }
    return person;
  };
  const carry = (task: SceneTask, mine: boolean) => {
    const key = mine ? youKey : personKey(task.issue.assignee_id, task.issue.assignee);
    if (!key) return null;
    const person = key === youKey ? you : personOf(key, task.issue.assignee ?? "?", task.issue.assignee_avatar_url);
    person.tasks.push(task);
    return person;
  };

  const nodes: SceneNode[] = [];
  const links: SceneLink[] = [];

  // ——— Each project's tree, around 0,0 of its root ———
  type Built = { root: SceneNode; tasks: SceneNode[]; reach: number; members: Set<string>; lead: string | null };
  const built: Built[] = [];
  for (const graph of input.graphs) {
    const summary = graph.project;
    const ids = new Set(graph.issues.map((issue) => issue.identifier));
    const top = graph.issues.filter((issue) => !(issue.parent && ids.has(issue.parent)));
    const start = windowStart(top, window, now);
    const rootId = `project:${summary.id}`;
    const members = new Set<string>();
    const leadPerson = summary.lead_id || summary.lead ? personOf(personKey(summary.lead_id, summary.lead) ?? "", summary.lead ?? "", summary.lead_avatar_url) : null;

    // A milestone all done before the window: one bubble on the first ring, with its count.
    const finished = new Map<string, number>();
    for (const m of graph.milestones) {
      const its = top.filter((issue) => issue.milestone === m.id);
      const before = its.length > 0 && its.every((issue) => isDone(issue) && (Date.parse(issue.completed_at ?? "") || 0) < start);
      if (before && window !== "now") finished.set(m.id, its.length);
    }
    const tasks = top.map(sceneTask).filter((task) => !(task.issue.milestone && finished.has(task.issue.milestone)));
    // Shown: what the window keeps, and every task they hang from (a chain never breaks).
    const keep = new Set(tasks.filter((task) => shownIn(task, window, start)).map((task) => task.issue.identifier));
    const byId = new Map(tasks.map((task) => [task.issue.identifier, task]));
    const blockersOf = new Map<string, string[]>();
    for (const task of tasks) for (const held of task.issue.blocks) blockersOf.set(held, [...(blockersOf.get(held) ?? []), task.issue.identifier]);
    const stack = [...keep];
    while (stack.length) for (const b of blockersOf.get(stack.pop() ?? "") ?? []) if (byId.has(b) && !keep.has(b)) (keep.add(b), stack.push(b));
    const shown = tasks.filter((task) => keep.has(task.issue.identifier));

    const tree = treeOf(shown.map((task) => task.issue));
    const drafts = (input.drafts ?? []).filter((draft) => draft.project === summary.id);
    const order = [
      ...[...finished.keys()].map((m) => ({ id: `done:${summary.id}:${m}`, parent: null })),
      ...shown.map((task) => ({ id: task.issue.identifier, parent: tree.parent.get(task.issue.identifier) ?? null })),
      ...drafts.map((draft) => ({ id: draft.id, parent: null })),
    ];
    const angles = radial(order);
    const levelOf = (id: string) => tree.level.get(id) ?? 1;
    const radiusOf = (task: SceneTask) => {
      const look = lookOf(task, isMine(task, viewer));
      return look === "live" || look === "mate" ? TREE.live : look === "done" ? TREE.done : TREE.small;
    };
    const rings = ringRadii([
      ...[...finished.keys()].map((m) => ({ level: 1, angle: angles.get(`done:${summary.id}:${m}`) ?? -90, r: TREE.milestone })),
      ...shown.map((task) => ({ level: levelOf(task.issue.identifier), angle: angles.get(task.issue.identifier) ?? -90, r: radiusOf(task) })),
      ...drafts.map((draft) => ({ level: 1, angle: angles.get(draft.id) ?? -90, r: TREE.live })),
    ]);
    const at = (id: string, level: number) => {
      const a = ((angles.get(id) ?? -90) * Math.PI) / 180;
      const R = rings.get(level) ?? TREE.ring1 + (level - 1) * TREE.step;
      return { x: R * Math.cos(a), y: R * Math.sin(a), angle: angles.get(id) ?? -90 };
    };
    const waitingOn = new Map<string, number>();
    for (const task of shown)
      for (const held of task.issue.blocks) if (byId.get(held) && !isDone(byId.get(held)?.issue ?? task.issue)) waitingOn.set(task.issue.identifier, (waitingOn.get(task.issue.identifier) ?? 0) + 1);

    const made: SceneNode[] = [];
    let maxLevel = 1;
    for (const [m, count] of finished) {
      const id = `done:${summary.id}:${m}`;
      const p = at(id, 1);
      made.push({ id, kind: "milestone", r: TREE.milestone, x: p.x, y: p.y, parents: [rootId], group: rootId, stiffness: STIFF.task, milestone: { name: graph.milestones.find((one) => one.id === m)?.name ?? "Milestone", count } });
      links.push({ id: `branch:${id}`, kind: "branch", from: rootId, to: `${id}` });
    }
    for (const task of shown) {
      const id = task.issue.identifier;
      const mine = isMine(task, viewer);
      const owner = carry(task, mine);
      if (owner) members.add(owner.key);
      const look = lookOf(task, mine);
      const level = levelOf(id);
      maxLevel = Math.max(maxLevel, level);
      const p = at(id, level);
      const waiting = waitingOn.get(id) ?? 0;
      const inProgress = look === "live" || look === "mate";
      made.push({
        id: `task:${id}`,
        kind: "task",
        r: inProgress ? TREE.live : look === "done" ? TREE.done : TREE.small,
        x: p.x,
        y: p.y,
        parents: [rootId],
        group: rootId,
        stiffness: STIFF.task,
        task: {
          identifier: id,
          look,
          kind: task.status.kind,
          mine,
          owner: owner?.key ?? null,
          initials: !mine && task.issue.assignee ? initials(task.issue.assignee) : null,
          label: inProgress ? (waiting > 0 ? `${id} → ${waiting}` : id) : null,
          waiting,
          angle: p.angle,
          lone: false,
          board: task.status.board,
          priority: task.issue.priority,
        },
      });
      const parent = tree.parent.get(id);
      const faded = !!parent && isDone(byId.get(parent)?.issue ?? task.issue);
      links.push({ id: `branch:${id}`, kind: "branch", from: parent ? `task:${parent}` : rootId, to: `task:${id}`, faded });
    }
    for (const draft of drafts) {
      const p = at(draft.id, 1);
      made.push({
        id: `task:${draft.id}`,
        kind: "task",
        r: TREE.live,
        x: p.x,
        y: p.y,
        parents: [rootId],
        group: rootId,
        stiffness: STIFF.task,
        task: { identifier: draft.id, look: "live", kind: draft.kind, mine: true, owner: youKey, initials: null, label: "New task", waiting: 0, angle: p.angle, lone: false, board: null, priority: 0 },
      });
      links.push({ id: `branch:${draft.id}`, kind: "branch", from: rootId, to: `task:${draft.id}` });
      members.add(youKey);
    }

    const done = top.filter((issue) => issue.state_type === "completed").length;
    const needs = shown.filter((task) => task.status.kind === "you" && isMine(task, viewer)).length;
    const root: SceneNode = {
      id: rootId,
      kind: "root",
      r: TREE.root,
      x: 0,
      y: 0,
      parents: [],
      group: rootId,
      stiffness: STIFF.root,
      root: { summary, done, total: top.length, needs, lead: leadPerson ? stripTasks(leadPerson) : null, repos: input.repos(summary.id) },
    };
    // The tree's reach: its outer ring, a bubble and room for a label beyond it.
    const reach = (rings.get(maxLevel) ?? TREE.ring1 + (maxLevel - 1) * TREE.step) + TREE.live + 36;
    built.push({ root, tasks: made, reach, members, lead: leadPerson?.key ?? null });
  }

  // ——— Tasks in no project, hanging from their person ———
  const looseOf = new Map<string, SceneNode[]>();
  const seen = new Set<string>();
  for (const issue of input.lone) {
    if (issue.project || seen.has(issue.identifier)) continue;
    seen.add(issue.identifier);
    const task = sceneTask(issue);
    if (!shownIn(task, window, windowStart([issue], window, now))) continue;
    const mine = isMine(task, viewer);
    const owner = carry(task, mine);
    if (!owner) continue; // nobody carries it: nothing to hang from
    owner.loose += 1;
    const look = lookOf(task, mine);
    const inProgress = look === "live" || look === "mate";
    looseOf.set(owner.key, [
      ...(looseOf.get(owner.key) ?? []),
      {
        id: `task:${issue.identifier}`,
        kind: "task",
        r: inProgress ? TREE.live : TREE.small,
        x: 0,
        y: 0,
        parents: [owner.key],
        group: owner.key,
        stiffness: STIFF.task,
        task: { identifier: issue.identifier, look, kind: task.status.kind, mine, owner: owner.key, initials: !mine && issue.assignee ? initials(issue.assignee) : null, label: inProgress ? issue.identifier : null, waiting: 0, angle: 0, lone: true, board: task.status.board, priority: issue.priority },
      },
    ]);
    links.push({ id: `loose:${issue.identifier}`, kind: "loose", from: owner.key, to: `task:${issue.identifier}` });
  }
  for (const draft of (input.drafts ?? []).filter((one) => !one.project)) {
    you.loose += 1;
    looseOf.set(youKey, [
      ...(looseOf.get(youKey) ?? []),
      {
        id: `task:${draft.id}`,
        kind: "task",
        r: TREE.live,
        x: 0,
        y: 0,
        parents: [youKey],
        group: youKey,
        stiffness: STIFF.task,
        task: { identifier: draft.id, look: "live", kind: draft.kind, mine: true, owner: youKey, initials: null, label: "New task", waiting: 0, angle: 0, lone: true, board: null, priority: 0 },
      },
    ]);
    links.push({ id: `loose:${draft.id}`, kind: "loose", from: youKey, to: `task:${draft.id}` });
  }

  // ——— Seats: you in the middle, the trees around, the others beside their projects ———
  const peopleList = [...people.values()];
  for (const person of peopleList) person.open = person.tasks.filter((task) => !isDone(task.issue)).length;
  const personR = (person: Person) => (person.you ? TREE.you : TREE.person);
  const personReach = (person: Person) => {
    const n = looseOf.get(person.key)?.length ?? 0;
    return personR(person) + (n > 0 ? 14 + (2 * TREE.live + 10) * Math.ceil(n / LOOSE_ROW) + 30 : 12);
  };
  const seats: Array<{ id: string; x: number; y: number; r: number }> = [];
  const reaches = built.map((b) => b.reach);
  const radius = Math.max(personReach(you) + Math.max(0, ...reaches) + 24, reaches.reduce((sum, r) => sum + 2 * r + 24, 0) / (2 * Math.PI));
  built.forEach((b, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, built.length);
    const d = built.length === 1 ? 0 : radius;
    b.root.x = built.length === 1 ? personReach(you) + b.reach + 24 : d * Math.cos(a);
    b.root.y = built.length === 1 ? 0 : d * Math.sin(a);
    seats.push({ id: b.root.id, x: b.root.x, y: b.root.y, r: b.reach });
  });
  seats.push({ id: youKey, x: 0, y: 0, r: personReach(you) });
  // The others on an outer ring, beyond the trees: towards their projects when they lean to some,
  // in turns when they work on all of them alike.
  const others = peopleList.filter((person) => !person.you);
  const outer = radius + Math.max(0, ...reaches) * 0.5 + 24;
  const taken: number[] = [];
  others.forEach((person, i) => {
    const theirs = built.filter((b) => b.members.has(person.key) || b.lead === person.key);
    const mx = theirs.reduce((s, b) => s + b.root.x, 0) / Math.max(1, theirs.length);
    const my = theirs.reduce((s, b) => s + b.root.y, 0) / Math.max(1, theirs.length);
    let a = Math.hypot(mx, my) > radius * 0.3 ? Math.atan2(my, mx) : Math.PI / 4 + (i * 2 * Math.PI) / Math.max(1, others.length);
    // Two people never share a direction: the later one turns until it has room.
    for (let k = 0; k < 12 && taken.some((t) => Math.abs(Math.atan2(Math.sin(a - t), Math.cos(a - t))) < 0.35); k++) a += 0.4;
    taken.push(a);
    const d = outer + personReach(person);
    seats.push({ id: person.key, x: d * Math.cos(a), y: d * Math.sin(a), r: personReach(person) });
  });
  // Nothing overlaps from the start: trees and people are pushed apart before any spring runs.
  separate(
    seats.map((seat) => ({ id: seat.id, x: seat.x, y: seat.y, foot: { x: 0, y: 0, r: seat.r } })),
    24,
    new Set([youKey]),
  ).forEach((seat) => {
    const b = built.find((one) => one.root.id === seat.id);
    if (b) {
      b.root.x = seat.x;
      b.root.y = seat.y;
    }
    const person = seats.find((one) => one.id === seat.id);
    if (person) {
      person.x = seat.x;
      person.y = seat.y;
    }
  });
  for (const person of peopleList) {
    const seat = seats.find((one) => one.id === person.key) ?? { x: 0, y: 0 };
    nodes.push({ id: person.key, kind: "person", r: personR(person), x: seat.x, y: seat.y, parents: [], group: person.key, stiffness: STIFF.person, person: stripTasks(person) });
    // Their loose tasks close by, in a small arc on their outer side (away from the middle), so
    // that the dotted lines to them stay short: seven to a row, a second row further out.
    const loose = looseOf.get(person.key) ?? [];
    const out = Math.hypot(seat.x, seat.y) < 1 ? Math.PI / 2 : Math.atan2(seat.y, seat.x);
    loose.forEach((node, i) => {
      const row = Math.floor(i / LOOSE_ROW);
      const inRow = Math.min(LOOSE_ROW, loose.length - row * LOOSE_ROW);
      const R = personR(person) + 14 + TREE.live + row * (2 * TREE.live + 10);
      const step = (2 * TREE.live + 8) / R;
      const a = out + (i - row * LOOSE_ROW - (inRow - 1) / 2) * step;
      node.x = seat.x + R * Math.cos(a);
      node.y = seat.y + R * Math.sin(a);
      if (node.task) node.task.angle = (a * 180) / Math.PI;
      nodes.push(node);
    });
  }
  for (const b of built) {
    const parents = new Set<string>(b.members);
    if (b.lead) parents.add(b.lead);
    if (parents.size === 0) parents.add(youKey);
    b.root.parents = [...parents];
    nodes.push(b.root);
    for (const task of b.tasks) {
      task.x += b.root.x;
      task.y += b.root.y;
      nodes.push(task);
    }
    if (b.lead) links.push({ id: `lead:${b.lead}:${b.root.id}`, kind: "lead", from: b.lead, to: b.root.id });
    for (const key of b.members) if (key !== b.lead) links.push({ id: `member:${key}:${b.root.id}`, kind: "member", from: key, to: b.root.id });
  }

  const loose = peopleList.reduce((sum, person) => sum + person.loose, 0);
  const visible = nodes.some((node) => node.kind === "task" || node.kind === "milestone");
  return {
    nodes,
    links,
    people: peopleList.map(stripTasks),
    empty: !visible,
    counts: { projects: built.length, people: peopleList.length, loose },
  };
}

function stripTasks(person: Person & { tasks?: SceneTask[]; loose?: number }): Person {
  return { key: person.key, name: person.name, initials: person.initials, avatar: person.avatar, you: person.you, open: person.open };
}

/**
 * Pushes circles apart until none overlaps (`fixed` ones do not move), `gap` between them: how
 * the scene seats its trees and people before the springs ever run. Returns them, moved.
 */
export function separate<T extends { id: string; x: number; y: number; foot: { x: number; y: number; r: number } }>(items: T[], gap: number, fixed: ReadonlySet<string> = new Set(), rounds = 400): T[] {
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        let dx = b.x + b.foot.x - (a.x + a.foot.x);
        let dy = b.y + b.foot.y - (a.y + a.foot.y);
        let d = Math.hypot(dx, dy);
        const min = a.foot.r + b.foot.r + gap;
        if (d >= min) continue;
        if (d < 0.01) {
          const t = i * 7 + j * 13;
          dx = Math.cos(t);
          dy = Math.sin(t);
          d = 1;
        }
        const push = min - d + 0.5;
        const fa = fixed.has(a.id) ? 0 : fixed.has(b.id) ? 1 : 0.5;
        const fb = fixed.has(b.id) ? 0 : fixed.has(a.id) ? 1 : 0.5;
        a.x -= (dx / d) * push * fa;
        a.y -= (dy / d) * push * fa;
        b.x += (dx / d) * push * fb;
        b.y += (dy / d) * push * fb;
        moved = true;
      }
    if (!moved) break;
  }
  return items;
}

/**
 * What stays lit while one person is picked: their bubble, the tasks they carry, and the roots of
 * the projects they lead or work on.
 */
export function litFor(scene: Scene, person: string): Set<string> {
  const lit = new Set<string>([person]);
  for (const link of scene.links) if ((link.kind === "lead" || link.kind === "member") && link.from === person) lit.add(link.to);
  for (const node of scene.nodes) if (node.task?.owner === person) lit.add(node.id);
  return lit;
}

/** The tasks waiting on a task: lit while it is hovered. */
export function waitingFor(scene: Scene, graphs: readonly LinearProjectGraph[], identifier: string): Set<string> {
  const lit = new Set<string>();
  const issue = graphs.flatMap((graph) => graph.issues).find((one) => one.identifier === identifier);
  for (const held of issue?.blocks ?? []) if (scene.nodes.some((node) => node.id === `task:${held}`)) lit.add(`task:${held}`);
  return lit;
}

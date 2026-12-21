// Statuses of the tasks shown, from Linear's issues and Core's live workspaces, chats and PRs.

import type { LinearGraphIssue } from "@chauffeur/protocol";
import { useMemo } from "react";
import { useApp } from "@chauffeur/core/state/app";
import { criticalSet } from "../lib/critical";
import { mergeOrder, readyToMerge } from "../lib/merge";
import { blockedBy, isDone, needsYou, type TaskStatus, taskStatus } from "../lib/status";
import { type MapState, useMap } from "./map";

export type Task = { issue: LinearGraphIssue; status: TaskStatus; project: string | null };

/** Every issue the map knows (the loaded trees and the pinned tasks), each with its status. */
export function useTasks(): Map<string, Task> {
  const workspaces = useApp((s) => s.workspaces);
  const chats = useApp((s) => s.chats);
  const prs = useMap((s) => s.prs);
  const graphs = useMap((s) => s.graphs);
  const pinned = useMap((s) => s.tasks);
  const lone = useMap((s) => s.lone);
  const teamLone = useMap((s) => s.teamLone);
  return useMemo(() => {
    const issues = new Map<string, LinearGraphIssue>();
    for (const cached of Object.values(graphs)) for (const issue of cached.data.issues) issues.set(issue.identifier, issue);
    for (const issue of [...Object.values(pinned), ...lone, ...teamLone]) if (!issues.has(issue.identifier)) issues.set(issue.identifier, issue);
    const all = [...issues.values()];
    const context = {
      workspaces: Object.values(workspaces),
      chats: Object.values(chats),
      prs,
      issues,
      blockers: blockedBy(all),
    };
    return new Map(all.map((issue) => [issue.identifier, { issue, status: taskStatus(issue, context), project: issue.project }]));
  }, [workspaces, chats, prs, graphs, pinned, lone, teamLone]);
}

/** The tasks waiting for the user, among every project's and the pinned tasks, by priority. */
export function useNeedsYou(tasks: Map<string, Task>): Task[] {
  return useMemo(() => needsYou([...tasks.values()]), [tasks]);
}

/** The tasks whose PRs can merge, blockers first: what "Merge in order" merges, one after the other. */
export function useReadyToMerge(tasks: Map<string, Task>): Task[] {
  const prs = useMap((s) => s.prs);
  return useMemo(() => {
    const ready = [...tasks.values()].filter((task) => task.status.workspace && task.status.kind !== "done" && readyToMerge(prs[task.status.workspace.id]));
    const blockers = blockedBy([...tasks.values()].map((task) => task.issue));
    return mergeOrder(
      ready.map((task) => ({ identifier: task.issue.identifier, priority: task.issue.priority, task })),
      blockers,
    ).map((item) => item.task);
  }, [tasks, prs]);
}

export function selectedTask(s: MapState, tasks: Map<string, Task>): Task | null {
  return s.selection?.kind === "task" ? (tasks.get(s.selection.id) ?? null) : null;
}

/**
 * A project's tasks to start and those that wait, from its tree; null until it is read. The ready
 * tasks on a critical path come first: starting them first is what shortens the milestones.
 */
export function projectTasks(issues: readonly LinearGraphIssue[] | undefined, tasks: Map<string, Task>) {
  if (!issues) return null;
  const ids = new Set(issues.map((issue) => issue.identifier));
  const top = issues.filter((issue) => !(issue.parent && ids.has(issue.parent)) && !isDone(issue));
  const ready: Task[] = [];
  const waiting: Task[] = [];
  let running = 0;
  for (const issue of top) {
    const task = tasks.get(issue.identifier);
    if (!task) continue;
    if (task.status.kind === "ready") ready.push(task);
    else if (task.status.kind === "blocked") waiting.push(task);
    if (task.status.kind === "working" || task.status.kind === "you") running += 1;
  }
  const critical = criticalSet(issues);
  ready.sort((a, b) => Number(critical.has(b.issue.identifier)) - Number(critical.has(a.issue.identifier)));
  const all = issues.filter((issue) => !(issue.parent && ids.has(issue.parent)));
  return { ready, waiting, running, critical, done: all.filter((issue) => issue.state_type === "completed").length, total: all.length };
}


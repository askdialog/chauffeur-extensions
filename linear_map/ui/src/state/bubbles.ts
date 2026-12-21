// Bubbles' own actions: the + on a project's root opens Core's New workspace on the project's repos
// (Core's dialog, unchanged), and the workspace it then creates shows on the project's first ring
// as a "New task" until its agent has written the ticket.

import type { WorkspaceInfo } from "@chauffeur/protocol";
import { prefillCreate } from "@chauffeur/core/state/app";
import { getMap, type NewTask, setNewTasks } from "./map";

/** The last menu choice, waiting for the workspace it creates: its time, project and repos. */
let pending: { at: number; project: string | null; repos: string[] } | null = null;

/** How long after the menu a new workspace without a ticket is taken as the one it opened. */
const ADOPT_WITHIN = 30 * 60 * 1000;

function projectLine(project: string | null): string {
  return project ? `For the Linear project "${project}": ` : "";
}

/** "New task here": Core's New workspace on the project's repos. */
export function newTaskHere(project: { id: string; name: string } | null, repos: readonly string[]) {
  pending = { at: Date.now(), project: project?.id ?? null, repos: [...repos] };
  prefillCreate(projectLine(project?.name ?? null), { repos: [...repos] });
}

/** "New task, grilled first": the same, with /grill-project in the prompt. */
export function grilledTaskHere(project: { id: string; name: string } | null, repos: readonly string[]) {
  pending = { at: Date.now(), project: project?.id ?? null, repos: [...repos] };
  prefillCreate(`/grill-project ${projectLine(project?.name ?? null)}`, { repos: [...repos] });
}

/**
 * Takes the workspace the menu's New workspace created, once it shows: the first one created after
 * the menu, on one of those repos, without a ticket. Forgets the ones that got a ticket or are gone.
 */
export function adoptNewTasks(workspaces: Readonly<Record<string, WorkspaceInfo>>) {
  const known = getMap().newTasks;
  let next: NewTask[] = known.filter((one) => {
    const workspace = workspaces[one.workspace];
    return workspace && (workspace.state === "ready" || workspace.state === "creating") && workspace.tickets.length === 0;
  });
  if (pending && Date.now() - pending.at < ADOPT_WITHIN) {
    const since = pending.at;
    const repos = pending.repos;
    const found = Object.values(workspaces).find(
      (workspace) =>
        Date.parse(workspace.created_at) >= since - 5000 &&
        workspace.tickets.length === 0 &&
        !workspace.explore &&
        !next.some((one) => one.workspace === workspace.id) &&
        (repos.length === 0 || workspace.worktrees.some((worktree) => repos.includes(worktree.repo))),
    );
    if (found) {
      next = [...next, { workspace: found.id, project: pending.project, repo: repos[0] ?? "" }];
      pending = null;
    }
  }
  if (next.length !== known.length || next.some((one, i) => one.workspace !== known[i]?.workspace)) setNewTasks(next);
}

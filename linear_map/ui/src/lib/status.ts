// What a task is doing on the map: read from its Linear issue, the workspace that serves it and
// that workspace's chats, PRs and Board. Pure: the components feed it the app's store.

import type { ChatInfo, ChatProgress, LinearGraphIssue, PrInfo, WorkspaceInfo } from "@chauffeur/protocol";
import { changedInLinear } from "./live";

/**
 * - `working`: an agent runs; `you`: an agent waits for the user's answer; `idle`: the agent
 *   stopped before the work is done (Paused); `ci`: the PR's checks fail; `ready`: nothing blocks
 *   it and nobody works on it; `blocked`: an open issue blocks it; `done`: Linear says so;
 *   `started`: started in Linear without an agent here.
 */
export type TaskKind = "working" | "you" | "idle" | "ci" | "ready" | "blocked" | "done" | "started";

export type TaskStatus = {
  kind: TaskKind;
  /** The workspace that serves it, if any. */
  workspace: WorkspaceInfo | null;
  /** Its Board, `done` of `total`, while it has steps. */
  board: ChatProgress | null;
  /** The open issues that hold it back. */
  blockers: string[];
  /** Linear changed the ticket after its workspace's agents read it. */
  changed: boolean;
};

export const STATUS_WORD: Record<TaskKind, string> = {
  working: "Running",
  you: "Your turn",
  idle: "Paused",
  ci: "CI failing",
  ready: "Ready",
  blocked: "",
  done: "",
  started: "Started",
};

const LIVE = new Set(["creating", "ready"]);

/** The workspace serving an issue: a live one with its ticket, the newest first. */
export function workspaceOf(identifier: string, workspaces: Iterable<WorkspaceInfo>): WorkspaceInfo | null {
  let best: WorkspaceInfo | null = null;
  for (const workspace of workspaces) {
    if (!LIVE.has(workspace.state) || workspace.explore) continue;
    if (!workspace.tickets.some((ticket) => ticket.identifier === identifier)) continue;
    if (!best || workspace.created_at > best.created_at) best = workspace;
  }
  return best;
}

/** The chats that count for an agent's state: the workspace's coding chats still open. */
export function agentChats(workspaceId: string, chats: Iterable<ChatInfo>): ChatInfo[] {
  const list: ChatInfo[] = [];
  for (const chat of chats) {
    if (chat.workspace_id !== workspaceId || chat.closed || chat.kind === "design") continue;
    list.push(chat);
  }
  return list;
}

/** Who blocks whom, from each issue's `blocks`: identifier → the identifiers blocking it. */
export function blockedBy(issues: readonly LinearGraphIssue[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const issue of issues) {
    for (const held of issue.blocks) {
      const list = map.get(held) ?? [];
      if (!list.includes(issue.identifier)) list.push(issue.identifier);
      map.set(held, list);
    }
  }
  return map;
}

export function isDone(issue: Pick<LinearGraphIssue, "state_type">): boolean {
  return issue.state_type === "completed" || issue.state_type === "canceled";
}

/** The agent's state from its chats and PRs, or null without a live agent. */
export function agentKind(chats: readonly ChatInfo[], prs: readonly PrInfo[]): "working" | "you" | "idle" | "ci" | null {
  if (chats.some((chat) => chat.status === "needs_input")) return "you";
  if (chats.some((chat) => chat.status === "working" || chat.status === "starting")) return "working";
  if (prs.some((pr) => pr.state === "OPEN" && pr.checks === "FAILURE")) return "ci";
  return chats.length > 0 ? "idle" : null;
}

export function taskStatus(
  issue: LinearGraphIssue,
  context: {
    workspaces: Iterable<WorkspaceInfo>;
    chats: Iterable<ChatInfo>;
    prs: Readonly<Record<string, readonly PrInfo[]>>;
    /** Issues by identifier, to know whether a blocker is still open. */
    issues: ReadonlyMap<string, LinearGraphIssue>;
    blockers: ReadonlyMap<string, readonly string[]>;
  },
): TaskStatus {
  const workspace = workspaceOf(issue.identifier, context.workspaces);
  const board = workspace?.board_progress ?? null;
  const changed = changedInLinear(workspace?.tickets.find((ticket) => ticket.identifier === issue.identifier), issue.updated_at);
  const blockers = (context.blockers.get(issue.identifier) ?? []).filter((id) => {
    const blocker = context.issues.get(id);
    return !blocker || !isDone(blocker);
  });
  if (isDone(issue)) return { kind: "done", workspace, board, blockers: [], changed: false };
  if (workspace) {
    const kind = agentKind(agentChats(workspace.id, context.chats), context.prs[workspace.id] ?? []);
    if (kind) return { kind, workspace, board, blockers, changed };
  }
  if (blockers.length > 0) return { kind: "blocked", workspace, board, blockers, changed };
  if (issue.state_type === "started") return { kind: "started", workspace, board, blockers, changed };
  return { kind: "ready", workspace, board, blockers, changed };
}

/** Linear's priorities in the order the "need you" queue takes them: urgent first, none last. */
export function priorityRank(priority: number): number {
  return priority === 0 ? 5 : priority;
}

export const PRIORITY_LABEL = ["No priority", "Urgent", "High", "Medium", "Low"];

/** The tasks waiting for the user, by Linear priority, then by identifier. */
export function needsYou<T extends { issue: LinearGraphIssue; status: TaskStatus }>(tasks: readonly T[]): T[] {
  const seen = new Set<string>();
  return tasks
    .filter((task) => {
      if (task.status.kind !== "you" || seen.has(task.issue.identifier)) return false;
      seen.add(task.issue.identifier);
      return true;
    })
    .sort(
      (a, b) =>
        priorityRank(a.issue.priority) - priorityRank(b.issue.priority) ||
        a.issue.identifier.localeCompare(b.issue.identifier, undefined, { numeric: true }),
    );
}

/** The share of a blocker's work done, for the wire it feeds: done is the whole wire. */
export function wireProgress(issue: LinearGraphIssue | undefined, status: TaskStatus | undefined): number {
  if (!issue) return 0;
  if (isDone(issue)) return 1;
  const board = status?.board;
  return board && board.total > 0 ? Math.min(1, board.done / board.total) : 0;
}

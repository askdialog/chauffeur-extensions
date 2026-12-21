// The agents' PRs and progress, followed while the app is open: failing CI and requested changes
// sent back to the task's agent once each (on by default), and the stuck agents flagged with why,
// for the user to nudge them or ask the project's agent (docs ADR
// linear-map-ci-reviews-and-stuck-agents). Driven by the watcher; the marks read the hooks below.

import type { ChatInfo, WorkspaceInfo } from "@chauffeur/protocol";
import { useSyncExternalStore } from "react";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { client, toast, useApp } from "@chauffeur/core/state/app";
import { type Failure, failuresOf, followupMessage, followupPlan, followupToast } from "../lib/followups";
import { agentChats, workspaceOf } from "../lib/status";
import { askProjectAgentMessage, nextTiming, nudgeMessage, progressReason, type Timing } from "../lib/stuck";
import { projectAgentOf } from "./actions";
import { followed } from "./conflicts";
import { getMap, setFollowups, setMap, useMap } from "./map";
import type { Task } from "./tasks";

/** The workspace's oldest open coding chat: the one its agent talks in. */
export function mainChat(workspace: string, chats: readonly ChatInfo[]): ChatInfo | null {
  return [...agentChats(workspace, chats)].sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
}

// ——— Failing CI and requested changes ———

let sending = false;

/** Sends each new failure of the followed tasks' PRs to their agent, once (PRs read by the tick). */
export async function followupTick(): Promise<void> {
  const { followups, prs } = getMap();
  if (!followups.enabled || sending) return;
  sending = true;
  try {
    const { workspaces, chats } = useApp.getState();
    const all = Object.values(workspaces);
    const allChats = Object.values(chats);
    const identifierOf = new Map<string, string>();
    const failing: Failure[] = [];
    for (const issue of followed()) {
      const workspace = workspaceOf(issue.identifier, all);
      if (!workspace || identifierOf.has(workspace.id)) continue;
      identifierOf.set(workspace.id, issue.identifier);
      failing.push(...failuresOf(workspace.id, prs[workspace.id]));
    }
    const waiting = new Set(failing.filter((f) => agentChats(f.workspace, allChats).some((chat) => chat.status === "needs_input")).map((f) => f.workspace));
    const plan = followupPlan({ active: getMap().followups.active, failing, waiting });
    // Recorded before anything is sent: a failure is never told twice, even if a send fails.
    setFollowups((previous) => ({ ...previous, active: plan.active }));
    for (const failure of plan.send) {
      const chat = mainChat(failure.workspace, allChats);
      const identifier = identifierOf.get(failure.workspace) ?? failure.workspace;
      if (!chat) continue;
      try {
        await client.call("chat.send", { chat: chat.id, text: followupMessage(failure) });
        toast(followupToast(identifier, failure.kind));
      } catch (error) {
        toast(`Could not tell ${identifier}'s agent: ${errorMessage(error)}`, "error");
      }
    }
  } finally {
    sending = false;
  }
}

// ——— Stuck agents ———

/** Each live workspace's working start and last Board move, read again as Core's store changes. */
export function updateTiming(workspaces: readonly WorkspaceInfo[], chats: readonly ChatInfo[]) {
  const now = Date.now();
  const previous = getMap().timing;
  const timing: Record<string, Timing> = {};
  let changed = false;
  for (const workspace of workspaces) {
    if (workspace.state !== "ready") continue;
    const working = agentChats(workspace.id, chats).some((chat) => chat.status === "working" || chat.status === "starting");
    const progress = workspace.board_progress ? `${workspace.board_progress.done}/${workspace.board_progress.total}` : "";
    const next = nextTiming(previous[workspace.id], working, progress, now);
    const before = previous[workspace.id];
    if (!before || before.workingSince !== next.workingSince || before.progressAt !== next.progressAt) changed = true;
    timing[workspace.id] = next;
  }
  if (changed || Object.keys(previous).length !== Object.keys(timing).length) setMap({ timing });
}

// One clock for every mark: the reasons that depend on time are read again each minute.
let now = Date.now();
const clockListeners = new Set<() => void>();
let clock: ReturnType<typeof setInterval> | null = null;

function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  clock ??= setInterval(() => {
    now = Date.now();
    for (const one of clockListeners) one();
  }, 30_000);
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clock) {
      clearInterval(clock);
      clock = null;
    }
  };
}

function useNow(): number {
  return useSyncExternalStore(subscribeClock, () => now);
}

/** Why a working task's agent seems stuck; empty while it does not. */
export function stuckReasons(task: Task, timing: Readonly<Record<string, Timing>>, session: readonly string[] | undefined, at: number): string[] {
  const workspace = task.status.workspace;
  if (!workspace || task.status.kind !== "working") return [];
  const reasons: string[] = [];
  const progress = progressReason(timing[workspace.id], at);
  if (progress) reasons.push(progress);
  reasons.push(...(session ?? []));
  return reasons;
}

export function useStuckReasons(task: Task): string[] {
  const timing = useMap((s) => s.timing);
  const session = useMap((s) => s.sessionStuck[task.issue.identifier]?.reasons);
  const at = useNow();
  return stuckReasons(task, timing, session, at);
}

/** The stuck tasks, with why: the top bar's chip. */
export function useStuckTasks(tasks: Map<string, Task>): Array<{ task: Task; reasons: string[] }> {
  const timing = useMap((s) => s.timing);
  const sessions = useMap((s) => s.sessionStuck);
  const at = useNow();
  return [...tasks.values()].flatMap((task) => {
    const reasons = stuckReasons(task, timing, sessions[task.issue.identifier]?.reasons, at);
    return reasons.length > 0 ? [{ task, reasons }] : [];
  });
}

/** "Nudge": asks the stuck agent to step back and say what blocks it. */
export async function nudge(task: Task, reasons: readonly string[]): Promise<void> {
  const workspace = task.status.workspace;
  const chat = workspace ? mainChat(workspace.id, Object.values(useApp.getState().chats)) : null;
  if (!chat) return toast(`${task.issue.identifier} has no chat to nudge`, "error");
  try {
    await client.call("chat.send", { chat: chat.id, text: nudgeMessage(reasons) });
    toast(`${task.issue.identifier}'s agent nudged`);
  } catch (error) {
    toast(`Could not nudge ${task.issue.identifier}: ${errorMessage(error)}`, "error");
  }
}

/** The project's agent, when the task has a project and that project an agent. */
export function projectAgentChat(task: Task): ChatInfo | null {
  const agent = task.issue.project ? projectAgentOf(task.issue.project) : null;
  return agent ? mainChat(agent.id, Object.values(useApp.getState().chats)) : null;
}

/** "Ask the project agent": hands it why the task is stuck and its agent's last reply. */
export async function askProjectAgent(task: Task, reasons: readonly string[]): Promise<void> {
  const chat = projectAgentChat(task);
  if (!chat) return toast(`${task.issue.identifier}'s project has no agent`, "error");
  const lastReply = getMap().sessionStuck[task.issue.identifier]?.lastReply ?? null;
  try {
    await client.call("chat.send", { chat: chat.id, text: askProjectAgentMessage({ identifier: task.issue.identifier, title: task.issue.title }, reasons, lastReply) });
    toast(`The project agent was asked about ${task.issue.identifier}`);
  } catch (error) {
    toast(`Could not ask the project agent: ${errorMessage(error)}`, "error");
  }
}

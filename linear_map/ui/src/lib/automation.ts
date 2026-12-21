// What the map does on its own: the tasks it starts as soon as nothing blocks them ("Start when
// unblocked", "Run milestone"). Pure: the watcher feeds it Linear's issues and Core's workspaces
// and PRs.

import type { LinearGraphIssue, PrInfo, WorkspaceInfo } from "@chauffeur/protocol";
import { isDone } from "./status";

/** What the engine keeps of the user's automation (`automation`). */
export type Automation = {
  /** Tasks started as soon as they are ready, with their project. */
  tasks: Record<string, { project: string | null }>;
  /** Milestones whose not-started tasks start as soon as each is ready, with their project. */
  milestones: Record<string, { project: string }>;
  /** Projects whose agent answers its tasks' questions before the user. */
  answerFirst: Record<string, true>;
  /** Tasks the map started on its own, with when: never started twice. */
  started: Record<string, string>;
};

export const NO_AUTOMATION: Automation = { tasks: {}, milestones: {}, answerFirst: {}, started: {} };

/** The engine's value, whatever it holds: an older or broken one reads as no automation. */
export function readAutomation(value: unknown): Automation {
  if (!value || typeof value !== "object") return NO_AUTOMATION;
  const v = value as Partial<Record<keyof Automation, unknown>>;
  const record = <T>(x: unknown): Record<string, T> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, T>) : {});
  return {
    tasks: record(v.tasks),
    milestones: record(v.milestones),
    answerFirst: record(v.answerFirst),
    started: record(v.started),
  };
}

/** Why a blocker no longer holds its task back, or null while it does. */
export function cleared(blocker: LinearGraphIssue | undefined, prs: readonly PrInfo[] | undefined): string | null {
  if (!blocker) return null;
  if (isDone(blocker)) return `${blocker.identifier} done`;
  const own = (prs ?? []).filter((pr) => pr.number !== null);
  if (own.length > 0 && own.every((pr) => pr.state === "MERGED")) return `${blocker.identifier} merged`;
  return null;
}

/** Linear says nobody started it yet. */
function notStarted(issue: LinearGraphIssue): boolean {
  return !isDone(issue) && issue.state_type !== "started";
}

export type Candidate = { issue: LinearGraphIssue; project: string | null; because: string[] };

/**
 * The tasks to start now: asked for (a task, or its milestone), not started (here, in Linear or
 * by the map before), and each of their blockers done or merged.
 */
export function candidates(context: {
  automation: Automation;
  issues: ReadonlyMap<string, LinearGraphIssue>;
  blockers: ReadonlyMap<string, readonly string[]>;
  /** The live workspace serving an issue, if any. */
  workspaceOf: (identifier: string) => WorkspaceInfo | null;
  prs: Readonly<Record<string, readonly PrInfo[]>>;
}): Candidate[] {
  const { automation, issues } = context;
  const found: Candidate[] = [];
  for (const issue of issues.values()) {
    const asked = automation.tasks[issue.identifier] !== undefined || (issue.milestone !== null && automation.milestones[issue.milestone] !== undefined);
    if (!asked || automation.started[issue.identifier] || !notStarted(issue)) continue;
    if (context.workspaceOf(issue.identifier)) continue;
    const because: string[] = [];
    let ready = true;
    for (const id of context.blockers.get(issue.identifier) ?? []) {
      const blocker = issues.get(id);
      const why = cleared(blocker, blocker ? context.prs[context.workspaceOf(id)?.id ?? ""] : undefined);
      if (!why) {
        ready = false;
        break;
      }
      because.push(why);
    }
    if (ready) found.push({ issue, project: issue.project ?? automation.tasks[issue.identifier]?.project ?? null, because });
  }
  return found.sort((a, b) => a.issue.priority - b.issue.priority || a.issue.identifier.localeCompare(b.issue.identifier, undefined, { numeric: true }));
}

/** The toast of an automatic start. */
export function startedText(candidate: Candidate): string {
  return candidate.because.length > 0 ? `${candidate.issue.identifier} started: ${candidate.because.join(", ")}` : `${candidate.issue.identifier} started`;
}

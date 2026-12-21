// A task's PR fails its CI, or its review asks for changes: the map tells the task's agent once,
// in its chat, what to read and fix (docs ADR linear-map-ci-reviews-and-stuck-agents). Pure: the
// watcher feeds it Core's PRs and the agents waiting on the user.

import type { PrInfo } from "@chauffeur/protocol";

export type FollowupKind = "ci" | "review";

/** A PR's failure the agent should hear of. */
export type Failure = { key: string; workspace: string; repo: string; number: number; kind: FollowupKind };

/** What the engine keeps (`followups`): the switch, and the failures already told. */
export type FollowupSettings = {
  /** Send failing CI and requested changes to the agent. On by default. */
  enabled: boolean;
  /**
   * The failures told and not over yet, by key. PrInfo gives no head commit, so a failure is
   * told again only once it left (checks no longer failing, review no longer asking) and came back.
   */
  active: Record<string, true>;
};

export const DEFAULT_FOLLOWUPS: FollowupSettings = { enabled: true, active: {} };

export function readFollowups(value: unknown): FollowupSettings {
  if (!value || typeof value !== "object") return DEFAULT_FOLLOWUPS;
  const v = value as Partial<Record<keyof FollowupSettings, unknown>>;
  const active = v.active && typeof v.active === "object" && !Array.isArray(v.active) ? (v.active as Record<string, true>) : {};
  return { enabled: v.enabled !== false, active };
}

export function failureKey(workspace: string, repo: string, number: number, kind: FollowupKind): string {
  return `${workspace}|${repo}|${number}|${kind}`;
}

/** The failures of a workspace's open PRs now: checks failing, changes requested. */
export function failuresOf(workspace: string, prs: readonly PrInfo[] | undefined): Failure[] {
  const found: Failure[] = [];
  for (const pr of prs ?? []) {
    if (pr.number === null || pr.state !== "OPEN") continue;
    // Typed `bigint` (a u64), it arrives as a JSON number.
    const number = Number(pr.number);
    const add = (kind: FollowupKind) => found.push({ key: failureKey(workspace, pr.repo, number, kind), workspace, repo: pr.repo, number, kind });
    if (pr.checks === "FAILURE") add("ci");
    if (pr.review_decision === "CHANGES_REQUESTED") add("review");
  }
  return found;
}

/**
 * What to send now, and the failures to remember as told: a failure not told yet is sent unless
 * its agent waits on the user (it stays untold, and is sent once the agent no longer waits); a
 * failure that is over is forgotten, so that its return is told again.
 */
export function followupPlan(context: { active: Readonly<Record<string, true>>; failing: readonly Failure[]; waiting: ReadonlySet<string> }): {
  send: Failure[];
  active: Record<string, true>;
} {
  const now = new Set(context.failing.map((failure) => failure.key));
  const active: Record<string, true> = {};
  for (const key of Object.keys(context.active)) if (now.has(key)) active[key] = true;
  const send: Failure[] = [];
  for (const failure of context.failing) {
    if (active[failure.key] || context.waiting.has(failure.workspace)) continue;
    active[failure.key] = true;
    send.push(failure);
  }
  return { send, active };
}

export function followupMessage(failure: Pick<Failure, "kind" | "number" | "repo">): string {
  return failure.kind === "ci"
    ? `The CI of your PR #${failure.number} (${failure.repo}) fails: read the failing checks with \`gh pr checks ${failure.number}\` and their logs, fix them, push, and check the CI again.`
    : `The review of your PR #${failure.number} (${failure.repo}) asks for changes: read the comments with \`gh pr view ${failure.number} --comments\`, address each one, push, and reply on the PR.`;
}

export function followupToast(identifier: string, kind: FollowupKind): string {
  return `${identifier}: ${kind === "ci" ? "CI failure" : "requested changes"} sent to its agent`;
}

// A task's GitHub state in a few characters, from its workspace's pull requests (Core's
// `pr.overview`): "#123" with its CI and review, "2 PRs" with the worst of them, or the branch's
// commits before any PR.

import type { PrInfo } from "@chauffeur/protocol";

export type Ci = "success" | "failure" | "pending" | null;
export type Review = "approved" | "changes" | "required" | null;
export type Flag = "Draft" | "Merged" | "Closed" | "Conflicts" | null;

export type PrItem = { repo: string; number: number; url: string | null; state: string; ci: Ci; review: Review; flag: Flag; branch: string; ahead: number };

export type PrSummary = {
  /** "#123", "2 PRs", or "3 commits" on the branch before any PR. */
  label: string;
  ci: Ci;
  review: Review;
  flag: Flag;
  /** The PR to open from the chip; none before a PR. */
  url: string | null;
  items: PrItem[];
  branch: string | null;
  ahead: number;
};

function ci(checks: string | null): Ci {
  return checks === "SUCCESS" ? "success" : checks === "FAILURE" ? "failure" : checks === "PENDING" ? "pending" : null;
}

function review(decision: string | null): Review {
  return decision === "APPROVED" ? "approved" : decision === "CHANGES_REQUESTED" ? "changes" : decision === "REVIEW_REQUIRED" ? "required" : null;
}

function flag(pr: PrInfo): Flag {
  if (pr.state === "MERGED") return "Merged";
  if (pr.state === "CLOSED") return "Closed";
  if (pr.mergeable === "CONFLICTING") return "Conflicts";
  if (pr.is_draft) return "Draft";
  return null;
}

const CI_RANK: Record<string, number> = { failure: 3, pending: 2, success: 1 };
const REVIEW_RANK: Record<string, number> = { changes: 3, required: 2, approved: 1 };
const FLAG_RANK: Record<string, number> = { Conflicts: 4, Draft: 3, Closed: 2, Merged: 1 };

function worst<T extends string | null>(values: readonly T[], rank: Record<string, number>): T | null {
  let best: T | null = null;
  for (const value of values) if (value && (best === null || rank[value] > rank[best])) best = value;
  return best;
}

export function prItems(prs: readonly PrInfo[] | undefined): PrItem[] {
  return (prs ?? [])
    .filter((pr) => pr.number !== null && pr.number !== undefined)
    .map((pr) => ({
      repo: pr.repo,
      number: Number(pr.number),
      url: pr.url,
      state: pr.state ?? "OPEN",
      ci: pr.state === "OPEN" || !pr.state ? ci(pr.checks) : null,
      review: pr.state === "OPEN" || !pr.state ? review(pr.review_decision) : null,
      flag: flag(pr),
      branch: pr.branch,
      ahead: pr.ahead,
    }));
}

/** The chip's summary; null when the workspace has neither a PR nor a commit of its own. */
export function prSummary(prs: readonly PrInfo[] | undefined): PrSummary | null {
  const items = prItems(prs);
  const branch = prs?.[0]?.branch ?? null;
  const ahead = Math.max(0, ...(prs ?? []).map((pr) => pr.ahead));
  if (items.length === 0) {
    if (ahead === 0) return null;
    return { label: `${ahead} commit${ahead === 1 ? "" : "s"}`, ci: null, review: null, flag: null, url: null, items, branch, ahead };
  }
  const open = items.filter((item) => item.state === "OPEN");
  // Every PR merged: "Merged"; otherwise the worst of the open ones speaks.
  const flagged = open.length === 0 ? worst(items.map((item) => item.flag), FLAG_RANK) : worst(open.map((item) => item.flag), FLAG_RANK);
  return {
    label: items.length === 1 ? `#${items[0].number}` : `${items.length} PRs`,
    ci: worst(open.map((item) => item.ci), CI_RANK),
    review: worst(open.map((item) => item.review), REVIEW_RANK),
    flag: flagged,
    url: (open[0] ?? items[0]).url,
    items,
    branch,
    ahead,
  };
}

/** The short number a task bubble carries: "412" for ENG-412. */
export function shortNumber(identifier: string): string {
  const match = /-(\d+)$/.exec(identifier);
  return match ? match[1] : identifier.slice(0, 4);
}

/**
 * The GitHub icon's state at a glance: none (no PR yet), failing (CI red), conflicts, pending (CI
 * running or not known yet), draft, passing (CI green), merged, closed. Several PRs: the worst of
 * the open ones; none open: merged when one merged.
 */
export type GithubState = "none" | "failing" | "conflicts" | "pending" | "draft" | "passing" | "merged" | "closed";

const STATE_RANK: Record<GithubState, number> = { failing: 7, conflicts: 6, pending: 5, draft: 4, passing: 3, merged: 2, closed: 1, none: 0 };

function itemState(item: PrItem): GithubState {
  if (item.state === "MERGED") return "merged";
  if (item.state === "CLOSED") return "closed";
  if (item.flag === "Conflicts") return "conflicts";
  if (item.ci === "failure") return "failing";
  if (item.flag === "Draft") return "draft";
  if (item.ci === "success") return "passing";
  return "pending";
}

export const STATE_WORD: Record<GithubState, string> = {
  none: "No pull request yet",
  failing: "CI failing",
  conflicts: "Conflicts",
  pending: "CI running",
  draft: "Draft",
  passing: "CI passing",
  merged: "Merged",
  closed: "Closed",
};

const REVIEW_TEXT: Record<Exclude<Review, null>, string> = { approved: "Approved", changes: "Changes requested", required: "Review required" };

/** "#812 shop · CI passing · Approved": a PR in one line. */
export function prLine(item: PrItem): string {
  const state = itemState(item);
  return [`#${item.number} ${item.repo}`, STATE_WORD[state], item.review && state !== "merged" && state !== "closed" ? REVIEW_TEXT[item.review] : null].filter(Boolean).join(" · ");
}

export type Github = { state: GithubState; title: string; items: Array<PrItem & { state: GithubState }> };

export function github(prs: readonly PrInfo[] | undefined): Github {
  const items = prItems(prs).map((item) => ({ ...item, state: itemState(item) }));
  if (items.length === 0) {
    const ahead = Math.max(0, ...(prs ?? []).map((pr) => pr.ahead));
    const branch = prs?.[0]?.branch;
    return { state: "none", title: ahead > 0 && branch ? `${ahead} commit${ahead === 1 ? "" : "s"} on ${branch}, no PR` : "No pull request yet", items };
  }
  const open = items.filter((item) => item.state !== "merged" && item.state !== "closed");
  const pool = open.length > 0 ? open : items;
  const state = pool.reduce<GithubState>((worst, item) => (STATE_RANK[item.state] > STATE_RANK[worst] ? item.state : worst), "none");
  return { state, title: items.map(prLine).join("\n"), items };
}

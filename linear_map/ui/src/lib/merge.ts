// The tasks whose pull requests can merge, in the order their blocking relations ask: a blocker
// before the tasks it blocks. Nothing merges without the user's click.

import type { MergeMethod, PrInfo } from "@chauffeur/protocol";
import { priorityRank } from "./status";

/** Its open PRs: at least one, none a draft, CI passing, mergeable, approved or without review. */
export function readyToMerge(prs: readonly PrInfo[] | undefined): boolean {
  const open = (prs ?? []).filter((pr) => pr.number !== null && pr.state === "OPEN");
  return (
    open.length > 0 &&
    open.every(
      (pr) => !pr.is_draft && pr.checks === "SUCCESS" && pr.mergeable === "MERGEABLE" && (pr.review_decision === "APPROVED" || pr.review_decision === null),
    )
  );
}

type Item = { identifier: string; priority: number };

const byRank = (a: Item, b: Item) =>
  priorityRank(a.priority) - priorityRank(b.priority) || a.identifier.localeCompare(b.identifier, undefined, { numeric: true });

/**
 * Blockers first (a topological order of the relations among the items), ties by priority then
 * identifier; a cycle, which Linear allows, is broken in that same order.
 */
export function mergeOrder<T extends Item>(items: readonly T[], blockedBy: ReadonlyMap<string, readonly string[]>): T[] {
  const ids = new Set(items.map((item) => item.identifier));
  const waiting = new Map(items.map((item) => [item.identifier, (blockedBy.get(item.identifier) ?? []).filter((id) => ids.has(id) && id !== item.identifier)]));
  const left = [...items].sort(byRank);
  const order: T[] = [];
  const placed = new Set<string>();
  while (left.length > 0) {
    const index = left.findIndex((item) => (waiting.get(item.identifier) ?? []).every((id) => placed.has(id)));
    const [next] = left.splice(index >= 0 ? index : 0, 1);
    order.push(next);
    placed.add(next.identifier);
  }
  return order;
}

/** A method every PR allows: squash when it can, else the first they share; squash when unknown. */
export function defaultMethod(prs: readonly PrInfo[]): MergeMethod {
  const allowed = methodsOf(prs);
  return allowed.includes("squash") ? "squash" : (allowed[0] ?? "squash");
}

/** The methods every open PR allows, in GitHub's order. */
export function methodsOf(prs: readonly PrInfo[]): MergeMethod[] {
  const open = prs.filter((pr) => pr.state === "OPEN" && pr.merge_methods.length > 0);
  const all: MergeMethod[] = ["squash", "merge", "rebase"];
  return open.length === 0 ? all : all.filter((method) => open.every((pr) => pr.merge_methods.includes(method)));
}

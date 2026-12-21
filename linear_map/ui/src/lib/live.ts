// When to read Linear again before the minute is up: a project's tasks changed in Core (an agent's
// status, a PR opened or merged, a Board step). And when a ticket changed in Linear after its
// agents read it.

import type { ChatInfo, PrInfo, TicketRef, WorkspaceInfo } from "@chauffeur/protocol";

/** What matters of a workspace for its project's tree, as one string: equal while nothing changed. */
export function signature(workspace: WorkspaceInfo, chats: readonly ChatInfo[], prs: readonly PrInfo[] | undefined): string {
  const statuses = chats
    .filter((chat) => chat.workspace_id === workspace.id && !chat.closed)
    .map((chat) => `${chat.id}:${chat.status}`)
    .sort()
    .join(",");
  const pulls = (prs ?? [])
    .map((pr) => `${pr.repo}#${pr.number ?? ""}:${pr.state ?? ""}`)
    .sort()
    .join(",");
  const board = workspace.board_progress ? `${workspace.board_progress.done}/${workspace.board_progress.total}` : "";
  return `${workspace.state}|${statuses}|${pulls}|${board}`;
}

/** The keys whose signature differs from before (new keys included, removed ones too). */
export function changedKeys(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  return [...keys].filter((key) => before.get(key) !== after.get(key));
}

/** Calls `run` once `wait` ms after the last call, with every key asked meanwhile. */
export function debounceKeys(run: (keys: string[]) => void, wait: number, timers: Pick<typeof globalThis, "setTimeout" | "clearTimeout"> = globalThis) {
  let pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (keys: Iterable<string>) => {
    for (const key of keys) pending.add(key);
    if (pending.size === 0) return;
    if (timer) timers.clearTimeout(timer);
    timer = timers.setTimeout(() => {
      timer = null;
      const asked = [...pending];
      pending = new Set();
      run(asked);
    }, wait);
  };
}

/** Linear changed the ticket after Chauffeur read it into the briefing (a second's leeway). */
export function changedInLinear(ticket: Pick<TicketRef, "updated_at"> | undefined, current: string | null | undefined): boolean {
  if (!ticket?.updated_at || !current) return false;
  const read = Date.parse(ticket.updated_at);
  const now = Date.parse(current);
  return Number.isFinite(read) && Number.isFinite(now) && now - read > 1000;
}

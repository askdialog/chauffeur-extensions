// What Live shows: the pins in the user's order, then the user's own projects (those they lead,
// belong to, or have an issue assigned in), without pinning them. Hiding one of "my" projects keeps
// it out until the user shows it again; pinning it brings it back.

import type { LinearProjectSummary } from "@chauffeur/protocol";
import type { Pin } from "./pins";

/** The pins first, then the user's projects not pinned nor hidden, as Linear ordered them. */
export function livePins(pins: readonly Pin[], mine: readonly LinearProjectSummary[] | null, hidden: readonly string[]): Pin[] {
  const pinned = new Set(pins.filter((pin) => pin.kind === "project").map((pin) => pin.id));
  const hide = new Set(hidden);
  const own = (mine ?? []).filter((project) => !pinned.has(project.id) && !hide.has(project.id)).map((project): Pin => ({ kind: "project", id: project.id, title: project.name }));
  return [...pins, ...own];
}

/** Hidden project ids as read back from the engine. */
export function readHidden(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

/** A project hidden from Live; a pinned one is unpinned too. */
export function withHidden(hidden: readonly string[], id: string): string[] {
  return hidden.includes(id) ? [...hidden] : [...hidden, id];
}

export function withoutHidden(hidden: readonly string[], id: string): string[] {
  return hidden.filter((one) => one !== id);
}

/** A task as Multitasks' default columns need it. */
export type ColumnCandidate = { identifier: string; title: string; project: string | null; agent: boolean };

/**
 * Multitasks' columns: the pins first, then the live projects not pinned that have at least one
 * agent at work (a workspace with a chat), then the tasks in no project that have an agent.
 */
export function multitaskColumns(pins: readonly Pin[], live: readonly Pin[], tasks: readonly ColumnCandidate[]): Pin[] {
  const taken = new Set(pins.map((pin) => `${pin.kind}:${pin.id}`));
  const withAgents = new Set(tasks.filter((task) => task.agent && task.project).map((task) => task.project as string));
  const projects = live.filter((pin) => pin.kind === "project" && !taken.has(`project:${pin.id}`) && withAgents.has(pin.id));
  for (const pin of projects) taken.add(`project:${pin.id}`);
  const lone = tasks
    .filter((task) => task.agent && !task.project && !taken.has(`task:${task.identifier}`))
    .map((task): Pin => ({ kind: "task", id: task.identifier, title: task.title }));
  return [...pins, ...projects, ...lone];
}

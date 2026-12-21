// What the map suggests for the selected task or project, by where it stands, and where each
// suggestion goes: into the chat of the agent already on it, into a read-only exploration, into a
// new workspace (Start, Continue), into the project's agent, or the Start ready dialog. Pure.

import type { LinearGraphIssue } from "@chauffeur/protocol";

export type Phase = "not_started" | "started" | "done";
export type SuggestionKind = "start" | "continue" | "explain" | "state";

/**
 * - `chat`: the agent already on it (the task's workspace, the project's agent, or an exploration
 *   opened earlier for a question) gets it in its chat;
 * - `exploration`: a new read-only exploration answers it;
 * - `workspace`: a new workspace for the task, under the project's agent;
 * - `project_agent`: the project's agent starts with it;
 * - `start_ready`: the Start ready dialog of the project.
 */
export type Route = "chat" | "exploration" | "workspace" | "project_agent" | "start_ready";

export type Subject = {
  kind: "task" | "project";
  /** The user's own (a task assigned to them or held by their agent; a project always): only theirs is started or continued. */
  mine: boolean;
  /** A working agent on it: the task's workspace, the project's agent. */
  agent: boolean;
  /** A read-only exploration opened for it earlier: questions go there. */
  exploration: boolean;
};

export type Suggestion = { kind: SuggestionKind; label: string; primary: boolean; route: Route };

const STARTED = new Set(["started"]);
const FINISHED = new Set(["completed", "canceled"]);

/** A task's phase: done in Linear, started (in Linear or with a workspace here), else not started. */
export function taskPhase(issue: Pick<LinearGraphIssue, "state_type">, hasWorkspace: boolean): Phase {
  if (FINISHED.has(issue.state_type ?? "")) return "done";
  if (STARTED.has(issue.state_type ?? "") || hasWorkspace) return "started";
  return "not_started";
}

/** A project's phase from its top-level issues: every one finished, some started or done, or none. */
export function projectPhase(issues: ReadonlyArray<Pick<LinearGraphIssue, "state_type">>, anyWorkspace = false): Phase {
  if (issues.length > 0 && issues.every((issue) => FINISHED.has(issue.state_type ?? ""))) return "done";
  if (anyWorkspace || issues.some((issue) => STARTED.has(issue.state_type ?? "") || issue.state_type === "completed")) return "started";
  return "not_started";
}

function label(kind: SuggestionKind, subject: Subject["kind"]): string {
  const noun = subject === "task" ? "task" : "project";
  switch (kind) {
    case "start":
      return subject === "task" ? "Start the task" : "Start the tasks";
    case "continue":
      return `Continue the ${noun}`;
    case "explain":
      return `Explain this ${noun}`;
    case "state":
      return "What's the current state?";
  }
}

/** Where a suggestion goes for this subject. */
export function routeOf(kind: SuggestionKind, subject: Subject): Route {
  if (kind === "explain" || kind === "state") return subject.agent || subject.exploration ? "chat" : "exploration";
  if (kind === "start") return subject.kind === "project" ? "start_ready" : subject.agent ? "chat" : "workspace";
  return subject.agent ? "chat" : subject.kind === "project" ? "project_agent" : "workspace";
}

/** The suggestions in their order, the first one primary; a colleague's task gets only the questions. */
export function suggestionsFor(subject: Subject, phase: Phase): Suggestion[] {
  const kinds: SuggestionKind[] = !subject.mine
    ? phase === "not_started"
      ? ["explain", "state"]
      : ["state", "explain"]
    : phase === "not_started"
      ? ["start", "explain"]
      : phase === "started"
        ? ["continue", "state"]
        : ["state", "explain"];
  return kinds.map((kind, index) => ({ kind, label: label(kind, subject.kind), primary: index === 0, route: routeOf(kind, subject) }));
}

/** What typed text does when nothing is on the selection yet: the route of the message. */
export function typedRoute(subject: Subject, phase: Phase): Route {
  if (subject.agent || subject.exploration) return "chat";
  if (subject.kind === "project") return "project_agent";
  if (!subject.mine || phase === "done") return "exploration";
  return "workspace";
}

/** The one line the empty chat says of what sending does. */
export function sendingLine(subject: Subject, phase: Phase, name: string): string {
  switch (typedRoute(subject, phase)) {
    case "project_agent":
      return "Sending starts the project's agent with your message.";
    case "exploration":
      return `Sending opens a read-only exploration about ${name}: it reads, it changes nothing.`;
    case "workspace":
      return phase === "started"
        ? `Sending starts an agent on ${name} in a new workspace, on its branch.`
        : `Sending starts an agent on ${name} in a new workspace, and moves it to In Progress.`;
    default:
      return "";
  }
}

export type About = { identifier?: string; title: string; url?: string; list?: string };

/** The message a suggestion sends, naming the task or the project and what to find. */
export function promptFor(kind: SuggestionKind, subject: Subject["kind"], about: About, fresh = false): string {
  const name = subject === "task" ? `${about.identifier} (${about.title})` : `the project "${about.title}"${about.url ? ` (${about.url})` : ""}`;
  const list = about.list ? `\n\nIts milestones and tasks, as Linear says:\n${about.list}` : "";
  switch (kind) {
    case "explain":
      return `Explain ${name}: what it asks and why, how it is or was built, where it lives in the code (files, modules), and its pull requests (\`gh pr list --search ${about.identifier ?? `"${about.title}"`} --state all\`). Read ${subject === "task" ? "the ticket in .chauffeur/tickets.md or in Linear" : "the project in Linear"}, the code and the PRs; change nothing.${list}`;
    case "state":
      return `What's the current state of ${name}? Say what is done, what remains, what blocks it, the CI and the review of its pull requests, and the next steps. Read ${subject === "task" ? "its ticket, its branch, its Board if any" : "its tasks in Linear"} and its PRs; change nothing.${list}`;
    case "continue":
      if (subject === "project") return `Continue ${name}: read your Board and the tasks below, say where the project stands, then start or propose the next tasks.${list}`;
      return fresh
        ? `Continue ${about.identifier}: its branch already holds work; read it, the ticket and its PR, then pick up where it stopped.`
        : `Continue ${about.identifier}: read the Board and tickets.md, then pick up the next step.`;
    case "start":
      return `Implement ${about.identifier}. Its description, acceptance criteria and attachments are in tickets.md.`;
  }
}

/** A project's tasks as the prompt lists them: one line each, by milestone. */
export function taskList(issues: ReadonlyArray<Pick<LinearGraphIssue, "identifier" | "title" | "state" | "milestone">>, milestones: ReadonlyArray<{ id: string; name: string }>): string {
  const rows: string[] = [];
  const groups = [...milestones.map((m) => ({ id: m.id as string | null, name: m.name })), { id: null, name: "No milestone" }];
  for (const group of groups) {
    const own = issues.filter((issue) => issue.milestone === group.id);
    if (own.length === 0) continue;
    rows.push(`${group.name}:`);
    for (const issue of own) rows.push(`- ${issue.identifier} ${issue.title} (${issue.state ?? "no state"})`);
  }
  return rows.join("\n");
}

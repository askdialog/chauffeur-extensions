// What to do with the selected task or project, by where it stands: suggestion chips above the
// chat's composer, and, while nothing is on it yet, a chat of its own whose first message starts
// what it needs (a workspace, an exploration, the project's agent). As soon as that exists, the
// panel shows Core's chat on it.

import type { ImageInput, LinearGraphIssue, LinearGraphMilestone, LinearProjectSummary, WorkspaceInfo } from "@chauffeur/protocol";
import { DraftComposer, type DraftMessage } from "@chauffeur/core/components/chat/DraftComposer";
import { Activity, BookOpen, Play, StepForward } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Button, cx, Spinner } from "@chauffeur/core/components/ui";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { toast, useApp } from "@chauffeur/core/state/app";
import { isMine, type Viewer } from "../lib/bubbles";
import { type About, type Phase, projectPhase, promptFor, type Route, sendingLine, type Subject, type Suggestion, type SuggestionKind, suggestionsFor, taskList, taskPhase, typedRoute } from "../lib/suggestions";
import { ensureProjectAgent, explorationOf, type Launch, openExploration, sendTo, startTaskWith } from "../state/actions";
import { useMap } from "../state/map";
import { type Task, useTasks } from "../state/tasks";
import { StartReadyDialog } from "./Dialogs";

/** What the panel works on: a task, or a project with its tasks. */
export type Target =
  | { kind: "task"; task: Task; project: LinearProjectSummary | null }
  | { kind: "project"; project: LinearProjectSummary; agent: WorkspaceInfo | null; issues: readonly LinearGraphIssue[]; milestones: readonly LinearGraphMilestone[] };

export type Plan = {
  subject: Subject;
  phase: Phase;
  suggestions: Suggestion[];
  about: About;
  /** The identifier or the project's name, as the empty chat says it. */
  name: string;
  /** The exploration answering its questions, if one is open. */
  exploration: WorkspaceInfo | null;
  key: string;
};

/** The subject, phase and suggestions of a target, read again as the app's store changes. */
export function usePlan(target: Target): Plan {
  const viewer = useMap((s) => s.viewer);
  const explorationId = useMap((s) => s.explorations[target.kind === "task" ? `task:${target.task.issue.identifier}` : `project:${target.project.id}`]);
  // The exploration's workspace appearing, or going, changes the plan.
  const explorationState = useApp((s) => (explorationId ? s.workspaces[explorationId]?.state : undefined));
  return useMemo(() => planOf(target, viewer), [target, viewer, explorationId, explorationState]);
}

/** The plan of a target now: who it belongs to, its phase, its suggestions and where they go. */
export function planOf(target: Target, viewer: Viewer | null): Plan {
  if (target.kind === "task") {
    const { task } = target;
    const key = `task:${task.issue.identifier}`;
    const exploration = explorationOf(key);
    // Unknown viewer, or nobody assigned: the user may start it.
    const mine = !!task.status.workspace || !viewer || !task.issue.assignee || isMine(task, viewer);
    const subject: Subject = { kind: "task", mine, agent: !!task.status.workspace, exploration: !!exploration };
    const phase = taskPhase(task.issue, !!task.status.workspace);
    return {
      subject,
      phase,
      suggestions: suggestionsFor(subject, phase),
      about: { identifier: task.issue.identifier, title: task.issue.title, url: task.issue.url },
      name: task.issue.identifier,
      exploration,
      key,
    };
  }
  const { project, agent, issues, milestones } = target;
  const key = `project:${project.id}`;
  const exploration = explorationOf(key);
  const ids = new Set(issues.map((issue) => issue.identifier));
  const top = issues.filter((issue) => !(issue.parent && ids.has(issue.parent)));
  const subject: Subject = { kind: "project", mine: true, agent: !!agent, exploration: !!exploration };
  const phase = projectPhase(top, !!agent);
  return {
    subject,
    phase,
    suggestions: suggestionsFor(subject, phase),
    about: { title: project.name, url: project.url, list: taskList(top, milestones) },
    name: project.name,
    exploration,
    key,
  };
}

/** Runs a suggestion, or a message typed in the empty chat, where its route says. */
export async function run(target: Target, plan: Plan, route: Route, text: string, images: ImageInput[], kind?: SuggestionKind, launch?: Launch): Promise<boolean> {
  if (route === "chat") {
    const working = target.kind === "task" ? target.task.status.workspace : target.agent;
    // Work goes to the working agent; a question to it too, else to the exploration.
    const to = kind === "start" || kind === "continue" ? working : (working ?? plan.exploration);
    return to ? sendTo(to, text, images) : false;
  }
  if (route === "exploration") {
    const tickets = target.kind === "task" ? [target.task.issue.identifier] : [];
    return !!(await openExploration(plan.key, plan.name, text, { tickets, images, launch }));
  }
  if (route === "workspace" && target.kind === "task") {
    return !!(await startTaskWith(target.task.issue, target.project, text, { resume: plan.phase === "started", images, launch }));
  }
  if (route === "project_agent" && target.kind === "project") {
    try {
      await ensureProjectAgent(target.project, { text, images, launch });
      return true;
    } catch (error) {
      toast(`Could not start the project's agent: ${errorMessage(error)}`, "error");
      return false;
    }
  }
  return false;
}

/** The message a suggestion sends where it goes. */
export function messageOf(suggestion: Suggestion, plan: Plan): string {
  return promptFor(suggestion.kind, plan.subject.kind, plan.about, suggestion.route === "workspace" && suggestion.kind === "continue");
}

const ICON: Record<SuggestionKind, ReactNode> = {
  start: <Play size={12} />,
  continue: <StepForward size={12} />,
  explain: <BookOpen size={12} />,
  state: <Activity size={12} />,
};

/** The suggestions as a row of chips, the first one filled; Start the tasks opens the Start ready dialog. */
export function SuggestionChips({ target, plan, className }: { target: Target; plan: Plan; className?: string }) {
  const [busy, setBusy] = useState<SuggestionKind | null>(null);
  const [dialog, setDialog] = useState(false);
  return (
    <div className={cx("flex flex-wrap items-center gap-1.5", className)} role="toolbar" aria-label="Suggestions" data-testid="linear-map-suggestions">
      {plan.suggestions.map((suggestion) => (
        <Button
          key={suggestion.kind}
          size="sm"
          variant={suggestion.primary ? "primary" : "secondary"}
          busy={busy === suggestion.kind}
          title={routeTitle(suggestion.route, plan)}
          onClick={async () => {
            if (suggestion.route === "start_ready") return setDialog(true);
            setBusy(suggestion.kind);
            await run(target, plan, suggestion.route, messageOf(suggestion, plan), [], suggestion.kind);
            setBusy(null);
          }}
          data-testid={`linear-map-suggestion-${suggestion.kind}`}
        >
          {ICON[suggestion.kind]} {suggestion.label}
        </Button>
      ))}
      {dialog && target.kind === "project" && <StartReadyFor project={target.project} onClose={() => setDialog(false)} />}
    </div>
  );
}

function StartReadyFor({ project, onClose }: { project: LinearProjectSummary; onClose: () => void }) {
  const tasks = useTasks();
  return <StartReadyDialog project={project} tasks={tasks} onClose={onClose} />;
}

function routeTitle(route: Route, plan: Plan): string {
  switch (route) {
    case "chat":
      return plan.subject.agent ? "Sent to its agent's chat" : "Sent to its exploration's chat";
    case "exploration":
      return "Opens a read-only exploration that answers it: no branch, nothing changed";
    case "workspace":
      return "Starts an agent in a new workspace";
    case "project_agent":
      return "Starts the project's agent";
    case "start_ready":
      return "Choose the tasks to start, each with its workspace and agent";
  }
}

/**
 * The chat of a selection nothing works on yet: an empty transcript saying what sending does, the
 * suggestions, and Core's own draft composer (model, permission mode or read-only, `/` skills of
 * the repos, images). The first message, typed or a suggestion's, creates what it needs; the panel
 * then shows Core's chat on it.
 */
export function ChatLike({ target, plan }: { target: Target; plan: Plan }) {
  const [sending, setSending] = useState(false);
  const catalogue = useApp((s) => s.repos);
  const repos = useMemo(() => (catalogue ?? []).filter((repo) => repo.is_default).map((repo) => repo.key), [catalogue]);
  const route = typedRoute(plan.subject, plan.phase);
  const readOnly = route === "exploration";
  const submit = async (message: DraftMessage) => {
    setSending(true);
    try {
      const ok = await run(target, plan, route, message.text, message.images, undefined, { choice: message.choice, mode: message.mode });
      // Refused: the draft stays for another try (the action said why).
      if (!ok) throw new Error("not started");
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="linear-map-chat-like">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-end gap-2 overflow-auto px-4 pb-3 text-center">
        {sending ? (
          <span className="flex items-center gap-2 text-[12px] text-faint">
            <Spinner /> Starting…
          </span>
        ) : (
          <span className="max-w-[340px] text-[12px] leading-[18px] text-faint" data-testid="linear-map-sending-line">
            {sendingLine(plan.subject, plan.phase, plan.name)}
          </span>
        )}
      </div>
      <div className="shrink-0 px-3 pb-3">
        <SuggestionChips target={target} plan={plan} className="mb-2" />
        <DraftComposer
          key={plan.key}
          onSubmit={submit}
          placeholder={plan.subject.kind === "project" ? "Message the project's agent…" : readOnly ? `Ask about ${plan.name}…` : `Message the agent of ${plan.name}…`}
          readOnly={readOnly}
          repos={repos}
          busy={sending}
        />
      </div>
    </div>
  );
}

// The chat of a task's or a project's agent, inside the map: Core's own chat panel, as the
// Office shows one, with the task's progress, current step and PR above it.

import type { LinearGraphIssue, LinearProjectSummary, PrInfo, WorkspaceInfo } from "@chauffeur/protocol";
import { Box, CircleAlert, ExternalLink, FilePen, GitBranch, GitPullRequest, Hourglass, LoaderCircle, Telescope, Zap } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { ChatPanel } from "@chauffeur/core/components/chat/ChatPanel";
import { Button, cx, IconButton } from "@chauffeur/core/components/ui";
import { openExternal } from "@chauffeur/core/lib/native";
import { leaveLinearMapFor } from "@chauffeur/core/state/app";
import { useWorkspaceSession } from "@chauffeur/core/state/session";
import { briefAgent, toggleAutoTask } from "../state/actions";
import { askProjectAgent, nudge, projectAgentChat, useStuckReasons } from "../state/agents";
import { loadBoard, useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { ChatLike, type Plan, SuggestionChips, type Target, usePlan } from "./Suggestions";
import { StatusMark, StatusWord } from "./TaskBlock";
import { LinearMark, TaskLinks } from "./TaskLinks";

/** Core's own chat of a workspace, every feature of it; `setup` shows just above its composer. */
export function WorkspaceChat({ workspace, setup }: { workspace: WorkspaceInfo; setup?: ReactNode }) {
  const session = useWorkspaceSession(workspace.id);
  const chat = useMemo(() => <ChatPanel workspace={workspace} session={session} setup={setup} />, [workspace, session, setup]);
  return <div className="flex min-h-0 flex-1 flex-col">{chat}</div>;
}

/** The suggestions as Core's chat shows them: a row just above its composer. */
function Chips({ target, plan }: { target: Target; plan: Plan }) {
  return <SuggestionChips target={target} plan={plan} className="px-3 pt-1 pb-2" />;
}

/** The PR line: its number, checks, review and branch. */
export function PrLine({ prs, compact = false }: { prs: readonly PrInfo[]; compact?: boolean }) {
  const pr = prs.find((one) => one.number !== null && one.state === "OPEN") ?? prs.find((one) => one.number !== null);
  if (!pr) return null;
  const checks =
    pr.checks === "FAILURE" ? (
      <span className="inline-flex items-center gap-1 text-danger">
        <CircleAlert size={11} /> CI failing
      </span>
    ) : pr.checks === "PENDING" ? (
      <span className="inline-flex items-center gap-1 text-attention">
        <LoaderCircle size={11} className="lm-spin animate-spin" /> CI running
      </span>
    ) : pr.checks === "SUCCESS" ? (
      <span className="text-success">CI passing</span>
    ) : null;
  const review =
    pr.review_decision === "APPROVED" ? "Approved" : pr.review_decision === "CHANGES_REQUESTED" ? "Changes requested" : pr.review_decision === "REVIEW_REQUIRED" ? "Review requested" : null;
  return (
    <div className={cx("flex min-w-0 flex-col gap-0.5", !compact && "rounded-md border border-line bg-panel px-2.5 py-1.5")}>
      <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted">
        <GitPullRequest size={12} className={pr.state === "MERGED" ? "text-accent" : "text-success"} />
        {pr.url ? (
          <a href={pr.url} target="_blank" rel="noreferrer" className="text-fg hover:underline">
            #{String(pr.number)}
          </a>
        ) : (
          <span className="text-fg">#{String(pr.number)}</span>
        )}
        {pr.state === "MERGED" && <span className="text-accent">Merged</span>}
        {checks && <span className="text-faint">·</span>}
        {checks}
        {review && <span className="text-faint">·</span>}
        {review && <span>{review}</span>}
      </div>
      {!compact && (
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-faint">
          <GitBranch size={11} className="shrink-0" />
          <span className="truncate">{pr.branch}</span>
        </div>
      )}
    </div>
  );
}

/** The Board as segments, the step in progress in its colour. */
export function StepsBar({ workspace, className }: { workspace: string; className?: string }) {
  const board = useMap((s) => s.boards[workspace]);
  if (!board || board.steps.length === 0) return null;
  return (
    <span className={cx("flex min-w-0 flex-1 gap-1", className)}>
      {board.steps.map((step) => (
        <span
          key={step.id}
          title={step.text}
          className={cx(
            "h-1.5 min-w-2 flex-1 rounded-full",
            step.status === "done" ? "bg-success" : step.status === "in_progress" ? "bg-attention" : step.status === "blocked" ? "bg-danger" : "bg-line-strong",
          )}
        />
      ))}
    </span>
  );
}

function TaskInfo({ task, workspace }: { task: Task; workspace: WorkspaceInfo }) {
  const board = useMap((s) => s.boards[workspace.id]);
  const prs = useMap((s) => s.prs[workspace.id]) ?? [];
  const progress = workspace.board_progress;
  useEffect(() => {
    void loadBoard(workspace.id);
  }, [workspace.id, progress?.done, progress?.total]);
  const current = board?.steps.find((step) => step.status === "in_progress") ?? board?.steps.find((step) => step.status === "pending");
  return (
    <div className="flex flex-col gap-1.5 border-b border-line px-3 py-2.5">
      {progress && (
        <div className="flex items-center gap-2 text-[11.5px] text-muted">
          <span>Progress</span>
          <StepsBar workspace={workspace.id} />
          <span className="tabular-nums text-fg">
            {progress.done}/{progress.total}
          </span>
          <span className="tabular-nums text-faint">{progress.total ? Math.round((100 * progress.done) / progress.total) : 0} %</span>
        </div>
      )}
      <div className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
        <StatusMark kind={task.status.kind} size={12} />
        <StatusWord status={{ ...task.status, board: null }} />
        {current && (
          <>
            <span className="text-faint">·</span>
            <span className="truncate text-muted">{current.text}</span>
          </>
        )}
      </div>
      <PrLine prs={prs} />
      {task.status.changed && <ChangedBanner identifier={task.issue.identifier} workspace={workspace} />}
      <StuckBanner task={task} />
    </div>
  );
}

/** The agent seems stuck, with why: nudge it, or ask the project's agent for a way out. */
export function StuckBanner({ task }: { task: Task }) {
  const reasons = useStuckReasons(task);
  const [busy, setBusy] = useState<"nudge" | "ask" | null>(null);
  if (reasons.length === 0) return null;
  const projectAgent = projectAgentChat(task);
  const run = async (what: "nudge" | "ask") => {
    setBusy(what);
    if (what === "nudge") await nudge(task, reasons);
    else await askProjectAgent(task, reasons);
    setBusy(null);
  };
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-attention/40 bg-attention/10 px-2.5 py-2 text-[11.5px]" data-testid="linear-map-stuck">
      <div className="flex min-w-0 items-start gap-2">
        <Hourglass size={12} className="mt-[3px] shrink-0 text-attention" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-fg">Stuck</span>
          {/* One reason a line; a long command is cut, whole on hover. */}
          {reasons.map((reason) => (
            <span key={reason} className="truncate text-muted" title={reason}>
              {reason}
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Button size="sm" busy={busy === "nudge"} onClick={() => run("nudge")} title="Ask the agent to step back, say what blocks it and change approach">
          Nudge
        </Button>
        {projectAgent && (
          <Button size="sm" busy={busy === "ask"} onClick={() => run("ask")} title="Hand why it is stuck and its last message to the project's agent, for a way out to pass on">
            Ask the project agent
          </Button>
        )}
      </div>
    </div>
  );
}

/** The ticket changed in Linear after the agent read it: tell the agent, with tickets.md rewritten. */
export function ChangedBanner({ identifier, workspace }: { identifier: string; workspace: WorkspaceInfo }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-md border border-attention/40 bg-attention/10 px-2.5 py-1.5 text-[11.5px]">
      <FilePen size={12} className="shrink-0 text-attention" />
      <span className="min-w-0 flex-1 text-muted">
        <span className="text-fg">Changed in Linear</span> since the agent read it.
      </span>
      <Button
        size="sm"
        busy={busy}
        disabled={workspace.state !== "ready"}
        onClick={async () => {
          setBusy(true);
          await briefAgent(workspace, [identifier]);
          setBusy(false);
        }}
      >
        Brief the agent
      </Button>
    </div>
  );
}

/** "Start when unblocked": the map starts the task's agent once each of its blockers is done or merged. */
export function AutoStartToggle({ issue, project }: { issue: LinearGraphIssue; project: string | null }) {
  const on = useMap((s) => s.automation.tasks[issue.identifier] !== undefined);
  const byMilestone = useMap((s) => (issue.milestone ? s.automation.milestones[issue.milestone] !== undefined : false));
  if (byMilestone)
    return (
      <span className="inline-flex items-center gap-1 text-[11.5px] text-accent">
        <Zap size={11} /> Starts on its own: its milestone runs
      </span>
    );
  return (
    <button
      type="button"
      onClick={() => toggleAutoTask(issue.identifier, project)}
      aria-pressed={on}
      title="The map starts its agent as soon as each task blocking it is done in Linear or merged"
      className={cx(
        "inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11.5px]",
        on ? "border-accent/50 bg-accent/10 text-accent" : "border-line text-muted hover:bg-hover hover:text-fg",
      )}
    >
      <Zap size={11} /> {on ? "Starts when unblocked" : "Start when unblocked"}
    </button>
  );
}

function Header({ icon, identifier, title, onOpen, task, linear }: { icon: ReactNode; identifier?: string; title: string; onOpen?: () => void; task?: Task; linear?: string }) {
  const prs = useMap((s) => (task?.status.workspace ? s.prs[task.status.workspace.id] : undefined));
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3" data-task-menu={task ? identifier : undefined}>
      {icon}
      {identifier && <span className="shrink-0 font-mono text-[11.5px] text-faint">{identifier}</span>}
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">{title}</span>
      {onOpen && (
        <IconButton title="Open the workspace" onClick={onOpen}>
          <ExternalLink size={13} />
        </IconButton>
      )}
      {task && <TaskLinks url={task.issue.url} prs={prs} size={13} />}
      {!task && linear && (
        <IconButton title="Open in Linear" onClick={() => void openExternal(linear)}>
          <LinearMark size={13} />
        </IconButton>
      )}
    </div>
  );
}

/** The chat of the selected task: its agent's, or what starting one takes. */
export function TaskChat({ task, project }: { task: Task; project: LinearProjectSummary | null }) {
  const workspace = task.status.workspace;
  const target = useMemo<Target>(() => ({ kind: "task", task, project }), [task, project]);
  const plan = usePlan(target);
  const exploration = plan.exploration;
  const dot = (
    <span
      className={cx(
        "h-2 w-2 shrink-0 rounded-full",
        task.status.kind === "you" ? "bg-attention" : task.status.kind === "working" ? "bg-working" : task.status.kind === "ci" ? "bg-danger" : task.status.kind === "done" ? "bg-success/60" : "bg-line-strong",
      )}
    />
  );
  const shown = workspace ?? exploration;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="linear-map-task-chat">
      <Header icon={dot} identifier={task.issue.identifier} title={task.issue.title} onOpen={shown ? () => leaveLinearMapFor(shown.id) : undefined} task={task} />
      {workspace ? (
        <>
          <TaskInfo task={task} workspace={workspace} />
          <WorkspaceChat workspace={workspace} setup={<Chips target={target} plan={plan} />} />
        </>
      ) : exploration ? (
        <>
          <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-1.5 text-[11.5px] text-faint" data-testid="linear-map-exploration">
            <Telescope size={12} className="text-accent" /> Read-only exploration of {task.issue.identifier}: it reads the code and its PRs, changes nothing.
          </div>
          <WorkspaceChat workspace={exploration} setup={<Chips target={target} plan={plan} />} />
        </>
      ) : (
        <>
          {task.status.blockers.length > 0 && task.status.kind !== "done" && (
            <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-[11.5px] text-faint">
              <span className="min-w-0 flex-1 truncate">Waits for {task.status.blockers.join(", ")}</span>
              <AutoStartToggle issue={task.issue} project={task.project} />
            </div>
          )}
          <ChatLike target={target} plan={plan} />
        </>
      )}
    </div>
  );
}

export function ProjectChat({ project, workspace }: { project: LinearProjectSummary; workspace: WorkspaceInfo | null }) {
  const graph = useMap((s) => s.graphs[project.id]?.data);
  const target = useMemo<Target>(
    () => ({ kind: "project", project, agent: workspace, issues: graph?.issues ?? [], milestones: graph?.milestones ?? [] }),
    [project, workspace, graph],
  );
  const plan = usePlan(target);
  const shown = workspace ?? plan.exploration;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="linear-map-project-chat">
      <Header
        icon={
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-accent/20 text-accent">
            <Box size={12} />
          </span>
        }
        title={project.name}
        onOpen={shown ? () => leaveLinearMapFor(shown.id) : undefined}
        linear={project.url}
      />
      {workspace ? (
        <WorkspaceChat workspace={workspace} setup={<Chips target={target} plan={plan} />} />
      ) : plan.exploration ? (
        <>
          <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-1.5 text-[11.5px] text-faint" data-testid="linear-map-exploration">
            <Telescope size={12} className="text-accent" /> Read-only exploration of the project: it reads, changes nothing.
          </div>
          <WorkspaceChat workspace={plan.exploration} setup={<Chips target={target} plan={plan} />} />
        </>
      ) : (
        <ChatLike target={target} plan={plan} />
      )}
    </div>
  );
}

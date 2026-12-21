// A task on the map: a one-line block (its status mark and title), its state below while an
// agent holds it, filled as its Board advances, its sub-issues inside it.

import type { LinearGraphIssue } from "@chauffeur/protocol";
import { Check, CircleX, FilePen, GitCompareArrows, Hourglass, Lock, LoaderCircle, MessageCircleQuestion, Pause, Play, PlayCircle, Route, Zap } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useWorkspaceSelector, useWorkspaceSession } from "@chauffeur/core/state/session";
import { cx } from "@chauffeur/core/components/ui";
import { type Shared, sharedText } from "../lib/conflicts";
import { STATUS_WORD, type TaskKind, type TaskStatus } from "../lib/status";
import { useStuckReasons } from "../state/agents";
import { useConflicts } from "../state/conflicts";
import { useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { TaskLinks } from "./TaskLinks";

export const TONE: Record<TaskKind, { text: string; border: string; fill: string }> = {
  working: { text: "text-working", border: "border-working/40", fill: "bg-working/12" },
  you: { text: "text-attention", border: "border-attention/60", fill: "bg-attention/12" },
  idle: { text: "text-muted", border: "border-line-strong", fill: "bg-white/[0.05]" },
  ci: { text: "text-danger", border: "border-danger/40", fill: "bg-danger/10" },
  ready: { text: "text-success", border: "border-dashed border-line-strong", fill: "" },
  blocked: { text: "text-faint", border: "border-dashed border-line", fill: "" },
  // Done reads green at a glance: a pale green frame and tint, a pale green check.
  done: { text: "text-success/70", border: "border-success/40", fill: "" },
  started: { text: "text-muted", border: "border-line-strong", fill: "" },
};

export function StatusMark({ kind, size = 12 }: { kind: TaskKind; size?: number }) {
  const icon: Record<TaskKind, ReactNode> = {
    working: <LoaderCircle size={size} className="lm-spin animate-spin" />,
    you: <MessageCircleQuestion size={size} />,
    idle: <Pause size={size} />,
    ci: <CircleX size={size} />,
    ready: <Play size={size - 1} />,
    blocked: <Lock size={size - 1} />,
    done: <Check size={size} />,
    started: <PlayCircle size={size} />,
  };
  return <span className={cx("inline-flex shrink-0", TONE[kind].text)}>{icon[kind]}</span>;
}

/**
 * The small marks a task can carry: started by the map once unblocked, changed in Linear, sharing
 * changed files with another agent's task.
 */
export function TaskMarks({ task, compact = false }: { task: Task; compact?: boolean }) {
  const shared = useConflicts().byTask.get(task.issue.identifier) ?? [];
  const stuck = useStuckReasons(task);
  const auto = useMap(
    (s) =>
      !task.status.workspace &&
      task.status.kind !== "done" &&
      (s.automation.tasks[task.issue.identifier] !== undefined || (task.issue.milestone !== null && s.automation.milestones[task.issue.milestone] !== undefined)),
  );
  if (!auto && !task.status.changed && shared.length === 0 && stuck.length === 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {stuck.length > 0 && <StuckMark reasons={stuck} compact={compact} />}
      {shared.length > 0 && <SharedMark shared={shared} compact={compact} />}
      {auto && (
        <span title="Starts on its own once nothing blocks it" className="inline-flex items-center gap-0.5 rounded bg-accent/15 px-1 text-[10px] leading-[14px] text-accent">
          <Zap size={9} />
          {!compact && "auto"}
        </span>
      )}
      {task.status.changed && (
        <span title="Changed in Linear since its agent read it" className="inline-flex items-center gap-0.5 rounded bg-attention/15 px-1 text-[10px] leading-[14px] text-attention">
          <FilePen size={9} />
          {!compact && "Changed in Linear"}
        </span>
      )}
    </span>
  );
}

/** "Stuck", with why: amber and outlined, apart from the conflicts' filled marks. */
export function StuckMark({ reasons, compact = false }: { reasons: readonly string[]; compact?: boolean }) {
  const title = `Stuck: ${reasons.join("; ")}`;
  return (
    <span
      tabIndex={0}
      title={title}
      aria-label={title}
      className="inline-flex items-center gap-0.5 rounded border border-attention/60 px-1 text-[10px] leading-[12px] text-attention outline-none focus-visible:ring-1 focus-visible:ring-accent"
    >
      <Hourglass size={9} />
      {compact ? "Stuck" : `Stuck · ${reasons[0]}`}
    </span>
  );
}

/** "Shares N files with ENG-x": red for real files, amber when only lockfiles are shared. */
function SharedMark({ shared, compact }: { shared: readonly Shared[]; compact: boolean }) {
  const real = shared.some((one) => !one.lockfileOnly);
  const title = shared
    .map((one) => `Shares with ${one.other}${one.lockfileOnly ? " (lockfile only)" : ""}:\n${one.files.join("\n")}`)
    .join("\n\n");
  return (
    <span
      tabIndex={0}
      title={title}
      aria-label={title}
      className={cx(
        "inline-flex items-center gap-0.5 rounded px-1 text-[10px] leading-[14px] outline-none focus-visible:ring-1 focus-visible:ring-accent",
        real ? "bg-danger/15 text-danger" : "bg-attention/15 text-attention",
      )}
    >
      <GitCompareArrows size={9} />
      {compact ? shared[0].files.length : sharedText(shared)}
    </span>
  );
}

/** Flashes green once when the Board's done count grows. */
function useStepFlash(done: number | undefined): boolean {
  const last = useRef(done);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (done !== undefined && last.current !== undefined && done > last.current) {
      setFlash(true);
      const timer = setTimeout(() => setFlash(false), 900);
      last.current = done;
      return () => clearTimeout(timer);
    }
    last.current = done;
  }, [done]);
  return flash;
}

/** Whether one of the workspace's chats is thinking now: its last item, still streaming. */
function useThinking(workspace: string): boolean {
  const session = useWorkspaceSession(workspace);
  const chats = useWorkspaceSelector(session, (state) => state.chats);
  return Object.values(chats).some((chat) => {
    const last = chat.items.at(-1) as { kind?: string; streaming?: boolean } | undefined;
    return chat.working && last?.kind === "thinking" && last.streaming === true;
  });
}

/** "Thinking…" while the agent thinks, else "Running": its session is followed only meanwhile. */
export function RunningWord({ workspace }: { workspace: string }) {
  return useThinking(workspace) ? <span className="lm-think">Thinking…</span> : <>{STATUS_WORD.working}</>;
}

export function StatusWord({ status }: { status: TaskStatus }) {
  const word = STATUS_WORD[status.kind];
  if (!word) return null;
  return (
    <span className={cx("text-[10.5px] leading-[14px]", TONE[status.kind].text)}>
      {status.kind === "working" && status.workspace ? <RunningWord workspace={status.workspace.id} /> : word}
      {status.board && (
        <span className="text-faint">
          {" · "}
          {status.board.done}/{status.board.total} steps
        </span>
      )}
    </span>
  );
}

export function TaskBlock({
  task,
  subs,
  tasks,
  width,
  height,
  selected,
  critical = false,
  onSelect,
}: {
  task: Task;
  subs: LinearGraphIssue[];
  tasks: Map<string, Task>;
  width: number;
  /** As the layout computed it, so that the wires meet the block. */
  height?: number;
  selected: boolean;
  /** On its milestone's critical path, while Overview shows it. */
  critical?: boolean;
  onSelect: (identifier: string) => void;
}) {
  const { issue, status } = task;
  const tone = TONE[status.kind];
  const pct = status.board && status.board.total > 0 ? (100 * status.board.done) / status.board.total : 0;
  const flash = useStepFlash(status.board?.done);
  const text = status.kind === "done" ? "text-muted" : status.kind === "blocked" ? "text-muted" : "text-fg";
  const doneSubs = subs.filter((sub) => sub.state_type === "completed").length;
  const prs = useMap((s) => (status.workspace ? s.prs[status.workspace.id] : undefined));
  return (
    <div className={cx("group/block relative rounded-md", critical && !selected && "outline outline-[1.5px] outline-offset-2 outline-accent/80")} style={{ width }}>
      <button
        type="button"
        data-ticket={issue.identifier}
        data-task-menu={issue.identifier}
        title={`${issue.identifier} · ${issue.title}`}
        style={height ? { height } : undefined}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(issue.identifier);
        }}
        className={cx(
          "relative block w-full overflow-hidden rounded-md border text-left text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-accent",
          status.kind === "done" ? "bg-success/[0.06]" : "bg-panel",
          selected ? "border-accent" : tone.border,
          status.kind === "you" && "lm-you",
          flash && "lm-step",
        )}
      >
        <div className="relative flex min-h-8 flex-col justify-center px-2.5 py-1.5">
          {tone.fill && pct > 0 && <span className={cx("lm-fill pointer-events-none absolute inset-y-0 left-0", tone.fill)} style={{ width: `${pct}%` }} />}
          <span className="relative flex min-w-0 items-center gap-2 pr-9">
            <StatusMark kind={status.kind} />
            <span className={cx("min-w-0 flex-1 truncate", text)}>{issue.title}</span>
            <TaskMarks task={task} compact />
          </span>
          {STATUS_WORD[status.kind] && (
            <span className="relative mt-0.5 pl-5">
              <StatusWord status={status} />
            </span>
          )}
        </div>
        {subs.length > 0 && (
          <div className="border-t border-line/70 bg-bg/40 px-2.5 pt-1 pb-1">
            <div className="mb-0.5 text-[10.5px] text-faint">
              Sub-issues · {doneSubs}/{subs.length}
            </div>
            {subs.map((sub) => {
              const subTask = tasks.get(sub.identifier);
              const kind = subTask?.status.kind ?? "ready";
              return (
                <div key={sub.identifier} className="flex h-6 min-w-0 items-center gap-2 text-[11.5px]">
                  <StatusMark kind={kind} size={11} />
                  <span className={cx("min-w-0 flex-1 truncate", kind === "done" ? "text-faint" : "text-muted")}>{sub.title}</span>
                  {STATUS_WORD[kind] && kind !== "ready" && <span className={cx("shrink-0 text-[10.5px]", TONE[kind].text)}>{STATUS_WORD[kind]}</span>}
                </div>
              );
            })}
          </div>
        )}
      </button>
      <div className="absolute top-[7px] right-1.5">
        <TaskLinks url={issue.url} prs={prs} />
      </div>
      {selected && (
        <>
          {["-left-[3px] -top-[3px]", "-right-[3px] -top-[3px]", "-left-[3px] -bottom-[3px]", "-right-[3px] -bottom-[3px]"].map((at) => (
            <span key={at} className={cx("pointer-events-none absolute h-[6px] w-[6px] border border-accent bg-bg", at)} />
          ))}
        </>
      )}
    </div>
  );
}

/** A ready task on its milestone's critical path: starting it first shortens the milestone. */
export function CriticalChip() {
  return (
    <span
      title="On the critical path: the longest chain of tasks still to do. Starting it first shortens its milestone"
      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent/15 px-1 text-[10px] leading-[14px] text-accent"
    >
      <Route size={9} /> critical
    </span>
  );
}

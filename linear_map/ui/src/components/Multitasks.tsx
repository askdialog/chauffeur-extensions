// Live · Multitasks: one column per pinned project or task, then the user's projects and their
// tasks in no project that have an agent at work, the chat taking most of its height.
// Three columns show; the next ones fold on the right edge. A project's banner is its tree in
// miniature, the project card anchored left; enlarged, the column widens, the whole tree shows and
// the chat folds into a bar. A task's banner is the task itself.

import { Box, ChevronUp, Maximize2, MessageCircleQuestion, Minimize2, LoaderCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { cx } from "@chauffeur/core/components/ui";
import type { Pin } from "../lib/pins";
import { multitaskColumns } from "../lib/mine";
import { shortcutOf } from "../lib/pins";
import { PRIORITY_LABEL } from "../lib/status";
import { select } from "../state/actions";
import { setMap, useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { ProjectChat, StepsBar, TaskChat } from "./AgentChat";
import { TaskLinks } from "./TaskLinks";
import { useProject, useProjectAgent } from "./Overview";
import { ProjectTree } from "./ProjectTree";
import { StatusMark, StatusWord, TaskMarks } from "./TaskBlock";

const SHOWN = 3;

export function Multitasks({ tasks }: { tasks: Map<string, Task> }) {
  const pinned = useMap((s) => s.pins);
  const live = useMap((s) => s.live);
  const pins = useMemo(
    () =>
      multitaskColumns(
        pinned,
        live,
        [...tasks.values()].map((task) => ({
          identifier: task.issue.identifier,
          title: task.issue.title,
          project: task.issue.project,
          agent: !!task.status.workspace && task.status.kind !== "done",
        })),
      ),
    [pinned, live, tasks],
  );
  const enlarged = useMap((s) => s.enlarged);
  const selection = useMap((s) => s.selection);
  // The columns shown: the selected pin's window of three.
  const selectedIndex = selection ? pins.findIndex((pin) => pin.id === selection.id) : -1;
  const [start, setStart] = useState(0);
  const first = selectedIndex >= 0 && (selectedIndex < start || selectedIndex >= start + SHOWN) ? Math.max(0, selectedIndex - SHOWN + 1) : start;
  const shown = pins.slice(first, first + SHOWN);
  const folded = pins.filter((pin) => !shown.includes(pin));
  if (pins.length === 0)
    return (
      <div className="flex flex-1 items-center justify-center px-6 text-center text-[12px] text-faint">
        No agent at work on your projects or tasks yet. Start one from Tasks, or pin a project or a task: each gets its column here.
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1" data-testid="linear-map-columns">
      {shown.map((pin) => (
        <Column key={`${pin.kind}:${pin.id}`} pin={pin} pins={live} tasks={tasks} enlarged={enlarged === pin.id} />
      ))}
      {folded.map((pin) => (
        <FoldedColumn
          key={`${pin.kind}:${pin.id}`}
          pin={pin}
          pins={live}
          tasks={tasks}
          onOpen={() => {
            const index = pins.indexOf(pin);
            setStart(Math.max(0, index - SHOWN + 1));
            select(pin.kind, pin.id);
          }}
        />
      ))}
    </div>
  );
}

function counts(tasks: Map<string, Task>, project: string) {
  let you = 0;
  let running = 0;
  for (const task of tasks.values()) {
    if (task.project !== project) continue;
    if (task.status.kind === "you") you += 1;
    if (task.status.kind === "working") running += 1;
  }
  return { you, running };
}

function Counts({ you, running }: { you: number; running: number }) {
  return (
    <>
      {you > 0 && (
        <span className="inline-flex items-center gap-0.5 text-attention">
          <MessageCircleQuestion size={11} />
          {you}
        </span>
      )}
      {running > 0 && (
        <span className="inline-flex items-center gap-0.5 text-working">
          <LoaderCircle size={11} />
          {running}
        </span>
      )}
    </>
  );
}

function Column({ pin, pins, tasks, enlarged }: { pin: Pin; pins: Pin[]; tasks: Map<string, Task>; enlarged: boolean }) {
  const selection = useMap((s) => s.selection);
  const active = selection?.id === pin.id;
  return (
    <section
      className={cx("flex min-w-[320px] flex-col border-r border-line", enlarged ? "flex-[2]" : "flex-1", active && "shadow-[inset_0_2px_0_var(--color-accent)]")}
      onClick={() => select(pin.kind, pin.id)}
    >
      {pin.kind === "project" ? <ProjectColumn pin={pin} pins={pins} tasks={tasks} enlarged={enlarged} /> : <TaskColumn pin={pin} pins={pins} tasks={tasks} />}
    </section>
  );
}

function ProjectColumn({ pin, pins, tasks, enlarged }: { pin: Pin; pins: Pin[]; tasks: Map<string, Task>; enlarged: boolean }) {
  const cached = useMap((s) => s.graphs[pin.id]);
  const preview = useMap((s) => s.preview);
  const project = useProject(pin.id);
  const agent = useProjectAgent(pin.id);
  const selection = useMap((s) => s.selection);
  const shortcut = shortcutOf(pins, "project", pin.id);
  const { you, running } = counts(tasks, pin.id);
  const total = cached ? cached.data.issues.filter((issue) => !issue.parent).length : 0;
  const done = cached ? cached.data.issues.filter((issue) => !issue.parent && issue.state_type === "completed").length : 0;
  const scale = enlarged ? 0.62 : 0.45;
  const tree = cached && (
    <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}>
      <ProjectTree
        graph={cached.data}
        tasks={tasks}
        selected={selection?.kind === "task" ? selection.id : null}
        active={false}
        pin={null}
        onSelectTask={(id) => select("task", id)}
        onSelectProject={() => select("project", pin.id)}
      />
    </div>
  );
  return (
    <>
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-[12px]">
        {shortcut && <span className="rounded border border-line px-1 text-[10.5px] text-faint">⌘{shortcut}</span>}
        <span className="min-w-0 flex-1 truncate font-medium text-fg">{pin.title}</span>
        <Counts you={you} running={running} />
        {cached && (
          <span className="tabular-nums text-faint">
            {done}/{total}
          </span>
        )}
      </header>
      {preview && cached && !enlarged && (
        <div className="relative h-[124px] shrink-0 overflow-hidden border-b border-line bg-white/[0.015] lm-dots">
          <div className="absolute inset-y-0 left-0 z-10 flex w-[118px] flex-col justify-center gap-1 border-r border-line bg-panel px-3">
            <span className="flex items-center gap-1.5 text-[10.5px] text-faint">
              <Box size={11} className="text-accent" /> Project
            </span>
            <span className="line-clamp-2 text-[12px] font-medium text-fg">{project?.name ?? pin.title}</span>
            <span className="h-1 w-full overflow-hidden rounded-full bg-line">
              <span className="lm-fill block h-full bg-success/80" style={{ width: `${total ? (100 * done) / total : 0}%` }} />
            </span>
          </div>
          <div className="absolute inset-y-0 right-0 left-[118px] overflow-hidden">
            <div className="-translate-x-[4px] -translate-y-[24px]">{tree}</div>
          </div>
          <EnlargeButton id={pin.id} enlarged={false} />
        </div>
      )}
      {enlarged && cached ? (
        <>
          <div className="relative min-h-0 flex-1 overflow-auto border-b border-line lm-dots">
            {tree}
            <EnlargeButton id={pin.id} enlarged />
          </div>
          <button
            type="button"
            onClick={() => setMap({ enlarged: null })}
            className="flex h-10 shrink-0 items-center gap-2 px-3 text-left text-[12px] text-muted hover:bg-hover"
            title="Reduce: the chat comes back"
          >
            <Box size={12} className="text-accent" />
            <span className="min-w-0 flex-1 truncate">{project?.name ?? pin.title}: the project's chat</span>
            <ChevronUp size={13} />
          </button>
        </>
      ) : project ? (
        <ProjectChat project={project} workspace={agent} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-[12px] text-faint">Reading the project…</div>
      )}
    </>
  );
}

function EnlargeButton({ id, enlarged }: { id: string; enlarged: boolean }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        setMap({ enlarged: enlarged ? null : id });
      }}
      title={enlarged ? "Reduce" : "Enlarge: the whole tree"}
      aria-label={enlarged ? "Reduce" : "Enlarge"}
      className="absolute top-2 right-2 z-10 grid h-7 w-7 place-items-center rounded-md border border-line bg-panel text-muted hover:bg-hover hover:text-fg"
    >
      {enlarged ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
    </button>
  );
}

function TaskColumn({ pin, pins, tasks }: { pin: Pin; pins: Pin[]; tasks: Map<string, Task> }) {
  const task = tasks.get(pin.id);
  const preview = useMap((s) => s.preview);
  const prs = useMap((s) => (task?.status.workspace ? s.prs[task.status.workspace.id] : undefined)) ?? [];
  const project = useProject(task?.issue.project ?? null);
  const shortcut = shortcutOf(pins, "task", pin.id);
  if (!task) return <div className="flex flex-1 items-center justify-center text-[12px] text-faint">Reading {pin.id}…</div>;
  const board = task.status.board;
  return (
    <>
      <header
        tabIndex={-1}
        data-task-menu={task.issue.identifier}
        className={cx("flex shrink-0 flex-col gap-1 border-b border-line px-3 py-2 outline-none", !preview && "h-10 justify-center")}
      >
        <div className="flex items-center gap-2 text-[11.5px] text-faint">
          {shortcut && <span className="rounded border border-line px-1 text-[10.5px]">⌘{shortcut}</span>}
          <span>Task</span>
          <span className="font-mono">{task.issue.identifier}</span>
          <span>· {task.issue.project_name ?? "No project"}</span>
          <span className="flex-1" />
          {task.issue.priority > 0 && <span className="text-muted">{PRIORITY_LABEL[task.issue.priority]}</span>}
          <TaskLinks url={task.issue.url} prs={prs} />
        </div>
        {preview && (
          <>
            <div className="line-clamp-2 text-[13px] font-medium text-fg">{task.issue.title}</div>
            <div className="flex items-center gap-2 text-[11.5px]">
              <StatusMark kind={task.status.kind} />
              <StatusWord status={{ ...task.status, board: null }} />
              <TaskMarks task={task} />
              {task.status.workspace && <StepsBar workspace={task.status.workspace.id} />}
              {board && (
                <span className="tabular-nums text-muted">
                  {board.done}/{board.total} steps
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11.5px] text-faint">
              <span>{task.status.blockers.length ? `Waits for ${task.status.blockers.join(", ")}` : "No blocking relations"}</span>
            </div>
          </>
        )}
      </header>
      <TaskChat task={task} project={project} />
    </>
  );
}

function FoldedColumn({ pin, pins, tasks, onOpen }: { pin: Pin; pins: Pin[]; tasks: Map<string, Task>; onOpen: () => void }) {
  const shortcut = shortcutOf(pins, pin.kind, pin.id);
  const task = pin.kind === "task" ? tasks.get(pin.id) : undefined;
  const { you, running } = pin.kind === "project" ? counts(tasks, pin.id) : { you: task?.status.kind === "you" ? 1 : 0, running: task?.status.kind === "working" ? 1 : 0 };
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${pin.title}: show its column`}
      className="flex w-11 shrink-0 flex-col items-center gap-2 border-r border-line py-2 text-[11px] text-faint hover:bg-hover"
    >
      {shortcut && <span className="rounded border border-line px-1 text-[10.5px]">⌘{shortcut}</span>}
      {pin.kind === "project" ? <Box size={13} className="text-accent" /> : task ? <StatusMark kind={task.status.kind} /> : null}
      <span className="flex flex-col items-center gap-1">
        <Counts you={you} running={running} />
      </span>
      <span className="min-h-0 flex-1 overflow-hidden text-muted [writing-mode:vertical-rl]">{pin.title}</span>
    </button>
  );
}

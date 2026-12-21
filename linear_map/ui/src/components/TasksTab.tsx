// Tasks: the team's projects, their progress and agents; a project unfolds on its tasks to start
// (▶ Start, or what they wait for). Start ready, New task and New project start agents: the map
// itself never writes to Linear.

import type { LinearProjectSummary } from "@chauffeur/protocol";
import { Box, ChevronDown, ChevronRight, Circle, CircleDashed, LoaderCircle, Lock, MessagesSquare, Pin as PinIcon, Play, Plus, Search, Sparkles, Zap } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Button, cx, inputClass, Spinner } from "@chauffeur/core/components/ui";
import { isPinned, shortcutOf } from "../lib/pins";
import { isDone } from "../lib/status";
import { startTasks, toggleAnswerFirst, togglePin, toggleRunMilestone } from "../state/actions";
import { PrChip } from "./PrChip";
import { TaskLinks } from "./TaskLinks";
import { loadGraph, loadLoneTasks, loadMine, loadProjects, useMap } from "../state/map";
import { projectTasks, type Task } from "../state/tasks";
import { AutoStartToggle } from "./AgentChat";
import { CriticalChip, TaskMarks } from "./TaskBlock";
import { NewProjectDialog, NewTaskDialog, StartReadyDialog } from "./Dialogs";

type Filter = "mine" | "all" | "ready" | "not_started" | "pinned";

export function TasksTab({ tasks }: { tasks: Map<string, Task> }) {
  const allProjects = useMap((s) => s.projects);
  const mine = useMap((s) => s.mine);
  const loading = useMap((s) => s.loading.projects);
  const pins = useMap((s) => s.pins);
  const graphs = useMap((s) => s.graphs);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("mine");
  // "My projects" lists the user's own (Linear may hold some outside their teams'); the rest, the teams'.
  const projects = filter === "mine" ? mine : allProjects;
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: "start"; project: LinearProjectSummary } | { kind: "task" } | { kind: "project" } | null>(null);

  useEffect(() => {
    void loadProjects();
    void loadMine();
    void loadLoneTasks();
  }, []);
  const lone = useMap((s) => s.lone);
  // The trees of the first projects, to count their tasks to start; the others as they unfold.
  useEffect(() => {
    for (const project of projects?.data.slice(0, 12) ?? []) if (!graphs[project.id]) void loadGraph(project.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  const list = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (projects?.data ?? []).filter((project) => {
      if (filter === "pinned" && !isPinned(pins, "project", project.id)) return false;
      if (filter === "not_started" && project.status_type !== "backlog" && project.status_type !== "planned") return false;
      if (filter === "ready") {
        const counts = projectTasks(graphs[project.id]?.data.issues, tasks);
        if (!counts || counts.ready.length === 0) return false;
      }
      if (!text) return true;
      if (project.name.toLowerCase().includes(text)) return true;
      return graphs[project.id]?.data.issues.some((issue) => issue.identifier.toLowerCase().includes(text) || issue.title.toLowerCase().includes(text)) ?? false;
    });
  }, [projects, filter, query, pins, graphs, tasks]);

  const readyTotal = (allProjects?.data ?? []).reduce((sum, project) => sum + (projectTasks(graphs[project.id]?.data.issues, tasks)?.ready.length ?? 0), 0);
  const notStarted = (allProjects?.data ?? []).filter((project) => project.status_type === "backlog" || project.status_type === "planned").length;
  const pinnedProjects = pins.filter((pin) => pin.kind === "project").length;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="linear-map-tasks">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <label className="relative w-60">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a project or a task" aria-label="Find a project or a task" className={cx(inputClass, "h-7 pl-8")} />
        </label>
        <FilterChip on={filter === "mine"} onClick={() => setFilter("mine")} count={mine?.data.length}>
          My projects
        </FilterChip>
        <FilterChip on={filter === "all"} onClick={() => setFilter("all")} count={allProjects?.data.length}>
          All projects
        </FilterChip>
        <FilterChip on={filter === "ready"} onClick={() => setFilter("ready")} count={readyTotal}>
          Ready to start
        </FilterChip>
        <FilterChip on={filter === "not_started"} onClick={() => setFilter("not_started")} count={notStarted}>
          Not started
        </FilterChip>
        <FilterChip on={filter === "pinned"} onClick={() => setFilter("pinned")} count={pinnedProjects}>
          Pinned
        </FilterChip>
        <span className="flex-1" />
        <Button size="sm" onClick={() => setDialog({ kind: "task" })}>
          <Plus size={12} /> New task
        </Button>
        <Button size="sm" variant="primary" onClick={() => setDialog({ kind: "project" })}>
          <Sparkles size={12} /> New project with an agent
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {!projects && loading && (
          <div className="flex h-40 items-center justify-center gap-2 text-[12px] text-faint">
            <Spinner /> Reading your projects from Linear…
          </div>
        )}
        {projects && list.length === 0 && <div className="p-6 text-center text-[12px] text-faint">No project matches.</div>}
        {list.map((project) => (
          <ProjectRow
            key={project.id}
            project={project}
            tasks={tasks}
            open={open === project.id}
            onToggle={() => {
              setOpen(open === project.id ? null : project.id);
              if (!graphs[project.id]) void loadGraph(project.id);
            }}
            onStartReady={() => setDialog({ kind: "start", project })}
          />
        ))}
        {lone.length > 0 && filter !== "not_started" && (
          <div className="pt-2">
            <SectionTitle>Your tasks without a project · {lone.length}</SectionTitle>
            {lone.flatMap((issue) => {
              const task = tasks.get(issue.identifier);
              if (!task || (filter === "ready" && task.status.kind !== "ready") || (filter === "pinned" && !isPinned(pins, "task", issue.identifier))) return [];
              if (query.trim() && !`${issue.identifier} ${issue.title}`.toLowerCase().includes(query.trim().toLowerCase())) return [];
              return [<TaskRow key={issue.identifier} task={task} project={null} />];
            })}
          </div>
        )}
      </div>
      {dialog?.kind === "start" && <StartReadyDialog project={dialog.project} tasks={tasks} onClose={() => setDialog(null)} />}
      {dialog?.kind === "task" && <NewTaskDialog projects={projects?.data ?? []} onClose={() => setDialog(null)} />}
      {dialog?.kind === "project" && <NewProjectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function FilterChip({ on, onClick, count, children }: { on: boolean; onClick: () => void; count?: number; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx("flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px]", on ? "border border-line-strong bg-raised text-fg" : "text-muted hover:bg-hover hover:text-fg")}
    >
      {children}
      {count !== undefined && <span className="tabular-nums text-faint">{count}</span>}
    </button>
  );
}

function ProjectRow({
  project,
  tasks,
  open,
  onToggle,
  onStartReady,
}: {
  project: LinearProjectSummary;
  tasks: Map<string, Task>;
  open: boolean;
  onToggle: () => void;
  onStartReady: () => void;
}) {
  const cached = useMap((s) => s.graphs[project.id]);
  const loading = useMap((s) => s.loading[project.id]);
  const pins = useMap((s) => s.pins);
  const counts = projectTasks(cached?.data.issues, tasks);
  const pinned = isPinned(pins, "project", project.id);
  const shortcut = shortcutOf(pins, "project", project.id);
  const [more, setMore] = useState(false);
  const answerFirst = useMap((s) => s.automation.answerFirst[project.id] === true);
  return (
    <div className="border-b border-line">
      <div className="flex h-12 items-center gap-3 px-4 hover:bg-hover/50">
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
          {open ? <ChevronDown size={14} className="text-faint" /> : <ChevronRight size={14} className="text-faint" />}
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-accent/20 text-accent">
            <Box size={12} />
          </span>
          <span className="truncate text-[13px] text-fg">{project.name}</span>
        </button>
        {project.status && <span className="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted">{project.status}</span>}
        <span className="w-14 text-right text-[11.5px] tabular-nums text-muted">
          {counts ? `${counts.done}/${counts.total}` : `${Math.round(project.progress * 100)} %`}
        </span>
        <span className="flex w-8 items-center gap-1 text-[11.5px] text-working">
          {counts && counts.running > 0 && (
            <>
              <LoaderCircle size={11} /> {counts.running}
            </>
          )}
        </span>
        <span className="w-[120px] text-right">
          {counts && counts.ready.length > 0 && (
            <Button size="sm" onClick={onStartReady}>
              <Play size={11} /> Start ready · {counts.ready.length}
            </Button>
          )}
        </span>
        <button
          type="button"
          onClick={() => toggleAnswerFirst(project.id)}
          aria-pressed={answerFirst}
          title={
            answerFirst
              ? "Project agent answers first: its tasks' questions go to it; it brings you only what it cannot settle. Click to stop"
              : "Project agent answers first: let it answer its tasks' questions before you"
          }
          className={cx("grid h-6 w-6 place-items-center rounded", answerFirst ? "text-accent" : "text-faint hover:text-fg")}
        >
          <MessagesSquare size={12} />
        </button>
        <button
          type="button"
          onClick={() => togglePin({ kind: "project", id: project.id, title: project.name })}
          className={cx("flex h-6 w-14 items-center justify-end gap-1 rounded text-[11px]", pinned ? "text-accent" : "text-faint hover:text-fg")}
          title={pinned ? "Unpin" : "Pin: show it in Live"}
        >
          <PinIcon size={11} /> {pinned ? (shortcut ? `⌘${shortcut}` : "") : "Pin"}
        </button>
      </div>
      {open && (
        <div className="pb-2">
          {!counts && (
            <div className="flex items-center gap-2 px-12 py-3 text-[12px] text-faint">
              {loading ? <Spinner /> : null} Reading its tasks…
            </div>
          )}
          {counts && cached && <Milestones project={project.id} graph={cached.data} />}
          {counts && (
            <>
              <SectionTitle>Ready to start · {counts.ready.length}</SectionTitle>
              {counts.ready.map((task) => (
                <TaskRow key={task.issue.identifier} task={task} project={project} critical={counts.critical.has(task.issue.identifier)} />
              ))}
              {counts.waiting.length > 0 && <SectionTitle>Waiting on another task · {counts.waiting.length}</SectionTitle>}
              {(more ? counts.waiting : counts.waiting.slice(0, 4)).map((task) => (
                <TaskRow key={task.issue.identifier} task={task} project={project} />
              ))}
              {!more && counts.waiting.length > 4 && (
                <button type="button" onClick={() => setMore(true)} className="px-12 py-2 text-[12px] text-muted hover:text-fg">
                  Show {counts.waiting.length - 4} more
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="border-b border-line/60 px-12 pt-3 pb-2 text-[11px] tracking-wide text-faint uppercase">{children}</div>;
}

function TaskRow({ task, project, critical = false }: { task: Task; project: LinearProjectSummary | null; critical?: boolean }) {
  const [busy, setBusy] = useState(false);
  const pins = useMap((s) => s.pins);
  const prs = useMap((s) => (task.status.workspace ? s.prs[task.status.workspace.id] : undefined));
  const ready = task.status.kind === "ready";
  return (
    <div
      tabIndex={-1}
      data-task-menu={task.issue.identifier}
      className="group flex h-10 items-center gap-3 border-b border-line/60 px-12 text-[12.5px] outline-none hover:bg-hover/50 focus-visible:bg-hover/50"
    >
      {ready ? <Circle size={13} className="shrink-0 text-muted" /> : <CircleDashed size={13} className="shrink-0 text-faint" />}
      <span className="w-20 shrink-0 font-mono text-[11.5px] text-faint">{task.issue.identifier}</span>
      <span className={cx("min-w-0 flex-1 truncate", ready ? "text-fg" : "text-muted")}>{task.issue.title}</span>
      {critical && <CriticalChip />}
      <TaskMarks task={task} />
      <PrChip prs={prs} />
      {!task.issue.project && (
        <button type="button" onClick={() => togglePin({ kind: "task", id: task.issue.identifier, title: task.issue.title })} className="text-[11px] text-faint hover:text-fg">
          {isPinned(pins, "task", task.issue.identifier) ? "Unpin" : "Pin"}
        </button>
      )}
      {task.status.workspace ? (
        <span className="text-[11.5px] text-muted">{task.status.kind === "you" ? "Your turn" : "Has an agent"}</span>
      ) : ready || task.status.kind === "started" ? (
        <>
          <span className="text-[11.5px] text-success">{ready ? "Ready" : "Started"}</span>
          <Button
            size="sm"
            variant="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              await startTasks(project, [task.issue]);
              setBusy(false);
            }}
          >
            <Play size={11} /> Start
          </Button>
        </>
      ) : (
        <>
          <span className="flex items-center gap-1 text-[11.5px] text-faint">
            <Lock size={11} /> Waits for <span className="font-mono">{task.status.blockers.join(", ")}</span>
          </span>
          <AutoStartToggle issue={task.issue} project={project?.id ?? task.issue.project} />
        </>
      )}
      <TaskLinks url={task.issue.url} prs={prs} />
    </div>
  );
}

/** The project's milestones still open, each with its "Run milestone" switch. */
function Milestones({ project, graph }: { project: string; graph: { milestones: Array<{ id: string; name: string }>; issues: Array<{ milestone: string | null; state_type: string | null }> } }) {
  const running = useMap((s) => s.automation.milestones);
  const open = graph.milestones.filter((m) => graph.issues.some((issue) => issue.milestone === m.id && !isDone(issue)));
  if (open.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-line/60 px-12 py-2 text-[11.5px]">
      <span className="mr-1 text-faint">Milestones</span>
      {open.map((m) => {
        const on = running[m.id] !== undefined;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => toggleRunMilestone(m.id, project)}
            aria-pressed={on}
            title={on ? "Running: each of its tasks starts as soon as nothing blocks it. Click to stop" : "Run milestone: start each of its tasks as soon as nothing blocks it"}
            className={cx(
              "inline-flex h-6 items-center gap-1 rounded-md border px-2",
              on ? "border-accent/50 bg-accent/10 text-accent" : "border-line text-muted hover:bg-hover hover:text-fg",
            )}
          >
            <Zap size={11} /> {m.name}
            {on && <span className="text-[10.5px]">· running</span>}
          </button>
        );
      })}
    </div>
  );
}

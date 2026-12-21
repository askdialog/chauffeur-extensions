// Live · Overview: the pinned projects and the user's own as trees, the tasks pinned without a
// project in their own frame, and one chat on the right, the selection's.

import type { LinearProjectSummary, WorkspaceInfo } from "@chauffeur/protocol";
import { GitMerge, Maximize, Minus, Pin as PinIcon, Plus, Route } from "lucide-react";
import { useApp } from "@chauffeur/core/state/app";
import { Button, cx, EmptyState, Spinner } from "@chauffeur/core/components/ui";
import { isPinned, shortcutOf } from "../lib/pins";
import { select, togglePin } from "../state/actions";
import { setConflicts, setDisplay, setMap, useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { ProjectChat, TaskChat } from "./AgentChat";
import { ProjectTree } from "./ProjectTree";
import { TaskBlock } from "./TaskBlock";

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25];

export function Overview({ tasks }: { tasks: Map<string, Task> }) {
  const pins = useMap((s) => s.pins);
  const live = useMap((s) => s.live);
  const mineRead = useMap((s) => s.mine !== null);
  const graphs = useMap((s) => s.graphs);
  const loading = useMap((s) => s.loading);
  const selection = useMap((s) => s.selection);
  const zoom = useMap((s) => s.zoom);
  const critical = useMap((s) => s.critical);
  const rebase = useMap((s) => s.conflicts.rebase_after_merge);
  const projectPins = live.filter((pin) => pin.kind === "project");
  const taskPins = live.filter((pin) => pin.kind === "task");
  const lone = taskPins.flatMap((pin) => {
    const task = tasks.get(pin.id);
    return task ? [task] : [];
  });

  if (live.length === 0)
    return !mineRead ? (
      <div className="flex flex-1 items-center justify-center gap-2 text-[12px] text-faint">
        <Spinner /> Reading your projects from Linear…
      </div>
    ) : (
      <EmptyState icon={<PinIcon size={20} />} title="No project of yours yet">
        <div className="flex flex-col items-center gap-3">
          <span>Your projects show here on their own: those you lead, belong to or have a task in. Pin any other project or task in Tasks.</span>
          <Button size="sm" onClick={() => setMap({ tab: "tasks" })}>
            Open Tasks
          </Button>
        </div>
      </EmptyState>
    );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="relative min-w-0 flex-1">
        <div className="lm-dots absolute inset-0 overflow-auto" onClick={() => setMap({ selection: null })} data-testid="linear-map-canvas">
          <div className="flex w-max flex-col gap-8 p-4" style={{ transform: `scale(${zoom})`, transformOrigin: "0 0" }}>
            {projectPins.map((pin) => {
              const cached = graphs[pin.id];
              const active = selection?.kind === "project" && selection.id === pin.id;
              if (!cached)
                return (
                  <section key={pin.id} className="flex h-16 w-[420px] items-center gap-2 rounded-lg border border-line/60 px-4 text-[12px] text-faint">
                    {loading[pin.id] ? <Spinner /> : null} {pin.title}
                  </section>
                );
              return (
                <ProjectTree
                  key={pin.id}
                  graph={cached.data}
                  tasks={tasks}
                  selected={selection?.kind === "task" ? selection.id : null}
                  active={active}
                  pin={isPinned(pins, "project", pin.id) ? (shortcutOf(live, "project", pin.id) ?? 0) : null}
                  onPin={() => togglePin(pin)}
                  onSelectTask={(id) => select("task", id)}
                  onSelectProject={() => select("project", pin.id)}
                />
              );
            })}
            {lone.length > 0 && (
              <section className="rounded-lg border border-line/60 bg-white/[0.015] p-4" data-testid="linear-map-no-project">
                <div className="mb-3 text-[11.5px] text-muted">No project</div>
                <div className="grid grid-cols-[repeat(3,204px)] gap-3">
                  {lone.map((task) => (
                    <div key={task.issue.identifier} className="flex flex-col gap-1">
                      <span className="flex items-center gap-1 text-[10.5px] text-accent">
                        <PinIcon size={10} />
                        {shortcutOf(live, "task", task.issue.identifier) ? `⌘${shortcutOf(live, "task", task.issue.identifier)}` : null}
                        <span className="font-mono text-faint">{task.issue.identifier}</span>
                      </span>
                      <TaskBlock
                        task={task}
                        subs={[]}
                        tasks={tasks}
                        width={204}
                        selected={selection?.kind === "task" && selection.id === task.issue.identifier}
                        onSelect={(id) => select("task", id)}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
        <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-lg border border-line bg-panel px-1 py-0.5 text-[11.5px] text-muted">
          <button
            type="button"
            aria-pressed={critical}
            title={critical ? "Critical path: shown. The longest chain of tasks still to do, per milestone" : "Show the critical path: the longest chain of tasks still to do, per milestone"}
            className={cx("flex h-6 items-center gap-1 rounded px-1.5 hover:bg-hover", critical && "text-accent")}
            onClick={() => setDisplay({ critical: !critical })}
            data-testid="linear-map-critical"
          >
            <Route size={11} /> Critical path
          </button>
          <button
            type="button"
            aria-pressed={rebase}
            title={
              rebase
                ? "Rebase after a merge: on. When a task merges, the agents changing the same files are told to rebase at once"
                : "Rebase after a merge: off. Click to tell the agents sharing a merged task's files to rebase at once"
            }
            className={cx("flex h-6 items-center gap-1 rounded px-1.5 hover:bg-hover", rebase && "text-accent")}
            onClick={() => setConflicts((previous) => ({ ...previous, rebase_after_merge: !rebase }))}
          >
            <GitMerge size={11} /> Rebase after merge
          </button>
          <span className="mx-0.5 h-4 w-px bg-line" />
          <button type="button" title="Zoom out" aria-label="Zoom out" className="grid h-6 w-6 place-items-center rounded hover:bg-hover" onClick={() => setMap({ zoom: ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)] ?? 1 })}>
            <Minus size={12} />
          </button>
          <span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)} %</span>
          <button type="button" title="Zoom in" aria-label="Zoom in" className="grid h-6 w-6 place-items-center rounded hover:bg-hover" onClick={() => setMap({ zoom: ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)] ?? 1 })}>
            <Plus size={12} />
          </button>
          <button type="button" title="Fit: 100 %" className="flex h-6 items-center gap-1 rounded px-1.5 hover:bg-hover" onClick={() => setMap({ zoom: 1 })}>
            <Maximize size={11} /> All
          </button>
        </div>
      </div>
      <aside className="flex w-[400px] shrink-0 flex-col border-l border-line bg-bg" data-testid="linear-map-chat">
        <SelectionChat tasks={tasks} />
      </aside>
    </div>
  );
}

export function useProject(id: string | null): LinearProjectSummary | null {
  const graph = useMap((s) => (id ? s.graphs[id]?.data.project : undefined));
  const listed = useMap((s) => (id ? s.projects?.data.find((project) => project.id === id) : undefined));
  return graph ?? listed ?? null;
}

/** The project's agent's workspace while it lives, read again as the workspaces change. */
export function useProjectAgent(projectId: string | null): WorkspaceInfo | null {
  const id = useMap((s) => (projectId ? s.projectAgents[projectId] : undefined));
  const workspace = useApp((s) => (id ? s.workspaces[id] : undefined));
  return workspace && (workspace.state === "ready" || workspace.state === "creating") ? workspace : null;
}

/** The chat of the selection: the task's agent's, or the project's agent's. */
export function SelectionChat({ tasks }: { tasks: Map<string, Task> }) {
  const selection = useMap((s) => s.selection);
  const task = selection?.kind === "task" ? tasks.get(selection.id) : undefined;
  const projectId = selection?.kind === "project" ? selection.id : (task?.issue.project ?? null);
  const project = useProject(projectId);
  const agent = useProjectAgent(projectId);
  if (task) return <TaskChat key={task.issue.identifier} task={task} project={project} />;
  if (selection?.kind === "project" && project) return <ProjectChat key={project.id} project={project} workspace={agent} />;
  return (
    <div className={cx("flex flex-1 items-center justify-center p-6 text-center text-[12px] text-faint")}>
      Select a task or a project: its agent's chat shows here.
    </div>
  );
}

// Live · Bubbles: one view, every project a tree of bubbles (the project at the root, its tasks
// that nothing blocks on the first ring, a blocked task hanging from the task that blocks it, ring
// after ring), people linked to their projects, their tasks without a project hanging from them.
// A click on a project or a task opens its chat on the right; hovering a task lights what waits
// for it. Drag, pan and zoom to move around: nothing moved is written anywhere but the map.

import type { LinearGraphIssue, LinearProjectGraph, LinearProjectSummary } from "@chauffeur/protocol";
import { CalendarDays, ListChecks, Maximize, Minus, Orbit, Pin as PinIcon, Plus, Sparkles, Users } from "lucide-react";
import { forwardRef, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button, cx, EmptyState, Spinner } from "@chauffeur/core/components/ui";
import { useApp } from "@chauffeur/core/state/app";
import { buildScene, isMine, litFor, type SceneNode, type TimeWindow, WINDOWS, waitingFor } from "../lib/bubbles";
import { agentChats, agentKind, isDone, type TaskStatus } from "../lib/status";
import { select } from "../state/actions";
import { adoptNewTasks, grilledTaskHere, newTaskHere } from "../state/bubbles";
import { useConflicts } from "../state/conflicts";
import { loadBoard, loadTeamLone, loadViewer, setBubblesLayout, setDisplay, setMap, useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { HoverCard, MateCard, ReadyCard, StartMenu } from "./BubbleCards";
import { BubbleStage, type StageHandle } from "./BubbleStage";
import { SelectionChat } from "./Overview";

/** The team's tasks in no project are read again this often while Bubbles shows. */
const TEAM_EVERY = 60_000;

type Card =
  | { kind: "ready"; identifier: string; at: { x: number; y: number } }
  | { kind: "mate"; identifier: string; at: { x: number; y: number } }
  | { kind: "start"; project: string; at: { x: number; y: number } };

export function Bubbles({ tasks }: { tasks: Map<string, Task> }) {
  const live = useMap((s) => s.live);
  const graphs = useMap((s) => s.graphs);
  const boards = useMap((s) => s.boards);
  const pinnedTasks = useMap((s) => s.tasks);
  const teamLone = useMap((s) => s.teamLone);
  const viewer = useMap((s) => s.viewer);
  const window = useMap((s) => s.window);
  const person = useMap((s) => s.person);
  const needsOpen = useMap((s) => s.needsOpen);
  const layout = useMap((s) => s.bubblesLayout);
  const newTasks = useMap((s) => s.newTasks);
  const projectAgents = useMap((s) => s.projectAgents);
  const selection = useMap((s) => s.selection);
  const prs = useMap((s) => s.prs);
  const workspaces = useApp((s) => s.workspaces);
  const chats = useApp((s) => s.chats);
  const catalogue = useApp((s) => s.repos);
  const conflicts = useConflicts();
  const [hover, setHover] = useState<string | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [hoverPerson, setHoverPerson] = useState<string | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState({ top: 48, bottom: 44 });
  const [card, setCard] = useState<Card | null>(null);
  const [zoom, setZoom] = useState(1);
  const [now, setNow] = useState(() => Date.now());
  const stage = useRef<StageHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 800 });

  // Who "you" are comes from Linear's viewer, read again each time Bubbles opens.
  useEffect(() => {
    void loadViewer();
  }, []);
  useEffect(() => {
    void loadTeamLone();
    const every = setInterval(() => {
      void loadTeamLone();
      setNow(Date.now());
    }, TEAM_EVERY);
    return () => clearInterval(every);
  }, []);
  useEffect(() => adoptNewTasks(workspaces), [workspaces]);
  // The hovered task's Board, for its current step on the card.
  const hoveredWorkspace = hover ? tasks.get(hover)?.status.workspace?.id : undefined;
  useEffect(() => {
    if (hoveredWorkspace) void loadBoard(hoveredWorkspace);
  }, [hoveredWorkspace]);
  // A card goes with Escape, and when the toolbar changes what shows.
  useEffect(() => setCard(null), [person, window]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setCard((current) => {
        if (current) event.stopPropagation();
        return null;
      });
    };
    globalThis.addEventListener("keydown", onKey, true);
    return () => globalThis.removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // The toolbars' room, kept free when the picture is fitted or centred.
    const measure = () => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
      const top = toolbar.current ? toolbar.current.offsetTop + toolbar.current.offsetHeight + 8 : 48;
      const bottom = footer.current ? el.clientHeight - footer.current.offsetTop + 8 : 44;
      setInsets((current) => (current.top === top && current.bottom === bottom ? current : { top, bottom }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (toolbar.current) observer.observe(toolbar.current);
    measure();
    return () => observer.disconnect();
  }, []);

  const projectPins = live.filter((pin) => pin.kind === "project");
  const shownGraphs = useMemo(() => projectPins.flatMap((pin) => (graphs[pin.id] ? [graphs[pin.id].data] : [])), [projectPins, graphs]);
  const projects = useMemo(() => new Map(shownGraphs.map((graph) => [graph.project.id, graph.project])), [shownGraphs]);

  // The drafts: workspaces opened from a project's +, until their agent has written the ticket.
  const drafts = useMemo(
    () =>
      newTasks.flatMap((one) => {
        const workspace = workspaces[one.workspace];
        if (!workspace) return [];
        const kind = agentKind(agentChats(workspace.id, Object.values(chats)), prs[workspace.id] ?? []) ?? "idle";
        return [{ id: `new:${workspace.id}`, title: workspace.title ?? workspace.slug, kind, workspace, project: one.project }];
      }),
    [newTasks, workspaces, chats, prs],
  );

  // Every task the chat panel can open, the drafts included (as tasks without a ticket).
  const allTasks = useMemo(() => {
    const map = new Map(tasks);
    for (const draft of drafts) {
      const status: TaskStatus = { kind: draft.kind, workspace: draft.workspace, board: draft.workspace.board_progress ?? null, blockers: [], changed: false };
      map.set(draft.id, { issue: draftIssue(draft.id, draft.title, draft.project), status, project: draft.project });
    }
    return map;
  }, [tasks, drafts]);

  const lone = useMemo(() => {
    const seen = new Set<string>();
    const list: LinearGraphIssue[] = [];
    for (const issue of [...Object.values(pinnedTasks), ...teamLone]) {
      if (issue.project || seen.has(issue.identifier)) continue;
      seen.add(issue.identifier);
      list.push(issue);
    }
    return list;
  }, [pinnedTasks, teamLone]);

  const defaults = useMemo(() => (catalogue ?? []).filter((repo) => repo.is_default).map((repo) => repo.key), [catalogue]);
  const scene = useMemo(() => {
    const statuses = new Map([...allTasks].map(([id, task]) => [id, task.status]));
    const reposOf = (project: string) => {
      const repos = new Set<string>();
      const graph = shownGraphs.find((g) => g.project.id === project);
      for (const issue of graph?.issues ?? []) for (const w of statuses.get(issue.identifier)?.workspace?.worktrees ?? []) if (!w.removed) repos.add(w.repo);
      const agent = projectAgents[project] ? workspaces[projectAgents[project]] : undefined;
      for (const w of agent?.worktrees ?? []) if (!w.removed) repos.add(w.repo);
      return repos.size > 0 ? [...repos].sort() : defaults;
    };
    return buildScene({
      graphs: shownGraphs,
      lone,
      statuses,
      viewer,
      window,
      now,
      repos: reposOf,
      drafts: drafts.map((draft) => ({ id: draft.id, title: draft.title, kind: draft.kind, project: draft.project })),
    });
  }, [allTasks, shownGraphs, lone, viewer, window, now, drafts, projectAgents, workspaces, defaults]);

  const needs = useMemo(() => (needsOpen ? new Set(scene.nodes.filter((node) => node.task?.kind === "you" && node.task.mine).map((node) => node.id)) : null), [needsOpen, scene]);
  const lit = useMemo(() => needs ?? (person ? litFor(scene, person) : null), [needs, person, scene]);
  const waiting = useMemo(() => (hover ? waitingFor(scene, shownGraphs, hover) : new Set<string>()), [hover, scene, shownGraphs]);
  const selected = selection ? (selection.kind === "project" ? `project:${selection.id}` : `task:${selection.id}`) : null;
  // A person's full links show while they are hovered or picked, a project's while it is selected.
  const focus = useMemo(
    () => ({ people: new Set([hoverPerson, person].filter((one): one is string => !!one)), root: selection?.kind === "project" ? `project:${selection.id}` : null }),
    [hoverPerson, person, selection],
  );
  // The branches from its root to the task hovered (else selected).
  const path = useMemo(() => {
    const target = hover ? `task:${hover}` : selection?.kind === "task" ? `task:${selection.id}` : null;
    const ids = new Set<string>();
    if (!target) return ids;
    const up = new Map(scene.links.filter((link) => link.kind === "branch").map((link) => [link.to, link]));
    for (let at: string | undefined = target, n = 0; at && n < 64; n++) {
      const link = up.get(at);
      if (!link) break;
      ids.add(link.id);
      at = link.from;
    }
    return ids;
  }, [hover, selection, scene]);

  if (projectPins.length === 0 && lone.length === 0 && drafts.length === 0)
    return (
      <EmptyState icon={<PinIcon size={20} />} title="Nothing pinned yet">
        <div className="flex flex-col items-center gap-3">
          <span>Pin a project in Tasks: it shows here as a tree of its tasks, linked to the people who work on it.</span>
          <Button size="sm" onClick={() => setMap({ tab: "tasks" })}>
            Open Tasks
          </Button>
        </div>
      </EmptyState>
    );

  const reading = projectPins.length > 0 && shownGraphs.length === 0;
  const word = WINDOWS.find((one) => one.id === window)?.label ?? "";

  const graphOf = (identifier: string): LinearProjectGraph | undefined => shownGraphs.find((graph) => graph.issues.some((issue) => issue.identifier === identifier));
  const contextOf = (task: Task) => {
    const graph = graphOf(task.issue.identifier);
    const after = (graph?.issues ?? []).filter((issue) => issue.blocks.includes(task.issue.identifier)).map((issue) => issue.identifier);
    const waitingN = task.issue.blocks.filter((id) => {
      const held = graph?.issues.find((issue) => issue.identifier === id);
      return held && !isDone(held);
    }).length;
    const milestone = graph?.milestones.find((m) => m.id === task.issue.milestone)?.name ?? null;
    return { milestone, after, waiting: waitingN };
  };

  const click = (node: SceneNode, at: { x: number; y: number }) => {
    setCard(null);
    if (node.kind === "person") return setMap({ person: person === node.id ? null : node.id });
    if (node.kind === "root" && node.root) return select("project", node.root.summary.id);
    if (node.kind !== "task" || !node.task) return;
    const task = allTasks.get(node.task.identifier);
    if (!task) return;
    const mine = isMine(task, viewer) || node.task.mine;
    if (!mine && !task.status.workspace) return setCard({ kind: "mate", identifier: node.task.identifier, at });
    select("task", node.task.identifier);
    if (!task.status.workspace && task.status.kind === "ready") setCard({ kind: "ready", identifier: node.task.identifier, at });
  };

  const cardTask = card && card.kind !== "start" ? allTasks.get(card.identifier) : undefined;
  const hoverTask = hover && !card ? allTasks.get(hover) : undefined;
  const hoverWorkspace = hoverTask?.status.workspace ?? null;
  const hoverBoard = hoverWorkspace ? boards[hoverWorkspace.id] : undefined;
  const hoverStep = hoverBoard?.steps.find((one) => one.status === "in_progress")?.text ?? hoverBoard?.steps.find((one) => one.status === "pending")?.text ?? null;
  const cardProject = (task: Task | undefined): LinearProjectSummary | null => (task?.issue.project ? (projects.get(task.issue.project) ?? null) : null);
  const startRoot = card?.kind === "start" ? scene.nodes.find((node) => node.id === `project:${card.project}`) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <div
        ref={box}
        className="relative min-w-0 flex-1 overflow-hidden"
        data-testid="linear-map-bubbles"
        onPointerMove={(event) => {
          const rect = box.current?.getBoundingClientRect();
          if (rect) setPointer({ x: event.clientX - rect.left, y: event.clientY - rect.top });
        }}
        onPointerLeave={() => setPointer(null)}
      >
        {reading ? (
          <Reading word={word} />
        ) : scene.empty ? (
          <Nothing window={window} />
        ) : (
          <BubbleStage
            ref={stage}
            scene={scene}
            layout={layout}
            overlaps={conflicts.pairs}
            selected={selected}
            lit={lit}
            needs={!!needs}
            waiting={waiting}
            focus={focus}
            path={path}
            insets={insets}
            onZoom={setZoom}
            onDrop={(id, offset) => setBubblesLayout({ ...layout, [id]: offset })}
            onClick={click}
            onHover={(node) => {
              setHover(node?.task?.identifier ?? null);
              setHoverPerson(node?.kind === "person" ? node.id : null);
            }}
            onBackground={() => {
              setCard(null);
              setMap({ selection: null, person: null });
            }}
            onPlus={(root, at) => root.root && setCard({ kind: "start", project: root.root.summary.id, at })}
          />
        )}
        <Toolbar ref={toolbar} people={scene.people} person={person} window={window} />
        {!reading && !scene.empty && (
          <Controls
            zoom={zoom}
            onTidy={() => {
              setBubblesLayout(null);
              stage.current?.tidy();
            }}
            onZoom={(k) => stage.current?.zoomBy(k)}
            onAll={() => stage.current?.fitAll()}
          />
        )}
        <div
          ref={footer}
          className="pointer-events-none absolute bottom-3 left-3 z-10 flex h-7 items-center gap-1.5 rounded-md border border-line bg-panel/95 px-2 text-[11.5px] text-muted"
          data-testid="linear-map-bubbles-counts"
        >
          <Orbit size={12} className="text-faint" />
          {plural(scene.counts.projects, "project")} · {plural(scene.counts.people, "person", "people")} · {plural(scene.counts.loose, "task")} without a project
        </div>
        <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex h-7 items-center rounded-md border border-line bg-panel/95 px-2 text-[11.5px] text-muted">Click a project or a task to open its chat</div>
        {hoverTask && pointer && !hoverTask.issue.identifier.startsWith("new:") && (
          <HoverCard
            task={hoverTask}
            context={contextOf(hoverTask)}
            at={pointer}
            stage={size}
            project={hoverTask.issue.project_name}
            mine={isMine(hoverTask, viewer)}
            prs={hoverWorkspace ? prs[hoverWorkspace.id] : undefined}
            step={hoverStep}
          />
        )}
        {card?.kind === "ready" && cardTask && (
          <ReadyCard task={cardTask} context={contextOf(cardTask)} at={card.at} stage={size} project={cardProject(cardTask)} mine={isMine(cardTask, viewer)} onClose={() => setCard(null)} />
        )}
        {card?.kind === "mate" && cardTask && <MateCard task={cardTask} context={contextOf(cardTask)} at={card.at} stage={size} project={cardTask.issue.project_name} />}
        {card?.kind === "start" && startRoot?.root && (
          <StartMenu
            project={startRoot.root.summary.name}
            repos={startRoot.root.repos}
            at={card.at}
            stage={size}
            onNew={() => {
              const root = startRoot.root;
              setCard(null);
              if (root) newTaskHere({ id: root.summary.id, name: root.summary.name }, root.repos);
            }}
            onGrilled={() => {
              const root = startRoot.root;
              setCard(null);
              if (root) grilledTaskHere({ id: root.summary.id, name: root.summary.name }, root.repos);
            }}
          />
        )}
      </div>
      <aside className="flex w-[400px] shrink-0 flex-col border-l border-line bg-bg" data-testid="linear-map-chat">
        <SelectionChat tasks={allTasks} />
      </aside>
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A draft's stand-in issue: no ticket yet, only its workspace's title. */
function draftIssue(id: string, title: string, project: string | null): LinearGraphIssue {
  return {
    identifier: id,
    title,
    url: "",
    branch_name: null,
    state: null,
    state_type: "started",
    state_color: null,
    priority: 0,
    project,
    project_name: null,
    milestone: null,
    parent: null,
    blocks: [],
    assignee: null,
    assignee_id: null,
    assignee_avatar_url: null,
    updated_at: null,
    completed_at: null,
    cycle: null,
  };
}

const Toolbar = forwardRef<HTMLDivElement, { people: ReturnType<typeof buildScene>["people"]; person: string | null; window: TimeWindow }>(function Toolbar({ people, person, window }, ref) {
  const sorted = [...people].sort((a, b) => Number(b.you) - Number(a.you) || b.open - a.open || a.name.localeCompare(b.name));
  return (
    <div ref={ref} className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2" data-testid="linear-map-bubbles-toolbar">
      {people.length > 1 && (
        <span className="pointer-events-auto flex h-7 items-center gap-0.5 rounded-md border border-line bg-panel/95 p-[2px] text-[12px]">
          <Seg on={person === null} onClick={() => setMap({ person: null })}>
            <Users size={12} /> Everyone
          </Seg>
          {sorted.map((one) => (
            <Seg key={one.key} on={person === one.key} onClick={() => setMap({ person: person === one.key ? null : one.key })}>
              <span className={cx("grid h-4 w-4 place-items-center overflow-hidden rounded-full text-[7.5px] font-semibold", one.you ? "bg-[#2b2e63] text-fg" : "bg-hover text-muted")}>
                {one.avatar ? <img src={one.avatar} alt="" className="h-full w-full object-cover" /> : one.initials}
              </span>
              {one.you ? "You" : one.name}
              <span className="text-faint tabular-nums">{one.open}</span>
            </Seg>
          ))}
        </span>
      )}
      <span className="pointer-events-auto flex h-7 items-center gap-0.5 rounded-md border border-line bg-panel/95 p-[2px] text-[12px]" data-testid="linear-map-bubbles-window">
        <CalendarDays size={12} className="mx-1 text-faint" />
        {WINDOWS.map((one) => (
          <Seg key={one.id} on={window === one.id} onClick={() => setDisplay({ window: one.id })}>
            {one.label}
          </Seg>
        ))}
      </span>
    </div>
  );
});

function Seg({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx("flex h-6 items-center gap-1.5 rounded px-2", on ? "bg-hover text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]" : "text-muted hover:text-fg")}
    >
      {children}
    </button>
  );
}

function Controls({ zoom, onTidy, onZoom, onAll }: { zoom: number; onTidy: () => void; onZoom: (k: number) => void; onAll: () => void }) {
  return (
    <div className="absolute right-3 bottom-12 z-10 flex h-7 items-center gap-0.5 rounded-md border border-line bg-panel/95 px-1 text-[11.5px] text-muted">
      <button type="button" title="Put every bubble back in its place" className="flex h-6 items-center gap-1 rounded px-1.5 hover:bg-hover" onClick={onTidy} data-testid="linear-map-bubbles-tidy">
        <Sparkles size={11} /> Tidy
      </button>
      <span className="mx-0.5 h-4 w-px bg-line" />
      <button type="button" title="Zoom out" aria-label="Zoom out" className="grid h-6 w-6 place-items-center rounded hover:bg-hover" onClick={() => onZoom(0.8)}>
        <Minus size={12} />
      </button>
      <span className="w-11 text-center tabular-nums" data-testid="linear-map-bubbles-zoom">
        {Math.round(zoom * 100)} %
      </span>
      <button type="button" title="Zoom in" aria-label="Zoom in" className="grid h-6 w-6 place-items-center rounded hover:bg-hover" onClick={() => onZoom(1.25)}>
        <Plus size={12} />
      </button>
      <button type="button" title="Show everything" className="flex h-6 items-center gap-1 rounded px-1.5 hover:bg-hover" onClick={onAll} data-testid="linear-map-bubbles-all">
        <Maximize size={11} /> All
      </button>
    </div>
  );
}

/** Reading Linear: empty places for the trees and the people, breathing. */
function Reading({ word }: { word: string }) {
  const ghost = (x: number, y: number, r: number, dashed = false) => (
    <span
      key={`${x}:${y}:${r}`}
      className={cx("absolute animate-pulse rounded-full border", dashed ? "border-dashed border-line" : "border-line bg-white/[0.02]")}
      style={{ left: x - r, top: y - r, width: 2 * r, height: 2 * r }}
    />
  );
  const trees: Array<[number, number, number, number[]]> = [
    [252, 462, 46, [80, 111, 142]],
    [640, 214, 44, [78, 112]],
    [628, 664, 44, [76, 110]],
  ];
  return (
    <div className="lm-dots absolute inset-0" data-testid="linear-map-bubbles-reading">
      {trees.flatMap(([x, y, r, rings]) => [ghost(x, y, r), ...rings.map((R) => ghost(x, y, R, true))])}
      {[
        [880, 440, 32],
        [930, 700, 26],
        [930, 112, 24],
        [104, 132, 24],
      ].map(([x, y, r]) => ghost(x, y, r))}
      <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 rounded-lg bg-bg/85 px-3 py-2 text-center text-[12px]" role="status">
        <Spinner />
        <div className="font-medium text-muted">Reading {word === "This cycle" ? "this cycle" : word.toLowerCase()} from Linear…</div>
      </div>
    </div>
  );
}

function Nothing({ window }: { window: TimeWindow }) {
  const title = window === "now" ? "Nothing in progress" : window === "cycle" ? "Nothing in this cycle" : "Nothing in the last 7 days";
  return (
    <div className="lm-dots absolute inset-0 flex items-center justify-center">
      <EmptyState icon={<Orbit size={22} />} title={title}>
        <div className="flex flex-col items-center gap-3">
          <span>No task of yours or of your team is in {window === "cycle" ? "the current Linear cycle" : "this window"}. Look further back, or pick something to start.</span>
          <span className="flex gap-2">
            {window !== "week" && (
              <Button size="sm" variant="primary" onClick={() => setDisplay({ window: "week" })}>
                <CalendarDays size={12} /> Show the last 7 days
              </Button>
            )}
            <Button size="sm" onClick={() => setMap({ tab: "tasks" })}>
              <ListChecks size={12} /> Open Tasks
            </Button>
          </span>
        </div>
      </EmptyState>
    </div>
  );
}


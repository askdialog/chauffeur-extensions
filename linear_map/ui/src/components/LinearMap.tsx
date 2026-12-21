// The Linear Map: the global view. Live shows the pinned projects as trees (Overview), side by
// side with their chats (Multitasks), or as bubbles with their people (Bubbles); Tasks lists the team's projects to start their agents.
// Linear not set up gets its own screen; Linear not answering keeps the tickets last read.

import { CloudOff, KeyRound, Network, RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { Button, EmptyState, Spinner } from "@chauffeur/core/components/ui";
import { openSettings } from "@chauffeur/core/state/app";
import { select } from "../state/actions";
import { closeTaskMenu, getMap, loadLoneTasks, loadMine, loadViewer, loadPrs, loadProjects, openTaskMenu, refreshLive, startMap, useMap } from "../state/map";
import { useStuckTasks } from "../state/agents";
import { useNeedsYou, useReadyToMerge, useTasks } from "../state/tasks";
import { StuckProbes } from "./StuckProbes";
import { Bubbles } from "./Bubbles";
import { Multitasks } from "./Multitasks";
import { Overview } from "./Overview";
import { TaskMenu } from "./TaskMenu";
import { TasksTab } from "./TasksTab";
import { TopBar } from "./TopBar";

/** Linear is read again this often while Live shows; PRs a little more often. */
const LINEAR_EVERY = 60_000;
const PRS_EVERY = 20_000;
/** The user's own projects change seldom. */
const MINE_EVERY = 5 * 60_000;

export function LinearMap() {
  const ready = useMap((s) => s.ready);
  const tab = useMap((s) => s.tab);
  const mode = useMap((s) => s.mode);
  const failure = useMap((s) => s.failure);
  const pinsKey = useMap((s) => s.live.map((pin) => `${pin.kind}:${pin.id}`).join(","));
  const tasks = useTasks();
  const needs = useNeedsYou(tasks);
  const stuck = useStuckTasks(tasks);
  const mergeable = useReadyToMerge(tasks);

  useEffect(() => {
    void startMap();
  }, []);
  // The user's own projects show without a pin: read them once the engine answered, then seldom.
  useEffect(() => {
    if (!ready) return;
    void loadMine();
    // Who "you" are, for what the map lets you start or only ask about.
    void loadViewer();
    const every = setInterval(() => void loadMine(), MINE_EVERY);
    return () => clearInterval(every);
  }, [ready]);
  useEffect(() => {
    if (!ready) return;
    void refreshLive();
    void loadPrs();
    void loadLoneTasks();
    const linear = setInterval(() => {
      void refreshLive();
      void loadLoneTasks();
    }, LINEAR_EVERY);
    const prs = setInterval(() => void loadPrs(), PRS_EVERY);
    return () => {
      clearInterval(linear);
      clearInterval(prs);
    };
  }, [ready, pinsKey]);

  // ⌘1–⌘9 select the pins while the map shows, before Core takes them for its workspaces.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
      if (!digit) return;
      const pin = getMap().live[Number(digit) - 1];
      if (!pin) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      select(pin.kind, pin.id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // A task's menu: right-click on anything that names a task (`data-task-menu`), or Shift+F10 and
  // the context-menu key on the focused one.
  useEffect(() => {
    const onContext = (event: MouseEvent) => {
      const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-task-menu]");
      const id = el?.dataset.taskMenu;
      if (!id || !el?.closest('[data-testid="linear-map"]')) return;
      event.preventDefault();
      openTaskMenu(id, event.clientX, event.clientY);
    };
    const onKey = (event: KeyboardEvent) => {
      if (!(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
      const el = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-task-menu]");
      const id = el?.dataset.taskMenu;
      if (!id) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      openTaskMenu(id, rect.left + Math.min(24, rect.width / 2), rect.bottom);
    };
    window.addEventListener("contextmenu", onContext);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("contextmenu", onContext);
      window.removeEventListener("keydown", onKey);
      closeTaskMenu();
    };
  }, []);

  if (!ready)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-[12px] text-faint">
        <Spinner /> Loading Linear Map…
      </div>
    );

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg text-fg" data-testid="linear-map">
      <StuckProbes tasks={tasks} />
      <TaskMenu tasks={tasks} />
      <TopBar needs={needs} mergeable={mergeable} stuck={stuck} />
      {failure?.kind === "not_connected" ? (
        <NotConnected message={failure.message} />
      ) : (
        <>
          {failure?.kind === "unreachable" && <Unreachable message={failure.message} />}
          {tab === "tasks" ? (
            <TasksTab tasks={tasks} />
          ) : mode === "multitasks" ? (
            <Multitasks tasks={tasks} />
          ) : mode === "bubbles" ? (
            <Bubbles tasks={tasks} />
          ) : (
            <Overview tasks={tasks} />
          )}
        </>
      )}
    </div>
  );
}

function NotConnected({ message }: { message: string }) {
  return (
    <EmptyState icon={<Network size={22} />} title="Connect Linear to see your projects">
      <div className="flex flex-col items-center gap-3">
        <span>The map reads your projects, milestones and tasks from Linear with your personal API key. It changes nothing in Linear but moving a task you start to In Progress.</span>
        <span className="text-[11px] text-faint">{message}</span>
        <Button variant="primary" size="sm" onClick={() => openSettings(true, "linear")}>
          <KeyRound size={12} /> Open Linear settings
        </Button>
      </div>
    </EmptyState>
  );
}

function Unreachable({ message }: { message: string }) {
  const mode = useMap((s) => s.mode);
  const tab = useMap((s) => s.tab);
  const readAt = useMap((s) => {
    const times = Object.values(s.graphs).map((cached) => cached.readAt);
    return times.length ? times.sort()[0] : (s.projects?.readAt ?? null);
  });
  const retry = () => {
    void refreshLive();
    void loadProjects();
  };
  // Bubbles: the trees and people as last read, the agents live (the trees' own wording).
  if (tab === "live" && mode === "bubbles") {
    const minutes = readAt ? Math.max(1, Math.round((Date.now() - Date.parse(readAt)) / 60000)) : null;
    return (
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-danger/30 bg-danger/10 px-4 text-[12px] text-danger" role="status" data-testid="linear-map-unreachable">
        <CloudOff size={13} />
        <span className="min-w-0 flex-1 truncate" title={message}>
          Could not read Linear: {message}. Tasks, chains and people are as read{minutes ? ` ${minutes} min ago` : " last"}; your agents, PRs and Boards stay live.
        </span>
        <Button size="sm" onClick={retry}>
          <RefreshCw size={11} /> Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-attention/30 bg-attention/10 px-4 py-2 text-[12px] text-attention" role="status">
      <CloudOff size={13} />
      <span className="min-w-0 flex-1 truncate">
        Linear does not answer: the tickets are as last read{readAt ? ` (${new Date(readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})` : ""}; the agents are live.
        <span className="ml-2 text-faint">{message}</span>
      </span>
      <Button size="sm" onClick={retry}>
        <RefreshCw size={11} /> Retry
      </Button>
    </div>
  );
}

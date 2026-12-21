// The map's bar: back to the workspaces, Live and Tasks, Live's three modes, the pins in their
// order, the queue of tasks that need the user, and Multitasks' display.

import { ArrowDown, ArrowUp, Box, Eye, EyeOff, Columns3, GitMerge, Hourglass, LayoutList, ListChecks, MessagesSquare, Network, Orbit, PanelLeft, Pin as PinIcon, Radio, SlidersHorizontal, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { cx, Popover } from "@chauffeur/core/components/ui";
import { kbd } from "@chauffeur/core/lib/keys";
import { showLinearMap } from "@chauffeur/core/state/app";
import { movePin, shortcutOf, withoutPin, withPin } from "../lib/pins";
import { PRIORITY_LABEL } from "../lib/status";
import { select } from "../state/actions";
import { hideProject, setConflicts, setDisplay, setFollowups, setMap, setPins, showHidden, useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { MergeDialog } from "./Dialogs";
import { StatusMark } from "./TaskBlock";

function Tab({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        "relative flex h-11 items-center gap-1.5 px-2.5 text-[12.5px]",
        on ? "text-fg after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-muted hover:text-fg",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function Segment({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx("flex h-6 items-center gap-1.5 rounded px-2 text-[12px]", on ? "bg-hover text-fg" : "text-muted hover:text-fg")}
    >
      {icon}
      {children}
    </button>
  );
}

export function TopBar({ needs, mergeable, stuck }: { needs: Task[]; mergeable: Task[]; stuck: Array<{ task: Task; reasons: string[] }> }) {
  const tab = useMap((s) => s.tab);
  const mode = useMap((s) => s.mode);
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-bg px-2" data-testid="linear-map-bar">
      <button
        type="button"
        onClick={() => showLinearMap(false)}
        title={`The workspaces, and the sidebar (${kbd("⌘B")})`}
        className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-muted hover:bg-hover hover:text-fg"
        data-testid="linear-map-workspaces"
      >
        <PanelLeft size={14} /> Workspaces
      </button>
      <span className="mx-1 h-4 w-px bg-line" />
      <Tab on={tab === "live"} onClick={() => setMap({ tab: "live" })} icon={<Radio size={13} />}>
        Live
      </Tab>
      <Tab on={tab === "tasks"} onClick={() => setMap({ tab: "tasks" })} icon={<ListChecks size={13} />}>
        Tasks
      </Tab>
      {tab === "live" && (
        <>
          <span className="ml-3 flex items-center gap-0.5 rounded-md border border-line bg-panel p-0.5">
            <Segment on={mode === "overview"} onClick={() => setDisplay({ mode: "overview" })} icon={<Network size={12} />}>
              Overview
            </Segment>
            <Segment on={mode === "multitasks"} onClick={() => setDisplay({ mode: "multitasks" })} icon={<Columns3 size={12} />}>
              Multitasks
            </Segment>
            <Segment on={mode === "bubbles"} onClick={() => setDisplay({ mode: "bubbles" })} icon={<Orbit size={12} />}>
              Bubbles
            </Segment>
          </span>
          <PinnedMenu />
        </>
      )}
      <span className="flex-1" />
      <ReadyToMerge tasks={mergeable} />
      <Stuck stuck={stuck} />
      <NeedsYou needs={needs} />
      {tab === "live" && mode === "multitasks" && <DisplayMenu />}
    </div>
  );
}

function PinnedMenu() {
  const pins = useMap((s) => s.pins);
  const live = useMap((s) => s.live);
  const hidden = useMap((s) => s.hidden);
  const mine = useMap((s) => s.mine?.data ?? null);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const hiddenProjects = hidden.flatMap((id) => {
    const project = mine?.find((one) => one.id === id);
    return project ? [project] : [];
  });
  const rows = live.length + (hiddenProjects.length > 0 ? 1 : 0);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen(!open)}
        className="ml-2 flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-fg"
        data-testid="linear-map-pins"
        title="What Live shows: your pins, then your own projects"
      >
        <PinIcon size={12} /> Pinned · {pins.length}
        {live.length > pins.length && <span className="text-faint">+ {live.length - pins.length} yours</span>}
      </button>
      {open && (
        <Popover anchor={anchor} width={400} height={Math.min(460, 96 + rows * 36)} onClose={() => setOpen(false)}>
          <div className="flex flex-col p-1.5 text-[12px]">
            <div className="px-2 pt-1 pb-2 text-[11px] text-faint">Your pins in their order, then your projects (you lead them, belong to them or have a task in them): ⌘1 to ⌘9 select them</div>
            {live.length === 0 && <div className="px-2 pb-2 text-faint">Pin a project or a task from Tasks, or from a project's card.</div>}
            {live.map((pin) => {
              const shortcut = shortcutOf(live, pin.kind, pin.id);
              const index = pins.findIndex((one) => one.kind === pin.kind && one.id === pin.id);
              const pinned = index >= 0;
              const own = pin.kind === "project" && !!mine?.some((one) => one.id === pin.id);
              return (
                <div key={`${pin.kind}:${pin.id}`} className="group flex h-8 items-center gap-2 rounded-md px-2 hover:bg-hover" data-testid="linear-map-live-row">
                  <span className="w-6 text-[10.5px] text-faint">{shortcut ? `⌘${shortcut}` : ""}</span>
                  {pin.kind === "project" ? <Box size={12} className="shrink-0 text-accent" /> : <LayoutList size={12} className="shrink-0 text-muted" />}
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left text-fg"
                    onClick={() => {
                      select(pin.kind, pin.id);
                      setOpen(false);
                    }}
                  >
                    {pin.kind === "task" && <span className="mr-1.5 font-mono text-faint">{pin.id}</span>}
                    {pin.title}
                  </button>
                  {!pinned && <span className="shrink-0 text-[10.5px] text-faint">yours</span>}
                  <span className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    {pinned ? (
                      <>
                        <IconMini title="Move up" disabled={index === 0} onClick={() => setPins(movePin(pins, index, -1))}>
                          <ArrowUp size={12} />
                        </IconMini>
                        <IconMini title="Move down" disabled={index === pins.length - 1} onClick={() => setPins(movePin(pins, index, 1))}>
                          <ArrowDown size={12} />
                        </IconMini>
                        <IconMini title={own ? "Unpin and hide" : "Unpin"} onClick={() => (own ? hideProject(pin.id) : setPins(withoutPin(pins, pin.kind, pin.id)))}>
                          <X size={12} />
                        </IconMini>
                      </>
                    ) : (
                      <>
                        <IconMini title="Pin: keep it first" onClick={() => setPins(withPin(pins, pin))}>
                          <PinIcon size={12} />
                        </IconMini>
                        <IconMini title="Hide from Live" onClick={() => hideProject(pin.id)}>
                          <EyeOff size={12} />
                        </IconMini>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
            {hiddenProjects.length > 0 && (
              <button
                type="button"
                onClick={() => showHidden()}
                title={hiddenProjects.map((project) => project.name).join("\n")}
                className="mt-1 flex h-8 items-center gap-2 rounded-md px-2 text-left text-muted hover:bg-hover hover:text-fg"
                data-testid="linear-map-show-hidden"
              >
                <Eye size={12} /> Show hidden ({hiddenProjects.length})
              </button>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}

function IconMini({ title, onClick, disabled, children }: { title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-raised hover:text-fg disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function ReadyToMerge({ tasks }: { tasks: Task[] }) {
  const [open, setOpen] = useState(false);
  if (tasks.length === 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Merge their PRs, blockers first"
        className="mr-1.5 flex h-7 items-center gap-1.5 rounded-md border border-success/40 bg-success/10 px-2 text-[12px] text-success hover:bg-success/20"
        data-testid="linear-map-merge"
      >
        <GitMerge size={12} />
        {tasks.length} ready to merge
      </button>
      {open && <MergeDialog tasks={tasks} onClose={() => setOpen(false)} />}
    </>
  );
}

function NeedsYou({ needs }: { needs: Task[] }) {
  const escalations = useMap((s) => s.escalations);
  // In the store: Bubbles fades everything but the waiting tasks while the queue is open.
  const open = useMap((s) => s.needsOpen && needs.length > 0);
  const setOpen = (value: boolean) => setMap({ needsOpen: value });
  const anchor = useRef<HTMLButtonElement>(null);
  if (needs.length === 0) return null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen(!open)}
        className="flex h-7 items-center gap-1.5 rounded-md border border-attention/50 bg-attention/10 px-2 text-[12px] text-attention hover:bg-attention/20"
        data-testid="linear-map-needs"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-attention" />
        {needs.length} need{needs.length === 1 ? "s" : ""} you
      </button>
      {open && (
        <Popover anchor={anchor} width={420} height={Math.min(480, 56 + needs.length * 64)} onClose={() => setOpen(false)}>
          <div className="flex flex-col p-1.5 text-[12px]">
            <div className="px-2 pt-1 pb-2 text-[11px] text-faint">Agents waiting for your answer, every project, by Linear priority</div>
            {needs.map((task) => (
              <button
                key={task.issue.identifier}
                type="button"
                onClick={() => {
                  select("task", task.issue.identifier);
                  setOpen(false);
                }}
                className="flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover"
              >
                <span className="mt-0.5">
                  <StatusMark kind="you" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-fg">{task.issue.title}</span>
                  <span className="truncate text-[11px] text-faint">
                    <span className="font-mono">{task.issue.identifier}</span> · {task.issue.project_name ?? "No project"}
                  </span>
                  {escalations[task.issue.identifier] && (
                    <span className="flex items-center gap-1 truncate text-[11px] text-muted" title={escalations[task.issue.identifier]}>
                      <MessagesSquare size={10} className="shrink-0 text-accent" /> Project agent: {escalations[task.issue.identifier]}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[11px] text-muted">{PRIORITY_LABEL[task.issue.priority]}</span>
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

/** "N stuck": the tasks whose agent seems stuck, with why; a click opens the task. */
function Stuck({ stuck }: { stuck: Array<{ task: Task; reasons: string[] }> }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (stuck.length === 0) return null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen(!open)}
        className="flex h-7 items-center gap-1.5 rounded-md border border-attention/40 px-2 text-[12px] text-attention hover:bg-attention/10"
        data-testid="linear-map-stuck-chip"
      >
        <Hourglass size={11} />
        {stuck.length} stuck
      </button>
      {open && (
        <Popover anchor={anchor} width={420} height={Math.min(420, 48 + stuck.length * 56)} onClose={() => setOpen(false)}>
          <div className="flex flex-col p-1.5 text-[12px]">
            <div className="px-2 pt-1 pb-2 text-[11px] text-faint">Agents that seem stuck: open one to nudge it or ask its project's agent</div>
            {stuck.map(({ task, reasons }) => (
              <button
                key={task.issue.identifier}
                type="button"
                onClick={() => {
                  select("task", task.issue.identifier);
                  setOpen(false);
                }}
                className="flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover"
              >
                <Hourglass size={12} className="mt-0.5 shrink-0 text-attention" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-fg">{task.issue.title}</span>
                  <span className="truncate text-[11px] text-faint">
                    <span className="font-mono">{task.issue.identifier}</span> · {reasons.join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

function DisplayMenu() {
  const preview = useMap((s) => s.preview);
  const followups = useMap((s) => s.followups.enabled);
  const rebase = useMap((s) => s.conflicts.rebase_after_merge);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen(!open)}
        className="ml-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-fg"
      >
        <SlidersHorizontal size={12} /> Display
      </button>
      {open && (
        <Popover anchor={anchor} width={280} height={256} onClose={() => setOpen(false)}>
          <label className="flex cursor-pointer items-start gap-2.5 p-3 text-[12px]">
            <input type="checkbox" checked={preview} onChange={(event) => setDisplay({ preview: event.target.checked })} className="mt-0.5 accent-[var(--color-accent)]" />
            <span className="flex flex-col gap-0.5">
              <span className="text-fg">Tree preview</span>
              <span className="text-[11px] text-faint">Each column's banner shows its project's tree, or its task. Off: banners on one line, the chats get the room.</span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 border-t border-line p-3 text-[12px]">
            <input
              type="checkbox"
              checked={rebase}
              onChange={(event) => setConflicts((previous) => ({ ...previous, rebase_after_merge: event.target.checked }))}
              className="mt-0.5 accent-[var(--color-accent)]"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-fg">Rebase after a merge</span>
              <span className="text-[11px] text-faint">When a task merges, the agents changing the same files are told to rebase at once.</span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 border-t border-line p-3 text-[12px]">
            <input
              type="checkbox"
              checked={followups}
              onChange={(event) => setFollowups((previous) => ({ ...previous, enabled: event.target.checked }))}
              className="mt-0.5 accent-[var(--color-accent)]"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-fg">Send CI failures and reviews to the agent</span>
              <span className="text-[11px] text-faint">A failing CI or a review asking for changes is sent once to the task's agent, which fixes it.</span>
            </span>
          </label>
        </Popover>
      )}
    </>
  );
}

// A task's menu, from a right-click on it or Shift+F10 on it: what to do with it (its suggestions), open it in Linear,
// open its PRs, open its workspace, copy its branch or identifier, and start it when it is ready.

import type { LinearProjectSummary } from "@chauffeur/protocol";
import { Activity, ArrowUpRight, BookOpen, Copy, FolderOpen, GitBranch, GitPullRequest, Play, StepForward } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "@chauffeur/core/components/ui";
import { openExternal } from "@chauffeur/core/lib/native";
import { leaveLinearMapFor, toast } from "@chauffeur/core/state/app";
import { prItems } from "../lib/prs";
import type { SuggestionKind } from "../lib/suggestions";
import { select } from "../state/actions";
import { closeTaskMenu, getMap, useMap } from "../state/map";
import type { Task } from "../state/tasks";
import { messageOf, planOf, run, type Target } from "./Suggestions";

const SUGGESTION_ICON: Record<SuggestionKind, ReactNode> = {
  start: <Play size={13} />,
  continue: <StepForward size={13} />,
  explain: <BookOpen size={13} />,
  state: <Activity size={13} />,
};

type Item = { key: string; icon: ReactNode; label: string; hint?: string; run: () => void };

function copy(text: string, what: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast(`${what} copied`),
    () => toast(`Could not copy the ${what.toLowerCase()}`, "error"),
  );
}

function projectOf(project: string | null): Pick<LinearProjectSummary, "id" | "name" | "url"> | null {
  if (!project) return null;
  const s = getMap();
  return s.graphs[project]?.data.project ?? s.mine?.data.find((one) => one.id === project) ?? s.projects?.data.find((one) => one.id === project) ?? null;
}

export function itemsFor(task: Task, prs: Parameters<typeof prItems>[0]): Item[] {
  const { issue, status } = task;
  const items: Item[] = [];
  if (issue.url) items.push({ key: "linear", icon: <ArrowUpRight size={13} />, label: "Open in Linear", run: () => void openExternal(issue.url) });
  for (const pr of prItems(prs)) {
    const state = pr.flag ?? (pr.state === "OPEN" ? "Open" : pr.state.charAt(0) + pr.state.slice(1).toLowerCase());
    if (pr.url) items.push({ key: `pr:${pr.repo}:${pr.number}`, icon: <GitPullRequest size={13} />, label: `Open PR #${pr.number} (${pr.repo})`, hint: state, run: () => void openExternal(pr.url as string) });
  }
  if (status.workspace) {
    const workspace = status.workspace;
    items.push({ key: "workspace", icon: <FolderOpen size={13} />, label: "Open workspace", run: () => leaveLinearMapFor(workspace.id) });
  }
  const branch = status.workspace?.branch || issue.branch_name;
  if (branch) items.push({ key: "branch", icon: <GitBranch size={13} />, label: "Copy branch name", hint: branch, run: () => copy(branch, "Branch name") });
  if (!issue.identifier.startsWith("new:")) items.push({ key: "id", icon: <Copy size={13} />, label: "Copy identifier", hint: issue.identifier, run: () => copy(issue.identifier, "Identifier") });
  return items;
}

export function TaskMenu({ tasks }: { tasks: Map<string, Task> }) {
  const menu = useMap((s) => s.menu);
  const prs = useMap((s) => s.prs);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const viewer = useMap((s) => s.viewer);
  // Read again when an exploration opens: questions then go to it.
  useMap((s) => s.explorations);
  const task = menu ? tasks.get(menu.identifier) : undefined;
  // What to do with it first (the panel's suggestions), then where to find it.
  const suggested: Item[] = [];
  if (task && !task.issue.identifier.startsWith("new:")) {
    const target: Target = { kind: "task", task, project: projectOf(task.issue.project) as LinearProjectSummary | null };
    const plan = planOf(target, viewer);
    for (const suggestion of plan.suggestions)
      suggested.push({
        key: `suggest:${suggestion.kind}`,
        icon: SUGGESTION_ICON[suggestion.kind],
        label: suggestion.label,
        run: () => {
          select("task", task.issue.identifier);
          void run(target, plan, suggestion.route, messageOf(suggestion, plan), [], suggestion.kind);
        },
      });
  }
  const items = task ? [...suggested, ...itemsFor(task, task.status.workspace ? prs[task.status.workspace.id] : undefined)] : [];
  const divider = suggested.length;

  // Kept inside the window, and its first item focused for the keyboard.
  useLayoutEffect(() => {
    if (!menu || !box.current) return setAt(null);
    const { width, height } = box.current.getBoundingClientRect();
    setAt({ x: Math.max(8, Math.min(menu.x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(menu.y, window.innerHeight - height - 8)) });
    box.current.querySelector<HTMLButtonElement>("button")?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) closeTaskMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeTaskMenu();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const buttons = [...(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = buttons[(index + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length];
      next?.focus();
      event.preventDefault();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", closeTaskMenu);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", closeTaskMenu);
    };
  }, [menu]);

  if (!menu || !task || items.length === 0) return null;
  return (
    <div
      ref={box}
      role="menu"
      aria-label={`${task.issue.identifier} menu`}
      className="fixed z-50 min-w-[230px] max-w-[340px] rounded-lg border border-line bg-panel p-1 text-[12px] shadow-[0_8px_30px_rgba(0,0,0,.45)]"
      style={{ left: at?.x ?? menu.x, top: at?.y ?? menu.y, visibility: at ? "visible" : "hidden" }}
      data-testid="linear-map-task-menu"
    >
      <div className="truncate px-2 pt-1 pb-1.5 text-[11px] text-faint">
        <span className="font-mono">{task.issue.identifier.startsWith("new:") ? "New task" : task.issue.identifier}</span> · {task.issue.title}
      </div>
      {items.map((item, index) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          onClick={() => {
            closeTaskMenu();
            item.run();
          }}
          className={cx("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-fg outline-none hover:bg-hover focus-visible:bg-hover", index === divider && index > 0 && "mt-1 border-t border-line pt-2")}
        >
          <span className="text-muted">{item.icon}</span>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.hint && <span className="max-w-[140px] shrink-0 truncate font-mono text-[10.5px] text-faint">{item.hint}</span>}
        </button>
      ))}
    </div>
  );
}

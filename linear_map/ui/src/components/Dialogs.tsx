// The map's dialogs: start a project's ready tasks under its agent, and the agents that create a
// ticket or a project in Linear (the map never writes to Linear itself).

import type { LinearProjectSummary, MergeMethod } from "@chauffeur/protocol";
import { Box, CornerDownRight, GitMerge, GitPullRequest, Lock, Play, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AGENT_SHORT_NAMES } from "@chauffeur/core/lib/models";
import { Button, cx, Field, inputClass, Modal, Select } from "@chauffeur/core/components/ui";
import { errorMessage } from "@chauffeur/core/lib/rpc";
import { client, loadModels, toast, useApp } from "@chauffeur/core/state/app";
import { defaultMethod, methodsOf } from "../lib/merge";
import { TASK_PROMPT } from "../lib/prompts";
import { projectAgentOf, startNewProject, startNewTask, startTasks } from "../state/actions";
import { loadPrs, setStartModel, useMap } from "../state/map";
import { projectTasks, type Task } from "../state/tasks";
import { CriticalChip } from "./TaskBlock";

export function StartReadyDialog({ project, tasks, onClose }: { project: LinearProjectSummary; tasks: Map<string, Task>; onClose: () => void }) {
  const cached = useMap((s) => s.graphs[project.id]);
  const counts = useMemo(() => projectTasks(cached?.data.issues, tasks), [cached, tasks]);
  const ready = counts?.ready ?? [];
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(ready.map((task) => task.issue.identifier)));
  const [template, setTemplate] = useState(TASK_PROMPT);
  const [busy, setBusy] = useState(false);
  const agent = projectAgentOf(project.id);
  const startModel = useMap((s) => s.startModel);
  const picked = ready.filter((task) => chosen.has(task.issue.identifier));
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={620}
      title={`Start ${ready.length} ready task${ready.length === 1 ? "" : "s"}`}
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="flex-1 text-[11.5px] text-faint">The agents start once their workspaces are ready; they show in Live.</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={picked.length === 0}
            onClick={async () => {
              setBusy(true);
              const started = await startTasks(project, picked.map((task) => task.issue), { template, model: startModel });
              setBusy(false);
              if (started > 0) onClose();
            }}
          >
            <Play size={12} /> Start {picked.length} agent{picked.length === 1 ? "" : "s"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-[12.5px]">
        <p className="text-muted">
          {project.name}. Each task gets its own workspace and agent, under the project's agent, with its ticket and attachments in tickets.md.
        </p>
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="flex items-center gap-2 border-b border-line bg-panel px-3 py-2 text-[12px] text-muted">
            Under
            <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2 py-0.5 text-fg">
              <Box size={11} className="text-accent" />
              {agent ? `Project agent · ${agent.title ?? agent.slug}` : "A new project agent"}
            </span>
          </div>
          <div className="max-h-[300px] overflow-auto">
            {ready.map((task) => (
              <label key={task.issue.identifier} className="flex cursor-pointer items-start gap-3 border-b border-line/60 px-3 py-2 last:border-b-0 hover:bg-hover/50">
                <input type="checkbox" checked={chosen.has(task.issue.identifier)} onChange={() => toggle(task.issue.identifier)} className="mt-1 accent-[var(--color-accent)]" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <Play size={11} className="shrink-0 text-success" />
                    <span className="shrink-0 font-mono text-[11.5px] text-faint">{task.issue.identifier}</span>
                    <span className="truncate text-fg">{task.issue.title}</span>
                    {counts?.critical.has(task.issue.identifier) && <CriticalChip />}
                  </span>
                  {task.issue.branch_name && (
                    <span className="flex items-center gap-1.5 pl-5 font-mono text-[11px] text-faint">
                      <CornerDownRight size={11} /> {task.issue.branch_name}
                    </span>
                  )}
                </span>
              </label>
            ))}
            {ready.length === 0 && <div className="px-3 py-4 text-faint">No task is ready to start.</div>}
          </div>
        </div>
        <Field label="First message" hint="{ticket} is each task's identifier.">
          <input value={template} onChange={(event) => setTemplate(event.target.value)} className={inputClass} />
        </Field>
        <Field label="Model" hint={`${picked.length} agent${picked.length === 1 ? "" : "s"} at once. Tasks the map starts on its own use it too.`}>
          <ModelPicker />
        </Field>
        <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-muted">
          Each started task moves to In Progress in Linear, as your settings say: the only change the map makes in Linear.
        </div>
        {counts && counts.waiting.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[11.5px] text-faint">Not ready yet · {counts.waiting.length}</span>
            {counts.waiting.slice(0, 5).map((task) => (
              <span key={task.issue.identifier} className="flex items-center gap-2 text-[12px] text-muted">
                <Lock size={11} className="shrink-0 text-faint" />
                <span className="font-mono text-[11.5px] text-faint">{task.issue.identifier}</span>
                <span className="min-w-0 flex-1 truncate">{task.issue.title}</span>
                <span className="shrink-0 font-mono text-[11px] text-faint">waits for {task.status.blockers.join(", ")}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function NewTaskDialog({ projects, onClose }: { projects: LinearProjectSummary[]; onClose: () => void }) {
  const [description, setDescription] = useState("");
  const [project, setProject] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title="New task"
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="flex-1 text-[11.5px] text-faint">An agent writes the ticket with the create-ticket skill, with your Linear access.</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!description.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await startNewTask(description, project || null);
                onClose();
              } catch (error) {
                toast(`Could not start the agent: ${errorMessage(error)}`, "error");
              }
              setBusy(false);
            }}
          >
            <Sparkles size={12} /> Start the agent
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="What the task is about">
          <textarea autoFocus value={description} onChange={(event) => setDescription(event.target.value)} rows={5} className={cx(inputClass, "h-auto py-2")} />
        </Field>
        <Field label="Project">
          <select value={project} onChange={(event) => setProject(event.target.value)} className={inputClass}>
            <option value="">No project</option>
            {projects.map((one) => (
              <option key={one.id} value={one.name}>
                {one.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title="New project with an agent"
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="flex-1 text-[11.5px] text-faint">grill-project, then create-project and split-milestone: the project lands in Linear.</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!idea.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await startNewProject(idea);
                onClose();
              } catch (error) {
                toast(`Could not start the agent: ${errorMessage(error)}`, "error");
              }
              setBusy(false);
            }}
          >
            <Sparkles size={12} /> Start the agent
          </Button>
        </div>
      }
    >
      <Field label="The project, in a few words" hint="The agent then asks you its questions, one at a time, until every branch is settled.">
        <textarea autoFocus value={idea} onChange={(event) => setIdea(event.target.value)} rows={6} className={cx(inputClass, "h-auto py-2")} />
      </Field>
    </Modal>
  );
}

/** Merges the ready tasks' PRs one workspace after the other, blockers first; stops at a failure. */
export function MergeDialog({ tasks, onClose }: { tasks: Task[]; onClose: () => void }) {
  const prs = useMap((s) => s.prs);
  const all = tasks.flatMap((task) => prs[task.status.workspace?.id ?? ""] ?? []);
  const methods = methodsOf(all);
  const [method, setMethod] = useState<MergeMethod>(() => defaultMethod(all));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Record<string, "merged" | string>>({});
  const [stopped, setStopped] = useState<string | null>(null);
  const merge = async () => {
    setBusy(true);
    setStopped(null);
    for (const task of tasks) {
      const workspace = task.status.workspace;
      if (!workspace || done[task.issue.identifier] === "merged") continue;
      try {
        const { outcomes } = await client.call("pr.merge", { workspace: workspace.id, method, prs: [] });
        const failed = outcomes.find((outcome) => !outcome.merged);
        await loadPrs();
        if (failed) {
          const why = `${failed.repo}: ${failed.error ?? "not merged"}`;
          setDone((d) => ({ ...d, [task.issue.identifier]: why }));
          setStopped(`${task.issue.identifier} did not merge (${why}): the next ones wait.`);
          break;
        }
        setDone((d) => ({ ...d, [task.issue.identifier]: "merged" }));
      } catch (error) {
        const why = errorMessage(error);
        setDone((d) => ({ ...d, [task.issue.identifier]: why }));
        setStopped(`${task.issue.identifier} did not merge (${why}): the next ones wait.`);
        break;
      }
    }
    setBusy(false);
  };
  const merged = Object.values(done).filter((one) => one === "merged").length;
  return (
    <Modal
      open
      onClose={onClose}
      width={620}
      title={`Merge ${tasks.length} task${tasks.length === 1 ? "" : "s"} in order`}
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="flex-1 text-[11.5px] text-faint">Blockers first. The first failure stops the rest.</span>
          <Select<MergeMethod>
            value={method}
            onChange={setMethod}
            title="How to merge"
            width={200}
            options={(["squash", "merge", "rebase"] as const).map((one) => ({
              value: one,
              label: one === "squash" ? "Squash and merge" : one === "merge" ? "Merge commit" : "Rebase and merge",
              unavailable: methods.includes(one) ? null : "Not allowed by every repo",
            }))}
          />
          <Button variant="ghost" onClick={onClose}>
            {merged > 0 ? "Close" : "Cancel"}
          </Button>
          <Button variant="primary" busy={busy} disabled={tasks.length === 0 || merged === tasks.length} onClick={merge}>
            <GitMerge size={12} /> Merge in order
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-[12.5px]">
        <p className="text-muted">Their PRs pass CI, can merge and are approved or need no review. Each task's PRs merge together, then the next task's.</p>
        <div className="overflow-hidden rounded-lg border border-line">
          {tasks.map((task, index) => {
            const own = (prs[task.status.workspace?.id ?? ""] ?? []).filter((pr) => pr.state === "OPEN" && pr.number !== null);
            const state = done[task.issue.identifier];
            return (
              <div key={task.issue.identifier} className="flex items-start gap-3 border-b border-line/60 px-3 py-2 last:border-b-0">
                <span className="w-4 shrink-0 pt-0.5 text-[11px] text-faint">{index + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 font-mono text-[11.5px] text-faint">{task.issue.identifier}</span>
                    <span className="truncate text-fg">{task.issue.title}</span>
                  </span>
                  {own.map((pr) => (
                    <span key={`${pr.repo}#${pr.number}`} className="flex items-center gap-1.5 text-[11.5px] text-muted">
                      <GitPullRequest size={11} className="text-success" />
                      {pr.repo} #{String(pr.number)}
                      <span className="text-faint">·</span>
                      <span className="text-success">CI passing</span>
                      <span className="text-faint">·</span>
                      {pr.review_decision === "APPROVED" ? "Approved" : "No review required"}
                    </span>
                  ))}
                </span>
                {state === "merged" ? (
                  <span className="shrink-0 text-[11.5px] text-accent">Merged</span>
                ) : state ? (
                  <span className="max-w-[180px] shrink-0 truncate text-[11.5px] text-danger" title={state}>
                    Failed
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
        {stopped && <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] text-danger">{stopped}</div>}
      </div>
    </Modal>
  );
}

const DEFAULT = "default";

/** The agent and model the map starts agents with, among those Core lists; kept by the engine. */
export function ModelPicker() {
  const catalog = useApp((s) => s.models);
  const value = useMap((s) => s.startModel) ?? DEFAULT;
  useEffect(() => {
    if (!catalog) void loadModels();
  }, [catalog]);
  const options = [
    { value: DEFAULT, label: "Your default model", description: "As a new chat starts" },
    ...(catalog ?? []).flatMap((agent) =>
      agent.models.map((model) => ({
        value: `${agent.agent}:${model.id}`,
        label: `${AGENT_SHORT_NAMES[agent.agent]} · ${model.name}`,
        description: model.description || undefined,
      })),
    ),
  ];
  return (
    <Select<string>
      value={options.some((option) => option.value === value) ? value : DEFAULT}
      onChange={(next) => setStartModel(next === DEFAULT ? null : next)}
      options={options}
      width={320}
      title="The model the agents start with"
    />
  );
}

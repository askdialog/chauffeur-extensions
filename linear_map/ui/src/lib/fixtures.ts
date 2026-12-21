// Small builders for the tests: an issue, a workspace and a chat with only what matters set.
import type { ChatInfo, LinearGraphIssue, PrInfo, WorkspaceInfo } from "@chauffeur/protocol";

export function issue(identifier: string, extra: Partial<LinearGraphIssue> = {}): LinearGraphIssue {
  return {
    identifier,
    title: `Title of ${identifier}`,
    url: `https://linear.app/x/issue/${identifier}`,
    branch_name: null,
    state: "Todo",
    state_type: "unstarted",
    state_color: null,
    priority: 0,
    project: "p",
    project_name: "Project",
    milestone: null,
    parent: null,
    blocks: [],
    assignee: null,
    assignee_id: null,
    assignee_avatar_url: null,
    updated_at: null,
    completed_at: null,
    cycle: null,
    ...extra,
  };
}

export function workspace(id: string, tickets: string[], extra: Partial<WorkspaceInfo> = {}): WorkspaceInfo {
  return {
    id,
    slug: id,
    path: `/w/${id}`,
    branch: id,
    parent_id: null,
    state: "ready",
    activity: "idle",
    explore: false,
    weekly_review: false,
    tickets: tickets.map((identifier) => ({ identifier, title: identifier, url: null })),
    worktrees: [],
    port_base: 0,
    port_count: 0,
    created_at: "2026-12-01T00:00:00Z",
    unread: false,
    pinned: false,
    position: 0,
    running_tasks: 0,
    board_progress: null,
    ...extra,
  } as unknown as WorkspaceInfo;
}

export function chat(id: string, workspaceId: string, status: ChatInfo["status"]): ChatInfo {
  return { id, workspace_id: workspaceId, status, closed: false, kind: "code" } as unknown as ChatInfo;
}

export function pr(extra: Partial<PrInfo> = {}): PrInfo {
  return {
    repo: "shop",
    group: null,
    branch: "b",
    base_branch: "main",
    ahead: 1,
    dirty: false,
    number: 1,
    pr_base_branch: "main",
    url: null,
    state: "OPEN",
    title: null,
    is_draft: false,
    checks: "SUCCESS",
    review_decision: null,
    mergeable: "MERGEABLE",
    merge_methods: ["squash", "merge"],
    ...extra,
  } as unknown as PrInfo;
}

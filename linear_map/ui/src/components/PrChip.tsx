// A task's GitHub state on its card: "#123" with a CI dot and a review glyph, "2 PRs" with the
// worst of them, "Draft", "Merged" or "Conflicts" when it stands out, or the branch's commits
// before any PR. A click opens the PR.

import type { PrInfo } from "@chauffeur/protocol";
import { CircleCheck, CircleDashed, CircleX, GitBranch, GitPullRequest } from "lucide-react";
import { cx } from "@chauffeur/core/components/ui";
import { openExternal } from "@chauffeur/core/lib/native";
import { type Ci, type PrSummary, prSummary, type Review } from "../lib/prs";

const CI_DOT: Record<Exclude<Ci, null>, { cls: string; word: string }> = {
  success: { cls: "bg-success", word: "CI passing" },
  failure: { cls: "bg-danger", word: "CI failing" },
  pending: { cls: "bg-attention", word: "CI running" },
};

const REVIEW: Record<Exclude<Review, null>, { icon: React.ReactNode; word: string }> = {
  approved: { icon: <CircleCheck size={10} className="text-success" />, word: "Approved" },
  changes: { icon: <CircleX size={10} className="text-danger" />, word: "Changes requested" },
  required: { icon: <CircleDashed size={10} className="text-faint" />, word: "Review required" },
};

export function prTitle(summary: PrSummary): string {
  if (summary.items.length === 0) return `Branch ${summary.branch ?? ""}: ${summary.ahead} commit${summary.ahead === 1 ? "" : "s"}, no PR yet`;
  return summary.items
    .map((item) =>
      [`${item.repo} #${item.number}`, item.flag ?? (item.state === "OPEN" ? "Open" : item.state), item.ci ? CI_DOT[item.ci].word : null, item.review ? REVIEW[item.review].word : null]
        .filter(Boolean)
        .join(" · "),
    )
    .join("\n");
}

export function PrChip({ prs, className }: { prs: readonly PrInfo[] | undefined; className?: string }) {
  const summary = prSummary(prs);
  if (!summary) return null;
  const merged = summary.flag === "Merged";
  return (
    <span
      role={summary.url ? "link" : undefined}
      tabIndex={summary.url ? 0 : undefined}
      title={prTitle(summary)}
      onClick={(event) => {
        if (!summary.url) return;
        event.stopPropagation();
        void openExternal(summary.url);
      }}
      onKeyDown={(event) => {
        if (summary.url && event.key === "Enter") {
          event.stopPropagation();
          void openExternal(summary.url);
        }
      }}
      className={cx(
        "inline-flex h-[15px] shrink-0 items-center gap-1 rounded border border-line bg-bg/60 px-1 font-mono text-[10px] leading-none text-muted outline-none",
        summary.url && "cursor-pointer hover:border-line-strong hover:text-fg focus-visible:ring-1 focus-visible:ring-accent",
        className,
      )}
      data-testid="linear-map-pr-chip"
    >
      {summary.items.length === 0 ? <GitBranch size={9} /> : <GitPullRequest size={9} className={merged ? "text-accent" : undefined} />}
      <span>{summary.label}</span>
      {summary.ci && <span className={cx("h-[6px] w-[6px] rounded-full", CI_DOT[summary.ci].cls)} />}
      {summary.review && REVIEW[summary.review].icon}
      {summary.flag && (
        <span className={cx("font-sans", summary.flag === "Conflicts" ? "text-danger" : summary.flag === "Merged" ? "text-accent" : "text-faint")}>{summary.flag}</span>
      )}
    </span>
  );
}

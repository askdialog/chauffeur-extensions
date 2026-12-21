// Linear's priority glyphs, as Linear draws them: urgent is a filled square with "!", the others
// three bars filled up to their level. Shown beside the id of a task that needs you.

import { PRIORITY_LABEL } from "../lib/status";

export function PriorityGlyph({ priority }: { priority: number }) {
  const label = PRIORITY_LABEL[priority] ?? "";
  if (priority === 1)
    return (
      <svg width="11" height="11" viewBox="0 0 12 12" aria-label={label} className="shrink-0">
        <rect x="0.5" y="0.5" width="11" height="11" rx="2.5" fill="#d0d0d6" />
        <path d="M6 2.8 V6.8 M6 8.6 V8.7" stroke="#17171a" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  const filled = priority === 2 ? 3 : priority === 3 ? 2 : priority === 4 ? 1 : 0;
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-label={label} className="shrink-0">
      {[0, 1, 2].map((i) => (
        <rect key={i} x={1 + i * 4} y={8 - i * 3} width="2.6" height={3 + i * 3} rx="0.6" fill={i < filled ? "#d0d0d6" : "#4a4a52"} />
      ))}
    </svg>
  );
}

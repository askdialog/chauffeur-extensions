// The agent's briefing, `.chauffeur/tickets.md`, read for the Agent context tab: its tickets, the
// acceptance criteria each states, and which Board step covers each criterion.

import type { BoardStep } from "@chauffeur/protocol";

export type Criterion = { ticket: string; text: string; index: number };

export type Coverage = { criterion: Criterion; step: BoardStep | null };

const HEADING = /^#{1,3}\s+([A-Z][A-Z0-9]+-\d+)\b/;
const CRITERIA = /^#{2,5}\s*acceptance criteria\b/i;
const ITEM = /^\s*(?:[-*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/;

/** Each ticket's section of the briefing, by identifier, in its order. */
export function ticketSections(text: string): Array<{ identifier: string; body: string }> {
  const sections: Array<{ identifier: string; lines: string[] }> = [];
  for (const line of text.split("\n")) {
    const heading = HEADING.exec(line);
    if (heading) sections.push({ identifier: heading[1], lines: [line] });
    else sections.at(-1)?.lines.push(line);
  }
  return sections.map((section) => ({ identifier: section.identifier, body: section.lines.join("\n") }));
}

/** The items under each ticket's "Acceptance criteria" heading. */
export function criteria(text: string): Criterion[] {
  const found: Criterion[] = [];
  for (const section of ticketSections(text)) {
    let inside = false;
    let level = 0;
    for (const line of section.body.split("\n")) {
      const heading = /^(#{1,6})\s/.exec(line);
      if (heading) {
        if (CRITERIA.test(line)) {
          inside = true;
          level = heading[1].length;
          continue;
        }
        if (inside && (heading[1].length <= level || /comments/i.test(line))) inside = false;
      }
      if (!inside) continue;
      const item = ITEM.exec(line);
      if (item) found.push({ ticket: section.identifier, text: item[1], index: found.length + 1 });
    }
  }
  return found;
}

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "its", "it", "with", "by", "be", "as", "at", "from", "that", "this"]);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2 && !STOP.has(word)),
  );
}

/** The Board step that best shares the criterion's words, if one shares at least two (or half). */
export function coverage(list: readonly Criterion[], steps: readonly BoardStep[]): Coverage[] {
  const stepWords = steps.map((step) => ({ step, words: words(step.text) }));
  return list.map((criterion) => {
    const own = words(criterion.text);
    let best: { step: BoardStep; score: number } | null = null;
    for (const { step, words: other } of stepWords) {
      let shared = 0;
      for (const word of own) if (other.has(word)) shared += 1;
      const enough = shared >= 2 || (own.size > 0 && shared / own.size >= 0.5);
      if (enough && (!best || shared > best.score)) best = { step, score: shared };
    }
    return { criterion, step: best?.step ?? null };
  });
}

/** The steps no criterion is matched to: work the agent planned beyond the criteria. */
export function stepsOutside(covered: readonly Coverage[], steps: readonly BoardStep[]): BoardStep[] {
  const used = new Set(covered.flatMap((c) => (c.step ? [c.step.id] : [])));
  return steps.filter((step) => !used.has(step.id));
}

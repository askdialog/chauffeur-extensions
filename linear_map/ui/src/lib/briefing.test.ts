import { describe, expect, test } from "bun:test";
import type { BoardStep } from "@chauffeur/protocol";
import { coverage, criteria, stepsOutside, ticketSections } from "./briefing";

const BRIEFING = `# Linear tickets of this workspace

## DIA-412 — Write tickets.md

State: In Review

Each workspace keeps its tickets.

## Acceptance criteria

- [ ] tickets.md lists every attached ticket with its description
- [x] Image attachments are linked by their local path

### Comments

**Ann**: - not a criterion

## DIA-415 — Acceptance criteria section

### Acceptance criteria

1. Criteria get their own section in the ticket's order
`;

function step(id: string, text: string, status: BoardStep["status"] = "pending"): BoardStep {
  return { id, text, status, created_at: "2026-12-01T00:00:00Z" };
}

describe("briefing", () => {
  test("the briefing is cut into its tickets", () => {
    expect(ticketSections(BRIEFING).map((section) => section.identifier)).toEqual(["DIA-412", "DIA-415"]);
  });

  test("criteria are the items under each ticket's Acceptance criteria heading, comments left out", () => {
    expect(criteria(BRIEFING).map((c) => [c.ticket, c.text])).toEqual([
      ["DIA-412", "tickets.md lists every attached ticket with its description"],
      ["DIA-412", "Image attachments are linked by their local path"],
      ["DIA-415", "Criteria get their own section in the ticket's order"],
    ]);
  });

  test("a criterion is covered by the step sharing most of its words", () => {
    const steps = [step("s1", "Render tickets and their description into tickets.md", "done"), step("s2", "Link downloaded image attachments by local path"), step("s3", "Fix the failing CI")];
    const covered = coverage(criteria(BRIEFING), steps);
    expect(covered.map((c) => c.step?.id ?? null)).toEqual(["s1", "s2", null]);
    expect(stepsOutside(covered, steps).map((s) => s.id)).toEqual(["s3"]);
  });
});

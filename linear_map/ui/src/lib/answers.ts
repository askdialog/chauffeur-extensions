// The project agent answers its tasks' questions first: the message that hands it one, and the
// verdict it ends its reply with, one line per question:
//
//   ANSWER ENG-123 | <question> | <option label or free text>
//   ESCALATE ENG-123 | <why the user must decide>

import type { Question } from "@chauffeur/protocol";

export type Verdict =
  | { kind: "answer"; identifier: string; question: string; answer: string }
  | { kind: "escalate"; identifier: string; why: string };

const LINE = /^\s*(?:[-*]\s+)?`?(ANSWER|ESCALATE)\s+([A-Z][A-Z0-9]*-\d+)\s*\|\s*(.*?)`?\s*$/;

/** Every verdict line of a reply, in its order. */
export function parseVerdicts(text: string): Verdict[] {
  const found: Verdict[] = [];
  for (const line of text.split("\n")) {
    const match = LINE.exec(line);
    if (!match) continue;
    const [, kind, identifier, rest] = match;
    if (kind === "ESCALATE") {
      found.push({ kind: "escalate", identifier, why: rest.trim() || "the project agent cannot decide" });
      continue;
    }
    const bar = rest.lastIndexOf("|");
    if (bar < 0) continue;
    const question = rest.slice(0, bar).trim();
    const answer = rest.slice(bar + 1).trim();
    if (answer) found.push({ kind: "answer", identifier, question, answer });
  }
  return found;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The answers to give the task's agent, by question, when the reply answers every one of them and
 * escalates none; else why the user must decide.
 */
export function decide(identifier: string, questions: readonly Question[], verdicts: readonly Verdict[]): { answers: Record<string, string> } | { escalate: string } {
  const own = verdicts.filter((verdict) => verdict.identifier === identifier);
  const escalated = own.find((verdict) => verdict.kind === "escalate");
  if (escalated?.kind === "escalate") return { escalate: escalated.why };
  const given = own.filter((verdict): verdict is Extract<Verdict, { kind: "answer" }> => verdict.kind === "answer");
  const answers: Record<string, string> = {};
  for (const [index, question] of questions.entries()) {
    // The question as asked; else, the answers in the questions' order.
    const verdict = given.find((one) => same(one.question, question.question)) ?? (given.length === questions.length ? given[index] : undefined);
    if (!verdict) return { escalate: "the project agent did not answer every question" };
    const option = question.options.find((one) => same(one.label, verdict.answer));
    answers[question.question] = option ? option.label : verdict.answer;
  }
  return { answers };
}

/** The message that hands a task's questions to the project agent. */
export function forwardMessage(task: { identifier: string; title: string }, questions: readonly Question[]): string {
  const asked = questions.map((question, index) => {
    const options = question.options.map((option) => `   - ${option.label}${option.description ? `: ${option.description}` : ""}`).join("\n");
    return `${index + 1}. ${question.question}${question.multi_select ? " (several options may be picked, separated by commas)" : ""}\n${options}`;
  });
  return [
    `The agent of ${task.identifier} (${task.title}) asks:`,
    asked.join("\n"),
    "Answer only what the project's context settles: its spec and ADRs, the answers already given, what you know of the project. Do not guess for the user.",
    `End your reply with one line per question, exactly:\nANSWER ${task.identifier} | <question as asked> | <option label, or your own answer>\nor, when the user must decide:\nESCALATE ${task.identifier} | <one line: why>`,
  ].join("\n\n");
}

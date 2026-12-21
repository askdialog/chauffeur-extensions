import { describe, expect, test } from "bun:test";
import type { Question } from "@chauffeur/protocol";
import { decide, forwardMessage, parseVerdicts } from "./answers";

const question = (text: string, labels: string[]): Question => ({
  question: text,
  header: "",
  multi_select: false,
  options: labels.map((label) => ({ label, description: "" })),
});

describe("parseVerdicts", () => {
  test("reads ANSWER and ESCALATE lines, ignoring the rest", () => {
    const text = [
      "The spec says the card adds straight away.",
      "ANSWER ENG-12 | Add it straight from the card? | Add it straight from the card (Recommended)",
      "- `ESCALATE ENG-13 | pricing is the user's call`",
      "ANSWER broken line",
    ].join("\n");
    expect(parseVerdicts(text)).toEqual([
      { kind: "answer", identifier: "ENG-12", question: "Add it straight from the card?", answer: "Add it straight from the card (Recommended)" },
      { kind: "escalate", identifier: "ENG-13", why: "pricing is the user's call" },
    ]);
  });

  test("an answer holding a bar keeps the question before the last one", () => {
    expect(parseVerdicts("ANSWER A-1 | Pick a | b? | Yes")[0]).toMatchObject({ question: "Pick a | b?", answer: "Yes" });
  });
});

describe("decide", () => {
  const asked = [question("Single option: add it straight?", ["Add it", "Show the dropdown"])];

  test("an answer matching an option takes its label", () => {
    expect(decide("A-1", asked, parseVerdicts("ANSWER A-1 | single option: add it straight? | add it"))).toEqual({
      answers: { "Single option: add it straight?": "Add it" },
    });
  });

  test("answers in the questions' order when the questions were rephrased", () => {
    expect(decide("A-1", asked, parseVerdicts("ANSWER A-1 | Should it add? | Show the dropdown"))).toEqual({
      answers: { "Single option: add it straight?": "Show the dropdown" },
    });
  });

  test("an escalation, another task's lines or a missing answer leave it to the user", () => {
    expect(decide("A-1", asked, parseVerdicts("ESCALATE A-1 | needs the PM"))).toEqual({ escalate: "needs the PM" });
    expect("escalate" in decide("A-1", asked, parseVerdicts("ANSWER A-2 | x | Add it"))).toBe(true);
    expect("escalate" in decide("A-1", [...asked, question("Two?", ["Y"])], parseVerdicts("ANSWER A-1 | Single option: add it straight? | Add it"))).toBe(true);
  });

  test("the forwarded message names the task, the options and the expected lines", () => {
    const text = forwardMessage({ identifier: "A-1", title: "Cards" }, asked);
    expect(text).toContain("The agent of A-1 (Cards) asks:");
    expect(text).toContain("   - Show the dropdown");
    expect(text).toContain("ANSWER A-1 |");
    expect(text).toContain("ESCALATE A-1 |");
  });
});

import { describe, expect, test } from "bun:test";
import { slug, taskPrompt, TASK_PROMPT } from "./prompts";

describe("prompts", () => {
  test("{ticket} is each task's identifier", () => {
    expect(taskPrompt(TASK_PROMPT, "ENG-1")).toStartWith("Implement ENG-1.");
    expect(taskPrompt("Fix it", "ENG-2")).toBe("Fix it\n\nTicket: ENG-2");
    expect(taskPrompt("  ", "ENG-3")).toStartWith("Implement ENG-3.");
  });

  test("a slug keeps letters and digits", () => {
    expect(slug("Checkout page redesign — Partner recommendations!")).toBe("checkout-page-redesign-partner-recommend");
    expect(slug("Été")).toBe("ete");
    expect(slug("—")).toBe("project");
  });
});

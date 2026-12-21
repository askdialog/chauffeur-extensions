// The first messages of the agents the map starts. The map itself never writes to Linear: a
// project or a ticket is created by an agent, with the user's own access, through its skills.

export const TASK_PROMPT = "Implement {ticket}. Its description, acceptance criteria and attachments are in tickets.md.";

export function taskPrompt(template: string, identifier: string): string {
  const text = template.trim() || TASK_PROMPT;
  return text.includes("{ticket}") ? text.split("{ticket}").join(identifier) : `${text}\n\nTicket: ${identifier}`;
}

export function projectAgentPrompt(project: { name: string; url: string }): string {
  return [
    `You are the project agent of the Linear project "${project.name}" (${project.url}).`,
    "Each of its tasks runs in a child workspace of this one, with its own agent, started from the Linear Map.",
    "Read the project and its milestones in Linear first. Then follow the task agents: answer what you can of their questions from the project's context, and bring me the rest, one question at a time, with your recommendation.",
    "Keep this workspace's board on the project's milestones. Do not change Linear yourself unless I ask.",
  ].join("\n\n");
}

export function newTaskPrompt(description: string, project: string | null): string {
  return [
    "Use the create-ticket skill to create one Linear ticket from what follows.",
    project ? `It belongs to the Linear project "${project}".` : "It has no project.",
    "",
    description.trim(),
  ].join("\n");
}

export function newProjectPrompt(idea: string): string {
  return [
    "Use the grill-project skill to interview me about this project until every branch is settled.",
    "Then use create-project to create it in Linear, and split-milestone to break its first milestone into tickets.",
    "",
    idea.trim(),
  ].join("\n");
}

/** A workspace slug from a name: lower case, words joined by dashes, at most 40 characters. */
export function slug(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || "project"
  );
}

import type { ProjectAudit } from "./audit.js";
import { formatList, formatText, type ProjectContext } from "./context.js";
import { isUnknown } from "./placeholder.js";
import { neutralize } from "./blocks.js";
import { demoteHeadings } from "./markdown.js";
import type { Question } from "./questions.js";

export interface HandoffInput {
  context: ProjectContext;
  audit: ProjectAudit;
  docsPath: string;
  hasContext: boolean;
  contextFile: string;
  questionsFile: string;
  hasQuestions: boolean;
}

function facts({ context, audit }: HandoffInput): string {
  const inside = (text: string) => demoteHeadings(formatText(text), 4);
  const parts = [
    `**Project:** ${neutralize(context.projectName)} (${audit.label})`,
    "### What we are building", inside(context.idea),
    "### Problem", inside(context.problem),
    "### Users", formatList(context.users),
    "### Build in v1", formatList(context.features),
    "### Do not build in v1", formatList(context.outOfScope),
    "### Tech choices", formatList(context.tech)
  ];
  if (!isUnknown(context.deadline)) parts.push("### Deadline", inside(context.deadline));
  return parts.join("\n\n");
}

function openQuestions({ audit }: HandoffInput): string {
  const open = audit.questions.filter((question) => !question.answered);
  return open.length
    ? `Nobody has decided these yet. Ask before you build anything that depends on them.\n\n${open.map((question) => `- ${neutralize(question.text)}`).join("\n")}`
    : "None recorded.";
}

function decisions({ audit }: HandoffInput): string[] {
  const answered = audit.questions.filter((question) => question.answer);
  return answered.length ? ["### Decisions", answered.map(decision).join("\n").trimEnd()] : [];
}

/** A list or a table stands below its question, because on one line nobody can tell its items apart. */
function decision({ text, answer, formatted }: Question): string {
  if (!formatted?.includes("\n")) return `- ${neutralize(text)} **${neutralize(answer!)}**`;
  return `- ${neutralize(text)}\n\n${demoteHeadings(formatted, 4).replace(/^(?=.)/gm, "  ")}\n`;
}

function readingOrder(input: HandoffInput): string {
  const files = [
    ...(input.hasContext ? [`\`${input.docsPath}/${input.contextFile}\`: the source of truth`] : []),
    ...(input.hasQuestions ? [`\`${input.docsPath}/${input.questionsFile}\`: what is still undecided`] : []),
    // An optional document that nobody filled in has nothing to say.
    ...input.audit.documents.filter((doc) => doc.file && (doc.required || !doc.untouched)).map((doc) => `\`${input.docsPath}/${doc.file}\`: ${doc.title}`)
  ];
  return files.length ? files.map((file, index) => `${index + 1}. ${file}`).join("\n") : "No planning documents exist yet.";
}

/** The part of AGENTS.md that BeforeCode manages. */
export function renderAgents(input: HandoffInput): string {
  return [
    "## Project plan",
    facts(input),
    ...decisions(input),
    "### Open questions", openQuestions(input),
    "### Read before you change code", readingOrder(input),
    "### Rules",
    [
      "- Build only what is listed under \"Build in v1\". Ask before adding anything else.",
      "- TBD means undecided. Do not invent the answer.",
      "- If two documents disagree, stop and report it.",
      "- Ask before deleting data, deploying, changing permissions or adding an outside service.",
      "- When you finish, say what changed, how you checked it, and what is left."
    ].join("\n")
  ].join("\n\n");
}

/** docs/ai-handoff.md: how finished each document was when the handoff was written. */
export function renderHandoff(input: HandoffInput): string {
  const context = input.audit.contextGaps.map((field) => `- **Project context** (\`${input.contextFile}\`): ${field}`);
  const gaps = input.audit.documents.filter((doc) => doc.required).flatMap((doc) => {
    if (!doc.file) return [`- **${doc.title}**: the document does not exist yet`];
    const open = doc.sections.filter((section) => section.status !== "done").map((section) => neutralize(section.title));
    return open.length ? [`- **${doc.title}** (\`${doc.file}\`): ${open.join(", ")}`] : [];
  });
  return [
    `**Project:** ${neutralize(input.context.projectName)} (${input.audit.label})`,
    `**Plan complete:** ${input.audit.score}% when this was written. Run \`npx beforecode doctor\` for the current state.`,
    "## Unfinished sections",
    context.length + gaps.length ? `Treat these as undecided:\n\n${[...context, ...gaps].join("\n")}` : "None. Every section has content.",
    "## Open questions", openQuestions(input),
    "## Reading order", readingOrder(input)
  ].join("\n\n");
}

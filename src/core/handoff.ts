import type { ProjectAudit } from "./audit.js";
import { formatList, formatText, withoutPostponed, type ProjectContext } from "./context.js";
import { isDecided, isUnknown, plainLine } from "./placeholder.js";
import { neutralize } from "./blocks.js";
import { demoteHeadings, parseHeading, scanLines } from "./markdown.js";
import type { Question } from "./questions.js";
import { isSettledPriority, textKey, type Requirement } from "./requirements.js";
import { fingerprint, normalizeNewlines, squash } from "./text.js";

export interface HandoffInput {
  context: ProjectContext;
  audit: ProjectAudit;
  docsPath: string;
  hasContext: boolean;
  contextFile: string;
  questionsFile: string;
  handoffFile: string;
  hasQuestions: boolean;
  /** Markdown files in the documentation folder that no template claims. */
  otherDocuments: { file: string; title: string }[];
}

/** A longer text is cut, because agents load AGENTS.md on every run. */
const LONG_TEXT = 600;
const MOST_DOCUMENTS = 20;

function facts(input: HandoffInput): string[] {
  const { context, audit } = input;
  const inside = (text: string) => demoteHeadings(formatText(text), 4);
  const { build, skip } = scopeLists(input);
  const { now, later } = withoutPostponed(context.idea);
  const commands = context.commands.filter(isDecided);
  const parts = [
    ...(audit.ready ? [] : [`**Plan status:** ${audit.score}% complete, not ready. Unfinished parts: \`${input.docsPath}/${input.handoffFile}\``]),
    `**Project:** ${neutralize(context.projectName)} (${audit.label})`,
    ...(commands.length ? ["### Commands", formatList(commands)] : []),
    "### What we are building", inside(shorten(now, input)),
    "### Problem", inside(shorten(context.problem, input)),
    "### Users", formatList(context.users),
    "### Build in v1", build,
    "### Do not build in v1", skip,
    ...(later ? ["The idea mentions this for later, so it is not in v1 either:", inside(shorten(later, input))] : []),
    "### Tech choices", formatList(context.tech)
  ];
  if (!isUnknown(context.deadline)) parts.push("### Deadline", inside(context.deadline));
  // The interview once asked a yes or no question here, and "yes" tells an agent nothing.
  if (!isUnknown(context.aiMode) && !/^\W*(?:yes|no|maybe|y|n)\W*$/i.test(context.aiMode)) parts.push("### How AI agents work here", inside(context.aiMode));
  return parts;
}

/** The first paragraph of a long text. The context file has the rest. */
function shorten(text: string, { hasContext, docsPath, contextFile }: HandoffInput): string {
  if (!hasContext || text.length <= LONG_TEXT) return text;
  const paragraphs = text.split(/\n\s*\n/);
  // A heading alone says nothing, so it takes the paragraph below it along.
  const end = paragraphs.findIndex((paragraph) => scanLines(paragraph).some((line) => line.text.trim() && !parseHeading(line))) + 1;
  if (end < 1 || end >= paragraphs.length) return text;
  return `${paragraphs.slice(0, end).join("\n\n")}\n\nMore in \`${docsPath}/${contextFile}\`.`;
}

/** The requirements table knows more than the list of features: ids, priorities and how to check each one. */
function scopeLists({ context, audit, docsPath }: HandoffInput): { build: string; skip: string } {
  const { scope, trace } = audit;
  const file = (trace.requirements[0] ?? trace.undecided[0])?.file;
  if (!file) return { build: formatList(context.features), skip: formatList(context.outOfScope) };
  // Nothing may get lost: a feature without a row, or a row or feature that is not decided yet.
  const undecided = trace.undecided.filter((item) => !isSettledPriority(item.priority));
  const rows = new Set(undecided.map((item) => textKey(item.text)));
  const build = [
    ...scope.build.map(requirementLine),
    ...undecided.map((item) => label({ ...item, priority: "" })),
    ...context.features.filter((feature) => !isDecided(feature) && !rows.has(textKey(feature))).map((feature) => neutralize(squash(feature)))
  ];
  // The rows may say the same in other words. Only a person can tell, so both are listed.
  const missing = scope.missing.map((feature) => neutralize(squash(feature)));
  const lists = [
    ...(build.length || !missing.length ? [bullets(build)] : []),
    ...(missing.length ? [`Also MVP features, but no row in \`${docsPath}/${file}\` uses these words:`, bullets(missing)] : [])
  ];
  const listed = new Set(context.outOfScope.map(textKey));
  const skip = [...context.outOfScope.map((item) => neutralize(squash(item))), ...scope.later.filter((item) => !listed.has(textKey(item.text))).map(label)];
  return { build: lists.join("\n\n"), skip: bullets(skip) };
}

function bullets(items: string[]): string {
  return items.length ? items.map((item) => `- ${item}`).join("\n") : formatList([]);
}

/** "FR-001 (Must): Book a slot" */
function label({ id, priority, text }: Requirement): string {
  const start = [id, isUnknown(priority) ? "" : `(${plainLine(priority)})`].filter(Boolean).join(" ");
  return neutralize(squash(start ? `${start}: ${text}` : text));
}

function requirementLine(item: Requirement): string {
  const line = label(item);
  return `${line}${/[.!?।]$/.test(line) ? "" : "."} Done when: ${isUnknown(item.criteria) ? "TBD" : neutralize(squash(item.criteria))}`;
}

function openQuestions({ audit }: HandoffInput): string {
  const open = [
    ...audit.scope.unclear.map((item) => `Does "${label(item)}" belong to v1? The requirements and the project context do not agree.`),
    ...audit.questions.filter((question) => !question.answered).map((question) => neutralize(question.text))
  ];
  return open.length
    ? `Nobody has decided these yet. Ask before you build anything that depends on them.\n\n${bullets(open)}`
    : "None recorded.";
}

function decisions({ audit }: HandoffInput): string[] {
  const answered = audit.questions.filter((question) => question.answer);
  const unwritten = audit.questions.filter((question) => question.answered && !question.answer && !question.inContext);
  return [
    ...(answered.length ? ["### Decisions", answered.map(decision).join("\n").trimEnd()] : []),
    ...(unwritten.length ? ["### Settled, but the answer is not written here", `Look in the documents or ask.\n\n${unwritten.map(({ text }) => `- ${neutralize(text)}`).join("\n")}`] : [])
  ];
}

/** A list or a table stands below its question, because on one line nobody can tell its items apart. */
function decision({ text, answer, formatted }: Question): string {
  if (!formatted?.includes("\n")) return `- ${neutralize(text)} **${neutralize(answer!)}**`;
  return `- ${neutralize(text)}\n\n${demoteHeadings(formatted, 4).replace(/^(?=.)/gm, "  ")}\n`;
}

function readingOrder(input: HandoffInput): string {
  const path = (file: string) => `\`${input.docsPath}/${file}\``;
  const documents = input.audit.documents.filter((doc) => doc.file);
  const files = [
    ...(input.hasContext ? [`${path(input.contextFile)}: the source of truth`] : []),
    ...(input.hasQuestions ? [`${path(input.questionsFile)}: open questions and answers`] : []),
    ...documents.filter((doc) => !doc.untouched).map((doc) => `${path(doc.file!)}: ${doc.title}`)
  ];
  const empty = documents.filter((doc) => doc.untouched).map((doc) => path(doc.file!));
  const others = input.otherDocuments.slice(0, MOST_DOCUMENTS).map(({ file, title }) => `- ${path(file)}${title ? `: ${neutralize(title)}` : ""}`);
  if (input.otherDocuments.length > MOST_DOCUMENTS) others.push(`- and ${input.otherDocuments.length - MOST_DOCUMENTS} more`);
  const parts = [
    ...(files.length ? [files.map((file, index) => `${index + 1}. ${file}`).join("\n")] : []),
    ...(empty.length ? [`Still empty: ${empty.join(", ")}.`] : []),
    ...(others.length ? [`Other documents in this folder:\n\n${others.join("\n")}`] : [])
  ];
  return parts.join("\n\n") || "No planning documents exist yet.";
}

/** The part of AGENTS.md that BeforeCode manages. */
export function renderAgents(input: HandoffInput): string {
  return [
    "## Project plan",
    ...facts(input),
    ...decisions(input),
    "### Open questions", openQuestions(input),
    "### Read before you change code", readingOrder(input),
    "### Rules",
    [
      "- Build only what is listed under \"Build in v1\". Ask before adding anything else.",
      "- TBD means undecided. Do not invent the answer.",
      "- If two documents disagree, stop and report it.",
      "- Ask before deleting data, deploying, changing permissions or adding an outside service.",
      ...(input.audit.trace.tasksTraceable || input.audit.trace.tasks.length ? ["- Run `npx beforecode next` to get the next task. Run `npx beforecode done <task-id>` only after you have checked the work."] : []),
      "- When you finish, say what changed, how you checked it, and what is left."
    ].join("\n")
  ].join("\n\n");
}

/** AGENTS.md and ai-handoff.md of version 0.1 and 0.2, without the name, the type and the folder of the project. */
const OLD_HANDOFFS = new Set(["ff1a554f", "2c3c2f38"]);

/** True for a handoff file of an older version that nobody has edited. */
export function isOldHandoff(text: string): boolean {
  return OLD_HANDOFFS.has(fingerprint(normalizeNewlines(text).replace(/(?<=^## Project(?: type)?\n\n).*/gm, "").replace(/`[^`\n]*\/`/, "")));
}

/** docs/ai-handoff.md: how finished each document was when the handoff was written. */
export function renderHandoff(input: HandoffInput): string {
  const context = input.audit.contextGaps.map((field) => `- **Project context** (\`${input.contextFile}\`): ${field}`);
  const gaps = input.audit.documents.filter((doc) => doc.required).flatMap((doc) => {
    if (!doc.file) return [`- **${doc.title}**: the document does not exist yet`];
    const open = doc.sections.filter((section) => section.status !== "done").map((section) => neutralize(section.title));
    return open.length ? [`- **${doc.title}** (\`${doc.file}\`): ${open.join(", ")}`] : [];
  });
  // The empty sections are in the list above already.
  const problems = input.audit.problems.filter((problem) => problem.kind !== "empty-section").map(({ message, file }) => `- ${neutralize(message)} (\`${file}\`)`);
  return [
    `**Project:** ${neutralize(input.context.projectName)} (${input.audit.label})`,
    `**Plan complete:** ${input.audit.score}% when this was written. Run \`npx beforecode doctor\` for the current state.`,
    "## Unfinished sections",
    context.length + gaps.length ? `Treat these as undecided:\n\n${[...context, ...gaps].join("\n")}` : "None. Every section has content.",
    ...(problems.length ? ["## Problems", `The documents disagree here. Ask before you build it:\n\n${problems.join("\n")}`] : []),
    "## Open questions", openQuestions(input),
    "## Reading order", readingOrder(input)
  ].join("\n\n");
}

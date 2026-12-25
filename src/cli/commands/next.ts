import { some } from "../../core/problems.js";
import { isUnknown, plainLine } from "../../core/placeholder.js";
import { plural, squash } from "../../core/text.js";
import type { NextStep, PlanStep, TaskStep, VerifyStep } from "../../core/next.js";
import type { TracedRequirement, TracedTest } from "../../core/trace.js";
import { flag, type Command } from "../command.js";
import { OPTIONS, driftLines, openProject, verdict } from "../shared.js";

/** One screen is enough to start. --json has all of them. */
const MOST = 8;

export const next: Command = {
  name: "next",
  summary: "Show the one next thing: a gap in the plan, or the task to build",
  usage: "beforecode next [--task] [options]",
  maxPositionals: 0,
  options: {
    task: { type: "boolean", description: "Show the next task, although the plan is not ready" },
    docs: OPTIONS.docs
  },
  examples: ["beforecode next", "beforecode next --task", "beforecode next --json"],
  async run(input) {
    const project = await openProject(input);
    const audit = project.audit();
    const preview = await project.previewSync();
    const step = await project.next({ task: flag(input.values, "task"), preview });
    const text = stepLines(step);
    if (step.kind !== "plan") {
      const notes = [...(audit.ready ? [] : [verdict(project, audit)]), ...driftLines(preview)];
      if (notes.length) text.push("", ...notes);
    }
    return { text, data: { ...step, ready: audit.ready, score: audit.score, outdated: preview.outdated } };
  }
};

function stepLines(step: NextStep): string[] {
  const { done, total } = step.progress;
  const tasks = total ? [`${done} of ${plural(total, "task")} marked done.`, ""] : [];
  if (step.kind === "plan") return planLines(step);
  if (step.kind === "task") return [...tasks, ...taskLines(step)];
  if (step.kind === "verify") return [...tasks, ...verifyLines(step)];
  const others = step.kind === "blocked" ? step.waiting.slice(1, MOST).map(({ message }) => `  - ${message}`) : [];
  return [...tasks, `Next: ${step.message}`, step.how, ...(others.length ? ["", "Also waiting:", ...others] : [])];
}

function planLines({ reason, message, how, file, line, heading, hint, progress }: PlanStep): string[] {
  const place = file && (line || heading) ? [`Where: ${[file, ...(line ? [`line ${line}`] : []), ...(heading ? [`"${heading}"`] : [])].join(", ")}`] : [];
  const isDecision = ["context", "question", "section"].includes(reason);
  return [
    ...(progress.total ? [`Plan: ${progress.done} of ${plural(progress.total, "part")} done.`, ""] : []),
    `Next: ${message}`,
    ...place,
    ...(hint ? [`Hint: ${hint}`] : []),
    `How: ${how}`,
    ...(isDecision ? ["Do not guess. If nobody has decided it, ask."] : [])
  ];
}

function taskLines({ task, message, how, requirements, tests, laterTests, shared, commands, questions, reminders }: TaskStep): string[] {
  const status = plainLine(task.status).trim();
  return [
    `Next task: ${message}`,
    `Where: ${task.file}, line ${task.line}${isUnknown(status) ? "" : `, status ${status}`}`,
    ...(isUnknown(task.doneWhen) ? [] : [`Done when: ${squash(task.doneWhen)}`]),
    ...requirements.flatMap((row) => ["", ...requirementLines(row), ...sharedLine(shared.find(({ id }) => id === row.id)?.tasks)]),
    ...testLines("Tests that must pass", tests),
    ...testLines("Tests that need another open task too", laterTests),
    ...list("Project commands:", commands),
    ...list("Not decided yet, so ask before you build what depends on it:", questions),
    ...list("Remember:", reminders),
    "",
    how
  ];
}

function sharedLine(tasks: string[] = []): string[] {
  return tasks.length ? [`  ${some(tasks)} also ${tasks.length > 1 ? "work" : "works"} on it, so check only what this task can already show.`] : [];
}

function requirementLines({ id, priority, text, criteria }: TracedRequirement): string[] {
  return [`${id}${isUnknown(priority) ? "" : ` (${plainLine(priority)})`}: ${squash(text)}`, `  Done when: ${isUnknown(criteria) ? "TBD" : squash(criteria)}`];
}

function verifyLines({ message, how, tests, commands, manual, requirements, reminders }: VerifyStep): string[] {
  return [
    `Next: ${message}, so check the result`,
    how,
    ...list("Project commands:", commands),
    ...testLines("Tests in the plan", tests),
    ...(manual ? ["", `By hand: ${manual}`] : []),
    ...(requirements.length ? ["", `Requirements in v1: ${some(requirements.map((row) => row.id || squash(row.text)), MOST)}`] : []),
    ...list("Still open:", reminders)
  ];
}

/** All tests are in one document, so the title names it once. */
function testLines(title: string, tests: TracedTest[]): string[] {
  return list(`${title} (${tests[0]?.file}):`, tests.map(({ id, text, expected }) => `${id}: ${squash(text)}${expected ? `${/[.!?]$/.test(text) ? "" : "."} Expected: ${squash(expected)}` : ""}`));
}

function list(title: string, items: string[]): string[] {
  if (!items.length) return [];
  const rest = items.length - MOST;
  return ["", title, ...items.slice(0, MOST).map((item) => `  - ${item}`), ...(rest > 0 ? [`  - and ${rest} more`] : [])];
}

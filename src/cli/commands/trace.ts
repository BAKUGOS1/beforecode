import { some } from "../../core/problems.js";
import { isReadableId, type Trace } from "../../core/trace.js";
import type { Command } from "../command.js";
import { OPTIONS, openProject } from "../shared.js";

const LONGEST_TEXT = 48;

export const trace: Command = {
  name: "trace",
  summary: "Show which tests and tasks name each requirement",
  usage: "beforecode trace [options]",
  maxPositionals: 0,
  options: { type: OPTIONS.type, docs: OPTIONS.docs },
  examples: ["beforecode trace", "beforecode trace --json"],
  async run(input) {
    const project = await openProject(input);
    const { trace } = project.audit();
    const data = { planFound: project.files.size > 0, ...trace };
    if (!project.files.size) return { text: [`No plan found in ${project.docsPath}. Run beforecode start to make one.`], data };
    const lines = trace.requirements.length ? requirementTable(trace) : ["No requirements to trace. They come from the table of requirements, which the project type puts into the Product Requirements or the Project Brief."];
    if (trace.unknownRefs.length) lines.push("", "Ids that do not exist:", ...trace.unknownRefs.map(({ id, from, file, line }) => `  - ${id}, named by ${from} in ${project.path(file)}, line ${line}`));
    if (trace.undecided.length) lines.push("", "Not decided yet:", ...trace.undecided.map(({ id, text }) => `  - ${`${id} ${text || "TBD"}`.trim()}`));
    const unreadable = trace.requirements.filter((item) => !isReadableId(item.id)).map((item) => item.id || item.text);
    const notes = [...untraced(trace.testsTraceable, "tests"), ...untraced(trace.tasksTraceable, "tasks")];
    if (unreadable.length) notes.push(`? next to ${some(unreadable)} means that the row has no id that can be found in other tables. Use ids such as FR-001 or F1.`);
    if (!trace.hasTaskTable) notes.push("No document has a table of tasks yet. Run beforecode next --task to see where the first task belongs.");
    if (trace.requirements.length && notes.length) lines.push("", ...notes);
    return { text: lines, data };
  }
};

function requirementTable({ requirements, testsTraceable, tasksTraceable }: Trace): string[] {
  const ids = (names: string[], isTraceable: boolean) => some(names) || (isTraceable ? "none" : "?");
  return table([
    ["Requirement", "Priority", "Tests", "Tasks"],
    ...requirements.map(({ id, text, priority, tests, tasks }) => [shorten(`${id} ${text}`.trim()), priority || "-", ids(tests, testsTraceable && isReadableId(id)), ids(tasks, tasksTraceable && isReadableId(id))])
  ]);
}

function shorten(text: string): string {
  const letters = [...text];
  return letters.length > LONGEST_TEXT ? `${letters.slice(0, LONGEST_TEXT - 3).join("").trimEnd()}...` : text;
}

function table(rows: string[][]): string[] {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd());
}

/** An older table has no place for the link, so its gaps are not the person's mistake. */
function untraced(isTraceable: boolean, kind: string): string[] {
  return isTraceable ? [] : [`? means that the ${kind} cannot be traced: every table of ${kind} needs ${kind === "tests" ? "TC ids and a Requirement column" : "the columns ID, Task and Requirement"}.`];
}

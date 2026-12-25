import { BeforeCodeError } from "../../errors.js";
import { squash } from "../../core/text.js";
import type { NextStep } from "../../core/next.js";
import { flag, type Command } from "../command.js";
import { OPTIONS, driftLines, openProject, typedName, writeData, writeReport } from "../shared.js";

export const done: Command = {
  name: "done",
  summary: "Mark tasks done in the task table",
  usage: "beforecode done <task-id> [more ids] [options]",
  maxPositionals: 200,
  options: { docs: OPTIONS.docs, "dry-run": OPTIONS["dry-run"] },
  examples: ["beforecode done BP-001", "beforecode done bp-1 bp-2"],
  async run(input) {
    if (!input.positionals.length) throw new BeforeCodeError("USAGE", "Which task is done?", "Example: beforecode done BP-001");
    const project = await openProject(input);
    // "BP-001, BP-002" is a list too.
    const ids = input.positionals.flatMap((typed) => typed.split(",")).map((id) => id.trim()).filter(Boolean);
    const result = await typedName(() => project.done(ids, { dryRun: flag(input.values, "dry-run") }));
    const { tasks, replaced, next, dryRun } = result;
    const text = [
      ...tasks.map((task) => `${dryRun ? "Would mark" : "Marked"} ${task.id} done: ${squash(task.text)}`),
      ...replaced.map(({ id, status }) => `The status of ${id} was: "${squash(status)}"`),
      ...writeReport(result),
      "",
      nextLine(next, project.audit().ready ? "beforecode next" : "beforecode next --task")
    ];
    const outdated = dryRun ? [] : driftLines(await project.previewSync());
    return { text: [...text, ...outdated], data: { ...writeData(result), done: tasks.map((task) => task.id), replaced, next } };
  }
};

/** Before the plan is ready, next alone would talk about the plan and not about this task. */
function nextLine({ kind, message }: NextStep, command: string): string {
  if (kind === "task") return `Next task: ${message}. Run ${command} to see its requirement and tests.`;
  if (kind === "verify") return `Every written task is marked done. Run ${command} to see what is left to check.`;
  return `Next: ${message}. Run ${command} to see how.`;
}

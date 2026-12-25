import { BeforeCodeError } from "../../errors.js";
import { flag, type Command } from "../command.js";
import { OPTIONS, openProject, typedName, writeData, writeReport } from "../shared.js";

export const add: Command = {
  name: "add",
  summary: "Add one document",
  usage: "beforecode add <template> [options]",
  maxPositionals: 1,
  options: { docs: OPTIONS.docs, name: OPTIONS.name, force: OPTIONS.force, "dry-run": OPTIONS["dry-run"] },
  examples: ["beforecode add decision-record"],
  async run(input) {
    const template = input.positionals[0];
    if (!template) throw new BeforeCodeError("USAGE", "Which document should be added?", "Example: beforecode add prd");
    const project = await openProject(input);
    await typedName(() => project.registry.template(template));
    const result = await project.add(template, { force: flag(input.values, "force"), dryRun: flag(input.values, "dry-run") });
    const lines = writeReport(result);
    return { text: lines.length ? lines : ["Nothing to do."], data: writeData(result) };
  }
};

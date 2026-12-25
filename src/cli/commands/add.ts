import { BeforeCodeError } from "../../errors.js";
import { flag, type Command } from "../command.js";
import { OPTIONS, openProject, typedName, writeData, writeReport } from "../shared.js";

export const add: Command = {
  name: "add",
  summary: "Add one document",
  usage: "beforecode add <template> [title] [options]",
  maxPositionals: 2,
  options: { docs: OPTIONS.docs, name: OPTIONS.name, force: OPTIONS.force, "dry-run": OPTIONS["dry-run"] },
  examples: ["beforecode add prd", 'beforecode add decision-record "Use Postgres"'],
  async run(input) {
    const [template, title] = input.positionals;
    if (!template) throw new BeforeCodeError("USAGE", "Which document should be added?", "Example: beforecode add prd");
    const project = await openProject(input);
    const { repeatable } = await typedName(() => project.registry.template(template));
    if (title !== undefined && !repeatable) {
      const names = [...project.registry.templates.values()].filter((item) => item.repeatable).map((item) => item.name);
      throw new BeforeCodeError("USAGE", `Unexpected text: ${title}`, `Only these documents can be added more than once: ${names.join(", ")}.`);
    }
    const result = await project.add(template, { title, force: flag(input.values, "force"), dryRun: flag(input.values, "dry-run") });
    const lines = writeReport(result);
    return { text: lines.length ? lines : ["Nothing to do."], data: writeData(result) };
  }
};

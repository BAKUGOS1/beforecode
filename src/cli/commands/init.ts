import { flag, type Command } from "../command.js";
import { OPTIONS, openProject, writeData, writeReport } from "../shared.js";

export const init: Command = {
  name: "init",
  summary: "Create the documents a project type needs, or only the missing ones",
  usage: "beforecode init [--type <type>] [options]",
  maxPositionals: 0,
  options: {
    type: OPTIONS.type,
    name: OPTIONS.name,
    docs: OPTIONS.docs,
    pack: OPTIONS.pack,
    here: OPTIONS.here,
    force: OPTIONS.force,
    "dry-run": OPTIONS["dry-run"]
  },
  examples: ['beforecode init --type saas --name "My App"', "beforecode init --type saas --dry-run"],
  plan: "new",
  async run(input) {
    const project = await openProject(input);
    const result = await project.init({ force: flag(input.values, "force"), dryRun: flag(input.values, "dry-run") });
    const lines = writeReport(result);
    return { text: lines.length ? lines : ["Nothing to do."], data: writeData(result) };
  }
};

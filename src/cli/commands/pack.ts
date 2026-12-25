import { BeforeCodeError } from "../../errors.js";
import { Registry, lintTemplates } from "../../core/pack.js";
import { plural } from "../../core/text.js";
import { createPack, loadDefaultPack, loadPack, resolvePack } from "../../workspace/packs.js";
import type { Command } from "../command.js";

export const pack: Command = {
  name: "pack",
  summary: "Create or check your own template pack",
  usage: "beforecode pack <new|check> <folder>",
  maxPositionals: 2,
  options: {},
  examples: ["beforecode pack new ./packs/health", "beforecode pack check ./packs/health"],
  plan: "none",
  async run({ positionals, io }) {
    const [action, folder] = positionals;
    if ((action !== "new" && action !== "check") || !folder) {
      throw new BeforeCodeError("USAGE", "Say what to do and with which folder.", "Example: beforecode pack new ./packs/health");
    }
    if (action === "new") {
      const { files, type } = await createPack(io.cwd, folder);
      const reference = `./${files[0]!.replace(/\/pack\.json$/, "")}`;
      return {
        text: [...files.map((file) => `Created ${file}`), "", `Edit it, then run beforecode pack check ${reference}`, `New plan: beforecode start --pack ${reference} --type ${type}`, `Existing plan: set Project Type to "${type}" in 00-project-context.md, then run beforecode init --pack ${reference}`],
        data: { created: files, type }
      };
    }

    const loaded = await loadPack(await resolvePack(io.cwd, folder), folder);
    const registry = new Registry([await loadDefaultPack(), loaded]);
    const problems = lintTemplates(loaded, registry.templates);
    if (problems.length) throw new BeforeCodeError("PACK_INVALID", `${folder} has problems:\n${problems.map((item) => `  - ${item}`).join("\n")}`);
    const sections = loaded.types.flatMap((type) => type.sections).length;
    const questions = loaded.types.flatMap((type) => type.questions).length;
    const parts = [
      plural(loaded.templates.length, "template"),
      plural(loaded.types.length, "project type"),
      ...(sections ? [plural(sections, "document with added sections", "documents with added sections")] : []),
      ...(questions ? [plural(questions, "question")] : [])
    ];
    return {
      text: [`${loaded.name} is valid: ${parts.join(", ")}.`],
      data: { name: loaded.name, templates: loaded.templates.map((item) => item.name), types: loaded.types.map((item) => item.name) }
    };
  }
};

import { BeforeCodeError } from "../../errors.js";
import type { Command } from "../command.js";
import { OPTIONS, openProject } from "../shared.js";

const MODES = ["all", "types", "templates", "packs"];

export const list: Command = {
  name: "list",
  summary: "Show project types, templates and packs",
  usage: "beforecode list [types|templates|packs]",
  maxPositionals: 1,
  options: { pack: { ...OPTIONS.pack, description: "Also show an extra template pack" } },
  examples: ["beforecode list types"],
  async run(input) {
    const mode = input.positionals[0] ?? "all";
    if (!MODES.includes(mode)) throw new BeforeCodeError("USAGE", `Unknown list: ${mode}`, "Use types, templates or packs.");
    const { registry } = await openProject(input);
    const shows = (name: string) => mode === "all" || mode === name;
    const text: string[] = [];
    const data: Record<string, unknown> = {};
    if (shows("types")) {
      const types = [...registry.types.values()];
      text.push("Project types:", ...types.map((type) => `- ${type.name}: ${type.label}${type.bestFor ? ` (${type.bestFor})` : ""}`), "");
      data.types = types.map((type) => ({ ...type, sections: type.sections.map(({ template, file }) => ({ template, file })) }));
    }
    if (shows("templates")) {
      const templates = [...registry.templates.values()].sort((a, b) => a.name.localeCompare(b.name));
      text.push("Templates:", ...templates.map((template) => `- ${template.name}: ${template.title}${template.repeatable ? " (one for each decision or topic)" : ""}`), "");
      data.templates = templates.map(({ content: _content, ...template }) => template);
    }
    if (shows("packs")) {
      text.push("Packs:", ...registry.packs.map((pack) => `- ${pack.name}${pack.description ? `: ${pack.description}` : ""}`), "");
      data.packs = registry.packs.map((pack) => ({ name: pack.name, description: pack.description }));
    }
    return { text: text.slice(0, -1), data };
  }
};

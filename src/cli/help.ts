import { VERSION } from "../workspace/package-info.js";
import type { Command, OptionSpec } from "./command.js";
import { COMMANDS } from "./commands/index.js";

export const GLOBAL_OPTIONS: Record<string, OptionSpec> = {
  json: { type: "boolean", description: "Print the result as JSON" },
  help: { type: "boolean", description: "Show help" },
  version: { type: "boolean", description: "Show the version" }
};

function table(rows: [string, string][]): string[] {
  const width = Math.max(...rows.map(([name]) => name.length));
  return rows.map(([name, description]) => `  ${name.padEnd(width)}  ${description}`);
}

function optionRows(options: Record<string, OptionSpec>): [string, string][] {
  return Object.entries(options).map(([name, spec]) => [`--${name}${spec.value ? ` ${spec.value}` : ""}`, spec.description]);
}

export function mainHelp(): string[] {
  return [
    `BeforeCode CLI ${VERSION}`,
    "Plan a software project before writing code.",
    "",
    "Usage:",
    "  beforecode <command> [options]",
    "",
    "Commands:",
    ...table(COMMANDS.map((command) => [command.name, command.summary])),
    "",
    "Options for every command:",
    ...table(optionRows(GLOBAL_OPTIONS)),
    "",
    "Run beforecode help <command> for its options and examples."
  ];
}

export function commandHelp(command: Command): string[] {
  return [
    command.summary,
    "",
    "Usage:",
    `  ${command.usage}`,
    "",
    "Options:",
    ...table(optionRows({ ...command.options, json: GLOBAL_OPTIONS.json!, help: GLOBAL_OPTIONS.help! })),
    "",
    "Examples:",
    ...command.examples.map((example) => `  ${example}`)
  ];
}

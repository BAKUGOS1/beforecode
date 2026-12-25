import { parseArgs, type ParseArgsConfig } from "node:util";
import { BeforeCodeError } from "../errors.js";
import { closest } from "../core/text.js";
import { VERSION } from "../workspace/package-info.js";
import { errorCode } from "../workspace/files.js";
import type { Command, CommandOutput, Io, OptionSpec, Values } from "./command.js";
import { COMMANDS } from "./commands/index.js";
import { GLOBAL_OPTIONS, commandHelp, mainHelp } from "./help.js";

/** Runs one command and returns the exit code: 0 done, 1 failed, 2 wrong usage. */
export async function main(argv: string[], io: Io): Promise<number> {
  const json = argv.includes("--json");
  try {
    const output = await dispatch(argv, io);
    print(io, json ? [JSON.stringify({ ok: (output.exitCode ?? 0) === 0, ...output.data }, null, 2)] : output.text);
    return output.exitCode ?? 0;
  } catch (error) {
    const known = error instanceof BeforeCodeError ? error : fromSystem(error);
    if (!known) throw error;
    if (json) {
      print(io, [JSON.stringify({ ok: false, error: { code: known.code, message: known.message, hint: known.hint ?? null } }, null, 2)]);
    } else {
      io.stderr.write(`BeforeCode error: ${known.message}\n${known.hint ? `${known.hint}\n` : ""}`);
    }
    return known.code === "USAGE" ? 2 : 1;
  }
}

async function dispatch(argv: string[], io: Io): Promise<CommandOutput> {
  const [first, ...rest] = argv;
  if (first === "version" || first === "--version") return { text: [`beforecode ${VERSION}`], data: { version: VERSION } };
  if (first === undefined || first === "help" || first === "--help" || first === "-h") {
    const topic = rest.find((item) => !item.startsWith("-"));
    if (topic) return helpFor(findCommand(topic));
    return { text: mainHelp(), data: { version: VERSION, commands: COMMANDS.map(({ name, summary, usage }) => ({ name, summary, usage })) } };
  }

  const command = findCommand(first);
  const { values, positionals } = parse(command, rest);
  if (values.help) return helpFor(command);
  return command.run({ positionals, values, io });
}

function helpFor(command: Command): CommandOutput {
  return { text: commandHelp(command), data: { name: command.name, summary: command.summary, usage: command.usage, options: command.options } };
}

function findCommand(name: string): Command {
  const command = COMMANDS.find((item) => item.name === name);
  if (command) return command;
  const guess = closest(name, COMMANDS.map((item) => item.name));
  throw new BeforeCodeError("USAGE", `Unknown command: ${name}`, guess ? `Did you mean "${guess}"?` : "Run beforecode help to see all commands.");
}

function parse(command: Command, args: string[]): { values: Values; positionals: string[] } {
  const specs: Record<string, OptionSpec> = { ...command.options, json: GLOBAL_OPTIONS.json!, help: GLOBAL_OPTIONS.help! };
  const options: NonNullable<ParseArgsConfig["options"]> = {};
  for (const [name, spec] of Object.entries(specs)) options[name] = { type: spec.type, multiple: spec.multiple ?? false };
  options.help = { ...options.help!, short: "h" };

  let parsed;
  try {
    parsed = parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unknown = /Unknown option '(--?[^']+)'/.exec(message)?.[1];
    if (unknown) {
      const guess = closest(unknown.replace(/^-+/, ""), Object.keys(specs));
      throw new BeforeCodeError("USAGE", `Unknown option for ${command.name}: ${unknown}`, guess ? `Did you mean --${guess}?` : `Run beforecode help ${command.name} to see its options.`);
    }
    throw new BeforeCodeError("USAGE", message.split("\n")[0]!, `Run beforecode help ${command.name} to see its options.`);
  }
  if (parsed.positionals.length > command.maxPositionals) {
    const extra = parsed.positionals.slice(command.maxPositionals).join(" ");
    throw new BeforeCodeError("USAGE", `Unexpected text: ${extra}`, "Put quotes around values that contain spaces.");
  }
  for (const [name, value] of Object.entries(parsed.values)) {
    if (value === "" || (Array.isArray(value) && value.includes(""))) throw new BeforeCodeError("USAGE", `--${name} needs a value.`);
  }
  return { values: parsed.values as Values, positionals: parsed.positionals };
}

/** Turns common file system failures into one readable line. */
function fromSystem(error: unknown): BeforeCodeError | null {
  const code = errorCode(error);
  if (!code || !/^E[A-Z]+$/.test(code) || !(error instanceof Error)) return null;
  const path = "path" in error ? String(error.path) : "a file";
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") return new BeforeCodeError(code, `No permission to use ${path}.`);
  if (code === "EBUSY") return new BeforeCodeError(code, `${path} is in use by another program.`);
  if (code === "ENOSPC") return new BeforeCodeError(code, "The disk is full.");
  return new BeforeCodeError(code, error.message);
}

function print(io: Io, lines: string[]): void {
  io.stdout.write(`${lines.join("\n")}\n`);
}

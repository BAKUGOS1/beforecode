import type { Readable, Writable } from "node:stream";

export interface Io {
  cwd: string;
  stdin: Readable & { isTTY?: boolean };
  stdout: Writable & { isTTY?: boolean };
  stderr: Writable;
}

export interface OptionSpec {
  type: "string" | "boolean";
  /** Placeholder shown in the help, such as "<file>". */
  value?: string;
  multiple?: boolean;
  description: string;
}

export type Values = Record<string, string | boolean | string[] | undefined>;

export interface CommandInput {
  positionals: string[];
  values: Values;
  io: Io;
  /** The project folder. It can be above the folder where the command was typed. */
  root: string;
}

export interface CommandOutput {
  /** Lines for people. */
  text: string[];
  /** The same facts for programs, printed with --json. */
  data: Record<string, unknown>;
  exitCode?: number;
}

export interface Command {
  name: string;
  summary: string;
  usage: string;
  maxPositionals: number;
  options: Record<string, OptionSpec>;
  examples: string[];
  /** "new" makes a plan in this folder and "none" needs no plan. All others use the nearest plan, here or above. */
  plan?: "new" | "none";
  /** Options that describe a new plan. With one of them, the command never uses the plan above. */
  newPlanOptions?: string[];
  run(input: CommandInput): Promise<CommandOutput>;
}

export function text(values: Values, key: string): string | undefined {
  const value = values[key];
  return typeof value === "string" ? value : undefined;
}

export function flag(values: Values, key: string): boolean {
  return values[key] === true;
}

export function many(values: Values, key: string): string[] {
  const value = values[key];
  return Array.isArray(value) ? value : [];
}

import { createInterface } from "node:readline/promises";
import { BeforeCodeError } from "../errors.js";
import { parseList, type ProjectContext } from "../core/context.js";
import type { Io } from "./command.js";

export async function askForContext(io: Io, defaults: ProjectContext): Promise<ProjectContext> {
  const terminal = createInterface({ input: io.stdin, output: io.stdout });
  // Without this, Ctrl+D would end the program without a word.
  const closed = new Promise<never>((_, reject) => {
    terminal.once("close", () => reject(new BeforeCodeError("CANCELLED", "Stopped. Nothing was written.")));
  });
  closed.catch(() => undefined);
  const ask = async (label: string, fallback = "") => {
    const answer = await Promise.race([terminal.question(`${label}${fallback ? ` [${fallback}]` : ""}: `), closed]);
    return answer.trim() || fallback;
  };

  try {
    io.stdout.write("Tell BeforeCode about the project. Press Enter to skip anything you do not know yet.\n\n");
    return {
      ...defaults,
      projectName: await ask("Project name", defaults.projectName),
      idea: await ask("What are you building?"),
      users: parseList(await ask("Who is it for? (separate with commas)")),
      problem: await ask("What problem does it solve?"),
      projectType: await ask("Project type (Enter to guess it from the idea)"),
      features: parseList(await ask("Must-have features (separate with commas)")),
      outOfScope: parseList(await ask("Not in the first version (separate with commas)")),
      tech: parseList(await ask("Tech preferences (separate with commas)")),
      aiMode: await ask("Will an AI coding agent build this?"),
      deadline: await ask("Deadline or launch target")
    };
  } finally {
    terminal.close();
  }
}

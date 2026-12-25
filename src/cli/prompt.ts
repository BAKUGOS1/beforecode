import { createInterface } from "node:readline/promises";
import { BeforeCodeError } from "../errors.js";
import { parseList, type ProjectContext } from "../core/context.js";
import type { Registry } from "../core/pack.js";
import { isUnknown, startsUndecided } from "../core/placeholder.js";
import type { Io } from "./command.js";

export async function askForContext(io: Io, registry: Registry, defaults: ProjectContext): Promise<ProjectContext> {
  const terminal = createInterface({ input: io.stdin, output: io.stdout });
  // Without this, Ctrl+D would end the program without a word.
  const closed = new Promise<never>((_, reject) => {
    terminal.once("close", () => reject(new BeforeCodeError("CANCELLED", "Stopped. Nothing was written.")));
  });
  closed.catch(() => undefined);
  /** `guess` says what happens without an answer, for a question that BeforeCode can answer itself. */
  const ask = async (label: string, fallback = "", guess = "") => {
    const answer = await Promise.race([terminal.question(`${label}${fallback ? ` [${fallback}]` : ""}: `), closed]);
    // There is no place for a note about something that is guessed.
    const isOpen = guess ? startsUndecided(answer) : isUnknown(answer);
    if (answer.trim() && startsUndecided(answer)) {
      const reading = fallback ? `this stays "${fallback}"` : guess || "this stays open";
      io.stdout.write(isOpen ? `Understood as "not decided yet", so ${reading}.\n` : "Saved as a note. It still counts as not decided.\n");
    }
    // "Not sure" is the same as pressing Enter.
    return isOpen ? fallback : answer.trim();
  };

  const askType = async () => {
    io.stdout.write(`Project types: ${[...registry.types.keys()].join(", ")}\n`);
    for (;;) {
      const answer = await ask(`Project type${defaults.projectType ? "" : " (Enter to guess it from the idea)"}`, defaults.projectType, "BeforeCode will guess it from the idea");
      const type = answer && registry.findType(answer)?.name;
      if (type !== undefined) return type;
      io.stdout.write(`"${answer}" is not in the list. Choose one of the names above, or press Enter.\n`);
    }
  };

  try {
    io.stdout.write("Tell BeforeCode about the project. Press Enter to skip anything you do not know yet.\n\n");
    return {
      ...defaults,
      projectName: await ask("Project name", defaults.projectName),
      idea: await ask("What are you building?"),
      users: parseList(await ask("Who is it for? (separate with commas)")),
      problem: await ask("What problem does it solve?"),
      goals: parseList(await ask("What should it achieve? (goals, separate with commas)")),
      projectType: await askType(),
      features: parseList(await ask("Must-have features (separate with commas)")),
      outOfScope: parseList(await ask("Not in the first version (separate with commas)")),
      tech: parseList(await ask("Tech preferences (separate with commas)")),
      aiMode: await ask("How should AI agents work on this? (for example: ask before each commit)"),
      deadline: await ask("Deadline or launch target")
    };
  } finally {
    terminal.close();
  }
}

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BeforeCodeError } from "../../errors.js";
import { emptyContext, mergeContext, parseIdeaDocument, parseList, type ProjectContext } from "../../core/context.js";
import { errorCode } from "../../workspace/files.js";
import { text, type Command, type CommandInput, type Io, type Values } from "../command.js";
import { askForContext } from "../prompt.js";
import { OPTIONS, openProject, writeData, writeReport } from "../shared.js";

const CONTEXT_FLAGS = ["idea", "problem", "users", "features", "out", "tech", "ai", "deadline"];

export const start: Command = {
  name: "start",
  summary: "Capture the project context, then create the documents",
  usage: "beforecode start [--from <file> | --idea <text>] [options]",
  maxPositionals: 0,
  options: {
    from: { type: "string", value: "<file>", description: "Read the idea from a Markdown file" },
    idea: { type: "string", value: "<text>", description: "The idea in one or two sentences" },
    problem: { type: "string", value: "<text>", description: "The problem it solves" },
    users: { type: "string", value: "<list>", description: "Target users, separated by commas" },
    features: { type: "string", value: "<list>", description: "Features of the first version, separated by commas" },
    out: { type: "string", value: "<list>", description: "What is out of scope, separated by commas" },
    tech: { type: "string", value: "<list>", description: "Tech preferences, separated by commas" },
    ai: { type: "string", value: "<text>", description: "How AI coding agents will be used" },
    deadline: { type: "string", value: "<text>", description: "Deadline or launch target" },
    name: OPTIONS.name,
    type: OPTIONS.type,
    docs: OPTIONS.docs,
    pack: OPTIONS.pack,
    force: OPTIONS.force,
    "dry-run": OPTIONS["dry-run"]
  },
  examples: ["beforecode start", "beforecode start --from idea.md", 'beforecode start --idea "CRM for small teams" --type crm'],

  async run(input) {
    const { values, io } = input;
    const project = await openProject(input);
    const write = { force: values.force === true, dryRun: values["dry-run"] === true };
    // Stop before asking ten questions when the answers could not be saved.
    if (project.hasContext && !write.force) await project.start(emptyContext(), write);

    const given = await readContext(input);
    const context = given ?? (await prompt(io, mergeContext(emptyContext(), { projectName: text(values, "name") ?? project.config.projectName ?? "" }), values));
    const result = await project.start(context, write);

    const lines = [`Project: ${result.context.projectName}`, `Type: ${project.registry.type(result.context.projectType).label}${guessNote(result.detection)}`, "", ...writeReport(result)];
    if (!result.dryRun) {
      lines.push(
        "",
        "Next steps:",
        `1. Fill the gaps in ${project.docsPath}/00-project-context.md, then run beforecode sync`,
        `2. Answer ${project.docsPath}/01-open-questions.md`,
        "3. Run beforecode doctor to see what is left",
        "4. Run beforecode handoff before an AI agent starts coding"
      );
    }
    return { text: lines, data: { ...writeData(result), context: result.context, detection: result.detection } };
  }
};

function guessNote(detection: { matched: string[] } | null): string {
  if (!detection) return "";
  return detection.matched.length
    ? ` (guessed from "${detection.matched.join('", "')}", use --type to change it)`
    : " (no type matched, use --type to change it)";
}

async function readContext({ values, io }: CommandInput): Promise<ProjectContext | null> {
  const fromFlags: Partial<ProjectContext> = {
    projectName: text(values, "name") ?? "",
    projectType: text(values, "type") ?? "",
    idea: text(values, "idea")?.trim() ?? "",
    problem: text(values, "problem")?.trim() ?? "",
    users: parseList(text(values, "users") ?? ""),
    features: parseList(text(values, "features") ?? ""),
    outOfScope: parseList(text(values, "out") ?? ""),
    tech: parseList(text(values, "tech") ?? ""),
    aiMode: text(values, "ai")?.trim() ?? "",
    deadline: text(values, "deadline")?.trim() ?? ""
  };
  const file = text(values, "from");
  if (file !== undefined) return mergeContext(parseIdeaDocument(await readIdea(io, file)), fromFlags);
  return CONTEXT_FLAGS.some((key) => values[key] !== undefined) ? mergeContext(emptyContext(), fromFlags) : null;
}

async function readIdea(io: Io, file: string): Promise<string> {
  let content: string;
  try {
    content = await readFile(resolve(io.cwd, file), "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") throw new BeforeCodeError("FILE_NOT_FOUND", `The idea file does not exist: ${file}`);
    if (errorCode(error) === "EISDIR") throw new BeforeCodeError("NOT_A_FILE", `--from needs a file, but ${file} is a folder.`);
    throw error;
  }
  if (!content.trim()) throw new BeforeCodeError("EMPTY_IDEA", `The idea file is empty: ${file}`);
  return content;
}

async function prompt(io: Io, defaults: ProjectContext, values: Values): Promise<ProjectContext> {
  if (!io.stdin.isTTY || values.json === true) {
    throw new BeforeCodeError("NOT_INTERACTIVE", "beforecode start asks questions, which needs an interactive terminal.", "Use --from idea.md or --idea \"...\" instead.");
  }
  return askForContext(io, defaults);
}

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BeforeCodeError } from "../../errors.js";
import { CONTEXT_FILE, contextGaps, emptyContext, mergeContext, parseIdeaDetails, parseList, renderFields, type ParsedIdea, type ProjectContext } from "../../core/context.js";
import { headingKey } from "../../core/markdown.js";
import type { Registry } from "../../core/pack.js";
import { QUESTIONS_FILE, type Answers } from "../../core/questions.js";
import { closest } from "../../core/text.js";
import { assertReadable, decodeText, errorCode } from "../../workspace/files.js";
import { text, type Command, type CommandInput, type Io, type Values } from "../command.js";
import { askForContext } from "../prompt.js";
import { OPTIONS, openProject, writeData, writeReport } from "../shared.js";

const CONTEXT_FLAGS = ["idea", "problem", "users", "goals", "features", "out", "tech", "ai", "deadline"];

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
    goals: { type: "string", value: "<list>", description: "What the project should achieve, separated by commas" },
    features: { type: "string", value: "<list>", description: "Features of the first version, separated by commas" },
    out: { type: "string", value: "<list>", description: "What is out of scope, separated by commas" },
    tech: { type: "string", value: "<list>", description: "Tech preferences, separated by commas" },
    ai: { type: "string", value: "<text>", description: "How AI coding agents will be used" },
    deadline: { type: "string", value: "<text>", description: "Deadline or launch target" },
    name: OPTIONS.name,
    type: OPTIONS.type,
    docs: OPTIONS.docs,
    pack: OPTIONS.pack,
    here: OPTIONS.here,
    force: OPTIONS.force,
    "dry-run": OPTIONS["dry-run"]
  },
  examples: ["beforecode start", "beforecode start --from idea.md", 'beforecode start --idea "CRM for small teams" --type crm'],
  plan: "new",

  async run(input) {
    const { values, io } = input;
    let project = await openProject(input);
    const write = { force: values.force === true, dryRun: values["dry-run"] === true };
    // Stop before asking all the questions when the answers could not be saved.
    await project.start(emptyContext(), { ...write, dryRun: true });

    const given = await readContext(input, project.registry);
    const answers = given ? null : await prompt(io, project.registry, mergeContext(emptyContext(), { projectName: text(values, "name") ?? project.config.projectName ?? "", projectType: text(values, "type") ?? project.savedType ?? "" }), values);
    let result;
    try {
      // The questions take minutes, and files can change in that time, so they are read again.
      if (answers) project = await openProject(input);
      result = await project.start(answers ?? given!.context, { ...write, answers: given?.answers, answerSections: given?.answerSections });
    } catch (error) {
      if (answers) io.stdout.write(`\nYour answers could not be saved. Copy them into a file such as idea.md, and add --from idea.md to the command next time:\n\n${renderFields(answers)}\n\n`);
      throw error;
    }

    const reading = given?.idea ? { ...given.idea, missing: contextGaps(result.context) } : null;
    const lines = [`Project: ${result.context.projectName}`, `Type: ${project.registry.type(result.context.projectType).label}${typeNote(result.detection, given !== null && !given.context.projectType, result.dryRun, project.path(CONTEXT_FILE))}`, "", ...readingReport(reading, text(values, "idea") === undefined), ...writeReport(result)];
    if (!result.dryRun) {
      lines.push(
        "",
        "Next steps:",
        `1. ${contextGaps(result.context).length ? "Fill the gaps in" : "Check"} ${project.path(CONTEXT_FILE)}, then run beforecode sync`,
        `2. Answer ${project.path(QUESTIONS_FILE)}`,
        "3. Run beforecode next to go on one step at a time, or beforecode doctor to see all that is left",
        "4. Run beforecode handoff before an AI agent starts coding"
      );
    }
    return { text: lines, data: { ...writeData(result), context: result.context, detection: result.detection, reading } };
  }
};

/** Says where the type comes from when nobody has named it just now. */
function typeNote(detection: { matched: string[] } | null, isMissing: boolean, dryRun: boolean, contextFile: string): string {
  if (!detection && !isMissing) return "";
  const reason = !detection ? "kept from the plan that is here" : detection.matched.length ? `guessed from "${detection.matched.join('", "')}"` : "no type matched";
  // Once the files exist, the type in the context file wins over --type.
  return ` (${reason}${dryRun ? ", use --type to change it" : `. To change it, edit Project Type in ${contextFile}, then run beforecode init`})`;
}

type Reading = Pick<ParsedIdea, "understood" | "notUsed">;

/** Says what was read from the idea file, so a heading that was not recognised is noticed at once. */
function readingReport(reading: (Reading & { missing: string[] }) | null, keepsIdea: boolean): string[] {
  if (!reading) return [];
  const { understood, notUsed, missing } = reading;
  const fields = understood.map(({ field, heading }) => (headingKey(field) === headingKey(heading) ? field : `${field} (from "${heading}")`));
  return [
    `Understood: ${fields.join(", ") || "only the idea. Headings such as Problem, Users and Features fill the other fields."}`,
    ...(notUsed.length ? [`${keepsIdea ? "Kept in the idea" : "Not used"}: "${[...new Set(notUsed.map(({ section }) => section))].join('", "')}"`] : []),
    `Still missing: ${missing.join(", ") || "nothing essential"}`,
    ""
  ];
}

async function readContext({ values, io }: CommandInput, registry: Registry): Promise<{ context: ProjectContext; idea: Reading | null; answers?: Answers; answerSections?: Answers } | null> {
  const fromFlags: Partial<ProjectContext> = {
    projectName: text(values, "name") ?? "",
    projectType: text(values, "type") ?? "",
    idea: text(values, "idea")?.trim() ?? "",
    problem: text(values, "problem")?.trim() ?? "",
    users: parseList(text(values, "users") ?? ""),
    goals: parseList(text(values, "goals") ?? ""),
    features: parseList(text(values, "features") ?? ""),
    outOfScope: parseList(text(values, "out") ?? ""),
    tech: parseList(text(values, "tech") ?? ""),
    aiMode: text(values, "ai")?.trim() ?? "",
    deadline: text(values, "deadline")?.trim() ?? ""
  };
  const file = text(values, "from");
  if (file !== undefined) {
    const parsed = parseIdeaDetails(await readIdea(io, file));
    const context = mergeContext(parsed.context, fromFlags);
    const idea: Reading = { understood: parsed.understood, notUsed: parsed.notUsed };
    const { projectType } = context;
    // "Type: a web app for clinics" is a description, not one of our names. A typing mistake is still reported.
    if (projectType && !fromFlags.projectType && !registry.findType(projectType) && !closest(projectType, registry.types.keys())) {
      context.idea = `${context.idea}\n\n## Project Type\n\n${projectType}`.trim();
      context.projectType = "";
      const isType = ({ field }: Reading["understood"][number]) => field === "Project Type";
      idea.notUsed.push(...idea.understood.filter(isType).map(({ heading }) => ({ section: heading, text: projectType })));
      idea.understood = idea.understood.filter((item) => !isType(item));
    }
    return { context, idea, answers: parsed.answers, answerSections: parsed.answerSections };
  }
  return CONTEXT_FLAGS.some((key) => values[key] !== undefined) ? { context: mergeContext(emptyContext(), fromFlags), idea: null } : null;
}

async function readIdea(io: Io, file: string): Promise<string> {
  let content: string;
  try {
    content = decodeText(await readFile(resolve(io.cwd, file)));
  } catch (error) {
    if (errorCode(error) === "ENOENT") throw new BeforeCodeError("FILE_NOT_FOUND", `The idea file does not exist: ${file}`);
    if (errorCode(error) === "EISDIR") throw new BeforeCodeError("NOT_A_FILE", `--from needs a file, but ${file} is a folder.`);
    throw error;
  }
  assertReadable(content, file);
  if (!content.trim()) throw new BeforeCodeError("EMPTY_IDEA", `The idea file is empty: ${file}`);
  return content;
}

async function prompt(io: Io, registry: Registry, defaults: ProjectContext, values: Values): Promise<ProjectContext> {
  if (!io.stdin.isTTY || values.json === true) {
    throw new BeforeCodeError("NOT_INTERACTIVE", "beforecode start asks questions, which needs an interactive terminal.", "Use --from idea.md or --idea \"...\" instead.");
  }
  return askForContext(io, registry, defaults);
}

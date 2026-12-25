import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { BeforeCodeError } from "../errors.js";
import { auditProject, findDocument, type ProjectAudit } from "../core/audit.js";
import { appendText, blockState, findBlocks, renderBlock, replaceBlocks } from "../core/blocks.js";
import {
  CONTEXT_FILE,
  DEFAULT_NAME,
  emptyContext,
  mergeContext,
  parseContextDetails,
  parseContextDocument,
  renderContextDocument,
  type NotUsed,
  type ProjectContext
} from "../core/context.js";
import { detectType, type Detection } from "../core/detect.js";
import { renderAgents, renderHandoff, type HandoffInput } from "../core/handoff.js";
import { parseOutline } from "../core/markdown.js";
import type { Registry } from "../core/pack.js";
import { QUESTIONS_FILE, moveAnswers, renderQuestionsDocument, settleQuestions } from "../core/questions.js";
import { missingBlocks, renderTemplate, syncDocument } from "../core/template.js";
import { isHandoffFile } from "../core/trace.js";
import { isDecided } from "../core/placeholder.js";
import { configChange, loadConfig, type Config } from "./config.js";
import {
  CONFIG_FILE,
  applyChanges,
  assertReadable,
  chosenFolder,
  fileChanged,
  isSameFolder,
  prepareChanges,
  readMarkdownFolder,
  readOptional,
  type FileChange
} from "./files.js";
import { loadRegistry } from "./packs.js";

const AGENTS_FILE = "AGENTS.md";
const HANDOFF_FILE = "ai-handoff.md";
const RESERVED = [CONTEXT_FILE, QUESTIONS_FILE, HANDOFF_FILE];
/** Claude Code reads these and skips AGENTS.md, unless one of them imports it. */
const CLAUDE_FILES = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];

export interface ProjectOptions {
  cwd: string;
  type?: string | undefined;
  docs?: string | undefined;
  name?: string | undefined;
  packs?: string[] | undefined;
}

export interface WriteOptions {
  force?: boolean | undefined;
  dryRun?: boolean | undefined;
}

export interface WriteResult {
  dryRun: boolean;
  changes: FileChange[];
  skipped: string[];
  backup: string | null;
  /** Set when the settings now name another documentation folder. */
  docsMoved: { from: string; to: string } | null;
}

/** One planning workspace on disk. Every command works through this class. */
export class Project {
  readonly cwd: string;
  config: Config;
  readonly registry: Registry;
  readonly docsPath: string;
  /** Documentation files by name. They stay current after every write. */
  readonly files = new Map<string, string>();
  /** Markdown files in the folders right below, such as adr/0001-postgres.md. BeforeCode never writes them. */
  private readonly below: Map<string, string>;
  /** Names on disk that differ only in capital letters from the name BeforeCode uses. */
  private readonly realNames = new Map<string, string>();
  /** The text of each file when it was last read or written, by path. A write checks it again. */
  private readonly onDisk = new Map<string, string>();
  private rawConfig: string | null;
  /** The documentation folder in the settings file, whatever --docs says. */
  private savedDocs: string;
  private readonly requestedType: string | undefined;
  private readonly requestedName: string | undefined;
  private readonly requestedPacks: string[];

  private constructor(options: ProjectOptions, config: Config, raw: string | null, registry: Registry, savedDocs: string, files: Map<string, string>, below: Map<string, string>) {
    this.cwd = options.cwd;
    this.config = config;
    this.rawConfig = raw;
    this.registry = registry;
    this.docsPath = config.docsPath;
    this.savedDocs = savedDocs;
    this.below = below;
    for (const [name, content] of files) {
      const reserved = RESERVED.find((item) => item === name.toLowerCase());
      if (reserved && reserved !== name && !files.has(reserved)) this.realNames.set(reserved, name);
      this.files.set(this.realNames.get(reserved ?? "") === name ? reserved! : name, content);
      this.onDisk.set(`${this.docsPath}/${name}`, content);
    }
    this.requestedType = options.type === undefined ? undefined : registry.type(options.type).name;
    this.requestedName = options.name;
    this.requestedPacks = options.packs ?? [];
  }

  static async open(options: ProjectOptions): Promise<Project> {
    const { config, raw } = await loadConfig(options.cwd);
    const packs = [...new Set([...config.packs, ...(options.packs ?? [])])];
    const registry = await loadRegistry(options.cwd, packs);
    let docsPath = options.docs === undefined ? config.docsPath : chosenFolder(options.cwd, options.docs, "--docs");
    if (raw !== null && (await isSameFolder(join(options.cwd, docsPath), join(options.cwd, config.docsPath)))) docsPath = config.docsPath;
    const folder = join(options.cwd, docsPath);
    const [files, below] = [await readMarkdownFolder(folder), await readFoldersBelow(folder)];
    return new Project(options, { ...config, packs, docsPath }, raw, registry, config.docsPath, files, below);
  }

  get hasConfig(): boolean {
    return this.rawConfig !== null;
  }

  get hasContext(): boolean {
    return this.files.has(CONTEXT_FILE);
  }

  /** @internal Set when --docs names another folder than the settings do. */
  get docsMoved(): WriteResult["docsMoved"] {
    return this.hasConfig && this.savedDocs !== this.docsPath ? { from: this.savedDocs, to: this.docsPath } : null;
  }

  /** --type first, then the context file, then the settings. */
  get type(): string {
    if (this.requestedType) return this.requestedType;
    const type = this.registry.findType(this.context().projectType);
    return type?.name ?? this.registry.type(this.config.projectType ?? "small").name;
  }

  /** The type this project is saved with, whatever --type says. */
  get savedType(): string | null {
    const saved = this.files.get(CONTEXT_FILE);
    const type = saved === undefined ? undefined : this.registry.findType(parseContextDocument(saved).projectType);
    return type?.name ?? this.config.projectType;
  }

  /** The type in the context file when no installed pack knows it, otherwise null. */
  get unknownType(): string | null {
    const { projectType } = this.context();
    return this.hasContext && projectType && !this.registry.findType(projectType) ? projectType : null;
  }

  path(name: string): string {
    return `${this.docsPath}/${this.realNames.get(name) ?? name}`;
  }

  /** The saved context. Name and type fall back to the config. */
  context(saved = this.files.get(CONTEXT_FILE)): ProjectContext {
    const context = saved === undefined ? emptyContext() : parseContextDocument(saved);
    context.projectName ||= this.requestedName ?? this.config.projectName ?? DEFAULT_NAME;
    context.projectType ||= this.requestedType ?? this.config.projectType ?? "";
    context.projectType = this.registry.findType(context.projectType)?.name ?? context.projectType;
    return context;
  }

  audit(): ProjectAudit {
    return this.auditFiles(this.type, this.files, this.context());
  }

  private auditFiles(type: string, files: Map<string, string>, context: ProjectContext): ProjectAudit {
    return auditProject({ registry: this.registry, type, files, questionsFile: QUESTIONS_FILE, context: files.has(CONTEXT_FILE) ? context : null, extraGaps: this.unknownType ? ["Project Type"] : [], below: this.below, path: (name) => this.path(name) });
  }

  /** Captures the context first, then writes every document the project type needs. */
  async start(input: ProjectContext, { force, dryRun }: WriteOptions = {}): Promise<WriteResult & { context: ProjectContext; detection: Detection | null }> {
    if (this.hasContext && !force) {
      throw new BeforeCodeError(
        "CONTEXT_EXISTS",
        `This project already has a context: ${this.path(CONTEXT_FILE)}`,
        "Edit that file and run beforecode sync. To start again, use --force (the old files are backed up first)."
      );
    }
    if (!force) await this.assertSameDocs();
    const context = mergeContext(emptyContext(), input);
    context.projectName ||= this.requestedName ?? this.config.projectName ?? DEFAULT_NAME;
    const chosen = this.requestedType ?? context.projectType;
    const detection = chosen ? null : detectType([context.idea, context.problem, ...context.features].join("\n"), this.registry);
    context.projectType = this.registry.type(chosen || detection!.type).name;

    const plan = new Plan(this);
    plan.write(CONTEXT_FILE, renderContextDocument(context), force);
    plan.write(QUESTIONS_FILE, renderQuestionsDocument(context), force);
    this.planDocuments(plan, context, force);
    const result = await plan.save({ projectName: context.projectName, projectType: context.projectType }, dryRun);
    return { ...result, context, detection };
  }

  /** Adds the documents that are missing for a project type. */
  async init({ force, dryRun }: WriteOptions = {}): Promise<WriteResult> {
    this.assertReadable();
    await this.assertSameDocs();
    const context = this.context();
    if (this.hasContext) {
      for (const [flag, wanted, saved] of [["--type", this.requestedType, context.projectType], ["--name", this.requestedName, context.projectName]]) {
        if (wanted !== undefined && saved && wanted !== saved) {
          const packs = this.requestedPacks.map((pack) => ` --pack ${pack}`).join("");
          throw new BeforeCodeError(
            "CONTEXT_WINS",
            `${flag} ${wanted} does not match ${this.path(CONTEXT_FILE)}, which says "${saved}".`,
            `Change it to "${wanted}" in that file, then run beforecode init${packs}.`
          );
        }
      }
    } else {
      context.projectName = this.requestedName ?? context.projectName;
    }
    context.projectType = this.registry.type(this.requestedType ?? (context.projectType || "small")).name;
    const plan = new Plan(this);
    this.planDocuments(plan, context, force);
    return plan.save({ projectName: context.projectName, projectType: context.projectType }, dryRun);
  }

  async add(templateName: string, { force, dryRun }: WriteOptions = {}): Promise<WriteResult> {
    this.assertReadable();
    const template = this.registry.template(templateName);
    const plan = new Plan(this);
    plan.write(findDocument(template, this.files.keys()) ?? template.file, renderTemplate(template.content, this.namedContext()), force);
    return plan.save(null, dryRun);
  }

  /** Carries answers into the context file, and the context into the other documents. Another --docs folder counts for this run only. */
  async sync({ dryRun }: Pick<WriteOptions, "dryRun"> = {}): Promise<WriteResult & { report: SyncReport }> {
    if (!this.hasContext) {
      throw new BeforeCodeError("NO_CONTEXT", `There is no ${this.path(CONTEXT_FILE)} to sync from.`, "Run beforecode start first.");
    }
    this.assertReadable();
    const answers = moveAnswers(this.files.get(CONTEXT_FILE)!, this.files.get(QUESTIONS_FILE) ?? "");
    const context = this.namedContext(answers.content);
    const type = this.registry.type(context.projectType);
    const plan = new Plan(this);
    const report: SyncReport = { updated: [], kept: [], notes: [], moved: answers.fields, settled: [], reopened: [], missing: [], unmanaged: [], notUsed: parseContextDetails(answers.content).notUsed };
    if (answers.fields.length) plan.update(CONTEXT_FILE, answers.content);
    for (const text of answers.notes) report.notes.push({ file: this.path(QUESTIONS_FILE), text });

    for (const [name, content] of this.files) {
      if (name === CONTEXT_FILE || name === HANDOFF_FILE) continue;
      if (name === QUESTIONS_FILE) {
        const settled = settleQuestions(content, context, answers.lines);
        report.settled = settled.settled;
        report.reopened = settled.reopened;
        if (settled.content !== content) plan.update(name, settled.content);
        continue;
      }
      const result = syncDocument(content, context);
      if (result.updated.length) {
        plan.update(name, result.content);
        report.updated.push({ file: this.path(name), blocks: result.updated });
      }
      if (result.kept.length) report.kept.push({ file: this.path(name), blocks: result.kept });
      for (const note of result.notes) report.notes.push({ file: this.path(name), text: note });
    }

    const undecided = context.features.filter((feature) => !isDecided(feature));
    if (undecided.length) report.notes.push({ file: this.path(CONTEXT_FILE), text: `not decided yet, so not in the requirements: ${undecided.join("; ")}` });

    const audit = this.auditFiles(type.name, plan.files, context);
    report.missing = audit.missing;
    for (const doc of audit.documents) {
      const blocks = doc.file ? missingBlocks(this.registry.template(doc.template).content, plan.files.get(doc.file)!) : [];
      if (blocks.length) report.unmanaged.push({ file: this.path(doc.file!), blocks });
    }
    for (const target of await this.handoffTargets(context, audit)) {
      // AGENTS.md and the settings belong to the plan in the saved folder.
      if (target.current === null || (this.docsMoved && target.path === AGENTS_FILE)) continue;
      const block = findBlocks(target.current).find((item) => item.name === "handoff");
      const state = block ? blockState(block, target.body) : "current";
      if (state === "edited") report.kept.push({ file: target.path, blocks: ["handoff"] });
      if (state === "stale") {
        plan.change(target.path, replaceBlocks(target.current, new Map([[block!, renderBlock("handoff", target.body)]])), "update");
        report.updated.push({ file: target.path, blocks: ["handoff"] });
      }
    }

    const result = await plan.save(this.docsMoved ? null : { projectName: context.projectName, projectType: type.name }, dryRun);
    return { ...result, report };
  }

  /** Writes AGENTS.md and ai-handoff.md with the real facts of this project. */
  async handoff({ force, dryRun, merge }: WriteOptions & { merge?: boolean | undefined } = {}): Promise<WriteResult & { edited: string[] }> {
    this.assertReadable();
    const plan = new Plan(this);
    const edited: string[] = [];
    for (const target of await this.handoffTargets(this.namedContext(), this.audit())) {
      const block = renderBlock("handoff", target.body);
      const fresh = `# ${target.title}\n\n${block}\n`;
      const existing = target.current === null ? undefined : findBlocks(target.current).find((item) => item.name === "handoff");
      if (target.current === null) plan.change(target.path, fresh, "create");
      else if (force) plan.change(target.path, fresh, "replace");
      else if (existing && blockState(existing, target.body) !== "edited") {
        if (blockState(existing, target.body) === "stale") plan.change(target.path, replaceBlocks(target.current, new Map([[existing, block]])), "update");
      } else if (!existing && merge) plan.change(target.path, appendText(target.current, block), "update");
      else {
        plan.skipped.push(target.path);
        if (existing) edited.push(target.path);
      }
    }
    return { ...(await plan.save(null, dryRun)), edited };
  }

  /** "plan" when the file holds the project plan, "other" when it holds only other text. */
  async handoffState(): Promise<{ agents: HandoffState; handoff: HandoffState }> {
    const [agents, handoff] = (await this.handoffTargets(this.namedContext(), this.audit())).map(({ current }): HandoffState => {
      if (current === null) return "none";
      return findBlocks(current).some((block) => block.name === "handoff") ? "plan" : "other";
    });
    return { agents: agents!, handoff: handoff! };
  }

  /** A line to show when Claude Code will not see AGENTS.md in this project, otherwise null. */
  async claudeHint(): Promise<string | null> {
    const own = await Promise.all(CLAUDE_FILES.map((name) => readOptional(join(this.cwd, name)).catch(() => null)));
    const found = CLAUDE_FILES.filter((_, index) => own[index] !== null);
    // A link to AGENTS.md, or a copy of the plan, works as well as an import.
    const isLoaded = own.some((text) => text !== null && (/(?:^|\s)@(?:\.{1,2}\/)*AGENTS\.md\b/m.test(text) || findBlocks(text).some((block) => block.name === "handoff")));
    return found.length && !isLoaded ? `Claude Code may skip AGENTS.md here. Add a line with @${found[0] === CLAUDE_FILES[1] ? "../" : ""}AGENTS.md to ${found[0]}.` : null;
  }

  /** The Markdown files that no template claims, also in the folders right below, such as docs/adr. */
  private otherDocuments(audit: ProjectAudit): HandoffInput["otherDocuments"] {
    const claimed = new Set([...RESERVED, ...audit.documents.map((doc) => doc.file)]);
    return [...this.files, ...this.below]
      .filter(([file]) => !claimed.has(file) && !isHandoffFile(file) && !/(?:^|\/)readme\.md$/i.test(file))
      .map(([file, content]) => ({ file, title: parseOutline(content).title ?? "" }));
  }

  /** The context and the answers are copied into other files, so damaged text must stop here. */
  private assertReadable(): void {
    for (const name of [CONTEXT_FILE, QUESTIONS_FILE]) assertReadable(this.files.get(name) ?? "", this.path(name));
  }

  /**
   * The settings name one folder. Saving another one would hide the plan that is already there.
   * When the context is in the new folder only, the plan was moved by hand, and the settings follow.
   */
  private async assertSameDocs(): Promise<void> {
    if (!this.docsMoved) return;
    const old = [...(await readMarkdownFolder(join(this.cwd, this.savedDocs))).keys()];
    const hasContext = old.some((name) => name.toLowerCase() === CONTEXT_FILE);
    const hasDocument = [...this.registry.templates.values()].some((template) => findDocument(template, old));
    if (!hasContext && (this.hasContext || !hasDocument)) return;
    throw new BeforeCodeError(
      "DOCS_MOVED",
      `The plan of this project is in ${this.savedDocs}, not in ${this.docsPath}.`,
      `To use ${this.docsPath} from now on, set "docsPath" to "${this.docsPath}" in ${CONFIG_FILE}. Move the documents there first if you want to keep them.`
    );
  }

  private namedContext(saved?: string): ProjectContext {
    const context = this.context(saved);
    context.projectType ||= this.type;
    return context;
  }

  private async handoffTargets(context: ProjectContext, audit: ProjectAudit) {
    const input: HandoffInput = {
      context,
      audit,
      docsPath: this.docsPath,
      hasContext: this.hasContext,
      contextFile: this.realNames.get(CONTEXT_FILE) ?? CONTEXT_FILE,
      questionsFile: this.realNames.get(QUESTIONS_FILE) ?? QUESTIONS_FILE,
      handoffFile: this.realNames.get(HANDOFF_FILE) ?? HANDOFF_FILE,
      hasQuestions: this.files.has(QUESTIONS_FILE),
      otherDocuments: this.otherDocuments(audit)
    };
    const agents = await readOptional(join(this.cwd, AGENTS_FILE));
    if (agents !== null) this.onDisk.set(AGENTS_FILE, agents);
    return [
      { path: AGENTS_FILE, title: AGENTS_FILE, body: renderAgents(input), current: agents },
      { path: this.path(HANDOFF_FILE), title: "AI Handoff", body: renderHandoff(input), current: this.files.get(HANDOFF_FILE) ?? null }
    ];
  }

  private planDocuments(plan: Plan, context: ProjectContext, force: boolean | undefined): void {
    // 00 and 01 are the context and the questions, and 02 stays free for the person's own notes.
    const offset = plan.files.has(CONTEXT_FILE) ? 3 : 1;
    this.registry.type(context.projectType).documents.forEach((name, index) => {
      const template = this.registry.template(name);
      const file = findDocument(template, this.files.keys()) ?? `${String(index + offset).padStart(2, "0")}-${template.file}`;
      plan.write(file, renderTemplate(template.content, context), force);
    });
  }

  /** @internal Keeps this object in step with the disk, so it can be used again. */
  saved(files: Map<string, string>, changes: FileChange[], config: Pick<Config, "projectName" | "projectType"> | null): void {
    for (const [name, content] of files) this.files.set(name, content);
    for (const { path, content } of changes) {
      this.onDisk.set(path, content);
      if (path === CONFIG_FILE) this.rawConfig = content;
      if (path === this.path(HANDOFF_FILE)) this.files.set(HANDOFF_FILE, content);
    }
    if (!config) return;
    this.config = { ...this.config, ...config };
    this.savedDocs = this.docsPath;
  }

  /** @internal */
  textOnDisk(path: string): string | undefined {
    return this.onDisk.get(path);
  }

  /** @internal The other files are made from these two, so an edit of them must not go unnoticed. */
  async assertSourcesUnchanged(changes: FileChange[]): Promise<void> {
    for (const path of [CONTEXT_FILE, QUESTIONS_FILE].map((name) => this.path(name))) {
      // A file that is written itself gets the same check there.
      if (changes.some((change) => change.path === path)) continue;
      if ((await readOptional(join(this.cwd, path))) !== (this.onDisk.get(path) ?? null)) throw fileChanged(path);
    }
  }

  /** @internal */
  configChanges(saved: Pick<Config, "projectName" | "projectType">): FileChange[] {
    return configChange({ ...this.config, ...saved }, this.rawConfig);
  }
}

/** Reads the Markdown files one folder deeper. One that cannot be read must not stop a command. */
async function readFoldersBelow(folder: string): Promise<Map<string, string>> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const names = entries.filter((entry) => entry.isDirectory() && !/^(?:\.|node_modules$)/.test(entry.name)).map((entry) => entry.name).sort();
  const read = names.map(async (name) => [...(await readMarkdownFolder(join(folder, name)).catch(() => new Map<string, string>()))].map(([file, content]) => [`${name}/${file}`, content] as const));
  return new Map((await Promise.all(read)).flat());
}

export type HandoffState = "none" | "other" | "plan";

export interface SyncReport {
  updated: { file: string; blocks: string[] }[];
  /** Parts a person edited, so the new context value was not written there. */
  kept: { file: string; blocks: string[] }[];
  notes: { file: string; text: string }[];
  /** Fields of the context that received an answer from the questions file. */
  moved: string[];
  settled: string[];
  /** Questions that are open again, because their answer was removed from the context. */
  reopened: string[];
  missing: string[];
  /** Parts without markers, such as whole documents from v0.2. Sync cannot update them. */
  unmanaged: { file: string; blocks: string[] }[];
  /** Text in the context file that no field takes over. */
  notUsed: NotUsed[];
}

/** Collects changes in memory. Nothing touches the disk before save(). */
class Plan {
  readonly files: Map<string, string>;
  readonly changes: FileChange[] = [];
  readonly skipped: string[] = [];
  private readonly project: Project;

  constructor(project: Project) {
    this.project = project;
    this.files = new Map(project.files);
  }

  write(name: string, content: string, force: boolean | undefined): void {
    const path = this.project.path(name);
    const current = this.files.get(name);
    if (current !== undefined && !force) {
      this.skipped.push(path);
      return;
    }
    this.files.set(name, content);
    if (current === undefined) this.change(path, content, "create");
    else if (current !== content) this.change(path, content, "replace");
  }

  update(name: string, content: string): void {
    this.files.set(name, content);
    this.change(this.project.path(name), content, "update");
  }

  change(path: string, content: string, action: FileChange["action"]): void {
    this.changes.push({ path, content, action, expected: action === "create" ? undefined : this.project.textOnDisk(path) });
  }

  async save(config: Pick<Config, "projectName" | "projectType"> | null, dryRun = false): Promise<WriteResult> {
    const changes = [...this.changes, ...(config ? this.project.configChanges(config) : [])];
    const result = { dryRun, changes, skipped: this.skipped, backup: null, docsMoved: config && this.project.docsMoved };
    const verify = () => this.project.assertSourcesUnchanged(changes);
    await verify();
    if (dryRun) {
      await prepareChanges(this.project.cwd, changes);
      return result;
    }
    const { backup } = await applyChanges(this.project.cwd, changes, verify);
    this.project.saved(this.files, changes, config);
    return { ...result, backup };
  }
}

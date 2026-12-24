import { join } from "node:path";
import { BeforeCodeError } from "../errors.js";
import { auditProject, findDocument, type ProjectAudit } from "../core/audit.js";
import { findBlocks, isEdited, renderBlock, replaceBlocks } from "../core/blocks.js";
import {
  CONTEXT_FILE,
  DEFAULT_NAME,
  emptyContext,
  mergeContext,
  parseContextDocument,
  renderContextDocument,
  type ProjectContext
} from "../core/context.js";
import { detectType, type Detection } from "../core/detect.js";
import { renderAgents, renderHandoff } from "../core/handoff.js";
import type { Registry } from "../core/pack.js";
import { QUESTIONS_FILE, renderQuestionsDocument, settleQuestions } from "../core/questions.js";
import { renderTemplate, syncDocument, withEol } from "../core/template.js";
import { detectEol } from "../core/text.js";
import { configChange, loadConfig, type Config } from "./config.js";
import { applyChanges, insideProject, readMarkdownFolder, readOptional, type FileChange } from "./files.js";
import { loadRegistry } from "./packs.js";

const AGENTS_FILE = "AGENTS.md";
const HANDOFF_FILE = "ai-handoff.md";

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
}

/** One planning workspace on disk. Every command works through this class. */
export class Project {
  readonly cwd: string;
  readonly config: Config;
  readonly registry: Registry;
  readonly docsPath: string;
  /** Documentation files by name. */
  readonly files: Map<string, string>;
  private readonly rawConfig: string | null;
  private readonly requestedType: string | undefined;
  private readonly requestedName: string | undefined;

  private constructor(options: ProjectOptions, config: Config, raw: string | null, registry: Registry, docsPath: string, files: Map<string, string>) {
    this.cwd = options.cwd;
    this.config = config;
    this.rawConfig = raw;
    this.registry = registry;
    this.docsPath = docsPath;
    this.files = files;
    this.requestedType = options.type;
    this.requestedName = options.name;
  }

  static async open(options: ProjectOptions): Promise<Project> {
    const { config, raw } = await loadConfig(options.cwd);
    const packs = [...new Set([...config.packs, ...(options.packs ?? [])])];
    const registry = await loadRegistry(options.cwd, packs);
    if (options.type !== undefined) registry.type(options.type);
    const docsPath = options.docs === undefined ? config.docsPath : insideProject(options.cwd, options.docs, "--docs");
    const files = await readMarkdownFolder(join(options.cwd, docsPath));
    return new Project(options, { ...config, packs, docsPath }, raw, registry, docsPath, files);
  }

  get hasConfig(): boolean {
    return this.rawConfig !== null;
  }

  get hasContext(): boolean {
    return this.files.has(CONTEXT_FILE);
  }

  get type(): string {
    return this.requestedType ?? this.config.projectType ?? (this.context().projectType || "small");
  }

  /** The saved context. Name and type fall back to the config. */
  context(): ProjectContext {
    const saved = this.files.get(CONTEXT_FILE);
    const context = saved === undefined ? emptyContext() : parseContextDocument(saved);
    context.projectName ||= this.requestedName ?? this.config.projectName ?? DEFAULT_NAME;
    context.projectType ||= this.requestedType ?? this.config.projectType ?? "";
    return context;
  }

  audit(): ProjectAudit {
    return auditProject({ registry: this.registry, type: this.type, files: this.files, questionsFile: QUESTIONS_FILE });
  }

  /** Captures the context first, then writes every document the project type needs. */
  async start(input: ProjectContext, { force, dryRun }: WriteOptions = {}): Promise<WriteResult & { context: ProjectContext; detection: Detection | null }> {
    if (this.hasContext && !force) {
      throw new BeforeCodeError(
        "CONTEXT_EXISTS",
        `This project already has a context: ${this.docsPath}/${CONTEXT_FILE}`,
        "Edit that file and run beforecode sync. To start again, use --force (the old files are backed up first)."
      );
    }
    const context = mergeContext(emptyContext(), input);
    context.projectName ||= this.requestedName ?? this.config.projectName ?? DEFAULT_NAME;
    const chosen = this.requestedType ?? context.projectType.toLowerCase();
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
    const context = this.context();
    if (this.hasContext) {
      for (const [flag, wanted, saved] of [["--type", this.requestedType, context.projectType], ["--name", this.requestedName, context.projectName]]) {
        if (wanted !== undefined && saved && wanted !== saved) {
          throw new BeforeCodeError("CONTEXT_WINS", `${flag} ${wanted} does not match ${this.docsPath}/${CONTEXT_FILE}, which says "${saved}".`, "Change it in that file, then run beforecode sync.");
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
    const template = this.registry.template(templateName);
    const plan = new Plan(this);
    plan.write(findDocument(template, this.files.keys()) ?? template.file, renderTemplate(template.content, this.namedContext()), force);
    return plan.save(null, dryRun);
  }

  /** Carries edits of the context file into the other documents. */
  async sync({ dryRun }: WriteOptions = {}): Promise<WriteResult & { report: SyncReport }> {
    if (!this.hasContext) {
      throw new BeforeCodeError("NO_CONTEXT", `There is no ${this.docsPath}/${CONTEXT_FILE} to sync from.`, "Run beforecode start first.");
    }
    const context = this.namedContext();
    const type = this.registry.type(context.projectType.toLowerCase());
    const plan = new Plan(this);
    const report: SyncReport = { updated: [], kept: [], notes: [], settled: [], missing: [] };

    for (const [name, content] of this.files) {
      if (name === CONTEXT_FILE || name === HANDOFF_FILE) continue;
      if (name === QUESTIONS_FILE) {
        const settled = settleQuestions(content, context);
        report.settled = settled.settled;
        if (settled.settled.length) plan.update(name, withEol(settled.content, detectEol(content)));
        continue;
      }
      const result = syncDocument(content, context);
      if (result.updated.length) {
        plan.update(name, result.content);
        report.updated.push({ file: `${this.docsPath}/${name}`, blocks: result.updated });
      }
      if (result.kept.length) report.kept.push({ file: `${this.docsPath}/${name}`, blocks: result.kept });
      for (const note of result.notes) report.notes.push({ file: `${this.docsPath}/${name}`, text: note });
    }

    const audit = auditProject({ registry: this.registry, type: type.name, files: plan.files, questionsFile: QUESTIONS_FILE });
    report.missing = audit.missing;
    for (const target of await this.handoffTargets(context, audit)) {
      if (target.current === null) continue;
      const block = findBlocks(target.current).find((item) => item.name === "handoff");
      if (!block || block.body === target.body.trim()) continue;
      if (isEdited(block)) {
        report.kept.push({ file: target.path, blocks: ["handoff"] });
      } else {
        plan.updatePath(target.path, withEol(replaceBlocks(target.current, new Map([[block, renderBlock("handoff", target.body)]])), detectEol(target.current)));
        report.updated.push({ file: target.path, blocks: ["handoff"] });
      }
    }

    const result = await plan.save({ projectName: context.projectName, projectType: type.name }, dryRun);
    return { ...result, report };
  }

  /** Writes AGENTS.md and ai-handoff.md with the real facts of this project. */
  async handoff({ force, dryRun, merge }: WriteOptions & { merge?: boolean | undefined } = {}): Promise<WriteResult> {
    const plan = new Plan(this);
    for (const target of await this.handoffTargets(this.namedContext(), this.audit())) {
      const block = renderBlock("handoff", target.body);
      const fresh = `# ${target.title}\n\n${block}\n`;
      const existing = target.current === null ? undefined : findBlocks(target.current).find((item) => item.name === "handoff");
      if (target.current === null) plan.createPath(target.path, fresh);
      else if (force) plan.replacePath(target.path, fresh);
      else if (existing && !isEdited(existing)) {
        if (existing.body !== target.body.trim()) {
          plan.updatePath(target.path, withEol(replaceBlocks(target.current, new Map([[existing, block]])), detectEol(target.current)));
        }
      } else if (!existing && merge) {
        plan.updatePath(target.path, withEol(`${target.current.trimEnd()}\n\n${block}\n`, detectEol(target.current)));
      } else plan.skipped.push(target.path);
    }
    return plan.save(null, dryRun);
  }

  async handoffState(): Promise<{ agents: boolean; handoff: boolean }> {
    const [agents, handoff] = await this.handoffTargets(this.namedContext(), this.audit());
    return { agents: agents!.current !== null, handoff: handoff!.current !== null };
  }

  private namedContext(): ProjectContext {
    const context = this.context();
    context.projectType ||= this.type;
    return context;
  }

  private async handoffTargets(context: ProjectContext, audit: ProjectAudit) {
    const input = {
      context,
      audit,
      docsPath: this.docsPath,
      hasContext: this.hasContext,
      contextFile: CONTEXT_FILE,
      questionsFile: QUESTIONS_FILE,
      hasQuestions: this.files.has(QUESTIONS_FILE)
    };
    return [
      { path: AGENTS_FILE, title: AGENTS_FILE, body: renderAgents(input), current: await readOptional(join(this.cwd, AGENTS_FILE)) },
      { path: `${this.docsPath}/${HANDOFF_FILE}`, title: "AI Handoff", body: renderHandoff(input), current: this.files.get(HANDOFF_FILE) ?? null }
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

  /** @internal */
  configChanges(saved: Pick<Config, "projectName" | "projectType">): FileChange[] {
    return configChange({ ...this.config, ...saved }, this.rawConfig);
  }
}

export interface SyncReport {
  updated: { file: string; blocks: string[] }[];
  /** Parts a person edited, so the new context value was not written there. */
  kept: { file: string; blocks: string[] }[];
  notes: { file: string; text: string }[];
  settled: string[];
  missing: string[];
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
    const path = `${this.project.docsPath}/${name}`;
    const current = this.files.get(name);
    if (current !== undefined && !force) {
      this.skipped.push(path);
      return;
    }
    this.files.set(name, content);
    if (current === undefined) this.createPath(path, content);
    else if (current !== content) this.replacePath(path, content);
  }

  update(name: string, content: string): void {
    this.files.set(name, content);
    this.updatePath(`${this.project.docsPath}/${name}`, content);
  }

  createPath(path: string, content: string): void {
    this.changes.push({ path, content, action: "create" });
  }

  updatePath(path: string, content: string): void {
    this.changes.push({ path, content, action: "update" });
  }

  replacePath(path: string, content: string): void {
    this.changes.push({ path, content, action: "replace" });
  }

  async save(config: Pick<Config, "projectName" | "projectType"> | null, dryRun = false): Promise<WriteResult> {
    const changes = [...this.changes, ...(config ? this.project.configChanges(config) : [])];
    const { backup } = dryRun ? { backup: null } : await applyChanges(this.project.cwd, changes);
    return { dryRun, changes, skipped: this.skipped, backup };
  }
}

/**
 * The BeforeCode engine. The command-line tool is one user of it; an editor plugin or a
 * web app can be another. The rules in src/core/ use nothing from Node.
 */
export { BeforeCodeError } from "./errors.js";
export { VERSION } from "./workspace/package-info.js";
export { Project, type AddOptions, type AddedPart, type HandoffOptions, type HandoffState, type NextOptions, type ProjectOptions, type StartOptions, type SyncPreview, type SyncReport, type WriteOptions, type WriteResult } from "./workspace/project.js";
export { createPack, loadPack, loadRegistry } from "./workspace/packs.js";
export type { Config } from "./workspace/config.js";
export type { FileChange } from "./workspace/files.js";
export { READY_SCORE, auditDocument, auditProject } from "./core/audit.js";
export type { DocumentAudit, ProjectAudit, SectionAudit, SectionStatus } from "./core/audit.js";
export { emptyContext, parseContextDetails, parseContextDocument, parseIdeaDetails, parseIdeaDocument, renderContextDocument, type NotUsed, type ParsedContext, type ParsedIdea, type ProjectContext } from "./core/context.js";
export { detectType, type Detection } from "./core/detect.js";
export type { BlockedStep, NextStep, PlanStep, TaskStep, VerifyStep, Waiting, WriteTaskStep } from "./core/next.js";
export type { Gap, Problem } from "./core/problems.js";
export type { Scope } from "./core/scope.js";
export { traceProject, type Trace, type TracedRequirement, type TracedTask, type TracedTest, type UnknownRef } from "./core/trace.js";
export { Registry, lintTemplates, type AddedSections, type Pack, type TemplateSpec, type TypeSpec } from "./core/pack.js";
export { collectAnswers, type Answers, type Question, type TypeQuestion } from "./core/questions.js";
export { renderTemplate, syncDocument, type Reworded, type SyncResult } from "./core/template.js";

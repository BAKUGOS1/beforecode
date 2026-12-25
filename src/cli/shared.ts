import { resolve } from "node:path";
import { BeforeCodeError } from "../errors.js";
import { READY_SCORE, type ProjectAudit, type SectionStatus } from "../core/audit.js";
import { some } from "../core/problems.js";
import { plural } from "../core/text.js";
import { Project, type SyncReport, type WriteResult } from "../workspace/project.js";
import { many, text, type CommandInput, type OptionSpec, type Values } from "./command.js";

export const OPTIONS = {
  type: { type: "string", value: "<type>", description: "Project type (see beforecode list types)" },
  docs: { type: "string", value: "<folder>", description: "Documentation folder, default: docs" },
  name: { type: "string", value: "<name>", description: "Project name" },
  pack: { type: "string", value: "<pack>", multiple: true, description: "Use an extra template pack and remember it" },
  here: { type: "boolean", description: "Make a separate plan in this folder, although a folder above has one" },
  force: { type: "boolean", description: "Replace existing files. The old versions are backed up first" },
  "dry-run": { type: "boolean", description: "Show what would change without writing anything" },
  "min-score": { type: "string", value: "<0-100>", description: "Exit with code 1 when the score is lower" }
} satisfies Record<string, OptionSpec>;

export function openProject({ values, io, root }: CommandInput): Promise<Project> {
  // A path on the command line starts where it was typed, which can be below the project folder.
  const path = (typed: string) => (root === io.cwd ? typed : resolve(io.cwd, typed));
  const docs = text(values, "docs");
  // The only name that Project.open() looks up is the one from --type.
  return typedName(() =>
    Project.open({
      cwd: root,
      type: text(values, "type"),
      docs: docs === undefined ? undefined : path(docs),
      name: text(values, "name"),
      packs: many(values, "pack").map((pack) => (pack.startsWith(".") ? path(pack) : pack))
    })
  );
}

/** An unknown name on the command line is wrong usage. The same name in a file is not. */
export async function typedName<T>(find: () => T | Promise<T>): Promise<T> {
  try {
    return await find();
  } catch (error) {
    if (error instanceof BeforeCodeError && error.code === "UNKNOWN_NAME") throw new BeforeCodeError("USAGE", error.message, error.hint);
    throw error;
  }
}

const VERBS = { create: ["Created", "Would create"], update: ["Updated", "Would update"], replace: ["Replaced", "Would replace"] } as const;

export function writeReport(result: WriteResult): string[] {
  const lines = result.changes.map((change) => `${VERBS[change.action][result.dryRun ? 1 : 0]} ${change.path}`);
  lines.push(...result.added.map(({ file, kind, text }) => `${result.dryRun ? "Would add" : "Added"} the ${kind} "${text}" to ${file}`));
  if (result.docsMoved) lines.push(`Documentation folder: ${result.docsMoved.from} -> ${result.docsMoved.to}`);
  if (result.skipped.length) lines.push(`Kept ${plural(result.skipped.length, "existing file")} unchanged: ${some(result.skipped)}`);
  if (result.backup) lines.push(`Old versions saved in ${result.backup}`);
  if (result.dryRun) lines.push("Dry run: nothing was written.");
  return lines;
}

export function writeData(result: WriteResult): Record<string, unknown> {
  return {
    dryRun: result.dryRun,
    changes: result.changes.map(({ path, action }) => ({ path, action })),
    added: result.added,
    skipped: result.skipped,
    backup: result.backup,
    docsMoved: result.docsMoved
  };
}

export function verdict(project: Project, audit: ProjectAudit): string {
  if (!project.files.size) return `No plan found in ${project.docsPath}. Run beforecode start to make one.`;
  const unfinished = countSections(audit, "partial", "empty", "missing");
  if (audit.ready) {
    const text = unfinished
      ? `Ready to start: no question is open, but ${plural(unfinished, "section")} ${unfinished === 1 ? "is" : "are"} still unfinished.`
      : "Ready: every document is filled in and no question is open.";
    // Files that are out of date have a line of their own.
    const gaps = audit.gaps.filter((gap) => gap.kind !== "outdated").length;
    return gaps ? `${text} ${plural(gaps, "gap")} left to look at.` : text;
  }
  // Below the limit, the empty sections are part of the unfinished ones.
  const problems = audit.problems.filter((problem) => problem.kind !== "empty-section" || audit.score >= READY_SCORE);
  const reasons = [
    ...(audit.contextGaps.length ? [`${audit.contextGaps.join(", ")} not decided in the project context`] : []),
    ...(audit.missing.length ? [plural(audit.missing.length, "missing document")] : []),
    ...(audit.score < READY_SCORE ? [plural(unfinished, "unfinished section")] : []),
    ...(audit.openQuestions ? [plural(audit.openQuestions, "open question")] : []),
    ...(problems.length ? [`${problems[0]!.message}${problems.length > 1 ? `, and ${plural(problems.length - 1, "more problem", "more problems")}` : ""}`] : [])
  ];
  return `Not ready yet: ${reasons.join(", ")}.`;
}

export interface SyncPreview extends Pick<SyncReport, "unmanaged" | "moved" | "kept" | "notes"> {
  /** The files that sync would change. */
  outdated: string[];
  /** Why sync cannot run, otherwise null. */
  syncProblem: string | null;
}

/** What sync would do now. check, score and doctor all ask here, so they agree. */
export async function previewSync(project: Project): Promise<SyncPreview> {
  const nothing: SyncPreview = { outdated: [], unmanaged: [], moved: [], kept: [], notes: [], syncProblem: null };
  if (!project.hasContext || project.unknownType) return nothing;
  try {
    const { changes, report } = await project.sync({ dryRun: true });
    const { unmanaged, moved, kept, notes } = report;
    return { outdated: changes.map((change) => change.path), unmanaged, moved, kept, notes, syncProblem: null };
  } catch (error) {
    // These commands change nothing, so what would stop sync is one more thing to fix.
    if (!(error instanceof BeforeCodeError)) throw error;
    return { ...nothing, syncProblem: `Sync cannot run: ${error.message}${error.hint ? ` ${error.hint}` : ""}` };
  }
}

/** One line for check and score, which only name what doctor explains. */
export function driftLines({ outdated, syncProblem }: SyncPreview): string[] {
  if (syncProblem) return [syncProblem];
  return outdated.length ? [`Out of date: ${some(outdated)}. Run beforecode sync.`] : [];
}

/** Problems or gaps as a list, each with its next step. */
export function findingLines(title: string, findings: { message: string; fix: string }[]): string[] {
  return findings.length ? ["", title, ...findings.map((finding) => `  - ${sentence(finding)}`)] : [];
}

export function sentence({ message, fix }: { message: string; fix: string }): string {
  return `${message[0]!.toUpperCase()}${message.slice(1)}. ${fix}`;
}

function countSections(audit: ProjectAudit, ...statuses: SectionStatus[]): number {
  return audit.documents
    .filter((doc) => doc.required)
    .flatMap((doc) => doc.sections)
    .filter((section) => statuses.includes(section.status)).length;
}

export function auditData(project: Project, { trace, scope, ...audit }: ProjectAudit): Record<string, unknown> {
  // The links have their own command.
  return { planFound: project.files.size > 0, ...audit };
}

/** 0 when the score is high enough or no limit was given, otherwise 1. */
export function gate(values: Values, score: number): { exitCode: number; lines: string[] } {
  const raw = text(values, "min-score");
  if (raw === undefined) return { exitCode: 0, lines: [] };
  const minimum = Number(raw);
  if (!/^\d+$/.test(raw) || minimum > 100) {
    throw new BeforeCodeError("USAGE", `--min-score must be a whole number from 0 to 100, not "${raw}".`);
  }
  return score >= minimum
    ? { exitCode: 0, lines: [`Passed: ${score}% is at least ${minimum}%.`] }
    : { exitCode: 1, lines: [`Failed: ${score}% is below the required ${minimum}%.`] };
}

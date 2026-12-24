import { BeforeCodeError } from "../errors.js";
import { READY_SCORE, type ProjectAudit, type SectionStatus } from "../core/audit.js";
import { plural } from "../core/text.js";
import { Project, type WriteResult } from "../workspace/project.js";
import { many, text, type CommandInput, type OptionSpec, type Values } from "./command.js";

export const OPTIONS = {
  type: { type: "string", value: "<type>", description: "Project type (see beforecode list types)" },
  docs: { type: "string", value: "<folder>", description: "Documentation folder, default: docs" },
  name: { type: "string", value: "<name>", description: "Project name" },
  pack: { type: "string", value: "<pack>", multiple: true, description: "Use an extra template pack and remember it" },
  force: { type: "boolean", description: "Replace existing files. The old versions are backed up first" },
  "dry-run": { type: "boolean", description: "Show what would change without writing anything" },
  "min-score": { type: "string", value: "<0-100>", description: "Exit with code 1 when the score is lower" }
} satisfies Record<string, OptionSpec>;

export function openProject({ values, io }: CommandInput): Promise<Project> {
  return Project.open({
    cwd: io.cwd,
    type: text(values, "type"),
    docs: text(values, "docs"),
    name: text(values, "name"),
    packs: many(values, "pack")
  });
}

const VERBS = { create: ["Created", "Would create"], update: ["Updated", "Would update"], replace: ["Replaced", "Would replace"] } as const;

export function writeReport(result: WriteResult): string[] {
  const lines = result.changes.map((change) => `${VERBS[change.action][result.dryRun ? 1 : 0]} ${change.path}`);
  if (result.skipped.length) lines.push(`Kept ${plural(result.skipped.length, "existing file")} unchanged`);
  if (result.backup) lines.push(`Old versions saved in ${result.backup}`);
  if (result.dryRun) lines.push("Dry run: nothing was written.");
  return lines;
}

export function writeData(result: WriteResult): Record<string, unknown> {
  return {
    dryRun: result.dryRun,
    changes: result.changes.map(({ path, action }) => ({ path, action })),
    skipped: result.skipped,
    backup: result.backup
  };
}

export function verdict(audit: ProjectAudit): string {
  const unfinished = countSections(audit, "partial", "empty", "missing");
  if (audit.ready) {
    return unfinished
      ? `Ready to start: no question is open, but ${plural(unfinished, "section")} ${unfinished === 1 ? "is" : "are"} still unfinished.`
      : "Ready: every document is filled in and no question is open.";
  }
  const reasons = [
    ...(audit.contextGaps.length ? [`${audit.contextGaps.join(", ")} not decided in the project context`] : []),
    ...(audit.missing.length ? [plural(audit.missing.length, "missing document")] : []),
    ...(audit.score < READY_SCORE ? [plural(unfinished, "unfinished section")] : []),
    ...(audit.openQuestions ? [plural(audit.openQuestions, "open question")] : [])
  ];
  return `Not ready yet: ${reasons.join(", ")}.`;
}

function countSections(audit: ProjectAudit, ...statuses: SectionStatus[]): number {
  return audit.documents
    .filter((doc) => doc.required)
    .flatMap((doc) => doc.sections)
    .filter((section) => statuses.includes(section.status)).length;
}

export function auditData(audit: ProjectAudit): Record<string, unknown> {
  return { ...audit };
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

import { BeforeCodeError } from "../../errors.js";
import type { ProjectAudit, SectionAudit } from "../../core/audit.js";
import { CONTEXT_FILE, DEFAULT_NAME } from "../../core/context.js";
import { QUESTIONS_FILE } from "../../core/questions.js";
import { plural } from "../../core/text.js";
import type { HandoffState, Project, SyncReport } from "../../workspace/project.js";
import type { Command } from "../command.js";
import { OPTIONS, auditData, gate, openProject, verdict } from "../shared.js";

const LABELS = { partial: "unfinished", empty: "empty", missing: "missing" } as const;

export const doctor: Command = {
  name: "doctor",
  summary: "Show exactly what is left to do before coding starts",
  usage: "beforecode doctor [--min-score <0-100>] [options]",
  maxPositionals: 0,
  options: { type: OPTIONS.type, docs: OPTIONS.docs, "min-score": OPTIONS["min-score"] },
  examples: ["beforecode doctor", "beforecode doctor --json"],
  async run(input) {
    const project = await openProject(input);
    const audit = project.audit();
    const { exitCode, lines } = gate(input.values, audit.score);
    const { outdated, unmanaged, moved, syncProblem } = await previewSync(project);
    const handoff = await project.handoffState();
    const steps = [...(syncProblem ? [syncProblem] : []), ...nextSteps(audit, project, outdated.length > 0, moved, handoff)];

    const text = [`${audit.label}: ${audit.score}% ready`, verdict(project, audit)];
    const weak = audit.documents.filter((doc) => doc.file && doc.score < 100);
    for (const doc of weak) {
      text.push("", `${doc.file}  ${doc.score}%${doc.required ? "" : "  (optional, not in the score)"}`);
      for (const section of doc.sections) {
        if (section.status !== "done") text.push(`  - ${section.title}: ${LABELS[section.status]}${sourceNote(section, audit, project)}`);
      }
    }
    if (audit.missing.length) text.push("", "Missing documents:", ...audit.missing.map((name) => `  - ${name}`));
    const open = audit.questions.filter((question) => !question.answered);
    if (open.length) text.push("", "Open questions:", ...open.map((question) => `  - ${question.text}`));
    if (outdated.length) text.push("", "Out of date:", ...outdated.map((path) => `  - ${path}`));
    if (unmanaged.length) text.push("", "Without markers, so sync cannot update them:", ...unmanaged.map(({ file, blocks }) => `  - ${file}: ${blocks.join(", ")}`));
    text.push("", "Next steps:", ...steps.map((step, index) => `${index + 1}. ${step}`), ...lines);

    return { text, data: { ...auditData(project, audit), outdated, unmanaged, syncProblem, handoff, config: project.hasConfig, nextSteps: steps }, exitCode };
  }
};

function sourceNote(section: SectionAudit, audit: ProjectAudit, project: Project): string {
  if (section.fromContext && project.hasContext) return " (comes from the project context)";
  return section.fromQuestions && audit.openQuestions ? ` (comes from ${project.path(QUESTIONS_FILE)})` : "";
}

interface SyncPreview extends Pick<SyncReport, "unmanaged" | "moved"> {
  outdated: string[];
  syncProblem: string | null;
}

async function previewSync(project: Project): Promise<SyncPreview> {
  const nothing: SyncPreview = { outdated: [], unmanaged: [], moved: [], syncProblem: null };
  if (!project.hasContext || project.unknownType) return nothing;
  try {
    const { changes, report } = await project.sync({ dryRun: true });
    return { outdated: changes.map((change) => change.path), unmanaged: report.unmanaged, moved: report.moved, syncProblem: null };
  } catch (error) {
    // Doctor changes nothing, so what would stop sync is one more thing to fix.
    if (!(error instanceof BeforeCodeError)) throw error;
    return { ...nothing, syncProblem: `Sync cannot run: ${error.message}${error.hint ? ` ${error.hint}` : ""}` };
  }
}

function nextSteps(audit: ProjectAudit, project: Project, outdated: boolean, moved: string[], handoff: { agents: HandoffState; handoff: HandoffState }): string[] {
  const steps: string[] = [];
  const context = project.path(CONTEXT_FILE);
  if (!project.hasConfig && !project.files.size) return ["Run beforecode start to capture the project context."];

  if (project.unknownType) steps.push(`Fix the Project Type in ${context}. "${project.unknownType}" is not known. Run beforecode list types to see the names.`);
  if (moved.length) steps.push(`Run beforecode sync to move your answers into ${context}: ${moved.join(", ")}.`);
  const gaps = audit.contextGaps.filter((gap) => gap !== "Project Type" && !moved.includes(gap));
  const open = audit.documents.filter((doc) => doc.required && doc.file).flatMap((doc) => doc.sections.filter((section) => section.status !== "done"));
  const fromContext = [...new Set(open.filter((section) => section.fromContext && project.hasContext).map((section) => section.title))];
  if (gaps.length) steps.push(`Fill in ${gaps.join(", ")} in ${context}, then run beforecode sync.`);
  else if (outdated && !moved.length) steps.push("Run beforecode sync to bring the files listed as out of date up to date.");

  if (!gaps.length && !outdated && fromContext.length) {
    steps.push(`Replace what is still TBD in ${context}, or write N/A there, then run beforecode sync. It fills: ${fromContext.join(", ")}.`);
  }

  // Before the first init, the files are the person's own, and init does not add sections to them.
  const added = project.hasConfig ? open.filter((section) => section.fromType).length : 0;
  if (audit.missing.length || added) {
    const count = [...(audit.missing.length ? [plural(audit.missing.length, "missing document")] : []), ...(added ? [plural(added, "missing section")] : [])].join(" and ");
    if (project.savedType === audit.type) steps.push(`Run beforecode init to add ${count}.`);
    else if (project.hasContext) steps.push(`To plan a "${audit.type}" project, change the Project Type in ${context}, then run beforecode init to add ${count}.`);
    else steps.push(`Run beforecode init --type ${audit.type} to add ${count}.`);
  }
  if (audit.openQuestions) {
    steps.push(`Answer ${plural(audit.openQuestions, "open question")} in ${project.path(QUESTIONS_FILE)}. Write "Answer: ..." below a question, or tick its box.`);
  }
  if (open.some((section) => !(section.fromType && added) && !(section.fromContext && project.hasContext) && !(section.fromQuestions && audit.openQuestions))) {
    steps.push("Fill in the other sections listed above. Write N/A where one does not apply.");
  }

  if (project.hasContext && project.context().projectName === DEFAULT_NAME) steps.push(`Give the project a name in ${context}, then run beforecode sync. This is optional.`);
  const others = [...(handoff.agents === "other" ? ["AGENTS.md"] : []), ...(handoff.handoff === "other" ? [project.path("ai-handoff.md")] : [])];
  if (others.length) steps.push(`Run beforecode handoff --merge to add the plan to your own ${others.join(" and ")}.`);
  else if (handoff.agents === "none" || handoff.handoff !== "plan") steps.push("Run beforecode handoff before an AI agent starts coding.");
  return steps.length ? steps : ["Nothing. The plan is ready to build."];
}

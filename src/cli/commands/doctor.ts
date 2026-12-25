import type { ProjectAudit } from "../../core/audit.js";
import { CONTEXT_FILE, DEFAULT_NAME } from "../../core/context.js";
import { QUESTIONS_FILE } from "../../core/questions.js";
import { plural } from "../../core/text.js";
import type { HandoffState, Project } from "../../workspace/project.js";
import type { Command } from "../command.js";
import { OPTIONS, auditData, findingLines, gate, openProject, previewSync, sentence, verdict } from "../shared.js";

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
    const { outdated, unmanaged, moved, kept, notes, syncProblem } = await previewSync(project);
    const handoff = await project.handoffState();
    const claudeHint = await project.claudeHint();
    const steps = [...(syncProblem ? [syncProblem] : []), ...nextSteps(audit, project, outdated.length > 0, moved, handoff)];
    // The sections and the files are listed on their own already.
    const problems = audit.problems.filter((problem) => problem.kind !== "empty-section");
    const gaps = audit.gaps.filter((gap) => gap.kind !== "outdated");
    const isConflict = (file: string) => problems.some((problem) => problem.kind === "removed-feature" && project.path(problem.file) === file);
    const review = notes.filter((note) => !isConflict(note.file));

    const text = [`${audit.label}: ${audit.score}% ready`, verdict(project, audit)];
    if (project.files.size && project.savedType === null && !input.values.type) text.push(`No project type is set, so this is measured as "${audit.type}". Use --type to choose another one.`);
    const weak = audit.documents.filter((doc) => doc.file && doc.score < 100);
    for (const doc of weak) {
      text.push("", `${doc.file}  ${doc.score}%${doc.required ? "" : "  (optional, not in the score)"}`);
      for (const section of doc.sections) {
        const note = section.fromContext && project.hasContext ? " (comes from the project context)" : section.similar ? ` (did you mean "${section.similar}"?)` : "";
        if (section.status !== "done") text.push(`  - ${section.title}: ${LABELS[section.status]}${note}`);
      }
    }
    if (audit.missing.length) text.push("", "Missing documents:", ...audit.missing.map((name) => `  - ${name}`));
    text.push(...findingLines("Problems:", problems));
    const open = audit.questions.filter((question) => !question.answered);
    if (open.length) text.push("", "Open questions:", ...open.map((question) => `  - ${question.text}`));
    if (outdated.length) text.push("", "Out of date:", ...outdated.map((path) => `  - ${path}`));
    text.push(...findingLines("Gaps, which do not block the start:", gaps));
    if (review.length) text.push("", "Please review:", ...review.map((note) => `  - ${note.file}: ${note.text}`));
    if (kept.length) text.push("", "Edited by you, so sync leaves them alone:", ...kept.map(({ file, blocks }) => `  - ${file}: ${blocks.join(", ")}`));
    if (unmanaged.length) text.push("", "Without markers, so sync cannot update them:", ...unmanaged.map(({ file, blocks }) => `  - ${file}: ${blocks.join(", ")}`));
    text.push("", "Next steps:", ...steps.map((step, index) => `${index + 1}. ${step}`), ...(claudeHint ? ["", claudeHint] : []), ...lines);

    const data = { ...auditData(project, audit), outdated, unmanaged, kept, notes, syncProblem, handoff, claudeHint, config: project.hasConfig, nextSteps: steps };
    return { text, data, exitCode };
  }
};

function nextSteps(audit: ProjectAudit, project: Project, outdated: boolean, moved: string[], handoff: { agents: HandoffState; handoff: HandoffState }): string[] {
  const steps: string[] = [];
  const context = project.path(CONTEXT_FILE);
  if (!project.hasConfig && !project.files.size) return ["Run beforecode start to capture the project context."];

  if (!project.hasContext && !audit.ready) {
    const type = project.savedType ? ` --type ${project.savedType}` : "";
    steps.push(`Run beforecode start${type} to capture the project context${audit.missing.length ? ` and add ${plural(audit.missing.length, "missing document")}` : ""}. Your existing documents are kept.`);
  }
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

  const problems = audit.problems.filter((problem) => problem.kind !== "empty-section");
  if (problems.length) steps.push(problems.length === 1 ? sentence(problems[0]!) : `Solve the ${problems.length} problems listed above. Each one names its fix.`);

  if (audit.missing.length && project.hasContext) {
    const count = plural(audit.missing.length, "missing document");
    if (project.savedType === audit.type) steps.push(`Run beforecode init to add ${count}.`);
    else steps.push(`To plan a "${audit.type}" project, change the Project Type in ${context}, then run beforecode init to add ${count}.`);
  }
  if (audit.openQuestions) {
    steps.push(`Answer ${plural(audit.openQuestions, "open question")} in ${project.path(QUESTIONS_FILE)}. Write "Answer: ..." below a question, or tick its box and write which document has the answer.`);
  }
  if (open.some((section) => !(section.fromContext && project.hasContext))) {
    steps.push("Fill in the other sections listed above. Write N/A where one does not apply.");
  }

  if (project.hasContext && project.context().projectName === DEFAULT_NAME) steps.push(`Give the project a name in ${context}, then run beforecode sync. This is optional.`);
  const others = [...(handoff.agents === "other" ? ["AGENTS.md"] : []), ...(handoff.handoff === "other" ? [project.path("ai-handoff.md")] : [])];
  if (others.length) steps.push(`Run beforecode handoff --merge to add the plan to your own ${others.join(" and ")}.`);
  else if (handoff.agents === "none" || handoff.handoff !== "plan") steps.push("Run beforecode handoff before an AI agent starts coding.");
  if (steps.length) return steps;
  return [audit.gaps.length ? "Nothing blocks the start. Look at the gaps above before you build." : "Nothing. The plan is ready to build."];
}

import type { ProjectAudit, SectionAudit } from "../../core/audit.js";
import { CONTEXT_FILE, DEFAULT_NAME } from "../../core/context.js";
import { QUESTIONS_FILE } from "../../core/questions.js";
import { plural } from "../../core/text.js";
import type { PlanStep } from "../../core/next.js";
import type { HandoffState, Project, SyncPreview } from "../../workspace/project.js";
import type { Command } from "../command.js";
import { OPTIONS, auditData, findingLines, gate, openProject, sentence, verdict } from "../shared.js";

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
    const preview = await project.previewSync();
    const { outdated, unmanaged, kept, notes, syncProblem } = preview;
    const handoff = await project.handoffState();
    const claudeHint = await project.claudeHint();
    const next = await project.next({ preview });
    const steps = nextSteps(audit, project, preview, handoff, next.kind === "plan" ? next.reason : null);
    // The sections and the files are listed on their own already.
    const problems = audit.problems.filter((problem) => problem.kind !== "empty-section");
    const gaps = audit.gaps.filter((gap) => gap.kind !== "outdated");
    const isConflict = (file: string) => problems.some((problem) => problem.kind === "removed-feature" && problem.file === file);
    // The only note about the context names what is not decided yet, and that is a gap too.
    const isGap = (file: string) => gaps.some((gap) => gap.kind === "undecided" && gap.file === file);
    const review = notes.filter((note) => !isConflict(note.file) && !isGap(note.file));

    const text = [`${audit.label}: ${audit.score}% ready`, verdict(project, audit)];
    if (project.files.size && project.savedType === null && !input.values.type) text.push(`No project type is set, so this is measured as "${audit.type}". Use --type to choose another one.`);
    for (const doc of audit.documents) {
      if (!doc.file || doc.score === 100) continue;
      text.push("", `${project.path(doc.file)}  ${doc.score}%${doc.required ? "" : "  (optional, not in the score)"}`);
      for (const section of doc.sections) {
        if (section.status !== "done") text.push(`  - ${section.title}: ${LABELS[section.status]}${sourceNote(section, audit, project)}`);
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

function sourceNote(section: SectionAudit, audit: ProjectAudit, project: Project): string {
  if (section.fromContext && project.hasContext) return " (comes from the project context)";
  if (section.fromQuestions && audit.openQuestions) return ` (comes from ${project.path(QUESTIONS_FILE)})`;
  return section.similar ? ` (did you mean "${section.similar}"?)` : "";
}

type Reason = PlanStep["reason"];

/** Everything that is left, by topic. The topic that `beforecode next` would choose comes first, so both commands agree. */
function nextSteps(audit: ProjectAudit, project: Project, { outdated, moved, syncProblem }: SyncPreview, handoff: { agents: HandoffState; handoff: HandoffState }, first: Reason | null): string[] {
  const steps: { reason: Reason | "handoff"; text: string }[] = [];
  const add = (reason: Reason | "handoff", text: string) => steps.push({ reason, text });
  const context = project.path(CONTEXT_FILE);
  if (!project.hasConfig && !project.files.size) return ["Run beforecode start to capture the project context."];
  if (syncProblem) add("sync", syncProblem);

  if (!project.hasContext && !audit.ready) {
    const type = project.savedType ? ` --type ${project.savedType}` : "";
    add("start", `Run beforecode start${type} to capture the project context${audit.missing.length ? ` and add ${plural(audit.missing.length, "missing document")}` : ""}. Your existing documents are kept.`);
  }
  if (project.unknownType) add("context", `Fix the Project Type in ${context}. "${project.unknownType}" is not known. Run beforecode list types to see the names.`);
  if (moved.length) add("sync", `Run beforecode sync to move your answers into ${context}: ${moved.join(", ")}.`);
  const gaps = audit.contextGaps.filter((gap) => gap !== "Project Type" && !moved.includes(gap));
  const open = audit.documents.filter((doc) => doc.required && doc.file).flatMap((doc) => doc.sections.filter((section) => section.status !== "done"));
  const fromContext = [...new Set(open.flatMap((section) => (project.hasContext && section.contextHeading) || []))];
  if (gaps.length) add("context", `Fill in ${gaps.join(", ")} in ${context}, then run beforecode sync.`);
  if (outdated.length && !moved.length && (!gaps.length || first === "sync")) add("sync", "Run beforecode sync to bring the files listed as out of date up to date.");

  if (!gaps.length && !outdated.length && fromContext.length) {
    add("section", `Fill in ${fromContext.map((heading) => `"${heading}"`).join(", ")} in ${context}, or write N/A there. Then run beforecode sync.`);
  }

  const problems = audit.problems.filter((problem) => problem.kind !== "empty-section");
  if (problems.length) add("contradiction", problems.length === 1 ? sentence(problems[0]!) : `Solve the ${problems.length} problems listed above. Each one names its fix.`);

  // Before the first init, the files are the person's own, and init does not add sections to them.
  const added = project.hasConfig ? open.filter((section) => section.fromType).length : 0;
  if ((audit.missing.length || added) && project.hasContext) {
    const count = [...(audit.missing.length ? [plural(audit.missing.length, "missing document")] : []), ...(added ? [plural(added, "missing section")] : [])].join(" and ");
    const reason = audit.missing.length ? "document" : "section";
    if (project.savedType === audit.type) add(reason, `Run beforecode init to add ${count}.`);
    else add(reason, `To plan a "${audit.type}" project, change the Project Type in ${context}, then run beforecode init to add ${count}.`);
  }
  if (audit.openQuestions) {
    add("question", `Answer ${plural(audit.openQuestions, "open question")} in ${project.path(QUESTIONS_FILE)}. Write "Answer: ..." below a question, or tick its box and write which document has the answer.`);
  }
  if (open.some((section) => !(section.fromType && added) && !(section.contextHeading && project.hasContext) && !(section.fromQuestions && audit.openQuestions))) {
    add("section", "Fill in the other sections listed above. Write N/A where one does not apply.");
  }

  if (project.hasContext && project.context().projectName === DEFAULT_NAME) add("handoff", `Give the project a name in ${context}, then run beforecode sync. This is optional.`);
  const others = [...(handoff.agents === "other" ? ["AGENTS.md"] : []), ...(handoff.handoff === "other" ? [project.path("ai-handoff.md")] : [])];
  if (others.length) add("handoff", `Run beforecode handoff --merge to add the plan to your own ${others.join(" and ")}.`);
  else if (handoff.agents === "none" || handoff.handoff !== "plan") add("handoff", "Run beforecode handoff before an AI agent starts coding.");
  if (steps.length) return [...steps.filter(({ reason }) => reason === first), ...steps.filter(({ reason }) => reason !== first)].map(({ text }) => text);
  return [audit.gaps.length ? "Nothing blocks the start. Look at the gaps above, then run beforecode next to see what to build." : "The plan is ready. Run beforecode next to see what to build."];
}

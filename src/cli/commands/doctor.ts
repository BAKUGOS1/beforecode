import type { ProjectAudit } from "../../core/audit.js";
import { CONTEXT_FILE } from "../../core/context.js";
import { QUESTIONS_FILE } from "../../core/questions.js";
import { plural } from "../../core/text.js";
import type { HandoffState, Project } from "../../workspace/project.js";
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
    const outdated = await findOutdated(project);
    const handoff = await project.handoffState();
    const steps = nextSteps(audit, project, outdated.length > 0, handoff);

    const text = [`${audit.label}: ${audit.score}% ready`, verdict(audit)];
    const weak = audit.documents.filter((doc) => doc.file && doc.score < 100);
    for (const doc of weak) {
      text.push("", `${doc.file}  ${doc.score}%${doc.required ? "" : "  (optional, not in the score)"}`);
      for (const section of doc.sections) {
        if (section.status !== "done") text.push(`  - ${section.title}: ${LABELS[section.status]}${section.fromContext && project.hasContext ? " (comes from the project context)" : ""}`);
      }
    }
    if (audit.missing.length) text.push("", "Missing documents:", ...audit.missing.map((name) => `  - ${name}`));
    const open = audit.questions.filter((question) => !question.answered);
    if (open.length) text.push("", "Open questions:", ...open.map((question) => `  - ${question.text}`));
    if (outdated.length) text.push("", "Out of date:", ...outdated.map((path) => `  - ${path}`));
    text.push("", "Next steps:", ...steps.map((step, index) => `${index + 1}. ${step}`), ...lines);

    return { text, data: { ...auditData(audit), outdated, handoff, config: project.hasConfig, nextSteps: steps }, exitCode };
  }
};

async function findOutdated(project: Project): Promise<string[]> {
  if (!project.hasContext || project.unknownType) return [];
  const { changes } = await project.sync({ dryRun: true });
  return changes.map((change) => change.path);
}

function nextSteps(audit: ProjectAudit, project: Project, outdated: boolean, handoff: { agents: HandoffState; handoff: HandoffState }): string[] {
  const steps: string[] = [];
  const context = project.path(CONTEXT_FILE);
  if (!project.hasConfig && !project.files.size) return ["Run beforecode start to capture the project context."];

  if (project.unknownType) steps.push(`Fix the Project Type in ${context}. "${project.unknownType}" is not known. Run beforecode list types to see the names.`);
  if (audit.contextGaps.length) steps.push(`Fill in ${audit.contextGaps.join(", ")} in ${context}, then run beforecode sync.`);
  else if (outdated) steps.push("Run beforecode sync to bring the files listed as out of date up to date.");

  if (audit.missing.length) {
    const count = plural(audit.missing.length, "missing document");
    if (project.savedType === audit.type) steps.push(`Run beforecode init to add ${count}.`);
    else if (project.hasContext) steps.push(`To plan a "${audit.type}" project, change the Project Type in ${context}, then run beforecode init to add ${count}.`);
    else steps.push(`Run beforecode init --type ${audit.type} to add ${count}.`);
  }
  if (audit.openQuestions) {
    steps.push(`Answer ${plural(audit.openQuestions, "open question")} in ${project.path(QUESTIONS_FILE)}. Write "Answer: ..." below a question, or tick its box.`);
  }
  const open = audit.documents.filter((doc) => doc.required && doc.file).flatMap((doc) => doc.sections);
  if (open.some((section) => section.status !== "done" && !(section.fromContext && project.hasContext))) {
    steps.push("Fill in the other sections listed above. Write N/A where one does not apply.");
  }

  if (handoff.agents === "other") steps.push("Run beforecode handoff --merge to add the plan to your AGENTS.md.");
  else if (handoff.agents === "none" || handoff.handoff !== "plan") steps.push("Run beforecode handoff before an AI agent starts coding.");
  return steps.length ? steps : ["Nothing. The plan is ready to build."];
}

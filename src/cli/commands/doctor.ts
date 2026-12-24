import type { ProjectAudit } from "../../core/audit.js";
import { BeforeCodeError } from "../../errors.js";
import { plural } from "../../core/text.js";
import type { Project } from "../../workspace/project.js";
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
    const steps = nextSteps(audit, project, outdated.length > 0, handoff.agents && handoff.handoff);

    const text = [`${audit.label}: ${audit.score}% ready`, verdict(audit)];
    const weak = audit.documents.filter((doc) => doc.file && doc.score < 100);
    for (const doc of weak) {
      text.push("", `${doc.file}  ${doc.score}%${doc.required ? "" : "  (optional, not in the score)"}`);
      for (const section of doc.sections) {
        if (section.status !== "done") text.push(`  - ${section.title}: ${LABELS[section.status]}`);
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
  if (!project.hasContext) return [];
  try {
    const { report } = await project.sync({ dryRun: true });
    return report.updated.map((item) => item.file);
  } catch (error) {
    // A wrong project type in the context file is reported by sync itself.
    if (error instanceof BeforeCodeError && error.code === "UNKNOWN_NAME") return [`${project.docsPath}/00-project-context.md (${error.message})`];
    throw error;
  }
}

function nextSteps(audit: ProjectAudit, project: Project, outdated: boolean, hasHandoff: boolean): string[] {
  const steps: string[] = [];
  if (!project.hasConfig && !project.files.size) return ["Run beforecode start to capture the project context."];
  if (outdated) steps.push("Run beforecode sync to bring the files listed as out of date up to date.");
  if (audit.missing.length) steps.push(`Run beforecode init${project.config.projectType === audit.type ? "" : ` --type ${audit.type}`} to add ${plural(audit.missing.length, "missing document")}.`);
  if (audit.openQuestions) steps.push(`Answer ${plural(audit.openQuestions, "open question")} in ${project.docsPath}/01-open-questions.md.`);
  if (audit.documents.some((doc) => doc.required && doc.file && doc.score < 100)) steps.push("Fill in the sections listed above. Write N/A where one does not apply.");
  if (!hasHandoff) steps.push("Run beforecode handoff before an AI agent starts coding.");
  return steps.length ? steps : ["Nothing. The plan is ready to build."];
}

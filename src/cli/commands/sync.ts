import { CONTEXT_FILE } from "../../core/context.js";
import { notUsedText } from "../../core/problems.js";
import { QUESTIONS_FILE } from "../../core/questions.js";
import { comesFromQuestions } from "../../core/template.js";
import { plural } from "../../core/text.js";
import { flag, type Command } from "../command.js";
import { OPTIONS, openProject, sentence, writeData, writeReport } from "../shared.js";

export const sync: Command = {
  name: "sync",
  summary: "Carry changes of the project context into the other documents",
  usage: "beforecode sync [--dry-run]",
  maxPositionals: 0,
  options: { docs: OPTIONS.docs, "dry-run": OPTIONS["dry-run"] },
  examples: ["beforecode sync", "beforecode sync --dry-run"],
  async run(input) {
    const project = await openProject(input);
    const result = await project.sync({ dryRun: flag(input.values, "dry-run") });
    const { report } = result;
    const lines = result.changes.length ? writeReport(result) : [report.unmanaged.length ? "Nothing to update." : "Everything is already up to date."];
    if (report.moved.length) lines.push(`Moved ${plural(report.moved.length, "answer")} into ${project.path(CONTEXT_FILE)}: ${report.moved.join(", ")}`);
    if (report.settled.length) lines.push(`Ticked ${plural(report.settled.length, "question")} that the context now answers`);
    if (report.reopened.length) lines.push(`Opened ${plural(report.reopened.length, "question")} again, because the context no longer answers ${report.reopened.length === 1 ? "it" : "them"}`);
    if (report.kept.length) {
      lines.push("", "Left alone because you edited them:");
      lines.push(...report.kept.map(({ file, blocks }) => `- ${file}: ${blocks.join(", ")}`));
      const blocks = report.kept.flatMap((item) => item.blocks);
      const sources = [...(blocks.every(comesFromQuestions) ? [] : [CONTEXT_FILE]), ...(blocks.some(comesFromQuestions) ? [QUESTIONS_FILE] : [])];
      lines.push(`To take the value from ${sources.map((name) => project.path(name)).join(" or ")} again, delete the text between the two markers and run sync.`);
    }
    if (report.notes.length) lines.push("", "Please review:", ...report.notes.map((note) => `- ${note.file}: ${note.text}`));
    if (report.unmanaged.length) {
      lines.push("", "Sync cannot update these parts, because they have no BeforeCode markers. Check them by hand:");
      lines.push(...report.unmanaged.map(({ file, blocks }) => `- ${file}: ${blocks.join(", ")}`));
    }
    if (report.notUsed.length) lines.push("", sentence(notUsedText(report.notUsed, project.path(CONTEXT_FILE))));
    if (report.missing.length) lines.push("", `Missing documents: ${report.missing.join(", ")}. Run beforecode init to add them.`);
    return { text: lines, data: { ...writeData(result), ...report } };
  }
};

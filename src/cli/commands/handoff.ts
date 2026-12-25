import { flag, type Command } from "../command.js";
import { OPTIONS, openProject, verdict, writeData, writeReport } from "../shared.js";

export const handoff: Command = {
  name: "handoff",
  summary: "Write AGENTS.md and ai-handoff.md with the facts of this project",
  usage: "beforecode handoff [--merge] [options]",
  maxPositionals: 0,
  options: {
    merge: { type: "boolean", description: "Add the project plan to the end of an AGENTS.md you already have" },
    type: OPTIONS.type,
    docs: OPTIONS.docs,
    name: OPTIONS.name,
    force: OPTIONS.force,
    "dry-run": OPTIONS["dry-run"]
  },
  examples: ["beforecode handoff", "beforecode handoff --merge"],
  async run(input) {
    const project = await openProject(input);
    const result = await project.handoff({
      force: flag(input.values, "force"),
      merge: flag(input.values, "merge"),
      dryRun: flag(input.values, "dry-run")
    });
    const lines = writeReport({ ...result, skipped: [] });
    for (const path of result.skipped) {
      lines.push(
        result.edited.includes(path)
          ? `Kept ${path}: you edited the plan inside it. Move your lines below the end marker, delete the text between the markers, and run handoff again.`
          : `Kept ${path}: it has your own text. Use --merge to add the plan at the end, or --force to replace the file.`
      );
    }
    if (!lines.length) lines.push("The handoff is already up to date.");
    const audit = project.audit();
    if (!audit.ready) lines.push("", `The plan is ${audit.score}% complete. ${verdict(project, audit)}`);
    const claudeHint = await project.claudeHint();
    if (claudeHint) lines.push("", claudeHint);
    return { text: lines, data: { ...writeData(result), edited: result.edited, score: audit.score, ready: audit.ready, claudeHint } };
  }
};

import type { Command } from "../command.js";
import { OPTIONS, auditData, driftLines, gate, openProject, previewSync, verdict } from "../shared.js";

export const score: Command = {
  name: "score",
  summary: "Show readiness by area",
  usage: "beforecode score [--min-score <0-100>] [options]",
  maxPositionals: 0,
  options: { type: OPTIONS.type, docs: OPTIONS.docs, "min-score": OPTIONS["min-score"] },
  examples: ["beforecode score", "beforecode score --json"],
  async run(input) {
    const project = await openProject(input);
    const audit = project.audit();
    const { exitCode, lines } = gate(input.values, audit.score);
    const preview = await previewSync(project);
    const areas = Object.entries(audit.categories).map(([name, value]) => `${name[0]!.toUpperCase()}${name.slice(1)}: ${value}%`);
    return {
      text: [`Readiness of ${audit.label}`, "", ...areas, "", `Overall: ${audit.score}%`, verdict(project, audit), ...driftLines(preview), ...lines],
      data: { ...auditData(project, audit), outdated: preview.outdated, syncProblem: preview.syncProblem },
      exitCode
    };
  }
};

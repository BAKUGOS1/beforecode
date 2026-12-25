import type { Command } from "../command.js";
import { OPTIONS, auditData, gate, openProject, verdict } from "../shared.js";

export const check: Command = {
  name: "check",
  summary: "List the required documents and how complete each one is",
  usage: "beforecode check [--min-score <0-100>] [options]",
  maxPositionals: 0,
  options: { type: OPTIONS.type, docs: OPTIONS.docs, "min-score": OPTIONS["min-score"] },
  examples: ["beforecode check", "beforecode check --min-score 80"],
  async run(input) {
    const audit = (await openProject(input)).audit();
    const { exitCode, lines } = gate(input.values, audit.score);
    const rows = audit.documents.filter((doc) => doc.required).map((doc) => {
      const mark = !doc.file ? "✗" : doc.score === 100 ? "✓" : "!";
      return `${mark} ${doc.file ?? `${doc.template} (missing)`}${doc.file ? `  ${doc.score}%` : ""}`;
    });
    return {
      text: [`Documents for ${audit.label}`, "", ...rows, "", `Readiness: ${audit.score}%`, verdict(audit), ...lines],
      data: auditData(audit),
      exitCode
    };
  }
};

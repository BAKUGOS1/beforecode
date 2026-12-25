import type { ProjectAudit } from "../../core/audit.js";
import { plural } from "../../core/text.js";
import type { SyncPreview } from "../../workspace/project.js";
import { flag, type Command } from "../command.js";
import { OPTIONS, auditData, driftLines, findingLines, gate, openProject, verdict } from "../shared.js";

export const check: Command = {
  name: "check",
  summary: "List the required documents and how complete each one is",
  usage: "beforecode check [--strict] [--min-score <0-100>] [options]",
  maxPositionals: 0,
  options: {
    type: OPTIONS.type,
    docs: OPTIONS.docs,
    "min-score": OPTIONS["min-score"],
    strict: { type: "boolean", description: "Exit with code 1 when the plan is not ready, out of date or has a gap" }
  },
  examples: ["beforecode check", "beforecode check --strict", "beforecode check --min-score 80"],
  async run(input) {
    const project = await openProject(input);
    const audit = project.audit();
    const { exitCode, lines } = gate(input.values, audit.score);
    const preview = await project.previewSync();
    const strict = flag(input.values, "strict") ? strictReasons(audit, preview) : null;
    const rows = audit.documents.filter((doc) => doc.required).map((doc) => {
      const mark = !doc.file ? "✗" : doc.score === 100 ? "✓" : "!";
      return `${mark} ${doc.file ? project.path(doc.file) : `${doc.template} (missing)`}${doc.file ? `  ${doc.score}%` : ""}`;
    });
    const text = [`Documents for ${audit.label}`, "", ...rows, "", `Readiness: ${audit.score}%`, verdict(project, audit), ...driftLines(preview)];
    if (strict) {
      // The line above names every file that is out of date.
      text.push(...findingLines("Problems:", audit.problems), ...findingLines("Gaps:", audit.gaps.filter((gap) => gap.kind !== "outdated")), "");
      text.push(strict.length ? `Failed: ${strict.join(", ")}.` : "Passed: the plan is ready, up to date and has no gaps.");
    }
    return {
      text: [...text, ...lines],
      data: { ...auditData(project, audit), outdated: preview.outdated, syncProblem: preview.syncProblem, ...(strict ? { strict: { passed: !strict.length, reasons: strict } } : {}) },
      exitCode: strict?.length ? 1 : exitCode
    };
  }
};

function strictReasons(audit: ProjectAudit, { outdated, syncProblem }: SyncPreview): string[] {
  const gaps = audit.gaps.filter((gap) => gap.kind !== "outdated").length;
  return [
    ...(audit.ready ? [] : ["the plan is not ready"]),
    ...(syncProblem ? ["sync cannot run"] : []),
    ...(outdated.length ? [`${plural(outdated.length, "file")} out of date`] : []),
    ...(gaps ? [plural(gaps, "gap")] : [])
  ];
}

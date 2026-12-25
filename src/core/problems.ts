import type { DocumentAudit } from "./audit.js";
import { CONTEXT_FILE, parseContextDetails, type NotUsed, type ProjectContext } from "./context.js";
import { isUnknown, plainLine } from "./placeholder.js";
import { isMust, unpairedFeatures, type Requirement } from "./requirements.js";
import { syncDocument, type RequirementConflict } from "./template.js";
import { findCircle, type Trace } from "./trace.js";

/** Something that contradicts the plan or is missing from it. The plan is not ready while one is left. */
export interface Problem {
  kind: "removed-feature" | "unknown-id" | "circular-tasks" | "empty-section";
  message: string;
  /** The name of the file in the documentation folder. */
  file: string;
  /** One next step. */
  fix: string;
}

/** Something worth a look that does not block the start. Only `check --strict` fails on it. */
export interface Gap {
  kind: "outdated" | "no-criteria" | "no-test" | "no-task" | "not-in-context" | "no-requirement" | "not-used";
  message: string;
  file: string;
  fix: string;
}

/** How the documents compare with the project context. */
export interface Drift {
  outdated: string[];
  conflicts: (RequirementConflict & { file: string })[];
}

export function findDrift(names: string[], files: Map<string, string>, context: ProjectContext | null): Drift {
  const drift: Drift = { outdated: [], conflicts: [] };
  if (!context) return drift;
  for (const file of names) {
    const { updated, conflicts } = syncDocument(files.get(file) ?? "", context);
    if (updated.length) drift.outdated.push(file);
    drift.conflicts.push(...conflicts.map((conflict) => ({ ...conflict, file })));
  }
  return drift;
}

export function findProblems(documents: DocumentAudit[], trace: Trace, drift: Drift): Problem[] {
  const problems: Problem[] = drift.conflicts.map(({ id, feature, priority, file }) => ({
    kind: "removed-feature",
    message: `${name(id, feature)} is still ${isUnknown(priority) ? "planned" : plainLine(priority)}, but it is no longer in the project context`,
    file,
    fix: `Delete ${id || "that row"} in ${file}, or set its priority to Won't. If it still belongs in v1, add it to ${CONTEXT_FILE} again.`
  }));
  for (const { id, from, file } of trace.unknownRefs) {
    problems.push({ kind: "unknown-id", message: `${from} names ${id}, which does not exist`, file, fix: `Correct the id in ${file}, or add ${id}.` });
  }
  const circle = findCircle(trace.tasks);
  if (circle) {
    const { file } = trace.tasks.find((task) => task.id === circle[0])!;
    problems.push({ kind: "circular-tasks", message: `these tasks wait for each other: ${some(circle, 8, " -> ")}`, file, fix: `Remove one of these ids from the "Depends on" column in ${file}.` });
  }
  for (const { file, required, sections } of documents) {
    const open = required && file ? sections.filter((section) => section.required && (section.status === "empty" || section.status === "missing")) : [];
    if (!open.length) continue;
    problems.push({ kind: "empty-section", message: `${file} says nothing yet about ${open.map((section) => section.title).join(", ")}`, file: file!, fix: `Fill in ${open[0]!.title} in ${open[0]!.fromContext ? CONTEXT_FILE : file}, or write N/A there.` });
  }
  return problems;
}

export function findGaps(documents: DocumentAudit[], trace: Trace, drift: Drift, context: ProjectContext | null, contextFile: string): Gap[] {
  const gaps: Gap[] = drift.outdated.map((file) => ({ kind: "outdated", message: `${file} is behind the project context`, file, fix: "Run beforecode sync." }));
  const planned = plannedRequirements(trace, drift);
  const must = planned.filter((item) => isMust(item.priority));
  const file = trace.requirements[0]?.file ?? "";
  const add = (kind: Gap["kind"], items: Requirement[], message: (names: string) => string, where: string, fix: string) => {
    if (items.length) gaps.push({ kind, message: message(some(items.map((item) => item.id || item.text))), file: where, fix });
  };

  add("no-criteria", must.filter((item) => isUnknown(item.criteria)), (names) => `no acceptance criteria for ${names}`, file, `Write in ${file} how to check that it works.`);
  // A row without an id cannot be named, so a missing link says nothing about it.
  const named = must.filter((item) => item.id);
  const home = (template: string[], fallback: string) => documents.find((doc) => doc.file && template.includes(doc.template))?.file ?? fallback;
  const testFile = trace.tests[0]?.file ?? home(["qa-test-plan"], file);
  const taskFile = trace.tasks[0]?.file ?? home(["build-plan", "implementation-plan"], file);
  if (trace.testsTraceable) add("no-test", named.filter((item) => !item.tests.length), (names) => `no test names ${names}`, testFile, `Put the id in the Requirement column of a test in ${testFile}.`);
  if (trace.tasksTraceable) add("no-task", named.filter((item) => !item.tasks.length), (names) => `no task names ${names}`, taskFile, `Put the id in the Requirement column of a task in ${taskFile}.`);

  if (context && file && !drift.outdated.includes(file)) {
    const { rows, features } = unpairedFeatures(planned, context.features);
    add("not-in-context", rows, (names) => `not an MVP feature in the project context: ${names}`, file, `Add it to ${CONTEXT_FILE} and run beforecode sync, or set its priority to Later.`);
    if (features.length) gaps.push({ kind: "no-requirement", message: `no row in ${file} for ${some(features)}`, file, fix: `Add a row for it, or move it out of the MVP features in ${CONTEXT_FILE}.` });
  }

  const { notUsed } = parseContextDetails(contextFile);
  if (context && notUsed.length) gaps.push({ kind: "not-used", ...notUsedText(notUsed, CONTEXT_FILE), file: CONTEXT_FILE });
  return gaps;
}

/** Names the parts of the context file that reach no other document. */
export function notUsedText(notUsed: NotUsed[], path: string): Pick<Gap, "message" | "fix"> {
  const names = [...new Set(notUsed.map(({ section }) => `"${section}"`))];
  return { message: `not used from ${path}: ${some(names)}`, fix: "Move that text below a heading that BeforeCode reads, or into a document of its own." };
}

/** The requirements without the ones whose feature was taken out of the context. */
export function plannedRequirements(trace: Trace, drift: Drift): Trace["requirements"] {
  const removed = new Set(drift.conflicts.map(({ file, id, feature }) => [file, id, feature].join("\n")));
  return trace.requirements.filter(({ file, id, text }) => !removed.has([file, id, text].join("\n")));
}

function name(id: string, text: string): string {
  return id ? `${id} "${text}"` : `"${text}"`;
}

/** "FR-001, FR-002 and 7 more" */
export function some(items: string[], limit = 6, separator = ", "): string {
  const rest = items.length - limit;
  return rest > 0 ? `${items.slice(0, limit).join(separator)} and ${rest} more` : items.join(separator);
}

import type { DocumentAudit, SectionAudit } from "./audit.js";
import { CONTEXT_FILE, parseContextDetails, type NotUsed, type ProjectContext } from "./context.js";
import { isDecided, isUnknown, plainLine } from "./placeholder.js";
import { QUESTIONS_FILE, type Answers } from "./questions.js";
import { isMust, textKey, type Requirement } from "./requirements.js";
import type { Scope } from "./scope.js";
import { syncDocument, type RequirementConflict, type Reworded } from "./template.js";
import { groupBy } from "./text.js";
import { findCircle, idKey, isReadableId, type Trace } from "./trace.js";

/** Something that contradicts the plan or is missing from it. The plan is not ready while one is left. */
export interface Problem {
  kind: "removed-feature" | "out-of-scope" | "unknown-id" | "circular-tasks" | "empty-section";
  message: string;
  /** The file to open, such as docs/04-prd.md. */
  file: string;
  /** One next step. */
  fix: string;
}

/** Something worth a look that does not block the start. Only `check --strict` fails on it. */
export interface Gap {
  kind: "outdated" | "no-criteria" | "no-test" | "no-task" | "undecided" | "duplicate-id" | "not-in-context" | "no-requirement" | "not-used";
  message: string;
  file: string;
  fix: string;
}

/** How the documents compare with the project context. */
export interface Drift {
  outdated: string[];
  conflicts: (RequirementConflict & { file: string })[];
  reworded: (Reworded & { file: string })[];
}

export interface Findings {
  documents: DocumentAudit[];
  trace: Trace;
  drift: Drift;
  scope: Scope;
  context: ProjectContext | null;
  /** The text of the context file. */
  contextFile: string;
  /** Turns the name of a document into the path that people see. */
  path: (name: string) => string;
}

export function findDrift(names: string[], files: Map<string, string>, context: ProjectContext | null, answers: Answers): Drift {
  const drift: Drift = { outdated: [], conflicts: [], reworded: [] };
  if (!context) return drift;
  for (const file of names) {
    const { updated, conflicts, reworded } = syncDocument(files.get(file) ?? "", context, answers);
    if (updated.length) drift.outdated.push(file);
    drift.conflicts.push(...conflicts.map((conflict) => ({ ...conflict, file })));
    if (reworded) drift.reworded.push({ ...reworded, file });
  }
  return drift;
}

export function findProblems({ documents, trace, drift, scope, context, path }: Findings): Problem[] {
  const contextPath = path(CONTEXT_FILE);
  // Won't comes first: a deleted id can be given out again, and then its old tasks belong to another feature.
  const settle = (row: string, file: string) => `Set the priority of ${row} to Won't in ${path(file)}, or delete the row if no task or test names it.`;
  const problems: Problem[] = drift.conflicts.map(({ id, feature, priority, file }) => ({
    kind: "removed-feature",
    message: `${name(id, feature)} is still ${planned(priority)}, but it is no longer in the project context`,
    file: path(file),
    fix: `${settle(id || "that row", file)} If it still belongs in v1, add it to ${contextPath} again.`
  }));
  for (const { features, rows, file } of drift.reworded) {
    problems.push({
      kind: "removed-feature",
      message: `${some(features.map((feature) => `"${feature}"`))} ${features.length > 1 ? "are" : "is"} out of scope now, but ${some(rows.map(({ id, feature }) => name(id, feature)), 6, " or ")} may still describe it`,
      file: path(file),
      fix: `${settle("that row", file)} If the row is something else, add it to the MVP features in ${contextPath}.`
    });
  }
  for (const { row, item } of scope.excluded) {
    problems.push({
      kind: "out-of-scope",
      message: `${name(row.id, row.text)} is ${planned(row.priority)}, but ${textKey(item) === textKey(row.text) ? "it" : `"${item}"`} is out of scope in the project context`,
      file: path(row.file),
      fix: `${settle(row.id || "that row", row.file)} If it belongs in v1, change ${contextPath}.`
    });
  }
  const hasRows = trace.requirements.length + trace.undecided.length > 0;
  for (const { id, from, file } of trace.unknownRefs) {
    const add = hasRows || !/^FR/i.test(id) ? `or add ${id}.` : `or give the plan requirements with ids. ${firstRequirement(documents, path).fix}`;
    problems.push({ kind: "unknown-id", message: `${from} names ${id}, which does not exist`, file: path(file), fix: `Correct the id in ${path(file)}, ${add}` });
  }
  const circle = findCircle(trace.tasks);
  if (circle) {
    const file = path(circle[0]!.file);
    problems.push({ kind: "circular-tasks", message: `these tasks wait for each other: ${some(circle.map((task) => task.id), 8, " -> ")}`, file, fix: `Remove one of these ids from the "Depends on" column in ${file}.` });
  }

  const empty = documents.flatMap(({ file, required, sections }) =>
    required && file ? sections.filter((section) => section.required && (section.status === "empty" || section.status === "missing")).map((section) => ({ title: section.title, file, ...howToFill(section, path(file), context !== null, path) })) : []);
  // One empty heading in the context can leave a section empty in several documents. It is one thing to fix.
  for (const sections of groupBy(empty, ({ where, fix }) => fix ?? where).values()) {
    const { where, fix } = sections[0]!;
    const titles = [...new Set(sections.map((section) => section.title))].join(", ");
    const files = [...new Set(sections.map((section) => path(section.file)))].join(" and ");
    problems.push({ kind: "empty-section", message: `nothing is written about ${titles} in ${files}`, file: where, fix: fix ?? `Fill in ${titles} in ${where}, or write N/A there.` });
  }
  return problems;
}

/** Where the text of an empty section comes from. Without a `fix`, the person writes it into the document itself. */
export function howToFill({ contextHeading, fromQuestions, fromType }: SectionAudit, file: string, hasContext: boolean, path: (name: string) => string): { where: string; fix?: string } {
  if (contextHeading && hasContext) {
    const where = path(CONTEXT_FILE);
    return { where, fix: `Fill in "${contextHeading}" in ${where}, or write N/A there. Then run beforecode sync.` };
  }
  if (fromQuestions) {
    const where = path(QUESTIONS_FILE);
    return { where, fix: `Answer the open questions in ${where}, then run beforecode sync.` };
  }
  return fromType && hasContext ? { where: file, fix: "Run beforecode init to add what this project type asks for." } : { where: file };
}

/** Where a plan that has no requirement with an id gets its first one. */
function firstRequirement(documents: DocumentAudit[], path: Findings["path"]): Pick<Gap, "file" | "fix"> {
  const prd = documents.find((doc) => doc.file && doc.template === "prd")?.file;
  if (prd) return { file: path(prd), fix: `Add a table with the columns ID, Requirement, Priority and Acceptance Criteria to ${path(prd)}, and number the features FR-001, FR-002 and so on.` };
  const lacksTable = documents.some((doc) => doc.file && doc.sections.some((section) => section.status === "missing" && section.fromType));
  return { file: path(CONTEXT_FILE), fix: lacksTable ? "Run beforecode init to add what this project type asks for." : "Run beforecode add prd. It has a row for each feature." };
}

export function findGaps({ documents, trace, drift, scope, context, contextFile, path }: Findings): Gap[] {
  const contextPath = path(CONTEXT_FILE);
  const gaps: Gap[] = drift.outdated.map((file) => ({ kind: "outdated", message: `${path(file)} is behind the project context`, file: path(file), fix: "Run beforecode sync." }));
  const must = scope.build.filter((item) => isMust(item.priority));
  const source = trace.requirements[0]?.file ?? "";
  const file = path(source);
  const add = (kind: Gap["kind"], items: Requirement[], message: (names: string) => string, where: string, fix: string) => {
    if (items.length) gaps.push({ kind, message: message(some(items.map((item) => item.id || item.text))), file: where, fix });
  };

  add("no-criteria", must.filter((item) => isUnknown(item.criteria)), (names) => `no acceptance criteria for ${names}`, file, `Write in ${file} how to check that it works.`);
  // A row without a readable id cannot be named, so a missing link says nothing about it.
  const named = must.filter((item) => isReadableId(item.id));
  const home = (kind: string, templates: string[], first?: string) => {
    const name = first ?? documents.find((doc) => doc.file && templates.includes(doc.template))?.file;
    return name ? { where: path(name), fix: `Put the id in the Requirement column of a ${kind} in ${path(name)}.` } : { where: file, fix: `Run beforecode add ${templates[0]}, then write a ${kind} with the id in its Requirement column.` };
  };
  const test = home("test", ["qa-test-plan"], trace.tests[0]?.file);
  const task = home("task", ["build-plan", "implementation-plan"], trace.tasks[0]?.file);
  if (trace.testsTraceable) add("no-test", named.filter((item) => !item.tests.length), (names) => `no test names ${names}`, test.where, test.fix);
  const idle = named.filter((item) => !item.tasks.length);
  if (trace.tasksTraceable) add("no-task", idle, (names) => `no task names ${names}`, task.where, task.fix);
  if (!trace.tasks.length && !idle.length && documents.some((doc) => doc.file)) gaps.push({ kind: "no-task", message: "no task is written yet", file: task.where, fix: "Run beforecode next --task to see where the first one belongs." });

  // A row that waits for a later version settles its feature too.
  const rows = new Set(trace.undecided.map((item) => textKey(item.text)));
  const undecided = [...scope.undecided.map((item) => name(item.id, item.text || "TBD")), ...(context?.features ?? []).filter((item) => !isDecided(item) && !rows.has(textKey(item))).map((item) => `"${item}"`)];
  if (undecided.length) gaps.push({ kind: "undecided", message: `not decided yet: ${some(undecided)}`, file: scope.undecided.length ? path(scope.undecided[0]!.file) : contextPath, fix: `Write what is decided in ${contextPath} and in the requirement, or set the priority to Later.` });

  const repeated = [trace.requirements, trace.tasks].flatMap((rows) => [...groupBy<{ id: string; file: string }>(rows.filter((row) => row.id), (row) => idKey(row.id)).values()]).filter((rows) => rows.length > 1);
  if (repeated.length) {
    gaps.push({ kind: "duplicate-id", message: `more than one row has the id ${some(repeated.map((rows) => rows[0]!.id))}`, file: path(repeated[0]![1]!.file), fix: "Give each row an id of its own, and correct the rows that name it." });
  }

  if (context?.features.some(isDecided) && !trace.requirements.length && !trace.undecided.length && !drift.outdated.length) {
    gaps.push({ kind: "no-requirement", message: "no requirement has an id yet, so no test and no task can name one", ...firstRequirement(documents, path) });
  }
  if (context && source && !drift.outdated.includes(source)) {
    const isRenamed = scope.missing.length ? "If it is one of the features without a row, use the same words for both. If not, add" : "Add";
    add("not-in-context", scope.extra, (names) => `not an MVP feature in the project context: ${names}`, file, `${isRenamed} it to ${contextPath} and run beforecode sync, or set its priority to Later.`);
    if (scope.missing.length) gaps.push({ kind: "no-requirement", message: `no row in ${file} for ${some(scope.missing)}`, file, fix: `Add a row for it, or use the same words in ${contextPath} and in its row.` });
  }

  const { notUsed } = parseContextDetails(contextFile);
  if (context && notUsed.length) gaps.push({ kind: "not-used", ...notUsedText(notUsed, contextPath), file: contextPath });
  return gaps;
}

/** Names the parts of the context file that reach no other document. */
export function notUsedText(notUsed: NotUsed[], path: string): Pick<Gap, "message" | "fix"> {
  const names = [...new Set(notUsed.map(({ section }) => `"${section}"`))];
  return { message: `not used from ${path}: ${some(names)}`, fix: "Move that text below a heading that BeforeCode reads, or into a document of its own." };
}

function planned(priority: string): string {
  return isUnknown(priority) ? "planned" : plainLine(priority);
}

function name(id: string, text: string): string {
  return id ? `${id} "${text}"` : `"${text}"`;
}

/** "FR-001, FR-002 and 7 more" */
export function some(items: string[], limit = 6, separator = ", "): string {
  const rest = items.length - limit;
  return rest > 0 ? `${items.slice(0, limit).join(separator)} and ${rest} more` : items.join(separator);
}

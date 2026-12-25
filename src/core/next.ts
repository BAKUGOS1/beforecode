import type { DocumentAudit, ProjectAudit, SectionAudit } from "./audit.js";
import { CONTEXT_FILE } from "./context.js";
import { FIELDS } from "./headings.js";
import { headingKey, linesToText, parseHeading, parseOutline, scanLines, stripComments } from "./markdown.js";
import type { TemplateSpec } from "./pack.js";
import { hasPlaceholder, isDecided, isUnknown, plainLine } from "./placeholder.js";
import { howToFill, some } from "./problems.js";
import { QUESTIONS, QUESTIONS_FILE } from "./questions.js";
import { isMust } from "./requirements.js";
import { groupBy, plural, squash } from "./text.js";
import { idKey, isHandoffFile, isReadableId, readTables, taskFinder, tasksWithId, type TracedRequirement, type TracedTask, type TracedTest } from "./trace.js";

/** What every step has, so an agent can always read `message` and `how`. */
interface Step {
  /** What is next, in one sentence without a full stop. */
  message: string;
  /** What to do about it. */
  how: string;
  /** The file to open, or null. */
  file: string | null;
  /** Parts of the plan for a planning step, otherwise tasks that are marked done. */
  progress: { done: number; total: number };
}

/** The plan is not ready or its documents do not agree, and this is the most valuable thing to write or decide. */
export interface PlanStep extends Step {
  kind: "plan";
  reason: "start" | "contradiction" | "sync" | "context" | "question" | "document" | "section";
  heading: string | null;
  /** The line to look at, counted from 1. */
  line: number | null;
  /** What belongs there, in the words of the template. */
  hint: string | null;
}

export interface TaskStep extends Step {
  kind: "task";
  task: TracedTask;
  requirements: TracedRequirement[];
  /** Tests that must pass when this task is done. */
  tests: TracedTest[];
  /** Tests that also need another open task, so this task can show only a part of them. */
  laterTests: TracedTest[];
  /** The requirements that other open tasks work on too, with these tasks. */
  shared: { id: string; tasks: string[] }[];
  commands: string[];
  /** Questions that nobody has answered yet. */
  questions: string[];
  /** What is worth knowing before the work starts. */
  reminders: string[];
}

/** No task is left, but something still needs one. */
export interface WriteTaskStep extends Step {
  kind: "write-task";
  /** Null when the plan has no task at all and no requirement asks for one. */
  requirement: TracedRequirement | null;
}

/** Why a task cannot start, with one next step. */
export interface Waiting {
  id: string;
  message: string;
  file: string;
  fix: string;
}

/** Tasks are left, but none of them can start. Nothing is chosen. */
export interface BlockedStep extends Step {
  kind: "blocked";
  waiting: Waiting[];
}

/** Every task is marked done. That says nothing about the code, so this is what a person still has to check. */
export interface VerifyStep extends Step {
  kind: "verify";
  requirements: TracedRequirement[];
  tests: TracedTest[];
  commands: string[];
  /** What the person wanted to test by hand. */
  manual: string | null;
  reminders: string[];
}

export type NextStep = PlanStep | TaskStep | WriteTaskStep | BlockedStep | VerifyStep;

export interface NextInput {
  audit: ProjectAudit;
  /** Documentation files: name to content. */
  files: Map<string, string>;
  commands: string[];
  hasContext: boolean;
  /** The type in the context file when no pack knows it. */
  unknownType: string | null;
  template: (name: string) => TemplateSpec;
  path: (name: string) => string;
  /** Choose a task, although the plan is not ready. */
  task?: boolean | undefined;
  /** The paths that sync would change now. Without them, the documents that the audit found behind the context. */
  outdated?: string[] | undefined;
  /** Why sync cannot run. */
  syncProblem?: string | null | undefined;
}

/** The one next thing to do. The audit has found everything already, so this only chooses. */
export function nextStep(input: NextInput): NextStep {
  if (!input.files.size) {
    return { kind: "plan", reason: "start", message: "there is no plan yet", how: "Run beforecode start.", file: null, heading: null, line: null, hint: null, progress: { done: 0, total: 0 } };
  }
  // A plan can be ready while a new feature waits for sync. Then the tasks do not show all that is left.
  return input.task || (input.audit.ready && !syncGap(input)) ? buildStep(input) : planStep(input);
}

// ---------------------------------------------------------------- planning

type Gap = Pick<PlanStep, "reason" | "message" | "how" | "file"> & Partial<Pick<PlanStep, "heading" | "line" | "hint">>;

/** Sync comes first, because it can solve a contradiction or show its other half. More text on top of a contradiction is wasted, so that comes next. */
function planStep(input: NextInput): PlanStep {
  const gap = syncGap(input) ?? contradiction(input) ?? contextGap(input) ?? questionGap(input) ?? documentGap(input) ?? sectionGap(input);
  return asPlanStep(gap ?? { reason: "section", message: "the plan is not ready yet", how: "Run beforecode doctor to see why.", file: null }, input);
}

function asPlanStep(gap: Gap, { audit }: NextInput): PlanStep {
  return { kind: "plan", heading: null, line: null, hint: null, ...gap, progress: planProgress(audit) };
}

/** One part is a section of a required document, a document that is missing, or a question. */
function planProgress({ documents, questions }: ProjectAudit): Step["progress"] {
  const required = documents.filter((doc) => doc.required);
  const parts = [
    ...required.flatMap((doc) => (doc.file ? doc.sections.map((section) => section.status === "done") : [false])),
    ...questions.map((question) => question.answered)
  ];
  return { done: parts.filter(Boolean).length, total: parts.length };
}

function contradiction({ audit }: NextInput): Gap | null {
  const problem = audit.problems.find(({ kind }) => kind !== "empty-section");
  return problem ? { reason: "contradiction", message: problem.message, how: problem.fix, file: problem.file } : null;
}

/** Until sync has run, a section can look empty although its text is in the context already. */
function syncGap({ audit, syncProblem, outdated = audit.gaps.filter((gap) => gap.kind === "outdated").map((gap) => gap.file) }: NextInput): Gap | null {
  if (syncProblem) return { reason: "sync", message: syncProblem.replace(/\.$/, ""), how: "Solve this first. The other documents wait for it.", file: null };
  // The handoff files repeat the plan. They change with every edit and hide nothing.
  const documents = outdated.filter((file) => /\.md$/i.test(file) && !isHandoffFile(file) && !/(?:^|\/)AGENTS\.md$/.test(file));
  if (!documents.length) return null;
  return { reason: "sync", message: `${some(documents)} ${documents.length > 1 ? "are" : "is"} out of date`, how: "Run beforecode sync.", file: documents[0]! };
}

/** A feature without a row. Sync does not add it again when somebody deleted or rewrote its row. */
function featureGap({ audit }: NextInput): Gap | null {
  const gap = audit.gaps.find(({ kind }) => kind === "no-requirement");
  return gap ? { reason: "contradiction", message: gap.message, how: gap.fix, file: gap.file } : null;
}

function contextGap({ audit, files, hasContext, unknownType, path }: NextInput): Gap | null {
  const file = path(CONTEXT_FILE);
  if (!hasContext) return { reason: "start", message: "there is no project context yet", how: "Run beforecode start. Your existing documents are kept.", file };
  const heading = audit.contextGaps[0];
  if (heading === undefined) return null;
  const line = openLine(files.get(CONTEXT_FILE)!, heading);
  if (unknownType) return { reason: "context", message: `the Project Type "${unknownType}" is not known`, how: `Change it in ${file}. Run beforecode list types to see the names.`, file, heading, line };
  const field = FIELDS.find(({ title }) => title === heading)?.key;
  const hint = QUESTIONS.find((question) => question.field === field)?.text ?? null;
  return { reason: "context", message: `${heading} is not decided in ${file}`, how: `Write it below "${heading}" in ${file}, then run beforecode sync.`, file, heading, line, hint };
}

function questionGap({ audit, files, path }: NextInput): Gap | null {
  const question = audit.questions.find(({ answered }) => !answered);
  if (!question) return null;
  const file = path(QUESTIONS_FILE);
  const lines = stripComments(scanLines(files.get(QUESTIONS_FILE) ?? ""));
  const at = lines.findIndex((line) => !line.code && squash(line.text).includes(question.text));
  const group = lines.slice(0, Math.max(at, 0)).map(parseHeading).findLast((heading) => heading !== null);
  return {
    reason: "question",
    message: `an open question: ${question.text}`,
    how: `Write the answer after "Answer:" in ${file}, then run beforecode sync. If a document has the answer already, tick the box and name that document.`,
    file,
    heading: group?.title ?? null,
    line: at === -1 ? null : at + 1
  };
}

function documentGap({ audit, template }: NextInput): Gap | null {
  const name = audit.missing[0];
  if (name === undefined) return null;
  return { reason: "document", message: `the document "${template(name).title}" is missing`, how: "Run beforecode init to add what is missing.", file: null };
}

/** The first empty section that the plan needs. After those, the first one that is not finished. */
function sectionGap(input: NextInput): Gap | null {
  const open = input.audit.documents.filter((doc) => doc.required && doc.file).flatMap((doc) => doc.sections.filter(({ status }) => status !== "done").map((section) => ({ doc, section })));
  const found = open.find(({ section }) => section.required && section.status !== "partial") ?? open[0];
  return found ? describeSection(found.doc, found.section, input) : null;
}

function describeSection(doc: DocumentAudit, section: SectionAudit, { files, hasContext, template, path }: NextInput): Gap {
  const { title, status, similar, contextHeading } = section;
  const file = path(doc.file!);
  const hint = templateHint(template(doc.template), title);
  const line = openLine(files.get(doc.file!) ?? "", title);
  const place = { reason: "section" as const, file, heading: title, line, hint };
  if (status === "partial") return { ...place, message: `"${title}" is not finished in ${file}`, how: "Decide what is still TBD or empty there. Write N/A where something does not apply." };

  const { where, fix } = howToFill(section, file, hasContext, path);
  const message = `"${title}" is ${status} in ${file}`;
  if (fix) {
    const heading = contextHeading && where === path(CONTEXT_FILE) ? contextHeading : title;
    return { ...place, message, how: fix, file: where, heading, line: where === file ? line : openLine(files.get(CONTEXT_FILE) ?? "", heading) };
  }
  if (status === "missing") {
    return { ...place, message, how: `Add the heading "## ${title}" and write below it, or write N/A there.${similar ? ` If "${similar}" is meant for it, rename that heading.` : ""}` };
  }
  return { ...place, message, how: `Write it below "${title}", or write N/A if it does not apply.` };
}

/** The comment that stands in the template below this heading, or below another name of it. */
function templateHint({ content, required }: TemplateSpec, title: string): string | null {
  const names = new Set([title, ...(required.find((group) => group.some((name) => headingKey(name) === headingKey(title))) ?? [])].map(headingKey));
  const section = parseOutline(content).sections.find((item) => names.has(headingKey(item.title)));
  return section ? squash(/<!--([\s\S]*?)-->/.exec(linesToText(section.lines))?.[1] ?? "") || null : null;
}

/** The first line below a heading that still holds a placeholder, or else the heading itself. */
function openLine(markdown: string, title: string): number | null {
  const lines = stripComments(scanLines(markdown));
  const start = lines.findIndex((line) => headingKey(parseHeading(line)?.title ?? "") === headingKey(title));
  if (start === -1) return null;
  const { level } = parseHeading(lines[start]!)!;
  const length = lines.slice(start + 1).findIndex((line) => (parseHeading(line)?.level ?? 7) <= level);
  const own = lines.slice(start + 1, length === -1 ? undefined : start + 1 + length);
  // TODO in a cell of its own is the status of a task and not a gap.
  const open = own.findIndex((line) => hasPlaceholder(line.text.replace(/\|\s*TODO\s*(?=\|)/gi, "|")));
  return open === -1 ? start + 1 : start + 2 + open;
}

// ---------------------------------------------------------------- building

const DONE_WORDS = "(?:done|completed?|finished|shipped|closed|merged|verified|released|deployed)(?![\\p{L}\\p{N}])";
const DONE = new RegExp(`(?<![\\p{L}\\p{N}])${DONE_WORDS}|[✅✔☑✓]\\uFE0F?|\\[x\\]`, "giu");
const STARTS_DONE = new RegExp(`^[^\\p{L}\\p{N}]*${DONE_WORDS}`, "iu");
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** What may stand next to "Done" without a doubt: a date, a pull request, a version, a commit or a link. */
const NEUTRAL = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[
  "20\\d\\d(?:-\\d\\d-\\d\\d)?|\\d{1,2}[./]\\d{1,2}[./]\\d{2,4}",
  `\\d{1,2}(?:st|nd|rd|th)?\\s${MONTH}|${MONTH}(?:\\s\\d{1,2}(?:st|nd|rd|th)?)?`,
  "(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|yesterday",
  "(?:PR|MR|pull request|version|v)\\s?#?\\d+(?:\\.\\d+){0,3}|#\\d+",
  "(?:commit\\s)?(?=[a-f]*\\d)[0-9a-f]{7,40}",
  "https?://\\S+|100\\s?%|on|in|and|[🎉🟢]"
].join("|")})(?![\\p{L}\\p{N}%])`, "giu");

/** True when someone marked the task done. "Done (tests failing)" and "Done 50%" are not, so any other word leaves a doubt. */
export function isMarkedDone({ status }: Pick<TracedTask, "status">): boolean {
  if (/~~|\[\s?\]/.test(status)) return false;
  const text = plainLine(status).replace(NEUTRAL, " ");
  return text.search(DONE) !== -1 && !/[^\s\p{P}]|[?%]/u.test(text.replace(DONE, " "));
}

/** Nobody plans to do it in v1. Docs/cli-usage.md lists these words. "Backlog" and "Not yet" are still to do. */
function isDropped({ status }: TracedTask): boolean {
  return /^[^\p{L}\p{N}]*(?:cancell?ed|dropped|skipped|won['’]?t(?: (?:do|have|fix))?|later|(?:phase|version|v) ?(?:[2-9]|two|three)|v1\.[1-9]|obsolete|removed|deferred|postponed|parked|out of scope|not (?:needed|planned|in (?:v1|scope|(?:the )?mvp))(?! yet)|(?:after|post)[ -](?:the )?(?:launch|mvp|v1)|next (?:release|version|phase)|future|nice[ -]to[ -]haves?|n\/a)(?![\p{L}\p{N}])/iu.test(plainLine(status));
}

function isParked({ status }: TracedTask): boolean {
  return /^[^\p{L}\p{N}]*(?:blocked|on hold|paused|waiting)/iu.test(plainLine(status));
}

interface Tasks {
  /** What still has to be done for v1, in the order of the table. */
  open: TracedTask[];
  done: TracedTask[];
  /** Only for requirements that are not in v1. */
  leftOut: TracedTask[];
  /** Left out because of their own status, such as "Cancelled". */
  dropped: TracedTask[];
  /** Why this task cannot start, although no other open task is in its way. */
  reason: (task: TracedTask) => Waiting | null;
  canStart: (task: TracedTask) => boolean;
}

function sortTasks({ audit: { trace, scope }, path }: NextInput): Tasks {
  const [build, unclear] = [scope.build, scope.unclear].map((rows) => new Set(rows.map((row) => row.id)));
  const needed = taskFinder(trace.tasks);
  const missing = new Set(trace.unknownRefs.map((ref) => idKey(ref.id)));
  const undecided = new Set(scope.undecided.map((row) => row.id));
  const isInBuild = (task: TracedTask) => !(task.requirements.length + task.undecided.length) || task.requirements.some((id) => build!.has(id));
  const isUnclear = (task: TracedTask) => !isInBuild(task) && task.requirements.some((id) => unclear!.has(id));
  const waitsForDecision = (task: TracedTask) => !isInBuild(task) && task.undecided.some((id) => undecided.has(id));
  const isLeftOut = (task: TracedTask) => !isInBuild(task) && !isUnclear(task) && !waitsForDecision(task);

  const reason = (task: TracedTask): Waiting | null => {
    const { id, dependsOn, status, requirements } = task;
    const file = path(task.file);
    const why = (message: string, fix: string): Waiting => ({ id, message, file, fix });
    if (isParked(task)) return why(`${id} has the status "${plainLine(status).trim()}"`, `Solve what stops it, then change its status in ${file}.`);
    if (isUnclear(task)) return why(`${id} is for ${some(requirements)}, and nobody has decided whether that belongs to v1`, "Ask, then correct the priority or the project context.");
    if (waitsForDecision(task)) return why(`${id} is for ${some(task.undecided)}, and that is not decided yet`, `Ask, then write the answer in ${path(CONTEXT_FILE)} and in the requirement.`);
    const cell = `the "Depends on" cell of ${id} in ${file}`;
    for (const need of dependsOn) {
      const found = needed(need, task);
      if (!found.length && missing.has(idKey(need))) return why(`${id} waits for ${need}, which does not exist`, `Correct ${cell}, or add a row for ${need}.`);
      if (!found.length) return why(`${id} waits for ${need}, and nobody has written what ${need} is`, `Write the task text of ${need}, or correct ${cell}.`);
      if (found.some((item) => !isMarkedDone(item) && (isDropped(item) || isLeftOut(item)))) return why(`${id} waits for ${need}, which is not planned any more`, `Correct ${cell}, or plan ${need} again.`);
    }
    return null;
  };

  const rest = trace.tasks.filter((task) => !isMarkedDone(task) && !isDropped(task));
  return {
    open: rest.filter((task) => !isLeftOut(task)),
    done: trace.tasks.filter(isMarkedDone),
    leftOut: rest.filter(isLeftOut),
    dropped: trace.tasks.filter((task) => !isMarkedDone(task) && isDropped(task)),
    reason,
    canStart: (task) => !reason(task) && task.dependsOn.every((need) => needed(need, task).every(isMarkedDone))
  };
}

function buildStep(input: NextInput): NextStep {
  const tasks = sortTasks(input);
  const progress = { done: tasks.done.length, total: tasks.done.length + tasks.open.length };
  const task = tasks.open.find(tasks.canStart);
  if (task) return taskStep(task, tasks.open, progress, input);
  if (tasks.open.length) return blockedStep(tasks, progress, input);
  const sync = syncGap(input);
  if (sync) return asPlanStep(sync, input);
  const write = writeTaskStep(progress, input);
  if (write?.requirement) return write;
  // Nobody may hear that all is done while a feature has no requirement, and a task needs one to name.
  const feature = featureGap(input);
  return feature ? asPlanStep(feature, input) : write ?? verifyStep(tasks, progress, input);
}

function taskStep(task: TracedTask, open: TracedTask[], progress: Step["progress"], { audit: { trace, scope, questions, gaps }, path, commands, hasContext }: NextInput): TaskStep {
  const { id, status, unclearNeeds } = task;
  const wanted = commands.filter(isDecided);
  const twins = tasksWithId(trace.tasks, id).length;
  const linked = (row: { id: string }) => task.requirements.includes(row.id);
  const requirements = scope.build.filter(linked);
  const isLinked = (test: TracedTest) => test.requirements.some((id) => requirements.some((row) => row.id === id));
  // Only the last open task of a requirement can show all of it.
  const others = groupBy(open.filter((item) => item !== task).flatMap((item) => item.requirements.map((id) => ({ id, task: item.id }))), (link) => link.id);
  const shared = requirements.filter((row) => others.has(row.id)).map((row) => ({ id: row.id, tasks: others.get(row.id)!.map((link) => link.task) }));
  const [tests, laterTests] = [false, true].map((isLater) => trace.tests.filter((test) => isLinked(test) && test.requirements.some((id) => others.has(id)) === isLater).map((row) => located(row, path))) as [TracedTest[], TracedTest[]];
  const unchecked = requirements.filter((row) => isUnknown(row.criteria)).map((row) => row.id);
  const isWaiting = (id: string) => scope.undecided.some((row) => row.id === id);
  const undecided = task.undecided.filter(isWaiting);
  const excluded = [...task.requirements.filter((id) => !requirements.some((row) => row.id === id)), ...task.undecided.filter((id) => !isWaiting(id))];
  const reminders = [
    ...(twins > 1 ? [`${id} is the id of ${twins} tasks. Give each an id of its own first, or beforecode done cannot tell them apart.`] : []),
    ...(STARTS_DONE.test(plainLine(status)) ? [`The status "${plainLine(status).trim()}" leaves a doubt, so it does not count as done. Ask whether it is finished.`] : []),
    ...(unclearNeeds.length ? [`"Depends on" says ${some(unclearNeeds.map((need) => `"${need}"`))}, and that names no task here. Ask before you start.`] : []),
    ...(isUnknown(task.doneWhen) && unchecked.length ? [`Nobody has written how to check ${some(unchecked)}. Ask, then write it in the Acceptance Criteria column in ${path(requirements[0]!.file)}.`] : []),
    ...(wanted.length || !hasContext ? [] : [`No project commands are written yet. When the project has them, add them below "Commands" in ${path(CONTEXT_FILE)} and run beforecode sync.`]),
    ...(undecided.length ? [`${some(undecided)} ${undecided.length > 1 ? "are" : "is"} not decided yet. Ask before you build that part.`] : []),
    ...(excluded.length ? [`${some(excluded)} ${excluded.length > 1 ? "are" : "is"} not in v1, so leave that part out.`] : []),
    ...(trace.tasksTraceable && trace.requirements.length && !task.namesRequirement ? [`${task.id} names no requirement. Ask if you are not sure that v1 needs it.`] : []),
    ...gaps.filter((gap) => gap.kind === "no-task").map((gap) => `${gap.message[0]!.toUpperCase()}${gap.message.slice(1)}. ${gap.fix}`)
  ];
  return {
    kind: "task",
    message: `${id}: ${squash(task.text)}`,
    how: `Build only this. ${runText(wanted)} and check ${!shared.length ? "the acceptance criteria" : shared.length < requirements.length ? "the acceptance criteria that this task finishes" : "what this task can already show of the acceptance criteria"}. Then run beforecode done ${/^[\w.-]+$/.test(id) ? id : `"${id}"`}.`,
    file: path(task.file),
    progress,
    task: located(task, path),
    requirements: requirements.map((row) => located(row, path)),
    tests,
    laterTests,
    shared,
    commands: wanted,
    questions: questions.filter((question) => !question.answered).map((question) => question.text),
    reminders
  };
}

function runText(commands: string[]): string {
  return commands.length ? "Run the project commands" : "Run the project";
}

/** Rows know the name of their file. People and agents need its path. */
function located<Row extends { file: string }>(row: Row, path: NextInput["path"]): Row {
  return { ...row, file: path(row.file) };
}

function blockedStep({ open, reason }: Tasks, progress: Step["progress"], { audit, path }: NextInput): BlockedStep {
  const waiting = open.flatMap((task) => reason(task) ?? []);
  const first = waiting[0] ?? audit.problems.find((problem) => problem.kind === "circular-tasks") ?? {
    message: `${some(open.map((task) => task.id))} wait for each other, or for an id that more than one row has`,
    file: path(open[0]!.file),
    fix: "Correct the \"Depends on\" column there."
  };
  return { kind: "blocked", message: `no task can start: ${first.message}`, how: first.fix, file: first.file, progress, waiting };
}

/** A requirement whose tasks were all dropped needs a new one as much as a requirement without any. */
function withoutTask({ trace, scope }: ProjectAudit): TracedRequirement[] {
  if (!trace.tasksTraceable && trace.tasks.length) return [];
  const planned = new Set(trace.tasks.filter((task) => !isDropped(task)).map((task) => idKey(task.id)));
  return scope.build.filter((row) => isReadableId(row.id) && !row.tasks.some((id) => planned.has(idKey(id))));
}

function writeTaskStep(progress: Step["progress"], { audit, files, path }: NextInput): WriteTaskStep | null {
  const { trace, documents } = audit;
  const requirement = withoutTask(audit).find((row) => isMust(row.priority)) ?? null;
  if (!requirement && trace.tasks.length) return null;

  const plans = documents.filter((doc) => doc.file && ["build-plan", "implementation-plan"].includes(doc.template)).map((doc) => doc.file!);
  const withTable = trace.tasks[0]?.file ?? plans.find((file) => readTables(files.get(file) ?? "", "task", file).length);
  const file = withTable ?? plans[0];
  const link = requirement ? ` Put ${requirement.id} in its Requirement column.` : "";
  const how = !file
    ? "Run beforecode add build-plan, then write the task in its table."
    : withTable
      ? `Add a row to the task table in ${path(file)}.${link}`
      : `Add a table with the columns ID, Task, Requirement, Depends on and Status to ${path(file)}, and write the task there.${link}`;
  const message = requirement ? `write a task for ${requirement.id}: ${squash(requirement.text)}` : "write the first task";
  return { kind: "write-task", message, how, file: file ? path(file) : null, progress, requirement: requirement && located(requirement, path) };
}

function verifyStep({ leftOut, dropped }: Tasks, progress: Step["progress"], { audit, commands, path }: NextInput): VerifyStep {
  const { trace, scope, questions, gaps } = audit;
  const idle = withoutTask(audit).map((row) => row.id);
  const wanted = commands.filter(isDecided);
  const tests = trace.tests.map((test) => located(test, path));
  const open = gaps.filter((gap) => ["no-test", "no-criteria", "undecided"].includes(gap.kind));
  return {
    kind: "verify",
    message: "every written task is marked done",
    how: `BeforeCode cannot tell whether the code works. ${runText(wanted)}${tests.length ? `, go through the ${plural(tests.length, "test")}` : ""} and check each acceptance criterion.`,
    file: tests[0]?.file ?? null,
    progress,
    requirements: scope.build.map((row) => located(row, path)),
    tests,
    commands: wanted,
    manual: questions.find((question) => question.id === "manual")?.answer ?? null,
    reminders: [
      ...(leftOut.length ? [`Not in v1, so left out: ${some(leftOut.map((task) => task.id))}.`] : []),
      ...(dropped.length ? [`Left out because of their status: ${some(dropped.map((task) => `${task.id} (${plainLine(task.status).trim()})`))}.`] : []),
      ...(idle.length ? [`No task names ${some(idle)}. Ask whether v1 needs ${idle.length > 1 ? "them" : "it"}, then write a task or set the priority to Later.`] : []),
      ...open.map((gap) => `${gap.message[0]!.toUpperCase()}${gap.message.slice(1)}. ${gap.fix}`)
    ]
  };
}

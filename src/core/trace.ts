import { restore } from "./context.js";
import { headingKey, isDividerRow, scanLines, splitRow, stripComments } from "./markdown.js";
import { isDecided, isUnknown, plainLine } from "./placeholder.js";
import { findBlocks } from "./blocks.js";
import { TABLE, readRequirements, type Requirement } from "./requirements.js";
import { groupBy } from "./text.js";

export interface TracedRequirement extends Requirement {
  file: string;
  /** Ids of the tests and tasks that name this requirement. It does not say that they pass. */
  tests: string[];
  tasks: string[];
}

export interface TracedTask {
  id: string;
  text: string;
  requirements: string[];
  /** Named rows whose text is not decided yet, such as "Refund rules, to be decided". */
  undecided: string[];
  /** False when the Requirement cell is empty or TBD. "N/A" and "NFR-008" are answers. */
  namesRequirement: boolean;
  dependsOn: string[];
  /** The parts of the "Depends on" cell that name no task, such as "TBD" and "T-9". */
  unclearNeeds: string[];
  status: string;
  /** Empty when the table has no such column. */
  doneWhen: string;
  file: string;
  /** The line in the document, counted from 1. */
  line: number;
}

export interface TracedTest {
  id: string;
  text: string;
  /** Empty when the table has no such column. */
  expected: string;
  requirements: string[];
  file: string;
  line: number;
}

/** An id such as FR-042 that no document defines. */
export interface UnknownRef {
  id: string;
  /** The row that names it. */
  from: string;
  file: string;
  line: number;
}

export interface Trace {
  requirements: TracedRequirement[];
  /** Rows such as "Refund rules, to be decided". They have no list of tests and tasks. */
  undecided: (Requirement & { file: string })[];
  tests: TracedTest[];
  tasks: TracedTask[];
  unknownRefs: UnknownRef[];
  /** False when an older table has no Requirement column. A missing link means nothing then. */
  testsTraceable: boolean;
  tasksTraceable: boolean;
  /** Also true for a table without a written task. */
  hasTaskTable: boolean;
}

/** Only these documents hold the tests and tasks. A checklist for the release also has an ID and a Task column. */
const TABLES_IN = new Map<string, Table["kind"]>([["qa-test-plan", "test"], ["build-plan", "task"], ["implementation-plan", "task"]]);

/** "FR-001", "US-FR-2", "F1" and "FR-1.2". The limits keep a hostile line from taking very long. */
const ID = /(?<![\p{L}\p{N}])[A-Z][A-Z0-9]{0,30}(?:-[A-Z][A-Z0-9]{0,30}){0,3}-?\d{1,9}(?:\.\d{1,9}){0,3}[A-Z]?(?![\p{L}\p{N}])/giu;
const WHOLE_ID = new RegExp(`^${ID.source}$`, "iu");
const RANGE = /^\s*(?:to|through|until|-|–|—|\.{2,3})\s*$/i;
/** The ids that the templates hand out. "JIRA-7" belongs to another tool, and "BP120" may be a blood pressure. */
const OURS = /^(?:FR|TC|BP)-\d+$/i;

/** The row that the template starts with. Nobody has given its id to a feature. */
const EMPTY_ROW = /^\s*\|\s*FR-\d+\s*\|(?:\s*(?:(?:TBD|Must)\s*)?\|)*\s*$/i;

/** The highest number of an FR id that any document names, also when its row is gone. Hints in comments and the handoff do not count. */
export function lastRequirement(files: Iterable<readonly [string, string]>): number {
  let last = 0;
  for (const [name, content] of files) {
    if (isHandoffFile(name)) continue;
    for (const { text } of stripComments(scanLines(content))) {
      for (const [, number] of EMPTY_ROW.test(text) ? [] : text.matchAll(/\bFR-(\d{1,6})\b/gi)) last = Math.max(last, Number(number));
    }
  }
  return last;
}

/** "FR-1", "fr-001" and "FR1" are the same id. */
export function idKey(id: string): string {
  return plainId(id).toUpperCase().replace(/-?(?<!\d)(\d+(?:\.\d+){0,3}[A-Z]?)$/, (_, number: string) => `-${number.replace(/^0+(?=\d)/, "")}`);
}

function plainId(cell: string): string {
  return plainLine(cell).replaceAll("`", "").trim();
}

/** False for ids such as "1" or "Login", which cannot be told from other words in a cell. */
export function isReadableId(id: string): boolean {
  return WHOLE_ID.test(plainId(id));
}

/** Every id in a text with its place. "F1-F4" is a range when both ends are known. */
function findIds(text: string, known: Map<string, string>): { id: string; start: number }[] {
  return [...text.matchAll(ID)].flatMap(({ 0: whole, index }) => {
    const parts = whole.split(/(?<=\d)-(?=[A-Z])/i);
    if (parts.length === 1 || known.has(idKey(whole)) || !parts.every((part) => known.has(idKey(part)))) return [{ id: whole, start: index }];
    let start = index;
    return parts.map((id) => {
      const place = { id, start };
      start += id.length + 1;
      return place;
    });
  });
}

/** The ids in a text by key, with the way they are written. A range also gives the ids inside it that exist. */
function idsIn(text: string, known: Map<string, string>): Map<string, string> {
  const found = new Map<string, string>();
  let previous: { key: string; end: number } | null = null;
  for (const { id, start } of findIds(text, known)) {
    const key = idKey(id);
    if (previous && RANGE.test(text.slice(previous.end, start))) {
      for (const inside of idsBetween(previous.key, key, known)) found.set(inside, known.get(inside)!);
    }
    found.set(key, known.get(key) ?? id.toUpperCase());
    previous = { key, end: start + id.length };
  }
  return found;
}

function idsBetween(first: string, last: string, known: Map<string, string>): string[] {
  const split = (key: string) => [key.slice(0, key.lastIndexOf("-")), Number(key.slice(key.lastIndexOf("-") + 1))] as const;
  const [prefix, low] = split(first);
  const [other, high] = split(last);
  // A plan never has a thousand rows between two ids, so a longer range is a typing mistake.
  if (prefix !== other || high - low > 1_000) return [];
  return Array.from({ length: Math.max(0, high - low - 1) }, (_, index) => `${prefix}-${low + index + 1}`).filter((key) => known.has(key));
}

/** "None yet" and an empty cell say that a task waits for nothing. */
const NO_NEED = /^(?:(?:none|nothing|n\/?a|not (?:applicable|needed))(?![\p{L}\p{N}]).*|no|nil|[-–—.\s]*)$/iu;

/** The tasks that a "Depends on" cell names. What names no task is kept, because a lost word could be a task that has to come first. */
function readNeeds(cell: string, known: Map<string, string>, tasks: Map<string, string>): Pick<TracedTask, "dependsOn" | "unclearNeeds"> {
  const needs = new Set<string>();
  const unclear: string[] = [];
  for (const part of plainId(cell).split(/[,;&+]|(?<![\p{L}\p{N}])and(?![\p{L}\p{N}])|<br\s?\/?>/iu).map((item) => item.trim())) {
    // Only here can an id such as "1" or "Login" be told from other words.
    const whole = tasks.get(idKey(part)) ?? tasks.get(idKey(part.replace(/^(?:task\s)?#?/i, "")));
    const ids = whole === undefined ? [...idsIn(part, known).values()] : [whole];
    if (!ids.length && NO_NEED.test(part)) continue;
    // An unknown BP id is a problem of its own, and the task waits for it.
    const found = ids.filter((id) => tasks.has(idKey(id)) || /^BP-\d+$/.test(id));
    for (const id of found) needs.add(id);
    if (!found.length || found.length < ids.length) unclear.push(part);
  }
  return { dependsOn: [...needs], unclearNeeds: unclear };
}

export interface Row {
  id: string;
  text: string;
  /** The cells that can name an id. */
  cells: string[];
  requirement: string;
  dependsOn: string;
  status: string;
  doneWhen: string;
  expected: string;
  line: number;
}

export interface Table {
  kind: "test" | "task";
  file: string;
  hasRequirement: boolean;
  rows: Row[];
}

/** Where each kind of cell is in a table of tasks or tests, or -1. */
export function tableColumns(header: string[]) {
  const keys = header.map(headingKey);
  const find = (...patterns: RegExp[]) => patterns.map((pattern) => keys.findIndex((key) => pattern.test(key))).find((column) => column !== -1) ?? -1;
  const id = find(/^id$/, /^(?!requirement).*\bid$/);
  const requirement = find(/^(?:requirements?|covers)(?: ids?)?$/);
  const task = find(/^tasks?$/);
  const text = task === -1 ? find(/^(?:test )?(?:scenario|case|title|description)$/, /^tests?$/) : task;
  return {
    id,
    requirement,
    task,
    text: text === -1 ? keys.findIndex((_, column) => column !== id && column !== requirement) : text,
    depends: find(/^(?:depends on|dependenc(?:y|ies)|blocked by)$/),
    status: find(/^status$/),
    doneWhen: find(/^(?:done when|acceptance criteria)$/),
    expected: find(/^expected(?: results?| outcomes?| behaviou?r)?$/)
  };
}

/** Reads the tables of tasks (an ID and a Task column) or of tests (rows with a TC id). */
export function readTables(markdown: string, kind: Table["kind"], file: string): Table[] {
  const lines = stripComments(scanLines(markdown)).map((line) => (line.code ? "" : line.text));
  const tables: Table[] = [];
  lines.forEach((line, index) => {
    const header = isDividerRow(line) ? splitRow(lines[index - 1] ?? "") : null;
    if (!header) return;
    const { id, requirement, task, text, depends, status, doneWhen, expected } = tableColumns(header);
    if (id === -1) return;

    const rows: Row[] = [];
    for (let at = index + 1; at < lines.length; at += 1) {
      const cells = splitRow(lines[at]!)?.map((cell) => restore(cell.replaceAll("\\|", "|")));
      if (!cells) break;
      const cell = (column: number) => cells[column] ?? "";
      rows.push({
        id: plainId(cell(id)),
        text: cell(text),
        cells: cells.filter((_, column) => column !== id && column !== depends),
        requirement: cell(requirement),
        dependsOn: cell(depends),
        status: cell(status),
        doneWhen: cell(doneWhen),
        expected: cell(expected),
        line: at + 1
      });
    }
    if (kind === "task" ? task !== -1 : rows.some((row) => /^TC-\d+$/i.test(row.id))) tables.push({ kind, file, hasRequirement: requirement !== -1, rows: rows.filter((row) => row.id) });
  });
  return tables;
}

/**
 * Shows which tests and tasks name a requirement. Only an id that a person wrote is a link.
 * `documents` are the files that a template claims, `files` is the whole folder, and `below` are the
 * files in its subfolders, which can say what an id means.
 */
export function traceProject(documents: { template: string; file: string }[], files: Map<string, string>, below = new Map<string, string>()): Trace {
  const tables = documents.flatMap(({ template, file }) => {
    const kind = TABLES_IN.get(template);
    return kind ? readTables(files.get(file) ?? "", kind, file) : [];
  });
  const source = documents.find(({ file }) => findBlocks(files.get(file) ?? "").some((block) => block.name === TABLE)) ?? documents.find(({ template }) => template === "prd");
  const written = source ? readRequirements(files.get(source.file) ?? "") : [];
  const requirements = written.filter((item) => isDecided(item.text)).map((item): TracedRequirement => ({ ...item, file: source!.file, tests: [], tasks: [] }));
  const undecided = written.filter((item) => !isDecided(item.text)).map((item) => ({ ...item, file: source!.file }));

  const known = new Map<string, string>();
  const define = (id: string) => {
    if (id && !known.has(idKey(id))) known.set(idKey(id), id);
  };
  const mention = (text: string) => findIds(text, known).forEach(({ id }) => OURS.test(id) && define(id.toUpperCase()));
  const checked = new Set<string>();
  const rowsWithIds = [...written.map((item) => ({ ...item, file: source!.file })), ...tables.flatMap(({ rows, file }) => rows.map((row) => ({ ...row, file })))];
  for (const { id, file, line } of rowsWithIds) {
    define(id);
    mention(id);
    checked.add(`${file}:${line}`);
  }
  // People define ids in headings, lists, brackets and file names. An unknown id blocks the start, so
  // only an id that no other place mentions is unknown. The handoff repeats the plan, so it proves nothing.
  for (const [name, content] of [...files, ...below]) {
    if (isHandoffFile(name)) continue;
    mention(name);
    stripComments(scanLines(content)).forEach((line, index) => {
      if (!line.code && !checked.has(`${name}:${index + 1}`)) mention(line.text);
    });
  }

  const taskIds = new Map(tables.filter((table) => table.kind === "task").flatMap((table) => table.rows.map((row) => [idKey(row.id), row.id])));
  const [byKey, openByKey] = [requirements, undecided].map((items) => groupBy(items.filter((item) => item.id), (item) => idKey(item.id))) as [Map<string, TracedRequirement[]>, Map<string, Requirement[]>];
  const trace: Trace = { requirements, undecided, tests: [], tasks: [], unknownRefs: [], testsTraceable: isTraceable(tables, "test"), tasksTraceable: isTraceable(tables, "task"), hasTaskTable: tables.some((table) => table.kind === "task") };
  const checkRefs = (from: string, cells: string[], file: string, line: number) => {
    for (const [key, id] of idsIn(cells.join(" | "), known)) {
      if (OURS.test(id) && !known.has(key)) trace.unknownRefs.push({ id, from, file, line });
    }
  };
  for (const { id, text, criteria, file, line } of requirements) checkRefs(id || text, [text, criteria], file, line);
  for (const { kind, rows, file } of tables) {
    for (const row of rows) {
      const { id, text, cells, line } = row;
      checkRefs(id, [...cells, row.dependsOn], file, line);
      if (!isDecided(text)) continue;
      // "Upload to S3" does not name a requirement S3, so an id without a hyphen counts only in its own column.
      const named = [...idsIn(row.requirement, known), ...[...idsIn(cells.join(" | "), known)].filter(([, name]) => name.includes("-"))];
      const linked = [...new Set(named.flatMap(([key]) => byKey.get(key) ?? []))];
      for (const requirement of linked) {
        const names = requirement[kind === "test" ? "tests" : "tasks"];
        if (!names.includes(id)) names.push(id);
      }
      const item = { id, text, requirements: linked.map((requirement) => requirement.id) };
      if (kind === "test") trace.tests.push({ ...item, expected: row.expected, file, line });
      else {
        const open = [...new Set(named.flatMap(([key]) => openByKey.get(key) ?? []))].map((requirement) => requirement.id);
        const namesRequirement = named.length > 0 || !isUnknown(row.requirement);
        trace.tasks.push({ ...item, undecided: open, namesRequirement, ...readNeeds(row.dependsOn, known, taskIds), status: row.status, doneWhen: row.doneWhen, file, line });
      }
    }
  }
  return trace;
}

function isTraceable(tables: Table[], kind: Table["kind"]): boolean {
  return tables.every((table) => table.kind !== kind || table.hasRequirement);
}

/** "ai-handoff.md" and "09-ai-coding-handoff.md" */
export function isHandoffFile(name: string): boolean {
  return /handoff\.md$/i.test(name);
}

/** All tasks with this id. More than one means that nobody can tell which is meant. */
export function tasksWithId(tasks: TracedTask[], id: string): TracedTask[] {
  return tasks.filter((task) => idKey(task.id) === idKey(id));
}

/** Finds the rows that a "Depends on" cell means. Two plans can both start at BP-001, so the own file comes first. */
export function taskFinder(tasks: TracedTask[]): (need: string, from: TracedTask) => TracedTask[] {
  const byId = groupBy(tasks, (task) => idKey(task.id));
  return (need, { file }) => {
    const all = byId.get(idKey(need)) ?? [];
    const own = all.filter((task) => task.file === file);
    return own.length ? own : all;
  };
}

/** The first tasks found that wait for each other, such as BP-001, BP-002, BP-001. Null when every task can start at some point. */
export function findCircle(tasks: TracedTask[]): TracedTask[] | null {
  const find = taskFinder(tasks);
  // An id that means two tasks proves no circle.
  const target = (need: string, task: TracedTask) => {
    const found = find(need, task);
    return found.length === 1 ? found : [];
  };
  // Take away the tasks that can start, then those that only waited for them. A circle never empties.
  const waiting = new Map(tasks.map((task) => [task, new Set(task.dependsOn.flatMap((need) => target(need, task)))]));
  const followers = new Map<TracedTask, TracedTask[]>(tasks.map((task) => [task, []]));
  for (const [task, needs] of waiting) for (const need of needs) followers.get(need)!.push(task);
  const free = [...waiting].filter(([, needs]) => !needs.size).map(([task]) => task);
  for (let task = free.pop(); task; task = free.pop()) {
    waiting.delete(task);
    for (const follower of followers.get(task)!) {
      const needs = waiting.get(follower)!;
      needs.delete(task);
      if (!needs.size) free.push(follower);
    }
  }
  let next = waiting.keys().next().value;
  if (!next) return null;
  const path: TracedTask[] = [];
  while (!path.includes(next)) {
    path.push(next);
    next = [...waiting.get(next)!][0]!;
  }
  return [...path.slice(path.indexOf(next)), next];
}

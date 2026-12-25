import { restore } from "./context.js";
import { headingKey, isDividerRow, scanLines, splitRow, stripComments } from "./markdown.js";
import { isDecided, plainLine } from "./placeholder.js";
import { findBlocks } from "./blocks.js";
import { TABLE, readRequirements, type Requirement } from "./requirements.js";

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
  dependsOn: string[];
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
  tests: TracedTest[];
  tasks: TracedTask[];
  unknownRefs: UnknownRef[];
  /** False without a table, or when an older one has no Requirement column. A missing link means nothing then. */
  testsTraceable: boolean;
  tasksTraceable: boolean;
}

/** The limits keep a hostile line from taking very long. */
const ID = /\b[A-Z][A-Z0-9]{0,30}(?:-[A-Z][A-Z0-9]{0,30}){0,3}-\d{1,9}\b/gi;
const RANGE = /^\s*(?:to|through|until|-|–|—|\.{2,3})\s*$/i;
/** The ids that the templates hand out. "JIRA-7" belongs to another tool. */
const OURS = /^(?:FR|TC|BP)-\d+$/;
/** "| FR-001 |", "### FR-001 Export" and "- **FR-001:** Export" all say what FR-001 is. */
const DEFINITION = /^[^\p{L}\p{N}]*((?:FR|TC|BP)-\d+)(?![\p{L}\p{N}])/iu;

/** "FR-1" and "fr-001" are the same id. */
function idKey(id: string): string {
  return id.toUpperCase().replace(/-0*(\d+)$/, "-$1");
}

/** The ids in a text by key, with the way they are written. A range also gives the ids inside it that exist. */
function idsIn(text: string, known: Map<string, string>): Map<string, string> {
  const found = new Map<string, string>();
  let previous: { key: string; end: number } | null = null;
  for (const match of text.matchAll(ID)) {
    const key = idKey(match[0]);
    if (previous && RANGE.test(text.slice(previous.end, match.index))) {
      for (const inside of idsBetween(previous.key, key, known)) found.set(inside, known.get(inside)!);
    }
    found.set(key, known.get(key) ?? match[0].toUpperCase());
    previous = { key, end: match.index + match[0].length };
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

interface Row {
  id: string;
  text: string;
  /** The cells that can name a requirement. */
  cells: string[];
  dependsOn: string;
  status: string;
  doneWhen: string;
  line: number;
}

interface Table {
  kind: "test" | "task";
  hasRequirement: boolean;
  rows: Row[];
}

/** Reads every table of tasks (an ID and a Task column) and of tests (rows with a TC id). */
function readTables(markdown: string): Table[] {
  const lines = stripComments(scanLines(markdown)).map((line) => (line.code ? "" : line.text));
  const tables: Table[] = [];
  lines.forEach((line, index) => {
    const header = isDividerRow(line) ? splitRow(lines[index - 1] ?? "") : null;
    if (!header) return;
    const keys = header.map(headingKey);
    const find = (...patterns: RegExp[]) => patterns.map((pattern) => keys.findIndex((key) => pattern.test(key))).find((column) => column !== -1) ?? -1;
    const id = find(/^id$/, /^(?!requirement).*\bid$/);
    const requirement = find(/^(?:requirements?|covers)(?: ids?)?$/);
    const task = find(/^tasks?$/);
    const other = keys.findIndex((_, column) => column !== id && column !== requirement);
    const text = task === -1 ? find(/^(?:test )?(?:scenario|case|title|description)$/, /^tests?$/) : task;
    const [depends, status, doneWhen] = [find(/^(?:depends on|dependenc(?:y|ies)|blocked by)$/), find(/^status$/), find(/^(?:done when|acceptance criteria)$/)];
    if (id === -1) return;

    const rows: Row[] = [];
    for (let at = index + 1; at < lines.length; at += 1) {
      const cells = splitRow(lines[at]!)?.map((cell) => restore(cell.replaceAll("\\|", "|")));
      if (!cells) break;
      const cell = (column: number) => cells[column] ?? "";
      rows.push({
        id: plainLine(cell(id)).replaceAll("`", "").trim(),
        text: cell(text === -1 ? other : text),
        cells: cells.filter((_, column) => column !== id && column !== depends),
        dependsOn: cell(depends),
        status: cell(status),
        doneWhen: cell(doneWhen),
        line: at + 1
      });
    }
    const isTest = task === -1 && rows.some((row) => /^TC-\d+$/i.test(row.id));
    if (task !== -1 || isTest) tables.push({ kind: isTest ? "test" : "task", hasRequirement: requirement !== -1, rows: rows.filter((row) => row.id) });
  });
  return tables;
}

/**
 * Shows which tests and tasks name a requirement. Only an id that a person wrote is a link.
 * `documents` are the files that a template claims, `files` is the whole folder.
 */
export function traceProject(documents: { template: string; file: string }[], files: Map<string, string>): Trace {
  const tables = documents.flatMap(({ file }) => readTables(files.get(file) ?? "").map((table) => ({ ...table, file })));
  const source = documents.find(({ file }) => findBlocks(files.get(file) ?? "").some((block) => block.name === TABLE)) ?? documents.find(({ template }) => template === "prd");
  const written = source ? readRequirements(files.get(source.file) ?? "") : [];
  const requirements = written.filter((item) => isDecided(item.text)).map((item): TracedRequirement => ({ ...item, file: source!.file, tests: [], tasks: [] }));

  const known = new Map<string, string>();
  const define = (id: string) => {
    if (id && !known.has(idKey(id))) known.set(idKey(id), id);
  };
  written.forEach((item) => define(item.id));
  tables.forEach((table) => table.rows.forEach((row) => define(row.id)));
  const withTables = new Set(tables.map((table) => table.file));
  for (const [name, content] of files) {
    // The handoff repeats what the other documents say, so it cannot define anything.
    if (isHandoffFile(name)) continue;
    for (const line of scanLines(content)) {
      const id = line.code ? undefined : DEFINITION.exec(line.text)?.[1];
      // "- FR-009 is covered" in a test plan is a link to FR-009, not its definition.
      if (id && !(withTables.has(name) && name !== source?.file && /^FR/i.test(id))) define(id);
    }
  }

  const taskKeys = new Set(tables.filter((table) => table.kind === "task").flatMap((table) => table.rows.map((row) => idKey(row.id))));
  const byKey = new Map(requirements.filter((item) => item.id).map((item) => [idKey(item.id), item]));
  const trace: Trace = { requirements, tests: [], tasks: [], unknownRefs: [], testsTraceable: isTraceable(tables, "test"), tasksTraceable: isTraceable(tables, "task") };
  const checkRefs = (from: string, cells: string[], file: string, line: number) => {
    for (const [key, id] of idsIn(cells.join(" | "), known)) {
      if (OURS.test(key) && !known.has(key)) trace.unknownRefs.push({ id, from, file, line });
    }
  };
  for (const { id, text, criteria, file, line } of requirements) checkRefs(id || text, [text, criteria], file, line);
  for (const { kind, rows, file } of tables) {
    for (const row of rows) {
      const { id, text, cells, line } = row;
      checkRefs(id, [...cells, row.dependsOn], file, line);
      if (!isDecided(text)) continue;
      const linked = [...idsIn(cells.join(" | "), known).keys()].flatMap((key) => byKey.get(key) ?? []);
      for (const requirement of linked) {
        const names = requirement[kind === "test" ? "tests" : "tasks"];
        if (!names.includes(id)) names.push(id);
      }
      const item = { id, text, requirements: linked.map((requirement) => requirement.id) };
      if (kind === "test") trace.tests.push({ ...item, file, line });
      else {
        const dependsOn = [...idsIn(row.dependsOn, known)].filter(([key]) => taskKeys.has(key) || key.startsWith("BP-")).map(([, name]) => name);
        trace.tasks.push({ ...item, dependsOn, status: row.status, doneWhen: row.doneWhen, file, line });
      }
    }
  }
  return trace;
}

function isTraceable(tables: Table[], kind: Table["kind"]): boolean {
  const own = tables.filter((table) => table.kind === kind);
  return own.length > 0 && own.every((table) => table.hasRequirement);
}

/** "ai-handoff.md" and "09-ai-coding-handoff.md" */
export function isHandoffFile(name: string): boolean {
  return /handoff\.md$/i.test(name);
}

/** The first tasks found that wait for each other, such as BP-001, BP-002, BP-001. Null when every task can start at some point. */
export function findCircle(tasks: TracedTask[]): string[] | null {
  const waits = new Map<string, string[]>();
  for (const { id, dependsOn } of tasks) waits.set(id, [...(waits.get(id) ?? []), ...dependsOn]);
  // Take away the tasks that can start, then those that only waited for them. A circle never empties.
  const waiting = new Map([...waits].map(([id, needs]) => [id, new Set(needs.filter((need) => waits.has(need)))]));
  const followers = new Map<string, string[]>();
  for (const [id, needs] of waiting) for (const need of needs) followers.set(need, [...(followers.get(need) ?? []), id]);
  const free = [...waiting].filter(([, needs]) => !needs.size).map(([id]) => id);
  for (let id = free.pop(); id !== undefined; id = free.pop()) {
    waiting.delete(id);
    for (const follower of followers.get(id) ?? []) {
      const needs = waiting.get(follower)!;
      needs.delete(id);
      if (!needs.size) free.push(follower);
    }
  }
  let next = waiting.keys().next().value;
  if (next === undefined) return null;
  const path: string[] = [];
  while (!path.includes(next)) {
    path.push(next);
    next = [...waiting.get(next)!][0]!;
  }
  return [...path.slice(path.indexOf(next)), next];
}

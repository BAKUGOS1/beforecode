import { BeforeCodeError } from "../errors.js";
import { isDividerRow, scanLines, splitRow, stripComments } from "./markdown.js";
import { isMarkedDone } from "./next.js";
import { isUnknown, plainLine } from "./placeholder.js";
import { some } from "./problems.js";
import { closest, joinRaw, splitRaw } from "./text.js";
import { idKey, readTables, tableColumns, tasksWithId, type Trace, type TracedTask } from "./trace.js";

const STATUS = "Done";
const COMMENT = /<!--.*?-->/g;

/** A status without a note of a person. */
const PLAIN_STATUS = /^(?:to ?do|open|new|planned|ready|backlog|not started|started|doing|in progress|wip|in review|review|testing|blocked|on hold|paused|waiting|pending|later)[.\s]*$/i;

export interface MarkedDone {
  tasks: TracedTask[];
  /** The words that stood in the status before, when they say more than a plain status. */
  replaced: { id: string; status: string }[];
  /** The documents that change: name to content. */
  files: Map<string, string>;
}

/** Writes Done into the status of these tasks and changes nothing else. One wrong id stops all of them. */
export function markDone(trace: Trace, files: ReadonlyMap<string, string>, ids: string[], path: (name: string) => string): MarkedDone {
  const tasks = [...new Set(ids.map(idKey))].map((key) => findTask(trace, files, key, ids.find((id) => idKey(id) === key)!, path));
  const changed = new Map<string, string>();
  for (const { file, line } of tasks) changed.set(file, writeStatus(changed.get(file) ?? files.get(file)!, line, path(file)));
  const replaced = tasks.flatMap(({ id, status }) => (isUnknown(status) || PLAIN_STATUS.test(plainLine(status)) ? [] : [{ id, status }]));
  return { tasks, replaced, files: changed };
}

function findTask({ tasks, requirements }: Trace, files: ReadonlyMap<string, string>, key: string, typed: string, path: (name: string) => string): TracedTask {
  const [task, ...others] = tasksWithId(tasks, key);
  if (!task) {
    const known = tasks.map((item) => item.id);
    const requirement = requirements.find((item) => idKey(item.id) === key);
    const guess = closest(typed, known);
    if (requirement) throw new BeforeCodeError("UNKNOWN_NAME", `${requirement.id} is a requirement and not a task.`, requirement.tasks.length ? `Its tasks: ${some(requirement.tasks)}.` : "No task names it yet.");
    const row = findEmptyRow(files, key);
    if (row) throw new BeforeCodeError("UNKNOWN_NAME", `${row.id} says nothing yet in ${path(row.file)}, line ${row.line}.`, "Write what the task is before you mark it done.");
    throw new BeforeCodeError("UNKNOWN_NAME", `There is no task ${typed}.`, guess ? `Did you mean "${guess}"?` : known.length ? `The tasks are: ${some(known)}.` : "Run beforecode next to see what the plan needs first.");
  }
  if (others.length) {
    const places = [task, ...others].map(({ file, line }) => `${path(file)}, line ${line}`);
    throw new BeforeCodeError("AMBIGUOUS_TASK", `${task.id} is the id of more than one task: ${some(places, 6, " and ")}.`, "Give each task an id of its own, then run this again. Nothing was changed.");
  }
  if (isMarkedDone(task)) throw new BeforeCodeError("ALREADY_DONE", `${task.id} is already marked done in ${path(task.file)}.`, "Run beforecode next to see what comes after it.");
  return task;
}

/** A row such as "BP-001 | TBD" is in the table, but it is no task yet. */
function findEmptyRow(files: ReadonlyMap<string, string>, key: string): { id: string; file: string; line: number } | undefined {
  return [...files].flatMap(([file, content]) => readTables(content, "task", file)).flatMap(({ rows, file }) => rows.map(({ id, line }) => ({ id, file, line }))).find((row) => idKey(row.id) === key);
}

function writeStatus(markdown: string, line: number, path: string): string {
  const texts = stripComments(scanLines(markdown)).map((item) => (item.code ? "" : item.text));
  let divider = line - 2;
  while (!isDividerRow(texts[divider]!)) divider -= 1;
  const column = tableColumns(splitRow(texts[divider - 1]!)!).status;
  if (column === -1) throw new BeforeCodeError("NO_STATUS_COLUMN", `The task table in ${path} has no Status column.`, "Add a column with the name Status, then run this again. Nothing was changed.");
  const lines = splitRaw(markdown);
  lines[line - 1]!.text = writeCell(lines[line - 1]!.text, column);
  const content = joinRaw(lines);
  // A comment over several lines can hide a part of the row, and then the wrong cell may have changed.
  if (tableRows(content) !== tableRows(markdown, line)) throw new BeforeCodeError("UNCLEAR_ROW", `Line ${line} of ${path} cannot be changed safely.`, `Write ${STATUS} into its Status cell yourself. Nothing was changed.`);
  return content;
}

/** Everything the task tables say. With a line, as they should be once that task is done. */
function tableRows(markdown: string, done?: number): string {
  const rows = readTables(markdown, "task", "").flatMap((table) => table.rows);
  return JSON.stringify(rows.map(({ cells, ...row }) => (row.line === done ? { ...row, status: STATUS } : row)));
}

/** Replaces the text of one cell. The spaces around it and a comment inside it stay. */
function writeCell(line: string, column: number): string {
  // A comment can hold a "|" too, so it is hidden while the cells are counted.
  const masked = line.replace(COMMENT, (comment) => "x".repeat(comment.length));
  const bars = [...masked.matchAll(/(?<!\\)\|/g)].map((match) => match.index);
  const isClosed = masked.trimEnd().length - 1 === bars.at(-1);
  const cells = isClosed ? bars.length - 1 : bars.length;
  if (column >= cells) {
    const text = line.trimEnd();
    return `${text}${isClosed ? "" : " |"}${"  |".repeat(column - cells)} ${STATUS} |${line.slice(text.length)}`;
  }
  const [start, end] = [bars[column]! + 1, bars[column + 1] ?? line.length];
  const old = line.slice(start, end);
  const text = [STATUS, ...(old.match(COMMENT) ?? [])].join(" ");
  const cell = old.trim() ? old.replace(old.trim(), () => text) : ` ${text} `;
  return line.slice(0, start) + cell + line.slice(end);
}

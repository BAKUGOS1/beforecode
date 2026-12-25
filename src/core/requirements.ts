import { findBlocks } from "./blocks.js";
import { restore } from "./context.js";
import { headingKey, isDividerRow, scanLines, splitRow } from "./markdown.js";
import { isDecided, isUnknown, plainLine } from "./placeholder.js";
import { editDistance, squash, words } from "./text.js";

/** The managed block that holds the requirements. */
export const TABLE = "features-table";
export const COLUMNS = ["ID", "Requirement", "Priority", "Acceptance Criteria"];

export interface Requirement {
  /** Such as "FR-001". Empty when the row has no ID. */
  id: string;
  text: string;
  priority: string;
  criteria: string;
  /** The line in the document, counted from 1. */
  line: number;
}

/** Where each kind of cell is in the table, or -1. People rename, add and move columns. */
export interface RequirementColumns {
  id: number;
  text: number;
  priority: number;
  criteria: number;
}

export function requirementColumns(header: string[]): RequirementColumns {
  const keys = header.map(headingKey);
  const find = (...patterns: RegExp[]) => patterns.map((pattern) => keys.findIndex((key) => pattern.test(key))).find((index) => index !== -1) ?? -1;
  const text = find(/^(?:requirements?|features?)$/, /^(?!.*\b(?:id|no|number|area)$).*(?:requirement|feature)/);
  return {
    id: find(/^id$/, /\bid$/),
    text: text === -1 ? Math.min(1, header.length - 1) : text,
    priority: find(/^priority$/, /\bpriority\b/),
    criteria: find(/^acceptance criteria$/, /\b(?:acceptance|criteria)\b/)
  };
}

export interface RequirementRow extends Requirement {
  /** True while the row holds nothing but what the template wrote. */
  untouched: boolean;
}

/**
 * Reads the rows below the heading row. `head` and `divider` are -1 when the person deleted that line.
 * Without a heading, every row is read with the usual columns.
 */
export function readTable(lines: string[]): { header: string[]; head: number; divider: number; columns: RequirementColumns; rows: RequirementRow[] } {
  const divider = lines.findIndex(isDividerRow);
  const top = divider === -1 ? lines.findIndex((line) => splitRow(line) !== null) : divider - 1;
  const cells = splitRow(lines[top] ?? "");
  const head = cells && (divider !== -1 || isRequirementHeader(cells)) ? top : -1;
  const header = splitRow(lines[head] ?? "") ?? COLUMNS;
  const columns = requirementColumns(header);
  const rows = lines.flatMap((line, index) => {
    const cells = index > Math.max(head, divider) && !isDividerRow(line) ? splitRow(line) : null;
    if (!cells) return [];
    const cell = (column: number) => restore((cells[column] ?? "").replaceAll("\\|", "|"));
    const untouched = cells.every((value, column) =>
      isUnknown(value) || (column !== columns.text && (value === "Must" || /^FR-\d+$/i.test(value))));
    return [{ id: cell(columns.id), text: cell(columns.text), priority: cell(columns.priority), criteria: cell(columns.criteria), line: index + 1, untouched }];
  });
  return { header, head, divider, columns, rows };
}

/**
 * Reads the requirements of a document: the managed table, or else the first table that has
 * an ID and a requirement column. Rows without any text of their own are left out.
 */
export function readRequirements(markdown: string): Requirement[] {
  const lines = scanLines(markdown).map((line) => (line.code ? "" : line.text));
  const block = findBlocks(markdown).find((item) => item.name === TABLE);
  let [start, end] = block ? [block.start + 1, block.end] : [0, 0];
  if (!block) {
    start = lines.findIndex((line, index) => isDividerRow(lines[index + 1] ?? "") && isRequirementHeader(splitRow(line)));
    if (start === -1) return [];
    end = start;
    while (end < lines.length && splitRow(lines[end]!)) end += 1;
  }
  return readTable(lines.slice(start, end)).rows
    .filter((row) => !row.untouched)
    .map(({ untouched, line, ...row }) => ({ ...row, line: start + line }));
}

function isRequirementHeader(header: string[] | null): boolean {
  const keys = header?.map(headingKey) ?? [];
  return keys.some((key) => /\bid$/.test(key)) && keys.some((key) => /^(?:requirements?|features?)$/.test(key));
}

/** "Won't", "Later" and "Out" say that the row is deliberately not part of v1. */
export function isSettledPriority(priority: string): boolean {
  return /^(?:won['’]?t|later|out)(?![\p{L}\p{N}])/iu.test(plainLine(priority).trim());
}

/** A row without a priority counts too, because nobody said that it can wait. */
export function isMust(priority: string): boolean {
  return isUnknown(priority) || /^(?:must|p0)(?![\p{L}\p{N}])/iu.test(plainLine(priority).trim());
}

/**
 * Requirements and features that have no partner on the other side. A row may use other words than
 * its feature, so as long as there are equally many of both, they are taken as pairs.
 */
export function unpairedFeatures<Row extends Requirement>(requirements: Row[], features: string[]): { rows: Row[]; features: string[] } {
  const key = (text: string) => squash(text).toLowerCase();
  const [written, wanted] = [new Set(requirements.map((item) => key(item.text))), new Set(features.map(key))];
  let rows = requirements.filter((item) => !wanted.has(key(item.text)));
  let left = features.filter((feature) => isDecided(feature) && !written.has(key(feature)));
  if (rows.length === left.length) return { rows: [], features: [] };
  // Hundreds of new wordings on both sides would take very long to compare, so there only the numbers count.
  if (rows.length * left.length <= 10_000) [rows, left] = [rows.filter((item) => !left.some((feature) => isRewording(item.text, feature))), left.filter((feature) => !rows.some((item) => isRewording(item.text, feature)))];
  return rows.length > left.length ? { rows: rows.filter((item) => !isSettledPriority(item.priority)), features: [] } : { rows: [], features: rows.length < left.length ? left : [] };
}

/** Words that add a detail: "Login" and "Login with a phone code", but not "Login and payments". */
const DETAIL = /^(?:\s*[:(]|\s+(?:[-–—]|(?:with|without|by|via|using|for|in|on|from|to|as|at|through)\b))/i;

/**
 * True when one text is clearly a new wording of the other: the same words in the same order.
 * A swapped, moved or extra word is not enough, because the criteria of "Convert PDF to Word"
 * are wrong for "Convert Word to PDF".
 */
export function isRewording(before: string, after: string): boolean {
  const [short, long] = [before, after].map((text) => text.toLowerCase()).sort((a, b) => a.length - b.length) as [string, string];
  if (long.startsWith(short) && DETAIL.test(long.slice(short.length))) return true;
  const [a, b] = [words(short), words(long)];
  if (a.length && a.join("") === b.join("")) return true;
  const [left, right] = [a, b].map((all) => all.filter((word) => !/^(?:an?|the)$/.test(word))) as [string[], string[]];
  return left.length > 0 && left.length === right.length && left.every((word, index) => isSameWord(word, right[index]!));
}

/** Allows a plural and, in longer words, two swapped letters. One other letter can be another word: contact, contract. */
function isSameWord(a: string, b: string): boolean {
  if (a === b || `${a}s` === b || `${b}s` === a) return true;
  const sorted = (word: string) => [...word].sort().join("");
  return a.length >= 6 && a.length <= 40 && sorted(a) === sorted(b) && editDistance(a, b) === 1;
}

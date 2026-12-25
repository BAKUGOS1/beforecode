import { findBlocks } from "./blocks.js";
import { restore } from "./context.js";
import { headingKey, isDividerRow, scanLines, splitRow } from "./markdown.js";
import { isUnknown, plainLine } from "./placeholder.js";
import { editDistance, words } from "./text.js";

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

/** Reads the rows below the first divider. Without one, every row is read with the usual columns. */
export function readTable(lines: string[]): { header: string[]; divider: number; columns: RequirementColumns; rows: RequirementRow[] } {
  const divider = lines.findIndex(isDividerRow);
  const header = (divider > 0 ? splitRow(lines[divider - 1]!) : null) ?? COLUMNS;
  const columns = requirementColumns(header);
  const rows = lines.flatMap((line, index) => {
    const cells = index > divider && !isDividerRow(line) ? splitRow(line) : null;
    if (!cells) return [];
    const cell = (column: number) => restore((cells[column] ?? "").replaceAll("\\|", "|"));
    const untouched = cells.every((value, column) =>
      isUnknown(value) || (column !== columns.text && (value === "Must" || /^FR-\d+$/i.test(value))));
    return [{ id: cell(columns.id), text: cell(columns.text), priority: cell(columns.priority), criteria: cell(columns.criteria), line: index + 1, untouched }];
  });
  return { header, divider, columns, rows };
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

/** Words that add a detail: "Login" and "Login with a phone code", but not "Login" and "Login history". */
const DETAIL = /^(?:\s*[:,;(]|\s+(?:[-–—]|(?:with|without|by|via|using|for|in|on|from|to|and|as|at|through)\b))/i;

/**
 * True when one text is clearly a new wording of the other. A swapped word is not enough:
 * "Import data" and "Export data" look alike, but the criteria of one are wrong for the other.
 */
export function isRewording(before: string, after: string): boolean {
  const [short, long] = [before, after].map((text) => text.toLowerCase()).sort((a, b) => a.length - b.length) as [string, string];
  if (long.startsWith(short) && DETAIL.test(long.slice(short.length))) return true;
  const [few, many] = [words(short), words(long)].sort((a, b) => a.length - b.length) as [string[], string[]];
  if (!few.length) return false;
  if (few.join("") === many.join("")) return true;
  const left = [...many];
  const allFound = few.every((word) => {
    const index = left.findIndex((other) => isSameWord(word, other));
    if (index !== -1) left.splice(index, 1);
    return index !== -1;
  });
  return allFound && few.length / many.length >= 2 / 3;
}

/** Allows a plural and, in longer words, one typing mistake. */
function isSameWord(a: string, b: string): boolean {
  if (a === b || `${a}s` === b || `${b}s` === a) return true;
  return Math.min(a.length, b.length) >= 6 && Math.max(a.length, b.length) <= 40 && editDistance(a, b) <= 1;
}

import { appendText, blockState, findBlocks, neutralize, renderBlock, replaceBlocks, type Block } from "./blocks.js";
import { UNKNOWN, formatValue, type ProjectContext } from "./context.js";
import { headingKey, isDividerRow, linesToText, parseOutline, splitRow, tableCell } from "./markdown.js";
import { isDecided, isUnknown } from "./placeholder.js";
import { QUESTIONS, type Answers } from "./questions.js";
import { COLUMNS, TABLE, isRewording, isSettledPriority, readTable, requirementColumns, unpairedFeatures } from "./requirements.js";
import { fingerprint, normalizeNewlines, squash } from "./text.js";

const DIVIDER = `|${COLUMNS.map(() => "---").join("|")}|`;

/** The field of the project context that each block shows. */
export const BLOCK_FIELDS = new Map<string, keyof ProjectContext>([
  ["idea", "idea"],
  ["problem", "problem"],
  ["users", "users"],
  ["goals", "goals"],
  ["features", "features"],
  ["out-of-scope", "outOfScope"],
  ["tech", "tech"],
  ["ai-mode", "aiMode"],
  ["deadline", "deadline"],
  ["commands", "commands"]
]);

/** "answer-metric" shows the answer to the question "metric". The project context answers "answer-users". */
const ANSWER = /^answer-(.+)$/;

/** Blocks that documents made with 0.3 do not have. Nobody can tell whether a person deleted one or never had it. */
const NEWER = /^(?:goals|commands|answer-.+)$/;

/** The context field that a block shows, also when it is the answer to a question. */
export function blockField(name: string): keyof ProjectContext | undefined {
  const answer = ANSWER.exec(name)?.[1];
  return answer === undefined ? BLOCK_FIELDS.get(name) : QUESTIONS.find((question) => question.id === answer)?.field;
}

/** True when only the questions file fills this block, and not the project context. */
export function comesFromQuestions(name: string): boolean {
  return ANSWER.test(name) && !blockField(name);
}

/** Null means that nothing is known about this block, so it stays as it is. */
function blockValue(name: string, context: ProjectContext, answers: Answers): string | null {
  const field = blockField(name);
  return field ? formatValue(context[field]) : answers.get(ANSWER.exec(name)?.[1] ?? "") ?? null;
}

export function renderTemplate(template: string, context: ProjectContext, answers: Answers = new Map()): string {
  const variables: Record<string, string> = {
    projectName: neutralize(context.projectName),
    projectType: context.projectType
  };
  return normalizeNewlines(template)
    .replace(/^[ \t]*\{\{\s*block:([a-z0-9-]+)\s*\}\}[ \t]*$|\{\{\s*([A-Za-z]+)\s*\}\}/gm, (all, block?: string, variable?: string) => {
      if (block === TABLE) return renderTable(context);
      if (block) {
        const value = blockValue(block, context, answers) ?? (ANSWER.test(block) ? UNKNOWN : null);
        return value === null ? all : renderBlock(block, value);
      }
      return variable && Object.hasOwn(variables, variable) ? variables[variable]! : all;
    });
}

/** A requirement that is still planned, although its feature left the context. */
export interface RequirementConflict {
  feature: string;
  id: string;
  priority: string;
}

/** A feature with a row became out of scope, and these rows may describe it in other words. */
export interface Reworded {
  features: string[];
  rows: RequirementConflict[];
}

export interface SyncResult {
  content: string;
  /** Blocks that received a new value. */
  updated: string[];
  /** Blocks a person edited, whose context value has changed since. */
  kept: string[];
  /** Things a person has to look at. */
  notes: string[];
  conflicts: RequirementConflict[];
  reworded?: Reworded;
}

/** The names of the blocks that a template asks for. */
export function templateBlocks(template: string): string[] {
  return [...template.matchAll(/\{\{\s*block:([a-z0-9-]+)\s*\}\}/g)].map((match) => match[1]!);
}

/** Adds sections of a finished template to the end of a document that lacks them. */
export function addSections(document: string, finished: string, titles: string[]): string {
  const sections = parseOutline(finished).sections.filter(({ title }) => titles.includes(title));
  return appendText(document, sections.map(({ title, lines }) => `## ${title}\n\n${linesToText(lines)}`).join("\n\n"));
}

/** The managed blocks that a document from this template should have, but does not. Newer blocks are not counted. */
export function missingBlocks(template: string, document: string): string[] {
  const found = new Set(findBlocks(document).map((block) => block.name));
  const headings = new Set(parseOutline(document).sections.map((section) => headingKey(section.title)));
  // Documents from v0.2 have a "Source Context" section and never had markers.
  const isOld = headings.has("source context");
  const missing = parseOutline(template).sections.flatMap((section) => {
    // Deleting a whole section is a decision. Deleting only its markers cuts it off from sync.
    return !isOld && !headings.has(headingKey(section.title)) ? [] : templateBlocks(linesToText(section.lines));
  });
  return [...new Set(missing)].filter((name) => !found.has(name) && !NEWER.test(name));
}

/**
 * Brings the managed blocks of one document up to date and touches nothing else.
 * `lastId` is the highest requirement number that any document names. A new row gets a higher one,
 * so a task for a deleted FR-003 can never count as the task for a new feature.
 */
export function syncDocument(markdown: string, context: ProjectContext, answers: Answers = new Map(), lastId = 0): SyncResult {
  const result: SyncResult = { content: markdown, updated: [], kept: [], notes: [], conflicts: [] };
  const replacements = new Map<Block, string>();
  for (const block of findBlocks(markdown)) {
    if (block.name === TABLE) {
      const merged = mergeTable(block, context.features.filter(isDecided), context.outOfScope, lastId);
      if (merged.text) {
        replacements.set(block, merged.text);
        result.updated.push(block.name);
      }
      result.notes.push(...merged.notes);
      result.conflicts.push(...merged.conflicts);
      if (merged.reworded) result.reworded = merged.reworded;
      continue;
    }
    const value = blockValue(block.name, context, answers);
    if (value === null) continue;
    const state = blockState(block, value);
    // While a question has no answer, the person's own text hides nothing.
    if (state === "edited" && !(ANSWER.test(block.name) && isUnknown(value))) result.kept.push(block.name);
    if (state !== "stale") continue;
    replacements.set(block, renderBlock(block.name, value));
    result.updated.push(block.name);
  }
  if (replacements.size) result.content = replaceBlocks(markdown, replacements);
  return result;
}

/** The same for a feature in the context and for its cell in the table. */
function featureStamp(feature: string): string {
  return fingerprint(squash(feature.replaceAll("\\|", "|")).toLowerCase());
}

function row(cells: string[]): string {
  return `| ${cells.join(" | ")} |`;
}

function requirementId(number: number): string {
  return `FR-${String(number).padStart(3, "0")}`;
}

function requirementCell(feature: string): string {
  return tableCell(neutralize(feature));
}

/** Fills the columns the table really has, also when the person added or moved some. */
function requirementRow(header: string[], id: string, feature: string): string {
  const columns = requirementColumns(header);
  return row(
    header.map((_, index) => {
      if (index === columns.text) return requirementCell(feature);
      if (index === columns.id) return id;
      return index === columns.priority ? "Must" : UNKNOWN;
    })
  );
}

/** Changes one cell and leaves the others exactly as they are. */
function replaceCell(line: string, column: number, text: string): string {
  return line.split(/(?<!\\)\|/).map((cell, index) => (index === column + 1 ? ` ${text} ` : cell)).join("|");
}

function renderTable(context: ProjectContext): string {
  const decided = context.features.filter(isDecided);
  const rows = (decided.length ? decided : [UNKNOWN]).map((feature, index) => requirementRow(COLUMNS, requirementId(index + 1), feature));
  return renderBlock(TABLE, [row(COLUMNS), DIVIDER, ...rows].join("\n"), decided.map(featureStamp).join(","));
}

interface MergedTable {
  /** The whole block, when it changed. */
  text?: string;
  notes: string[];
  conflicts: RequirementConflict[];
  reworded?: Reworded;
}

/**
 * The requirements table is shared: BeforeCode adds rows, the person fills them in.
 * The marker remembers which features already have a row, so a reworded row is not added twice.
 */
function mergeTable(block: Block, features: string[], outOfScope: string[], lastId: number): MergedTable {
  const lines = block.body.split("\n");
  const { header, head, divider, columns, rows } = readTable(lines);
  const written = new Map(rows.filter((item) => item.text).map((item) => [featureStamp(item.text), item]));
  const untouched = new Set(rows.filter((item) => item.untouched).map((item) => item.line - 1));
  // Deleting or emptying all rows asks for the features again. Any text of the person's own is a decision.
  const isCleared = lines.every((line, index) => !line.trim() || index === head || isDividerRow(line) || untouched.has(index));
  const known = new Set(isCleared ? [] : block.stamp.split(",").filter(Boolean));
  const wanted = new Map(features.map((feature) => [featureStamp(feature), feature]));
  const appeared = [...wanted.keys()].filter((item) => !known.has(item));
  const fresh = appeared.filter((item) => !written.has(item)).map((item) => wanted.get(item)!);
  const gone = [...known].filter((item) => !wanted.has(item));
  const lost = gone.filter((item) => !written.has(item));
  const left = gone.flatMap((item) => written.get(item) ?? []);
  const stale = left.filter((item) => !isSettledPriority(item.priority));
  // A row for later counts here too, or a new wording would bring its feature back as a Must.
  // The other rows are in the note anyway, so many changes at once are not compared one by one.
  const similar = left.filter((item) => (fresh.length === 1 || isSettledPriority(item.priority)) && fresh.some((feature) => isRewording(item.text, feature)));

  if (similar.length === 1 && fresh.length === 1 && !lost.length && stale.every((item) => item === similar[0])) {
    const { id, text, line } = similar[0]!;
    lines[line - 1] = replaceCell(lines[line - 1]!, columns.text, requirementCell(fresh[0]!));
    const stamp = [...[...known].filter((item) => item !== featureStamp(text)), ...appeared].join(",");
    return { text: renderBlock(TABLE, lines.join("\n"), stamp), notes: [`renamed: ${text} -> ${fresh[0]} (${id || "its row is"} kept)`], conflicts: [] };
  }

  // The untouched first row makes room for a real feature. A row with any own text stays.
  const kept = lines.filter((_, index) => !fresh.length || !untouched.has(index));
  const highest = kept.reduce((top, line) => Math.max(top, Number(/\bFR-(\d+)/i.exec(line)?.[1] ?? 0)), isCleared ? 0 : lastId);
  const added = fresh.map((feature, index) => ({ id: requirementId(highest + index + 1), feature }));

  const asConflict = ({ id, text, priority }: (typeof rows)[number]): RequirementConflict => ({ feature: text, id, priority });
  const conflicts = stale.map(asConflict);
  // A reworded row has lost the words of its feature, but the marker still knows the feature. A row too many may be that one.
  const excluded = new Map(outOfScope.map((item) => [featureStamp(item), item]));
  const dropped = lost.filter((item) => excluded.has(item));
  const planned = dropped.length ? rows.filter((item) => isDecided(item.text) && !isSettledPriority(item.priority) && !left.includes(item)) : [];
  const spare = unpairedFeatures(planned, planned.length ? features.filter((feature) => !fresh.includes(feature)) : []);
  const isReworded = spare.rows.length > spare.features.length;
  const reworded = isReworded ? { reworded: { features: dropped.map((item) => excluded.get(item)!), rows: spare.rows.map(asConflict) } } : {};
  const notes: string[] = [];
  const unclear = left.filter((item) => !isSettledPriority(item.priority) || similar.includes(item)).map(({ id, text }) => ({ id, feature: text }));
  if (unclear.length) {
    const list = (items: { id: string; feature: string }[]) => items.map(({ id, feature }) => `${id} ${feature}`.trim()).join(", ");
    const news = added.length ? `. New: ${list(added)}. If this is only a new wording, keep one row` : "";
    notes.push(`requirements no longer in the context: ${list(unclear)}${news}`);
  } else if (lost.length > appeared.length - fresh.length) {
    // A row and a feature that got the same new wording match again, so there is nothing to check.
    notes.push("a feature was removed from the context, so check that no row still describes it");
  }

  // Forget a removed feature once its row is gone, so it gets a new row if it ever comes back.
  const stamp = [...[...known].filter((item) => wanted.has(item) || written.has(item) || (isReworded && excluded.has(item))), ...appeared].join(",");
  if (stamp === [...known].join(",") && !fresh.length) return { notes, conflicts, ...reworded };

  if (divider === -1 && fresh.length) {
    if (head !== -1) kept.splice(head + 1, 0, `|${header.map(() => "---").join("|")}|`);
    else {
      if (kept.some((line) => line.trim())) kept.push("");
      kept.push(row(COLUMNS), DIVIDER);
    }
  }
  const last = kept.findLastIndex((line) => splitRow(line) !== null);
  const body = [...kept.slice(0, last + 1), ...added.map(({ id, feature }) => requirementRow(header, id, feature)), ...kept.slice(last + 1)].join("\n");
  return { text: renderBlock(TABLE, body, stamp), notes, conflicts, ...reworded };
}

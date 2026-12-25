import { findBlocks, isEdited, neutralize, renderBlock, replaceBlocks, type Block } from "./blocks.js";
import { UNKNOWN, formatList, formatText, type ProjectContext } from "./context.js";
import { headingKey, isDividerRow, linesToText, parseOutline, splitRow, tableCell } from "./markdown.js";
import { isDecided, isUnknown } from "./placeholder.js";
import { detectEol, fingerprint, normalizeNewlines, squash } from "./text.js";

const TABLE = "features-table";
const COLUMNS = ["ID", "Requirement", "Priority", "Acceptance Criteria"];

function blockValue(name: string, context: ProjectContext): string | null {
  switch (name) {
    case "idea": return formatText(context.idea);
    case "problem": return formatText(context.problem);
    case "users": return formatList(context.users);
    case "features": return formatList(context.features);
    case "out-of-scope": return formatList(context.outOfScope);
    case "tech": return formatList(context.tech);
    case "ai-mode": return formatText(context.aiMode);
    case "deadline": return formatText(context.deadline);
    default: return null;
  }
}

export function renderTemplate(template: string, context: ProjectContext): string {
  const variables: Record<string, string> = {
    projectName: neutralize(context.projectName),
    projectType: context.projectType
  };
  return normalizeNewlines(template)
    .replace(/^[ \t]*\{\{\s*block:([a-z-]+)\s*\}\}[ \t]*$|\{\{\s*([A-Za-z]+)\s*\}\}/gm, (all, block?: string, variable?: string) => {
      if (block === TABLE) return renderTable(context);
      if (block) {
        const value = blockValue(block, context);
        return value === null ? all : renderBlock(block, value);
      }
      return variable && Object.hasOwn(variables, variable) ? variables[variable]! : all;
    });
}

export interface SyncResult {
  content: string;
  /** Blocks that received a new value. */
  updated: string[];
  /** Blocks a person edited, whose context value has changed since. */
  kept: string[];
  /** Things a person has to look at. */
  notes: string[];
}

/** The managed blocks that a document from this template should have, but does not. */
export function missingBlocks(template: string, document: string): string[] {
  const found = new Set(findBlocks(document).map((block) => block.name));
  const headings = new Set(parseOutline(document).sections.map((section) => headingKey(section.title)));
  // Documents from v0.2 have a "Source Context" section and never had markers.
  const isOld = headings.has("source context");
  const missing = parseOutline(template).sections.flatMap((section) => {
    const names = [...linesToText(section.lines).matchAll(/\{\{\s*block:([a-z-]+)\s*\}\}/g)].map((match) => match[1]!);
    // Deleting a whole section is a decision. Deleting only its markers cuts it off from sync.
    return !isOld && !headings.has(headingKey(section.title)) ? [] : names;
  });
  return [...new Set(missing)].filter((name) => !found.has(name));
}

/** Brings the managed blocks of one document up to date and touches nothing else. */
export function syncDocument(markdown: string, context: ProjectContext): SyncResult {
  const result: SyncResult = { content: markdown, updated: [], kept: [], notes: [] };
  const replacements = new Map<Block, string>();
  for (const block of findBlocks(markdown)) {
    if (block.name === TABLE) {
      const merged = mergeTable(block, context.features.filter(isDecided));
      if (merged.text) {
        replacements.set(block, merged.text);
        result.updated.push(block.name);
      }
      if (merged.note) result.notes.push(merged.note);
      continue;
    }
    const value = blockValue(block.name, context);
    if (value === null || block.body === value) continue;
    if (isEdited(block)) {
      result.kept.push(block.name);
    } else {
      replacements.set(block, renderBlock(block.name, value));
      result.updated.push(block.name);
    }
  }
  if (replacements.size) result.content = withEol(replaceBlocks(markdown, replacements), detectEol(markdown));
  return result;
}

export function withEol(text: string, eol: "\r\n" | "\n"): string {
  return eol === "\n" ? text : normalizeNewlines(text).replaceAll("\n", eol);
}

function featureStamp(feature: string): string {
  return fingerprint(squash(feature).toLowerCase());
}

function row(cells: string[]): string {
  return `| ${cells.join(" | ")} |`;
}

/** Fills the columns the table really has, also when the person added or moved some. */
function requirementRow(columns: string[], number: number, feature: string): string {
  return row(
    columns.map((column, index) => {
      if (index === requirementColumn(columns)) return tableCell(neutralize(feature));
      if (/\bid$/.test(headingKey(column))) return `FR-${String(number).padStart(3, "0")}`;
      return headingKey(column) === "priority" ? "Must" : UNKNOWN;
    })
  );
}

function requirementColumn(columns: string[]): number {
  const keys = columns.map(headingKey);
  const exact = keys.findIndex((key) => /^(?:requirements?|features?)$/.test(key));
  const close = keys.findIndex((key) => /requirement|feature/.test(key) && !/\b(?:id|no|number|area)$/.test(key));
  return [exact, close].find((index) => index !== -1) ?? Math.min(1, columns.length - 1);
}

function renderTable(context: ProjectContext): string {
  const decided = context.features.filter(isDecided);
  const rows = (decided.length ? decided : [UNKNOWN]).map((feature, index) => requirementRow(COLUMNS, index + 1, feature));
  return renderBlock(TABLE, [row(COLUMNS), `|${COLUMNS.map(() => "---").join("|")}|`, ...rows].join("\n"), decided.map(featureStamp).join(","));
}

/**
 * The requirements table is shared: BeforeCode adds rows, the person fills them in.
 * The marker remembers which features already have a row, so a reworded row is not added twice.
 */
function mergeTable(block: Block, features: string[]): { text?: string; note?: string } {
  const lines = block.body.split("\n");
  const divider = lines.findIndex(isDividerRow);
  const columns = (divider > 0 ? splitRow(lines[divider - 1]!) : null) ?? COLUMNS;
  const requirement = requirementColumn(columns);
  const rows = lines.map((line, index) => (index > divider ? splitRow(line) : null));
  const written = new Map(
    rows.flatMap((cells) => (cells?.[requirement] ? [[featureStamp(cells[requirement].replaceAll("\\|", "|")), cells[requirement]] as const] : []))
  );

  const known = new Set(block.stamp.split(",").filter(Boolean));
  const wanted = new Map(features.map((feature) => [featureStamp(feature), feature]));
  const fresh = [...wanted].filter(([stamp]) => !known.has(stamp) && !written.has(stamp)).map(([, feature]) => feature);
  const gone = [...known].filter((stamp) => !wanted.has(stamp));
  const named = gone.flatMap((stamp) => written.get(stamp) ?? []);
  let note: string | undefined;
  if (named.length) note = `requirements no longer in the context: ${named.join(", ")}`;
  else if (gone.length) note = "a feature was removed from the context, so check that no row still describes it";

  // Forget a removed feature once its row is gone, so it gets a new row if it ever comes back.
  const stamp = [...[...known].filter((item) => wanted.has(item) || written.has(item)), ...[...wanted.keys()].filter((item) => !known.has(item))].join(",");
  if (stamp === [...known].join(",") && !fresh.length) return note ? { note } : {};

  // The untouched first row makes room for a real feature. A row with any own text stays.
  const kept = lines.filter((_, index) => {
    const cells = rows[index];
    const untouched = cells?.every((cell, column) => isUnknown(cell) || /^FR-\d+$/i.test(cell) || (column !== requirement && cell === "Must"));
    return !(untouched && fresh.length);
  });
  if (divider === -1 && fresh.length) {
    if (kept.some((line) => line.trim())) kept.push("");
    kept.push(row(COLUMNS), `|${COLUMNS.map(() => "---").join("|")}|`);
  }
  const highest = kept.reduce((top, line) => Math.max(top, Number(/\bFR-(\d+)/i.exec(line)?.[1] ?? 0)), 0);
  const last = kept.findLastIndex((line) => splitRow(line) !== null);
  const added = fresh.map((feature, index) => requirementRow(columns, highest + index + 1, feature));
  const body = [...kept.slice(0, last + 1), ...added, ...kept.slice(last + 1)].join("\n");
  const text = renderBlock(TABLE, body, stamp);
  return note ? { text, note } : { text };
}

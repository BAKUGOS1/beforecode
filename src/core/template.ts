import { findBlocks, isEdited, neutralize, renderBlock, replaceBlocks, type Block } from "./blocks.js";
import { UNKNOWN, formatList, formatText, isUnknown, type ProjectContext } from "./context.js";
import { isDividerRow, splitRow, tableCell } from "./markdown.js";
import { detectEol, fingerprint, normalizeNewlines, squash } from "./text.js";

const TABLE = "features-table";
const TABLE_HEAD = "| ID | Requirement | Priority | Acceptance Criteria |\n|---|---|---|---|";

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

/** Brings the managed blocks of one document up to date and touches nothing else. */
export function syncDocument(markdown: string, context: ProjectContext): SyncResult {
  const result: SyncResult = { content: markdown, updated: [], kept: [], notes: [] };
  const replacements = new Map<Block, string>();
  for (const block of findBlocks(markdown)) {
    if (block.name === TABLE) {
      const merged = mergeTable(block, context.features);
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

function featureStamp(features: string[]): string {
  return features.map((feature) => fingerprint(squash(feature).toLowerCase())).join(",");
}

function tableRow(number: number, feature: string): string {
  return `| FR-${String(number).padStart(3, "0")} | ${tableCell(neutralize(feature))} | Must | ${UNKNOWN} |`;
}

function renderTable(context: ProjectContext): string {
  const features = context.features.length ? context.features : [UNKNOWN];
  const rows = features.map((feature, index) => tableRow(index + 1, feature));
  return renderBlock(TABLE, [TABLE_HEAD, ...rows].join("\n"), featureStamp(context.features));
}

/**
 * The requirements table is shared: BeforeCode adds rows, the person fills them in.
 * The marker remembers which features already have a row, so a reworded row is not added twice.
 */
function mergeTable(block: Block, features: string[]): { text?: string; note?: string } {
  const known = block.stamp.split(",").filter(Boolean);
  const wanted = features.map((feature) => ({ feature, stamp: featureStamp([feature]) }));
  const fresh = wanted.filter(({ stamp }) => !known.includes(stamp));
  const gone = known.filter((stamp) => !wanted.some((item) => item.stamp === stamp));

  const lines = block.body.split("\n");
  const cells = lines.map((line) => (isDividerRow(line) ? null : splitRow(line)));
  let note: string | undefined;
  if (gone.length) {
    const named = cells.flatMap((row) => (row?.[1] && gone.includes(featureStamp([row[1].replaceAll("\\|", "|")])) ? [row[1]] : []));
    note = named.length
      ? `requirements no longer in the context: ${named.join(", ")}`
      : "a feature was removed from the context, so review the requirements table";
  }
  if (!fresh.length) return note ? { note } : {};

  // A row that was never filled in makes room for the first real feature.
  const kept = lines.filter((_, index) => {
    const row = cells[index];
    return !(row && /^FR-\d+$/i.test(row[0] ?? "") && isUnknown(row[1] ?? "") && isUnknown(row[3] ?? ""));
  });
  const highest = Math.max(0, ...kept.map((line) => Number(/^\s*\|\s*FR-(\d+)/i.exec(line)?.[1] ?? 0)));
  let last = kept.findLastIndex((line) => splitRow(line) !== null);
  if (last === -1) {
    kept.push(...(kept.some((line) => line.trim()) ? [""] : []), ...TABLE_HEAD.split("\n"));
    last = kept.length - 1;
  }
  kept.splice(last + 1, 0, ...fresh.map(({ feature }, index) => tableRow(highest + index + 1, feature)));
  const stamp = [...known, ...fresh.map((item) => item.stamp)].join(",");
  const text = renderBlock(TABLE, kept.join("\n"), stamp);
  return note ? { text, note } : { text };
}

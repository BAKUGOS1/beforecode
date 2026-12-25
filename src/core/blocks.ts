import { detectEol, fingerprint, joinRaw, splitRaw } from "./text.js";
import { closeFence, scanLines } from "./markdown.js";

/**
 * A managed block is the part of a document BeforeCode may update:
 *
 *   <!-- beforecode:problem 1a2b3c4d -->
 *   Clients need one place to track work
 *   <!-- /beforecode:problem -->
 *
 * The opening marker stores a fingerprint of the text BeforeCode last wrote.
 * If the text no longer matches, a person edited it, and it is left alone.
 * Everything outside the markers always belongs to the person.
 */
export interface Block {
  name: string;
  stamp: string;
  body: string;
  /** Line numbers of the two markers. */
  start: number;
  end: number;
}

const OPEN = /^\s*<!--\s*beforecode:([a-z][a-z0-9-]*)(?:\s+([a-z0-9,]*))?\s*-->\s*$/;
const CLOSE = /^\s*<!--\s*\/beforecode:([a-z][a-z0-9-]*)\s*-->\s*$/;

export function renderBlock(name: string, body: string, stamp = fingerprint(body)): string {
  return `<!-- beforecode:${name} ${stamp} -->\n${body.trim()}\n<!-- /beforecode:${name} -->`;
}

export function findBlocks(markdown: string): Block[] {
  const lines = scanLines(markdown);
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const open = lines[i]!.code ? null : OPEN.exec(lines[i]!.text);
    if (!open) continue;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (lines[j]!.code) continue;
      // A second opening marker means this block was never closed: leave it alone.
      if (OPEN.test(lines[j]!.text)) break;
      const close = CLOSE.exec(lines[j]!.text);
      if (!close) continue;
      if (close[1] === open[1]) {
        const body = lines.slice(i + 1, j).map((line) => line.text).join("\n").trim();
        blocks.push({ name: open[1]!, stamp: open[2] ?? "", body, start: i, end: j });
        i = j;
      }
      break;
    }
  }
  return blocks;
}

export function isEdited(block: Block): boolean {
  return block.body !== "" && fingerprint(block.body) !== block.stamp;
}

/**
 * - `current`: the block holds this text, and its marker says so.
 * - `stale`: BeforeCode may write the text.
 * - `edited`: a person changed the block, so it stays.
 */
export function blockState(block: Block, body: string): "current" | "stale" | "edited" {
  // A person who made the same edit here has the right text. Only the fingerprint is old then.
  if (block.body === body.trim()) return isEdited(block) ? "stale" : "current";
  return isEdited(block) ? "edited" : "stale";
}

/** Replaces whole blocks. Every byte outside the markers stays as it is, also a mix of line endings. */
export function replaceBlocks(markdown: string, replacements: Map<Block, string>): string {
  const lines = splitRaw(markdown);
  const parts: string[] = [];
  let next = 0;
  for (const [block, text] of [...replacements].sort(([a], [b]) => a.start - b.start)) {
    const open = lines[block.start]!;
    const close = lines[block.end]!;
    const before = open.text.slice(0, open.text.length - open.text.trimStart().length);
    const after = close.text.slice(close.text.trimEnd().length) + close.end;
    parts.push(joinRaw(lines.slice(next, block.start)), before, text.replaceAll("\n", open.end), after);
    next = block.end + 1;
  }
  return parts.join("") + joinRaw(lines.slice(next));
}

/** Adds text at the end, after a blank line, and changes no byte before it. */
export function appendText(markdown: string, text: string): string {
  const lines = splitRaw(markdown);
  const last = lines.at(-1)!.text;
  const closed = closeFence(markdown);
  let gap = last ? "\n\n" : lines.at(-2)?.text.trim() ? "\n" : "";
  // An open code block would swallow the new text, so it is closed first.
  if (closed !== markdown) gap = `${last ? "\n" : ""}${closed.slice(closed.lastIndexOf("\n") + 1)}\n\n`;
  return markdown + `${gap}${text}\n`.replaceAll("\n", detectEol(markdown));
}

/** Stops user text from opening or closing a comment, which could fake a marker. */
export function neutralize(text: string): string {
  return text.replaceAll("<!--", "&lt;!--").replaceAll("-->", "--&gt;");
}

import { fingerprint, normalizeNewlines } from "./text.js";
import { scanLines } from "./markdown.js";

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

export function replaceBlocks(markdown: string, replacements: Map<Block, string>): string {
  const lines = normalizeNewlines(markdown).split("\n");
  const parts: string[] = [];
  let next = 0;
  for (const [block, text] of [...replacements].sort(([a], [b]) => a.start - b.start)) {
    if (block.start > next) parts.push(lines.slice(next, block.start).join("\n"));
    parts.push(text);
    next = block.end + 1;
  }
  if (next < lines.length) parts.push(lines.slice(next).join("\n"));
  return parts.join("\n");
}

/** Stops user text from opening or closing a comment, which could fake a marker. */
export function neutralize(text: string): string {
  return text.replaceAll("<!--", "&lt;!--").replaceAll("-->", "--&gt;");
}

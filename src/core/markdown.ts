import { normalizeNewlines, squash } from "./text.js";

export interface Line {
  text: string;
  /** True for lines inside a fenced code block, including the fences. */
  code: boolean;
}

export interface Section {
  title: string;
  level: number;
  /** Lines below the heading, up to the next heading of the same or a higher level. */
  lines: Line[];
}

/** Splits text into lines and marks fenced code, so "# comment" in code is never a heading. */
export function scanLines(markdown: string): Line[] {
  let fence: { char: string; length: number } | null = null;
  return normalizeNewlines(markdown).split("\n").map((text) => {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (!fence) {
      if (match && !(match[1]!.startsWith("`") && match[2]!.includes("`"))) {
        fence = { char: match[1]![0]!, length: match[1]!.length };
        return { text, code: true };
      }
      return { text, code: false };
    }
    if (match && match[1]![0] === fence.char && match[1]!.length >= fence.length && !match[2]!.trim()) {
      fence = null;
    }
    return { text, code: true };
  });
}

export function parseHeading(line: Line): { level: number; title: string } | null {
  if (line.code) return null;
  const marks = /^ {0,3}(#{1,6})(?=[ \t]|$)/.exec(line.text);
  if (!marks) return null;
  const words = squash(line.text.slice(marks[0].length)).split(" ");
  if (/^#+$/.test(words.at(-1)!)) words.pop();
  return { level: marks[1]!.length, title: words.join(" ") };
}

/** A line of dashes, stars or underscores that separates two parts. */
export const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

export interface Outline {
  title: string | null;
  /** How many lines of the preamble stand above the title. */
  titleAt: number;
  /** Lines before the first level-2 heading, without the title line. */
  preamble: Line[];
  sections: Section[];
}

/** Reads a document as one title plus its level-2 sections. */
export function parseOutline(markdown: string): Outline {
  const outline: Outline = { title: null, titleAt: 0, preamble: [], sections: [] };
  let current: Section | null = null;
  for (const line of scanLines(markdown)) {
    const heading = parseHeading(line);
    if (heading?.level === 1 && outline.title === null && !current) {
      outline.title = heading.title;
      outline.titleAt = outline.preamble.length;
    } else if (heading && heading.level <= 2) {
      current = { title: heading.title, level: heading.level, lines: [] };
      outline.sections.push(current);
    } else {
      (current ? current.lines : outline.preamble).push(line);
    }
  }
  return outline;
}

/** Compares headings without case, numbering or punctuation: "2. Non-Goals" equals "non goals". */
export function headingKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/^\s*\d+(\.\d+)*[.):]?\s+/, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
}

export function linesToText(lines: Line[]): string {
  return lines.map((line) => line.text).join("\n").trim();
}

/** Pushes headings below `minLevel`, so pasted text cannot break the document around it. */
export function demoteHeadings(markdown: string, minLevel: number): string {
  const lines = scanLines(markdown);
  const highest = lines.reduce((level, line) => Math.min(level, parseHeading(line)?.level ?? level), 6);
  const shift = Math.max(0, minLevel - highest);
  if (!shift) return linesToText(lines);
  return lines
    .map((line) => {
      const heading = parseHeading(line);
      return heading ? `${"#".repeat(Math.min(6, heading.level + shift))} ${heading.title}` : line.text;
    })
    .join("\n")
    .trim();
}

/** Blanks out HTML comments while keeping the number of lines the same. */
export function stripComments(lines: Line[]): Line[] {
  let open = false;
  return lines.map((line) => {
    if (line.code && !open) return line;
    let rest = line.text;
    let kept = "";
    while (rest) {
      if (open) {
        const end = rest.indexOf("-->");
        if (end === -1) break;
        rest = rest.slice(end + 3);
        open = false;
        continue;
      }
      // Whatever comes first wins: a comment, or `inline code` that may contain "<!--".
      const next = /<!--|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/.exec(rest);
      if (!next) {
        kept += rest;
        break;
      }
      const isComment = next[1] === undefined;
      kept += rest.slice(0, next.index) + (isComment ? "" : next[0]);
      rest = rest.slice(next.index + next[0].length);
      open = isComment;
    }
    return { text: kept, code: line.code };
  });
}

export function splitRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return null;
  const cells = trimmed.replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/);
  return cells.map((cell) => cell.trim());
}

export function isDividerRow(line: string): boolean {
  const cells = splitRow(line);
  return cells !== null && cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

export function tableCell(value: string): string {
  return squash(value).replace(/(?<!\\)\|/g, "\\|");
}

/** Closes a code fence that was left open, so it cannot swallow the text after it. */
export function closeFence(markdown: string): string {
  const isOpen = (text: string) => scanLines(text).at(-1)!.code;
  if (!isOpen(`${markdown}\n`)) return markdown;
  for (const { text } of scanLines(markdown)) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence && !isOpen(`${markdown}\n${fence}\n`)) return `${markdown.trimEnd()}\n${fence}`;
  }
  return markdown;
}

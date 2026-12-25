import {
  RULE,
  closeFence,
  demoteHeadings,
  headingKey,
  linesToText,
  isDividerRow,
  parseHeading,
  parseOutline,
  splitRow,
  stripComments,
  type Line,
  type Section
} from "./markdown.js";
import { appendText, neutralize } from "./blocks.js";
import { isDecided, isUnknown } from "./placeholder.js";
import { detectEol, joinRaw, splitRaw, squash } from "./text.js";

export const UNKNOWN = "TBD";
export const DEFAULT_NAME = "Untitled Project";
export const CONTEXT_FILE = "00-project-context.md";

/** What the person told us. Empty strings and lists mean "not known yet". */
export interface ProjectContext {
  projectName: string;
  projectType: string;
  idea: string;
  problem: string;
  users: string[];
  features: string[];
  outOfScope: string[];
  tech: string[];
  aiMode: string;
  deadline: string;
}

type TextField = "projectName" | "projectType" | "idea" | "problem" | "aiMode" | "deadline";
type ListField = "users" | "features" | "outOfScope" | "tech";

interface Field {
  key: TextField | ListField;
  title: string;
  list: boolean;
  aliases: string[];
}

const FIELDS: Field[] = [
  { key: "projectName", title: "Project Name", list: false, aliases: ["name"] },
  { key: "idea", title: "Raw Idea", list: false, aliases: ["idea", "overview", "summary", "description", "one line summary"] },
  { key: "problem", title: "Problem", list: false, aliases: ["problem statement", "the problem"] },
  { key: "users", title: "Target Users", list: true, aliases: ["users", "audience", "who is it for", "users and personas"] },
  { key: "projectType", title: "Project Type", list: false, aliases: ["type"] },
  { key: "features", title: "MVP Features", list: true, aliases: ["features", "mvp", "mvp scope", "core features", "must have features"] },
  { key: "outOfScope", title: "Out of Scope for v1", list: true, aliases: ["out of scope", "non goals", "not included"] },
  { key: "tech", title: "Tech Preferences", list: true, aliases: ["tech stack", "tech", "stack", "technology"] },
  { key: "aiMode", title: "AI Build Mode", list: false, aliases: ["ai mode"] },
  { key: "deadline", title: "Deadline or Launch Target", list: false, aliases: ["deadline", "timeline", "launch target", "launch date"] }
];

export function emptyContext(): ProjectContext {
  return {
    projectName: "",
    projectType: "",
    idea: "",
    problem: "",
    users: [],
    features: [],
    outOfScope: [],
    tech: [],
    aiMode: "",
    deadline: ""
  };
}

/** The fields an AI agent cannot work without, by their heading in the context file. */
export function contextGaps(context: ProjectContext): string[] {
  const needed: (TextField | ListField)[] = ["idea", "problem", "users", "features"];
  return FIELDS.filter((field) => needed.includes(field.key) && !isSettled(context[field.key])).map((field) => field.title);
}

/** The heading of a field in the context file. */
export function contextTitle(key: TextField | ListField): string {
  return FIELDS.find((field) => field.key === key)!.title;
}

export function isSettled(value: string | string[]): boolean {
  return Array.isArray(value) ? value.some(isDecided) : isDecided(value);
}

/** Splits at commas, but not inside brackets or numbers such as 1,000, and drops a joining "and". */
function splitCommas(text: string): string[] {
  // "TBD, ask Ravi" is one open point, not a feature called "ask Ravi".
  if (!isDecided(text)) return [text];
  const items = [""];
  let depth = 0;
  [...text].forEach((char, index, all) => {
    const isNumber = /\d/.test(all[index - 1] ?? "") && /\d/.test(all[index + 1] ?? "");
    if (/[([{]/.test(char)) depth += 1;
    else if (/[)\]}]/.test(char)) depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0 && !isNumber) items.push("");
    else items[items.length - 1] += char;
  });
  return items.map((item, index) => (index ? item.replace(/^\s*and\s+/i, "") : item));
}

function cleanList(items: string[]): string[] {
  return [...new Set(items.map(squash).filter((item) => !isUnknown(item)))];
}

/** Reads the value of an option such as --features "login, reports". */
export function parseList(value: string): string[] {
  return cleanList(value.split("\n").flatMap(splitCommas));
}

export const BULLET = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;

/** Text with a full stop is prose, so its commas do not separate items. */
export const SENTENCE = /[.!?।](?:\s|$)/;

/**
 * Reads the list a person wrote below a heading: bullets, a table, sub-headings, or plain text.
 * Text around the list is returned as `rest`, so the caller can keep it.
 */
export function parseListSection(lines: Line[], kind: ListField): { items: string[]; rest: string } {
  const text = lines.filter((line) => !line.code);
  const rest: string[] = lines.filter((line) => line.code).map((line) => line.text);
  const result = (items: string[]) => ({ items: cleanList(items), rest: rest.join("\n").trim() });

  if (text.some((line) => BULLET.test(line.text))) {
    const items: { text: string; children: string[] }[] = [];
    let base = 0;
    let previousBlank = true;
    for (const { text: line } of text) {
      const bullet = BULLET.exec(line.replaceAll("\t", "    "));
      const last = items.at(-1);
      // A heading or a line of dashes ends the list item above it, also without a blank line.
      const isBreak = parseHeading({ text: line, code: false }) !== null || RULE.test(line);
      if (isBreak) rest.push(line);
      else if (bullet && last && bullet[1]!.length > base + 1) last.children.push(bullet[2]!);
      else if (bullet) {
        base = bullet[1]!.length;
        items.push({ text: bullet[2]!, children: [] });
      } else if (line.trim() && last && (!previousBlank || /^\s/.test(line))) {
        if (last.children.length) last.children.push(`${last.children.pop()} ${line.trim()}`);
        else last.text += ` ${line.trim()}`;
      } else if (line.trim()) rest.push(line);
      previousBlank = isBreak || !line.trim();
    }
    return result(items.map((item) => (item.children.length ? `${item.text.replace(/:\s*$/, "")}: ${item.children.join("; ")}` : item.text)));
  }

  if (text.some((line, index) => index > 0 && isDividerRow(line.text))) {
    const items: string[] = [];
    let columns: string[] = [];
    text.forEach((line, index) => {
      const cells = splitRow(line.text);
      const isHead = cells !== null && isDividerRow(text[index + 1]?.text ?? "");
      if (isHead) columns = cells;
      else if (cells && !isDividerRow(line.text)) items.push(cells[listColumn(columns, kind)] ?? "");
      // Only one column fits into a list, so a bigger table is also kept as it is.
      if (columns.length > 1 || cells === null) rest.push(line.text);
    });
    return result(items);
  }

  const headings = text.map(parseHeading).filter((heading) => heading !== null);
  if (headings.length) {
    for (const line of text) rest.push(line.text);
    return result(headings.map((heading) => heading.title));
  }

  const paragraphs = text.map((line) => line.text).join("\n").split(/\n\s*\n/);
  return result(paragraphs.flatMap((paragraph) => (SENTENCE.test(paragraph.trim()) ? [paragraph] : paragraph.split("\n").flatMap(splitCommas))));
}

const COLUMN_NAMES: Record<ListField, RegExp> = {
  users: /^(?:target )?(?:users?|roles?|personas?|audience)$/,
  features: /^(?:mvp )?(?:features?|requirements?)$/,
  outOfScope: /^(?:out of scope|excluded|features?|requirements?)$/,
  tech: /^(?:tech|technology|technologies|tools?|choice|stack)$/
};

/** The column of a table that holds the list: by its own name first, then the first one with real text. */
function listColumn(columns: string[], kind: ListField): number {
  const keys = columns.map(headingKey);
  const named = [COLUMN_NAMES[kind], /^(?:names?|items?|titles?)$/].map((pattern) => keys.findIndex((key) => pattern.test(key))).find((index) => index !== -1);
  return named ?? Math.max(0, keys.findIndex((key) => !/^(?:id|no|nr|priority|status|phase|layer|area|)$/.test(key)));
}

function findField(title: string, useAliases: boolean): Field | undefined {
  const key = headingKey(title);
  return FIELDS.find((field) => headingKey(field.title) === key) ?? (useAliases ? FIELDS.find((field) => field.aliases.includes(key)) : undefined);
}

/** Stores one section and returns the text that did not fit into the field. */
function assign(context: ProjectContext, field: Field, lines: Line[], read: (text: string) => string = (text) => text): string {
  if (field.list) {
    const { items, rest } = parseListSection(lines.map((line) => ({ ...line, text: read(line.text) })), field.key as ListField);
    context[field.key as ListField] = items;
    return rest;
  }
  const text = read(linesToText(lines));
  if (!isUnknown(text)) context[field.key as TextField] = field.key === "idea" || field.key === "problem" ? text : squash(text);
  return "";
}

/** Reads docs/00-project-context.md. Sections a person added are ignored, never an error. */
export function parseContextDocument(markdown: string): ProjectContext {
  const context = emptyContext();
  const { sections } = parseOutline(markdown);
  for (const field of FIELDS) {
    const section = findSection(sections, field);
    if (section) assign(context, field, stripComments(section.lines), restore);
  }
  return context;
}

/** The official heading wins, so an extra "Summary" section cannot replace the idea. */
function findSection(sections: Section[], field: Field): Section | undefined {
  return sections.find((item) => findField(item.title, false) === field) ?? sections.find((item) => findField(item.title, true) === field);
}

/**
 * Writes a value into an undecided section of the context file. A bare TBD is replaced.
 * Anything else the person noted there stays below the value. Returns null when the value would not be read back.
 */
export function setContextField(markdown: string, key: TextField | ListField, value: string | string[]): string | null {
  const field = FIELDS.find((item) => item.key === key)!;
  const { title, preamble, sections } = parseOutline(markdown);
  const section = findSection(sections, field);
  const eol = detectEol(markdown);
  const text = (Array.isArray(value) ? formatList(value) : formatText(value)).replaceAll("\n", eol);
  let content: string;
  if (section) {
    const above = sections.slice(0, sections.indexOf(section)).reduce((count, item) => count + 1 + item.lines.length, preamble.length + (title === null ? 0 : 1));
    const lines = splitRaw(markdown);
    const start = above + 1;
    const own = stripComments(section.lines);
    const isBare = own.every((line) => isUnknown(BULLET.exec(line.text)?.[2] ?? line.text));
    // A line that also holds a comment is not only a TBD, so it stays.
    const bare = isBare ? own.flatMap((line, index) => (line.text.trim() && line.text === section.lines[index]!.text ? [start + index] : [])) : [];
    if (bare.length) {
      bare.forEach((index, position) => (lines[index] = position ? { text: "", end: "" } : { text, end: lines[index]!.end }));
    } else {
      const heading = lines[above]!;
      const gap = lines[start]?.text.trim() ? eol : "";
      lines[above] = { text: heading.text, end: `${heading.end || eol}${eol}${text}${eol}${gap}` };
    }
    content = joinRaw(lines);
  } else content = appendText(markdown, `## ${field.title}${eol}${eol}${text}`);

  const saved = parseContextDocument(content)[key];
  const isRead = Array.isArray(value) ? value.every((item) => saved.includes(squash(item))) : squash(String(saved)).startsWith(squash(restore(text)));
  return isRead && isSettled(saved) ? content : null;
}

/**
 * Reads a free-form idea file. Known headings fill the matching field.
 * Everything else stays in the idea, so nothing the person wrote is lost.
 */
export function parseIdeaDocument(markdown: string): ProjectContext {
  const outline = parseOutline(markdown);
  const context = emptyContext();
  const seen = new Set<string>();
  const rest: string[] = [];
  const keep = (section: Section, text: string) => {
    if (section.title || text) rest.push(`## ${section.title}\n\n${text}`.trim());
  };

  const generic = /^(?:my |the |an? )?(?:project |app |product )?(?:idea|context|brief|notes?|plan)s?$/i;
  if (outline.title && !generic.test(outline.title)) {
    if (outline.title.length <= 80) context.projectName = outline.title;
    else rest.push(outline.title);
  }
  const preamble = linesToText(stripComments(outline.preamble));
  if (preamble) rest.push(preamble);

  for (const section of outline.sections) {
    const field = findField(section.title, true);
    const lines = stripComments(section.lines);
    const text = linesToText(lines);
    if (field?.key === "idea") {
      if (!isUnknown(text)) rest.push(text);
    } else if (field && !seen.has(field.key)) {
      seen.add(field.key);
      const left = assign(context, field, lines);
      if (left) keep(section, left);
    } else keep(section, text);
  }

  context.idea = rest.join("\n\n").trim() || (outline.title ?? "");
  return context;
}

/** Values in `override` win; empty ones leave the base as it is. */
export function mergeContext(base: ProjectContext, override: Partial<ProjectContext>): ProjectContext {
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined || value.length === 0) continue;
    Object.assign(merged, { [key]: value });
  }
  return merged;
}

export function formatText(value: string): string {
  return isUnknown(value) ? UNKNOWN : neutralize(demoteHeadings(closeFence(value), 3));
}

export function formatList(items: string[]): string {
  return items.length ? items.map((item) => `- ${neutralize(squash(item))}`).join("\n") : `- ${UNKNOWN}`;
}

/** Turns the output of neutralize() back into what the person wrote. */
export function restore(text: string): string {
  return text.replaceAll("&lt;!--", "<!--").replaceAll("--&gt;", "-->");
}

export function renderContextDocument(context: ProjectContext): string {
  const parts = [
    "# Project Context",
    "This file is the source of truth. Edit it, then run `npx beforecode sync` to update the other documents."
  ];
  for (const field of FIELDS) {
    const value = context[field.key];
    parts.push(`## ${field.title}`, Array.isArray(value) ? formatList(value) : formatText(value));
  }
  parts.push(
    "## BeforeCode Rule",
    "Do not invent product details. If something is not decided, leave it as TBD or add it to the open questions."
  );
  return `${parts.join("\n\n")}\n`;
}

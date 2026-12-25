import {
  closeFence,
  demoteHeadings,
  headingKey,
  linesToText,
  isDividerRow,
  parseHeading,
  parseOutline,
  scanLines,
  splitRow,
  stripComments,
  type Line,
  type Section
} from "./markdown.js";
import { neutralize } from "./blocks.js";
import { FIELDS, findField, meansFirstVersion, postponed, type Field, type ListField, type TextField } from "./headings.js";
import { isDecided, isUnknown, startsUndecided } from "./placeholder.js";
import { squash } from "./text.js";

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

/** Text that did not fill a field, under the heading the person gave it. */
export interface NotUsed {
  section: string;
  text: string;
}

export interface ParsedContext {
  context: ProjectContext;
  notUsed: NotUsed[];
}

export interface ParsedIdea extends ParsedContext {
  /** The fields that were filled, and the heading or label each one came from. */
  understood: { field: string; heading: string }[];
}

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

export function isSettled(value: string | string[]): boolean {
  return Array.isArray(value) ? value.some(isDecided) : isDecided(value);
}

/** "10,000" and "1,00,000" are one number, "10,20,30" is a list. Everything else is one character. */
const COMMA_PARTS = /(?<!\d,?)\d{1,3}(?:,\d{2,3})*,\d{3}(?!\d)|[^]/g;

/** Splits at commas, but not inside brackets or numbers, and drops a joining "and". */
function splitCommas(text: string): string[] {
  // "TBD, ask Ravi" is one open point, not a feature called "ask Ravi".
  if (startsUndecided(text)) return [text];
  const items = [""];
  let depth = 0;
  for (const part of text.match(COMMA_PARTS) ?? []) {
    if (/^[([{]/.test(part)) depth += 1;
    else if (/^[)\]}]/.test(part)) depth = Math.max(0, depth - 1);
    if (part === "," && depth === 0) items.push("");
    else items[items.length - 1] += part;
  }
  return items.map((item, index) => (index ? item.replace(/^\s*and\s+/i, "") : item));
}

function cleanList(items: string[]): string[] {
  return [...new Set(items.map(squash).filter((item) => !isUnknown(item)))];
}

/** Reads the value of an option such as --features "login, reports". */
export function parseList(value: string): string[] {
  return cleanList(value.split("\n").flatMap(splitCommas));
}

const BULLET = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const DIVIDER = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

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
      const isBreak = parseHeading({ text: line, code: false }) !== null || DIVIDER.test(line);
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
    const written = items.map((item) => (item.children.length ? `${item.text.replace(/:\s*$/, "")}: ${item.children.join("; ")}` : item.text));
    // "- Later:" with its own bullets below is a group like "### Later".
    const isLater = items.map((item) => kind === "features" && item.children.length > 0 && postponed(item.text) !== null);
    rest.push(...written.filter((_, index) => isLater[index]).map((item) => `- ${item}`));
    return result(written.filter((_, index) => !isLater[index]));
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

  const paragraphs = text.filter((line) => !DIVIDER.test(line.text)).map((line) => line.text).join("\n").split(/\n\s*\n/);
  return result(paragraphs.flatMap((paragraph) => (/[.!?](?:\s|$)/.test(paragraph.trim()) ? [paragraph] : paragraph.split("\n").flatMap(splitCommas))));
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

interface Group {
  title: string;
  level: number;
  lines: Line[];
}

/** A line that stands above a group: "### Later", "**Later**" or "Later:". */
function groupHeading(line: Line): { level: number; title: string } | null {
  const heading = parseHeading(line);
  if (heading || line.code || BULLET.test(line.text)) return heading;
  const label = /^ {0,3}(?:(\*\*|__)([^*_]+)\1:?|([^:]{1,60}):)\s*$/.exec(line.text);
  return label ? { level: 7, title: (label[2] ?? label[3]!).replace(/:\s*$/, "") } : null;
}

/** Takes the groups that the person postponed out of a list of features. */
function splitLater(lines: Line[]): { now: Line[]; later: Group[] } {
  const now: Line[] = [];
  const later: Group[] = [];
  let open: Group | null = null;
  for (const line of lines) {
    const heading = groupHeading(line);
    if (heading && (!open || heading.level <= open.level)) {
      open = postponed(heading.title) ? { ...heading, lines: [] } : null;
      if (open) later.push(open);
      if (open || meansFirstVersion(heading.title)) continue;
    }
    (open?.lines ?? now).push(line);
  }
  return { now, later };
}

interface Leftover {
  /** The sub-heading above the text, or "" when it stood directly in the section. */
  heading: string;
  text: string;
}

function mergeLists(first: string[], second: string[]): string[] {
  return [...new Set([...first, ...second])];
}

/** Stores one section and returns the text that did not fit into the field. */
function assign(context: ProjectContext, field: Field, lines: Line[], read: (text: string) => string = (text) => text): Leftover[] {
  if (!field.list) {
    const text = read(linesToText(lines));
    if (!isUnknown(text)) context[field.key as TextField] = field.key === "idea" || field.key === "problem" ? text : squash(text);
    return [];
  }
  const key = field.key as ListField;
  const source = lines.map((line) => ({ ...line, text: read(line.text) }));
  const { now, later } = key === "features" ? splitLater(source) : { now: source, later: [] };
  const { items, rest } = parseListSection(now, key);
  // "Not in v1" below the features may have filled a part of this list already.
  context[key] = mergeLists(items, context[key]);
  const left = rest ? [{ heading: "", text: rest }] : [];
  for (const group of later) {
    const { only, excluded } = postponed(group.title)!;
    // "Later" alone does not say what v1 leaves out, so these items are only reported.
    const part = excluded ? parseListSection(group.lines, "outOfScope") : { items: [], rest: linesToText(group.lines) };
    context.outOfScope = mergeLists(context.outOfScope, part.items);
    if (part.rest) left.push({ heading: group.title, text: part.rest });
    else if (!only) left.push({ heading: "", text: group.title });
  }
  return left;
}

/** False when nothing but sub-headings and lines of dashes is left of a list. */
function hasOwnText(text: string): boolean {
  return scanLines(text).some((line) => line.text.trim() && !parseHeading(line) && !DIVIDER.test(line.text));
}

function report(section: string, left: Leftover[]): NotUsed[] {
  return left.filter(({ text }) => hasOwnText(text)).map(({ heading, text }) => ({ section: heading ? `${section} / ${heading}` : section, text }));
}

/** Picks one section for each field: the closest name wins, then the first one. */
function chooseSections(sections: Section[]): Map<Section, Field> {
  const best = new Map<Field, { section: Section; rank: number }>();
  for (const section of sections) {
    const match = findField(section.title);
    if (match && match.rank < (best.get(match.field)?.rank ?? Infinity)) best.set(match.field, { section, rank: match.rank });
  }
  return new Map([...best].map(([field, { section }]) => [section, field]));
}

const RULE_TITLE = "BeforeCode Rule";

/** Reads docs/00-project-context.md. Sections a person added are ignored, never an error. */
export function parseContextDocument(markdown: string): ProjectContext {
  return parseContextDetails(markdown).context;
}

/** The same, and also the text that no field takes over, so a command can say so. */
export function parseContextDetails(markdown: string): ParsedContext {
  const context = emptyContext();
  const notUsed: NotUsed[] = [];
  const { sections } = parseOutline(markdown);
  // The official heading wins, so an extra "Summary" section cannot replace the idea.
  const chosen = chooseSections(sections);
  for (const section of sections) {
    const field = chosen.get(section);
    const lines = stripComments(section.lines);
    const text = linesToText(lines);
    if (field) notUsed.push(...report(section.title, assign(context, field, lines, restore)));
    else if (section.title !== RULE_TITLE && !isUnknown(text)) notUsed.push({ section: section.title, text });
  }
  return { context, notUsed };
}

/** How many lines the settings at the top of a note take: "---", "tags: idea", "---". */
function frontMatterLength(lines: Line[]): number {
  return lines[0]?.text.trim() === "---" ? lines.findIndex((line, index) => index > 0 && line.text.trim() === "---") + 1 : 0;
}

/** Front matter, HTML and badges above the title do not count as text. */
function hasIntro(lines: Line[]): boolean {
  return lines.slice(frontMatterLength(lines)).some((line) => line.text.trim() && !/^\s*(?:<|!\[|\[!\[)/.test(line.text));
}

const LABEL = /^ {0,3}([-*+]\s+)?(\*\*|__|)([^:*_]{1,60})(?::\2|\2\s*:)(.*)$/;

/** Reads "Problem: ..." lines as small sections, but only when the label is a name we know. */
function readLabels(lines: Line[]): { sections: Section[]; rest: Line[] } {
  const sections: Section[] = [];
  const start = frontMatterLength(lines);
  const rest = lines.slice(0, start);
  let open: { lines: Line[]; bullet: boolean; hasText: boolean; hasList: boolean } | null = null;
  let afterGap = false;
  for (const line of lines.slice(start)) {
    const blank = !line.text.trim();
    const label = line.code ? null : LABEL.exec(line.text);
    if (label && findField(label[3]!)) {
      const value = label[4]!.trim();
      open = { lines: [{ text: value, code: false }], bullet: label[1] !== undefined, hasText: value !== "", hasList: false };
      sections.push({ title: label[3]!.trim(), level: 3, lines: open.lines });
    } else {
      const indented = /^\s/.test(line.text);
      const isItem = indented || BULLET.test(line.text);
      // A bullet owns the indented lines below it. A plain label owns the paragraph or list that follows.
      if (open && !blank && (parseHeading(line) || DIVIDER.test(line.text) || (open.bullet ? !indented : open.hasText && afterGap && !(open.hasList && isItem)))) open = null;
      (open?.lines ?? rest).push(line);
      if (open && !blank) {
        open.hasText = true;
        open.hasList ||= isItem;
      }
    }
    afterGap = blank;
  }
  return { sections, rest };
}

/**
 * Reads a free-form idea file. Known headings fill the matching field.
 * Everything else stays in the idea, so nothing the person wrote is lost.
 */
export function parseIdeaDocument(markdown: string): ProjectContext {
  return parseIdeaDetails(markdown).context;
}

/** The same, and also which headings were understood and which text only stays in the idea. */
export function parseIdeaDetails(markdown: string): ParsedIdea {
  const outline = parseOutline(markdown);
  const preamble = stripComments(outline.preamble);
  const headed = [...outline.sections];
  let { title } = outline;
  // "# Problem", or a heading below the first text, starts a section. It does not name the project.
  if (title !== null && (findField(title) || hasIntro(preamble.slice(0, outline.titleAt)))) {
    headed.unshift({ title, level: 1, lines: preamble.splice(outline.titleAt) });
    title = null;
  }
  const labels = readLabels(preamble);
  const sections = [...labels.sections, ...headed].map((section) => ({ ...section, lines: stripComments(section.lines) }));

  const context = emptyContext();
  const notUsed: NotUsed[] = [];
  const understood: ParsedIdea["understood"] = [];
  const rest: string[] = [];
  const keep = (section: Section, text: string) => {
    if (section.title || text) rest.push(`## ${section.title}\n\n${text}`.trim());
  };

  const generic = /^(?:my |the |an? )?(?:project |app |product )?(?:idea|context|brief|notes?|plan|overview|summary|description)s?$/i;
  if (title && !generic.test(title)) {
    if (title.length <= 80) context.projectName = title;
    else rest.push(title);
  }
  const intro = linesToText(labels.rest);
  if (intro) rest.push(intro);

  // An empty "Features" heading must not hide the "Must have" list below it.
  const chosen = chooseSections(sections.filter((section) => !isUnknown(linesToText(section.lines))));
  for (const section of sections) {
    const text = linesToText(section.lines);
    const known = findField(section.title)?.field;
    if (known && isUnknown(text)) continue;
    const field = chosen.get(section);
    if (known?.key === "idea") rest.push(text);
    else if (field) {
      const left = assign(context, field, section.lines);
      if (left.length) keep(section, left.map((part) => (part.heading ? `### ${part.heading}\n\n${part.text}` : part.text)).join("\n\n"));
      notUsed.push(...report(section.title, left));
      if (isSettled(context[field.key])) understood.push({ field: field.title, heading: section.title });
    } else {
      keep(section, text);
      if (text) notUsed.push({ section: section.title, text });
    }
  }

  context.idea = rest.join("\n\n").trim() || (title ?? "");
  return { context, notUsed, understood };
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

function restore(text: string): string {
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
    `## ${RULE_TITLE}`,
    "Do not invent product details. If something is not decided, leave it as TBD or add it to the open questions."
  );
  return `${parts.join("\n\n")}\n`;
}

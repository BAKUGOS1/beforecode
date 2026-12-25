import {
  RULE,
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
import { appendText, neutralize } from "./blocks.js";
import { FIELDS, findField, findQuestion, meansFirstVersion, namesPart, postponed, type Field, type ListField, type TextField } from "./headings.js";
import { isDecided, isDoubt, isPlaceholder, isUnknown, startsUndecided } from "./placeholder.js";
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
  goals: string[];
  features: string[];
  outOfScope: string[];
  tech: string[];
  aiMode: string;
  deadline: string;
  /** How to install, run and test the project. Optional, so it is never a gap. */
  commands: string[];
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
  /** Text that answers an open question, by the id of the question. */
  answers: Map<string, string>;
  /** The sections that each answer was made from, as they were written. */
  answerSections: Map<string, string>;
}

export function emptyContext(): ProjectContext {
  return {
    projectName: "",
    projectType: "",
    idea: "",
    problem: "",
    users: [],
    goals: [],
    features: [],
    outOfScope: [],
    tech: [],
    aiMode: "",
    deadline: "",
    commands: []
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

/** "10,000" and "1,00,000" are one number, "10,20,30" is a list. Everything else is one character. */
const COMMA_PARTS = /(?<!\d,?)\d{1,3}(?:,\d{2,3})*,\d{3}(?!\d)|[^]/g;

/**
 * Splits at commas, but not inside brackets or numbers, and drops a joining "and".
 * "Login, chat, not decided yet" says something about the chat, so the doubt stays with it.
 */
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
  const result: string[] = [];
  items.forEach((item, index) => {
    const text = index ? item.replace(/^\s*and\s+/i, "") : item;
    if (!text.trim()) return;
    if (result.length && isDoubt(text)) result.push(`${result.pop()},${item}`);
    else result.push(text);
  });
  return result;
}

/** Nothing but "TBD" and "not sure" is an empty list. Beside real items, "not decided yet" is a note that stays. */
function cleanList(items: string[]): string[] {
  const unique = [...new Set(items.map(squash))];
  return unique.every(isUnknown) ? [] : unique.filter((item) => !isPlaceholder(item));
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
  if (kind === "commands") return parseCommands(lines);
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
      const isBreak = parseHeading({ text: line, code: false }) !== null || RULE.test(line) || BOLD_LINE.test(line);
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

  const paragraphs = text.filter((line) => !RULE.test(line.text)).map((line) => line.text).join("\n").split(/\n\s*\n/);
  return result(paragraphs.flatMap((paragraph) => (SENTENCE.test(paragraph.trim()) ? [paragraph] : paragraph.split("\n").flatMap(splitCommas))));
}

/** "$ npm test", "> npm test" or "PS C:\\app> npm test". With the sign in front, a shell would write into a file named npm. */
const PROMPT = /^(`?)(?:\$\s+|PS [^>]*>\s*|[A-Za-z]:\\[^>\s]*>\s*|(?:PS)?>\s*)/;

/** Commands are read line by line, also in a code block. Their commas and full stops belong to them. */
function parseCommands(lines: Line[]): { items: string[]; rest: string } {
  const items: string[] = [];
  const rest: string[] = [];
  let comment = "";
  for (const line of lines) {
    const text = line.text.trim().replace(PROMPT, "$1");
    const last = items.at(-1);
    if (!text || (line.code && /^(?:`{3,}|~{3,})/.test(text))) continue;
    if (line.code && last?.endsWith("\\")) items[items.length - 1] = `${last.slice(0, -1).trim()} ${text}`;
    // "# install" above a command stays with it, so no word gets lost.
    else if (line.code && text.startsWith("#")) comment += ` ${text}`;
    else if (line.code) {
      items.push(text + comment);
      comment = "";
    } else if (parseHeading(line) || RULE.test(text) || splitRow(text)) rest.push(line.text);
    else if (last !== undefined && /^\s/.test(line.text) && !BULLET.test(line.text)) items[items.length - 1] = `${last} ${text}`;
    else items.push((BULLET.exec(text)?.[2] ?? text).replace(PROMPT, "$1"));
  }
  return { items: cleanList(comment ? [...items, comment] : items), rest: rest.join("\n") };
}

const COLUMN_NAMES: Record<Exclude<ListField, "commands">, RegExp> = {
  users: /^(?:target )?(?:users?|roles?|personas?|audience)$/,
  goals: /^(?:goals?|objectives?)$/,
  features: /^(?:mvp )?(?:features?|requirements?)$/,
  outOfScope: /^(?:out of scope|excluded|features?|requirements?)$/,
  tech: /^(?:tech|technology|technologies|tools?|choice|stack)$/
};

/** The column of a table that holds the list: by its own name first, then the first one with real text. */
function listColumn(columns: string[], kind: keyof typeof COLUMN_NAMES): number {
  const keys = columns.map(headingKey);
  const named = [COLUMN_NAMES[kind], /^(?:names?|items?|titles?)$/].map((pattern) => keys.findIndex((key) => pattern.test(key))).find((index) => index !== -1);
  return named ?? Math.max(0, keys.findIndex((key) => !/^(?:id|no|nr|priority|status|phase|layer|area|)$/.test(key)));
}

interface Label {
  title: string;
  value: string;
  bullet: boolean;
  bold: boolean;
  /** "**Title**" alone on a line. It can also be a stressed line of the text above it. */
  alone: boolean;
  /** False for "10:30" and "https://". */
  spaced: boolean;
}

const LABEL = /^ {0,3}([-*+]\s+)?(\*{1,3}|_{1,3}|)(?![#>|\s])([^:*_]{1,60})(?::\2|\2\s*:)(.*)$/;

/** "**Title**" alone on a line is a heading too. */
const BOLD_LINE = /^ {0,3}(\*{2,3}|_{2,3})(?!\s)([^:*_]{1,60})\1\s*$/;

/** Reads "Title: value", "**Title:** value", "- Title: value" or "**Title**". */
function readLabel(line: Line): Label | null {
  if (line.code) return null;
  const bold = BOLD_LINE.exec(line.text);
  if (bold) return { title: bold[2]!.trim(), value: "", bullet: false, bold: true, alone: true, spaced: true };
  const match = LABEL.exec(line.text);
  if (!match) return null;
  const [, bullet, marks, title, value] = match;
  return { title: title!.trim(), value: value!.trim(), bullet: bullet !== undefined, bold: marks !== "", alone: false, spaced: /^(?:\s|$)/.test(value!) };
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
  const label = /^ {0,3}(?:(\*{1,3}|_{1,3})([^*_]+)\1:?|([^:]{1,60}):)\s*$/.exec(line.text);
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
    // "Nice to have: payments" is a group on one line.
    const label = open ? null : readLabel(line);
    if (label?.value && !label.bullet && postponed(label.title)) {
      later.push({ title: label.title, level: 7, lines: [{ text: label.value, code: false }] });
      continue;
    }
    if (label?.value && !label.bullet && meansFirstVersion(label.title)) {
      now.push({ text: label.value, code: false });
      continue;
    }
    (open?.lines ?? now).push(line);
  }
  return { now, later };
}

const STEP_ONE = "(?:phase|version|release|milestone|step|v) ?(?:1|one|i)";
/** "- Phase 1: login", "| v1 | login |" and "- Login (phase 1)", but not "After the MVP", "v1 ke baad" or "when the first release is live". */
const FIRST_STEP = new RegExp(`(?:^[^\\p{L}\\p{N}]*(?:\\d+[.)]\\s[^\\p{L}\\p{N}]*)?|[(|:–—]\\s*|\\s-\\s+)(?:${STEP_ONE}(?![\\p{L}\\p{N}]|\\.\\d)|(?:the )?(?:first|this) (?:version|release|phase)|mvp|now)(?=[*_]*\\s*(?:$|[:|),.–—-]))|^[^\\p{L}\\p{N}]*${STEP_ONE}[*_]* (?!(?:ke|is|के) )[\\p{L}(]`, "iu");

/** True when a roadmap also says what comes now, such as "Phase 1: login". */
function namesFirstVersion(lines: Line[], start: number, level: number): boolean {
  for (let index = start + 1; index < lines.length; index += 1) {
    if ((parseHeading(lines[index]!)?.level ?? 9) <= level) return false;
    if (FIRST_STEP.test(lines[index]!.text)) return true;
  }
  return false;
}

/** Takes the sections that wait for a later version out of a text, together with a heading that then stands above nothing. */
export function withoutPostponed(text: string): { now: string; later: string } {
  const [now, later]: [Line[], Line[]] = [[], []];
  let level = 0;
  const all = scanLines(text);
  for (const [index, line] of all.entries()) {
    const heading = parseHeading(line);
    if (heading && level && heading.level <= level) level = 0;
    if (heading && !level && postponed(heading.title) && !(/\broad ?map\b/i.test(heading.title) && namesFirstVersion(all, index, heading.level))) {
      level = heading.level;
      while (now.length && (!now.at(-1)!.text.trim() || (parseHeading(now.at(-1)!)?.level ?? 9) < level)) now.pop();
      now.push({ text: "", code: false });
    }
    (level ? later : now).push(line);
  }
  return { now: linesToText(now), later: linesToText(later) };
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
    if (!isUnknown(text)) context[field.key as TextField] = field.key === "projectName" || field.key === "projectType" ? squash(text) : text;
    return [];
  }
  const key = field.key as ListField;
  const source = lines.map((line) => ({ ...line, text: read(line.text) }));
  const { now, later } = key === "features" ? splitLater(source) : { now: source, later: [] };
  const { items, rest } = parseListSection(now, key);
  // "Not in v1" below the features may have filled a part of this list already.
  context[key] = key === "commands" ? mergeLists(context[key], items) : mergeLists(items, context[key]);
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
  return scanLines(text).some((line) => line.text.trim() && !parseHeading(line) && !RULE.test(line.text));
}

function report(section: string, left: Leftover[]): NotUsed[] {
  return left.filter(({ text }) => hasOwnText(text)).map(({ heading, text }) => ({ section: heading ? `${section} / ${heading}` : section, text }));
}

/** "MVP: ready in six weeks" talks about the first version. It does not list what is in it. */
function isVersionNote({ title, lines }: Section): boolean {
  return /\bmvp\b/i.test(title) && !lines.some((line) => BULLET.test(line.text)) && parseListSection(lines, "features").items.length < 2;
}

/** What people type to install, run, test and build a project. A bare tool name is not enough: "docker containers" is prose. */
const COMMAND = [
  "(?:npm|pnpm|yarn|bun) (?:ci|i|install|test|t|start|dev|build|lint|run [\\w:.-]+)",
  "npx (?:playwright test|cypress run|vitest(?: run)?|jest|eslint|prettier|tsc|prisma (?:generate|migrate|db))",
  "deno (?:run|test|task [\\w:.-]+)",
  "(?:docker|podman) (?:build|run|compose (?:up|build|run))|docker-compose (?:up|build|run)",
  "(?:cargo|go|dotnet|flutter|swift) (?:build|run|test|vet|clippy|restore|analyze|pub get)",
  "(?:pip3?|poetry|uv|composer|bundle) (?:install|sync|test|(?:run|exec|pip) [\\w:.-]+)",
  "python3? (?:-m [\\w.]+|[\\w./\\\\-]+\\.py)|node [\\w./\\\\-]+\\.[cm]?[jt]s|pytest|tox",
  "(?:mvn|gradle|\\.[\\\\/]gradlew) [\\w:.-]+|(?:make|rake) [a-z][\\w:-]*",
  "(?:bash |sh )?(?:\\.{1,2}/)?[\\w./-]+\\.sh"
].join("|");
const NAMED = "(?:[\\p{L}\\p{N} ]{1,20}: *|[Rr]un )?";
/** A line that starts with a command, or that shows one as code. */
const HAS_COMMAND = new RegExp(`(?:^${NAMED}|\`)(?:${COMMAND})(?![\\w-])`, "u");
/** Nothing but a command. Its options and paths hold a sign or a digit, and plain words after it explain something. */
const IS_COMMAND = new RegExp(`^${NAMED}\`?(?:${COMMAND})(?: (?=[^\\s\`]*[^\\s\`\\p{L}])[^\\s\`]+)*\`?(?: #.*)?$`, "u");

/**
 * "Setup" can hold commands, but also "two cameras above the counter". The "Commands" of a command line
 * tool or a chat bot are its features, so below that heading every line must be a command of the project.
 */
function holdsCommands(section: Section, isExact: boolean): boolean {
  const { items, rest } = parseCommands(section.lines);
  return isExact ? !rest && items.every((item) => item.split(/ (?:&&|;) /).every((part) => IS_COMMAND.test(part))) : items.some((item) => HAS_COMMAND.test(item));
}

/** Picks one section for each field: the closest name wins, then the first one. Commands can stand below "Setup" and "Tests". */
function chooseSections(sections: Section[]): Map<Section, Field> {
  const commands: [Section, Field][] = [];
  const best = new Map<Field, { section: Section; rank: number }>();
  for (const section of sections) {
    const match = findField(section.title);
    if (!match) continue;
    if (match.field.key === "commands") {
      if (match.rank === 0 || holdsCommands(section, false)) commands.push([section, match.field]);
      continue;
    }
    // The official heading always wins. After it, a list of features comes before a note.
    const rank = match.rank && isVersionNote(section) ? match.rank + 100 : match.rank;
    if (rank < (best.get(match.field)?.rank ?? Infinity)) best.set(match.field, { section, rank });
  }
  return new Map([...[...best].map(([field, { section }]) => [section, field] as const), ...commands]);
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

/** Front matter, HTML, badges, quotes and lines of dashes above the title do not count as text. */
function hasIntro(lines: Line[]): boolean {
  return lines.slice(frontMatterLength(lines)).some((line) => line.text.trim() && !/^\s*(?:[<>]|!\[|\[!\[)/.test(line.text) && !RULE.test(line.text));
}

/** "## Name" with several names below it is a list of ideas. */
function fitsField(section: Section): boolean {
  const match = findField(section.title);
  const key = match?.field.key;
  if (key === "commands") return holdsCommands(section, match!.rank === 0);
  return (key !== "projectName" && key !== "projectType") || section.lines.filter((line) => line.text.trim()).length === 1;
}

/**
 * Finds where the text of a label ends. Null means that the lines below it are no value for it.
 * A value on the same line is complete. Only Problem and Idea go on as a paragraph.
 */
function labelEnd(lines: Line[], start: number, label: Label): number | null {
  const field = findField(label.title)?.field;
  const isProse = field?.key === "idea" || field?.key === "problem";
  const isList = field?.list ?? true;
  // "Users: not sure" must not take the next line as its answer.
  if (label.value && (isUnknown(label.value) || !(isProse || label.bullet))) return start;
  let end = start;
  let gap = false;
  let hasText = label.value !== "";
  let hasList = false;
  // When the value begins with "**Login**", the next bold line is the next group of the same list.
  const isGrouped = start < lines.length && isBoldText(lines[start]!);
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!line.text.trim() && !line.code) {
      gap = true;
      continue;
    }
    const indented = line.code || /^\s/.test(line.text);
    const isItem: boolean = indented || BULLET.test(line.text) || splitRow(line.text) !== null || (isGrouped && hasList && !gap && isBoldText(line));
    if (!(hasList && indented) && endsLabel(line, isList)) break;
    if (!(hasList && indented) && startsBoldPart(line, label) && (label.alone || (isList && hasText && !isGrouped))) break;
    if (label.bullet && !indented) break;
    if (!label.bullet) {
      // "Users:" followed by an empty line is often just not filled in, but "**Users:**" is a heading.
      if (isItem ? gap && hasText && !hasList : gap ? hasText || !label.bold : hasList && !isProse) break;
      if (hasText && !isList && !isProse) break;
    }
    end = index + 1;
    gap = false;
    hasText = true;
    hasList ||= isItem;
  }
  // Several lines of prose below "Users:" are a story, not a list of users.
  const isStory = field?.list && !label.value && !hasList && end - start > 1 && lines.slice(start, end).some((line) => SENTENCE.test(line.text));
  return isStory ? null : end;
}

/**
 * When "**Problem**" stands above its text, the next bold line is a heading too, although nobody knows its name.
 * "**every month**" below "**Problem**" starts with a small letter, so it only goes on with the sentence.
 */
function startsBoldPart(line: Line, label: Label): boolean {
  const next = readLabel(line);
  return next?.alone === true && !(/^\p{Lu}/u.test(label.title) && /^\p{Ll}/u.test(next.title));
}

/** A heading, a line of dashes or the next "Label: value" ends the text of a label. */
function endsLabel(line: Line, isList: boolean): boolean {
  if (parseHeading(line) || (!line.code && RULE.test(line.text))) return true;
  const label = readLabel(line);
  if (!label) return false;
  // "- Users: add and remove them" can be an item in a list of features.
  if (label.bullet) return !isList && namesPart(label.title);
  if (label.alone) return namesPart(label.title) || findQuestion(label.title) !== undefined;
  // "Budget: 5000" is a label too, but "money, for example: 500" is a sentence and "10:30" is a time.
  return namesPart(label.title) || (label.spaced && /^[^\s,]+(?: [^\s,]+){0,2}$/.test(label.title));
}

/** A bold line that is not the name of a part, such as "**Shop owner**". */
function isBoldText(line: Line): boolean {
  return !line.code && BOLD_LINE.test(line.text) && !endsLabel(line, false);
}

/** Reads "Problem: ..." lines as small sections, but only when the label is a name we know. */
function readLabels(lines: Line[]): { sections: Section[]; rest: Line[] } {
  const sections: Section[] = [];
  let index = frontMatterLength(lines);
  const rest = lines.slice(0, index);
  while (index < lines.length) {
    const label = readLabel(lines[index]!);
    // "- Security: locks the door" can be one item of a list, so a question needs a label of its own.
    const isKnown = label !== null && (namesPart(label.title) || (!label.bullet && findQuestion(label.title) !== undefined));
    const end = isKnown ? labelEnd(lines, index + 1, label) : null;
    // "Users:" above an empty line and "**Shop owner**", or "**Users**" right above it, has a value that nobody can cut out safely, so all of it stays in the idea.
    let below = index + 1;
    if (label?.value === "" && end === below) while (below < lines.length - 1 && !lines[below]!.text.trim()) below += 1;
    const isCutOff = label?.value === "" && end === index + 1 && (!label.alone || below === end) && below < lines.length && isBoldText(lines[below]!);
    if (!label || end === null || isCutOff) {
      rest.push(lines[index]!);
      index += 1;
      continue;
    }
    const own = lines.slice(index + 1, end);
    const value = { text: label.value, code: false };
    // The lines below "- Users: owners and" only continue it, unless they are a list.
    const isWrapped = label.bullet && label.value && own.every((line) => line.text.trim() && !line.code && !BULLET.test(line.text));
    sections.push({ title: label.title, level: 3, lines: isWrapped ? [{ ...value, text: squash(linesToText([value, ...own])) }] : [value, ...own] });
    index = end;
    // The label is taken out, so the empty lines around it become one gap.
    while (!rest.at(-1)?.text.trim() && index < lines.length && !lines[index]!.text.trim()) index += 1;
  }
  return { sections, rest };
}

/**
 * The names of lists and parts that stay in the idea, such as "Baad me kabhi:" above bullets, or "Features - login, chat".
 * Nobody reads them as a field, so the person should hear about it.
 */
function unreadLabels(lines: Line[]): NotUsed[] {
  const written = lines.filter((line) => line.text.trim());
  return written.flatMap((line, index) => {
    const text = line.text.trim();
    if (line.code || text.length > 80 || BULLET.test(text) || SENTENCE.test(text)) return [];
    const title = groupHeading(line)?.title;
    const next = written[index + 1];
    if (title !== undefined) return next && (BULLET.test(next.text) || (namesPart(title) && isBoldText(next))) ? [{ section: title, text }] : [];
    const name = text.split(/\s[-–—]\s/)[0]!;
    return namesPart(name) ? [{ section: name, text }] : [];
  });
}

/** Nothing but "TBD" or "- TBD". */
function isBare(lines: Line[]): boolean {
  return lines.every((line) => isUnknown(BULLET.exec(line.text)?.[2] ?? line.text));
}

/**
 * Writes a value into an undecided section of the context file. A bare TBD is replaced.
 * Anything else the person noted there stays below the value. Returns null when the value would not be read back.
 */
export function setContextField(markdown: string, key: TextField | ListField, value: string | string[]): string | null {
  const field = FIELDS.find((item) => item.key === key)!;
  const { title, preamble, sections } = parseOutline(markdown);
  const section = [...chooseSections(sections)].find(([, item]) => item === field)?.[0];
  const eol = detectEol(markdown);
  const text = formatValue(value).replaceAll("\n", eol);
  let content: string;
  if (section) {
    const above = sections.slice(0, sections.indexOf(section)).reduce((count, item) => count + 1 + item.lines.length, preamble.length + (title === null ? 0 : 1));
    const lines = splitRaw(markdown);
    const start = above + 1;
    const own = stripComments(section.lines);
    // A line that also holds a comment is not only a TBD, so it stays.
    const bare = isBare(own) ? own.flatMap((line, index) => (line.text.trim() && line.text === section.lines[index]!.text ? [start + index] : [])) : [];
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
  return parseIdeaDetails(markdown).context;
}

interface AnswerPart {
  heading: string;
  text: string;
}

/** An answer is indented below its question, and a heading, a code block or a line of dashes would end it there. */
function fitsAnswer(lines: Line[]): boolean {
  return lines.every((line) => !line.code && !parseHeading(line) && !RULE.test(line.text));
}

/** "Performance" and "Security" answer the same question, so each part keeps its name. */
function joinAnswer(parts: AnswerPart[]): string {
  if (parts.length === 1) return parts[0]!.text;
  return parts
    .map(({ heading, text }) => (text.includes("\n") ? `- ${heading}:\n${text.replace(/^(?=.)/gm, "  ")}` : `- ${heading}: ${BULLET.exec(text)?.[2] ?? text}`))
    .join("\n");
}

/** The same, and also which headings were understood and which text only stays in the idea. */
export function parseIdeaDetails(markdown: string): ParsedIdea {
  const outline = parseOutline(markdown);
  const preamble = stripComments(outline.preamble);
  const headed = [...outline.sections];
  let { title } = outline;
  // The only "#" above "##" sections is the title, whatever stands before it.
  const isTop = headed.length > 0 && headed.every((section) => section.level === 2);
  // "# Problem", or one of several headings below the first text, starts a section. It does not name the project.
  if (title !== null && (findField(title) || (!isTop && hasIntro(preamble.slice(0, outline.titleAt))))) {
    headed.unshift({ title, level: 1, lines: preamble.splice(outline.titleAt) });
    title = null;
  }
  const labels = readLabels(preamble);
  const sections = [...labels.sections, ...headed].map((section) => ({ ...section, lines: stripComments(section.lines) }));

  const context = emptyContext();
  const notUsed: NotUsed[] = [];
  const understood: ParsedIdea["understood"] = [];
  const answers = new Map<string, AnswerPart[]>();
  const rest: string[] = [];
  const asWritten = (heading: string, text: string) => `## ${heading}\n\n${text}`.trim();
  const keep = (section: Section, text: string) => {
    if (section.title || text) rest.push(asWritten(section.title, text));
  };

  const generic = /^(?:my |the |an? )?(?:project |app |product )?(?:idea|context|brief|notes?|plan|overview|summary|description)s?$/i;
  if (title && !generic.test(title)) {
    if (title.length <= 80) context.projectName = title;
    else rest.push(title);
  }
  const intro = linesToText(labels.rest);
  if (intro) rest.push(intro);
  notUsed.push(...unreadLabels(labels.rest));

  // An empty "Features" heading must not hide the "Must have" list below it.
  const chosen = chooseSections(sections.filter((section) => !isUnknown(linesToText(section.lines)) && fitsField(section)));
  for (const section of sections) {
    const text = linesToText(section.lines);
    const known = findField(section.title)?.field;
    const question = known ? undefined : findQuestion(section.title);
    if ((known || question) && isBare(section.lines)) continue;
    const field = chosen.get(section);
    if (known?.key === "idea") rest.push(text);
    else if (field) {
      const left = assign(context, field, section.lines);
      if (left.length) keep(section, left.map((part) => (part.heading ? `### ${part.heading}\n\n${part.text}` : part.text)).join("\n\n"));
      notUsed.push(...report(section.title, left));
      if (isSettled(context[field.key])) understood.push({ field: field.title, heading: section.title });
    } else if (question && fitsAnswer(section.lines)) {
      const parts = answers.get(question.id) ?? [];
      parts.push({ heading: section.title, text });
      answers.set(question.id, parts);
      if (isDecided(text)) understood.push({ field: question.title, heading: section.title });
    } else {
      keep(section, text);
      if (text) notUsed.push({ section: section.title, text });
    }
  }

  // What comes later does not say what the project is, so the idea is still open.
  const idea = rest.join("\n\n").trim();
  context.idea = idea && !withoutPostponed(idea).now ? `${UNKNOWN}\n\n${idea}` : idea || (title ?? "");
  const eachAnswer = (write: (parts: AnswerPart[]) => string) => new Map([...answers].map(([id, parts]) => [id, write(parts)]));
  return {
    context,
    notUsed,
    understood,
    answers: eachAnswer(joinAnswer),
    answerSections: eachAnswer((parts) => parts.map(({ heading, text }) => asWritten(heading, text)).join("\n\n"))
  };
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

export function formatValue(value: string | string[]): string {
  return Array.isArray(value) ? formatList(value) : formatText(value);
}

/** Turns the output of neutralize() back into what the person wrote. */
export function restore(text: string): string {
  return text.replaceAll("&lt;!--", "<!--").replaceAll("--&gt;", "-->");
}

/** One heading with its value for each field. parseIdeaDocument() reads it back. */
export function renderFields(context: ProjectContext): string {
  return FIELDS.map(({ key, title, hint }) => `## ${title}\n\n${hint ? `<!-- ${hint} -->\n\n` : ""}${formatValue(context[key])}`).join("\n\n");
}

export function renderContextDocument(context: ProjectContext): string {
  const parts = [
    "# Project Context",
    "This file is the source of truth. Edit it, then run `npx beforecode sync` to update the other documents.",
    renderFields(context),
    `## ${RULE_TITLE}`,
    "Do not invent product details. If something is not decided, leave it as TBD or add it to the open questions."
  ];
  return `${parts.join("\n\n")}\n`;
}

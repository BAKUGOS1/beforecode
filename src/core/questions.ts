import { BULLET, CONTEXT_FILE, SENTENCE, UNKNOWN, contextTitle, formatText, isSettled, parseContextDocument, parseListSection, setContextField, type ProjectContext } from "./context.js";
import { appendText } from "./blocks.js";
import { RULE, headingKey, parseHeading, scanLines, stripComments, type Line } from "./markdown.js";
import { isOpenReply, isUnknown, startsUndecided } from "./placeholder.js";
import { detectEol, joinRaw, splitRaw, squash } from "./text.js";

export const QUESTIONS_FILE = "01-open-questions.md";

/** A question that a project type adds, or one of ours in its own words. Its answer is the block "answer-<id>". */
export interface TypeQuestion {
  id: string;
  group: string;
  text: string;
}

interface QuestionSpec extends TypeQuestion {
  /** The wording of v0.2, so older files are recognised. */
  was?: string;
  /** The field of the project context that answers the question. */
  field?: TextField | ListField;
}

type TextField = "idea" | "problem";
type ListField = "users" | "features" | "outOfScope" | "tech";

export const QUESTIONS: QuestionSpec[] = [
  { id: "idea", group: "Product", text: "What exactly are we building?", field: "idea" },
  { id: "problem", group: "Product", text: "What user or business problem does this solve?", field: "problem" },
  { id: "features", group: "Product", text: "Which features are mandatory for the first launch?", was: "Which features are mandatory for MVP launch?", field: "features" },
  { id: "scope", group: "Product", text: "What is explicitly excluded from v1?", was: "What should be explicitly excluded from v1?", field: "outOfScope" },
  { id: "metric", group: "Product", text: "What is the main success metric for v1?", was: "What is the primary success metric for v1?" },
  { id: "users", group: "Users and UX", text: "Who are the primary and secondary users?", was: "Who are the primary users and secondary users?", field: "users" },
  { id: "first-action", group: "Users and UX", text: "What is the first successful action a new user should complete?" },
  { id: "screens", group: "Users and UX", text: "Which screens or flows are critical for the first version?", was: "Which screens or flows are critical for MVP?" },
  { id: "tech", group: "Technical", text: "Which frontend, backend, database and login system should be used?", was: "Which frontend, backend, database, and auth stack should be used?", field: "tech" },
  { id: "data", group: "Technical", text: "What data must be stored, protected, exported or audited?", was: "What data must be stored, protected, exported, or audited?" },
  { id: "integrations", group: "Technical", text: "Which integrations or third-party services are required?" },
  { id: "critical", group: "QA and Release", text: "Which workflows must never break?" },
  { id: "manual", group: "QA and Release", text: "What should be tested by hand before release?", was: "What should be tested manually before release?" },
  { id: "limits", group: "QA and Release", text: "Which performance, security or reliability limits matter for v1?", was: "What performance, security, or reliability constraints matter for v1?" }
];

export interface Question {
  id: string | null;
  text: string;
  /** What the person wrote, or null when the box was only ticked. */
  answer: string | null;
  /** The same with its lines, lists and tables, ready for a document. */
  formatted: string | null;
  answered: boolean;
  /** True when the answer is in the project context, so its own line stays empty. */
  inContext: boolean;
}

/** What BeforeCode writes when the project context answers a question. */
const POINTER = `see ${CONTEXT_FILE}`;

/** The text of each answer by the id of its question, ready for a document. TBD while the question is open. */
export type Answers = ReadonlyMap<string, string>;

export interface QuestionsInput {
  /** Answers that are known from the start, such as a section of the idea file. */
  answers?: Answers;
  /** The questions of the project type. */
  extra?: TypeQuestion[];
}

const isOwn = (id: string) => QUESTIONS.some((question) => question.id === id);

/** Lists every question. The ones the context answers are ticked, so they can open again later. */
export function renderQuestionsDocument(context: ProjectContext, { answers = new Map(), extra = [] }: QuestionsInput = {}): string {
  const all: QuestionSpec[] = [...QUESTIONS.map((question) => ({ ...question, ...extra.find(({ id }) => id === question.id) })), ...extra.filter(({ id }) => !isOwn(id))];
  const parts = [
    "# Open Questions",
    "Answer these before serious implementation starts, so nobody has to invent the answer. " +
      "Write the answer in place of TBD, or tick the box once it is settled somewhere else."
  ];
  for (const group of new Set(all.map((question) => question.group))) {
    const questions = all.filter((question) => question.group === group).map((question) => {
      const { id, field } = question;
      return renderQuestion(question, field ? (isSettled(context[field]) ? POINTER : UNKNOWN) : answers.get(id) ?? UNKNOWN);
    });
    parts.push(`## ${group}`, questions.join("\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

function renderQuestion({ id, text }: TypeQuestion, answer: string): string {
  return `- [${isOpenReply(answer) ? " " : "x"}] ${text} <!-- question:${id} -->\n  - Answer:${belowLabel(answer)}`;
}

/** Adds the questions that the file does not have yet, each one to its group. Every other byte stays. */
export function addQuestions(markdown: string, questions: TypeQuestion[]): { content: string; added: TypeQuestion[] } {
  const known = new Set(scanQuestions(markdown).flatMap(({ id, spec, text }) => [id, spec?.id, text]));
  // Our own questions are in every file from the start, so a missing one was deleted.
  const added = questions.filter(({ id, text }) => !isOwn(id) && !known.has(id) && !known.has(text));
  return { content: added.reduce(addQuestion, markdown), added };
}

function addQuestion(markdown: string, question: TypeQuestion): string {
  const text = renderQuestion(question, UNKNOWN);
  const lines = scanLines(markdown);
  const isGroup = (line: Line) => parseHeading(line)?.level === 2 && headingKey(parseHeading(line)!.title) === headingKey(question.group);
  const heading = lines.findIndex(isGroup);
  if (heading !== -1) {
    const next = lines.findIndex((line, index) => index > heading && (parseHeading(line)?.level ?? 3) <= 2);
    const last = lines.slice(0, next === -1 ? undefined : next).findLastIndex((line) => line.text.trim());
    const eol = detectEol(markdown);
    const raw = splitRaw(markdown);
    const gap = last === heading ? eol : "";
    raw[last]!.end = `${raw[last]!.end || eol}${gap}${text.replaceAll("\n", eol)}${eol}`;
    const content = joinRaw(raw);
    // An answer with an open code block would swallow the question.
    if (scanQuestions(content).some(({ id }) => id === question.id)) return content;
  }
  return appendText(markdown, `## ${question.group}\n\n${text}`);
}

/** One line stands beside "Answer:". A longer text goes below it, far enough to the right to belong to it. */
function belowLabel(answer: string): string {
  if (!answer.includes("\n")) return ` ${BULLET.exec(answer)?.[2] ?? answer}`;
  return `\n${answer.replace(/^(?=.)/gm, "    ")}`;
}

interface ParsedQuestion extends Omit<Question, "formatted"> {
  line: number;
  /** The line with the "Answer:" label. */
  answerLine: number | null;
  /** The first and the last line of the answer, with everything in between. */
  start: number;
  end: number;
  /** True when more text follows that may or may not belong to the answer. */
  hasMore: boolean;
  /** True when BeforeCode ticked the box and could not say so in the answer. */
  byContext: boolean;
  spec: QuestionSpec | undefined;
  /** The answer with its lines and lists as they were written. */
  body: string;
  /** The answer in the shape of its context field, or null when moving it would lose something. */
  value: string | string[] | null;
  /** Why the answer is not a value: it names another place, or it leaves something open. Then the question is not answered. */
  gap: "reference" | "open" | null;
}

const LABEL = /^(\s*(?:[-*+]\s+)?[*_]*answer[*_]*:[*_]*)\s*(.*)$/i;
const MARK = /<!--\s*question:([a-z0-9-]+)(\s+by-context)?\s*-->/;

function indentOf(line: string): number {
  return /^\s*/.exec(line.replaceAll("\t", "    "))![0].length;
}

function scanQuestions(markdown: string): ParsedQuestion[] {
  const raw = scanLines(markdown);
  const lines = stripComments(raw);
  const questions: ParsedQuestion[] = [];
  let answerIndent = Infinity;

  lines.forEach((line, index) => {
    if (line.code) return;
    if (LABEL.test(line.text)) answerIndent = indentOf(line.text);
    const task = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line.text);
    // Files from v0.2 used plain bullets without a checkbox.
    const plain = task ? null : /^[-*+]\s+(.*\?)\s*$/.exec(line.text);
    // A checklist below "Answer:" belongs to the answer.
    if ((!task && !plain) || indentOf(line.text) > answerIndent) return;
    answerIndent = Infinity;
    const text = squash(task ? task[2]! : plain![1]!);
    const mark = MARK.exec(raw[index]!.text);
    const id = mark?.[1] ?? null;
    const spec = QUESTIONS.find((item) => (id ? item.id === id : item.text === text || item.was === text));
    questions.push({ id, text, answer: null, answered: task ? task[1] !== " " : false, inContext: false, line: index, answerLine: null, start: index, end: index, hasMore: false, byContext: Boolean(mark?.[2]), spec, body: "", value: null, gap: null });
  });

  questions.forEach((question, position) => {
    const next = questions[position + 1];
    const answer = readAnswer(lines, question, next?.line ?? lines.length);
    question.inContext = question.byContext || answer === POINTER;
    if (startsUndecided(answer)) return;
    if (answer === POINTER) {
      question.answered = true;
      return;
    }
    question.answer = answer;
    const { start, end, line } = question;
    const own = lines.slice(start, end + 1);
    const { label, rows } = answerText(own);
    question.body = readText(label, rows, indentOf(lines[line]!.text));
    // A checkbox right below the answer can be one of its items.
    const isNested = next !== undefined && indentOf(lines[next.line]!.text) > indentOf(lines[line]!.text);
    // A comment or a code block in the answer has no place in a field.
    const isWhole = !question.hasMore && !isNested && own.every(({ code, text }, index) => !code && text === raw[start + index]!.text);
    if (question.spec?.field && isWhole) question.value = readValue(own, question, indentOf(lines[line]!.text));
    question.gap = findGap(own, question, answer);
    question.answered ||= question.gap !== "open";
  });
  return questions;
}

/**
 * The text after "Answer:" decides. When it says TBD, a note around it does not close the question.
 * The answer goes on below as long as Markdown says so: indented, or without a blank line before it.
 */
function readAnswer(lines: Line[], question: ParsedQuestion, end: number): string {
  const outer = indentOf(lines[question.line]!.text);
  let base = outer;
  let label: string | null = null;
  let parts: string[] = [];
  for (let index = question.line + 1; index < end; index += 1) {
    const line = lines[index]!;
    const indent = indentOf(line.text);
    const match: RegExpExecArray | null = line.code || label !== null ? null : LABEL.exec(line.text);
    if (match) {
      question.answerLine = question.start = question.end = index;
      label = match[2]!.trim();
      base = indent;
      parts = [];
      continue;
    }
    if (!line.text.trim()) continue;
    const isHeading = parseHeading(line) !== null;
    if (indent <= outer && !line.code && (isHeading || RULE.test(line.text))) break;
    const isWrapped = label !== null && !line.code && lines[index - 1]!.text.trim() !== "";
    // A bullet beside a filled "Answer: ..." can be a second item or a note, so it is not taken.
    const isPart = BULLET.test(line.text) ? indent > base || (label === "" && indent === base) : indent > outer || isWrapped;
    if (isPart && !isHeading) {
      if (!parts.length && label === null) question.start = index;
      question.end = index;
      parts.push(line.text.trim().replace(/^[-*+]\s+(?:\[[ xX]\]\s+)?/, ""));
    } else if (label !== null || !line.code) {
      question.hasMore = true;
      break;
    }
  }
  if (label && startsUndecided(label)) return "";
  return squash([label ?? "", ...parts].filter((part) => !isUnknown(part)).join(" "));
}

export function parseQuestions(markdown: string, context: ProjectContext | null = null): Question[] {
  return scanQuestions(markdown).map((question) => {
    const { id, text, answered, inContext, body, spec } = question;
    const answer = decidedAnswer(question);
    return { id, text, answer, formatted: answer === null ? null : formatText(body), answered, inContext: inContext || Boolean(context && spec?.field && isSettled(context[spec.field])) };
  });
}

/** An answer that leaves something open is no decision, so no other document may show it as one. */
function decidedAnswer({ answer, gap }: ParsedQuestion): string | null {
  return gap === "open" ? null : answer;
}

/**
 * What a document says for each question. A ticked question without an answer is settled somewhere else, so
 * its text is empty and not TBD. A question that is not in the file has no entry, so sync leaves its answer alone.
 */
export function collectAnswers(markdown: string): Answers {
  const answers = new Map<string, string>();
  for (const question of scanQuestions(markdown)) {
    const key = question.id ?? question.spec?.id;
    if (!key || (answers.get(key) ?? UNKNOWN) !== UNKNOWN) continue;
    answers.set(key, decidedAnswer(question) !== null ? formatText(question.body) : question.answered ? "" : UNKNOWN);
  }
  return answers;
}

/** The answer without its label. An empty first line is left out. */
function answerText(own: Line[]): { label: string; rows: Line[] } {
  const label = LABEL.exec(own[0]!.text)?.[2]!.trim();
  return { label: label ?? "", rows: label === undefined ? own : own.slice(1) };
}

function readValue(own: Line[], { spec }: ParsedQuestion, outer: number): string | string[] | null {
  const { label, rows } = answerText(own);
  if (spec!.field === "idea" || spec!.field === "problem") return readText(label, rows, outer);
  // An introduction above bullets, or a wrapped line without a full stop, leaves open where an item ends.
  const isBulleted = rows.some((line) => BULLET.test(line.text));
  const text = [label, ...rows.map((line) => line.text)].join("\n").trim();
  if (isBulleted ? label : text.includes("\n") && !SENTENCE.test(text)) return null;
  const { items, rest } = parseListSection([{ text: label, code: false }, ...rows], spec!.field!);
  return rest || !items.length ? null : items;
}

/** Keeps blank lines and nested lists. Only the indent that all lines share goes away. */
function readText(label: string, rows: Line[], outer: number): string {
  const shared = rows.map((line) => (line.text.trim() ? indentOf(line.text) : 0)).filter((indent) => indent > outer).reduce((a, b) => Math.min(a, b), Infinity);
  const text = rows.map((line) => {
    const flat = line.text.replace(/^\s+/, (space) => space.replaceAll("\t", "    "));
    return flat.slice(Math.min(indentOf(flat), shared));
  });
  // One bullet below a question from v0.2 is a sentence, not a list.
  if (!label && text.length === 1) return BULLET.exec(text[0]!)?.[2] ?? text[0]!;
  return [label, ...text].join("\n").trim();
}

/** Nobody can build a "yes". "None" says enough about the scope and the technology, but a product without users or features is not decided. */
const SAYS_NOTHING = /^(?:yes|no|ok(?:ay)?)\W*$/i;
const NONE = /^(?:none|nothing|n\/?a)\W*$/i;

/** Answers that name another place. "See free slots, book a slot" is a list of features, so "see" alone is not enough there. */
const REFERENCES = [
  /^(?:as in|as (?:above|below)|same as|refer to)(?![\p{L}\p{N}])/iu,
  /^see\s[^,]*$/i,
  /^see\s[^,]*(?:\.md\b|\]\(|https?:|\b(?:above|below|briefs?|context|docs?|documents?|notes?|prd|readme|sections?|specs?|trd)\b)/i,
  /^see\s.*\b(?:section|page|chapter|part)\s+\d/i,
  /^[<`]?(?:https?:\/\/\S+|[^\s,]+\.(?:md|txt|pdf|docx?)(?:#\S*)?)[>`]?\W*$/i,
  /^\[[^\]]*\]\([^)]*\)\W*$/
];

/** When the person has ticked the question, "maybe React" is final. A "yes" still says nothing. */
function findGap(own: Line[], { spec, value, answered, byContext }: ParsedQuestion, answer: string): ParsedQuestion["gap"] {
  const { label, rows } = answerText(own);
  const field = spec?.field;
  const isBulleted = Array.isArray(value) && rows.some((line) => BULLET.test(line.text));
  if (field && (isBulleted ? value : [answer]).every((text) => REFERENCES.some((pattern) => pattern.test(text)))) return "reference";
  // "Login, reports, TBD" is not finished either.
  const pieces = [label, ...rows.map((line) => BULLET.exec(line.text)?.[2] ?? line.text)].flatMap((text) => text.split(","));
  const hasUnknown = pieces.some((text) => text.trim() && isUnknown(text));
  const isProse = field === "idea" || field === "problem";
  const isEmpty = (text: string) => field !== undefined && (SAYS_NOTHING.test(text) || (NONE.test(text) && field !== "outOfScope" && field !== "tech"));
  const texts = [Array.isArray(value) ? value : answer].flat();
  const isFinal = answered && !byContext;
  return texts.some(isEmpty) || (!isFinal && (hasUnknown || texts.some((text) => isOpenReply(text, isProse)))) ? "open" : null;
}

function isSameValue(saved: string | string[], answer: string | string[] | null): boolean {
  const key = (value: string | string[]) => [value].flat().map((item) => squash(item).toLowerCase()).sort().join("\n");
  return answer !== null && key(saved) === key(answer);
}

export interface MovedAnswers {
  /** The context document with the answers in it. */
  content: string;
  /** Lines of the moved questions, for settleQuestions(). */
  lines: number[];
  /** The headings that received an answer. */
  fields: string[];
  notes: string[];
}

/**
 * Carries answers from the questions file into the fields of the context that are still undecided.
 * Two different answers are only reported, because nobody but the person knows which one is right.
 */
export function moveAnswers(contextDocument: string, questions: string): MovedAnswers {
  const result: MovedAnswers = { content: contextDocument, lines: [], fields: [], notes: [] };
  let context = parseContextDocument(contextDocument);
  for (const { spec, answer, value, gap, text, line } of scanQuestions(questions)) {
    if (!spec?.field || answer === null) continue;
    if (isSettled(context[spec.field])) {
      if (!gap && !isSameValue(context[spec.field], value)) {
        result.notes.push(`"${text}" is answered here and in ${CONTEXT_FILE}, but not in the same way. Keep the right answer there, and write "${POINTER}" here`);
      }
      continue;
    }
    if (gap) {
      const why = gap === "open" ? `the answer to "${text}" still holds an open point, so sync did not move it. Write what is decided` : `"${text}" points to another place. Write the answer itself`;
      result.notes.push(`${why} into ${CONTEXT_FILE}`);
      continue;
    }
    if (value !== null && isSameValue(context[spec.field], value)) {
      result.notes.push(`${CONTEXT_FILE} already holds the answer to "${text}", but its words still read as open. Write there what is decided`);
      continue;
    }
    const content = value && setContextField(result.content, spec.field, value);
    if (!content) {
      result.notes.push(`copy the answer to "${text}" into ${CONTEXT_FILE} by hand, because sync cannot move it without losing something`);
      continue;
    }
    result.content = content;
    context = parseContextDocument(content);
    result.lines.push(line);
    result.fields.push(contextTitle(spec.field));
  }
  return result;
}

/**
 * Ticks questions that the project context now answers, and opens them again when it no longer does.
 * `moved` holds the lines of questions whose answer has just been moved into the context.
 */
export function settleQuestions(markdown: string, context: ProjectContext, moved: number[] = []): { content: string; settled: string[]; reopened: string[] } {
  const lines = splitRaw(markdown);
  const settled: string[] = [];
  const reopened: string[] = [];
  const tick = (line: number) => {
    const { text } = lines[line]!;
    if (!/^\s*[-*+]\s+\[[xX]\]/.test(text)) lines[line]!.text = text.replace(/^(\s*[-*+]\s+)(?:\[ \]\s+)?/, "$1[x] ");
  };
  for (const question of scanQuestions(markdown)) {
    const { line, answerLine, start, end, answered, byContext, spec, value, text } = question;
    const answer = decidedAnswer(question);
    if (!spec?.field) continue;
    const label = answerLine === null ? null : LABEL.exec(lines[answerLine]!.text);
    if (isSettled(context[spec.field])) {
      if (answer !== null && (moved.includes(line) || isSameValue(context[spec.field], value))) {
        // The context holds the answer now, so one line that points there is enough.
        lines[start]!.text = `${label?.[1] ?? `${/^\s*/.exec(lines[start]!.text)![0]}- Answer:`} ${POINTER}`;
        for (let index = start + 1; index <= end; index += 1) lines[index] = { text: "", end: "" };
        tick(line);
      } else if (!answered) {
        tick(line);
        // "Answer: TBD, ask Ravi" keeps its note, also one line below, so the tick itself has to say where it came from.
        if (label && isUnknown(label[2]!) && start === end) lines[answerLine!]!.text = `${label[1]} ${POINTER}`;
        else {
          // Files from v0.2 have no comment. Without one, the open answer below this tick would look final.
          const own = lines[line]!.text;
          const mark = `<!-- question:${spec.id} by-context -->`;
          lines[line]!.text = MARK.test(own) || question.answer === null ? own.replace(MARK, mark) : `${own.trimEnd()} ${mark}`;
        }
        settled.push(text);
      }
    } else if (answered && answer === null && (byContext || label?.[2]!.trim() === POINTER)) {
      lines[line]!.text = lines[line]!.text.replace(/\[[xX]\]/, "[ ]").replace(MARK, "<!-- question:$1 -->");
      if (label?.[2]!.trim() === POINTER) lines[answerLine!]!.text = `${label[1]} ${UNKNOWN}`;
      reopened.push(text);
    }
  }
  return { content: joinRaw(lines), settled, reopened };
}

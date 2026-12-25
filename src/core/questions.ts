import { CONTEXT_FILE, UNKNOWN, contextTitle, isSettled, parseContextDocument, parseList, parseListSection, setContextField, type ProjectContext } from "./context.js";
import { scanLines, stripComments, type Line } from "./markdown.js";
import { isDecided, isUnknown } from "./placeholder.js";
import { joinRaw, splitRaw, squash } from "./text.js";

export const QUESTIONS_FILE = "01-open-questions.md";

interface QuestionSpec {
  id: string;
  group: string;
  text: string;
  /** The wording of v0.2, so older files are recognised. */
  was?: string;
  /** The field of the project context that answers the question. */
  field?: TextField | ListField;
}

type TextField = "idea" | "problem";
type ListField = "users" | "features" | "outOfScope" | "tech";

const QUESTIONS: QuestionSpec[] = [
  { id: "idea", group: "Product", text: "What exactly are we building?", field: "idea" },
  { id: "problem", group: "Product", text: "What user or business problem does this solve?", field: "problem" },
  { id: "features", group: "Product", text: "Which features are mandatory for the first launch?", was: "Which features are mandatory for MVP launch?", field: "features" },
  { id: "scope", group: "Product", text: "What is explicitly excluded from v1?", was: "What should be explicitly excluded from v1?", field: "outOfScope" },
  { id: "metric", group: "Product", text: "What is the main success metric for v1?" },
  { id: "users", group: "Users and UX", text: "Who are the primary and secondary users?", was: "Who are the primary users and secondary users?", field: "users" },
  { id: "first-action", group: "Users and UX", text: "What is the first successful action a new user should complete?" },
  { id: "screens", group: "Users and UX", text: "Which screens or flows are critical for the first version?" },
  { id: "tech", group: "Technical", text: "Which frontend, backend, database and login system should be used?", was: "Which frontend, backend, database, and auth stack should be used?", field: "tech" },
  { id: "data", group: "Technical", text: "What data must be stored, protected, exported or audited?" },
  { id: "integrations", group: "Technical", text: "Which integrations or third-party services are required?" },
  { id: "critical", group: "QA and Release", text: "Which workflows must never break?" },
  { id: "manual", group: "QA and Release", text: "What should be tested by hand before release?" },
  { id: "limits", group: "QA and Release", text: "Which performance, security or reliability limits matter for v1?" }
];

export interface Question {
  id: string | null;
  text: string;
  /** What the person wrote, or null when the box was only ticked. */
  answer: string | null;
  answered: boolean;
}

/** What BeforeCode writes when the project context answers a question. */
const POINTER = `see ${CONTEXT_FILE}`;

/** Lists every question. The ones the context answers are ticked, so they can open again later. */
export function renderQuestionsDocument(context: ProjectContext): string {
  const parts = [
    "# Open Questions",
    "Answer these before serious implementation starts, so nobody has to invent the answer. " +
      "Write the answer in place of TBD, or tick the box once it is settled somewhere else."
  ];
  for (const group of new Set(QUESTIONS.map((question) => question.group))) {
    const questions = QUESTIONS.filter((question) => question.group === group).map(({ id, text, field }) => {
      const isAnswered = field !== undefined && isSettled(context[field]);
      return `- [${isAnswered ? "x" : " "}] ${text} <!-- question:${id} -->\n  - Answer: ${isAnswered ? POINTER : UNKNOWN}`;
    });
    parts.push(`## ${group}`, questions.join("\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

interface ParsedQuestion extends Question {
  line: number;
  /** The line with the "Answer:" label. */
  answerLine: number | null;
  /** The lines below the label that belong to the answer. */
  below: number[];
  /** True when BeforeCode ticked the box and could not say so in the answer. */
  byContext: boolean;
  spec: QuestionSpec | undefined;
  /** The answer in the shape of its context field, or null when moving it would lose something. */
  value: string | string[] | null;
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
    questions.push({ id, text, answer: null, answered: task ? task[1] !== " " : false, line: index, answerLine: null, below: [], byContext: Boolean(mark?.[2]), spec, value: null });
  });

  questions.forEach((question, position) => {
    const end = questions[position + 1]?.line ?? lines.length;
    const answer = readAnswer(lines, question, end);
    if (!isDecided(answer)) return;
    question.answered = true;
    if (answer === POINTER) return;
    question.answer = answer;
    // A comment or a code block in the answer has no place in a field.
    const isWhole = [question.answerLine ?? question.line + 1, ...question.below].every((index) => !lines[index]!.code && lines[index]!.text === raw[index]!.text);
    if (question.spec?.field && isWhole) question.value = readValue(lines, question, answer);
  });
  return questions;
}

/**
 * The text after "Answer:" decides. When it says TBD, a note around it does not close the question.
 * The indented lines below count only as a continuation, or when there is no such label.
 */
function readAnswer(lines: Line[], question: ParsedQuestion, end: number): string {
  let label: string | null = null;
  let base = indentOf(lines[question.line]!.text);
  const below: string[] = [];
  for (let index = question.line + 1; index < end; index += 1) {
    const line = lines[index]!;
    const match: RegExpExecArray | null = line.code || label !== null ? null : LABEL.exec(line.text);
    if (match) {
      question.answerLine = index;
      label = match[2]!.trim();
      base = indentOf(line.text);
      below.length = 0;
      question.below.length = 0;
    } else if (!line.text.trim()) continue;
    else if (indentOf(line.text) > base || (label === "" && indentOf(line.text) === base && /^\s*[-*+]\s/.test(line.text))) {
      question.below.push(index);
      below.push(line.text.trim().replace(/^[-*+]\s+(?:\[[ xX]\]\s+)?/, ""));
    }
    else if (label !== null || !line.code) break;
  }
  if (label && !isDecided(label)) return "";
  return squash([label ?? "", ...below].filter((part) => !isUnknown(part)).join(" "));
}

export function parseQuestions(markdown: string): Question[] {
  return scanQuestions(markdown).map(({ id, text, answer, answered }) => ({ id, text, answer, answered }));
}

/** "See 07-trd.md" points at another place. It is an answer, but not a value for the context. */
function isReference(answer: string): boolean {
  return /^see\s.*\.md\W*$/i.test(answer);
}

function readValue(lines: Line[], { answerLine, below, spec }: ParsedQuestion, answer: string): string | string[] | null {
  const label = answerLine === null ? "" : LABEL.exec(lines[answerLine]!.text)![2]!.trim();
  const rows = below.map((index) => lines[index]!);
  if (spec!.field === "idea" || spec!.field === "problem") {
    return [label, ...rows.map((line) => line.text.trim())].filter((text) => !isUnknown(text)).join("\n");
  }
  const isBulleted = rows.some((line) => /^\s*(?:[-*+]|\d+[.)])\s/.test(line.text));
  const { items, rest } = isBulleted ? parseListSection(rows, spec!.field!) : { items: parseList(answer), rest: "" };
  return rest || (isBulleted && label) || !items.length ? null : items;
}

function isSameValue(saved: string | string[], answer: string | string[] | null): boolean {
  const key = (value: string | string[]) => [value].flat().filter(isDecided).map((item) => squash(item).toLowerCase()).sort().join("\n");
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
  for (const { spec, answer, value, text, line } of scanQuestions(questions)) {
    if (!spec?.field || answer === null || isReference(answer)) continue;
    if (isSettled(context[spec.field])) {
      if (!isSameValue(context[spec.field], value)) {
        result.notes.push(`"${text}" is answered here and in ${CONTEXT_FILE}, but not in the same way. Keep the right answer there, and write "${POINTER}" here`);
      }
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
  for (const { line, answerLine, below, answer, answered, byContext, spec, value, text } of scanQuestions(markdown)) {
    if (!spec?.field) continue;
    const label = answerLine === null ? null : LABEL.exec(lines[answerLine]!.text);
    if (isSettled(context[spec.field])) {
      if (answer !== null && (moved.includes(line) || isSameValue(context[spec.field], value))) {
        // The context holds the answer now, so one line that points there is enough.
        const [first, ...others] = answerLine === null ? below : [answerLine, ...below];
        lines[first!]!.text = `${label?.[1] ?? `${/^\s*/.exec(lines[first!]!.text)![0]}- Answer:`} ${POINTER}`;
        for (const index of others) lines[index] = { text: "", end: "" };
        tick(line);
      } else if (!answered) {
        tick(line);
        // "Answer: TBD, ask Ravi" keeps its note, so the tick itself has to say where it came from.
        if (label && isUnknown(label[2]!)) lines[answerLine!]!.text = `${label[1]} ${POINTER}`;
        else lines[line]!.text = lines[line]!.text.replace(MARK, "<!-- question:$1 by-context -->");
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

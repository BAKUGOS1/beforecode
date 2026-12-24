import { CONTEXT_FILE, UNKNOWN, isSettled, type ProjectContext } from "./context.js";
import { scanLines, stripComments, type Line } from "./markdown.js";
import { isDecided, isUnknown } from "./placeholder.js";
import { normalizeNewlines, squash } from "./text.js";

export const QUESTIONS_FILE = "01-open-questions.md";

interface QuestionSpec {
  id: string;
  group: string;
  text: string;
  /** The wording of v0.2, so older files are recognised. */
  was?: string;
  /** Set when a field of the project context answers the question. */
  answeredBy?: (context: ProjectContext) => boolean;
}

const QUESTIONS: QuestionSpec[] = [
  { id: "idea", group: "Product", text: "What exactly are we building?", answeredBy: (c) => isSettled(c.idea) },
  { id: "problem", group: "Product", text: "What user or business problem does this solve?", answeredBy: (c) => isSettled(c.problem) },
  { id: "features", group: "Product", text: "Which features are mandatory for the first launch?", was: "Which features are mandatory for MVP launch?", answeredBy: (c) => isSettled(c.features) },
  { id: "scope", group: "Product", text: "What is explicitly excluded from v1?", was: "What should be explicitly excluded from v1?", answeredBy: (c) => isSettled(c.outOfScope) },
  { id: "metric", group: "Product", text: "What is the main success metric for v1?" },
  { id: "users", group: "Users and UX", text: "Who are the primary and secondary users?", was: "Who are the primary users and secondary users?", answeredBy: (c) => isSettled(c.users) },
  { id: "first-action", group: "Users and UX", text: "What is the first successful action a new user should complete?" },
  { id: "screens", group: "Users and UX", text: "Which screens or flows are critical for the first version?" },
  { id: "tech", group: "Technical", text: "Which frontend, backend, database and login system should be used?", was: "Which frontend, backend, database, and auth stack should be used?", answeredBy: (c) => isSettled(c.tech) },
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

export function renderQuestionsDocument(context: ProjectContext): string {
  const parts = [
    "# Open Questions",
    "Answer these before serious implementation starts, so nobody has to invent the answer. " +
      "Write the answer in place of TBD, or tick the box once it is settled somewhere else."
  ];
  for (const group of new Set(QUESTIONS.map((question) => question.group))) {
    const open = QUESTIONS.filter((question) => question.group === group && !question.answeredBy?.(context));
    if (!open.length) continue;
    parts.push(
      `## ${group}`,
      open.map(({ id, text }) => `- [ ] ${text} <!-- question:${id} -->\n  - Answer: ${UNKNOWN}`).join("\n")
    );
  }
  return `${parts.join("\n\n")}\n`;
}

interface ParsedQuestion extends Question {
  line: number;
  answerLine: number | null;
  spec: QuestionSpec | undefined;
}

const LABEL = /^(\s*(?:[-*+]\s+)?[*_]*answer[*_]*:[*_]*)\s*(.*)$/i;
/** What BeforeCode writes when the project context answers a question. */
const POINTER = `see ${CONTEXT_FILE}`;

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
    const id = /<!--\s*question:([a-z0-9-]+)\s*-->/.exec(raw[index]!.text)?.[1] ?? null;
    const spec = QUESTIONS.find((item) => (id ? item.id === id : item.text === text || item.was === text));
    questions.push({ id, text, answer: null, answered: task ? task[1] !== " " : false, line: index, answerLine: null, spec });
  });

  questions.forEach((question, position) => {
    const end = questions[position + 1]?.line ?? lines.length;
    const answer = readAnswer(lines, question, end);
    if (!isDecided(answer)) return;
    question.answered = true;
    if (answer !== POINTER) question.answer = answer;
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
    } else if (!line.text.trim()) continue;
    else if (indentOf(line.text) > base || (label === "" && indentOf(line.text) === base && /^\s*[-*+]\s/.test(line.text))) {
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

/** Ticks questions that the project context now answers, and opens them again when it no longer does. */
export function settleQuestions(markdown: string, context: ProjectContext): { content: string; settled: string[]; reopened: string[] } {
  const lines = normalizeNewlines(markdown).split("\n");
  const settled: string[] = [];
  const reopened: string[] = [];
  for (const { line, answerLine, answered, spec, text } of scanQuestions(markdown)) {
    const hasAnswer = spec?.answeredBy?.(context);
    if (hasAnswer === undefined) continue;
    const label = answerLine === null ? null : LABEL.exec(lines[answerLine]!);
    if (!answered && hasAnswer) {
      lines[line] = lines[line]!.replace(/^(\s*[-*+]\s+)(?:\[ \]\s+)?/, "$1[x] ");
      // "Answer: TBD, ask Ravi" keeps its note. Only a bare TBD is replaced.
      if (label && isUnknown(label[2]!)) lines[answerLine!] = `${label[1]} ${POINTER}`;
      settled.push(text);
    } else if (answered && !hasAnswer && label?.[2]!.trim() === POINTER) {
      lines[line] = lines[line]!.replace(/\[[xX]\]/, "[ ]");
      lines[answerLine!] = `${label[1]} ${UNKNOWN}`;
      reopened.push(text);
    }
  }
  return { content: lines.join("\n"), settled, reopened };
}

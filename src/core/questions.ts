import { CONTEXT_FILE, UNKNOWN, isSettled, type ProjectContext } from "./context.js";
import { scanLines } from "./markdown.js";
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

function scanQuestions(markdown: string): ParsedQuestion[] {
  const questions: ParsedQuestion[] = [];
  const answers = new Map<ParsedQuestion, string[]>();
  let indent = 0;

  scanLines(markdown).forEach((line, index) => {
    const last = questions.at(-1);
    const label = line.code || !last ? null : LABEL.exec(line.text);
    if (label) {
      last!.answerLine ??= index;
      answers.get(last!)!.push(label[2]!);
      return;
    }
    const depth = /^\s*/.exec(line.text)![0].length;
    const task = line.code ? null : /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line.text);
    // Files from v0.2 used plain bullets without a checkbox.
    const plain = line.code || task ? null : /^[-*+]\s+(.*\?)\s*$/.exec(line.text);
    if (task || plain) {
      const raw = task ? task[2]! : plain![1]!;
      const text = squash(raw.replace(/<!--.*?-->/g, ""));
      const id = /<!--\s*question:([a-z0-9-]+)\s*-->/.exec(raw)?.[1];
      const spec = QUESTIONS.find((item) => (id ? item.id === id : item.text === text || item.was === text));
      const question = { id: id ?? null, text, answer: null, answered: task ? task[1] !== " " : false, line: index, answerLine: null, spec };
      questions.push(question);
      answers.set(question, []);
      indent = depth;
    } else if (last && line.text.trim() && depth > indent) {
      // Text below a question, indented further than the question itself, is part of its answer.
      answers.get(last)!.push(line.text.trim().replace(/^[-*+]\s+/, ""));
    }
  });

  for (const [question, parts] of answers) {
    const answer = squash(parts.filter((part) => !isUnknown(part)).join(" "));
    if (!isDecided(answer)) continue;
    question.answered = true;
    if (!answer.startsWith("see ")) question.answer = answer;
  }
  return questions;
}

export function parseQuestions(markdown: string): Question[] {
  return scanQuestions(markdown).map(({ id, text, answer, answered }) => ({ id, text, answer, answered }));
}

/** Ticks questions that the project context now answers. Other questions are left alone. */
export function settleQuestions(markdown: string, context: ProjectContext): { content: string; settled: string[] } {
  const lines = normalizeNewlines(markdown).split("\n");
  const settled: string[] = [];
  for (const { line, answerLine, answered, spec, text } of scanQuestions(markdown)) {
    if (answered || !spec?.answeredBy?.(context)) continue;
    lines[line] = lines[line]!.replace(/^(\s*[-*+]\s+)(?:\[ \]\s+)?/, "$1[x] ");
    const label = answerLine === null ? null : LABEL.exec(lines[answerLine]!);
    // "Answer: TBD, ask Ravi" keeps its note. Only a bare TBD is replaced.
    if (label && isUnknown(label[2]!)) lines[answerLine!] = `${label[1]} see ${CONTEXT_FILE}`;
    settled.push(text);
  }
  return { content: lines.join("\n"), settled };
}

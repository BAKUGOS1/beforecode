import { CONTEXT_FILE, UNKNOWN, isUnknown, type ProjectContext } from "./context.js";
import { scanLines } from "./markdown.js";
import { normalizeNewlines, squash } from "./text.js";

export const QUESTIONS_FILE = "01-open-questions.md";

interface QuestionSpec {
  id: string;
  group: string;
  text: string;
  /** Set when a field of the project context answers the question. */
  answeredBy?: (context: ProjectContext) => boolean;
}

const QUESTIONS: QuestionSpec[] = [
  { id: "idea", group: "Product", text: "What exactly are we building?", answeredBy: (c) => c.idea !== "" },
  { id: "problem", group: "Product", text: "What user or business problem does this solve?", answeredBy: (c) => c.problem !== "" },
  { id: "features", group: "Product", text: "Which features are mandatory for the first launch?", answeredBy: (c) => c.features.length > 0 },
  { id: "scope", group: "Product", text: "What is explicitly excluded from v1?", answeredBy: (c) => c.outOfScope.length > 0 },
  { id: "metric", group: "Product", text: "What is the main success metric for v1?" },
  { id: "users", group: "Users and UX", text: "Who are the primary and secondary users?", answeredBy: (c) => c.users.length > 0 },
  { id: "first-action", group: "Users and UX", text: "What is the first successful action a new user should complete?" },
  { id: "screens", group: "Users and UX", text: "Which screens or flows are critical for the first version?" },
  { id: "tech", group: "Technical", text: "Which frontend, backend, database and login system should be used?", answeredBy: (c) => c.tech.length > 0 },
  { id: "data", group: "Technical", text: "What data must be stored, protected, exported or audited?" },
  { id: "integrations", group: "Technical", text: "Which integrations or third-party services are required?" },
  { id: "critical", group: "QA and Release", text: "Which workflows must never break?" },
  { id: "manual", group: "QA and Release", text: "What should be tested by hand before release?" },
  { id: "limits", group: "QA and Release", text: "Which performance, security or reliability limits matter for v1?" }
];

export interface Question {
  id: string | null;
  text: string;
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
}

function scanQuestions(markdown: string): ParsedQuestion[] {
  const questions: ParsedQuestion[] = [];
  scanLines(markdown).forEach((line, index) => {
    if (line.code) return;
    const task = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line.text);
    if (task) {
      questions.push({
        id: /<!--\s*question:([a-z0-9-]+)\s*-->/.exec(task[2]!)?.[1] ?? null,
        text: squash(task[2]!.replace(/<!--.*?-->/g, "")),
        answered: task[1] !== " ",
        line: index,
        answerLine: null
      });
      return;
    }
    const answer = /^\s+(?:[-*+]\s+)?answer:\s*(.*)$/i.exec(line.text);
    const last = questions.at(-1);
    if (answer && last) {
      last.answerLine = index;
      if (!isUnknown(answer[1]!)) last.answered = true;
      return;
    }
    // Files from v0.2 used plain bullets without a checkbox.
    const legacy = /^[-*+]\s+(.*\?)\s*$/.exec(line.text);
    if (legacy) {
      questions.push({ id: null, text: squash(legacy[1]!), answered: false, line: index, answerLine: null });
    }
  });
  return questions;
}

export function parseQuestions(markdown: string): Question[] {
  return scanQuestions(markdown).map(({ id, text, answered }) => ({ id, text, answered }));
}

/** Ticks questions that the project context now answers. Other questions are left alone. */
export function settleQuestions(markdown: string, context: ProjectContext): { content: string; settled: string[] } {
  const lines = normalizeNewlines(markdown).split("\n");
  const settled: string[] = [];
  for (const question of scanQuestions(markdown)) {
    const spec = QUESTIONS.find((item) => item.id === question.id);
    if (question.answered || !spec?.answeredBy?.(context)) continue;
    lines[question.line] = lines[question.line]!.replace(/\[ \]/, "[x]");
    if (question.answerLine !== null) {
      lines[question.answerLine] = lines[question.answerLine]!.replace(/(answer:).*$/i, `$1 see ${CONTEXT_FILE}`);
    }
    settled.push(question.text);
  }
  return { content: lines.join("\n"), settled };
}

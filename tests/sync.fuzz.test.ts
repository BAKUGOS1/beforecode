import assert from "node:assert/strict";
import test from "node:test";
import { findBlocks } from "../src/core/blocks.js";
import { emptyContext, parseContextDocument, renderContextDocument, type ProjectContext } from "../src/core/context.js";
import { parseQuestions, moveAnswers, renderQuestionsDocument, settleQuestions } from "../src/core/questions.js";
import { renderTemplate, syncDocument } from "../src/core/template.js";
import { joinRaw, splitRaw } from "../src/core/text.js";

const CASES = 500;
const TEMPLATE = "# PRD\n\n{{block:idea}}\n\n## Problem\n\n{{block:problem}}\n\n## Users\n\n{{block:users}}\n\n## Features\n\n{{block:features}}\n\n{{block:features-table}}\n\n## End\n\nTBD\n";
const LISTS = ["users", "features", "outOfScope", "tech"] as const;

/** The same numbers for the same seed, so a failing case can be run again. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  return { chance: (part: number) => next() < part, pick, count: (max: number) => Math.floor(next() * (max + 1)) };
}

interface Files {
  context: string;
  questions: string;
  prd: string;
}

function syncAll({ context, questions, prd }: Files): Files & { notes: string[] } {
  const moved = moveAnswers(context, questions);
  const saved = parseContextDocument(moved.content);
  const document = syncDocument(prd, saved);
  return { context: moved.content, questions: settleQuestions(questions, saved, moved.lines).content, prd: document.content, notes: [...moved.notes, ...document.notes] };
}

/** Everything that is not between two markers, byte for byte. */
function outside(markdown: string): string[] {
  const lines = splitRaw(markdown);
  const parts: string[] = [];
  let next = 0;
  for (const block of findBlocks(markdown)) {
    const [open, close] = [lines[block.start]!, lines[block.end]!];
    parts.push(joinRaw(lines.slice(next, block.start)) + open.text.replace(/<!--.*$/, ""), close.text.replace(/^.*-->/, "") + close.end);
    next = block.end + 1;
  }
  return [...parts, joinRaw(lines.slice(next))];
}

function runCase(seed: number): void {
  const { chance, pick, count } = random(seed);
  const own: string[] = [];
  /** A word that only the person wrote, so it can be looked for afterwards. */
  const mine = () => {
    own.push(`own${seed}x${own.length}`);
    return own.at(-1)!;
  };
  const phrase = () => pick(["Login", "Log in", "Login with OTP", "Export | CSV", "Reports: daily; weekly", "शादी का हिसाब", "a <!-- b", "Pays $& and $1", "TBD, ask Ravi", "x\\", "- dash", "Reports", "FR-002", "`code`", "Import data"]);
  const list = () => Array.from({ length: count(4) }, phrase);
  const values = (): ProjectContext => ({ ...emptyContext(), projectName: "Demo", projectType: "small", idea: chance(0.7) ? phrase() : "", problem: chance(0.5) ? `${phrase()}\n\n${phrase()}` : "", users: list(), features: list(), outOfScope: list(), tech: list() });

  const first = values();
  const files: Files = { context: renderContextDocument(first), questions: renderQuestionsDocument(first), prd: renderTemplate(TEMPLATE, first) };

  // The person changes the context. Their notes around the values have to stay.
  const second = chance(0.7) ? values() : { ...first };
  for (const key of LISTS) if (chance(0.3)) second[key] = first[key].slice(count(1));
  if (chance(0.3)) second.features = first.features.map((item, index) => (index ? item : `${item} with a code`));
  files.context = renderContextDocument(second);
  if (chance(0.1)) files.context = files.context.replace(/## Problem\n\n[\s\S]*?\n(?=## )/, "");
  if (chance(0.3)) files.context = files.context.replace(/^(- )?TBD$/m, (all) => `${all}, ${mine()}`);
  if (chance(0.3)) files.context += `\n## My notes\n\n${mine()}\n`;

  // Some questions get an answer.
  files.questions = files.questions.replace(/Answer: TBD/g, (all) => {
    if (chance(0.5)) return all;
    return pick([
      () => `Answer: ${mine()}, ${mine()}`,
      () => `Answer:\n    - ${mine()}\n    - ${mine()}\n      ${mine()}`,
      () => `Answer: ${mine()} <!-- ${mine()} -->`,
      () => `Answer: TBD, ${mine()}`,
      () => `Answer: ${mine()}\n    - ${mine()}`,
      () => `Answer: ${mine()}.\n    ${mine()}`,
      () => `Answer: ${mine()}\n${pick(["", "  ", "  - ", "\n  ", "\n"])}${mine()}\n`,
      () => `Answer: ${mine()}.\n\n    - ${mine()}\n      - ${mine()}\n\n    ${mine()}`,
      () => `Answer: ${mine()}, ${pick(["TBD", "ask Ravi", "1,000 a day"])}`,
      () => `Answer:\n    \`\`\`\n    ${mine()}\n    \`\`\``
    ])();
  });

  // The document gets text around, inside and between the blocks.
  let line = 0;
  files.prd = files.prd
    .split("\n")
    .map((text) => {
      line += 1;
      if (/^<!-- beforecode:/.test(text) && chance(0.2)) return `${pick(["  ", "\t"])}${text}${pick(["", "  "])}`;
      if (/^\| FR-/.test(text)) {
        if (chance(0.3)) return text.replace(/\| TBD \|$/, `| ${mine()} |`);
        if (chance(0.1)) return text.replace(/\| Must \| TBD \|$/, `| ${pick(["Won't", "Later"])} | ${mine()} |`);
        if (chance(0.1)) return "|  |  |  |  |";
        if (chance(0.1)) return `| FR-${line} | ${mine()} | Must | TBD |`;
        if (chance(0.1)) return "";
      }
      if (!text.trim() && chance(0.15)) return `\n${mine()}\n`;
      return !/[|<]/.test(text) && text && chance(0.1) ? `${text} ${mine()}` : text;
    })
    .join("\n");

  // Every file has its own line endings, sometimes a mix, and sometimes a byte order mark.
  for (const key of ["context", "questions", "prd"] as const) {
    const ends = pick([["\n"], ["\r\n"], ["\n", "\r\n"], ["\n", "\r\n", "\r"]]);
    files[key] = (chance(0.2) ? "\uFEFF" : "") + files[key].replace(/\n/g, () => pick(ends));
  }

  const once = syncAll(files);
  const all = `${once.context}\n${once.questions}\n${once.prd}`;
  for (const word of own) assert.ok(all.includes(word), `${word} was lost`);
  assert.deepEqual(outside(once.prd), outside(files.prd));

  const twice = syncAll(once);
  assert.deepEqual([twice.context, twice.questions, twice.prd], [once.context, once.questions, once.prd], "the second sync changed something");

  // An answered question and an undecided field never stand next to each other without a word.
  const saved = parseContextDocument(once.context);
  const features = parseQuestions(once.questions).find((question) => question.id === "features")!;
  if (features.answer !== null && !saved.features.length) assert.ok(once.notes.some((note) => note.includes(features.text)));
}

test(`sync keeps every word of the person in ${CASES} random plans`, () => {
  for (let seed = 1; seed <= CASES; seed += 1) {
    try {
      runCase(seed);
    } catch (error) {
      throw new Error(`Case ${seed}: ${(error as Error).message}`, { cause: error });
    }
  }
});

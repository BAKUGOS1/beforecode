import type { Registry, TemplateSpec } from "./pack.js";
import { CONTEXT_FILE, contextGaps, type ProjectContext } from "./context.js";
import { headingKey, isDividerRow, parseHeading, parseOutline, splitRow, stripComments, type Line, type Section } from "./markdown.js";
import { hasPlaceholder, plainLine, withoutPlaceholders } from "./placeholder.js";
import { FIELDS } from "./headings.js";
import { findDrift, findGaps, findProblems, type Gap, type Problem } from "./problems.js";
import { parseQuestions, type Question } from "./questions.js";
import { decideScope, type Scope } from "./scope.js";
import { closest, squash, words } from "./text.js";
import { traceProject, type Trace } from "./trace.js";

export const READY_SCORE = 90;

/**
 * - `done`: the person wrote something and left no placeholder.
 * - `partial`: there is real text, but also a placeholder, or only a word or two.
 * - `empty`: nothing beyond the template.
 * - `missing`: a required section is not in the file.
 */
export type SectionStatus = "done" | "partial" | "empty" | "missing";

export interface SectionAudit {
  title: string;
  status: SectionStatus;
  /** True when the text is meant to come from the project context through sync. */
  fromContext: boolean;
  /** The heading in the context file that fills this section, such as "Out of Scope for v1" for "Non-goals". */
  contextHeading?: string;
  /** True when the document cannot do without this section. */
  required: boolean;
  /** For a missing section: a heading in the file that may be meant for it. */
  similar?: string;
}

export interface DocumentAudit {
  template: string;
  title: string;
  category: string;
  file: string | null;
  required: boolean;
  score: number;
  sections: SectionAudit[];
  /** True when the file says nothing beyond its template, also above the first section. */
  untouched: boolean;
}

export interface ProjectAudit {
  type: string;
  label: string;
  score: number;
  ready: boolean;
  documents: DocumentAudit[];
  missing: string[];
  categories: Record<string, number>;
  questions: Question[];
  openQuestions: number;
  /** Fields of the project context that are not decided yet. Empty without a context file. */
  contextGaps: string[];
  /** What contradicts the plan. It is not ready while one is left. */
  problems: Problem[];
  /** What is worth a look, but does not block the start. */
  gaps: Gap[];
  trace: Trace;
  /** Which requirements and features belong to v1. */
  scope: Scope;
}

const POINTS: Record<SectionStatus, number> = { done: 1, partial: 0.5, empty: 0, missing: 0 };
const IGNORED_SECTIONS = new Set(["source context"]);
const NOT_NEEDED = /^\W*(?:n\/a|not applicable|not needed)\b(?!\s*\?)/i;

/** Finds the file for a template: "prd.md", "05-prd.md", or one of its aliases. */
export function findDocument(template: TemplateSpec, files: Iterable<string>): string | null {
  const names = [...files].sort();
  for (const wanted of [template.file, ...template.aliases]) {
    const match = names.find((name) => name.toLowerCase().replace(/^\d+[-_]/, "") === wanted.toLowerCase());
    if (match) return match;
  }
  return null;
}

export function auditDocument(content: string, template: TemplateSpec, boilerplate: (string | string[])[] = []): SectionAudit[] {
  const samples = boilerplate.filter((item) => typeof item === "string");
  const known = knownText(template, samples);
  const outline = parseOutline(content);
  // "N/A, internal tool" as the whole text is a decision about the whole document.
  const whole = outline.sections.length ? "" : stripComments(outline.preamble).map((line) => line.text).join("\n").trim();
  if (NOT_NEEDED.test(whole) && !hasPlaceholder(whole)) return [{ title: outline.title ?? template.title, status: "done", fromContext: false, required: false }];

  const sections = outline.sections.filter((section) => !IGNORED_SECTIONS.has(headingKey(section.title)));
  // A document without any section is judged as a whole.
  if (!outline.sections.length && !template.required.length) {
    sections.push({ title: outline.title ?? template.title, level: 1, lines: outline.preamble });
  }

  const groups = boilerplate.filter((item) => typeof item !== "string").map((group) => new Set(group.map(comparable)));
  const samplesOnly = new Set(sections.filter((section) => matchesGroup(section, groups)));
  // "Admin, Manager, User, Guest" is sample text in an old document, but a real answer in a new one.
  const texts = new Set(content.split(/\r?\n/).map((line) => squash(line)));
  const isOld =
    outline.sections.length > sections.length ||
    samples.some((line) => texts.has(squash(line))) ||
    (samplesOnly.size > 1 && !content.includes("<!--"));

  const audits = new Map<Section, SectionAudit>();
  const audit = (section: Section): SectionAudit => {
    const status = isOld && samplesOnly.has(section) ? "empty" : auditSection(section, known);
    const block = status === "empty" ? section.lines.map((line) => /<!--\s*beforecode:([a-z-]+)/.exec(line.text)?.[1]).find(Boolean) : undefined;
    const heading = block && contextHeading(block);
    const result: SectionAudit = { title: section.title, status, fromContext: block !== undefined, required: false, ...(heading ? { contextHeading: heading } : {}) };
    audits.set(section, result);
    return result;
  };
  sections.forEach(audit);

  const missing: string[] = [];
  for (const group of template.required) {
    const found = findRequired(group, sections, outline.preamble).map((section) => audits.get(section) ?? audit(section));
    if (!found.length) missing.push(group[0]!);
    // With "Goals" and "Objectives" in one file, text in one of them is enough.
    const written = found.filter((section) => section.status !== "empty");
    for (const section of written.length ? written : found) section.required = true;
  }
  const free = [...audits.values()].filter((section) => !section.required).map((section) => section.title);
  return [...audits.values(), ...missing.map((title): SectionAudit => {
    const similar = closest(title, free) ?? free.find((other) => ` ${headingKey(other)} `.includes(` ${headingKey(title)} `));
    return { title, status: "missing", fromContext: false, required: true, ...(similar === undefined ? {} : { similar }) };
  })];
}

/** The block "out-of-scope" is filled from "Out of Scope for v1", and "features-table" from "MVP Features". */
function contextHeading(block: string): string | undefined {
  const key = block.replace(/-table$/, "").replace(/-./g, (part) => part[1]!.toUpperCase());
  return FIELDS.find((field) => field.key === key)?.title;
}

/** The sections that count as a required one: by the exact name, then by a close one, then as a "###" heading. */
function findRequired(names: string[], sections: Section[], preamble: Line[]): Section[] {
  const exact = new Set(names.map(headingKey));
  const isExact = (section: Section) => exact.has(headingKey(section.title));
  const close = new Set(names.map(closeKey));
  const all = [
    () => sections.filter(isExact),
    () => sections.filter(({ title }) => close.has(closeKey(title)) || close.has(closeKey(title.split(/\s+(?:and|&)\s|\//i)[0]!))),
    () => [preamble, ...sections.map((section) => section.lines)].flatMap((lines) => subsections(lines, exact))
  ];
  for (const find of all) {
    const found = find();
    if (found.length) return found;
  }
  return [];
}

/** "A. Goals (v1)" and "Goal" are the same heading as "Goals". */
function closeKey(title: string): string {
  const name = title.replace(/^\s*(?:[a-z]|[ivx]{1,4})[.):]\s+/i, "").replace(/[([][^()[\]]{0,80}[)\]]/g, " ");
  return headingKey(name).replace(/(?<=\p{L}{3})s(?= |$)/gu, "");
}

function subsections(lines: Line[], keys: Set<string>): Section[] {
  return lines.flatMap((line, index) => {
    const heading = parseHeading(line);
    if (!heading || !keys.has(headingKey(heading.title))) return [];
    let end = index + 1;
    while (end < lines.length && (parseHeading(lines[end]!)?.level ?? 7) > heading.level) end += 1;
    return [{ ...heading, lines: lines.slice(index + 1, end) }];
  });
}

interface KnownText {
  lines: Set<string>;
  labels: Set<string>;
}

function knownText(template: TemplateSpec, samples: string[]): KnownText {
  const lines = [...template.content.split(/\r?\n/), ...samples];
  return {
    lines: new Set(lines.map(comparable).filter(Boolean)),
    // "- Login: TBD" leaves "- Login:" behind when only the TBD is deleted. That is still a gap.
    labels: new Set(lines.filter((line) => hasPlaceholder(line) && !line.startsWith("#")).map(comparable).filter((line) => /\p{L}/u.test(line)))
  };
}

function hasOwnIntro(content: string, template: TemplateSpec, boilerplate: (string | string[])[]): boolean {
  const known = knownText(template, boilerplate.filter((item) => typeof item === "string"));
  const intro = stripComments(parseOutline(content).preamble).map((line) => comparable(line.text));
  return intro.some((line) => /[\p{L}\p{N}]/u.test(line) && !known.lines.has(line));
}

function matchesGroup(section: Section, groups: Set<string>[]): boolean {
  const lines = stripComments(section.lines);
  const written = new Set(lines.filter((_, index) => !isStructure(lines, index)).map((line) => comparable(line.text)).filter(Boolean));
  return groups.some((group) => group.size === written.size && [...group].every((line) => written.has(line)));
}

/** Blank lines, code fences and the head of a table say nothing about the plan. */
function isStructure(lines: Line[], index: number): boolean {
  const { text, code } = lines[index]!;
  if (!text.trim() || (code && /^\s*(?:`{3,}|~{3,})/.test(text))) return true;
  if (code) return false;
  return isDividerRow(text) || (splitRow(text) !== null && isDividerRow(lines[index + 1]?.text ?? ""));
}

/** The part of a line that a person can add to, so "- Login: TBD" and "- Login:" are the same. */
function comparable(line: string): string {
  return squash(ownText(line)).replace(/\s*\|\s*/g, "|");
}

function ownText(line: string): string {
  // Row numbers and the default priority come from the template, not from the person.
  return withoutPlaceholders(plainLine(squash(line)))
    .replace(/\b(?:FR|NFR|BR|SR|TC|BP)-\d+\b/g, " ")
    .replace(/\|\s*Must\s*(?=\|)/g, "|");
}

function auditSection(section: Section, known: KnownText): SectionStatus {
  const lines = stripComments(section.lines);
  const own: string[] = [];
  let hasHeading = false;
  let placeholder = false;
  let statusColumn = -1;
  let criteriaColumn = -1;

  lines.forEach((line, index) => {
    const cells = line.code ? null : splitRow(line.text);
    if (isStructure(lines, index)) {
      if (cells && !isDividerRow(line.text)) [statusColumn, criteriaColumn] = ["status", "acceptance criteria"].map((name) => cells.findIndex((cell) => headingKey(cell) === name)) as [number, number];
      return;
    }
    if (line.code) {
      if (!known.lines.has(comparable(line.text))) own.push(line.text);
      return;
    }
    // In a Status column, TODO is a real status and not a gap in the plan.
    const text = cells && /^todo$/i.test(cells[statusColumn] ?? "") ? `| ${cells.filter((_, column) => column !== statusColumn).join(" | ")} |` : line.text;
    const key = comparable(text);
    if (parseHeading(line)) {
      hasHeading ||= !known.lines.has(key);
      return;
    }
    let next = index + 1;
    while (next < lines.length && !lines[next]!.text.trim()) next += 1;
    const continues = /^\s/.test(lines[next]?.text ?? "");
    if (hasPlaceholder(text) || (known.labels.has(key) && !continues)) placeholder = true;
    if (!known.lines.has(key)) {
      own.push(ownText(text));
      // Deleting the TBD does not say how to check the requirement.
      if (cells && criteriaColumn !== -1 && !cells[criteriaColumn]) placeholder = true;
    }
  });

  const text = own.join(" ");
  if (!placeholder && /^\W*(?:n\/a|not applicable|not needed|none)\b(?!\s*\?)/i.test(text)) return "done";
  const letters = words(text).join("").length;
  if (letters < 2) return hasHeading ? "partial" : "empty";

  // Chinese and Japanese have no spaces between words, so fewer letters make a full sentence.
  const enough = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 6 : 12;
  // A value from the context is a direct answer, so "owners" is complete there.
  const isAnswer = section.lines.some((line) => /<!--\s*beforecode:(?!features-table)/.test(line.text));
  if (placeholder || (!isAnswer && words(text).length < 3 && letters < enough)) return "partial";
  return "done";
}

function average(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

/** Rounds down, so 100% always means that nothing is left. */
function percent(value: number): number {
  return Math.floor(value * 100 + 1e-9);
}

export interface AuditInput {
  registry: Registry;
  type: string;
  /** Documentation files: name to content. */
  files: Map<string, string>;
  questionsFile: string;
  /** Null when the project has no context file. */
  context: ProjectContext | null;
  /** Problems with the context that only the caller can see, such as an unknown project type. */
  extraGaps?: string[];
  /** Files one folder deeper, such as specs/login.md. They can define ids. */
  below?: Map<string, string>;
  /** Turns the name of a document into the path that people see. */
  path?: (name: string) => string;
}

/** The only place where readiness is decided. check, score, doctor and handoff all use it. */
export function auditProject({ registry, type, files, questionsFile, context, extraGaps = [], below, path = (name) => name }: AuditInput): ProjectAudit {
  const spec = registry.type(type);
  const raw = new Map<DocumentAudit, number>();
  for (const template of registry.templates.values()) {
    const required = spec.documents.includes(template.name);
    const file = findDocument(template, files.keys());
    if (!file && !required) continue;
    const content = file ? files.get(file) ?? "" : "";
    const sections = file ? auditDocument(content, template, registry.boilerplate) : [];
    const value = average(sections.map((section) => POINTS[section.status]));
    raw.set({
      template: template.name,
      title: template.title,
      category: template.category,
      file,
      required,
      score: percent(value),
      sections,
      untouched: sections.every((section) => section.status === "empty" || section.status === "missing") && !hasOwnIntro(content, template, registry.boilerplate)
    }, value);
  }

  const order = (doc: DocumentAudit) => (doc.required ? spec.documents.indexOf(doc.template) : spec.documents.length);
  const documents = [...raw.keys()].sort((a, b) => order(a) - order(b));
  const required = documents.filter((doc) => doc.required);
  const categories: Record<string, number> = {};
  for (const category of new Set(required.map((doc) => doc.category))) {
    categories[category] = percent(average(required.filter((doc) => doc.category === category).map((doc) => raw.get(doc)!)));
  }
  const score = percent(average(required.map((doc) => raw.get(doc)!)));
  const missing = required.filter((doc) => !doc.file).map((doc) => doc.template);
  const questions = parseQuestions(files.get(questionsFile) ?? "", context);
  const openQuestions = questions.filter((question) => !question.answered).length;

  const undecided = context ? [...extraGaps, ...contextGaps(context)] : [];
  const claimed = documents.flatMap(({ template, file }) => (file ? [{ template, file }] : []));
  const drift = findDrift(claimed.map((doc) => doc.file), files, context);
  const trace = traceProject(claimed, files, below);
  const scope = decideScope(trace, drift, context);
  const findings = { documents, trace, drift, scope, context, contextFile: files.get(CONTEXT_FILE) ?? "", path };
  const problems = findProblems(findings);
  return {
    type: spec.name,
    label: spec.label,
    score,
    ready: score >= READY_SCORE && !missing.length && !openQuestions && !undecided.length && !problems.length,
    documents,
    missing,
    categories,
    questions,
    openQuestions,
    contextGaps: undecided,
    problems,
    gaps: findGaps(findings),
    trace,
    scope
  };
}

import type { Registry, TemplateSpec } from "./pack.js";
import { findBlocks, neutralize } from "./blocks.js";
import { CONTEXT_FILE, contextGaps, contextTitle, type ProjectContext } from "./context.js";
import { headingKey, isDividerRow, linesToText, parseHeading, parseOutline, splitRow, stripComments, type Line, type Section } from "./markdown.js";
import { hasPlaceholder, isUnknown, plainLine, withoutPlaceholders } from "./placeholder.js";
import { FIELDS } from "./headings.js";
import { findDrift, findGaps, findProblems, type Gap, type Problem } from "./problems.js";
import { QUESTIONS, collectAnswers, parseQuestions, type Question } from "./questions.js";
import { decideScope, type Scope } from "./scope.js";
import { TABLE } from "./requirements.js";
import { blockField, comesFromQuestions } from "./template.js";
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
  /** True when the answer to an open question fills it through sync. */
  fromQuestions: boolean;
  /** True for a missing section that init can add, because it belongs to the project type. */
  fromType: boolean;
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
  return findDocuments(template, files)[0] ?? null;
}

/** The same, but a repeatable template has many files, such as "decision-record-002-use-postgres.md". */
export function findDocuments(template: TemplateSpec, files: Iterable<string>): string[] {
  const names = [...files].sort().map((name) => ({ name, key: name.toLowerCase().replace(/^\d+[-_]/, "") }));
  const wanted = [template.file, ...template.aliases].map((file) => file.toLowerCase());
  const exact = wanted.flatMap((file) => names.filter(({ key }) => key === file));
  if (!template.repeatable) return exact.slice(0, 1).map(({ name }) => name);
  const others = names.filter(({ key }) => wanted.some((file) => key.startsWith(file.replace(/\.md$/, "-"))));
  return [...exact, ...others].map(({ name }) => name);
}

/** Every document that counts for a type. A template without a file is there once, with null. */
function listDocuments(templates: TemplateSpec[], files: Map<string, string>): { template: TemplateSpec; file: string | null }[] {
  return templates.flatMap<{ template: TemplateSpec; file: string | null }>((template) => {
    const found = findDocuments(template, files.keys());
    if (!found.length) return [{ template, file: null }];
    // Ten files called "Decision Record" say nothing, so each one goes by its own title.
    return found.map((file) => ({ template: template.repeatable ? { ...template, title: neutralize(parseOutline(files.get(file)!).title || template.title) } : template, file }));
  });
}

export function auditDocument(content: string, template: TemplateSpec, boilerplate: (string | string[])[] = []): SectionAudit[] {
  const samples = boilerplate.filter((item) => typeof item === "string");
  const known = knownText(template, samples);
  const outline = parseOutline(content);
  // "N/A, internal tool" as the whole text is a decision about the whole document.
  const whole = outline.sections.length ? "" : stripComments(outline.preamble).map((line) => line.text).join("\n").trim();
  if (NOT_NEEDED.test(whole) && !hasPlaceholder(whole)) return [{ title: outline.title ?? template.title, status: "done", fromContext: false, fromQuestions: false, fromType: false, required: false }];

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
    const blocks = status === "empty" ? findBlocks(linesToText(section.lines)) : [];
    const block = blocks.find(({ name }) => !comesFromQuestions(name));
    // An empty block belongs to a question that was settled somewhere else, so no answer will fill it.
    const fromQuestions = blocks.some(({ name, body }) => comesFromQuestions(name) && body !== "" && isUnknown(body));
    const heading = block && contextHeading(block.name);
    const result: SectionAudit = { title: section.title, status, fromContext: block !== undefined, fromQuestions, fromType: false, required: false, ...(heading ? { contextHeading: heading } : {}) };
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
  // Another type asked for these sections, and nobody wrote anything into them.
  const needed = new Set(template.required.flat().map(headingKey));
  const unused = new Set(parseOutline(template.otherTypes ?? "").sections.map(({ title }) => headingKey(title)).filter((key) => !needed.has(key)));
  const written = [...audits.values()].filter(({ title, status }) => status !== "empty" || !unused.has(headingKey(title)));
  return [...written, ...missing.map((title): SectionAudit => {
    const similar = closest(title, free) ?? free.find((other) => ` ${headingKey(other)} `.includes(` ${headingKey(title)} `));
    return { title, status: "missing", fromContext: false, fromQuestions: false, fromType: template.added?.includes(title) ?? false, required: true, ...(similar === undefined ? {} : { similar }) };
  })];
}

/** The block "out-of-scope" is filled from "Out of Scope for v1", and "features-table" from "MVP Features". */
function contextHeading(block: string): string | undefined {
  const key = blockField(block === TABLE ? "features" : block);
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
  const lines = [...template.content.split(/\r?\n/), ...(template.otherTypes ?? "").split(/\r?\n/), ...samples];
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

/**
 * How many texts are left to write. One missing fact can leave a section empty in several documents, so it
 * counts once. A field or a question that is still open has a number of its own, so what waits for it does not count.
 */
export function countUnfinished({ documents, questions, openQuestions, contextGaps }: ProjectAudit): number {
  const open = new Set(questions.filter((question) => !question.answered).map((question) => question.id));
  const asked = new Set([...contextGaps, ...QUESTIONS.flatMap(({ id, field }) => (field && open.has(id) ? [contextTitle(field)] : []))]);
  const parts = new Set<string>();
  for (const { file, required, sections } of documents) {
    for (const { title, status, contextHeading, fromQuestions } of required ? sections : []) {
      if (status === "done" || (contextHeading ? asked.has(contextHeading) : fromQuestions && openQuestions)) continue;
      parts.add(contextHeading ?? `${file}\n${title}`);
    }
  }
  return parts.size;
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
  for (const { template, file } of listDocuments(registry.templatesFor(spec.name), files)) {
    const required = spec.documents.includes(template.name);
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
  const questionsText = files.get(questionsFile) ?? "";
  const questions = parseQuestions(questionsText, context);
  const openQuestions = questions.filter((question) => !question.answered).length;

  const undecided = context ? [...extraGaps, ...contextGaps(context)] : [];
  const claimed = documents.flatMap(({ template, file }) => (file ? [{ template, file }] : []));
  const drift = findDrift(claimed.map((doc) => doc.file), files, context, collectAnswers(questionsText));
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

import type { Registry, TemplateSpec } from "./pack.js";
import { findBlocks, neutralize } from "./blocks.js";
import { contextGaps, type ProjectContext } from "./context.js";
import { headingKey, isDividerRow, linesToText, parseHeading, parseOutline, splitRow, stripComments, type Line, type Section } from "./markdown.js";
import { hasPlaceholder, isUnknown, plainLine, withoutPlaceholders } from "./placeholder.js";
import { parseQuestions, type Question } from "./questions.js";
import { comesFromQuestions } from "./template.js";
import { squash, words } from "./text.js";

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
}

const POINTS: Record<SectionStatus, number> = { done: 1, partial: 0.5, empty: 0, missing: 0 };
const IGNORED_SECTIONS = new Set(["source context"]);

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

  const present = new Set(sections.map((section) => headingKey(section.title)));
  const audits: SectionAudit[] = sections.map((section) => {
    const status = isOld && samplesOnly.has(section) ? "empty" : auditSection(section, known);
    const blocks = status === "empty" ? findBlocks(linesToText(section.lines)) : [];
    const fromContext = blocks.some(({ name }) => !comesFromQuestions(name));
    // An empty block belongs to a question that was settled somewhere else, so no answer will fill it.
    const fromQuestions = blocks.some(({ name, body }) => comesFromQuestions(name) && body !== "" && isUnknown(body));
    return { title: section.title, status, fromContext, fromQuestions, fromType: false };
  });
  for (const group of template.required) {
    if (!group.some((title) => present.has(headingKey(title)))) audits.push({ title: group[0]!, status: "missing", fromContext: false, fromQuestions: false, fromType: template.added?.includes(group[0]!) ?? false });
  }
  // Another type asked for these sections, and nobody wrote anything into them.
  const needed = new Set(template.required.flat().map(headingKey));
  const unused = new Set(parseOutline(template.otherTypes ?? "").sections.map(({ title }) => headingKey(title)).filter((key) => !needed.has(key)));
  return audits.filter(({ title, status }) => status !== "empty" || !unused.has(headingKey(title)));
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

  lines.forEach((line, index) => {
    const cells = line.code ? null : splitRow(line.text);
    if (isStructure(lines, index)) {
      if (cells && !isDividerRow(line.text)) statusColumn = cells.findIndex((cell) => headingKey(cell) === "status");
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
    if (!known.lines.has(key)) own.push(ownText(text));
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
}

/** The only place where readiness is decided. check, score, doctor and handoff all use it. */
export function auditProject({ registry, type, files, questionsFile, context, extraGaps = [] }: AuditInput): ProjectAudit {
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
      untouched: sections.every((section) => section.status === "empty") && !hasOwnIntro(content, template, registry.boilerplate)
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
  const questions = parseQuestions(files.get(questionsFile) ?? "");
  const openQuestions = questions.filter((question) => !question.answered).length;

  const gaps = context ? [...extraGaps, ...contextGaps(context)] : [];
  return {
    type: spec.name,
    label: spec.label,
    score,
    ready: score >= READY_SCORE && !missing.length && !openQuestions && !gaps.length,
    documents,
    missing,
    categories,
    questions,
    openQuestions,
    contextGaps: gaps
  };
}

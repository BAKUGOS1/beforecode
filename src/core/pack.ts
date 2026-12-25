import { BeforeCodeError } from "../errors.js";
import { closest } from "./text.js";
import { headingKey, linesToText, parseOutline } from "./markdown.js";
import { QUESTIONS, type TypeQuestion } from "./questions.js";
import { TABLE } from "./requirements.js";
import { BLOCK_FIELDS } from "./template.js";

export const PACK_SCHEMA = 1;

export interface TemplateSpec {
  name: string;
  file: string;
  title: string;
  category: string;
  /** Other file names that count as this document, such as "erd.md" for the database schema. */
  aliases: string[];
  /** Sections the document must have. Each entry lists the accepted headings. */
  required: string[][];
  /** A project can have many of these, such as one record for each decision. */
  repeatable: boolean;
  content: string;
  /** The sections in the content that come from the project type. */
  added?: string[];
  /** What other project types add to this template. After a change of type it can still be in a document. */
  otherTypes?: string;
  pack: string;
}

/** Sections that a project type adds to the end of a template. All of them are required. */
export interface AddedSections {
  template: string;
  file: string;
  content: string;
}

export interface TypeSpec {
  name: string;
  label: string;
  bestFor: string;
  documents: string[];
  keywords: string[];
  sections: AddedSections[];
  /** Questions of this type, and the ones of BeforeCode that it asks in other words. */
  questions: TypeQuestion[];
  pack: string;
}

export interface Pack {
  name: string;
  description: string;
  templates: TemplateSpec[];
  types: TypeSpec[];
  /**
   * Text of older templates that must not count as the person's own words. A single line is
   * always ignored. A list is ignored only when a section contains exactly those lines in a
   * document that was made from an old template.
   */
  boilerplate: (string | string[])[];
}

/** A pack before its Markdown files are read. */
export type PackManifest = Omit<Pack, "templates" | "types"> & {
  templates: Omit<TemplateSpec, "content">[];
  types: (Omit<TypeSpec, "sections"> & { sections: Omit<AddedSections, "content">[] })[];
};

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;
/** Names that Windows keeps for devices, with any ending. */
const DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/** True when a file or folder name works on every system, so a plan can move between them. */
export function isPortableName(name: string): boolean {
  return !DEVICE.test(name) && !/[<>:"\\/|?*\0-\x1f]|[. ]$/.test(name);
}

export const TEMPLATE_VARIABLES = ["projectName", "projectType"];
export const TEMPLATE_BLOCKS = [...BLOCK_FIELDS.keys(), TABLE, ...QUESTIONS.map(({ id }) => `answer-${id}`)];

/** Checks pack.json by hand, so a pack author gets one clear list of mistakes. */
export function parseManifest(input: unknown, source: string): PackManifest {
  const problems: string[] = [];
  const root = isRecord(input) ? input : {};
  if (!isRecord(input)) problems.push("the file must contain a JSON object");

  if (typeof root.schema === "number" && root.schema > PACK_SCHEMA) {
    throw new BeforeCodeError("PACK_TOO_NEW", `${source} uses pack schema ${root.schema}, which this version cannot read.`, "Update BeforeCode and try again.");
  }
  if (isRecord(input) && root.schema !== PACK_SCHEMA) problems.push(`"schema" must be ${PACK_SCHEMA}`);

  const text = (value: unknown, path: string, fallback?: string): string => {
    if (value === undefined && fallback !== undefined) return fallback;
    if (typeof value === "string" && value.trim() && !/[\r\n]/.test(value)) return value.trim();
    problems.push(`"${path}" must be one line of text`);
    return "";
  };
  const list = (value: unknown, path: string): string[] => {
    if (value === undefined) return [];
    if (Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim())) return value as string[];
    problems.push(`"${path}" must be a list of text values`);
    return [];
  };
  const entries = (value: unknown, path: string): [string, Record<string, unknown>][] => {
    if (value === undefined) return [];
    if (!isRecord(value)) {
      problems.push(`"${path}" must be an object`);
      return [];
    }
    return Object.entries(value).flatMap(([name, spec]) => {
      if (!NAME.test(name)) problems.push(`"${path}.${name}": names use small letters, digits and hyphens`);
      else if (!isRecord(spec)) problems.push(`"${path}.${name}" must be an object`);
      else return [[name, spec] as [string, Record<string, unknown>]];
      return [];
    });
  };

  const checkFile = (file: string, path: string): void => {
    if (!FILE.test(file)) problems.push(`"${path}": "${file}" must be a plain .md file name`);
    else if (!isPortableName(file)) problems.push(`"${path}": "${file}" is a name that Windows keeps for itself`);
  };

  const name = text(root.name, "name");
  const files = new Map<string, string>();
  const templates = entries(root.templates, "templates").map(([key, spec]) => {
    const path = `templates.${key}`;
    const file = text(spec.file, `${path}.file`, `${key}.md`);
    const aliases = list(spec.aliases, `${path}.aliases`);
    for (const candidate of [file, ...aliases]) {
      if (candidate) checkFile(candidate, path);
      const owner = files.get(candidate.toLowerCase());
      if (owner && owner !== key) problems.push(`"${path}": "${candidate}" is already used by "${owner}"`);
      files.set(candidate.toLowerCase(), key);
    }
    const required = Array.isArray(spec.required)
      ? spec.required.map((item, index) => (typeof item === "string" ? [item] : list(item, `${path}.required[${index}]`)))
      : (spec.required === undefined ? [] : list(spec.required, `${path}.required`).map((item) => [item]));
    if (spec.repeatable !== undefined && typeof spec.repeatable !== "boolean") problems.push(`"${path}.repeatable" must be true or false`);
    return {
      name: key,
      file,
      title: text(spec.title, `${path}.title`, key),
      category: text(spec.category, `${path}.category`, "other"),
      aliases,
      required: required.filter((group) => group.length > 0),
      repeatable: spec.repeatable === true,
      pack: name
    };
  });
  const addedSections = (value: unknown, path: string): { template: string; file: string }[] => {
    if (value === undefined) return [];
    if (!isRecord(value) || !Object.values(value).every((file) => typeof file === "string")) {
      problems.push(`"${path}" must be an object with a .md file for each template`);
      return [];
    }
    return Object.entries(value as Record<string, string>).map(([template, file]) => {
      checkFile(file, path);
      return { template, file };
    });
  };
  // One id is one question, or an answer could reach the wrong document.
  const ids = new Set<string>();
  const addedQuestions = (value: unknown, path: string): TypeQuestion[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) problems.push(`"${path}" must be a list`);
    return (Array.isArray(value) ? value : []).map((item, index) => {
      const spec = isRecord(item) ? item : {};
      const at = `${path}[${index}]`;
      const id = text(spec.id, `${at}.id`);
      if (id && !NAME.test(id)) problems.push(`"${at}.id" uses small letters, digits and hyphens`);
      // With the id of our own question, a type asks it in other words. Each type may do that once.
      const own = QUESTIONS.find((question) => question.id === id);
      const key = own ? `${path}.${id}` : id;
      if (ids.has(key)) problems.push(`"${at}": the question id "${id}" is used twice`);
      if (id) ids.add(key);
      return { id, group: text(spec.group, `${at}.group`, own?.group), text: text(spec.text, `${at}.text`) };
    });
  };
  const types = entries(root.types, "types").map(([key, spec]) => {
    const documents = [...new Set(list(spec.documents, `types.${key}.documents`))];
    if (!documents.length) problems.push(`"types.${key}.documents" must name at least one template`);
    return {
      name: key,
      label: text(spec.label, `types.${key}.label`, key),
      bestFor: text(spec.bestFor, `types.${key}.bestFor`, ""),
      documents,
      keywords: list(spec.keywords, `types.${key}.keywords`),
      sections: addedSections(spec.sections, `types.${key}.sections`),
      questions: addedQuestions(spec.questions, `types.${key}.questions`),
      pack: name
    };
  });
  const boilerplate = Array.isArray(root.boilerplate)
    ? root.boilerplate.map((item, index) => (typeof item === "string" ? item : list(item, `boilerplate[${index}]`)))
    : list(root.boilerplate, "boilerplate");
  if (isRecord(input) && !templates.length && !types.length) problems.push("a pack needs at least one template or project type");

  if (problems.length) {
    throw new BeforeCodeError("PACK_INVALID", `${source} is not a valid pack:\n${[...new Set(problems)].map((item) => `  - ${item}`).join("\n")}`);
  }
  return {
    name,
    description: text(root.description, "description", ""),
    templates,
    types,
    boilerplate
  };
}

function headingKeys(markdown: string): Set<string> {
  return new Set(parseOutline(markdown).sections.map((section) => headingKey(section.title)));
}

/** Mistakes inside the Markdown files of a pack. `known` holds templates of other packs that its types add sections to. */
export function lintTemplates(pack: Pack, known: ReadonlyMap<string, TemplateSpec> = new Map()): string[] {
  const problems: string[] = [];
  const blocks = [...TEMPLATE_BLOCKS, ...pack.types.flatMap((type) => type.questions.map(({ id }) => `answer-${id}`))];
  const lintPlaceholders = ({ file, content }: { file: string; content: string }): void => {
    for (const match of content.matchAll(/\{\{\s*(block:)?([^{}]*?)\s*\}\}/g)) {
      const names = match[1] ? blocks : TEMPLATE_VARIABLES;
      if (!names.includes(match[2]!)) problems.push(`${file}: unknown placeholder ${match[0]}`);
    }
    for (const line of content.split("\n")) {
      if (/\{\{\s*block:/.test(line) && !/^\s*\{\{\s*block:[a-z0-9-]+\s*\}\}\s*$/.test(line)) {
        problems.push(`${file}: a block placeholder must be alone on its line`);
      }
    }
  };
  for (const template of pack.templates) {
    const headings = headingKeys(template.content);
    for (const group of template.required) {
      if (!group.some((title) => headings.has(headingKey(title)))) {
        problems.push(`${template.file}: required section "${group[0]}" is not in the template`);
      }
    }
    lintPlaceholders(template);
  }
  for (const type of pack.types) {
    for (const added of type.sections) {
      lintPlaceholders(added);
      const { preamble, sections } = parseOutline(added.content);
      if (!sections.length || linesToText(preamble) || sections.some((section) => section.level !== 2)) {
        problems.push(`${added.file}: write only sections that start with "## "`);
      }
      if (!type.documents.includes(added.template)) problems.push(`${added.file}: type "${type.name}" does not use the template "${added.template}"`);
      const template = pack.templates.find((item) => item.name === added.template) ?? known.get(added.template);
      const taken = headingKeys(template?.content ?? "");
      for (const { title } of sections) {
        if (taken.has(headingKey(title))) problems.push(`${added.file}: "${title}" is already in ${template!.file}`);
      }
    }
  }
  return [...new Set(problems)];
}

/** All templates and project types that are available. A later pack replaces an earlier entry. */
export class Registry {
  readonly packs: Pack[];
  readonly templates = new Map<string, TemplateSpec>();
  readonly types = new Map<string, TypeSpec>();
  readonly boilerplate: (string | string[])[];

  constructor(packs: Pack[]) {
    this.packs = packs;
    this.boilerplate = packs.flatMap((pack) => pack.boilerplate);
    for (const pack of packs) {
      for (const template of pack.templates) this.templates.set(template.name, template);
      for (const type of pack.types) this.types.set(type.name, type);
    }
    for (const type of this.types.values()) {
      const missing = [...type.documents, ...type.sections.map(({ template }) => template)].filter((name) => !this.templates.has(name));
      if (missing.length) {
        throw new BeforeCodeError("PACK_INVALID", `Project type "${type.name}" in pack "${type.pack}" uses unknown templates: ${missing.join(", ")}.`);
      }
    }
  }

  /** Accepts the name or the label in any spelling: "ecommerce", "E-commerce" or "SaaS product". */
  findType(name: string): TypeSpec | undefined {
    const key = (text: string) => text.toLowerCase().replace(/[\s-]+/g, "");
    const types = [...this.types.values()];
    return this.types.get(name) ?? types.find((type) => key(type.name) === key(name)) ?? types.find((type) => key(type.label) === key(name));
  }

  type(name: string): TypeSpec {
    const type = this.findType(name);
    if (type) return type;
    throw unknownName("project type", name, this.types.keys(), "Run beforecode list types to see them all.");
  }

  template(name: string): TemplateSpec {
    const template = this.templates.get(name);
    if (template) return template;
    throw unknownName("template", name, this.templates.keys(), "Run beforecode list templates to see them all.");
  }

  /** A template as a project type sees it. This is the only place that knows about the sections a type adds. */
  templateFor(type: string, name: string): TemplateSpec {
    const template = this.template(name);
    const own = this.type(type).sections.find((item) => item.template === name);
    const others = [...this.types.values()].flatMap((item) => item.sections).filter((item) => item.template === name && item !== own);
    const added = parseOutline(own?.content ?? "").sections.map(({ title }) => title);
    return {
      ...template,
      content: own ? `${template.content.trimEnd()}\n\n${own.content.trim()}\n` : template.content,
      required: [...template.required, ...added.map((title) => [title])],
      added,
      otherTypes: others.map(({ content }) => content.trim()).join("\n\n")
    };
  }

  /** Every template, also the ones the type does not need. */
  templatesFor(type: string): TemplateSpec[] {
    return [...this.templates.keys()].map((name) => this.templateFor(type, name));
  }
}

function unknownName(kind: string, name: string, known: Iterable<string>, fallback: string): BeforeCodeError {
  const guess = closest(name, known);
  return new BeforeCodeError("UNKNOWN_NAME", `Unknown ${kind}: ${name}`, guess ? `Did you mean "${guess}"?` : fallback);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

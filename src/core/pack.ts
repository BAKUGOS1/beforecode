import { BeforeCodeError } from "../errors.js";
import { closest } from "./text.js";
import { headingKey, parseOutline } from "./markdown.js";
import { QUESTIONS } from "./questions.js";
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
  content: string;
  pack: string;
}

export interface TypeSpec {
  name: string;
  label: string;
  bestFor: string;
  documents: string[];
  keywords: string[];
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
export type PackManifest = Omit<Pack, "templates"> & { templates: Omit<TemplateSpec, "content">[] };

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

  const name = text(root.name, "name");
  const files = new Map<string, string>();
  const templates = entries(root.templates, "templates").map(([key, spec]) => {
    const path = `templates.${key}`;
    const file = text(spec.file, `${path}.file`, `${key}.md`);
    const aliases = list(spec.aliases, `${path}.aliases`);
    for (const candidate of [file, ...aliases]) {
      if (candidate && !FILE.test(candidate)) problems.push(`"${path}": "${candidate}" must be a plain .md file name`);
      else if (candidate && !isPortableName(candidate)) problems.push(`"${path}": "${candidate}" is a name that Windows keeps for itself`);
      const owner = files.get(candidate.toLowerCase());
      if (owner && owner !== key) problems.push(`"${path}": "${candidate}" is already used by "${owner}"`);
      files.set(candidate.toLowerCase(), key);
    }
    const required = Array.isArray(spec.required)
      ? spec.required.map((item, index) => (typeof item === "string" ? [item] : list(item, `${path}.required[${index}]`)))
      : (spec.required === undefined ? [] : list(spec.required, `${path}.required`).map((item) => [item]));
    return {
      name: key,
      file,
      title: text(spec.title, `${path}.title`, key),
      category: text(spec.category, `${path}.category`, "other"),
      aliases,
      required: required.filter((group) => group.length > 0),
      pack: name
    };
  });
  const types = entries(root.types, "types").map(([key, spec]) => {
    const documents = [...new Set(list(spec.documents, `types.${key}.documents`))];
    if (!documents.length) problems.push(`"types.${key}.documents" must name at least one template`);
    return {
      name: key,
      label: text(spec.label, `types.${key}.label`, key),
      bestFor: text(spec.bestFor, `types.${key}.bestFor`, ""),
      documents,
      keywords: list(spec.keywords, `types.${key}.keywords`),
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

/** Mistakes inside the Markdown files of a pack. */
export function lintTemplates(pack: Pack): string[] {
  const problems: string[] = [];
  for (const template of pack.templates) {
    const headings = new Set(parseOutline(template.content).sections.map((section) => headingKey(section.title)));
    for (const group of template.required) {
      if (!group.some((title) => headings.has(headingKey(title)))) {
        problems.push(`${template.file}: required section "${group[0]}" is not in the template`);
      }
    }
    for (const match of template.content.matchAll(/\{\{\s*(block:)?([^{}]*?)\s*\}\}/g)) {
      const known = match[1] ? TEMPLATE_BLOCKS : TEMPLATE_VARIABLES;
      if (!known.includes(match[2]!)) problems.push(`${template.file}: unknown placeholder ${match[0]}`);
    }
    for (const line of template.content.split("\n")) {
      if (/\{\{\s*block:/.test(line) && !/^\s*\{\{\s*block:[a-z0-9-]+\s*\}\}\s*$/.test(line)) {
        problems.push(`${template.file}: a block placeholder must be alone on its line`);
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
      const missing = type.documents.filter((name) => !this.templates.has(name));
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
}

function unknownName(kind: string, name: string, known: Iterable<string>, fallback: string): BeforeCodeError {
  const guess = closest(name, known);
  return new BeforeCodeError("UNKNOWN_NAME", `Unknown ${kind}: ${name}`, guess ? `Did you mean "${guess}"?` : fallback);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

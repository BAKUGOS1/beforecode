import {
  closeFence,
  demoteHeadings,
  headingKey,
  linesToText,
  parseOutline,
  stripComments,
  type Section
} from "./markdown.js";
import { neutralize } from "./blocks.js";
import { squash } from "./text.js";

export const UNKNOWN = "TBD";
export const DEFAULT_NAME = "Untitled Project";
export const CONTEXT_FILE = "00-project-context.md";

/** What the person told us. Empty strings and lists mean "not known yet". */
export interface ProjectContext {
  projectName: string;
  projectType: string;
  idea: string;
  problem: string;
  users: string[];
  features: string[];
  outOfScope: string[];
  tech: string[];
  aiMode: string;
  deadline: string;
}

type TextField = "projectName" | "projectType" | "idea" | "problem" | "aiMode" | "deadline";
type ListField = "users" | "features" | "outOfScope" | "tech";

interface Field {
  key: TextField | ListField;
  title: string;
  list: boolean;
  aliases: string[];
}

const FIELDS: Field[] = [
  { key: "projectName", title: "Project Name", list: false, aliases: ["name"] },
  { key: "idea", title: "Raw Idea", list: false, aliases: ["idea", "overview", "summary", "description", "one line summary"] },
  { key: "problem", title: "Problem", list: false, aliases: ["problem statement", "the problem"] },
  { key: "users", title: "Target Users", list: true, aliases: ["users", "audience", "who is it for", "users and personas"] },
  { key: "projectType", title: "Project Type", list: false, aliases: ["type"] },
  { key: "features", title: "MVP Features", list: true, aliases: ["features", "mvp", "mvp scope", "core features", "must have features"] },
  { key: "outOfScope", title: "Out of Scope for v1", list: true, aliases: ["out of scope", "non goals", "not included"] },
  { key: "tech", title: "Tech Preferences", list: true, aliases: ["tech stack", "tech", "stack", "technology"] },
  { key: "aiMode", title: "AI Build Mode", list: false, aliases: ["ai mode"] },
  { key: "deadline", title: "Deadline or Launch Target", list: false, aliases: ["deadline", "timeline", "launch target", "launch date"] }
];

export function emptyContext(): ProjectContext {
  return {
    projectName: "",
    projectType: "",
    idea: "",
    problem: "",
    users: [],
    features: [],
    outOfScope: [],
    tech: [],
    aiMode: "",
    deadline: ""
  };
}

export function isUnknown(value: string): boolean {
  return /^(?:tbd|to be decided|unknown|\?+)?[.\s]*$/i.test(value.trim());
}

/** Reads "a, b", one item per line, or a Markdown list. Commas inside list items are kept. */
export function parseList(value: string): string[] {
  const lines = value.split("\n");
  const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
  const items: string[] = [];
  if (lines.some((line) => bullet.test(line))) {
    for (const line of lines) {
      const match = bullet.exec(line);
      if (match) items.push(match[1]!);
      else if (line.trim() && items.length && /^\s/.test(line)) items[items.length - 1] += ` ${line}`;
      else if (line.trim()) items.push(line);
    }
  } else {
    items.push(...value.split(/[\n,]/));
  }
  return [...new Set(items.map(squash).filter((item) => !isUnknown(item)))];
}

function sectionField(section: Section): Field | undefined {
  const key = headingKey(section.title);
  return FIELDS.find((field) => headingKey(field.title) === key || field.aliases.includes(key));
}

function assign(context: ProjectContext, field: Field, text: string): void {
  if (field.list) {
    context[field.key as ListField] = parseList(text);
  } else if (!isUnknown(text)) {
    context[field.key as TextField] = field.key === "idea" || field.key === "problem" ? text : squash(text);
  }
}

function visibleText(section: Section): string {
  return linesToText(stripComments(section.lines));
}

/** Reads docs/00-project-context.md. Sections a person added are ignored, never an error. */
export function parseContextDocument(markdown: string): ProjectContext {
  const context = emptyContext();
  const seen = new Set<string>();
  for (const section of parseOutline(markdown).sections) {
    const field = sectionField(section);
    if (!field || seen.has(field.key)) continue;
    seen.add(field.key);
    assign(context, field, restore(visibleText(section)));
  }
  return context;
}

/**
 * Reads a free-form idea file. Known headings fill the matching field.
 * Everything else stays in the idea, so nothing the person wrote is lost.
 */
export function parseIdeaDocument(markdown: string): ProjectContext {
  const outline = parseOutline(markdown);
  const context = emptyContext();
  const seen = new Set<string>();
  const rest: string[] = [];
  const preamble = linesToText(stripComments(outline.preamble));
  if (preamble) rest.push(preamble);

  for (const section of outline.sections) {
    const field = sectionField(section);
    const text = visibleText(section);
    if (field?.key === "idea") {
      if (!isUnknown(text)) rest.push(text);
    } else if (field && !seen.has(field.key)) {
      seen.add(field.key);
      assign(context, field, text);
    } else if (text) {
      rest.push(`## ${section.title}\n\n${text}`);
    }
  }

  context.idea = rest.join("\n\n").trim();
  if (outline.title) {
    const generic = /^(?:my |the |an? )?(?:project |app |product )?(?:idea|context|brief|notes?|plan)s?$/i;
    if (!context.projectName && outline.title.length <= 80 && !generic.test(outline.title)) {
      context.projectName = outline.title;
    }
    if (!context.idea) context.idea = outline.title;
  }
  return context;
}

/** Values in `override` win; empty ones leave the base as it is. */
export function mergeContext(base: ProjectContext, override: Partial<ProjectContext>): ProjectContext {
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined || value.length === 0) continue;
    Object.assign(merged, { [key]: value });
  }
  return merged;
}

export function formatText(value: string): string {
  return isUnknown(value) ? UNKNOWN : neutralize(demoteHeadings(closeFence(value), 3));
}

export function formatList(items: string[]): string {
  return items.length ? items.map((item) => `- ${neutralize(squash(item))}`).join("\n") : `- ${UNKNOWN}`;
}

function restore(text: string): string {
  return text.replaceAll("&lt;!--", "<!--").replaceAll("--&gt;", "-->");
}

export function renderContextDocument(context: ProjectContext): string {
  const parts = [
    "# Project Context",
    "This file is the source of truth. Edit it, then run `npx beforecode sync` to update the other documents."
  ];
  for (const field of FIELDS) {
    const value = context[field.key];
    parts.push(`## ${field.title}`, Array.isArray(value) ? formatList(value) : formatText(value));
  }
  parts.push(
    "## BeforeCode Rule",
    "Do not invent product details. If something is not decided, leave it as TBD or add it to the open questions."
  );
  return `${parts.join("\n\n")}\n`;
}

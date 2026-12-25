import type { ProjectContext } from "./context.js";
import { headingKey } from "./markdown.js";

/** What the headings and labels a person writes mean for the project context. */

export type ListField = "users" | "features" | "outOfScope" | "tech";
export type TextField = Exclude<keyof ProjectContext, ListField>;

export interface Field {
  key: TextField | ListField;
  title: string;
  list: boolean;
  /** Other names people use. Earlier ones win when a file has several of them. */
  aliases: string[];
}

export const FIELDS: Field[] = [
  { key: "projectName", title: "Project Name", list: false, aliases: ["name", "app name", "product name"] },
  {
    key: "idea", title: "Raw Idea", list: false,
    aliases: ["idea", "overview", "summary", "description", "one line summary", "what are you building", "what are we building", "kya banana hai", "क्या बनाना है"]
  },
  {
    key: "problem", title: "Problem", list: false,
    aliases: ["problem statement", "pain points", "what problem does it solve", "what problem does this solve", "dikkat", "dikkat kya hai", "samasya", "समस्या", "दिक्कत"]
  },
  {
    key: "users", title: "Target Users", list: true,
    aliases: ["users", "audience", "target audience", "who is it for", "who is this for", "users and personas", "personas", "user personas", "customers", "target customers", "kiske liye", "kiske liye hai", "किसके लिए", "किसके लिए है", "उपयोगकर्ता"]
  },
  { key: "projectType", title: "Project Type", list: false, aliases: ["type"] },
  {
    // The names that say "first version" come first, so a wider list cannot replace them.
    key: "features", title: "MVP Features", list: true,
    aliases: ["mvp scope", "must have features", "must have", "mvp", "core features", "features", "feature list", "functional requirements", "requirements", "zaroori features", "फीचर्स"]
  },
  { key: "outOfScope", title: "Out of Scope for v1", list: true, aliases: ["out of scope", "non goals", "not included", "abhi nahi banana", "अभी नहीं बनाना"] },
  { key: "tech", title: "Tech Preferences", list: true, aliases: ["tech stack", "tech", "stack", "technology", "technologies"] },
  { key: "aiMode", title: "AI Build Mode", list: false, aliases: ["ai mode", "will an ai coding agent build this"] },
  { key: "deadline", title: "Deadline or Launch Target", list: false, aliases: ["deadline", "timeline", "launch target", "launch date", "kab tak", "कब तक"] }
];

/** "Key Features (v1)" and "The main feature" are the same name. */
function looseKey(title: string): string {
  return headingKey(title)
    .split(" ")
    .filter((word) => !/^(?:the|our|key|main|core|primary|for|v1)$/.test(word))
    .map((word) => word.replace(/(?<=...)s$/, ""))
    .join(" ")
    // The dot in फ़ीचर्स is often left out.
    .normalize("NFD")
    .replaceAll("\u093c", "");
}

export interface FieldMatch {
  field: Field;
  /** 0 is the official heading. A higher number is a less exact name. */
  rank: number;
}

const EXACT = new Map<string, FieldMatch>();
const LOOSE = new Map<string, FieldMatch>();
for (const field of FIELDS) {
  [field.title, ...field.aliases].forEach((name, rank) => {
    EXACT.set(headingKey(name), { field, rank });
    if (!LOOSE.has(looseKey(name))) LOOSE.set(looseKey(name), { field, rank: rank + 50 });
  });
}

const FIRST_VERSION = "(?:v1|mvp|version 1|(?:first|this) (?:version|release))";
const NOT_FIRST = `not (?:(?:included|planned) )?(?:in|for|part of) (?:the )?${FIRST_VERSION}|out of scope|won t(?: have)?|abhi nahin?|${FIRST_VERSION} (?:me|mein) nahin?|अभी नहीं`;
const LATER = `later|future|someday|backlog|stretch goals?|nice to haves?|good to haves?|could(?: have)?|not (?:now|yet)|next (?:version|release|phase)|after (?:the )?(?:launch|v1|mvp)|post (?:launch|mvp)|(?:phase|v|version|release|milestone) ?[2-9]|baad (?:me|mein)|बाद में|${NOT_FIRST}`;
/** Words that add nothing to "later", as in "Ideas for later". */
const AROUND = "and|or|for|in|the|maybe|possible|planned|other|if|time|permits|features?|ideas?|items?|things|scope|versions|releases|improvements?|enhancements?|additions|plans?";

const ONLY_LATER = new RegExp(`^(?:(?:${AROUND}) )*(?:${LATER})(?: (?:${AROUND}|${LATER}))*$`);
const SAYS_NOT_FIRST = new RegExp(`(?:^| )(?:${NOT_FIRST})(?= |$)`);
const SECOND_PHASE = /^(?:phase|v|version|release|milestone) ?[2-9](?= |$)/;

export interface Postponed {
  /** The heading says nothing else, so it is not the name of a feature. */
  only: boolean;
  /** It says "not in v1", which is a decision. "Later" alone is not. */
  excluded: boolean;
}

/**
 * Tells whether a heading postpones what is below it: "Later", "Phase 2: Payments", "Reports (later)".
 * "Future value calculator" is a feature and gives null.
 */
export function postponed(title: string): Postponed | null {
  const key = headingKey(title);
  const only = ONLY_LATER.test(key);
  const partly = SECOND_PHASE.test(key) || title.split(/[:;,()]|\s[-–—]\s/).some((part) => ONLY_LATER.test(headingKey(part)));
  return only || partly ? { only, excluded: only && SAYS_NOT_FIRST.test(key) } : null;
}

/** The field a heading or label stands for. */
export function findField(title: string): FieldMatch | undefined {
  const match = EXACT.get(headingKey(title)) ?? LOOSE.get(looseKey(title));
  if (match || !postponed(title)?.excluded) return match;
  return { field: FIELDS.find((field) => field.key === "outOfScope")!, rank: 99 };
}

/** "Must have" inside the list of features only repeats what the list already says. */
export function meansFirstVersion(title: string): boolean {
  return /^(?:must|now|phase 1|v1|version 1)$/.test(headingKey(title)) || findField(title)?.field.key === "features";
}

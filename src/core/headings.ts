import type { ProjectContext } from "./context.js";
import { headingKey } from "./markdown.js";

/** What the headings and labels a person writes mean for the project context. */

export type ListField = "users" | "goals" | "features" | "outOfScope" | "tech" | "commands";
export type TextField = Exclude<keyof ProjectContext, ListField>;

export interface Field {
  key: TextField | ListField;
  title: string;
  list: boolean;
  /** Other names people use. Earlier ones win when a file has several of them. */
  aliases: string[];
  /** Help that stands above the value in the context file. */
  hint?: string;
}

export const FIELDS: Field[] = [
  { key: "projectName", title: "Project Name", list: false, aliases: ["name", "app name", "product name"] },
  {
    key: "idea", title: "Raw Idea", list: false,
    aliases: ["idea", "overview", "summary", "description", "one line summary", "what are you building", "what are we building", "kya banana hai", "क्या बनाना है"]
  },
  {
    key: "problem", title: "Problem", list: false,
    aliases: ["problem statement", "pain points", "what problem does it solve", "what problem does this solve", "dikkat", "dikkat kya hai", "problem kya hai", "kya problem hai", "samasya", "समस्या", "दिक्कत"]
  },
  {
    key: "users", title: "Target Users", list: true,
    aliases: ["users", "audience", "target audience", "who is it for", "who is this for", "users and personas", "personas", "user personas", "customers", "target customers", "kiske liye", "kiske liye hai", "kaun use karega", "kaun use karenge", "kon use karega", "किसके लिए", "किसके लिए है", "उपयोगकर्ता"]
  },
  { key: "projectType", title: "Project Type", list: false, aliases: ["type"] },
  { key: "goals", title: "Goals", list: true, aliases: ["project goals", "business goals", "objectives", "goals and objectives", "lakshya", "लक्ष्य"] },
  {
    // The names that say "first version" come first, so a wider list cannot replace them.
    key: "features", title: "MVP Features", list: true,
    aliases: ["mvp scope", "must have features", "must have", "mvp", "core features", "features", "feature list", "functional requirements", "requirements", "zaroori features", "फीचर्स"]
  },
  { key: "outOfScope", title: "Out of Scope for v1", list: true, aliases: ["out of scope", "non goals", "not included"] },
  { key: "tech", title: "Tech Preferences", list: true, aliases: ["tech stack", "tech", "stack", "technology", "technologies"] },
  { key: "aiMode", title: "AI Build Mode", list: false, aliases: ["ai mode", "will an ai coding agent build this"] },
  { key: "deadline", title: "Deadline or Launch Target", list: false, aliases: ["deadline", "timeline", "launch target", "launch date", "kab tak", "कब तक"] },
  {
    key: "commands", title: "Commands", list: true, aliases: ["how to run", "setup commands", "setup", "tests"],
    hint: "How to install, run and test the project, such as npm test. AI agents run these to check their work. Optional."
  }
];

/** The headings of an idea file that answer an open question, by the id of that question. */
const ANSWERS: { id: string; title: string; names: string[] }[] = [
  { id: "metric", title: "Success Metric", names: ["success metrics", "success metrics and kpis", "success criteria", "metrics", "kpis", "how we measure success"] },
  { id: "screens", title: "Screens", names: ["screens", "pages", "user flows", "screens and flows"] },
  { id: "data", title: "Data", names: ["data to store", "data model", "data requirements"] },
  { id: "integrations", title: "Integrations", names: ["integrations", "third party integrations", "third party services", "external services"] },
  { id: "limits", title: "Limits", names: ["limits", "constraints", "performance", "security", "reliability", "performance and security", "security and performance", "security and privacy", "non functional requirements"] }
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
  // "Names" and "Types" are lists of something else, so a short value needs its exact name.
  const allowsLoose = (field.list && field.key !== "commands") || field.key === "problem";
  [field.title, ...field.aliases].forEach((name, rank) => {
    EXACT.set(headingKey(name), { field, rank });
    if (allowsLoose && !LOOSE.has(looseKey(name))) LOOSE.set(looseKey(name), { field, rank: rank + 50 });
  });
}

const QUESTION_NAMES = new Map(ANSWERS.flatMap(({ id, title, names }) => names.map((name) => [looseKey(name), { id, title }] as const)));

function matchName(title: string): FieldMatch | undefined {
  return EXACT.get(headingKey(title)) ?? LOOSE.get(looseKey(title));
}

/*
 * The patterns below read a heading word by word. A word may appear in only one of them,
 * otherwise a long heading could be matched in too many ways and would take very long.
 */
const FIRST_VERSION = "(?:v1(?:p0)?|mvp|version 1|(?:first|this) (?:version|release))";
const NOT_FIRST = [
  `(?:excluded|exclusions|not (?:included|planned|needed|building|doing)|(?:do not|don t) (?:build|do|include)|(?:won ?t|will not)(?: (?:have|do|build|include))?)(?: this time| for now| (?:in|for|from) (?:the )?${FIRST_VERSION})?`,
  `(?:not (?:in|for|part of)|out of) (?:the )?(?:scope|${FIRST_VERSION})`,
  `${FIRST_VERSION} (?:me|mein) nahin?|abhi nahin?|(?:abhi |kya )?nahin? (?:chahiye|banana|karna)|अभी नहीं|(?:अभी |क्या )?नहीं (?:चाहिए|बनाना|करना)`
].join("|");
const NUMBERED = "(?:phase|v|version|release|milestone) ?";
/** 2 and up, or a small release after the first one. "1p1" is how postponed() writes 1.1. */
const NOT_ONE = "(?:1p[1-9]\\d*|(?:[2-9]|[1-9]\\d)(?:p(?:\\d+|x))?)";
const LATER = [
  "later(?: on)?|future|someday|roadmap|backlog|deferred|postponed|parked|stretch goals?|nice to haves?|good to haves?|could(?: have)?|not (?:now|yet)",
  "(?:next|second|third) (?:version|release|phase|milestone)|after (?:the )?(?:launch|v1|mvp)|post (?:launch|mvp)",
  `${NUMBERED}(?:${NOT_ONE}|two|three|four|ii|iii|iv)|baad (?:me|mein)|बाद में`,
  NOT_FIRST
].join("|");
/** Words that add nothing to "later", as in "Ideas for later". */
const AROUND = "and|or|for|in|to|the|maybe|possible|planned|other|if|time|permits|features?|ideas?|items?|things|scope|work|versions|releases|improvements?|enhancements?|additions|plans?";

const ONLY_LATER = new RegExp(`^(?:(?:${AROUND}) )*(?:${LATER})(?: (?:${AROUND}|${LATER}))*$`);
const SAYS_NOT_FIRST = new RegExp(`(?:^| )(?:${NOT_FIRST})(?= |$)`);
const SECOND_PHASE = new RegExp(`^${NUMBERED}${NOT_ONE}(?= |$)`);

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
  // Every name of "Out of Scope" also works inside the list of features.
  if (matchName(title)?.field.key === "outOfScope") return { only: true, excluded: true };
  // The dot in "v1.1" is part of the number, but the one in "Phase 1. 3 screens" is not.
  const name = title.replace(/(\b(?:v|version|phase|release|milestone) ?\d+)\.(?=[\dx])/gi, "$1p");
  const key = headingKey(name);
  const only = ONLY_LATER.test(key);
  const partly = SECOND_PHASE.test(key) || name.split(/[:;,()]|\s[-–—]\s/).some((part) => ONLY_LATER.test(headingKey(part)));
  return only || partly ? { only, excluded: only && SAYS_NOT_FIRST.test(key) } : null;
}

/** The field a heading or label stands for. */
export function findField(title: string): FieldMatch | undefined {
  const match = matchName(title);
  if (match || !postponed(title)?.excluded) return match;
  return { field: FIELDS.find((field) => field.key === "outOfScope")!, rank: 99 };
}

/** The open question that a heading of an idea file answers. */
export function findQuestion(title: string): { id: string; title: string } | undefined {
  return QUESTION_NAMES.get(looseKey(title));
}

/** True when "Title: ..." starts a part of its own: a field, or a scope such as "Nice to have". */
export function namesPart(title: string): boolean {
  const key = findField(title)?.field.key;
  // "Tests: ..." and "Setup: ..." describe the product more often than they hold a command.
  return (key !== undefined && key !== "commands") || postponed(title) !== null || /^should(?: have)?$/.test(headingKey(title));
}

/** "Must have" inside the list of features only repeats what the list already says. */
export function meansFirstVersion(title: string): boolean {
  return /^(?:must|now|phase 1|v1|version 1)$/.test(headingKey(title)) || findField(title)?.field.key === "features";
}

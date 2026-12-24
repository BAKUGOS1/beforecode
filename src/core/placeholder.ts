/** One definition of "not decided yet", shared by the context, the questions and the score. */

const LATER = "to be (?:decided|determined|defined|confirmed)";

const PLACEHOLDERS = [
  /\b(?:TBD|TBC|FIXME)\b/gi,
  // Only where a value starts, so "an email to be confirmed by the user" stays real text.
  new RegExp(`(?<=^(?:[-*+]\\s+|\\d+[.)]\\s+)?|[|:]\\s*)${LATER}\\b[^|]*`, "gi"),
  /\bTODO\b(?=\s*(?::|$|\|))/g,
  // "TODO write this" is a reminder. "TODO list with reminders" is a product.
  /(?<=^(?:[-*+]\s+|\d+[.)]\s+)?)TODO\b(?!\s+(?:apps?|items?|lists?|tasks?)\b).*$/g
];

function maskCode(line: string): string {
  return line.replace(/`[^`]*`/g, (code) => "x".repeat(code.length));
}

export function hasPlaceholder(line: string): boolean {
  const text = maskCode(line);
  return PLACEHOLDERS.some((pattern) => text.search(pattern) !== -1);
}

export function withoutPlaceholders(line: string): string {
  return PLACEHOLDERS.reduce((text, pattern) => text.replace(pattern, " "), line);
}

/** Nothing but a placeholder: "TBD", "To be decided.", "???" or an empty text. */
export function isUnknown(value: string): boolean {
  return new RegExp(`^(?:tbd|tbc|${LATER}|unknown|\\?+)?[.\\s]*$`, "i").test(value.trim());
}

/** False for "TBD" and also for "TBD, ask Ravi", which has text but no decision. */
export function isDecided(value: string): boolean {
  return !isUnknown(value) && !new RegExp(`^[^\\p{L}\\p{N}?]*(?:tbd|tbc|${LATER}|\\?+)(?![\\p{L}\\p{N}])`, "iu").test(value);
}

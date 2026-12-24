/** One definition of "not decided yet", shared by the context, the questions and the score. */

const ANYWHERE = /\b(?:TBD|TBC|FIXME)\b/i;

/**
 * True when a value starts by saying that it is still open. "To be confirmed by the host" and
 * "TODO list with reminders" are real product text, so those two need a closer look.
 */
function startsOpen(value: string): boolean {
  return (
    /^\W*(?:TBD|TBC|FIXME|to be (?:decided|determined|defined))(?![\p{L}\p{N}])/iu.test(value) ||
    /^\W*to be confirmed\s*(?:later|soon)?\W*$/i.test(value) ||
    /^\W*TODO(?![\p{L}\p{N}])(?!\s+(?:apps?|items?|lists?|tasks?)\b)/u.test(value) ||
    /^\s*\?+\s*$/.test(value)
  );
}

/** Removes list marks, checkboxes, quotes and emphasis, so "- [ ] **TBD**" reads like "- TBD". */
export function plainLine(line: string): string {
  return line
    .replace(/^[\s>]*/, "")
    .replace(/^[*+](?=\s)/, "-")
    .replace(/^(-|\d+[.)])\s+\[[ xX]\](?=\s)/, "$1")
    .replace(/[*~]+|(?<![\p{L}\p{N}_])_+|_+(?![\p{L}\p{N}_])/gu, "");
}

/** Cuts a line into its values: the cells of a table row, or the text after "- Label:". */
function mapValues(line: string, change: (value: string) => string): string {
  const text = plainLine(line);
  if (text.startsWith("|")) {
    return text.split(/(?<!\\)\|/).map((cell) => mapLabel(cell, change)).join("|");
  }
  const bullet = /^(?:-|\d+[.)])\s+/.exec(text)?.[0] ?? "";
  return bullet + mapLabel(text.slice(bullet.length), change);
}

function mapLabel(text: string, change: (value: string) => string): string {
  if (startsOpen(text)) return change(text);
  const label = /^[^:]{1,60}:(?=\s|$)/.exec(text)?.[0] ?? "";
  return label + change(text.slice(label.length));
}

function maskCode(line: string): string {
  return line.replace(/`[^`]*`/g, (code) => "x".repeat(code.length));
}

export function hasPlaceholder(line: string): boolean {
  const text = maskCode(line);
  let open = ANYWHERE.test(text);
  mapValues(text, (value) => {
    if (startsOpen(value)) open = true;
    return value;
  });
  return open;
}

export function withoutPlaceholders(line: string): string {
  return mapValues(line, (value) => (startsOpen(value) ? " " : value)).replace(new RegExp(ANYWHERE, "gi"), " ");
}

/** Nothing but a placeholder: "TBD", "To be decided.", "???" or an empty text. */
export function isUnknown(value: string): boolean {
  const text = plainLine(value).trim();
  return /^(?:tbd|tbc|to be (?:decided|determined|defined|confirmed)|unknown|fixme|\?+)?[.\s]*$/i.test(text) || /^TODO[.:\s]*$/.test(text);
}

/** False for "TBD" and also for "TBD, ask Ravi", which has text but no decision. */
export function isDecided(value: string): boolean {
  return !isUnknown(value) && !startsOpen(plainLine(value));
}

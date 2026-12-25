/** One definition of "not decided yet", shared by the context, the questions and the score. */

const DECIDED = "(?:decided|determined|defined)";
const ANYWHERE = new RegExp(`\\b(?:TBD|TBC|FIXME|(?:still|yet) to be ${DECIDED})\\b`, "i");

const NOT_DECIDED = "(?:(?:i|we) (?:still )?)?(?:have not|haven['’]?t) (?:yet )?decided|not (?:yet )?decided";
/** "I do not know" as a whole answer, in English, Hinglish and Hindi. "None" and "whatever" are answers. */
const UNSURE = [
  "(?:(?:i|we) (?:still )?)?(?:don['’]?t|do not) know(?: yet)?|idk|no idea(?: yet)?",
  "(?:(?:i['’]?m|i am|we['’]?re|we are) (?:still )?)?(?:not sure|unsure)(?: yet)?",
  `(?:still )?undecided|(?:${NOT_DECIDED})(?: yet)?|(?:(?:(?:i|we) )?will |(?:i|we)['’]ll )?decide (?:it |this |that )?later`,
  "(?:(?:mujhe|hume|humein|humko) )?(?:abhi )?(?:(?:pata|decide|tay|socha) nahin?|nahin? (?:pata|socha))(?: hai| hua| kiya)?",
  "(?:hum )?baad (?:me|mein) (?:dekhenge|sochenge|batayenge|decide karenge)",
  "(?:मुझे |हमें )?(?:अभी )?(?:(?:पता|तय|सोचा) नहीं|नहीं (?:पता|सोचा))(?: है| हुआ| किया)?"
].join("|");

// "TODO board" is a product, "TODO ask Ravi" is a reminder.
const TODO_PRODUCTS = "apps?|boards?|cards?|items?|lists?|managers?|notes?|planners?|reminders?|tasks?|tools?|trackers?|widgets?";

/** The marks that may stand before the first word. */
const START = "^[^\\p{L}\\p{N}]*";
const OPENERS = [
  new RegExp(`${START}(?:TBD|TBC|FIXME|to be ${DECIDED})(?![\\p{L}\\p{N}])`, "iu"),
  // "To be confirmed by the host" describes the product. "To be confirmed, ask Ravi" does not.
  new RegExp(`${START}to be confirmed(?![\\p{L}\\p{N}])(?!\\s+by\\s+(?:the|an?)\\s)`, "iu"),
  new RegExp(`${START}TODO(?![\\p{L}\\p{N}])(?!\\s+(?:${TODO_PRODUCTS})(?![\\p{L}\\p{N}]))`, "u"),
  // "Not sure, ask Ravi" is open. "Not sure what to cook?" can be the idea itself, and "Undecided: shown in grey" explains a word.
  new RegExp(`${START}(?:${UNSURE})(?:!?\\s*$|\\s*[,.;(]|\\s*[:–—-]\\s*ask(?![\\p{L}\\p{N}]))`, "iu"),
  // "Undecided about dinner? The app picks" is a pitch: the question has an answer behind it.
  new RegExp(`${START}(?:(?:${NOT_DECIDED})(?![\\p{L}\\p{N}])(?!(?: yet)?\\s*[:–—-])|(?:still )?undecided (?:about|between|if|on|whether|which)\\s)(?![^.!?]*\\?\\s*\\p{L})`, "iu"),
  // "[Describe the goals]" is a prompt that nobody replaced. "[Add entry]" is a button and "[Priya Sharma]" a name.
  /^\s*\[(?:(?:describe|explain|insert|fill in|your|(?:add|enter|give|list|name|write) (?:your|the))\s[^[\]]+|(?!click|tap|press)[^[\]]+\shere)\]\s*$/i,
  /^\s*\?+\s*$/,
  // A reminder. "Ask Ravi" with a capital can be a task, and "ask the doctor" a feature.
  /^[^\p{L}\p{N}]*ask \p{Lu}\p{Ll}+[.!\s]*$/u
];

/** "Postgres or Mongo, to be decided", "Chat (not sure)" and "PDF bill?? pata nahi" */
const ENDS_OPEN = new RegExp(`(?:[,:;(–—?]|\\s-)\\s*(?:TBD|TBC|to be ${DECIDED}|${UNSURE})\\)?[.!\\s]*$`, "iu");

/** True when a value starts by saying that it is still open. */
function startsOpen(value: string): boolean {
  return OPENERS.some((pattern) => pattern.test(value));
}

/** Removes list marks, checkboxes, quotes and emphasis, so "- [ ] **TBD**" reads like "- TBD". */
export function plainLine(line: string): string {
  return line
    .replace(/^[\s>]*/, "")
    .replace(/^[*+](?=\s)/, "-")
    .replace(/^(-|\d+[.)])\s+\[[ xX]\](?=\s)/, "$1")
    .replace(/[*~]+|(?<![\p{L}\p{N}_])_+|(?<!_)_+(?![\p{L}\p{N}_])/gu, "");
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
    if (startsOpen(value) || ENDS_OPEN.test(value)) open = true;
    return value;
  });
  return open;
}

export function withoutPlaceholders(line: string): string {
  return mapValues(line, (value) => (startsOpen(value) ? " " : value)).replace(new RegExp(ANYWHERE, "gi"), " ");
}

const NOTHING = new RegExp(`^(?:tbd|tbc|to be (?:decided|determined|defined|confirmed)|unknown|fixme|${UNSURE}|\\?+)?[.!\\s]*$`, "i");

/** The marks of a template, but not the words of a person such as "not sure". */
export function isPlaceholder(value: string): boolean {
  return /^(?:TBD|TBC|TODO|FIXME|\?+)?[.:!\s]*$/i.test(plainLine(value).trim());
}

/** Nothing but a placeholder: "TBD", "To be decided.", "not sure", "???" or an empty text. */
export function isUnknown(value: string): boolean {
  const text = plainLine(value).trim();
  return NOTHING.test(text) || /^TODO[.:\s]*$/.test(text);
}

/** True for "TBD" and for "TBD, ask Ravi". */
export function startsUndecided(value: string): boolean {
  return isUnknown(value) || startsOpen(plainLine(value));
}

/** False for "TBD, ask Ravi" and "Postgres or Mongo, to be decided", which have text but no decision. */
export function isDecided(value: string): boolean {
  if (startsUndecided(value)) return false;
  const end = ENDS_OPEN.exec(value);
  // In a longer text the last words do not speak for all of it.
  return !end || /[.!?]\s|\n/.test(value.slice(0, end.index).trim());
}

const REMINDER = /^(?:(?:(?:[Ii]|[Ww]e)(?:['’]ll| will| need to| have to)|[Nn]eed to|[Hh]ave to|[Ww]ill) )?[Aa]sk \p{Lu}\p{Ll}|^[Pp]ending[.!\s]*$/u;
const DOUBT = /^(?:(?:i|we)(?:['’](?:m|re|ve)| am| are| have)?\s+)?(?:still\s+)?(?:not (?:yet )?(?:sure|decided|known|clear)|unsure|undecided|(?:don['’]?t|do not) know|(?:haven['’]?t|have not) decided|no idea|(?:need|have) to (?:ask|decide|check)|will (?:ask|decide)|ask (?:my|our|the)|maybe)(?![\p{L}\p{N}])/iu;

/**
 * True when the answer to a question leaves it open. Other text needs a stricter rule, because there "Ask
 * the doctor" can be a feature. `isProse` is for a problem, such as "We don't know who has paid".
 */
export function isOpenReply(answer: string, isProse = false): boolean {
  return !isDecided(answer) || REMINDER.test(answer) || (!isProse && DOUBT.test(answer));
}

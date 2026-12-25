/** Small pure text helpers. Nothing in src/core may touch the file system. */

export function normalizeNewlines(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

/** The line ending most lines use, for text that is added. */
export function detectEol(text: string): "\r\n" | "\n" {
  const all = text.match(/\r?\n/g) ?? [];
  return all.filter((end) => end === "\r\n").length * 2 > all.length ? "\r\n" : "\n";
}

export interface RawLine {
  text: string;
  /** The line ending as it is in the file. Empty on the last line. */
  end: string;
}

/** Splits text into the same lines as scanLines(), but joinRaw() gives back every byte of it. */
export function splitRaw(text: string): RawLine[] {
  const parts = text.split(/(\r\n|\r|\n)/);
  const lines: RawLine[] = [];
  for (let index = 0; index < parts.length; index += 2) lines.push({ text: parts[index]!, end: parts[index + 1] ?? "" });
  return lines;
}

export function joinRaw(lines: RawLine[]): string {
  return lines.map((line) => line.text + line.end).join("");
}

/** Short, stable fingerprint used to notice edits. It is not a security hash. */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of normalizeNewlines(text).trim()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Every run of letters and digits, in any script. */
export function words(text: string): string[] {
  return text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

export function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function groupBy<T>(items: Iterable<T>, key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

/** The closest known word, for "did you mean" hints. */
export function closest(value: string, candidates: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestDistance = Math.max(1, Math.floor(value.length / 3)) + 1;
  for (const candidate of candidates) {
    const distance = editDistance(value.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** Edit distance where swapping two neighbouring letters counts as one mistake. */
export function editDistance(a: string, b: string): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j += 1) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, rows[i - 2]![j - 2]! + 1);
      }
      rows[i]![j] = value;
    }
  }
  return rows[a.length]![b.length]!;
}

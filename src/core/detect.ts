import type { Registry } from "./pack.js";

export interface Detection {
  type: string;
  /** The words that led to this guess. Empty when nothing matched. */
  matched: string[];
}

/**
 * Guesses the project type from whole words, so "ideal" never counts as "deal".
 * A keyword such as "store?" has other meanings too, so it only counts next to a second match.
 */
export function detectType(text: string, registry: Registry, fallback = "small"): Detection {
  let best: Detection = { type: fallback, matched: [] };
  let bestScore = 0;
  let bestStrong = 0;
  for (const type of registry.types.values()) {
    const found = type.keywords.filter((keyword) => containsWord(text, plain(keyword)));
    const strong = found.filter((keyword) => plain(keyword) === keyword).length;
    const score = found.length + strong;
    if (score < 2 || score < bestScore || (score === bestScore && strong <= bestStrong)) continue;
    best = { type: type.name, matched: found.map(plain) };
    bestScore = score;
    bestStrong = strong;
  }
  return best;
}

function plain(keyword: string): string {
  return keyword.replace(/\?$/, "");
}

function containsWord(text: string, keyword: string): boolean {
  const escaped = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s-]+/g, "[\\s-]+");
  return new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escaped}s?(?![\\p{L}\\p{N}\\p{M}])`, "iu").test(text);
}

import type { Registry } from "./pack.js";

export interface Detection {
  type: string;
  /** The words that led to this guess. Empty when nothing matched. */
  matched: string[];
}

/** Guesses the project type from whole words, so "ideal" never counts as "deal". */
export function detectType(text: string, registry: Registry, fallback = "small"): Detection {
  let best: Detection = { type: fallback, matched: [] };
  for (const type of registry.types.values()) {
    const matched = type.keywords.filter((keyword) => containsWord(text, keyword));
    if (matched.length > best.matched.length) best = { type: type.name, matched };
  }
  return best;
}

function containsWord(text: string, keyword: string): boolean {
  const escaped = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s-]+/g, "[\\s-]+");
  return new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escaped}s?(?![\\p{L}\\p{N}\\p{M}])`, "iu").test(text);
}

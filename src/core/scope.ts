import type { ProjectContext } from "./context.js";
import { isDecided } from "./placeholder.js";
import type { Drift } from "./problems.js";
import { coveredBy, isKnownPriority, isSettledPriority, textKey, unpairedFeatures, type Requirement } from "./requirements.js";
import type { Trace, TracedRequirement } from "./trace.js";

/** What v1 contains, from the requirements table and the project context together. */
export interface Scope {
  build: TracedRequirement[];
  /** Planned rows such as "Refund rules, to be decided". Nobody can build them yet. */
  undecided: Trace["undecided"];
  /** Rows that are deliberately not in v1, such as "Won't" and "Phase 2". */
  later: Requirement[];
  /** Planned rows that the context leaves out of v1, with the words of the context. */
  excluded: { row: TracedRequirement; item: string }[];
  /** Rows that nobody should build before a person says whether they belong to v1. */
  unclear: Requirement[];
  /** Planned rows that are not an MVP feature of the context. */
  extra: Requirement[];
  /** MVP features without a row of their own. */
  missing: string[];
}

export function decideScope(trace: Trace, drift: Drift, context: ProjectContext | null): Scope {
  const key = ({ file, id, text }: { file: string; id: string; text: string }) => [file, id, text].join("\n");
  const disputed = [...drift.conflicts, ...drift.reworded.flatMap(({ rows, file }) => rows.map((row) => ({ ...row, file })))];
  const left = new Set(disputed.map(({ file, id, feature }) => key({ file, id, text: feature })));
  const rows = trace.requirements.filter((row) => !left.has(key(row)));
  const { rows: strange, features } = unpairedFeatures(rows, context?.features ?? []);
  const outOfScope = context?.outOfScope.filter(isDecided) ?? [];
  const exact = new Map(outOfScope.map((item) => [textKey(item), item]));
  const covering = coveredBy(outOfScope, strange.length);

  const [settled, undecided] = [true, false].map((isSettled) => trace.undecided.filter((row) => isSettledPriority(row.priority) === isSettled)) as [Trace["undecided"], Trace["undecided"]];
  const scope: Scope = { build: [], undecided, later: settled, excluded: [], unclear: [], extra: [], missing: features };
  const isStrange = new Set(strange);
  for (const row of rows) {
    if (isSettledPriority(row.priority)) {
      scope.later.push(row);
      continue;
    }
    // "Login with Google" is out of scope and "Login" is a feature. A row that has a feature needs the same words to be excluded.
    const item = exact.get(textKey(row.text)) ?? (isStrange.has(row) ? covering(row.text) : undefined);
    if (item !== undefined) {
      scope.excluded.push({ row, item });
      continue;
    }
    if (isStrange.has(row)) scope.extra.push(row);
    if (context && isStrange.has(row) && !isKnownPriority(row.priority)) scope.unclear.push(row);
    else scope.build.push(row);
  }
  // Its feature left the context. Unless the context says "out of scope", an agent has to ask.
  scope.unclear.push(...trace.requirements.filter((row) => left.has(key(row)) && !exact.has(textKey(row.text))));
  return scope;
}

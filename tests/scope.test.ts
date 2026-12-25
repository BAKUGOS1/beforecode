import assert from "node:assert/strict";
import test from "node:test";
import { emptyContext } from "../src/core/context.js";
import { isKnownPriority, isSettledPriority } from "../src/core/requirements.js";
import { renderTemplate, syncDocument } from "../src/core/template.js";
import { Sandbox } from "./helpers.js";

const CONTEXT = "docs/00-project-context.md";
const PRD = "docs/04-prd.md";
const PLAN = "docs/05-build-plan.md";
const QA = "docs/06-qa-test-plan.md";
const HEAD = "| ID | Requirement | Priority | Acceptance Criteria |\n|---|---|---|---|\n";

/** A finished small plan with four features and an AGENTS.md. */
const finished = (work: (box: Sandbox) => Promise<void>) =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--name", "Slots", "--idea", "Booking for barbers", "--problem", "Slots clash", "--users", "barbers", "--features", "See free slots, Book a slot, Cancel a booking, Export data as CSV", "--out", "Payments", "--tech", "Node");
    await box.finish();
    await box.ok("handoff");
    await work(box);
  });
/** Moves a feature of the context to "Out of Scope for v1" and runs sync. */
const moveOut = async (box: Sandbox, feature: string) => {
  await box.edit(CONTEXT, `- ${feature}\n`, "");
  await box.edit(CONTEXT, "- Payments", `- Payments\n- ${feature}`);
  await box.ok("sync");
};
const part = async (box: Sandbox, title: string) => new RegExp(`### ${title}\\n\\n([\\s\\S]*?)\\n\\n###`).exec(await box.read("AGENTS.md"))?.[1]?.split("\n") ?? [];
const kinds = (findings: { kind: string }[]) => findings.map((item) => item.kind);

test("a feature without a row stays in AGENTS.md, also when there is another row too many", () =>
  finished(async (box) => {
    await box.edit(PRD, /\| FR-004.*\n/, "| FR-005 | Send an SMS reminder | Must | Arrives one day before |\n");
    for (const file of [PLAN, QA]) await box.edit(file, "FR-004", "FR-005");
    await box.ok("sync");
    const build = await part(box, "Build in v1");
    assert.deepEqual(build.slice(-4), ["", "Also MVP features, but no row in `docs/04-prd.md` uses these words:", "", "- Export data as CSV"]);
    const strict = await box.run("check", "--strict");
    assert.equal(strict.code, 1);
    assert.match(strict.out, /Not an MVP feature in the project context: FR-005\. If it is one of the features without a row, use the same words for both/);
    assert.match(strict.out, /No row in docs\/04-prd\.md for Export data as CSV\. Add a row for it, or use the same words/);

    await box.edit(CONTEXT, "- Export data as CSV", "- Send an SMS reminder");
    await box.ok("sync");
    assert.match(await box.ok("check", "--strict"), /Passed/, "the same words on both sides settle it");
  }));

test("finer rows than features do not hide a feature", () =>
  finished(async (box) => {
    const rows = ["Calendar with free slots", "Pick a time", "Enter a name", "Cancel by link", "Undo within a minute"];
    await box.edit(PRD, /<!-- beforecode:features-table[\s\S]*?<!-- \/beforecode:features-table -->/, HEAD + rows.map((text, index) => `| FR-00${index + 1} | ${text} | Must | Works |`).join("\n"));
    await box.ok("sync");
    assert.equal((await part(box, "Build in v1")).filter((line) => line.startsWith("- ")).length, 9);
    assert.ok(kinds((await box.json("check")).gaps).includes("no-requirement"));
  }));

test("a requirement that is not decided is named as it is", () =>
  finished(async (box) => {
    await box.edit(PRD, /(\| FR-004.*\n)/, "| FR-004 | Export data as CSV | Must | Opens in Excel |\n| FR-005 | Refund rules, to be decided | Must | TBD |\n| FR-006 | TBD, ask Ravi | Later | TBD |\n");
    await box.ok("sync");
    assert.equal((await part(box, "Build in v1")).at(-1), "- FR-005: Refund rules, to be decided");
    assert.equal((await part(box, "Do not build in v1")).at(-1), "- FR-006 (Later): TBD, ask Ravi");
    assert.match(await box.ok("trace"), /Not decided yet:\n {2}- FR-005 Refund rules, to be decided\n/);
  }));

test("a planned row that the context puts out of scope blocks ready and leaves the build list", () =>
  finished(async (box) => {
    await box.edit(PRD, /(\| FR-004.*\n)/, "| FR-004 | Export data as CSV | Must | Opens in Excel |\n| FR-005 | Payments with a card | Must | Card works |\n");
    await box.ok("sync");
    const { ready, problems, gaps } = await box.json("doctor");
    assert.deepEqual([ready, kinds(problems), kinds(gaps)], [false, ["out-of-scope"], []]);
    assert.match(await box.ok("doctor"), /FR-005 "Payments with a card" is Must, but "Payments" is out of scope in the project context\. Set the priority of FR-005 to Won't in docs\/04-prd\.md, or delete the row if no task or test names it/);
    assert.doesNotMatch((await part(box, "Build in v1")).join("\n"), /Payments/);
    await box.edit(PRD, "| Payments with a card | Must |", "| Payments with a card | Won't |");
    await box.ok("sync");
    assert.equal((await box.json("doctor")).ready, true);
  }));

test("a table without markers is compared with the scope too", () =>
  finished(async (box) => {
    await box.write(PRD, (await box.read(PRD)).replace(/<!-- \/?beforecode:features-table.*-->\n/g, ""));
    await moveOut(box, "Cancel a booking");
    assert.deepEqual(kinds((await box.json("check")).problems), ["out-of-scope"]);
    assert.doesNotMatch((await part(box, "Build in v1")).join("\n"), /Cancel a booking/);
    assert.deepEqual(await part(box, "Do not build in v1"), ["- Payments", "- Cancel a booking"]);
  }));

test("a wider or a wanted feature is not out of scope because one detail is", () =>
  finished(async (box) => {
    await box.edit(CONTEXT, "- Payments", "- Payments\n- Export data as CSV to Google Drive\n- Reports for managers");
    await box.edit(PRD, /(\| FR-004.*\n)/, "| FR-004 | Export data as CSV | Must | Opens in Excel |\n| FR-005 | Reports | Must | One a day |\n");
    await box.ok("sync");
    assert.deepEqual((await box.json("check")).problems, []);
  }));

test("a reworded row of a feature that is now out of scope is a problem until it is settled", () =>
  finished(async (box) => {
    await box.edit(PRD, "| Cancel a booking | Must |", "| Client cancels from the confirmation mail | Must |");
    await box.ok("sync");
    await moveOut(box, "Cancel a booking");
    for (let round = 0; round < 2; round += 1) {
      const { ready, problems } = await box.json("check");
      assert.deepEqual([ready, kinds(problems)], [false, ["removed-feature"]], "a second sync does not forget it");
      assert.match(problems[0].message, /^"Cancel a booking" is out of scope now, but FR-003 "Client cancels from the confirmation mail" may still describe it$/);
      await box.ok("sync");
    }
    assert.doesNotMatch(await box.ok("doctor"), /Please review/, "one conflict is named once");
    assert.doesNotMatch((await part(box, "Build in v1")).join("\n"), /Client cancels/);
    assert.match((await part(box, "Open questions")).join("\n"), /- Does "FR-003 \(Must\): Client cancels from the confirmation mail" belong to v1\?/);

    const prd = await box.read(PRD);
    await box.edit(PRD, "confirmation mail | Must |", "confirmation mail | Later |");
    await box.ok("sync");
    assert.equal((await box.json("check")).ready, true);
    await box.write(PRD, prd);
    await box.edit(CONTEXT, "- Export data as CSV", "- Export data as CSV\n- Client cancels from the confirmation mail");
    await box.ok("sync");
    assert.equal((await box.json("check")).ready, true, "a row that is something else belongs in the context");
  }));

test("sync suspects a reworded row only when there is a row too many", () => {
  const context = (features: string[], outOfScope: string[] = []) => ({ ...emptyContext(), features, outOfScope });
  const table = renderTemplate("{{block:features-table}}", context(["Login", "Export", "Search"]));
  const reworded = table.replace("| Login |", "| People get in |").replace("| Export |", "| Download a file |").replace("| Search |", "| Find things |");
  const after = context(["Export", "Search"], ["Login"]);
  assert.deepEqual(syncDocument(reworded, after).reworded?.rows.map((row) => row.id), ["FR-001", "FR-002", "FR-003"]);
  const settled = syncDocument(reworded.replace(/\| FR-001.*\n/, ""), after);
  assert.equal(settled.reworded, undefined);
  assert.equal(syncDocument(table.replace(/\| FR-001.*\n/, ""), after).reworded, undefined);
  assert.equal(syncDocument(reworded, context(["Export", "Search"])).reworded, undefined, "a feature that is only gone contradicts nothing");
});

test("priorities for later versions are not in v1, and an unclear one is asked about", () =>
  finished(async (box) => {
    const row = (id: number, text: string, priority: string) => `| FR-00${id} | ${text} | ${priority} | Works |\n`;
    await box.edit(PRD, /(\| FR-004.*\n)/, row(4, "Export data as CSV", "Tier B") + row(5, "Send an SMS reminder", "Phase 2") + row(6, "Loyalty points", "v2") + row(7, "Dark mode", "Future") + row(8, "Gift cards", "Tier B") + row(9, "Photo wall", "Should"));
    await box.ok("sync");
    const build = (await part(box, "Build in v1")).join("\n");
    assert.match(build, /FR-004 \(Tier B\)[^\n]*\n- FR-009 \(Should\)[^\n]*$/, "a row of an MVP feature belongs to v1 whatever its priority is called");
    assert.deepEqual((await part(box, "Do not build in v1")).slice(1), ["- FR-005 (Phase 2): Send an SMS reminder", "- FR-006 (v2): Loyalty points", "- FR-007 (Future): Dark mode"]);
    assert.match(await box.read("AGENTS.md"), /### Open questions\n\n.*\n\n- Does "FR-008 \(Tier B\): Gift cards" belong to v1\?/);
  }));

test("common priorities are understood", () => {
  for (const priority of ["Won't", "Later", "Out", "Phase 2", "v2", "V1.1", "Future", "Nice to have", "Post-MVP", "Deferred", "Not in v1", "**Backlog**", "P2 (later)"]) assert.ok(isSettledPriority(priority), priority);
  for (const priority of ["Must", "must have", "Should", "High", "P0", "P2", "1", "Phase 1", "v1", "MVP", "Low", "", "TBD"]) assert.deepEqual([priority, isSettledPriority(priority), isKnownPriority(priority)], [priority, false, true]);
  assert.equal(isKnownPriority("Tier B"), false);
});

test("an empty context field is one problem that names the right heading and file", () =>
  finished(async (box) => {
    await box.edit(CONTEXT, "- Payments", "- TBD");
    await box.ok("sync");
    const { problems, nextSteps } = await box.json("doctor");
    assert.deepEqual(problems, [{
      kind: "empty-section",
      message: "nothing is written about Out of Scope, Non-goals in docs/03-project-brief.md and docs/04-prd.md",
      file: CONTEXT,
      fix: 'Fill in "Out of Scope for v1" in docs/00-project-context.md, or write N/A there. Then run beforecode sync.'
    }]);
    // Its question is open again too, and next asks that first.
    assert.deepEqual([/^Answer 1 open question/.test(nextSteps[0]), nextSteps[1]], [true, problems[0]!.fix]);
    await box.edit(CONTEXT, "## Out of Scope for v1\n\n- TBD", "## Out of Scope for v1\n\n- N/A");
    await box.ok("sync");
    assert.equal((await box.json("check")).ready, true, "the advice works");
  }));

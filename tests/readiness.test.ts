import assert from "node:assert/strict";
import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { auditDocument, auditProject } from "../src/core/audit.js";
import { emptyContext, type ProjectContext } from "../src/core/context.js";
import { renderTemplate } from "../src/core/template.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { loadRegistry } from "../src/workspace/packs.js";
import { Sandbox } from "./helpers.js";

const registry = await loadRegistry(PACKAGE_ROOT, []);
const CONTEXT = "docs/00-project-context.md";
const PRD = "docs/04-prd.md";
const PLAN = "docs/05-build-plan.md";
const QA = "docs/06-qa-test-plan.md";

/** A finished small plan with three features. */
const finished = (work: (box: Sandbox) => Promise<void>) =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--name", "Courts", "--idea", "Court booking", "--problem", "Slots clash", "--users", "residents", "--features", "See free slots, Book a slot, Cancel a booking", "--out", "Payments", "--tech", "Node");
    await box.finish();
    await box.ok("handoff");
    assert.deepEqual((await box.json("doctor")).nextSteps, ["The plan is ready. Run beforecode next to see what to build."]);
    await work(box);
  });
const kinds = (findings: { kind: string }[]) => findings.map((item) => item.kind);

test("a feature that left the context is a problem until its row is settled", () =>
  finished(async (box) => {
    await box.edit(CONTEXT, "- Cancel a booking\n", "");
    await box.edit(CONTEXT, "- Payments", "- Payments\n- Cancel a booking");
    await box.ok("sync");
    const doctor = await box.json("doctor");
    assert.deepEqual([doctor.score, doctor.ready, kinds(doctor.problems)], [100, false, ["removed-feature"]]);
    assert.match(doctor.nextSteps[0], /FR-003 "Cancel a booking" is still Must.*Set the priority of FR-003 to Won't in docs\/04-prd\.md, or delete the row if no task or test names it/);
    const out = await box.ok("doctor");
    assert.match(out, /Not ready yet: FR-003 "Cancel a booking" is still Must/);
    assert.doesNotMatch(out, /Please review/, "one conflict is named once");
    const agents = await box.read("AGENTS.md");
    assert.doesNotMatch(agents, /FR-003 \(Must\)/);
    assert.match(agents, /### Do not build in v1\n\n- Payments\n- Cancel a booking\n\n/);
    assert.match(await box.read("docs/ai-handoff.md"), /## Problems\n[\s\S]*FR-003 "Cancel a booking"/);

    await box.edit(PRD, "| Cancel a booking | Must |", "| Cancel a booking | Won't |");
    await box.ok("sync");
    assert.deepEqual((await box.json("doctor")).nextSteps, ["The plan is ready. Run beforecode next to see what to build."]);
  }));

test("a required section without text blocks ready, an optional one does not", () =>
  finished(async (box) => {
    const qa = await box.read(QA);
    await box.write(QA, qa.replace(/## Test Cases[\s\S]*?(?=## Test Data)/, ""));
    const missing = await box.json("check");
    assert.ok(missing.score >= 90 && !missing.ready, String(missing.score));
    assert.match(await box.ok("check"), /Not ready yet: nothing is written about Test Cases in docs\/06-qa-test-plan\.md/);
    assert.equal((await box.run("check", "--min-score", "90")).code, 0, "--min-score is only about the score");
    await box.write(QA, qa.replace(/(## Test Data.*\n)[\s\S]*?(?=## Exit)/, "$1\nTBD\n\n"));
    assert.equal((await box.json("check")).ready, true);
    await box.write(QA, qa.replace(/## Test Cases[\s\S]*?(?=## Test Data)/, "## Test Cases\n\nN/A, nothing runs yet.\n\n"));
    assert.equal((await box.json("check")).ready, true);
  }));

test("ids that do not exist and tasks in a circle block ready", () =>
  finished(async (box) => {
    await box.edit(PLAN, /\| BP-001.*\n/, "| BP-001 | Calendar | FR-001 to FR-003 | BP-002 | TODO |\n| BP-002 | Buttons | FR-099 | BP-001 | TODO |\n");
    await box.ok("sync");
    const { problems, nextSteps, ready } = await box.json("doctor");
    assert.deepEqual([ready, kinds(problems)], [false, ["unknown-id", "circular-tasks"]]);
    assert.match(problems[0].message, /BP-002 names FR-099/);
    assert.match(problems[1].message, /BP-001 -> BP-002 -> BP-001|BP-002 -> BP-001 -> BP-002/);
    assert.match(nextSteps[0], /Solve the 2 problems/);
    await box.edit(PLAN, "| FR-099 | BP-001 |", "| FR-002 | BP-777 |");
    assert.match((await box.json("check")).problems[0].message, /BP-002 names BP-777/);
  }));

test("a Must requirement without criteria, test or task is a gap, and only --strict fails on it", () =>
  finished(async (box) => {
    assert.match(await box.ok("check", "--strict"), /Passed: the plan is ready, up to date and has no gaps/);
    await box.edit(QA, "FR-001, FR-002, FR-003", "FR-001");
    await box.edit(PLAN, "FR-001, FR-002, FR-003", "FR-001 to FR-002");
    await box.edit(PRD, /(\| See free slots \| Must \|).*\|/, "| See free slots | Must | TBD |");
    await box.edit(PRD, "| Book a slot | Must |", "| Book a slot | Should |");
    await box.ok("sync");
    const doctor = await box.json("doctor");
    assert.deepEqual([doctor.ready, kinds(doctor.gaps)], [true, ["no-criteria", "no-test", "no-task"]]);
    assert.deepEqual(doctor.gaps.map((gap: { message: string }) => gap.message), ["no acceptance criteria for FR-001", "no test names FR-003", "no task names FR-003"]);
    assert.match(await box.ok("doctor"), /Gaps, which do not block the start:\n {2}- No acceptance criteria for FR-001\. Write/);
    assert.equal((await box.run("check", "--min-score", "90")).code, 0);
    const strict = await box.run("check", "--strict");
    assert.equal(strict.code, 1);
    assert.match(strict.out, /No test names FR-003[\s\S]*Failed: 3 gaps\./);
    assert.equal((await box.json("check", "--strict")).ok, false);
    await box.edit(PRD, "| See free slots | Must | TBD |", "| See free slots | Must | Within 2 seconds |");
    await box.ok("sync");
    assert.deepEqual((await box.json("doctor")).nextSteps, ["Nothing blocks the start. Look at the gaps above, then run beforecode next to see what to build."]);
  }));

test("tables from version 0.3 get no gap for links they have no column for", () =>
  finished(async (box) => {
    await box.edit(PLAN, /\| ID \| Task[\s\S]*?\n\n/, "| ID | Task | Depends on | Status |\n|---|---|---|---|\n| BP-001 | Calendar | nothing | TODO |\n\n");
    await box.ok("sync");
    assert.deepEqual((await box.json("check")).gaps, []);
  }));

test("a context edit without sync shows up in check, score and doctor", () =>
  finished(async (box) => {
    await box.edit(CONTEXT, "Slots clash", "Nobody knows which slot is free");
    for (const command of ["check", "score"]) assert.match(await box.ok(command), /Out of date: docs\/03-project-brief\.md, .*Run beforecode sync/, command);
    const [check, score, doctor] = [await box.json("check", "--strict"), await box.json("score"), await box.json("doctor")];
    assert.deepEqual([check.outdated, score.outdated], [doctor.outdated, doctor.outdated]);
    assert.deepEqual([check.ok, check.ready, check.strict.reasons], [false, true, ["3 files out of date"]]);
    assert.ok(kinds(check.gaps).every((kind) => kind === "outdated"));
    assert.equal((await box.run("check", "--min-score", "90")).code, 0);
  }));

test("text you edited inside a block is shown, but it does not block anything", () =>
  finished(async (box) => {
    await box.edit(PRD, "Slots clash", "Slots clash, because two lists exist");
    await box.edit(CONTEXT, "Slots clash", "Slots clash every week");
    await box.ok("sync");
    const doctor = await box.json("doctor");
    assert.deepEqual([doctor.ready, doctor.kept], [true, [{ file: PRD, blocks: ["problem"] }]]);
    assert.match(await box.ok("doctor"), /Edited by you, so sync leaves them alone:\n {2}- docs\/04-prd\.md: problem/);
  }));

test("rows and features without a partner are named", () =>
  finished(async (box) => {
    const add = "| FR-004 | Print a receipt | Must | Fits on A5 |\n";
    await box.edit(PRD, /(\| FR-003.*\n)/, "| FR-003 | People can drop a booking | Must | Works |\n");
    await box.edit(QA, "FR-003 |", "FR-003, FR-004 |");
    await box.edit(PLAN, "FR-003 |", "FR-003, FR-004 |");
    const gaps = async () => (await box.json("check")).gaps.map((gap: { message: string }) => gap.message);
    assert.deepEqual((await gaps()).filter((text: string) => /MVP|row/.test(text)), ["not an MVP feature in the project context: FR-003", "no row in docs/04-prd.md for Cancel a booking"], "nobody can tell from other words that it is the same feature");
    await box.edit(PRD, /(\| FR-003.*\n)/, `| FR-003 | Cancel a booking | Must | Works |\n${add}`);
    assert.deepEqual(await gaps(), ["not an MVP feature in the project context: FR-004"]);
    await box.edit(PRD, add, add.replace("Must", "Later"));
    assert.deepEqual(await gaps(), []);
    await box.edit(PRD, /\| FR-004.*\n/, "");
    await box.edit(PRD, /\| FR-003.*\n/, "");
    await box.edit(QA, "FR-003, FR-004", "FR-002");
    await box.edit(PLAN, "FR-003, FR-004", "FR-002");
    assert.deepEqual(await gaps(), ["no row in docs/04-prd.md for Cancel a booking"]);
    await box.ok("sync");
    assert.match(await box.read("AGENTS.md"), /FR-002 \(Must\): Book a slot.*\n\nAlso MVP features, but no row in `docs\/04-prd\.md` uses these words:\n\n- Cancel a booking\n/);
  }));

test("text in the context that no field reads is named by sync and doctor", () =>
  finished(async (box) => {
    await box.edit(CONTEXT, "## Tech Preferences", "## Meeting notes\n\nAsha wants dark mode.\n\n## Tech Preferences");
    assert.match(await box.ok("sync"), /Not used from docs\/00-project-context\.md: "Meeting notes"\. Move/);
    assert.match(await box.ok("doctor"), /Not used from docs\/00-project-context\.md: "Meeting notes"\. Move/);
  }));

const sections = (template: string, body: string) => auditDocument(body, registry.template(template), registry.boilerplate);

test("a blank acceptance cell is as open as a TBD", () => {
  const table = (...rows: string[]) => `## Functional Requirements\n\n| ID | Requirement | Priority | Acceptance Criteria | Notes |\n|---|---|---|---|---|\n${rows.join("\n")}\n`;
  const status = (...rows: string[]) => sections("prd", table(...rows))[0]!.status;
  assert.equal(status("| FR-001 | Book a slot online | Must |  | |"), "partial");
  assert.equal(status("| FR-001 | Book a slot online | Must | In three taps | |", "| FR-002 | Refund a payment | Must | | ask Asha |"), "partial");
  assert.equal(status("| FR-001 | Book a slot online | Must | In three taps | |"), "done");
});

test("a required section is found under a close name or one level down", () => {
  const goals = (text: string) => sections("prd", text).filter((section) => /goal/i.test(section.title) && !/non/i.test(section.title));
  for (const heading of ["## Goals (v1)", "## A. Goals", "## Goal", "## Goals and Objectives", "## Goals / Aims", "## 2. Goals & KPIs", "## Product\n\n### Goals", "### Goals"]) {
    const found = goals(`# PRD\n\n${heading}\n\nReach one hundred clinics this year.\n`);
    assert.deepEqual(found.map((section) => section.status), ["done"], heading);
  }
  const [similar] = goals("# PRD\n\n## Our product goals\n\nReach one hundred clinics.\n").filter((section) => section.status === "missing");
  assert.equal(similar?.similar, "Our product goals");
  assert.equal(goals("# PRD\n\n## Golas\n\nReach one hundred clinics.\n").find((section) => section.status === "missing")?.similar, "Golas");
  const both = sections("prd", "## Goals\n\nTBD\n\n## Objectives\n\nReach one hundred clinics.\n").filter((section) => section.required && section.status === "empty");
  assert.deepEqual(both, [], "one of two accepted headings is enough");
});

test("a whole document can be not needed", () => {
  assert.deepEqual(sections("research-report", "# Research Report\n\nN/A, internal tool.\n").map((section) => section.status), ["done"]);
  assert.ok(sections("research-report", "# Research Report\n\nN/A for now, TBD\n").some((section) => section.status === "missing"));
  assert.ok(sections("research-report", "# Research Report\n\nNone of this is written.\n").some((section) => section.status === "missing"));
});

test("the untouched templates of version 0.1 are worth nothing", async () => {
  const folder = join(PACKAGE_ROOT, "tests", "fixtures", "0.1.0");
  const old = new Map(await Promise.all((await readdir(folder)).map(async (name) => [name, (await readFile(join(folder, name), "utf8")).replaceAll("{{projectName}}", "MyApp")] as const)));
  for (const type of registry.types.keys()) {
    const audit = auditProject({ registry, type, files: old, questionsFile: "01-open-questions.md", context: null });
    for (const doc of audit.documents) assert.deepEqual([doc.template, doc.score, doc.untouched], [doc.template, 0, true], doc.sections.map((section) => `${section.title}: ${section.status}`).join(", "));
  }
  const brief = old.get("project-brief.md")!.replace("- Goal 1\n- Goal 2", "- Fewer missed calls");
  assert.deepEqual(sections("project-brief", brief).filter((section) => section.status !== "empty").map((section) => section.title), ["Goals"]);
});

test("without a context file, the first step is start", () =>
  Sandbox.use(async (box) => {
    await box.write("README.md", "# Mine\n");
    await box.write("docs/notes.md", "# Notes\n\nText\n");
    const first = await box.json("doctor");
    assert.match(first.nextSteps[0], /^Run beforecode start to capture the project context and add 4 missing documents\. Your existing documents are kept\./);
    assert.match(await box.ok("doctor"), /No project type is set, so this is measured as "small"/);
    await box.ok("init", "--type", "saas");
    const second = await box.json("doctor");
    assert.match(second.nextSteps[0], /^Run beforecode start --type saas to capture/);
    assert.doesNotMatch(second.nextSteps.join("\n"), /beforecode init/);
    assert.doesNotMatch(await box.ok("doctor"), /No project type is set/);
    await rm(join(box.cwd, "docs"), { recursive: true });
  }));

test("the audit gives the same answer without a command line", () => {
  const context: ProjectContext = { ...emptyContext(), projectName: "Demo", projectType: "small", features: ["Login"] };
  const files = new Map(["project-brief", "prd", "build-plan", "qa-test-plan"].map((name) => [`${name}.md`, renderTemplate(registry.template(name).content, context)]));
  const audit = auditProject({ registry, type: "small", files, questionsFile: "q.md", context: { ...context, features: ["Login", "Reports"] } });
  assert.deepEqual(audit.gaps.filter((gap) => gap.kind === "outdated").map((gap) => gap.file), ["project-brief.md", "prd.md"]);
  assert.equal(audit.trace.requirements.length, 1);
});

import assert from "node:assert/strict";
import test from "node:test";
import { traceProject } from "../src/core/trace.js";
import { Sandbox } from "./helpers.js";

const PRD = `# PRD

| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| FR-001 | Book a slot | Must | In 3 taps |
| FR-002 | Cancel a booking | Must | TBD |
| FR-003 | See free slots | Should | TBD |
`;
const tests = (...rows: string[]) => `# QA\n\n| ID | Requirement | Scenario | Expected Result |\n|---|---|---|---|\n${rows.join("\n")}\n`;
const tasks = (...rows: string[]) => `# Plan\n\n| ID | Task | Requirement | Depends on | Status |\n|---|---|---|---|---|\n${rows.join("\n")}\n`;

function trace(contents: Record<string, string>) {
  const files = new Map(Object.entries({ prd: PRD, ...contents }).map(([template, content]) => [`${template}.md`, content]));
  return traceProject([...files.keys()].map((file) => ({ template: file.replace(".md", ""), file })), files);
}
const links = (result: ReturnType<typeof trace>) => result.requirements.map(({ id, tests, tasks }) => `${id}: ${[...tests, ...tasks].join(" ")}`);

test("an id in a cell links a test or a task to its requirement", () => {
  const result = trace({
    "qa-test-plan": tests("| TC-001 | FR-001, FR-002 | Book, then cancel | Slot is free |", "| TC-002 | `fr-1` | Book twice | Refused |"),
    "build-plan": tasks("| BP-001 | Calendar | FR-001 to FR-003 | TBD | Done |", "| BP-002 | Cancel button | [FR-002](prd.md) | BP-001 | TODO |")
  });
  assert.deepEqual(links(result), ["FR-001: TC-001 TC-002 BP-001", "FR-002: TC-001 BP-001 BP-002", "FR-003: BP-001"]);
  assert.deepEqual(result.unknownRefs, []);
  assert.deepEqual(result.tasks[1], { id: "BP-002", text: "Cancel button", requirements: ["FR-002"], dependsOn: ["BP-001"], status: "TODO", doneWhen: "", file: "build-plan.md", line: 6 });
  assert.deepEqual([result.testsTraceable, result.tasksTraceable], [true, true]);
});

test("similar words are never a link, and an undecided row does not count", () => {
  const result = trace({
    "qa-test-plan": tests("| TC-001 | Book a slot | Book a slot | Works |", "| TC-002 | FR-001 | TBD | TBD |"),
    "build-plan": tasks("| BP-001 | TBD | FR-001 | TBD | TBD |", "| BP-002 | Cancel | FR-002 | BP-001 | TODO |")
  });
  assert.deepEqual(links(result), ["FR-001: ", "FR-002: BP-002", "FR-003: "]);
  assert.deepEqual(result.tests.map((item) => item.id), ["TC-001"]);
  assert.deepEqual(result.unknownRefs, [], "a task that is not written yet still exists");
});

test("a requirement that is not decided yet exists, but nothing has to name it", () => {
  const result = trace({ prd: `${PRD}| FR-004 | TBD, ask Ravi | Must | Fast |\n`, "build-plan": tasks("| BP-001 | Ask Ravi | FR-004 | TBD | TODO |") });
  assert.deepEqual([result.requirements.length, result.unknownRefs, result.tasks[0]!.requirements], [3, [], []]);
});

test("ids that do not exist are found, but only in the kinds that BeforeCode numbers", () => {
  const result = trace({
    "qa-test-plan": tests("| TC-002 | FR-042 | Export | Works |", "| TC-003 | NFR-001 | Load in 2 s, see JIRA-7 and UTF-8 | Works |"),
    "build-plan": tasks("| BP-003 | Build FR-099 | FR-001 to FR-003 | BP-777 | TODO |")
  });
  assert.deepEqual(result.unknownRefs.map(({ from, id, file }) => [from, id, file]), [["TC-002", "FR-042", "qa-test-plan.md"], ["BP-003", "FR-099", "build-plan.md"], ["BP-003", "BP-777", "build-plan.md"]]);
});

test("requirements that are written as headings or bullets, or in another document, exist too", () => {
  const plan = { "build-plan": tasks("| BP-001 | Export | FR-010, FR-011, FR-012 | TBD | TODO |") };
  const result = trace({ ...plan, srs: "### FR-010 Export\n\n- **FR-011:** Import\n\n| FR-012 | Print |\n" });
  assert.deepEqual(result.unknownRefs, []);
  assert.equal(trace({ ...plan, "ai-handoff": "- FR-010\n- FR-011\n- FR-012" }).unknownRefs.length, 3, "a file that BeforeCode writes proves nothing");
});

test("a hole in a range is fine, but its two ends must exist", () => {
  const prd = PRD.replace(/\| FR-002.*\n/, "");
  const plan = (range: string) => trace({ prd, "build-plan": tasks(`| BP-001 | All | ${range} | TBD | TODO |`) });
  assert.deepEqual([links(plan("FR-001 – FR-003")), plan("FR-001 – FR-003").unknownRefs], [["FR-001: BP-001", "FR-003: BP-001"], []]);
  assert.deepEqual(plan("FR-001..FR-009").unknownRefs.map((item) => item.id), ["FR-009"]);
});

test("a table from an older version cannot be traced, and says so", () => {
  const result = trace({
    "qa-test-plan": "| ID | Area | Scenario |\n|---|---|---|\n| TC-001 | Login | Wrong password |\n",
    "build-plan": "| ID | Task | Depends on | Status |\n|---|---|---|---|\n| BP-001 | Calendar | TBD | TODO |\n",
    "implementation-plan": "| Task | Requirement | Owner | Status |\n|---|---|---|---|\n| Calendar | FR-001 | Me | TODO |\n"
  });
  assert.deepEqual([result.tests.length, result.tasks.length, result.testsTraceable, result.tasksTraceable], [1, 1, false, false]);
});

test("own column names, code blocks and comments are read as a person means them", () => {
  const result = trace({
    "qa-test-plan": "```\n| ID | Requirement | Scenario |\n|---|---|---|\n| TC-009 | FR-404 | x |\n```\n\n<!--\n| ID | Requirement | Scenario |\n|---|---|---|\n| TC-008 | FR-404 | Hidden |\n-->\n",
    "implementation-plan": "| Task ID | Covers | Task | Dependencies | Done when | Status |\n|---|---|---|---|---|---|\n| T-1 | FR-001 | Model \\| view |  | It opens | Done |\n| T-2 | FR-001 | Page | T-1 | It saves | TODO |\n"
  });
  assert.deepEqual([result.tests, result.unknownRefs], [[], []]);
  assert.deepEqual(result.tasks.map(({ id, text, dependsOn, doneWhen }) => [id, text, dependsOn, doneWhen]), [["T-1", "Model | view", [], "It opens"], ["T-2", "Page", ["T-1"], "It saves"]]);
});

test("hostile tables are read quickly", () => {
  const started = Date.now();
  const long = "a-".repeat(40_000);
  const chain = Array.from({ length: 5_000 }, (_, index) => `| BP-${index + 1} | ${index} | FR-1 to FR-${"9".repeat(9)} | BP-${index} | TODO |`);
  trace({ "qa-test-plan": tests(`| TC-001 | ${long} | ${"(".repeat(40_000)} | x |`), "build-plan": tasks(...chain) });
  assert.ok(Date.now() - started < 5_000, `${Date.now() - started} ms`);
});

test("beforecode trace shows which tests and tasks name a requirement", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Court booking", "--features", "Book a slot, Cancel a booking");
    await box.edit("docs/06-qa-test-plan.md", "| TC-001 | TBD | TBD |", "| TC-001 | FR-001 | Book twice |");
    const out = await box.ok("trace");
    assert.match(out, /^Requirement +Priority +Tests +Tasks\n/);
    assert.match(out, /\nFR-001 Book a slot +Must +TC-001 +none\n/);
    assert.match(out, /\nFR-002 Cancel a booking +Must +none +none\n/);
    const data = await box.json("trace");
    assert.deepEqual(data.requirements[0].tests, ["TC-001"]);

    await box.edit("docs/05-build-plan.md", "| ID | Task | Requirement |", "| ID | Task | Area |");
    assert.match(await box.ok("trace"), /FR-001 Book a slot +Must +TC-001 +\?\n[\s\S]*tasks cannot be traced: every table of tasks needs the columns ID, Task and Requirement/);
  }));

test("trace says what to do when there is nothing to show", () =>
  Sandbox.use(async (box) => {
    assert.match(await box.ok("trace"), /No plan found/);
    await box.ok("start", "--type", "portfolio", "--idea", "My site");
    assert.match(await box.ok("trace"), /No requirements to trace/);
  }));

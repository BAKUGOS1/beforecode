import assert from "node:assert/strict";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { Sandbox } from "./helpers.js";

// What next, doctor, trace and the strict check say about one plan has to fit together.

const CONTEXT = "docs/00-project-context.md";
const QUESTIONS = "docs/01-open-questions.md";
const PRD = "docs/04-prd.md";
const PLAN = "docs/05-build-plan.md";
const QA = "docs/06-qa-test-plan.md";

const readDoc = async (box: Sandbox, part: string) => `docs/${(await box.list("docs")).find((name) => name.endsWith(part))}`;
const reasons = async (box: Sandbox) => (await box.json("check", "--strict")).strict.reasons;
const gaps = async (box: Sandbox): Promise<string[]> => (await box.json("check")).gaps.map((gap: { message: string }) => gap.message);

/** A plan that is ready, with two requirements and these rows in the task table. */
async function readyPlan(box: Sandbox, ...rows: string[]): Promise<void> {
  await box.ok("start", "--type", "small", "--name", "Walks", "--idea", "A log of dog walks", "--features", "Add a walk, See all walks");
  await box.finish();
  await setTasks(box, ...rows);
}

async function setTasks(box: Sandbox, ...rows: string[]): Promise<void> {
  await box.write(PLAN, (await box.read(PLAN)).replace(/(\| ID \| Task .*\n\|[-|]+\n)(?:\|.*\n)+/, (_, head) => `${head}${rows.join("\n")}\n`));
}

test("only a status that says so takes a task out of the plan, and the last step names it", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001, FR-002 | None | Done |");
    for (const status of ["Backlog", "Not yet", "Could", "Out for review", "Dropdown half built", "Not planned yet", "1.5 days left"]) {
      await setTasks(box, "| BP-001 | Form | FR-001, FR-002 | None | Done |", `| BP-002 | List | FR-002 | None | ${status} |`);
      const step = await box.json("next");
      assert.deepEqual([step.kind, step.task?.id, step.progress], ["task", "BP-002", { done: 1, total: 2 }], status);
    }
    for (const status of ["Cancelled", "canceled", "Dropped", "Skipped", "Won't do", "Later", "Phase 2", "v2", "~~Later~~", "Out of scope", "Deferred", "Postponed", "Parked", "Not in v1", "Not planned", "After launch", "Post-MVP", "Next release", "Future", "Nice to have", "Version 2", "Phase two"]) {
      await setTasks(box, "| BP-001 | Form | FR-001, FR-002 | None | Done |", `| BP-002 | List | FR-002 | None | ${status} |`);
      const step = await box.json("next");
      assert.equal(step.kind, "verify", status);
      assert.match(step.reminders.join("\n"), /^Left out because of their status: BP-002 \([^)]+\)\.$/m, status);
    }
  }));

test("a task for a requirement that is not decided waits, and the strict check fails", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001 | None | Done |", "| BP-002 | List | FR-002 | None | To do |");
    await box.edit(CONTEXT, "- See all walks", "- Sharing rules, to be decided");
    await box.edit(PRD, "| FR-002 | See all walks |", "| FR-002 | Sharing rules, to be decided |");
    await box.ok("sync");
    assert.deepEqual([await gaps(box), await reasons(box)], [['not decided yet: FR-002 "Sharing rules, to be decided"'], ["1 gap"]]);
    let step = await box.json("next");
    assert.deepEqual([step.kind, step.waiting[0].id], ["blocked", "BP-002"]);
    assert.match(step.message, /BP-002 is for FR-002, and that is not decided yet/);
    await setTasks(box, "| BP-001 | Form | FR-001, FR-002 | None | To do |");
    assert.match(await box.ok("next"), /FR-002 is not decided yet\. Ask before you build that part\./);
    await setTasks(box, "| BP-001 | Form | FR-001, FR-002 | None | Done |");
    step = await box.json("next");
    assert.deepEqual([step.kind, /Not decided yet: FR-002/.test(step.reminders.join())], ["verify", true]);

    await box.edit(PRD, "| FR-002 | Sharing rules, to be decided | Must |", "| FR-002 | Sharing rules, to be decided | Later |");
    await setTasks(box, "| BP-001 | Form | FR-001 | None | Done |", "| BP-002 | List | FR-002 | None | To do |");
    step = await box.json("next");
    assert.deepEqual([step.kind, /Not in v1, so left out: BP-002/.test(step.reminders.join())], ["verify", true]);
    assert.deepEqual([await gaps(box), await reasons(box)], [[], []], "Later settles the feature as well");
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.equal(agents.split("Sharing rules, to be decided").length, 2);
    assert.match(agents, /### Do not build in v1\n[^#]*- FR-002 \(Later\): Sharing rules, to be decided\n/);
  }));

test("a test has to pass only with the last open task of its requirements", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Tables | FR-001, FR-002 | None | To do |", "| BP-002 | Form | FR-001 | BP-001 | To do |", "| BP-003 | List | FR-002 | BP-001 | Cancelled |");
    await box.edit(QA, /\| TC-001 .*\n/, "| TC-001 | FR-001 | Add a walk | It is in the list | High |\n| TC-002 | FR-002 | Open the list | Newest first | High |\n| TC-003 | FR-001, FR-002 | Add two walks | Both are there | High |\n");
    let out = await box.ok("next");
    assert.match(out, /FR-001 \(Must\): Add a walk\n {2}Done when: [^\n]+\n {2}BP-002 also works on it, so check only what this task can already show\.\n\nFR-002 \(Must\): See all walks\n {2}Done when: [^\n]+\n\n/);
    assert.match(out, /Tests that must pass \(docs\/06-qa-test-plan\.md\):\n {2}- TC-002: [^\n]+\n\nTests that need another open task too \(docs\/06-qa-test-plan\.md\):\n {2}- TC-001: [^\n]+\n {2}- TC-003: /);
    assert.match(out, /check the acceptance criteria that this task finishes\. Then run beforecode done BP-001\.\n$/);
    const step = await box.json("next");
    assert.deepEqual([step.tests.map((item: any) => item.id), step.laterTests.map((item: any) => item.id), step.shared], [["TC-002"], ["TC-001", "TC-003"], [{ id: "FR-001", tasks: ["BP-002"] }]]);
    await box.ok("done", "BP-001");
    out = await box.ok("next");
    assert.match(out, /Tests that must pass \([^)]+\):\n {2}- TC-001: [^\n]+\n {2}- TC-003: /);
    assert.doesNotMatch(out, /another open task|also works on it/);
  }));

test("the first task of the CRM example asks for nothing that it cannot show", () =>
  Sandbox.use(async (box) => {
    await cp(join(PACKAGE_ROOT, "examples", "saas-crm-pro"), box.cwd, { recursive: true });
    await box.ok("done", "BP-001");
    const step = await box.json("next");
    assert.deepEqual([step.task.id, step.tests, step.shared.length, step.laterTests.length > 0], ["BP-002", [], 3, true]);
    assert.match(step.how, /check what this task can already show of the acceptance criteria/);
    assert.doesNotMatch((await box.json("next")).reminders.join(), /names no requirement/);
  }));

test("features without a requirement, and a plan without a task, are gaps that next asks for in the same order", () =>
  Sandbox.use(async (box) => {
    await box.write("docs/prd.md", "# PRD\n\n## Goals\n\nBook a table in one minute\n\n## Non-goals\n\nPayments of any kind\n\n## Users\n\nGuests of the place\n\n## Requirements\n\n1. Book a table for tonight\n2. Cancel a booking again\n");
    await box.ok("start", "--type", "small", "--idea", "Bookings", "--features", "Book a table, Cancel a booking");
    await box.finish();
    const plan = await readDoc(box, "build-plan.md");
    await box.edit(plan, /\| BP-001 .*\n/, "| BP-001 | TBD | TBD | TBD | TBD |\n");
    await box.edit(QA, /\| TC-001 .*\n/, "| TC-001 | N/A | Open the page | It loads | High |\n");
    await box.edit(plan, /## Verification[\s\S]*/, "## Verification\n\nThe owner books a table by phone.\n");
    assert.deepEqual(await gaps(box), ["no task is written yet", "no requirement has an id yet, so no test and no task can name one"]);
    assert.ok((await reasons(box)).includes("2 gaps"));
    let step = await box.json("next", "--task");
    assert.match(`${step.message}. ${step.how}`, /no requirement has an id yet.*Add a table with the columns ID, Requirement, Priority and Acceptance Criteria to docs\/prd\.md/);

    // The hint of the template names FR-001. Whoever writes it hears where such an id comes from.
    await box.edit(plan, /\| BP-001 .*\n/, "| BP-001 | Booking form | FR-001 |  | To do |\n");
    const [problem] = (await box.json("check")).problems;
    assert.match(problem.fix, /or give the plan requirements with ids\. Add a table with the columns/);
    await box.edit(plan, "| FR-001 |", "|  |");
    assert.doesNotMatch(await box.ok("next", "--task"), /names no requirement/, "there is none to name");

    await box.edit("docs/prd.md", /$/, "\n| ID | Requirement | Priority | Acceptance Criteria |\n|---|---|---|---|\n| FR-001 | Book a table | Must | In a minute |\n| FR-002 | Cancel a booking | Must | With the link |\n");
    assert.deepEqual(await gaps(box), ["no test names FR-001, FR-002", "no task names FR-001, FR-002"]);
    assert.match(await box.ok("next", "--task"), /BP-001 names no requirement\. Ask/);
    await box.edit(plan, "| Booking form |  |", "| Booking form | N/A |");
    assert.doesNotMatch(await box.ok("next", "--task"), /names no requirement/, "N/A is an answer");
    step = await box.json("next", "--task");
    assert.equal(step.task.namesRequirement, true);
  }));

test("a shop without a task fails the strict check, and trace says that there is no table", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "ecommerce", "--idea", "Cakes", "--features", "Browse cakes, Order a cake");
    assert.ok(await readDoc(box, "implementation-plan.md"));
    await box.finish();
    assert.deepEqual(await gaps(box), []);
    const plan = await readDoc(box, "implementation-plan.md");
    await box.edit(plan, /\| ID \| Task[\s\S]*?\n\n/, "");
    assert.deepEqual(await gaps(box), ["no task names FR-001, FR-002"]);
    const out = await box.ok("trace");
    assert.match(out, /FR-001 Browse cakes +Must +TC-001 +none\n/);
    assert.match(out, /No document has a table of tasks yet\. Run beforecode next --task/);
    assert.doesNotMatch(out, /\? means/);
    assert.equal((await box.json("next", "--task")).kind, "write-task");
  }));

test("a portfolio can be traced like every other plan", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "portfolio", "--idea", "My site", "--features", "Show five projects, Book a call");
    assert.match(await box.read("docs/03-project-brief.md"), /## Requirements\n[\s\S]*\| FR-002 \| Book a call \| Must \| TBD \|/);
    await box.finish();
    assert.match(await box.ok("check", "--strict"), /Passed: the plan is ready, up to date and has no gaps/);
    assert.match(await box.ok("trace"), /FR-002 Book a call +Must +TC-001 +BP-001\n/);
    // A plan from before the table gets it from init.
    await box.edit("docs/03-project-brief.md", /\n## Requirements[\s\S]*/, "");
    const { gaps: found } = await box.json("check");
    assert.match(found.find((gap: any) => gap.kind === "no-requirement").fix, /beforecode init/);
    await box.ok("init");
    assert.match(await box.read("docs/03-project-brief.md"), /\| FR-001 \| Show five projects \|/);
  }));

test("doctor starts with what next chooses, from the first idea to the last answer", () =>
  Sandbox.use(async (box) => {
    const both = async () => {
      const [doctor, step] = [await box.json("doctor"), await box.json("next")];
      return [doctor.nextSteps[0], step.kind === "plan" ? step.reason : step.kind];
    };
    await box.ok("start", "--type", "small", "--name", "Table Book", "--idea", "Table bookings", "--features", "Book a table");
    let [first, reason] = await both();
    assert.deepEqual([reason, /^Fill in Problem, Target Users in/.test(first)], ["context", true], first);
    await box.edit(CONTEXT, "## Problem\n\nTBD", "## Problem\n\nNobody picks up the phone");
    [first, reason] = await both();
    assert.deepEqual([reason, /^Run beforecode sync/.test(first)], ["sync", true], first);
    await box.edit(CONTEXT, "## Target Users\n\n- TBD", "## Target Users\n\n- Guests");
    await box.ok("sync");
    [first, reason] = await both();
    assert.deepEqual([reason, /^Answer 10 open questions/.test(first)], ["question", true], first);
    await box.finish();
    await box.ok("handoff");
    assert.deepEqual(await both(), ["The plan is ready. Run beforecode next to see what to build.", "task"]);
  }));

test("the headline counts a missing fact once, and never what a question asks for already", () =>
  Sandbox.use(async (box) => {
    const headline = async () => /Not ready yet: (.*)\n/.exec(await box.ok("doctor"))![1];
    await box.ok("start", "--type", "small", "--idea", "Bookings", "--problem", "Nobody picks up", "--users", "Guests", "--features", "Book a table", "--out", "Payments", "--tech", "Node");

    const counted = Number(/^(\d+) unfinished sections, 8 open questions\.$/.exec((await headline())!)![1]);
    const { documents } = await box.json("check");
    const listed = documents.flatMap((doc: any) => doc.sections.filter((section: any) => section.status !== "done"));
    const waiting = listed.filter((section: any) => section.fromQuestions).length;
    const goals = listed.filter((section: any) => section.contextHeading === "Goals").length;
    assert.deepEqual([goals, counted], [2, listed.length - waiting - 1]);
    await box.edit(QUESTIONS, /(?<=question:metric -->\n {2}- Answer:) TBD/, " 50 bookings");
    await box.edit(CONTEXT, "## Goals\n\n- TBD", "## Goals\n\n- No lost guests");
    await box.ok("sync");
    assert.match((await headline())!, new RegExp(`^${counted - 1} unfinished sections, 7 open questions\\.$`));
  }));

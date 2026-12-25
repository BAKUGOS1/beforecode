import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import type { ProjectAudit } from "../src/core/audit.js";
import { isMarkedDone, nextStep } from "../src/core/next.js";
import { Registry } from "../src/core/pack.js";
import { traceProject } from "../src/core/trace.js";
import { Sandbox } from "./helpers.js";

const CONTEXT = "docs/00-project-context.md";
const QUESTIONS = "docs/01-open-questions.md";
const PRD = "docs/04-prd.md";
const PLAN = "docs/05-build-plan.md";
const TESTS = "docs/06-qa-test-plan.md";

const start = (box: Sandbox, ...more: string[]) => box.ok("start", "--type", "small", "--name", "Courts", "--idea", "Court booking for a housing society", ...more);
/** A plan that is ready, with two requirements and these rows in the task table. */
async function readyPlan(box: Sandbox, ...rows: string[]): Promise<void> {
  await start(box, "--features", "Book a slot, Cancel a booking");
  await box.finish();
  await box.edit(PLAN, /\| BP-001 .*\n/, `${rows.join("\n")}\n`);
  await box.edit(TESTS, /\| TC-001 .*\n/, "| TC-001 | FR-001 | Book twice | Refused | Must |\n| TC-002 | FR-002 | Cancel twice | Refused | Must |\n");
  await box.edit(CONTEXT, /## Commands[\s\S]*?\n- .*/, "## Commands\n\n- `npm test`");
  await box.ok("sync");
}

test("without a plan, the next thing is to start one", () =>
  Sandbox.use(async (box) => {
    assert.match(await box.ok("next"), /^Next: there is no plan yet\nHow: Run beforecode start\.\n$/);
    const step = await box.json("next");
    assert.deepEqual([step.ok, step.kind, step.reason, step.ready], [true, "plan", "start", false]);
  }));

test("a gap in the context comes before the questions, with its place and a hint", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Book a slot");
    const out = await box.ok("next");
    assert.match(out, /^Plan: \d+ of \d+ parts done\.\n\nNext: Problem is not decided in docs\/00-project-context\.md\n/);
    assert.match(out, /\nHint: What user or business problem does this solve\?\nHow: Write it below "Problem" in docs\/00-project-context\.md, then run beforecode sync\.\nDo not guess\. If nobody has decided it, ask\.\n$/);
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.reason, step.file, step.heading], ["plan", "context", CONTEXT, "Problem"]);
    assert.equal((await box.read(CONTEXT)).split("\n")[step.line - 1], "TBD");
  }));

test("after sync, a contradiction comes first, in the words of the audit", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Book a slot, Cancel a booking");
    await box.edit(CONTEXT, "- Cancel a booking\n", "");
    assert.equal((await box.json("next")).reason, "sync");
    await box.ok("sync");
    const [problem] = (await box.json("doctor")).problems;
    const step = await box.json("next");
    assert.deepEqual([step.reason, step.message, step.how, step.file], ["contradiction", problem.message, problem.fix, problem.file]);
    assert.match(step.message, /FR-002 "Cancel a booking" is still Must/);
  }));

test("an edit that has not reached the documents asks for sync first, but the handoff files do not", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Book a slot");
    await box.ok("handoff");
    await box.edit(CONTEXT, "## Problem\n\nTBD", "## Problem\n\nSlots clash every evening");
    assert.deepEqual([(await box.json("next")).reason, (await box.json("next")).how], ["sync", "Run beforecode sync."]);
    await box.ok("sync");
    assert.equal((await box.json("next")).heading, "Target Users");
    await box.edit(PLAN, "TBD", "The first version for one building");
    assert.ok((await box.json("next")).outdated.includes("docs/ai-handoff.md"));
    assert.equal((await box.json("next")).reason, "context");
  }));

test("an unknown project type is named before anything is written for it", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await box.edit(CONTEXT, "## Project Type\n\nsmall", "## Project Type\n\nspaceship");
    assert.match(await box.ok("next"), /Next: the Project Type "spaceship" is not known\n[\s\S]*beforecode list types/);
  }));

test("a missing document is added, and documents without a context need one first", () =>
  Sandbox.use(async (box) => {
    await box.write("docs/prd.md", "# PRD\n\n## Goals\n\nBook in one minute\n");
    let step = await box.json("next");
    assert.deepEqual([step.reason, step.how], ["start", "Run beforecode start. Your existing documents are kept."]);
    await start(box, "--features", "Book a slot");
    await box.finish();
    await rm(join(box.cwd, PLAN));
    step = await box.json("next");
    assert.deepEqual([step.reason, step.message, step.how], ["document", 'the document "Build Plan" is missing', "Run beforecode init to add what is missing."]);
    // A task needs a requirement that it can name.
    assert.match(await box.ok("next", "--task"), /no requirement has an id yet[^\n]*\nHow: Add a table with the columns ID, Requirement, Priority and Acceptance Criteria to docs\/prd\.md/);
    await box.edit("docs/prd.md", /$/, "\n## Requirements\n\n| ID | Requirement | Priority | Acceptance Criteria |\n|---|---|---|---|\n| FR-001 | Book a slot | Must | In 3 taps |\n");
    assert.match(await box.ok("next", "--task"), /write a task for FR-001: Book a slot\nRun beforecode add build-plan, then write the task in its table\./);
  }));

test("whoever follows next step by step ends with a plan that is ready", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Book a slot, Cancel a booking");
    // Two open questions of each kind show the same as fourteen, and much faster.
    let open = 0;
    await box.write(QUESTIONS, (await box.read(QUESTIONS)).replace(/- \[ \](?=.*question:(?!problem|users))/g, (tick) => ((open += 1) > 2 ? "- [x]" : tick)));
    const reasons: string[] = [];
    let step = await box.json("next");
    for (let turn = 0; step.kind === "plan" && turn < 120; turn += 1) {
      reasons.push(step.reason);
      if (step.reason === "sync") await box.ok("sync");
      else if (step.reason === "document") await box.ok("init");
      else if (step.reason === "question") {
        const lines = (await box.read(QUESTIONS)).split("\n");
        assert.ok(step.message.endsWith(lines[step.line - 1]!.replace(/^- \[ \] | <!--.*$/g, "")), step.message);
        assert.ok(lines.includes(`## ${step.heading}`));
        lines[step.line] = lines[step.line]!.replace("TBD", "Residents of the two buildings decide that");
        await box.write(QUESTIONS, lines.join("\n"));
      } else {
        const lines = (await box.read(step.file)).split("\n");
        const before = lines[step.line - 1]!;
        // A question that was only ticked leaves nothing to replace, so the text goes below the heading.
        lines[step.line - 1] = before.startsWith("## ") ? `${before}\n\nAgreed with the residents` : before.replaceAll(/\bTBD\b/g, "agreed with the residents");
        assert.notEqual(lines[step.line - 1], before, `${JSON.stringify(step)}: ${before}`);
        await box.write(step.file, lines.join("\n"));
      }
      step = await box.json("next");
    }
    assert.notEqual(step.kind, "plan", JSON.stringify(step));
    assert.equal(step.ready, true);
    // Context, then questions, then sections.
    const order = reasons.filter((reason, index) => reason !== "sync" && reasons.indexOf(reason) === index);
    assert.deepEqual(order, ["context", "question", "section"]);
  }));

test("an empty section shows the hint of its template, also below another heading", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Book a slot");
    await box.finish();
    await box.edit(PLAN, /## Objective[\s\S]*?(?=## Tasks)/, "## Goal\n\n");
    let step = await box.json("next");
    assert.deepEqual([step.reason, step.message, step.hint, step.line], ["section", '"Goal" is empty in docs/05-build-plan.md', "What does this round of work deliver?", 3]);
    await box.edit(PLAN, "## Goal\n\n", "");
    step = await box.json("next");
    assert.match(step.message, /"Objective" is missing in docs\/05-build-plan\.md/);
    assert.match(step.how, /Add the heading "## Objective"/);
    await box.edit(PLAN, "## Tasks", "## Objective\n\nN/A\n\n## Tasks");
    assert.equal((await box.json("next")).ready, true);
  }));

test("a ready plan gives the first task that can start, with all that belongs to it", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Calendar | FR-001 | None | Done |", "| BP-002 | Cancel button | FR-002 | BP-003 | TODO |", "| BP-003 | Booking form | FR-001 | bp-1 | In progress |");
    const out = await box.ok("next");
    assert.match(out, /^1 of 3 tasks marked done\.\n\nNext task: BP-003: Booking form\nWhere: docs\/05-build-plan\.md, line \d+, status In progress\n\nFR-001 \(Must\): Book a slot\n {2}Done when: decided and written down\n/);
    assert.match(out, /\nTests that must pass \(docs\/06-qa-test-plan\.md\):\n {2}- TC-001: Book twice\. Expected: Refused\n\nProject commands:\n {2}- `npm test`\n/);
    assert.doesNotMatch(out, /FR-002|TC-002|Not ready/);
    assert.match(out, /Then run beforecode done BP-003\.\n$/);
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.task.id, step.task.file, step.requirements[0].id, step.tests[0].id, step.commands, step.progress], ["task", "BP-003", PLAN, "FR-001", "TC-001", ["`npm test`"], { done: 1, total: 3 }]);
    assert.match((await box.read(PLAN)).split("\n")[step.task.line - 1]!, /^\| BP-003 /);
  }));

test("--task gives a task before the plan is ready, with the open questions as a reminder", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Book a slot, Cancel a booking");
    await box.edit(PLAN, /\| BP-001 .*/, "| BP-001 | Calendar | FR-001 | TBD | TBD |");
    assert.equal((await box.json("next")).kind, "plan");
    const out = await box.ok("next", "--task");
    assert.match(out, /Next task: BP-001: Calendar\n/);
    assert.match(out, /Not decided yet, so ask before you build what depends on it:\n {2}- What user or business problem/);
    assert.match(out, /Nobody has written how to check FR-001\. Ask, then write it in the Acceptance Criteria column in docs\/04-prd\.md\./);
    assert.match(out, /No task names FR-002\. Put the id in the Requirement column of a task/);
    assert.match(out, /\nNot ready yet: /);
  }));

test("a requirement without a task gets one before anybody says that all is done", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Calendar | FR-001 | None | Done |", "| BP-002 | Cancel by phone | FR-002 | None | Cancelled |");
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.requirement.id, step.file], ["write-task", "FR-002", PLAN]);
    assert.match(await box.ok("next"), /Next: write a task for FR-002: Cancel a booking\nAdd a row to the task table in docs\/05-build-plan\.md\. Put FR-002 in its Requirement column\./);
    await box.edit(PRD, /(\| FR-002 \| Cancel a booking \|) Must/, "| FR-002 | Cancel a booking | Later");
    assert.equal((await box.json("next")).kind, "verify");
  }));

test("a plan without a task table says where the first task belongs", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Calendar | FR-001, FR-002 | None | TODO |");
    await box.edit(PLAN, /## Tasks[\s\S]*?(?=## Verification)/, "## Tasks\n\nWe build the calendar first, then the button.\n\n");
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.requirement.id], ["write-task", "FR-001"]);
    assert.match(step.how, /Add a table with the columns ID, Task, Requirement, Depends on and Status to docs\/05-build-plan\.md/);
  }));

test("when no task can start, next says why and chooses nothing", () =>
  Sandbox.use(async (box) => {
    const reason = async (...rows: string[]) => {
      const current = await box.read(PLAN);
      await box.write(PLAN, current.replace(/(?:\| BP-.*\n)+/, `${rows.join("\n")}\n`));
      const step = await box.json("next", "--task");
      assert.deepEqual([step.kind, "task" in step], ["blocked", false], JSON.stringify(step));
      return `${step.message}. ${step.how}`;
    };
    await readyPlan(box, "| BP-001 | Calendar | FR-001, FR-002 | None | TODO |");
    assert.match(await reason("| BP-001 | Calendar | FR-001, FR-002 | BP-777 | TODO |"), /BP-001 waits for BP-777, which does not exist\. Correct the "Depends on" cell of BP-001 in docs\/05-build-plan\.md, or add a row for BP-777/);
    assert.match(await reason("| BP-001 | A | FR-001 | BP-002 | TODO |", "| BP-002 | B | FR-002 | BP-001 | TODO |"), /these tasks wait for each other: BP-001 -> BP-002 -> BP-001\. Remove one/);
    assert.match(await reason("| BP-001 | A | FR-001, FR-002 | BP-002 | TODO |", "| BP-002 | TBD | FR-002 | None | TODO |"), /nobody has written what BP-002 is/);
    assert.match(await reason("| BP-001 | A | FR-001, FR-002 | BP-002 | TODO |", "| BP-002 | B | FR-002 | None | Dropped |"), /BP-002, which is not planned any more/);
    assert.match(await reason("| BP-001 | A | FR-001, FR-002 | None | Blocked, ask Ravi |"), /BP-001 has the status "Blocked, ask Ravi"/);
    assert.match(await reason("| BP-001 | A | FR-001 | BP-002 | TODO |", "| BP-002 | B | FR-002 | BP-002 | TODO |"), /wait for each other/);
  }));

test("when all tasks are done, next says what a person still has to check and claims nothing", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Calendar | FR-001, FR-002 | None | Done |");
    await box.edit(TESTS, /\| TC-002 .*\n/, "");
    const out = await box.ok("next");
    assert.match(out, /^1 of 1 task marked done\.\n\nNext: every written task is marked done, so check the result\nBeforeCode cannot tell whether the code works\. Run the project commands, go through the 1 test and check each acceptance criterion\.\n/);
    assert.match(out, /By hand: decided and written down/);
    assert.match(out, /Still open:\n {2}- No test names FR-002/);
    assert.doesNotMatch(out, /\b(?:finished|complete|proven|works\b(?!\. Run))/i);
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.tests.length, step.requirements.length], ["verify", 1, 2]);
  }));

test("a task for something that is not in v1 is left out", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Cancel button | FR-002 | None | TODO |", "| BP-002 | Calendar | FR-001 | None | TODO |");
    await box.edit(PRD, /(\| FR-002 \| Cancel a booking \|) Must/, "| FR-002 | Cancel a booking | Won't");
    assert.equal((await box.json("next", "--task")).task.id, "BP-002");
    await box.edit(PLAN, "| BP-002 | Calendar | FR-001 | None | TODO |", "| BP-002 | Calendar | FR-001 | None | Done |");
    assert.match(await box.ok("next", "--task"), /Not in v1, so left out: BP-001\./);
  }));

test("only a clear word means done", () => {
  const isDone = (status: string) => isMarkedDone({ status });
  for (const status of ["Done", "done.", "**DONE**", "✅", "✅ Done", "[x]", "Completed", "Done (PR 12)", "Done, 12 Dec", "Finished on Monday", "Done 12 Dec 2026", "Done, Dec 3rd", "Done 2026-12-12", "Done: v1.2", "Done #12", "Done 100%", "Merged", "Verified", "Merged in [PR 12](https://example.com/pull/12)", "Done and deployed", "Done (commit 3f2864e)", "🎉 Done!"]) assert.ok(isDone(status), status);
  for (const status of ["", "TBD", "TODO", "Not done", "Done?", "[ ] Done", "Almost done", "Done, except the login page", "Done by Friday", "In progress", "Doneish", "नहीं done", "Done (tests failing)", "Done, tests fail", "Done 50%", "Done: 50%", "Done 3/5", "Done - needs review", "Done - reopen", "Done (wip)", "~~Done~~", "Done ❌", "100%", "12 Dec", "PR 12", "- [ ] Done"]) assert.ok(!isDone(status), status);
});

test("a long plan is chosen from quickly", () => {
  const rows = Array.from({ length: 5_000 }, (_, index) => `| BP-${index + 1} | Part ${index} | FR-001 | ${index ? `BP-${index}` : "None"} | ${index < 4_999 ? "Done" : "TODO"} |`);
  const files = new Map([
    ["prd.md", "| ID | Requirement | Priority | Acceptance Criteria |\n|---|---|---|---|\n| FR-001 | Book a slot | Must | In 3 taps |\n"],
    ["build-plan.md", `| ID | Task | Requirement | Depends on | Status |\n|---|---|---|---|---|\n${rows.join("\n")}\n`]
  ]);
  const registry = new Registry([]);
  const trace = traceProject([{ template: "prd", file: "prd.md" }, { template: "build-plan", file: "build-plan.md" }], files);
  const audit = { ready: true, trace, scope: { build: trace.requirements, undecided: [], unclear: [] }, problems: [], gaps: [], questions: [], documents: [] } as unknown as ProjectAudit;
  const started = Date.now();
  const step = nextStep({ audit, files, commands: [], hasContext: true, unknownType: null, template: (name) => registry.template(name), path: (name) => name });
  assert.equal(step.message, "BP-5000: Part 4999");
  assert.ok(Date.now() - started < 3_000, `${Date.now() - started} ms`);
});

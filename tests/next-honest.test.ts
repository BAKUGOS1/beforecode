import assert from "node:assert/strict";
import test from "node:test";
import { traceProject } from "../src/core/trace.js";
import { Project } from "../src/workspace/project.js";
import { Sandbox } from "./helpers.js";

const CONTEXT = "docs/00-project-context.md";
const PRD = "docs/04-prd.md";
const PLAN = "docs/05-build-plan.md";
const TESTS = "docs/06-qa-test-plan.md";

/** A plan that is ready, with two requirements and these rows in the task table. */
async function readyPlan(box: Sandbox, ...rows: string[]): Promise<void> {
  await box.ok("start", "--type", "small", "--name", "Walks", "--idea", "A log of dog walks", "--features", "Add a walk, See the walks of the last seven days");
  await box.finish();
  await setTasks(box, ...rows);
}

async function setTasks(box: Sandbox, ...rows: string[]): Promise<void> {
  await box.write(PLAN, (await box.read(PLAN)).replace(/(\| ID \| Task .*\n\|[-|]+\n)(?:\|.*\n)+/, (_, head) => `${head}${rows.join("\n")}\n`));
}

test("a feature with other words gets a task of its own, although the old one is done", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001 | None | Done |", "| BP-002 | List of seven days | FR-002 | None | Done |");
    await box.edit(CONTEXT, "See the walks of the last seven days", "See the walks of the last month");
    let step = await box.json("next");
    assert.deepEqual([step.reason, step.how], ["sync", "Run beforecode sync."]);
    await box.ok("sync");
    step = await box.json("next");
    assert.match(step.message, /FR-002 "See the walks of the last seven days" is still Must/);
    assert.match(step.how, /^Set the priority of FR-002 to Won't in docs\/04-prd\.md, or delete the row if no task or test names it\./);
    await box.edit(PRD, "| FR-002 | See the walks of the last seven days | Must |", "| FR-002 | See the walks of the last seven days | Won't |");
    step = await box.json("next");
    assert.deepEqual([step.kind, step.requirement?.id, step.requirement?.text], ["write-task", "FR-003", "See the walks of the last month"], JSON.stringify(step));
  }));

test("nobody hears that all is done while a new feature has no requirement or no task", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001, FR-002 | None | Done |");
    assert.equal((await box.json("next")).kind, "verify");
    await box.edit(CONTEXT, "- Add a walk\n", "- Add a walk\n- Export the walks as CSV\n");
    for (const args of [["next"], ["next", "--task"]]) {
      const step = await box.json(...args);
      assert.deepEqual([step.kind, step.reason, step.ready], ["plan", "sync", true], args.join(" "));
    }
    const project = await Project.open({ cwd: box.cwd });
    assert.deepEqual([(await project.next()).kind, (await project.next({ task: true })).kind], ["plan", "plan"], "the library knows it without the command");
    // A task that can start stays the answer for whoever asked for a task.
    await setTasks(box, "| BP-001 | Form | FR-001, FR-002 | None | TODO |");
    assert.deepEqual([(await box.json("next")).kind, (await box.json("next", "--task")).kind], ["plan", "task"]);
    assert.match(await box.ok("done", "BP-001"), /\n\nNext: .*docs\/04-prd\.md.* out of date\. Run beforecode next to see how\./);

    await box.ok("sync");
    assert.equal((await box.json("next")).requirement.text, "Export the walks as CSV");
    // Sync does not add a row again that somebody deleted.
    await box.edit(PRD, /\| FR-003 .*\n/, "");
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.reason, step.file], ["plan", "contradiction", PRD]);
    assert.match(step.message, /no row in docs\/04-prd\.md for Export the walks as CSV/);
  }));

test("a Should requirement without a task is named before the work ends", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001 | None | Done |");
    await box.edit(PRD, "| See the walks of the last seven days | Must |", "| See the walks of the last seven days | Should |");
    assert.match(await box.ok("next"), /Still open:\n {2}- No task names FR-002\. Ask whether v1 needs it, then write a task or set the priority to Later\./);
  }));

test("a status with a doubt does not release the next task, and the reason is shown", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001 | None | Done (tests failing) |", "| BP-002 | List | FR-002 | BP-001 | TODO |");
    const out = await box.ok("next");
    assert.match(out, /Next task: BP-001: Form\n/);
    assert.match(out, /The status "Done \(tests failing\)" leaves a doubt, so it does not count as done\. Ask whether it is finished\./);
    assert.match(await box.ok("done", "BP-001"), /Next task: BP-002: List\./);
  }));

test("every part of a Depends on cell is a task, nothing, or kept for the reader", () => {
  const needs = (cell: string, ...ids: string[]) => {
    const rows = [...ids.map((id) => `| ${id} | Work | FR-001 | None | TODO |`), `| X-9 | Last | FR-001 | ${cell} | TODO |`];
    const files = new Map([["build-plan.md", `| ID | Task | Requirement | Depends on | Status |\n|---|---|---|---|---|\n${rows.join("\n")}\n`]]);
    const { dependsOn, unclearNeeds } = traceProject([{ template: "build-plan", file: "build-plan.md" }], files).tasks.at(-1)!;
    return [dependsOn, unclearNeeds];
  };
  assert.deepEqual(needs("1, Task 2 and #3", "1", "2", "3"), [["1", "2", "3"], []]);
  assert.deepEqual(needs("task 1", "Task 1"), [["Task 1"], []]);
  assert.deepEqual(needs("Login", "Login"), [["Login"], []]);
  assert.deepEqual(needs("T-1 to T-3", "T-1", "T-2", "T-3"), [["T-1", "T-2", "T-3"], []]);
  assert.deepEqual(needs("BP-1 (the API)", "BP-001"), [["BP-001"], []]);
  assert.deepEqual(needs("BP-777", "BP-001"), [["BP-777"], []], "a problem of the audit already");
  assert.deepEqual(needs("T-1, T-9 and the logo", "T-1"), [["T-1"], ["T-9", "the logo"]]);
  assert.deepEqual(needs("TBD", "T-1"), [[], ["TBD"]]);
  assert.deepEqual(needs("None, but see T-1", "T-1"), [["T-1"], []]);
  for (const cell of ["", "-", "–", "None", "none yet", "N/A", "No", "Nothing"]) assert.deepEqual(needs(cell, "T-1"), [[], []], cell);
});

test("next waits for a task with a number as its id and asks about what it cannot read", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| 1 | Database | FR-001 | None | Blocked |", "| 2 | Page | FR-002 | 1 | TODO |");
    const step = await box.json("next");
    assert.deepEqual([step.kind, step.waiting[0].id], ["blocked", "1"]);
    await setTasks(box, "| T-1 | Page | FR-001, FR-002 | T-9 | TODO |");
    assert.match(await box.ok("next"), /"Depends on" says "T-9", and that names no task here\. Ask before you start\./);
  }));

test("without project commands, next does not ask to run them and says where they belong", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001, FR-002 | None | TODO |");
    await box.edit(CONTEXT, /## Commands[\s\S]*?\n- .*/, "## Commands\n\n- TBD");
    const out = await box.ok("next", "--task");
    assert.match(out, /No project commands are written yet\. When the project has them, add them below "Commands" in docs\/00-project-context\.md and run beforecode sync\./);
    assert.match(out, /Build only this\. Run the project and check the acceptance criteria\./);
    await box.edit(CONTEXT, "## Commands\n\n- TBD", "## Commands\n\n- `npm test`");
    assert.doesNotMatch(await box.ok("next", "--task"), /No project commands|Run the project and/);
  }));

test("a linked test shows its expected result", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001, FR-002 | None | TODO |");
    await box.edit(TESTS, /\| TC-001 .*\n/, "| TC-001 | FR-001 | Tap Add walk with no network | A clear error, nothing lost | High |\n| TC-002 | FR-002 | Open the list. | TBD | High |\n");
    assert.match(await box.ok("next", "--task"), /\nTests that must pass \(docs\/06-qa-test-plan\.md\):\n {2}- TC-001: Tap Add walk with no network\. Expected: A clear error, nothing lost\n {2}- TC-002: Open the list\. Expected: TBD\n/);
    assert.equal((await box.json("next", "--task")).tests[0].expected, "A clear error, nothing lost");
  }));

test("the done command that next prints works, and an id for two tasks is named before the work starts", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| Task 1 | Page | FR-001, FR-002 | None | TODO |");
    assert.match(await box.ok("next"), /Then run beforecode done "Task 1"\.\n$/);
    await box.ok("done", "Task 1");
    await setTasks(box, "| BP-001 | Page | FR-001 | None | TODO |", "| BP-1 | List | FR-002 | None | TODO |");
    assert.match(await box.ok("next"), /BP-001 is the id of 2 tasks\. Give each an id of its own first, or beforecode done cannot tell them apart\./);
  }));

test("requirements in the person's own words still get their tasks first", () =>
  Sandbox.use(async (box) => {
    await readyPlan(box, "| BP-001 | Form | FR-001 | None | Done |");
    await box.edit(PRD, "| See the walks of the last seven days |", "| Weekly overview |");
    assert.equal((await box.json("next")).requirement.text, "Weekly overview");
    await setTasks(box, "| BP-001 | Form | FR-001, FR-002 | None | Done |");
    assert.match((await box.json("next")).how, /use the same words for both|use the same words in docs\/00-project-context\.md and in its row/);
  }));

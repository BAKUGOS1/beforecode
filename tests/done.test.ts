import assert from "node:assert/strict";
import test from "node:test";
import { markDone } from "../src/core/done.js";
import { traceProject } from "../src/core/trace.js";
import { Project } from "../src/workspace/project.js";
import { Sandbox } from "./helpers.js";

const PLAN = "docs/05-build-plan.md";
const HEAD = "| ID | Task | Requirement | Depends on | Status |\n|---|---|---|---|---|\n";

/** Marks tasks done in one build plan and returns its new text. */
function mark(markdown: string, ...ids: string[]): string {
  const files = new Map([["build-plan.md", markdown]]);
  const trace = traceProject([{ template: "build-plan", file: "build-plan.md" }], files);
  return markDone(trace, files, ids, (name) => `docs/${name}`).files.get("build-plan.md")!;
}

async function planWith(box: Sandbox, ...rows: string[]): Promise<void> {
  await box.ok("start", "--type", "small", "--idea", "Court booking", "--features", "Book a slot");
  await box.edit(PLAN, /\| BP-001 .*/, rows.join("\n"));
}

test("only the status of that row changes, whatever stands around it", () => {
  const cases = [
    ["| BP-001 | Calendar | FR-001 | TBD | TODO |", "| BP-001 | Calendar | FR-001 | TBD | Done |"],
    ["|BP-001|Calendar|FR-001|TBD|TODO|  ", "|BP-001|Calendar|FR-001|TBD|Done|  "],
    ["| BP-001 | A \\| B | FR-001 |   | In progress   |", "| BP-001 | A \\| B | FR-001 |   | Done   |"],
    ["  | BP-001 | A <!-- x | y --> | FR-001 | | TODO <!-- ask Ravi --> |", "  | BP-001 | A <!-- x | y --> | FR-001 | | Done <!-- ask Ravi --> |"],
    ["| BP-001 | $& A | FR-001 | TODO | TODO", "| BP-001 | $& A | FR-001 | TODO | Done"],
    ["| BP-001 | Calendar | FR-001 | TBD | |", "| BP-001 | Calendar | FR-001 | TBD | Done |"],
    ["| BP-001 | Calendar | FR-001 |", "| BP-001 | Calendar | FR-001 |  | Done |"]
  ];
  for (const [before, after] of cases) {
    const around = (row: string) => `# Plan\r\n\n${HEAD}| BP-002 | TODO | FR-001 | BP-001 | TODO |\r\n${row}\r\n| BP-003 | x | FR-001 | BP-001 | TODO |\n\nBP-001 is TODO\n`;
    assert.equal(mark(around(before!), "bp-1"), around(after!), before);
  }
});

test("the Status column may stand anywhere, and several ids count once each", () => {
  const head = "| Status | Task ID | Task |\n|---|---|---|\n";
  assert.equal(mark(`${head}| TODO | T-1 | A |\n| TODO | T-2 | B |\n| TODO | T-3 | C |\n`, "T-1", "t1", "T-03"), `${head}| Done | T-1 | A |\n| TODO | T-2 | B |\n| Done | T-3 | C |\n`);
});

test("a row that a comment cuts apart is not touched", () => {
  assert.throws(() => mark(`${HEAD}| BP-001 | Calendar | FR-001 | TBD <!-- | x\n--> | TODO |\n`, "BP-001"), /cannot be changed safely/);
});

test("beforecode done marks a task, keeps a backup and names the next one", () =>
  Sandbox.use(async (box) => {
    await planWith(box, "| BP-001 | Calendar | FR-001 | None | TODO |", "| BP-002 | Form | FR-001 | BP-001 | TODO |");
    const before = await box.read(PLAN);
    assert.match(await box.ok("done", "bp-1", "--dry-run"), /^Would mark BP-001 done: Calendar\nWould update docs\/05-build-plan\.md\nDry run: nothing was written\.\n\nNext task: BP-002: Form\./);
    assert.equal(await box.read(PLAN), before);
    const out = await box.ok("done", "bp-1");
    assert.match(out, /^Marked BP-001 done: Calendar\nUpdated docs\/05-build-plan\.md\nOld versions saved in (\S+)\n\nNext task: BP-002: Form\. Run beforecode next --task to see its requirement and tests\./);
    assert.equal(await box.read(PLAN), before.replace("| None | TODO |", "| None | Done |"));
    const backup = /saved in (\S+)/.exec(out)![1]!;
    assert.equal(await box.read(`${backup}/${PLAN}`), before);
    const data = await box.json("done", "BP-002");
    assert.deepEqual([data.done, data.next.kind], [["BP-002"], "verify"]);
  }));

test("a note in the Status cell is shown before it is gone", () =>
  Sandbox.use(async (box) => {
    await planWith(box, "| BP-001 | Calendar | FR-001 | None | In progress, see branch api-setup (Ravi) |", "| BP-002 | Form | FR-001 | None | **In progress** |", "| BP-003 | List | FR-001 | None |  |");
    const { replaced } = await box.json("done", "BP-001", "BP-002", "BP-003", "--dry-run");
    assert.deepEqual(replaced, [{ id: "BP-001", status: "In progress, see branch api-setup (Ravi)" }]);
    assert.match(await box.ok("done", "BP-001", "BP-002"), /\nThe status of BP-001 was: "In progress, see branch api-setup \(Ravi\)"\nUpdated /);
  }));

test("a wrong id changes nothing and says what to do", () =>
  Sandbox.use(async (box) => {
    await planWith(box, "| BP-001 | Calendar | FR-001 | None | TODO |", "| BP-002 | Form | FR-001 | BP-001 | Done |", "| BP-003 | TBD | TBD | TBD | TBD |");
    const before = await box.read(PLAN);
    const fail = async (code: number, message: RegExp, ...ids: string[]) => {
      const result = await box.run("done", ...ids);
      assert.equal(result.code, code, result.err);
      assert.match(result.err, message);
      assert.equal(await box.read(PLAN), before);
    };
    await fail(2, /Which task is done\?/);
    await fail(2, /There is no task BP-009\.\n(?:Did you mean|The tasks are)/, "BP-001", "BP-009");
    await fail(2, /FR-001 is a requirement and not a task\.\nIts tasks: BP-001, BP-002\./, "fr-1");
    await fail(2, /BP-003 says nothing yet in docs\/05-build-plan\.md, line \d+\./, "BP-003");
    await fail(1, /BP-002 is already marked done in docs\/05-build-plan\.md\./, "BP-001,BP-002");
  }));

test("an id for two tasks and a table without a Status column are clear errors", () =>
  Sandbox.use(async (box) => {
    await planWith(box, "| BP-001 | Calendar | FR-001 | None | TODO |");
    await box.ok("add", "implementation-plan");
    await box.edit("docs/implementation-plan.md", /\| BP-001 .*/, "| BP-1 | Form | FR-001 | None | Me | TODO |");
    const twice = await box.run("done", "BP-001");
    assert.deepEqual([twice.code, /BP-001 is the id of more than one task: docs\/05-build-plan\.md, line \d+ and docs\/implementation-plan\.md, line \d+\./.test(twice.err)], [1, true], twice.err);
    await box.edit("docs/implementation-plan.md", "| BP-1 |", "| BP-2 |");
    await box.edit("docs/implementation-plan.md", "| Status |", "| State |");
    const { error } = await box.json("done", "BP-002");
    assert.deepEqual([error.code, error.message], ["NO_STATUS_COLUMN", "The task table in docs/implementation-plan.md has no Status column."]);
  }));

test("a plan that changed in the meantime is not overwritten", () =>
  Sandbox.use(async (box) => {
    await planWith(box, "| BP-001 | Calendar | FR-001 | None | TODO |");
    const project = await Project.open({ cwd: box.cwd });
    await box.edit(PLAN, "Calendar", "Calendar with weeks");
    await assert.rejects(project.done(["BP-001"]), { code: "FILE_CHANGED" });
    assert.match(await box.read(PLAN), /Calendar with weeks \| FR-001 \| None \| TODO/);
  }));

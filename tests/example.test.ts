import assert from "node:assert/strict";
import { cp, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { parseContextDocument } from "../src/core/context.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { Sandbox } from "./helpers.js";

// The finished example shows what a good plan looks like, so it has to pass our own check.

const EXAMPLE = join(PACKAGE_ROOT, "examples", "saas-crm-pro");

/** Every file by its path, so a new, changed or deleted file is noticed. */
async function snapshot(folder: string): Promise<Record<string, string>> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
  return Object.fromEntries(await Promise.all(paths.map(async (path) => [path.slice(folder.length + 1).replaceAll("\\", "/"), await readFile(path, "utf8")] as const)));
}

/** "BP-001 to BP-003, BP-019" names four ids, and "the tests of BP-003" names one of them again. */
function idsIn(text: string): string[] {
  const ids = [...text.matchAll(/([A-Z]{2}-)(\d{3})(?: to \1(\d{3}))?/g)].flatMap(([, prefix, first, last = first]) =>
    Array.from({ length: Number(last) - Number(first) + 1 }, (_, step) => prefix + String(Number(first) + step).padStart(3, "0")));
  return [...new Set(ids)];
}

async function useCopy(work: (box: Sandbox) => Promise<void>): Promise<void> {
  await Sandbox.use(async (box) => {
    await cp(EXAMPLE, box.cwd, { recursive: true });
    await work(box);
  });
}

test("the finished example passes the strict check", () =>
  useCopy(async (box) => {
    const { code, out, err } = await box.run("check", "--strict");
    assert.equal(code, 0, out + err);
    assert.equal((await box.json("check")).score, 100);
  }));

test("sync and handoff have nothing to change in the finished example", () =>
  useCopy(async (box) => {
    const before = await snapshot(box.cwd);
    await box.ok("sync");
    await box.ok("handoff");
    assert.deepEqual(await snapshot(box.cwd), before, "Run beforecode sync and beforecode handoff in examples/saas-crm-pro.");
  }));

test("every requirement of the finished example has criteria, a test and a task", () =>
  useCopy(async (box) => {
    const { requirements } = await box.json("trace");
    assert.ok(requirements.length >= 7);
    assert.deepEqual(requirements.filter((item: any) => !item.criteria || !item.tests.length || !item.tasks.length), []);
  }));

test("every test and task of the finished example has a phase, and no task waits for a later one", () =>
  useCopy(async (box) => {
    const { tests, tasks } = await box.json("trace");
    const plan = await box.read("docs/11-implementation-plan.md");
    const phases = plan.split("\n").filter((line) => /^\| \d\. /.test(line)).map(idsIn);
    const phaseOf = (id: string) => phases.findIndex((ids) => ids.includes(id));
    assert.deepEqual(phases.flat().sort(), [...tasks.map((task: any) => task.id), ...tests.map((item: any) => item.id)].sort());
    for (const { id, dependsOn } of tasks) for (const need of dependsOn) assert.ok(phaseOf(need) <= phaseOf(id), `${id} waits for ${need}`);
  }));

test("the idea file of the finished example still gives the scope of its plan", () =>
  Sandbox.use(async (box) => {
    await cp(join(EXAMPLE, "idea.md"), join(box.cwd, "idea.md"));
    const { context } = await box.json("start", "--from", "idea.md");
    const plan = parseContextDocument(await readFile(join(EXAMPLE, "docs", "00-project-context.md"), "utf8"));
    // The deadline, the AI mode and the commands are not in the idea file. They were decided later.
    assert.deepEqual(context, { ...plan, deadline: "", aiMode: "", commands: [] });
  }));

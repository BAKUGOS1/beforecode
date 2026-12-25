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

test("the idea file of the finished example still gives the scope of its plan", () =>
  Sandbox.use(async (box) => {
    await cp(join(EXAMPLE, "idea.md"), join(box.cwd, "idea.md"));
    const { context } = await box.json("start", "--from", "idea.md");
    const plan = parseContextDocument(await readFile(join(EXAMPLE, "docs", "00-project-context.md"), "utf8"));
    // The deadline, the AI mode and the commands were added later, by hand.
    assert.deepEqual(context, { ...plan, deadline: "", aiMode: "", commands: [] });
  }));

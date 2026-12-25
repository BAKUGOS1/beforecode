import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { Project } from "../src/workspace/project.js";
import { Sandbox } from "./helpers.js";

/** The settings as each version wrote them. */
const SETTINGS = {
  "0.1.0": { version: "0.1.0", projectName: "Desk", projectType: "saas", docsPath: "docs" },
  "0.3.0": { schema: 1, projectName: "Desk", projectType: "saas", docsPath: "docs" }
};

test("start keeps the project type of a plan that has no context file yet", async () => {
  for (const [version, settings] of Object.entries(SETTINGS)) {
    await Sandbox.use(async (box) => {
      await box.write(".beforecoderc.json", JSON.stringify(settings));
      const folder = join(PACKAGE_ROOT, "tests", "fixtures", "0.1.0");
      for (const name of await readdir(folder)) await box.write(`docs/${name}`, await readFile(join(folder, name), "utf8"));
      assert.match(await box.ok("start", "--idea", "Shared support inbox"), /^Project: Desk\nType: SaaS product \(kept from the plan that is here\. To change it, edit Project Type/, version);
      assert.match(await box.read("docs/00-project-context.md"), /## Project Type\n\nsaas\n/);
      assert.equal(JSON.parse(await box.read(".beforecoderc.json")).projectType, "saas");
      assert.equal((await box.json("check")).type, "saas");
      assert.match(await box.ok("start", "--idea", "x", "--type", "crm", "--force"), /Type: CRM or operations system\n/, "--type still wins");
    });
  }
});

const OLD_AGENTS = `# AGENTS.md

## Project

Desk & more

## Project type

saas

## Source of truth

Read the approved documents in \`docs/\` before changing code.

## Required workflow

1. Inspect the repository.
2. Read product and technical docs.
3. Map work to requirements.
4. Keep changes inside the requested scope.
5. Run available checks.
6. Report what changed, how it was verified, and what remains.

## Approval required

Ask before destructive data changes, production deployment, new external services, permission changes, or undocumented scope expansion.
`;
const OLD_HANDOFF = `# AI Handoff

## Project

Desk & more

## Project type

saas

## Documents

Use \`docs/\` as the source-of-truth folder.

## Build instruction

Implement only the current approved scope. If requirements conflict, stop and report the conflict before coding.

## Verification

After implementation, report tests run, files changed, risks, and any requirement that could not be completed.
`;

test("the handoff files of 0.1 are replaced when nobody has edited them, and kept when somebody has", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Shared support inbox");
    await box.write("AGENTS.md", OLD_AGENTS.replaceAll("\n", "\r\n"));
    await box.write("docs/ai-handoff.md", OLD_HANDOFF);
    assert.match((await box.json("doctor")).nextSteps.at(-1), /^Run beforecode handoff before/);
    const { backup, skipped } = await box.json("handoff");
    assert.deepEqual(skipped, []);
    assert.match(await box.read("AGENTS.md"), /^# AGENTS\.md\n\n<!-- beforecode:handoff/);
    assert.match(await box.read("docs/ai-handoff.md"), /^# AI Handoff\n\n<!-- beforecode:handoff/);
    assert.equal(await box.read(`${backup}/AGENTS.md`), OLD_AGENTS.replaceAll("\n", "\r\n"));
    await box.write("AGENTS.md", `${OLD_AGENTS}\nUse tabs.\n`);
    assert.match(await box.ok("handoff"), /Kept AGENTS\.md: it has your own text/);
  }));

test("the interview offers the saved project type", () =>
  Sandbox.use(async (box) => {
    await box.write(".beforecoderc.json", JSON.stringify(SETTINGS["0.1.0"]));
    const { out, code, err } = await box.answer(["", "Shared inbox", "", "", "", "", "", "", "", "", ""], "start");
    assert.equal(code, 0, err);
    assert.match(out, /Project type \[saas\]: /);
    assert.match(await box.read("docs/00-project-context.md"), /## Project Type\n\nsaas\n/);
  }));

test("the library and the command name the same next step while an answer waits for sync", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--idea", "A tool to share work", "--problem", "Work gets lost", "--users", "owners", "--type", "small");
    await box.edit("docs/01-open-questions.md", /(?<=question:features -->\n {2}- Answer:) TBD/, " Login, Reports");
    const step = await (await Project.open({ cwd: box.cwd })).next();
    assert.deepEqual([step.kind, step.how], ["plan", "Run beforecode sync."]);
    const { ok, root, ready, score, outdated, ...printed } = await box.json("next");
    assert.deepEqual(printed, JSON.parse(JSON.stringify(step)));
  }));

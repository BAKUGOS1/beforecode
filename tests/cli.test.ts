import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it as test } from "node:test";
import { Sandbox } from "./helpers.js";

const EXAMPLE = ["start", "--name", "Client Portal", "--type", "saas", "--idea", "Portal for service businesses", "--features", "login, messages"];

describe("command line", { concurrency: 8 }, () => {
  test("start writes the context, the questions and every document", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      assert.deepEqual((await box.list("docs")).slice(0, 5), ["00-project-context.md", "01-open-questions.md", "03-project-brief.md", "04-research-report.md", "05-prd.md"]);
      assert.match(await box.read("docs/05-prd.md"), /FR-002 \| messages/);
      const config = JSON.parse(await box.read(".beforecoderc.json"));
      assert.deepEqual([config.schema, config.projectName, config.projectType, config.docsPath], [1, "Client Portal", "saas", "docs"]);
    }));

  test("a new project is not ready, and all commands agree on the number", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      const [check, score, doctor] = [await box.json("check"), await box.json("score"), await box.json("doctor")];
      assert.ok(score.score < 30, `score was ${score.score}`);
      assert.deepEqual([check.score, doctor.score], [score.score, score.score]);
      assert.equal(doctor.ready, false);
    }));

  test("empty files score zero", () =>
    Sandbox.use(async (box) => {
      for (const name of ["project-brief", "prd", "build-plan", "qa-test-plan"]) await box.write(`docs/${name}.md`, "");
      assert.equal((await box.json("score", "--type", "small")).score, 0);
    }));

  test("a finished plan is ready, and one open question is enough to change that", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "A tiny notes app for students");
      for (const name of await box.list("docs")) {
        if (name === "00-project-context.md") continue;
        const text = await box.read(`docs/${name}`);
        await box.write(`docs/${name}`, text.replaceAll("[ ]", "[x]").replaceAll("TBD", "decided and written down"));
      }
      const done = await box.json("doctor");
      assert.deepEqual([done.score, done.ready], [100, true]);
      await box.edit("docs/01-open-questions.md", "[x]", "[ ]");
      await box.edit("docs/01-open-questions.md", /Answer: .*/, "Answer: TBD");
      assert.equal((await box.json("doctor")).ready, false);
    }));

  test("--min-score decides the exit code", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      assert.equal((await box.run("check", "--min-score", "0")).code, 0);
      assert.equal((await box.run("score", "--min-score", "90")).code, 1);
      assert.equal((await box.json("doctor", "--min-score", "90")).ok, false);
      assert.equal((await box.run("score", "--min-score", "lots")).code, 2);
    }));

  test("following the doctor's advice adds only the missing document", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      const before = await box.list("docs");
      await rm(join(box.cwd, "docs", "05-prd.md"));
      assert.match(await box.ok("doctor"), /Run beforecode init to add 1 missing document/);
      await box.ok("init");
      assert.deepEqual(await box.list("docs"), before);
      assert.match(await box.read("docs/05-prd.md"), /Portal for service businesses/);
    }));

  test("sync carries context edits over and leaves hand-written text alone", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/05-prd.md", "- TBD", "- My own goal for this product");
      await box.edit("docs/00-project-context.md", "## Problem\n\nTBD", "## Problem\n\nClients lose track of work");
      await box.edit("docs/00-project-context.md", "- messages", "- messages\n- invoices");
      assert.match(await box.ok("doctor"), /Run beforecode sync/);

      const preview = await box.json("sync", "--dry-run");
      assert.ok(preview.changes.length > 0);
      assert.doesNotMatch(await box.read("docs/05-prd.md"), /invoices/);

      const result = await box.json("sync");
      const prd = await box.read("docs/05-prd.md");
      assert.match(prd, /Clients lose track of work/);
      assert.match(prd, /FR-003 \| invoices/);
      assert.match(prd, /My own goal for this product/);
      assert.match(await box.read(`${result.backup}/docs/05-prd.md`), /My own goal/);
      assert.match(await box.read("docs/01-open-questions.md"), /\[x\] What user or business problem/);
      assert.match(await box.ok("sync"), /already up to date/);
    }));

  test("renaming the project in the context updates the config", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/00-project-context.md", "Client Portal", "Portal Two");
      await box.edit("docs/00-project-context.md", "\nsaas\n", "\ncrm\n");
      assert.match(await box.ok("sync"), /Missing documents: business-requirements, srs/);
      const config = JSON.parse(await box.read(".beforecoderc.json"));
      assert.deepEqual([config.projectName, config.projectType], ["Portal Two", "crm"]);
    }));

  test("start never replaces a context by accident, and --force keeps a backup", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/05-prd.md", "- TBD", "- HAND WORK");
      const refused = await box.run("start", "--idea", "Something else");
      assert.equal(refused.code, 1);
      assert.match(refused.err, /already has a context/);
      const { backup } = await box.json("start", "--idea", "Something else", "--type", "saas", "--force");
      assert.doesNotMatch(await box.read("docs/05-prd.md"), /HAND WORK/);
      assert.match(await box.read(`${backup}/docs/05-prd.md`), /HAND WORK/);
      assert.equal(await box.read(".beforecode/.gitignore"), "backups/\n");
    }));

  test("a dry run writes nothing", () =>
    Sandbox.use(async (box) => {
      assert.match(await box.ok(...EXAMPLE, "--dry-run"), /Would create docs\/05-prd\.md/);
      await box.ok("init", "--type", "saas", "--dry-run");
      await box.ok("add", "--dry-run", "prd");
      await box.ok("handoff", "--dry-run");
      assert.deepEqual(await box.list(), []);
    }));

  test("an idea file can be relative or absolute", () =>
    Sandbox.use(async (box) => {
      await box.write("notes/idea.md", "# LeadDesk\n\nTracks leads and deals.\n");
      const result = await box.json("start", "--from", join(box.cwd, "notes", "idea.md"), "--dry-run");
      assert.deepEqual([result.context.projectName, result.context.projectType], ["LeadDesk", "crm"]);
      await box.ok("start", "--from", "notes/idea.md");
      assert.match((await box.run("start", "--from", "nope.md", "--force")).err, /does not exist: nope\.md/);
    }));

  test("the interview works, and stopping it writes nothing", () =>
    Sandbox.use(async (box) => {
      const stopped = await box.answer(["Demo"], "start");
      assert.equal(stopped.code, 1);
      assert.match(stopped.err, /Nothing was written/);
      assert.deepEqual(await box.list(), []);
      const done = await box.answer(["Demo", "Android habit tracker", "students", "", "", "streaks, reminders", "", "", "", ""], "start");
      assert.equal(done.code, 0, done.err);
      assert.match(done.out, /Mobile app \(guessed from "android"/);
      assert.match(await box.read("docs/00-project-context.md"), /- streaks\n- reminders/);
    }));

  test("start without a terminal explains what to do", () =>
    Sandbox.use(async (box) => {
      const { code, err } = await box.run("start");
      assert.equal(code, 1);
      assert.match(err, /--from idea\.md/);
    }));

  test("the handoff holds real facts and respects an existing AGENTS.md", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE, "--out", "payments");
      await box.write("AGENTS.md", "# House rules\n\nUse tabs.\n");
      assert.match(await box.ok("handoff"), /--merge/);
      assert.equal(await box.read("AGENTS.md"), "# House rules\n\nUse tabs.\n");
      await box.ok("handoff", "--merge");
      const agents = await box.read("AGENTS.md");
      assert.match(agents, /^# House rules\n\nUse tabs\.\n/);
      assert.match(agents, /### Build in v1\n\n- login\n- messages/);
      assert.match(agents, /### Do not build in v1\n\n- payments/);
      assert.match(agents, /What user or business problem/);
      await box.edit("docs/00-project-context.md", "- messages", "- messages\n- invoices");
      await box.ok("sync");
      assert.match(await box.read("AGENTS.md"), /- invoices/);
      assert.match(await box.ok("handoff"), /already up to date/);
    }));

  test("a v0.2 project keeps working and is not called ready", () =>
    Sandbox.use(async (box) => {
      await box.write(".beforecoderc.json", JSON.stringify({ projectName: "Old", projectType: "small", docsPath: "docs", createdBy: "beforecode", version: "0.2.0", workflow: "context-first", documents: ["04-prd.md"], theme: "mine" }));
      await box.write("docs/00-project-context.md", "# Project Context\n\n## Project Name\n\nOld\n\n## Raw Idea\n\nNotes app\n\n## Project Type\n\nsmall\n");
      await box.write("docs/01-open-questions.md", "# Open Questions\n\n## Product\n\n- What is the primary success metric for v1?\n");
      await box.write("docs/04-prd.md", "# Product Requirements Document\n\n## Source Context\n\nGenerated from docs/00-project-context.md. Do not invent missing requirements.\n\n## Goals\n\n- TBD — confirm goals from the source context.\n");
      const doctor = await box.json("doctor");
      assert.deepEqual([doctor.score, doctor.openQuestions], [0, 1]);
      await box.ok("init");
      const config = JSON.parse(await box.read(".beforecoderc.json"));
      assert.deepEqual([config.schema, config.theme, config.documents], [1, "mine", undefined]);
      assert.equal((await box.list("docs")).filter((name) => name.endsWith("prd.md")).length, 1);
    }));

  test("a custom pack adds types and templates without any code", () =>
    Sandbox.use(async (box) => {
      await box.ok("pack", "new", "./packs/health");
      assert.match(await box.ok("pack", "check", "./packs/health"), /health is valid: 1 template, 1 project type/);
      await box.ok("start", "--pack", "./packs/health", "--type", "health", "--idea", "Clinic diary", "--users", "nurses");
      assert.match(await box.read("docs/05-launch-notes.md"), /- nurses/);
      assert.match(await box.ok("list", "types"), /- health: My project type/);
      assert.deepEqual(JSON.parse(await box.read(".beforecoderc.json")).packs, ["./packs/health"]);

      await box.edit("packs/health/launch-notes.md", "{{block:users}}", "{{block:userz}}");
      assert.match((await box.run("pack", "check", "./packs/health")).err, /unknown placeholder \{\{block:userz\}\}/);
    }));

  test("a pack can come from an installed package", () =>
    Sandbox.use(async (box) => {
      await box.write("node_modules/@acme/pack/pack.json", JSON.stringify({ schema: 1, name: "acme", types: { shopfloor: { documents: ["prd"] } } }));
      assert.match(await box.ok("list", "types", "--pack", "@acme/pack"), /shopfloor/);
      assert.match((await box.run("list", "--pack", "not-there")).err, /npm install --save-dev not-there/);
      await box.write("packs/bad/pack.json", JSON.stringify({ schema: 1, name: "bad", types: { x: { documents: ["nope"] } } }));
      assert.match((await box.run("list", "--pack", "./packs/bad")).err, /unknown templates: nope/);
    }));

  test("nothing is ever written outside the project", async () => {
    const outside = await mkdtemp(join(tmpdir(), "beforecode-outside-"));
    try {
      await Sandbox.use(async (box) => {
        for (const docs of ["../out", outside, "."]) assert.match((await box.run("init", "--docs", docs)).err, /inside the project/, docs);
        await box.write(".beforecoderc.json", JSON.stringify({ docsPath: "../../out" }));
        assert.match((await box.run("init")).err, /inside the project/);
        await rm(join(box.cwd, ".beforecoderc.json"));
        await symlink(outside, join(box.cwd, "docs"), "junction");
        assert.match((await box.run("init")).err, /outside the project/);
        assert.deepEqual(await box.list(outside), []);
        assert.deepEqual(await box.list("docs"), []);
      });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test("broken settings and wrong usage give clear errors", () =>
    Sandbox.use(async (box) => {
      const fails = async (pattern: RegExp, code: number, ...args: string[]) => {
        const result = await box.run(...args);
        assert.match(result.err, pattern);
        assert.equal(result.code, code, args.join(" "));
      };
      await fails(/Did you mean "start"/, 2, "strat");
      await fails(/Did you mean --idea/, 2, "start", "--idae", "x");
      await fails(/Did you mean "saas"/, 1, "init", "--type", "sass");
      await fails(/Unexpected text: two/, 2, "add", "prd", "two");
      await fails(/Which document/, 2, "add");
      await fails(/Unknown project type: constructor/, 1, "init", "--type", "constructor");
      await fails(/no docs\/00-project-context\.md/, 1, "sync");
      await box.write(".beforecoderc.json", "{ nope");
      await fails(/not valid JSON/, 1, "check");
      await box.write(".beforecoderc.json", JSON.stringify({ schema: 9 }));
      await fails(/newer version/, 1, "check");
      await box.write(".beforecoderc.json", JSON.stringify({ projectType: 5 }));
      await fails(/"projectType" must be text/, 1, "check");
      const error = await box.json("check");
      assert.deepEqual([error.ok, error.error.code], [false, "CONFIG_INVALID"]);
    }));

  test("docs that is a file gives a clear error", () =>
    Sandbox.use(async (box) => {
      await writeFile(join(box.cwd, "docs"), "x");
      assert.match((await box.run("doctor")).err, /a folder was expected/);
      await mkdir(join(box.cwd, "plan", "prd.md"), { recursive: true });
      assert.equal((await box.run("check", "--docs", "plan")).code, 0);
    }));

  test("every command has help", () =>
    Sandbox.use(async (box) => {
      const { commands } = await box.json("help");
      assert.equal(commands.length, 10);
      for (const { name } of commands) {
        assert.match(await box.ok(name, "--help"), /Usage:/);
        assert.equal(await box.ok("help", name), await box.ok(name, "-h"));
      }
      assert.match(await box.ok("--version"), /^beforecode \d+\.\d+\.\d+/);
    }));
});

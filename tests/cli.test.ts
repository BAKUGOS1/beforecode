import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it as test } from "node:test";
import { Project } from "../src/index.js";
import { emptyContext } from "../src/core/context.js";
import { applyChanges } from "../src/workspace/files.js";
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
      await box.finish();
      const done = await box.json("doctor");
      assert.deepEqual([done.score, done.ready], [100, true]);
      await box.edit("docs/01-open-questions.md", /\[ \](.*metric.*\n  - Answer:).*/, "[ ] What is the main metric?\n  - Answer: TBD");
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
      assert.match(await box.ok("doctor"), /run beforecode sync/i);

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
      assert.match(await box.ok("sync"), /Missing documents: business-requirements\. /);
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
      const typed = await box.answer(["Demo", "Habits", "", "", "", "web app", "Mobile app", "", "", "", "", ""], "start", "--dry-run");
      assert.match(typed.out, /"web app" is not in the list/);
      assert.match(typed.out, /Type: Mobile app\n/);
      const done = await box.answer(["Demo", "Android habit tracker", "students", "", "", "", "streaks, reminders", "", "", "", ""], "start");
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
      assert.match(agents, /### Build in v1\n\n- FR-001 \(Must\): login\. Done when: TBD\n- FR-002 \(Must\): messages/);
      assert.match(agents, /### Do not build in v1\n\n- payments/);
      assert.match(agents, /What user or business problem/);
      await box.edit("docs/00-project-context.md", "- messages", "- messages\n- invoices");
      await box.ok("sync");
      assert.match(await box.read("AGENTS.md"), /- FR-003 \(Must\): invoices/);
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
        assert.deepEqual(await readdir(outside), []);
        await rm(join(box.cwd, "docs"), { recursive: true });
        await symlink(join(outside, "missing"), join(box.cwd, ".beforecode"), "junction");
        await box.write("docs/prd.md", "x");
        assert.match((await box.run("add", "prd", "--force")).err, /outside the project/);
        assert.deepEqual(await readdir(outside), []);
        assert.equal(await box.read("docs/prd.md"), "x");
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
      await fails(/Did you mean "saas"/, 2, "init", "--type", "sass");
      await fails(/Unexpected text: two/, 2, "add", "prd", "two");
      await fails(/Which document/, 2, "add");
      await fails(/Unknown project type: constructor/, 2, "init", "--type", "constructor");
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
      assert.equal(commands.length, 13);
      for (const { name } of commands) {
        assert.match(await box.ok(name, "--help"), /Usage:/);
        assert.equal(await box.ok("help", name), await box.ok(name, "-h"));
      }
      assert.match(await box.ok("--version"), /^beforecode \d+\.\d+\.\d+/);
    }));

  test("a plan is not ready while the context has gaps, and doctor points to that file", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Notes app");
      await box.write("docs/01-open-questions.md", (await box.read("docs/01-open-questions.md")).replaceAll("[ ]", "[x]"));
      for (const name of (await box.list("docs")).slice(2)) {
        await box.write(`docs/${name}`, (await box.read(`docs/${name}`)).replaceAll("TBD", "decided and written down"));
      }
      const doctor = await box.json("doctor");
      assert.deepEqual([doctor.score, doctor.ready, doctor.contextGaps], [100, false, ["Problem", "Target Users", "MVP Features"]]);
      assert.match(doctor.nextSteps[0], /Fill in Problem, Target Users, MVP Features in docs\/00-project-context\.md/);
    }));

  test("between 90 and 100 the plan is ready, but the message stays honest", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Notes app");
      await box.finish();
      await box.edit("docs/06-qa-test-plan.md", /## Exit Criteria[\s\S]*/, "## Exit Criteria\n\nAll tests pass on two phones. Limits: TBD\n");
      const result = await box.json("check");
      assert.ok(result.ready && result.score >= 90 && result.score < 100, String(result.score));
      assert.match(await box.ok("check"), /1 section is still unfinished/);
    }));

  test("optional documents do not change the score", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Notes app");
      const { score } = await box.json("check");
      await box.ok("add", "decision-record");
      assert.equal((await box.json("check")).score, score);
      await box.finish();
      await rm(join(box.cwd, "docs", "06-qa-test-plan.md"));
      assert.equal((await box.json("check")).ready, false);
    }));

  test("the score is rounded down", () =>
    Sandbox.use(async (box) => {
      await box.write("docs/project-brief.md", "# B\n\n## Goals\n\nReach one hundred clinics\n");
      assert.equal((await box.json("check", "--type", "small")).documents[0].score, 14);
    }));

  test("the project type in the context wins everywhere", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Notes app");
      await box.edit("docs/00-project-context.md", "\nsmall\n", "\nSaaS\n");
      const doctor = await box.json("doctor");
      assert.deepEqual([doctor.type, doctor.missing.length > 0], ["saas", true]);
      assert.ok(doctor.outdated.includes(".beforecoderc.json"));
      await box.ok("init");
      assert.deepEqual((await box.json("check")).missing, []);
      await box.edit("docs/00-project-context.md", "\nSaaS\n", "\nweb thing\n");
      assert.match(await box.ok("doctor"), /Fix the Project Type/);
      assert.doesNotMatch(await box.ok("doctor"), /Run beforecode sync/);
      assert.ok((await box.json("check")).contextGaps.includes("Project Type"));
    }));

  test("init and add never replace a document without --force", () =>
    Sandbox.use(async (box) => {
      await box.ok("init", "--type", "small");
      await box.write("docs/02-prd.md", "my own document");
      await box.ok("init");
      await box.ok("add", "prd");
      assert.equal(await box.read("docs/02-prd.md"), "my own document");
      await box.ok("add", "prd", "--force");
      assert.notEqual(await box.read("docs/02-prd.md"), "my own document");
    }));

  test("an edited plan inside AGENTS.md survives handoff and sync", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.ok("handoff");
      await box.edit("AGENTS.md", "### Rules", "### My rules\n\nAsk Mohit first.\n\n### Rules");
      await box.edit("docs/00-project-context.md", "- messages", "- invoices");
      assert.match(await box.ok("sync"), /AGENTS\.md: handoff/);
      assert.match(await box.ok("handoff", "--merge"), /you edited the plan inside it/);
      assert.match(await box.read("AGENTS.md"), /Ask Mohit first\./);
    }));

  test("handoff finds its own block again after an unclosed code fence", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.write("AGENTS.md", "# Rules\n\n```sh\nnpm test\n");
      assert.match(await box.ok("doctor"), /handoff --merge/);
      await box.ok("handoff", "--merge");
      await box.ok("handoff", "--merge");
      assert.equal((await box.read("AGENTS.md")).match(/## Project plan/g)!.length, 1);
      assert.doesNotMatch(await box.ok("doctor"), /beforecode handoff/);
    }));

  test("answers reach the AI agent as decisions", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/01-open-questions.md", /(metric.*\n  - Answer:) TBD/, "metric for v1? <!-- question:metric -->\n  - Answer: 50 paying clinics");
      await box.ok("handoff");
      assert.match(await box.read("AGENTS.md"), /### Decisions\n\n- .*metric.* \*\*50 paying clinics\*\*/);
    }));

  test("sync says when it cannot update a document", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.write("docs/05-prd.md", "# PRD\n\n## Problem\n\nMine\n");
      const output = await box.ok("sync");
      assert.match(output, /cannot update these parts[\s\S]*docs\/05-prd\.md/);
      await box.edit("docs/03-project-brief.md", /<!-- \/?beforecode:problem.*-->\n/, "");
      assert.match(await box.ok("doctor"), /Without markers[\s\S]*docs\/03-project-brief\.md: problem/);
      assert.doesNotMatch(output, /already up to date/);
    }));

  test("text that is not UTF-8 is never damaged", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      const path = join(box.cwd, "docs", "05-prd.md");
      const bytes = Buffer.concat([await readFile(path), Buffer.from([0xe9, 0x0a])]);
      await writeFile(path, bytes);
      await box.edit("docs/00-project-context.md", "- messages", "- invoices");
      const context = await box.read("docs/03-project-brief.md");
      assert.match((await box.run("sync")).err, /docs\/05-prd\.md is not saved as UTF-8/);
      assert.deepEqual(await readFile(path), bytes);
      assert.equal(await box.read("docs/03-project-brief.md"), context);
      assert.equal((await box.run("check")).code, 0);

      await writeFile(join(box.cwd, "idea.md"), Buffer.from("\uFEFF# LeadDesk\n\nTracks leads", "utf16le"));
      assert.equal((await box.json("start", "--from", "idea.md", "--force", "--dry-run")).context.projectName, "LeadDesk");
      await writeFile(join(box.cwd, "idea.md"), Buffer.from([0x43, 0xe9, 0x20, 0x61]));
      assert.match((await box.run("start", "--from", "idea.md", "--force")).err, /not saved as UTF-8/);
    }));

  test("when one file cannot be written, nothing changes", () =>
    Sandbox.use(async (box) => {
      await box.write("a.md", "old a");
      await mkdir(join(box.cwd, "folder", "b.md", "x"), { recursive: true });
      await box.write("folder/taken", "file");
      const changes = [
        { path: "new.md", content: "new", action: "create" as const },
        { path: "a.md", content: "new a", action: "update" as const },
        { path: "folder/taken/c.md", content: "c", action: "create" as const }
      ];
      await assert.rejects(applyChanges(box.cwd, changes));
      assert.equal(await box.read("a.md"), "old a");
      assert.deepEqual((await box.list()).filter((name) => /new|tmp/.test(name)), []);
      await assert.rejects(applyChanges(box.cwd, [changes[0]!, { path: "a.md", content: "x", action: "create" }]), /a\.md already exists/);
      assert.equal((await box.list()).includes("new.md"), false);
    }));

  test("a read-only document stops the run and everything is put back", { skip: process.platform !== "win32" && "only Windows refuses to replace a read-only file" }, () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/00-project-context.md", "- messages", "- invoices");
      const brief = await box.read("docs/03-project-brief.md");
      await chmod(join(box.cwd, "docs", "05-prd.md"), 0o444);
      const { err } = await box.run("sync");
      await chmod(join(box.cwd, "docs", "05-prd.md"), 0o666);
      assert.match(err, /Could not write docs\/05-prd\.md[\s\S]*All files are as they were before/);
      assert.equal(await box.read("docs/03-project-brief.md"), brief);
    }));

  test("file names may differ in capital letters", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await rename(join(box.cwd, "docs", "00-project-context.md"), join(box.cwd, "docs", "00-Project-Context.md"));
      await rename(join(box.cwd, "docs", "01-open-questions.md"), join(box.cwd, "docs", "01-Open-Questions.md"));
      assert.match((await box.run("start", "--idea", "x")).err, /already has a context: docs\/00-Project-Context\.md/);
      assert.ok((await box.json("doctor")).openQuestions > 0);
      await box.edit("docs/00-Project-Context.md", "## Problem\n\nTBD", "## Problem\n\nLost work");
      await box.ok("sync");
      assert.match(await box.read("docs/01-Open-Questions.md"), /\[x\]/);
      await box.ok("handoff");
      assert.match(await box.read("AGENTS.md"), /docs\/00-Project-Context\.md/);
    }));

  test("packs from a network path are refused", () =>
    Sandbox.use(async (box) => {
      for (const path of ["\\\\server\\share\\pack", "//server/share/pack"]) {
        await box.write(".beforecoderc.json", JSON.stringify({ packs: [path] }));
        assert.match((await box.run("check")).err, /network path/);
      }
    }));

  test("the advice for a new pack works in an existing plan", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.ok("pack", "new", "./packs/health");
      const refused = await box.run("init", "--pack", "./packs/health", "--type", "health");
      assert.match(refused.err, /run beforecode init --pack \.\/packs\/health/);
      await box.edit("docs/00-project-context.md", "\nsaas\n", "\nhealth\n");
      await box.ok("init", "--pack", "./packs/health");
      assert.equal((await box.json("check")).type, "health");
    }));

  test("an idea file may describe the type in its own words", () =>
    Sandbox.use(async (box) => {
      await box.write("idea.md", "Track visits\n\n## Type\n\nWeb tool for clinics\n");
      const { context } = await box.json("start", "--from", "idea.md", "--dry-run");
      assert.equal(context.projectType, "small");
      assert.match(context.idea, /Web tool for clinics/);
    }));

  test("the library can do several things in a row with one project", () =>
    Sandbox.use(async (box) => {
      const project = await Project.open({ cwd: box.cwd });
      assert.equal(project.audit().missing.length, 4);
      await project.start({ ...emptyContext(), projectName: "Demo", idea: "Notes app", features: ["Search"] });
      assert.deepEqual(project.audit().missing, []);
      await project.handoff();
      assert.match(await box.read("AGENTS.md"), /\*\*Project:\*\* Demo[\s\S]*- FR-001 \(Must\): Search/);
      assert.equal((await project.sync()).changes.length, 0);
      const reopened = await Project.open({ cwd: box.cwd });
      assert.deepEqual(reopened.audit(), project.audit());
    }));

  test("following the doctor step by step reaches ready", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/00-project-context.md", "## Problem\n\nTBD", "## Problem\n\nClients lose track of work");
      await box.edit("docs/00-project-context.md", "## Target Users\n\n- TBD", "## Target Users\n\n- owners");
      await box.finish();
      await box.ok("handoff");
      const doctor = await box.json("doctor");
      assert.deepEqual([doctor.ready, doctor.outdated, doctor.nextSteps], [true, [], ["The plan is ready. Run beforecode next to see what to build."]]);
    }));

  test("ready needs every document and at least 90 percent, and the handoff shows the same number", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE, "--problem", "Clients lose track", "--users", "owners");
      await box.finish();
      await rm(join(box.cwd, "docs", "13-deployment-plan.md"));
      const missing = await box.json("check");
      assert.deepEqual([missing.score, missing.ready], [90, false]);
      await box.ok("init");
      await box.write("docs/12-implementation-plan.md", "");
      const low = await box.json("check");
      assert.ok(low.score >= 50 && low.score < 90 && !low.openQuestions && !low.missing.length && !low.contextGaps.length);
      assert.equal(low.ready, false);
      await box.ok("handoff");
      assert.match(await box.read("docs/ai-handoff.md"), new RegExp(`\\*\\*Plan complete:\\*\\* ${low.score}%`));
    }));

  test("doctor always names a step while something is unfinished", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Split bills with friends", "--problem", "People forget", "--users", "friends", "--features", "login");
      await box.ok("handoff");
      await box.write("docs/01-open-questions.md", (await box.read("docs/01-open-questions.md")).replaceAll("[ ]", "[x]"));
      for (const name of (await box.list("docs")).slice(2, 6)) {
        const text = await box.read(`docs/${name}`);
        await box.write(`docs/${name}`, text.replace(/(?<!beforecode:out-of-scope .*\n- )TBD/g, "decided and written down"));
      }
      await box.ok("sync");
      const { nextSteps } = await box.json("doctor");
      assert.match(nextSteps.join("\n"), /Fill in "Out of Scope for v1" in docs\/00-project-context\.md/);
    }));

  test("handoff and init refuse a context that is not UTF-8", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Café app");
      await box.ok("handoff");
      const agents = await box.read("AGENTS.md");
      await writeFile(join(box.cwd, "docs", "00-project-context.md"), Buffer.from(await box.read("docs/00-project-context.md"), "latin1"));
      await rm(join(box.cwd, "docs", "04-prd.md"));
      for (const command of ["handoff", "init", "sync"]) assert.match((await box.run(command)).err, /not saved as UTF-8/, command);
      assert.equal(await box.read("AGENTS.md"), agents);
    }));

  test("an undecided feature stays a gap and never becomes a requirement", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--type", "small", "--idea", "Bills", "--features", "TBD, ask Ravi");
      assert.doesNotMatch(await box.read("docs/04-prd.md"), /FR-001 \| (?:TBD, )?ask Ravi/);
      assert.ok((await box.json("check")).contextGaps.includes("MVP Features"));
      assert.match(await box.ok("sync"), /not decided yet, so not in the requirements: TBD, ask Ravi/);
    }));

  test("deleting an optional section is not reported as a missing marker", () =>
    Sandbox.use(async (box) => {
      await box.ok(...EXAMPLE);
      await box.edit("docs/05-prd.md", /## Problem[\s\S]*?(?=## Goals)/, "");
      assert.doesNotMatch(await box.ok("doctor"), /Without markers/);
    }));
});

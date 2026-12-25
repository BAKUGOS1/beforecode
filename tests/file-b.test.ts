import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { appendFile, chmod, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough, Readable, Writable } from "node:stream";
import { test, type TestContext } from "node:test";
import { Project } from "../src/index.js";
import { main } from "../src/cli/main.js";
import { applyChanges } from "../src/workspace/files.js";
import { Sandbox, type Run } from "./helpers.js";

const SMALL = ["start", "--type", "small", "--idea", "x", "--name", "Demo"];
const BRIEF = "docs/03-project-brief.md";
const CONTEXT = "docs/00-project-context.md";
const onWindows = { skip: process.platform !== "win32" && "only Windows locks files that are open" };

/** Runs a command in a folder below the sandbox. */
async function runIn(cwd: string, ...args: string[]): Promise<Run> {
  const result: Run = { code: 0, out: "", err: "" };
  const sink = (key: "out" | "err") => new Writable({ write: (chunk, _encoding, done) => { result[key] += String(chunk); done(); } });
  result.code = await main(args, { cwd, stdin: Readable.from([]), stdout: sink("out"), stderr: sink("err") });
  return result;
}

/** Answers every question of the interview, and does something else while the third one is open. */
async function interview(cwd: string, answers: string[], during: () => Promise<void>, ...args: string[]): Promise<Run> {
  const result: Run = { code: 0, out: "", err: "" };
  const stdin = Object.assign(new PassThrough(), { isTTY: true });
  let question = 0;
  const reply = async () => {
    if (++question === 3) await during();
    stdin.write(`${answers[question - 1] ?? ""}\n`);
  };
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      result.out += String(chunk);
      if (/: $/.test(String(chunk))) setImmediate(reply);
      done();
    }
  });
  const stderr = new Writable({ write: (chunk, _encoding, done) => { result.err += String(chunk); done(); } });
  result.code = await main(args, { cwd, stdin, stdout, stderr });
  return result;
}

/** Links one file to another. Windows allows that only in developer mode. */
async function linkFile(t: TestContext, target: string, path: string): Promise<boolean> {
  try {
    await symlink(target, path, "file");
    return true;
  } catch {
    t.skip("this system does not allow file links");
    return false;
  }
}

/** Replaces rename() for a while, to act at an exact moment of a write. */
async function withRename(patch: (real: typeof fs.rename) => typeof fs.rename, work: () => Promise<void>): Promise<void> {
  const real = fs.rename;
  fs.rename = patch(real);
  syncBuiltinESMExports();
  try {
    await work();
  } finally {
    fs.rename = real;
    syncBuiltinESMExports();
  }
}

test("text saved after the project was opened is never overwritten", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    const files = await box.list("docs");
    const refuses = async (path: string, work: (project: Project) => Promise<unknown>) => {
      const project = await Project.open({ cwd: box.cwd });
      project.files.set("00-project-context.md", project.files.get("00-project-context.md")!.replace("## Raw Idea\n\nx", "## Raw Idea\n\nNew idea"));
      const before = await box.read(BRIEF);
      await appendFile(join(box.cwd, path), "\n");
      const mine = await box.read(path);
      await assert.rejects(work(project), { code: "FILE_CHANGED", message: new RegExp(path.replaceAll(".", "\\.")) });
      assert.equal(await box.read(path), mine);
      if (path !== BRIEF) assert.equal(await box.read(BRIEF), before);
      assert.deepEqual(await box.list("docs"), files);
    };
    await refuses(BRIEF, (project) => project.sync());
    await refuses(BRIEF, (project) => project.init({ force: true }));
    await refuses(".beforecoderc.json", (project) => {
      project.config.extra.team = "Blue";
      return project.sync();
    });

    await rm(join(box.cwd, BRIEF));
    const project = await Project.open({ cwd: box.cwd });
    await box.write(BRIEF, "mine");
    await assert.rejects(project.init(), { code: "FILE_EXISTS" });
    assert.equal(await box.read(BRIEF), "mine");
  }));

test("an edit during the write stops the run, and the files before it are put back", () =>
  Sandbox.use(async (box) => {
    await box.write("a.md", "old a");
    await box.write("b.md", "old b");
    const changes = ["a", "b"].map((name) => ({ path: `${name}.md`, content: `new ${name}`, action: "update" as const, expected: `old ${name}` }));
    await withRename((real) => async (from, to) => {
      await real(from, to);
      if (String(to).endsWith("a.md")) await appendFile(join(box.cwd, "b.md"), " and mine");
    }, () => assert.rejects(applyChanges(box.cwd, changes), { code: "FILE_CHANGED", message: /b\.md/ }));
    assert.deepEqual([await box.read("a.md"), await box.read("b.md")], ["old a", "old b and mine"]);
  }));

test("putting files back does not remove text that was saved in the meantime", () =>
  Sandbox.use(async (box) => {
    await box.write("a.md", "old a");
    await box.write("b.md", "old b");
    const changes = ["a", "b"].map((name) => ({ path: `${name}.md`, content: `new ${name}`, action: "update" as const, expected: `old ${name}` }));
    await withRename((real) => async (from, to) => {
      await real(from, to);
      for (const name of ["a.md", "b.md"]) await appendFile(join(box.cwd, name), " and mine");
    }, () => assert.rejects(applyChanges(box.cwd, changes), { code: "FILE_CHANGED", hint: /already changed/ }));
    assert.deepEqual([await box.read("a.md"), await box.read("b.md")], ["new a and mine", "old b and mine"]);
  }));

test("a second run with the same result leaves the work of the first one alone", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    const [first, second] = [await Project.open({ cwd: box.cwd }), await Project.open({ cwd: box.cwd })];
    await first.sync();
    const synced = await box.read(BRIEF);
    assert.equal((await second.sync()).backup, null);
    assert.equal(await box.read(BRIEF), synced);

    // Another run finishes "b" while this one works on "a", and then "c" makes this one stop.
    const names = ["a", "b", "c"];
    for (const name of names) await box.write(`${name}.md`, `old ${name}`);
    const changes = names.map((name) => ({ path: `${name}.md`, content: `new ${name}`, action: "update" as const, expected: `old ${name}` }));
    await withRename((real) => async (from, to) => {
      await real(from, to);
      await box.write("b.md", "new b");
      await box.write("c.md", "mine");
    }, () => assert.rejects(applyChanges(box.cwd, changes), { code: "FILE_CHANGED", message: /c\.md/ }));
    assert.deepEqual(await Promise.all(names.map((name) => box.read(`${name}.md`))), ["old a", "new b", "mine"]);
  }));

test("an edit of the context during a run is noticed", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    for (const work of [(project: Project) => project.sync(), (project: Project) => project.handoff()]) {
      const project = await Project.open({ cwd: box.cwd });
      await appendFile(join(box.cwd, CONTEXT), "\n");
      await assert.rejects(work(project), { code: "FILE_CHANGED", message: /00-project-context\.md/ });
      assert.deepEqual(await box.list("AGENTS.md"), []);
    }

    // Also when the documents are already being written.
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    const [project, brief] = [await Project.open({ cwd: box.cwd }), await box.read(BRIEF)];
    await withRename((real) => async (from, to) => {
      await real(from, to);
      await box.edit(CONTEXT, /New(er)* idea/, "Newer idea").catch(() => undefined);
    }, () => assert.rejects(project.sync(), { code: "FILE_CHANGED", message: /00-project-context\.md/ }));
    assert.equal(await box.read(BRIEF), brief);
    await box.ok("sync");
    assert.match(await box.read(BRIEF), /Newer idea/);
  }));

test("a document can be a link to another one", (t) =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    if (!(await linkFile(t, "03-project-brief.md", join(box.cwd, "docs", "README.md")))) return;
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    await box.ok("sync", "--dry-run");
    await box.ok("sync");
    assert.match(await box.read(BRIEF), /New idea/);
    assert.equal(await box.read("docs/README.md"), await box.read(BRIEF));
    assert.match(await box.ok("sync"), /up to date/);

    await box.write("docs/ai-handoff.md", "mine");
    await symlink(join("docs", "ai-handoff.md"), join(box.cwd, "AGENTS.md"), "file");
    await box.ok("handoff", "--force");
    assert.match(await box.read("AGENTS.md"), /^# AI Handoff/);
  }));

test("commands in a subfolder use the plan above", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    const below = join(box.cwd, "docs", "notes");
    await mkdir(below);
    const doctor = await runIn(below, "doctor");
    assert.ok(doctor.out.startsWith(`Using the plan in ${box.cwd}\n`), doctor.out);
    assert.doesNotMatch(doctor.out, /missing document/);
    assert.equal(JSON.parse((await runIn(below, "check", "--json")).out).root, box.cwd);
    assert.doesNotMatch(await box.ok("doctor"), /Using the plan/);

    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    assert.equal((await runIn(below, "sync")).code, 0);
    assert.match(await box.read(BRIEF), /New idea/);
    assert.equal((await runIn(below, "add", "decision-record")).code, 0);
    assert.deepEqual(await box.list("docs/notes"), []);

    // Paths on the command line start where they were typed.
    assert.equal(JSON.parse((await runIn(below, "check", "--docs", "..", "--json")).out).planFound, true);
    await box.ok("pack", "new", "./docs/notes/health");
    assert.match((await runIn(below, "list", "packs", "--pack", "./health")).out, /- health/);
    assert.doesNotMatch((await runIn(below, "pack", "check", "./health")).out, /Using the plan/);
  }));

test("a new plan below another needs --here, and plain init completes the one above", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    const below = join(box.cwd, "packages", "app");
    await mkdir(below, { recursive: true });
    for (const command of [SMALL, ["init", "--name", "App"], ["init", "--type", "saas"], ["init", "--docs", "docs"]]) {
      const { code, err } = await runIn(below, ...command);
      assert.equal(code, 1);
      assert.ok(err.includes(box.cwd) && err.includes("--here"), err);
    }
    await rm(join(box.cwd, "docs", "04-prd.md"));
    const plain = await runIn(below, "init");
    assert.ok(plain.out.startsWith(`Using the plan in ${box.cwd}\n`), plain.out);
    assert.match(plain.out, /Created docs\/04-prd\.md/);
    assert.deepEqual(await box.list("packages/app"), []);
    assert.equal((await runIn(below, ...SMALL, "--here")).code, 0);
    assert.equal((await runIn(below, "init")).code, 0);
    assert.equal(JSON.parse((await runIn(below, "check", "--json")).out).root, below);
  }));

test("the search for a plan stops at a Git folder", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await mkdir(join(box.cwd, "other", "src"), { recursive: true });
    await box.write("other/.git", "gitdir: elsewhere\n");
    assert.match((await runIn(join(box.cwd, "other", "src"), "check")).out, /No plan found in docs/);
    await box.write("other/.beforecoderc.json", "{}");
    assert.equal(JSON.parse((await runIn(join(box.cwd, "other", "src"), "check", "--json")).out).root, join(box.cwd, "other"));
  }));

test("a folder without a plan is named as such", () =>
  Sandbox.use(async (box) => {
    for (const command of ["check", "score", "doctor"]) {
      assert.match(await box.ok(command, "--docs", "nothere"), /No plan found in nothere\. .*beforecode start/, command);
      assert.equal((await box.json(command)).planFound, false);
    }
    await box.ok(...SMALL);
    assert.doesNotMatch(await box.ok("check"), /No plan found/);
    assert.equal((await box.json("doctor")).planFound, true);
  }));

test("a dry run gives the same verdict as the real run", () =>
  Sandbox.use(async (box) => {
    const outside = await mkdtemp(join(tmpdir(), "beforecode-outside-"));
    try {
      await symlink(outside, join(box.cwd, "docs"), "junction");
      const dry = await box.run(...SMALL, "--dry-run");
      assert.deepEqual([dry.code, dry.err], [1, (await box.run(...SMALL)).err]);

      const interview = await box.answer(["Demo", "x"], "start");
      assert.equal(interview.code, 1);
      assert.equal(interview.out, "");
      assert.match(interview.err, /outside the project/);
    } finally {
      await rm(join(box.cwd, "docs"), { force: true, recursive: true });
      await rm(outside, { recursive: true, force: true });
    }

    await box.ok(...SMALL);
    await appendFile(join(box.cwd, BRIEF), Buffer.from([0xe9]));
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    const dry = await box.run("sync", "--dry-run");
    assert.equal(dry.code, 1);
    assert.match(dry.err, /03-project-brief\.md is not saved as UTF-8/);

    const doctor = await box.json("doctor");
    assert.match(doctor.syncProblem, /03-project-brief\.md is not saved as UTF-8/);
    assert.equal(doctor.nextSteps[0], doctor.syncProblem);
  }));

test("a file in the place of a folder is found before anything is asked or promised", () =>
  Sandbox.use(async (box) => {
    await box.write("notes", "mine");
    for (const extra of [["--dry-run"], []]) {
      const { code, err } = await box.run(...SMALL, "--docs", "notes/plan", ...extra);
      assert.equal(code, 1);
      assert.match(err, /notes.* is a file, but a folder was expected/);
    }
    assert.equal((await box.answer(["Demo", "x"], "start", "--docs", "notes/plan")).out, "");

    await box.ok(...SMALL);
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    for (const path of [".beforecode", ".beforecode/backups"]) {
      await box.write(path, "mine");
      const dry = await box.run("sync", "--dry-run");
      assert.deepEqual([dry.code, dry.err], [1, (await box.run("sync")).err]);
      assert.ok(dry.err.includes(`${path} is a file, but a folder was expected`), dry.err);
      assert.match((await box.json("doctor")).syncProblem, /is a file/);
      await rm(join(box.cwd, ".beforecode"), { recursive: true });
    }
  }));

test("the interview uses files as they are at its end, and never loses the answers", () =>
  Sandbox.use(async (box) => {
    const answers = ["Demo", "Bills, shared <b>fairly</b>", "friends, family", "", "fair bills", "saas", "login, reports (daily, weekly)", "", "", "yes", "May"];
    const failed = await interview(box.cwd, answers, () => box.write("docs", "in the way"), "start");
    assert.equal(failed.code, 1);
    assert.match(failed.err, /a folder was expected/);
    await rm(join(box.cwd, "docs"));
    await box.write("idea.md", failed.out.slice(failed.out.indexOf("## Project Name")));
    const { context } = await box.json("start", "--from", "idea.md");
    const direct = await interview(box.cwd, answers, async () => {}, "start", "--force");
    assert.equal(direct.code, 0, direct.err);
    assert.deepEqual((await Project.open({ cwd: box.cwd })).context(), context);
    assert.deepEqual(context.features, ["login", "reports (daily, weekly)"]);

    const edited = await interview(box.cwd, answers, () => appendFile(join(box.cwd, BRIEF), "typed during the interview\n"), "start", "--force");
    assert.equal(edited.code, 0, edited.err);
    const backup = /Old versions saved in (.+)/.exec(edited.out)![1]!;
    assert.match(await box.read(`${backup}/${BRIEF}`), /typed during the interview/);
  }));

test("a dry run notices a read-only file", onWindows, () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    await chmod(join(box.cwd, BRIEF), 0o444);
    const { code, err } = await box.run("sync", "--dry-run");
    await chmod(join(box.cwd, BRIEF), 0o666);
    assert.equal(code, 1);
    assert.match(err, /Could not write docs\/03-project-brief\.md: .*read-only/);
  }));

test("--docs does not leave the real plan behind by accident", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    const settings = await box.read(".beforecoderc.json");
    for (const command of [["init"], ["init", "--force"], [...SMALL, "--type", "saas"]]) {
      const { code, err } = await box.run(...command, "--docs", "dcos");
      assert.equal(code, 1);
      assert.match(err, /plan .*is in docs[\s\S]*set "docsPath" to "dcos"/);
      assert.doesNotMatch(err, /--force/);
    }
    assert.equal(await box.read(".beforecoderc.json"), settings);
    assert.deepEqual(await box.list("dcos"), []);

    assert.match(await box.ok(...SMALL, "--docs", "plan2", "--force"), /Documentation folder: docs -> plan2/);
    await rm(join(box.cwd, "plan2"), { recursive: true });
    assert.deepEqual((await box.json("init", "--docs", "docs")).docsMoved, { from: "plan2", to: "docs" });
    assert.equal((await box.json("init")).docsMoved, null);
  }));

test("a plan that was moved by hand keeps its text", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await box.write("docs/api.md", "# Our API");
    const move = async (from: string, to: string) => {
      await mkdir(join(box.cwd, to), { recursive: true });
      for (const name of (await box.list(from)).filter((item) => item !== "api.md")) await fs.rename(join(box.cwd, from, name), join(box.cwd, to, name));
      await box.write(`${to}/03-project-brief.md`, "my own words");
    };
    await move("docs", "planning");
    assert.match(await box.ok("init", "--docs", "planning"), /Documentation folder: docs -> planning/);
    assert.equal(await box.read("planning/03-project-brief.md"), "my own words");

    // The old folder still holds a context, so BeforeCode asks. Doing what it says keeps the text too.
    await move("planning", "plan3");
    await box.write("planning/00-project-context.md", await box.read("plan3/00-project-context.md"));
    const [, key, value] = /set "(\w+)" to "(\w+)"/.exec((await box.run("init", "--docs", "plan3")).err)!;
    await box.write(".beforecoderc.json", JSON.stringify({ ...JSON.parse(await box.read(".beforecoderc.json")), [key!]: value }));
    await box.ok("init", "--docs", "plan3");
    assert.equal(await box.read("plan3/03-project-brief.md"), "my own words");
  }));

test("another spelling of the same folder is not another folder", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await symlink(join(box.cwd, "docs"), join(box.cwd, "linked"), "junction");
    const settings = await box.read(".beforecoderc.json");
    const names = ["linked", ...((await box.list("DOCS")).length ? ["DOCS"] : [])];
    for (const name of names) assert.match(await box.ok("init", "--docs", name), /Kept \d+ existing files/, name);
    assert.equal(await box.read(".beforecoderc.json"), settings);
  }));

test("sync --docs changes only the documents in that folder", () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await box.ok("handoff");
    await mkdir(join(box.cwd, "packages", "app"), { recursive: true });
    assert.equal((await runIn(join(box.cwd, "packages", "app"), "start", "--type", "saas", "--idea", "y", "--name", "App", "--here")).code, 0);
    await rm(join(box.cwd, "packages", "app", ".beforecoderc.json"));
    await box.edit("packages/app/docs/00-project-context.md", "## Raw Idea\n\ny", "## Raw Idea\n\nNew idea");

    const shared = async () => [await box.read(".beforecoderc.json"), await box.read("AGENTS.md")];
    const before = await shared();
    assert.equal((await runIn(join(box.cwd, "packages", "app"), "sync", "--docs", "docs")).code, 0);
    assert.match(await box.read("packages/app/docs/03-project-brief.md"), /New idea/);
    assert.deepEqual(await shared(), before);
  }));

test("a short lock is waited out, and a long one is named", onWindows, () =>
  Sandbox.use(async (box) => {
    await box.write("a.md", "old");
    const change = [{ path: "a.md", content: "new", action: "update" as const, expected: "old" }];
    const locked = (times: number) => (real: typeof fs.rename): typeof fs.rename => async (from, to) => {
      if (times-- > 0) throw Object.assign(new Error("locked"), { code: "EPERM" });
      return real(from, to);
    };
    await withRename(locked(100), () => assert.rejects(applyChanges(box.cwd, change), { code: "WRITE_FAILED", message: /in use by another program/ }));
    assert.equal(await box.read("a.md"), "old");
    await withRename(locked(3), async () => void (await applyChanges(box.cwd, change)));
    assert.equal(await box.read("a.md"), "new");
  }));

test("folder and file names that do not work everywhere are refused", () =>
  Sandbox.use(async (box) => {
    const bad = ["nul", "CON", "com1", "aux.txt", "docs.", "docs ", "a/lpt9/b", "do?cs", "a\tb", ".git", ".beforecode/x", "app/node_modules"];
    for (const name of bad) {
      const { code, err } = await box.run(...SMALL, "--docs", name);
      assert.equal(code, 1, name);
      assert.match(err, /--docs cannot use the name/, name);
      await box.write(".beforecoderc.json", JSON.stringify({ docsPath: name }));
      assert.match((await box.run("check")).err, /"docsPath" in \.beforecoderc\.json cannot use the name/, name);
      await rm(join(box.cwd, ".beforecoderc.json"));
    }
    assert.match((await box.run("pack", "new", "./nul")).err, /The pack folder cannot use the name "nul"/);
    assert.deepEqual(await box.list(), []);
    for (const name of ["planning docs", "console", "docs.v2", "com10"]) await box.ok(...SMALL, "--docs", name, "--force");

    await box.write("p/pack.json", JSON.stringify({ schema: 1, name: "p", templates: { notes: { file: "con.md", aliases: ["Lpt1.old.md"] } } }));
    assert.match((await box.run("pack", "check", "./p")).err, /"con\.md"[^\n]*Windows[\s\S]*"Lpt1\.old\.md"[^\n]*Windows/);
  }));

test("sync still updates files whose names only work on this system", { skip: process.platform === "win32" && "Windows cannot create the file" }, () =>
  Sandbox.use(async (box) => {
    await box.ok(...SMALL);
    await box.write("docs/what?.md", await box.read(BRIEF));
    await box.edit(CONTEXT, "## Raw Idea\n\nx", "## Raw Idea\n\nNew idea");
    await box.ok("sync");
    assert.match(await box.read("docs/what?.md"), /New idea/);
  }));

test("every failure is one clear message, also in JSON", () =>
  Sandbox.use(async (box) => {
    for (const settings of [{ docsPath: "do\0cs" }, { packs: ["./a\0"] }]) {
      await box.write(".beforecoderc.json", JSON.stringify(settings));
      const { error } = await box.json("check");
      assert.equal(error.code, "CONFIG_INVALID");
      assert.match(error.message, /\.beforecoderc\.json/);
    }
    await rm(join(box.cwd, ".beforecoderc.json"));

    // A missing folder name stands for any mistake in the code.
    const run = (...args: string[]) => runIn(5 as unknown as string, ...args);
    const json = await run("check", "--json");
    assert.deepEqual([json.code, JSON.parse(json.out).error.code, json.err], [1, "INTERNAL", ""]);
    const text = await run("check");
    assert.match(text.err, /BeforeCode error: .+\n.*github\.com\/BAKUGOS1\/beforecode\/issues/);
    assert.doesNotMatch(text.err, /\n\s+at /);
    process.env.BEFORECODE_DEBUG = "1";
    try {
      assert.match((await run("check")).err, /\n\s+at /);
    } finally {
      delete process.env.BEFORECODE_DEBUG;
    }
  }));

test("global options work before and after every command", () =>
  Sandbox.use(async (box) => {
    const version = (await box.ok("--version")).trim();
    for (const command of ["start", "sync", "doctor", "check", "score", "handoff", "init", "add", "list", "pack"]) {
      for (const args of [[command, "--version"], [command, "-v"], ["--version", command], ["-v", command]]) {
        assert.equal((await box.ok(...args)).trim(), version, args.join(" "));
      }
      for (const args of [[command, "--help"], ["--help", command], ["help", command]]) {
        assert.match(await box.ok(...args), new RegExp(`beforecode ${command}[\\s\\S]*--version`), args.join(" "));
      }
      assert.equal(JSON.parse(await box.ok("--json", command, "--help")).name, command);
    }
    assert.equal(JSON.parse((await box.run("--json", "check")).out).ok, true);
    assert.equal(JSON.parse(await box.ok("--json", "-v")).version, version.split(" ")[1]);
    assert.ok(JSON.parse(await box.ok("--json")).commands.length);
  }));

test("a wrong name on the command line exits with 2, and one in a file with 1", () =>
  Sandbox.use(async (box) => {
    for (const command of ["check", "score", "doctor", "handoff", "init"]) assert.equal((await box.run(command, "--type", "sass")).code, 2, command);
    const typo = await box.run("add", "prdd");
    assert.equal(typo.code, 2);
    assert.match(typo.err, /Did you mean "prd"/);
    await box.write(".beforecoderc.json", JSON.stringify({ projectType: "sass" }));
    assert.equal((await box.run("check")).code, 1);
  }));

test("a release needs one version in the tag, the package and the changelog", () =>
  Sandbox.use(async (box) => {
    const script = resolve("scripts/check-release.mjs");
    const check = (ref: string) => spawnSync(process.execPath, [script, ref], { cwd: box.cwd, encoding: "utf8" });
    await box.write("package.json", '{ "version": "1.2.3" }');
    await box.write("package-lock.json", '{ "version": "1.2.3" }');
    await box.write("CITATION.cff", "cff-version: 1.2.0\nversion: 1.2.3\n");
    await box.write("CHANGELOG.md", "# Changelog\r\n\r\n## 1.2.3\r\n\r\n- New\r\n\r\n## 1.2.2\r\n");
    assert.equal(check("refs/tags/v1.2.3").status, 0);
    for (const ref of ["refs/heads/main", "refs/heads/v1.2.3", "refs/tags/v1.2.4", "refs/tags/1.2.3", ""]) assert.equal(check(ref).status, 1, ref);
    await box.write("CHANGELOG.md", "# Changelog\n\n## 1.2.2\n");
    const wrong = check("refs/tags/v1.2.3");
    assert.equal(wrong.status, 1);
    assert.match(wrong.stderr, /CHANGELOG\.md: 1\.2\.2/);
    assert.match(await readFile(".github/workflows/release.yml", "utf8"), /check-release\.mjs/);
  }));

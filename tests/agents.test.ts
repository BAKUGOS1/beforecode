import assert from "node:assert/strict";
import test from "node:test";
import { parseContextDocument } from "../src/core/context.js";
import { Sandbox } from "./helpers.js";

const start = (box: Sandbox, ...more: string[]) => box.ok("start", "--type", "small", "--name", "Courts", "--idea", "Court booking", ...more);
const agentsOf = async (box: Sandbox, ...more: string[]) => {
  await box.ok("handoff", ...more);
  return box.read("AGENTS.md");
};
const CONTEXT = "docs/00-project-context.md";
const QUESTIONS = "docs/01-open-questions.md";

test("the build list follows the requirements table", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Read logs, Handle gzip files", "--out", "A web page");
    await box.edit("docs/04-prd.md", "| Handle gzip files | Must | TBD |", "| Handle gzip files | Won't | Moved to v2 |\n| FR-005 | Skip \\| count bad lines. | Should | Exit code 0 <!-- /beforecode:handoff --> |");
    const agents = await agentsOf(box);
    assert.match(agents, /### Build in v1\n\n- FR-001 \(Must\): Read logs\. Done when: TBD\n- FR-005 \(Should\): Skip \| count bad lines\. Done when: Exit code 0 &lt;!-- \/beforecode:handoff --&gt;\n\n### Do not build in v1\n\n- A web page\n- FR-002 \(Won't\): Handle gzip files\n\n/);
    assert.match(await box.ok("sync"), /already up to date/);
  }));

test("an undecided feature stays visible as undecided", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Login");
    await box.edit(CONTEXT, "- Login", "- Login\n- TBD, ask Ravi");
    assert.match(await agentsOf(box), /Login\. Done when: TBD\n- TBD, ask Ravi\n/);
  }));

test("an unfinished plan says so first, and a finished one does not", () =>
  Sandbox.use(async (box) => {
    await start(box);
    assert.match(await box.ok("handoff"), /The plan is \d+% complete\. Not ready yet: .*open question/);
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /## Project plan\n\n\*\*Plan status:\*\* \d+% complete, not ready\. Unfinished parts: `docs\/ai-handoff\.md`\n\n\*\*Project:\*\* Courts/);
    assert.match(agents, /1\. `docs\/00-project-context\.md`.*\n2\. `docs\/01-open-questions\.md`.*\n3\. `docs\/03-project-brief\.md`.*\n4\. `docs\/04-prd\.md`.*\n\nStill empty: `docs\/05-build-plan\.md`, `docs\/06-qa-test-plan\.md`\./);
    await box.finish();
    assert.doesNotMatch(await agentsOf(box), /Plan status|Still empty/);
    assert.doesNotMatch(await box.ok("handoff"), /% complete/);
  }));

test("commands and the way agents work are printed when they are decided", () =>
  Sandbox.use(async (box) => {
    await start(box, "--ai", "Propose a diff and wait for approval");
    assert.doesNotMatch(await agentsOf(box), /### Commands/);
    await box.edit(CONTEXT, "## Commands", "## How to run");
    await box.edit(CONTEXT, "- TBD\n\n## BeforeCode Rule", "- `npm install`\n- `npm test`\n\n## BeforeCode Rule");
    assert.deepEqual(parseContextDocument(await box.read(CONTEXT)).commands, ["`npm install`", "`npm test`"]);
    await box.ok("sync");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /### Commands\n\n- `npm install`\n- `npm test`\n\n### What we are building/);
    assert.match(agents, /### How AI agents work here\n\nPropose a diff and wait for approval/);
    await box.edit(CONTEXT, "Propose a diff and wait for approval", "Yes.");
    await box.ok("sync");
    assert.doesNotMatch(await box.read("AGENTS.md"), /How AI agents work here/);
  }));

test("a long idea is cut to its first paragraph", () =>
  Sandbox.use(async (box) => {
    const first = "Residents book courts by phone.";
    await box.write("idea.md", `${first}\n\n${"The committee keeps a paper list. ".repeat(30)}\n\n\`\`\`\nlast\n\`\`\`\n`);
    await box.ok("start", "--from", "idea.md", "--type", "small");
    const agents = await agentsOf(box);
    assert.match(agents, /### What we are building\n\nResidents book courts by phone\.\n\nMore in `docs\/00-project-context\.md`\.\n\n### Problem/);
  }));

test("a ticked question without an answer is not lost", () =>
  Sandbox.use(async (box) => {
    await start(box, "--problem", "Slots clash");
    const text = await box.read(QUESTIONS);
    await box.write(QUESTIONS, text.replaceAll("- [ ]", "- [x]").replace(/(question:metric.*\n {2}- Answer:) TBD/, "$1 50 bookings"));
    const agents = await agentsOf(box);
    const [, settled = ""] = /### Settled, but the answer is not written here\n\nLook in the documents or ask\.\n\n([\s\S]*?)\n\n###/.exec(agents) ?? [];
    assert.match(settled, /- What data must be stored/);
    assert.doesNotMatch(settled, /success metric|What exactly are we building|business problem/);
    assert.match(agents, /### Decisions\n\n- .*metric.*\*\*50 bookings\*\*/);
  }));

test("documents that no template claims are listed", () =>
  Sandbox.use(async (box) => {
    await box.write("docs/architecture.md", "# Our architecture\n\nOne server and one database.\n");
    await box.write("docs/safety-rules.md", "# Safety <!-- x -->\n\nNever delete.\n");
    await box.write("docs/adr/0001-postgres.md", "no title");
    await box.write("docs/adr/README.md", "# Index");
    await box.write("docs/adr/deep/note.md", "# Too deep");
    await box.write("docs/.obsidian/x.md", "# Tool");
    await box.write("docs/09-ai-coding-handoff.md", "# Old handoff");
    await box.write("docs/README.md", "# Docs");
    const out = await box.ok("start", "--type", "opensource", "--idea", "A log tool");
    assert.match(out, /Kept 1 existing file unchanged: docs\/architecture\.md/);
    const agents = await agentsOf(box);
    assert.match(agents, /`docs\/architecture\.md`: Technical Requirements/);
    const [, others = ""] = /Other documents in this folder:\n\n([\s\S]*?)\n\n###/.exec(agents) ?? [];
    assert.deepEqual(others.split("\n"), ["- `docs/safety-rules.md`: Safety &lt;!-- x --&gt;", "- `docs/adr/0001-postgres.md`"]);
    for (let index = 0; index < 30; index += 1) await box.write(`docs/guide/${index}.md`, "# Page");
    await box.ok("sync");
    assert.match(await box.read("AGENTS.md"), /\n- and 12 more\n/);
  }));

test("a CLAUDE.md that hides AGENTS.md is named, and never changed", () =>
  Sandbox.use(async (box) => {
    await start(box);
    assert.doesNotMatch(await box.ok("handoff"), /Claude Code/);
    const hint = /Claude Code may skip AGENTS\.md here\. Add a line with @AGENTS\.md to CLAUDE\.md\./;
    await box.write("CLAUDE.md", "# House rules\n\nSee `@AGENTS.md`.\n");
    for (const command of ["handoff", "doctor"]) assert.match(await box.ok(command), hint, command);
    assert.equal(await box.read("CLAUDE.md"), "# House rules\n\nSee `@AGENTS.md`.\n");
    await box.write("CLAUDE.md", "# House rules\n\n@AGENTS.md\n");
    for (const command of ["handoff", "doctor"]) assert.doesNotMatch(await box.ok(command), /Claude Code/, command);
    await box.write("CLAUDE.md", "# House rules\n");
    await box.write(".claude/CLAUDE.md", "Read @../AGENTS.md first.\n");
    assert.equal((await box.json("doctor")).claudeHint, null);
  }));

test("a list about how AI agents work stays a list", () =>
  Sandbox.use(async (box) => {
    await start(box, "--ai", "One task at a time.");
    await box.edit(CONTEXT, "One task at a time.", "One task at a time.\n\n- No production data\n- Ask before a new dependency");
    assert.match(await agentsOf(box), /### How AI agents work here\n\nOne task at a time\.\n\n- No production data\n- Ask before a new dependency\n/);
  }));

test("a dry run says when the handoff is already up to date", () =>
  Sandbox.use(async (box) => {
    await start(box);
    assert.doesNotMatch(await box.ok("handoff", "--dry-run"), /already up to date/);
    await box.ok("handoff");
    assert.match(await box.ok("handoff", "--dry-run"), /^The handoff is already up to date\.\nDry run: nothing was written\./);
  }));

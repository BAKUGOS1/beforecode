import assert from "node:assert/strict";
import test from "node:test";
import { COMMANDS } from "../src/cli/commands/index.js";
import { renderSkill } from "../src/core/skill.js";
import { Sandbox } from "./helpers.js";

const FILES = [".agents/skills/beforecode/SKILL.md", ".claude/skills/beforecode/SKILL.md"];
const start = (box: Sandbox) => box.ok("start", "--type", "small", "--idea", "Court booking", "--features", "Book a slot");

test("the skill is written only on request, with the same text for every agent", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await box.ok("handoff");
    await box.ok("sync");
    assert.deepEqual([await box.list(".agents"), await box.list(".claude")], [[], []]);
    assert.match(await box.ok("handoff", "--skill"), /^Created \.agents\/skills\/beforecode\/SKILL\.md\nCreated \.claude\/skills\/beforecode\/SKILL\.md\n/);
    const [first, second] = await Promise.all(FILES.map((file) => box.read(file)));
    assert.equal(first, second);
    assert.ok(first!.split("\n").length < 60);
    assert.match(await box.ok("handoff", "--skill"), /^The handoff is already up to date\./);
  }));

test("the frontmatter follows the rules of the Agent Skills format", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await box.ok("handoff", "--skill");
    const [, head = ""] = /^---\n([\s\S]*?)\n---\n\n<!-- beforecode:skill [0-9a-f]+ -->\n# /.exec(await box.read(FILES[0]!)) ?? [];
    const fields = head.split("\n").map((line) => /^([a-z-]+): (.+)$/.exec(line)!.slice(1));
    assert.deepEqual(fields.map(([key]) => key), ["name", "description"]);
    const [[, name], [, description]] = fields as [string[], string[]];
    assert.equal(name, "beforecode", "it must be the name of the folder");
    assert.ok(description!.length <= 1024 && /Use it when/.test(description!));
    assert.doesNotMatch(description!, /: |\s#|[<>]|^["'\[{&*!|>%@`-]/, "YAML or the list of skills would show it differently");
  }));

test("every command in the skill exists and works with npx", () => {
  const text = renderSkill("docs/00-project-context.md");
  const typed = [...text.matchAll(/`npx beforecode ([a-z]+)(?: --([a-z]+))?/g)];
  assert.deepEqual(new Set(typed.map((match) => match[1])), new Set(["doctor", "next", "done", "sync"]));
  for (const [, name, option] of typed) {
    const command = COMMANDS.find((item) => item.name === name)!;
    assert.ok(option === undefined || option in command.options, `${name} --${option}`);
  }
});

test("the skill allows the two cells that only a person can fill in, and asks for missing commands", () => {
  const text = renderSkill("docs/00-project-context.md");
  assert.match(text, /The one exception is the requirements table: its Priority and Acceptance Criteria cells are yours to fill in\./);
  assert.match(text, /If the plan has no commands, ask how to run the project and write the commands below Commands in `docs\/00-project-context\.md`\./);
});

test("a later run updates an old skill and leaves an edited one alone", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await box.ok("handoff", "--skill");
    const [codex, claude] = FILES as [string, string];
    const fresh = await box.read(codex);
    // The head belongs to the person, and an unedited text from an older version is replaced.
    await box.write(codex, `${fresh.split("<!--")[0]!.replace("name: beforecode", "name: beforecode\nlicense: MIT")}<!-- beforecode:skill 3f2ea9d0 -->\n\n<!-- /beforecode:skill -->\n\nOur own line.\n`);
    await box.edit(claude, "## Rules", "## Rules\n\n- Ask Ravi first.");
    const edited = await box.read(claude);
    const out = await box.ok("handoff", "--skill");
    assert.match(out, /Updated \.agents\/skills\/beforecode\/SKILL\.md/);
    assert.match(out, /Kept \.claude\/skills\/beforecode\/SKILL\.md: you edited the skill inside it\./);
    assert.equal(await box.read(codex), `${fresh.replace("name: beforecode", "name: beforecode\nlicense: MIT")}\nOur own line.\n`);
    assert.equal(await box.read(claude), edited);
  }));

test("AGENTS.md names next and done only when there is a task table", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await box.ok("handoff");
    assert.match(await box.read("AGENTS.md"), /- Run `npx beforecode next` to get the next task\. Run `npx beforecode done <task-id>` only after you have checked the work\.\n/);
    await box.edit("docs/05-build-plan.md", /\| ID \| Task[\s\S]*?\n\n/, "We decide the tasks each week.\n\n");
    await box.ok("sync");
    assert.doesNotMatch(await box.read("AGENTS.md"), /beforecode done/);
  }));

import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { findBlocks, isEdited, renderBlock } from "../src/core/blocks.js";
import { emptyContext, parseContextDocument, parseIdeaDocument, parseList, renderContextDocument, type ProjectContext } from "../src/core/context.js";
import { detectType } from "../src/core/detect.js";
import { closeFence, demoteHeadings, headingKey, parseOutline } from "../src/core/markdown.js";
import { lintTemplates, parseManifest } from "../src/core/pack.js";
import { parseQuestions, renderQuestionsDocument, settleQuestions } from "../src/core/questions.js";
import { renderTemplate, syncDocument } from "../src/core/template.js";
import { auditDocument, findDocument } from "../src/core/audit.js";
import { closest } from "../src/core/text.js";
import { hasPlaceholder, isDecided, isUnknown } from "../src/core/placeholder.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { loadRegistry } from "../src/workspace/packs.js";
import { cpuSeconds } from "./helpers.js";

const registry = await loadRegistry(PACKAGE_ROOT, []);
const context = (values: Partial<ProjectContext>): ProjectContext => ({ ...emptyContext(), projectName: "Demo", projectType: "small", ...values });

test("core never touches the file system, so it can also run in a browser", async () => {
  const folder = join(PACKAGE_ROOT, "src", "core");
  for (const name of await readdir(folder)) {
    const source = await readFile(join(folder, name), "utf8");
    assert.doesNotMatch(source, /from "node:|from "\.\.\/(?:workspace|cli)\//, name);
  }
});

test("the type is guessed from whole words only", () => {
  const cases: [string, string][] = [
    ["An ideal recipe book", "small"],
    ["Send email reminders for bills", "small"],
    ["Leaderboard for quiz games", "small"],
    ["A fair rent calculator", "small"],
    ["Track leads and deals for a sales team", "crm"],
    ["An AI agent that books meetings", "ai-agent"],
    ["An online store with a cart", "ecommerce"],
    ["Android and iOS habit tracker", "mobile"],
    ["E commerce for potters", "ecommerce"]
  ];
  for (const [idea, type] of cases) assert.equal(detectType(idea, registry).type, type, idea);
});

test("headings inside code blocks are not sections", () => {
  const outline = parseOutline("# T\n\n## A\n\n```sh\n## not a heading\n```\n\n## B\n");
  assert.deepEqual(outline.sections.map((section) => section.title), ["A", "B"]);
  assert.equal(headingKey("2. Non-Goals"), headingKey("non goals"));
});

test("lists keep commas inside bullets, and a doubt stays with the item before it", () => {
  assert.deepEqual(parseList("login, dashboard,, TBD"), ["login", "dashboard, TBD"]);
  assert.deepEqual(parseList("maps (Google, OSM), chat, and calls"), ["maps (Google, OSM)", "chat", "calls"]);
  const read = (body: string) => parseIdeaDocument(`Intro\n\n## Features\n\n${body}\n`);
  assert.deepEqual(read("- Book a slot, with OTP\n  and reminder\n* Calendar\n- TBD").features, ["Book a slot, with OTP and reminder", "Calendar"]);
  assert.deepEqual(read("1. One\n2) Two\n- [x] Three").features, ["One", "Two", "Three"]);
  assert.deepEqual(read("- Orders:\n  - create\n  - approve\n- Export").features, ["Orders: create; approve", "Export"]);
  assert.deepEqual(read("| ID | Feature |\n|---|---|\n| 1 | Login |\n| 2 | Reports |").features, ["Login", "Reports"]);
  assert.deepEqual(read("Next.js, Postgres").features, ["Next.js", "Postgres"]);
  assert.deepEqual(read("Staff log in, see today's jobs, and close them. Owners get a report.").features.length, 1);
  assert.deepEqual(parseList("TBD, ask Ravi"), ["TBD, ask Ravi"]);
  const two = read("### Must\n\n| ID | Feature |\n|---|---|\n| 1 | Login |\n\n### Later\n\n| ID | Feature |\n|---|---|\n| 2 | Export |");
  assert.deepEqual([two.features, /### Later\n\n\| ID \| Feature/.test(two.idea)], [["Login"], true]);
  assert.deepEqual(read("| Role | Feature |\n|---|---|\n| Admin | Reports |").features, ["Reports"]);
  assert.deepEqual(parseIdeaDocument("x\n\n## Tech stack\n\n| Area | Tech |\n|---|---|\n| Frontend | React |").tech, ["React"]);
  assert.deepEqual(read("- Backend\n\t- Node\n\t- Postgres").features, ["Backend: Node; Postgres"]);
  assert.deepEqual(read("- login\n### Reports\n- monthly PDF").features, ["login", "monthly PDF"]);
  const wide = read("| Priority | Feature | Why |\n|---|---|---|\n| P0 | Login | One shared phone |");
  assert.deepEqual([wide.features, /One shared phone/.test(wide.idea)], [["Login"], true]);
  const lead = read("For the first version we need:\n\n- Login");
  assert.deepEqual([lead.features, /we need:/.test(lead.idea)], [["Login"], true]);
  const headings = read("### Login\n\nWith a phone code.\n\n### Reports");
  assert.deepEqual([headings.features, /With a phone code/.test(headings.idea)], [["Login", "Reports"], true]);
});

test("the context file survives a round trip, even with difficult text", () => {
  const original = context({
    idea: "Line one\n\n### Details\n\n- a | b\n\n```js\n## code\n```\n\nPays $& and {{idea}} <!-- /beforecode:idea --> end",
    problem: "शादी का हिसाब बिखरा रहता है",
    users: ["owners, and staff", "customers"],
    features: ["Login | OTP"],
    deadline: "March 2027"
  });
  assert.deepEqual(parseContextDocument(renderContextDocument(original)), original);
});

test("an unclosed code fence in the idea cannot swallow the next sections", () => {
  assert.equal(closeFence("text"), "text");
  const saved = renderContextDocument(context({ idea: "```js\nrun()", problem: "Real problem" }));
  assert.equal(parseContextDocument(saved).problem, "Real problem");
});

test("an idea file fills the fields it names and keeps the rest", () => {
  const parsed = parseIdeaDocument("# LeadDesk\n\nA CRM.\n\n## Problem\n\nLeads get lost\n\n## Users\n\n- sales\n\n## Pricing\n\nFree\n");
  assert.equal(parsed.projectName, "LeadDesk");
  assert.equal(parsed.problem, "Leads get lost");
  assert.deepEqual(parsed.users, ["sales"]);
  assert.match(parsed.idea, /A CRM\.\n\n## Pricing\n\nFree/);
  assert.equal(parseIdeaDocument("# My idea\n\nText").projectName, "");
  assert.match(parseIdeaDocument("Text\n\n## Works offline\n\n## Notes\n\nx").idea, /## Works offline/);
  assert.match(parseIdeaDocument(`# ${"long title ".repeat(10)}\n\n## Notes\n\nx`).idea, /long title/);
  assert.equal(demoteHeadings("# A\n\n## B", 3), "### A\n\n#### B");
});

test("an extra section cannot replace an official field of the context", () => {
  const saved = renderContextDocument(context({ idea: "The real idea" })).replace("## Project Name", "## Summary\n\nMet the client on Monday\n\n## Project Name");
  assert.equal(parseContextDocument(saved).idea, "The real idea");
});

test("comments are ignored, but not when they are inside inline code", () => {
  const read = (idea: string) => parseContextDocument(`# C\n\n## Raw Idea\n\n${idea}\n`).idea;
  assert.equal(read("A linter for `<!--` in files"), "A linter for `<!--` in files");
  assert.equal(read("One <!-- hidden\nstill hidden --> two"), "One \n two");
  assert.equal(read("A stray ` and <!-- hidden --> text"), "A stray ` and  text");
});

test("undecided is recognised in every usual spelling", () => {
  for (const text of ["TBD", "tbd.", "To be decided", "to be determined later", "- To be confirmed", "Cache: to be decided", "TODO: write", "TODO write this later", "| TODO |", "x TBD y", "**To be decided**", "- **Login:** to be decided", "- [ ] to be decided", "- Login: TODO decide provider", "| Frontend | TODO ask Ravi | |", "- Limit: ???", "To be confirmed, ask Ravi", "- Date: to be confirmed with the client on Monday"]) {
    assert.equal(hasPlaceholder(text), true, text);
  }
  for (const text of ["A TODO app", "- TODO list with reminders", "An email to be confirmed by the user", "`TBD` is allowed", "| Pending | To be confirmed by the host in 24 hours |", "- Empty cart: To be confirmed by the host", "TODO board", "Простое TODO приложение", "छात्रों के लिए TODO ऐप"]) {
    assert.equal(hasPlaceholder(text), false, text);
  }
  assert.deepEqual(["TBD", "", "???"].map(isUnknown), [true, true, true]);
  assert.deepEqual(["TBD (ask Ravi)", "To be decided by Ravi", "TODO", "TODO ask Ravi", "**TBD**", "Todo app for students", "Yes"].map(isDecided), [false, false, false, false, false, true, true]);
});

test("huge or hostile lines are read quickly", () => {
  const started = process.cpuUsage();
  parseOutline(`#${" ".repeat(50_000)}\u2028\n# a${" ".repeat(50_000)}b\n`);
  const text = renderBlock("idea", "line\n".repeat(200_000));
  assert.ok(syncDocument(text, context({ idea: "short" })).content.length < 200);
  const features = Array.from({ length: 30_000 }, (_, index) => `Feature ${index}`);
  const table = renderTemplate("{{block:features-table}}", context({ features }));
  assert.equal(syncDocument(table, context({ features: [...features, "One more"] })).updated.length, 1);
  assert.ok(cpuSeconds(started) < 8);
});

test("managed blocks notice edits, ignore line endings and skip broken markers", () => {
  const text = renderBlock("idea", "one\ntwo");
  assert.equal(isEdited(findBlocks(text.replaceAll("\n", "\r\n"))[0]!), false);
  assert.equal(isEdited(findBlocks(text.replace("two", "three"))[0]!), true);
  assert.equal(findBlocks(`<!-- beforecode:idea 1 -->\nlost end\n\n${renderBlock("problem", "p")}`).length, 1);
  assert.equal(findBlocks(`\`\`\`\n${text}\n\`\`\``).length, 0);
});

test("sync updates its own text, keeps edited text and keeps line endings", () => {
  const before = renderTemplate("## P\n\n{{block:problem}}\n\nMy notes\n\n{{block:idea}}\n", context({ idea: "old idea", problem: "old problem" }));
  const edited = before.replace("old idea", "my own idea").replaceAll("\n", "\r\n");
  const result = syncDocument(edited, context({ idea: "new idea", problem: "new problem" }));
  assert.deepEqual([result.updated, result.kept], [["problem"], ["idea"]]);
  assert.match(result.content, /new problem/);
  assert.match(result.content, /my own idea/);
  assert.match(result.content, /My notes/);
  assert.doesNotMatch(result.content, /[^\r]\n/);
});

test("the requirements table gains rows and never loses the person's columns", () => {
  const first = renderTemplate("{{block:features-table}}", context({ features: ["Login"] }));
  const filled = first.replace("| Login | Must | TBD |", "| Login with OTP | Must | Code arrives in 10 seconds |");
  const added = syncDocument(filled, context({ features: ["Login", "Reports"] }));
  assert.match(added.content, /FR-001 \| Login with OTP \| Must \| Code arrives in 10 seconds/);
  assert.match(added.content, /FR-002 \| Reports \| Must \| TBD/);
  assert.doesNotMatch(added.content, /\| Login \|/);
  assert.equal(syncDocument(added.content, context({ features: ["Login", "Reports"] })).updated.length, 0);

  const removed = syncDocument(added.content, context({ features: ["Login"] }));
  assert.match(removed.content, /Reports/);
  assert.match(removed.notes[0]!, /Reports/);

  const blank = renderTemplate("{{block:features-table}}", context({}));
  const started = syncDocument(blank, context({ features: ["Login"] })).content;
  assert.match(started, /FR-001 \| Login/);
  assert.doesNotMatch(started, /FR-\d+ \| TBD/);
});

test("a requirements row with any own text is never removed", () => {
  const table = (head: string, ...rows: string[]) => renderBlock("features-table", [head, head.replace(/[^|]+/g, "---"), ...rows].join("\n"), "");
  const sync = (text: string) => syncDocument(text, context({ features: ["Reports"] })).content;
  const owner = sync(table("| ID | Owner | Requirement | Priority | Acceptance Criteria |", "| FR-001 | TBD | Login with a code | TBD | In 10 seconds |"));
  assert.match(owner, /Login with a code \| TBD \| In 10 seconds/);
  assert.match(owner, /\| FR-002 \| TBD \| Reports \| Must \| TBD \|/);
  const notes = sync(table("| ID | Requirement | Priority | Acceptance Criteria |", "| FR-001 | TBD | Must | TBD | Ask Ravi about limits |"));
  assert.match(notes, /Ask Ravi about limits/);
  const renamed = sync(table("| Requirement ID | Requirement | Priority | Acceptance Criteria |", "| FR-001 | Login | Must | Works |"));
  assert.match(renamed, /\| FR-002 \| Reports \| Must \| TBD \|/);
  const typed = sync(table("| ID | Requirement | Priority | Acceptance Criteria |", "| FR-001 | reports | Must | Monthly |"));
  assert.doesNotMatch(typed, /FR-002/);
});

test("a feature that comes back gets a new row", () => {
  const both = context({ features: ["Login", "Reports"] });
  const start = renderTemplate("{{block:features-table}}", both).replace(/\| FR-002.*\n/, "");
  const removed = syncDocument(start, context({ features: ["Login"] }));
  assert.equal(removed.notes.length, 1);
  assert.equal(syncDocument(removed.content, context({ features: ["Login"] })).notes.length, 0);
  assert.match(syncDocument(removed.content, both).content, /FR-002 \| Reports/);
});

test("context text cannot break a table or use a placeholder", () => {
  const result = renderTemplate("{{projectName}} {{unknown}}\n{{block:features-table}}", context({ projectName: "{{projectType}} $&", features: ["a | b"] }));
  assert.match(result, /^\{\{projectType\}\} \$& \{\{unknown\}\}/);
  assert.match(result, /\| a \\\| b \|/);
});

test("a section only counts when the person wrote something", () => {
  const template = registry.template("trd");
  const status = (body: string) => auditDocument(`# T\n\n## Architecture Overview\n\n${body}\n`, template, registry.boilerplate)[0]!.status;
  assert.equal(status(""), "empty");
  assert.equal(status("TBD"), "empty");
  assert.equal(status("<!-- a long comment with many words in it -->"), "empty");
  assert.equal(status("TBD — choose the simplest architecture that supports the confirmed scope."), "empty", "v0.2 template text");
  assert.equal(status("| A | B |\n|---|---|\n|  |  |"), "empty");
  assert.equal(status("One server"), "partial");
  assert.equal(status("One server and one database. Cache: TBD"), "partial");
  assert.equal(status("One server and one database."), "done");
  assert.equal(status("एक सर्वर और एक डेटाबेस"), "done");
  assert.equal(status("N/A"), "done");
  assert.equal(status("A TODO app for small teams"), "done");
  assert.equal(status("To be decided later"), "empty");
  assert.equal(status("None of this is decided yet. TBD"), "partial");
  assert.equal(status("- TBD\n- N/A\n- TBD"), "partial");
  assert.equal(status("### Web app\n\n### Worker"), "partial");
  assert.equal(status("我们使用一台服务器和数据库"), "done");
  assert.equal(status("数据库"), "partial");
  assert.equal(status("| Task | Status |\n|---|---|\n| Build the login page | TODO |"), "done");
});

test("deleting TBD is not the same as writing something", () => {
  const trd = registry.template("trd");
  const cleared = renderTemplate(trd.content, context({})).replaceAll("TBD", "").replaceAll("|  |", "||");
  for (const section of auditDocument(cleared, trd, registry.boilerplate)) assert.equal(section.status, "empty", section.title);
  const listed = auditDocument("## Reliability and Security\n\n- Login:\n\n  - phone code by SMS\n  - admin password", trd);
  assert.equal(listed[0]!.status, "done");
  const half = cleared.replace(/\| Data storage.*/, "| Data storage | Postgres | The team knows it |");
  assert.equal(auditDocument(half, trd).find((section) => section.title === "Tech Stack")!.status, "partial");
});

test("the empty lines of the templates of 0.3 still count as nothing", () => {
  const status = (name: string, markdown: string) => auditDocument(markdown, registry.template(name), registry.boilerplate)[0]!.status;
  assert.equal(status("trd", "## Tech Stack\n\n| Layer | Choice | Reason |\n|---|---|---|\n| Frontend | TBD | TBD |\n| Backend | TBD | TBD |\n| Database | TBD | TBD |\n"), "empty");
  assert.equal(status("trd", "## Reliability and Security\n\n- Login: TBD\n- Access control: TBD\n- Logging: TBD\n- Error handling: TBD\n"), "empty");
  assert.equal(status("qa-test-plan", "## Scope\n\n- In scope: TBD\n- Out of scope: TBD\n"), "empty");
});

test("short normal answers count, but the sample text of v0.2 does not", () => {
  const template = registry.template("permission-matrix");
  const roles = "- Admin\n- Manager\n- User\n- Guest";
  const current = renderTemplate(template.content, context({})).replace("- TBD", roles);
  const old = `# Permission Matrix\n\n## Roles\n\n${roles}\n\n## Approval Rules\n\nList actions that require approval.\n`;
  assert.equal(auditDocument(current, template, registry.boilerplate)[0]!.status, "done");
  assert.equal(auditDocument(current.replace(/<!--.*-->\n/g, ""), template, registry.boilerplate)[0]!.status, "done");
  assert.deepEqual(auditDocument(old, template, registry.boilerplate).map((section) => section.status), ["empty", "empty", "missing"]);
  assert.equal(auditDocument(old.replace("- Guest", "- Accountant"), template, registry.boilerplate)[0]!.status, "done");
});

test("every built-in template starts at zero and is valid", () => {
  for (const pack of registry.packs) assert.deepEqual(lintTemplates(pack), []);
  for (const template of registry.templates.values()) {
    const rendered = renderTemplate(template.content, context({}));
    assert.doesNotMatch(rendered, /\{\{/, template.name);
    for (const section of auditDocument(rendered, template)) {
      assert.equal(section.status, "empty", `${template.name}: ${section.title}`);
    }
  }
});

test("documents are found by exact name, number or alias", () => {
  const prd = registry.template("prd");
  assert.equal(findDocument(prd, ["not-prd.md", "05-prd.md"]), "05-prd.md");
  assert.equal(findDocument(prd, ["not-prd.md"]), null);
  assert.equal(findDocument(registry.template("database-schema"), ["05-erd.md"]), "05-erd.md");
});

test("questions are answered by a tick, by an answer or by the context", () => {
  const document = renderQuestionsDocument(context({ idea: "x" }));
  assert.deepEqual(parseQuestions(document).filter((question) => question.answered).map((question) => question.id), ["idea"]);
  const settled = settleQuestions(document, context({ idea: "x", problem: "p" }));
  assert.equal(settled.settled.length, 1);
  assert.match(settled.content, /- \[x\] What user or business problem.*\n {2}- Answer: see 00-project-context\.md/);
  const answered = (body: string) => parseQuestions(`- [ ] A?\n${body}`)[0]!;
  assert.equal(answered("  - Answer: TBD (ask Ravi)").answered, false);
  assert.equal(answered("  - **Answer:** By phone").answer, "By phone");
  assert.equal(answered("- Answer: By phone").answer, "By phone");
  assert.equal(answered("  - Answer:\n    - Phone\n    - Email").answer, "Phone Email");
  assert.equal(answered("\nUnrelated text").answered, false);
  assert.equal(answered("  - Answer: TBD\n  - Note: ask Ravi on Monday").answered, false);
  assert.equal(answered("  Ask Priya\n  - Answer: TBD\n    - call on Friday").answered, false);
  assert.equal(answered("  <!-- a hidden note -->").answered, false);
  assert.equal(answered("  - Answer:\n  - 40% weekly return\n  - Ten paying teams").answer, "40% weekly return Ten paying teams");
  assert.equal(answered("  - Answer:\n- [ ] B?\n  - Answer: yes").answered, false);
  const checklist = parseQuestions("- [ ] A?\n  - Answer:\n    - [ ] Print an invoice\n    - [ ] Pay by card\n- [ ] B?");
  assert.deepEqual(checklist.map((item) => [item.text, item.answered]), [["A?", true], ["B?", false]]);
  assert.equal(answered("  - Answer: see the login flow in 06-ux-flows.md").answer, "see the login flow in 06-ux-flows.md");
  const ticked = settleQuestions(document, context({ idea: "x", tech: ["Node"] })).content;
  assert.deepEqual(settleQuestions(ticked, context({ idea: "x" })), { content: document, settled: [], reopened: ["Which frontend, backend, database and login system should be used?"] });
  const old = settleQuestions("- Which features are mandatory for MVP launch?\n", context({ features: ["Login"] }));
  assert.equal(old.content, "- [x] Which features are mandatory for MVP launch?\n");
  assert.equal(settleQuestions(document, context({ idea: "x", problem: "TBD, ask Raj" })).settled.length, 0);
  assert.equal(parseQuestions("- [ ] A?\n  - Answer: yes\n- [ ] B?\n  - Answer: TBD\n- [x] C?\n- Old style?").filter((item) => !item.answered).length, 2);
});

test("a wrong pack file gets one clear list of mistakes", () => {
  assert.throws(() => parseManifest({ schema: 1, name: "x", templates: { a: { file: "../a.md" }, "Bad Name": {} }, types: { t: {} } }, "pack.json"), (error: Error) => {
    assert.match(error.message, /plain \.md file name/);
    assert.match(error.message, /Bad Name/);
    assert.match(error.message, /at least one template/);
    return true;
  });
  assert.throws(() => parseManifest({ schema: 2 }, "pack.json"), /cannot read/);
  assert.throws(() => parseManifest([], "pack.json"), /JSON object/);
});

test("typing mistakes get a suggestion, unrelated words do not", () => {
  assert.equal(closest("strat", ["start", "score"]), "start");
  assert.equal(closest("sass", ["saas", "crm"]), "saas");
  assert.equal(closest("zebra", ["start", "score"]), undefined);
});

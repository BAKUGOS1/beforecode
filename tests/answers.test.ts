import assert from "node:assert/strict";
import test from "node:test";
import { emptyContext, parseContextDetails, parseContextDocument, parseIdeaDetails, parseIdeaDocument, renderContextDocument, type ProjectContext } from "../src/core/context.js";
import { collectAnswers, parseQuestions, renderQuestionsDocument } from "../src/core/questions.js";
import { missingBlocks, renderTemplate, syncDocument } from "../src/core/template.js";
import { Sandbox } from "./helpers.js";

const CONTEXT = "docs/00-project-context.md";
const QUESTIONS = "docs/01-open-questions.md";
const context = (values: Partial<ProjectContext> = {}): ProjectContext => ({ ...emptyContext(), projectName: "Demo", projectType: "small", ...values });
const start = (box: Sandbox, ...more: string[]) => box.ok("start", "--type", "saas", "--idea", "Court booking", ...more);
/** Writes an answer below the question with this id. */
const reply = async (box: Sandbox, id: string, answer: string) =>
  box.edit(QUESTIONS, new RegExp(`(?<=question:${id} -->\\n  - Answer:) .*`), answer.startsWith("\n") ? answer : ` ${answer}`);
const section = (text: string, title: string) => text.split(`\n## ${title}\n`)[1]!.split("\n## ")[0]!;

test("goals are written once and reach the brief, the PRD and later edits", () =>
  Sandbox.use(async (box) => {
    await start(box, "--goals", "No double bookings, Fees arrive on time");
    assert.match(await box.read(CONTEXT), /## Goals\n\n- No double bookings\n- Fees arrive on time\n/);
    for (const name of ["03-project-brief.md", "05-prd.md"]) assert.match(section(await box.read(`docs/${name}`), "Goals"), /- No double bookings\n- Fees arrive on time/);
    await box.edit(CONTEXT, "- Fees arrive on time", "- Fees arrive before the 5th");
    await box.ok("sync");
    assert.match(section(await box.read("docs/05-prd.md"), "Goals"), /before the 5th/);
  }));

test("commands stay optional: shown as TBD with a hint, never a gap", () =>
  Sandbox.use(async (box) => {
    await start(box);
    const saved = await box.read(CONTEXT);
    assert.match(saved, /## Commands\n\n<!-- [^\n]+ -->\n\n- TBD\n/);
    assert.deepEqual((await box.json("check")).contextGaps, ["Problem", "Target Users", "MVP Features"]);
    await box.edit(CONTEXT, /(?<=## Commands\n\n<!-- [^\n]+ -->\n\n)- TBD/, "```sh\n# install\nnpm ci\nnpm test -- --watch=false, verbose\ngo vet ./...\n```");
    const { context, notUsed } = parseContextDetails(await box.read(CONTEXT));
    assert.deepEqual(context.commands, ["npm ci # install", "npm test -- --watch=false, verbose", "go vet ./..."]);
    assert.deepEqual(notUsed, []);
    assert.deepEqual(parseContextDocument(renderContextDocument(context)), context);
  }));

test("commands are read line by line, but only when they can be run", () => {
  const read = (body: string, title = "Setup") => parseIdeaDocument(`# Khata\n\nA ledger.\n\n## ${title}\n\n${body}\n`);
  assert.deepEqual(read("- `npm ci`\n- `npm test`, before every commit").commands, ["`npm ci`", "`npm test`, before every commit"]);
  assert.deepEqual(read("Run npm test.", "Tests").commands, ["Run npm test."]);
  assert.deepEqual(read("```\n$ docker run \\\n  -p 80:80 app\n```", "How to run").commands, ["docker run -p 80:80 app"]);
  assert.deepEqual(read("npm ci\n\n## Tests\n\nnpm test").commands, ["npm ci", "npm test"], "both sections count");
  for (const [title, body] of [["Tests", "Students take tests with 10 questions."], ["Setup", "Two cameras above the counter"], ["Commands", "- /play a song\n- `himkan start`"]]) {
    const { commands, idea } = read(body!, title);
    assert.deepEqual([commands, idea.includes(body!)], [[], true], title);
  }
});

test("a context file from 0.3 gets no new gap and no new section", () =>
  Sandbox.use(async (box) => {
    await start(box, "--problem", "p", "--users", "u", "--features", "f");
    const old = (await box.read(CONTEXT)).replace(/## Goals\n\n- TBD\n\n/, "").replace(/## Commands\n[\s\S]*?(?=## BeforeCode)/, "");
    await box.write(CONTEXT, old);
    await box.ok("sync");
    assert.equal(await box.read(CONTEXT), old);
    assert.deepEqual((await box.json("check")).contextGaps, []);
  }));

test("an answer reaches every document that needs it, and only the open ones say TBD", () =>
  Sandbox.use(async (box) => {
    await start(box);
    const before = (await box.json("check")).score;
    await reply(box, "metric", "50 bookings a week");
    await reply(box, "screens", "\n    - Calendar\n    - My bookings\n      - cancel");
    await reply(box, "integrations", "None");
    await reply(box, "critical", "Booking and paying");
    assert.ok((await box.json("doctor")).outdated.includes("docs/05-prd.md"));
    await box.ok("sync");
    assert.match(section(await box.read("docs/03-project-brief.md"), "Success Criteria"), /50 bookings a week/);
    assert.match(section(await box.read("docs/05-prd.md"), "Success Metrics"), /50 bookings a week/);
    const screens = section(await box.read("docs/06-ux-flows.md"), "Screens");
    assert.match(screens, /-->\n- Calendar\n- My bookings\n {2}- cancel\n<!--/);
    assert.match(screens, /\| Screen \| Purpose \| Key Actions \|\n\|---\|---\|---\|\n\| TBD/, "the table is still there");
    assert.match(section(await box.read("docs/07-trd.md"), "Integrations"), /-->\nNone\n<!--/);
    assert.match(section(await box.read("docs/08-database-schema.md"), "Entities"), /beforecode:answer-data \w+ -->\nTBD\n/);
    assert.match(await box.ok("sync"), /already up to date/);
    const check = await box.json("check");
    assert.ok(check.score > before);
    const status = (template: string, title: string) => check.documents.find((doc: any) => doc.template === template).sections.find((item: any) => item.title === title).status;
    assert.deepEqual([status("prd", "Success Metrics"), status("trd", "Integrations"), status("ux-flows", "Screens")], ["done", "done", "partial"]);
  }));

test("a document that is added later gets the answers too", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Bills", "--users", "owners, staff");
    await reply(box, "integrations", "Razorpay for payments");
    await box.ok("add", "trd");
    await box.ok("add", "permission-matrix");
    const names = await box.list("docs");
    const read = (part: string) => box.read(`docs/${names.find((name) => name.endsWith(part))}`);
    assert.match(section(await read("trd.md"), "Integrations"), /Razorpay for payments/);
    assert.match(section(await read("permission-matrix.md"), "Roles"), /- owners\n- staff/);
  }));

test("text a person wrote inside an answer block stays, without a complaint while the question is open", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await box.edit("docs/05-prd.md", /(?<=answer-metric \w+ -->\n)TBD/, "Half of the owners come back");
    assert.doesNotMatch(await box.ok("sync"), /Left alone/);
    await reply(box, "metric", "50 bookings a week");
    assert.match(await box.ok("sync"), /Left alone because you edited them:\n- docs\/05-prd\.md: answer-metric/);
    assert.match(await box.read("docs/05-prd.md"), /Half of the owners come back/);
  }));

test("an answer block follows the state of its question", () => {
  const block = (id: string, text: string) => syncDocument(renderTemplate(`{{block:answer-${id}}}`, context()), context(), collectAnswers(text)).content.split("\n").slice(1, -1).join("\n");
  const question = (answer: string, box = " ") => `- [${box}] What? <!-- question:metric -->\n  - Answer: ${answer}\n`;
  assert.equal(block("metric", question("TBD, ask Ravi")), "TBD");
  assert.equal(block("metric", question("TBD", "x")), "", "settled somewhere else, so TBD would be wrong");
  assert.equal(block("metric", question("50 <!-- from Asha -->")), "50");
  assert.equal(block("metric", "- What is the primary success metric for v1?\n  - 50 a week\n"), "50 a week", "a file from 0.2");
  assert.equal(collectAnswers(question("## Big")).get("metric"), "### Big");

  // Somebody who deletes an answered question does not want its answer to disappear.
  const filled = renderTemplate("{{block:answer-metric}}", context(), new Map([["metric", "50 a week"]]));
  assert.equal(syncDocument(filled, context(), collectAnswers("")).content, filled);
  assert.equal(syncDocument(filled, context()).content, filled);
  // A question that the project context answers.
  assert.match(renderTemplate("{{block:answer-users}}", context({ users: ["owners"] })), /- owners/);
});

test("documents from 0.3 are not called incomplete for blocks they never had", () =>
  Sandbox.use(async (box) => {
    await start(box, "--goals", "Fewer calls");
    for (const name of (await box.list("docs")).slice(2)) {
      const text = await box.read(`docs/${name}`);
      await box.write(`docs/${name}`, text.replace(/<!-- beforecode:(?:goals|answer-\S+) .*-->\n[\s\S]*?\n<!-- \/.*-->/g, "- TBD"));
    }
    await reply(box, "metric", "50 bookings a week");
    assert.deepEqual((await box.json("doctor")).unmanaged, []);
    // The two markers alone are enough to join in.
    await box.edit("docs/05-prd.md", /(?<=## Success Metrics\n\n<!-- .* -->\n\n)- TBD/, "<!-- beforecode:answer-metric -->\n<!-- /beforecode:answer-metric -->");
    await box.ok("sync");
    assert.match(await box.read("docs/05-prd.md"), /answer-metric \w+ -->\n50 bookings a week\n/);
  }));

test("missing markers of the first blocks are still reported", () => {
  assert.deepEqual(missingBlocks("## Problem\n\n{{block:problem}}\n\n## Goals\n\n{{block:goals}}\n", "## Problem\n\nMine\n\n## Goals\n\nMine\n"), ["problem"]);
});

const IDEA = `# Khata

A ledger for shops.

## Goals

- Udhaar is paid back sooner

## Success metrics

- 50 orders in week one

## Integrations

- Razorpay
- Twilio, for OTP

## Performance

Opens in 2 seconds on a cheap phone.

## Security

- OTP login
- Daily backup

## Pricing

Free
`;

test("facts in an idea file become answers, not text that says so and a question that does not", () =>
  Sandbox.use(async (box) => {
    await box.write("idea.md", IDEA);
    const out = await box.ok("start", "--from", "idea.md", "--type", "saas");
    assert.match(out, /Understood: Goals, Success Metric \(from "Success metrics"\), Integrations, Limits \(from "Performance"\), Limits \(from "Security"\)\nKept in the idea: "Pricing"/);
    const saved = parseContextDocument(await box.read(CONTEXT));
    assert.deepEqual([saved.idea, saved.goals], ["A ledger for shops.\n\n### Pricing\n\nFree", ["Udhaar is paid back sooner"]]);
    const questions = await box.read(QUESTIONS);
    assert.match(questions, /\[x\] What is the main success metric.*\n {2}- Answer: 50 orders in week one\n/);
    assert.match(questions, /\[x\] Which integrations.*\n {2}- Answer:\n {4}- Razorpay\n {4}- Twilio, for OTP\n/);
    assert.match(questions, /\[x\] Which performance.*\n {2}- Answer:\n {4}- Performance: Opens in 2 seconds on a cheap phone\.\n {4}- Security:\n {6}- OTP login\n {6}- Daily backup\n/);
    assert.match(section(await box.read("docs/05-prd.md"), "Non-functional Requirements"), /- Security:\n {2}- OTP login\n/);
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /### Decisions\n\n- .*success metric.*\*\*50 orders in week one\*\*/);
    assert.doesNotMatch(agents.split("### Open questions")[1]!, /success metric|integrations|performance/);
    assert.match(await box.ok("sync"), /already up to date/);
  }));

test("a section that cannot become an answer without losing something stays in the idea", () => {
  const read = (body: string, title = "Integrations") => parseIdeaDetails(`# Khata\n\nA ledger.\n\n## ${title}\n\n${body}\n`);
  for (const body of ["### Payments\n\nRazorpay", "Uses this:\n\n```\nPOST /pay\n```", "One\n\n---\n\nTwo"]) {
    const { answers, context, notUsed } = read(body);
    assert.deepEqual([answers.size, notUsed.length], [0, 1], body);
    assert.ok(context.idea.includes(body), body);
  }
  const open = read("TBD, ask Ravi");
  assert.deepEqual([open.answers.get("integrations"), open.understood], ["TBD, ask Ravi", []]);
  assert.equal(parseQuestions(renderQuestionsDocument(open.context, { answers: open.answers })).find((item) => item.id === "integrations")!.answered, false);
  assert.deepEqual([read("TBD").answers.size, read("TBD").context.idea], [0, "A ledger."]);
  const labels = parseIdeaDetails("A ledger.\nSuccess metric: 50 shops\nKPIs: 10 a day\n- Security: locks the shutter\n");
  assert.deepEqual([...labels.answers], [["metric", "- Success metric: 50 shops\n- KPIs: 10 a day"]]);
  assert.match(labels.context.idea, /- Security: locks the shutter/);
});

test("answers from an idea file read back exactly as they were written", () => {
  for (const text of ["50 orders", "One.\nTwo.", "One.\n\nTwo.", "- a\n- b\n\n  more\n  - c", "1. a\n2. b", "- [ ] a\n- [x] b?", "| A | B |\n|---|---|\n| 1 | 2 |", "Answer: yes\nAnswer: no", "`<!--` and -->", "Who pays?\n- the owner?"]) {
    const document = renderQuestionsDocument(context(), { answers: new Map([["limits", text], ["metric", text]]) });
    const answers = collectAnswers(document);
    assert.deepEqual([answers.get("metric"), answers.get("limits")], Array(2).fill(text.replace("<!--", "&lt;!--").replace("-->", "--&gt;")), text);
    assert.equal(parseQuestions(document).length, 14, text);
  }
});

test("thousands of answers and commands are read quickly", () => {
  const started = Date.now();
  parseIdeaDocument("## Security\n\n- x\n".repeat(20_000));
  parseIdeaDocument(`## Setup\n\n${"make a ".repeat(5_000)}\n\n${"## Setup\n\nnpm ci \\\n".repeat(1_000)}`);
  parseIdeaDocument(`## Commands\n\nnpm ci ${"1".repeat(50_000)}\`x\n${"`npm run ".repeat(5_000)}`);
  collectAnswers(renderQuestionsDocument(context(), { answers: new Map([["limits", "- x\n".repeat(20_000).trim()]]) }));
  assert.ok(Date.now() - started < 5_000, `${Date.now() - started} ms`);
});

test("the interview asks for goals and says how it read an answer that sounds undecided", () =>
  Sandbox.use(async (box) => {
    const { out, code, err } = await box.answer(["Demo", "Bills", "friends", "not sure", "Nobody forgets a bill", "", "TBD, ask Ravi", "", "", "", ""], "start");
    assert.equal(code, 0, err);
    assert.match(out, /What problem does it solve\?: Understood as "not decided yet", so this stays open\.\n/);
    assert.match(out, /Must-have features[^\n]*: Saved as a note\. It still counts as not decided\.\n/);
    assert.match(await box.read(CONTEXT), /## Goals\n\n- Nobody forgets a bill\n/);
  }));

const PANTRY = `# Pantry

What is in the kitchen.

## Screens

- Shelf list
- Add item

## Data model

| Table | Fields |
|---|---|
| item | name, amount |

## Success metrics

- 100 families
- 80% open it weekly
`;

test("an answer with several lines keeps them in AGENTS.md, and no fact leaves the documents", () =>
  Sandbox.use(async (box) => {
    await box.write("idea.md", PANTRY);
    await box.ok("start", "--from", "idea.md", "--type", "small");
    const { idea } = parseContextDocument(await box.read(CONTEXT));
    assert.equal(idea, "What is in the kitchen.\n\n### Screens\n\n- Shelf list\n- Add item\n\n### Data model\n\n| Table | Fields |\n|---|---|\n| item | name, amount |", "no document of a small app shows these two");
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /- What is the main success metric for v1\?\n\n {2}- 100 families\n {2}- 80% open it weekly\n\n- Which screens/);
    assert.match(agents, /audited\?\n\n {2}\| Table \| Fields \|\n {2}\|---\|---\|\n {2}\| item \| name, amount \|\n\n###/);
    assert.match(await box.ok("sync"), /already up to date/);

    await box.ok("start", "--from", "idea.md", "--type", "saas", "--force");
    assert.equal(parseContextDocument(await box.read(CONTEXT)).idea, "What is in the kitchen.", "a SaaS plan has a place for each of them");
  }));

test("the commands of a product stay in the idea, and only commands of the project are taken", () => {
  const read = (title: string, body: string) => parseIdeaDetails(`# Shiplog\n\nA changelog.\n\n## ${title}\n\n${body}\n`);
  const kept: [string, string][] = [
    ["Commands", "- `npx shiplog init` creates the config file\n- `npx shiplog publish` opens a GitHub release"],
    ["Commands", "- `npm install -g shiplog` puts it on your computer"],
    ["Commands", "- npm test runs the tests of the user"],
    ["Commands", "- `npm ci`\n- `shiplog draft`"],
    ["Setup", "The owner mounts two cameras and connects docker containers that we ship on a small box."],
    ["Setup", "Bundle prices are set by the owner, and python developers can add more."],
    ["How to run", "- `npx shiplog init`"]
  ];
  for (const [title, body] of kept) {
    const { context, notUsed } = read(title, body);
    assert.deepEqual([context.commands, context.idea.includes(body), notUsed.map((item) => item.section)], [[], true, [title]], body);
  }
  const lines = ["npm ci && npm test", "npm run build:web", "pnpm test --watch", "pip install -r requirements.txt", "docker compose up -d", "make test", "go test ./...", "python -m pytest", "`cargo test`", "Tests: pytest", "./gradlew build", "npx playwright test --ui", "npm run dev # port 3000"];
  assert.deepEqual(read("Commands", lines.map((line) => `- ${line}`).join("\n")).context.commands, lines);
});

test("the sign of a prompt is not a part of the command", () => {
  const read = (body: string) => parseIdeaDocument(`# Khata\n\nA ledger.\n\n## How to run\n\n${body}\n`).commands;
  assert.deepEqual(read("> npm install\n>\n> npm start"), ["npm install", "npm start"]);
  assert.deepEqual(read("```\nPS C:\\Users\\my name\\app> npm ci\nC:\\app>npm test\nPS> npm start\n$ npm run dev > log.txt\n```"), ["npm ci", "npm test", "npm start", "npm run dev > log.txt"]);
  assert.deepEqual(read("- $ npm ci\n- `> npm test`\n- $HOME/run.sh"), ["npm ci", "`npm test`", "$HOME/run.sh"]);
});

test("doctor and sync name the questions file for the parts that an answer fills", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Bills");
    const doctor = await box.ok("doctor");
    assert.match(doctor, /- Success Criteria: empty \(comes from docs\/01-open-questions\.md\)/);
    assert.match(doctor, /- Goals: empty \(comes from the project context\)/);
    await box.ok("add", "permission-matrix");
    assert.match(await box.ok("doctor"), /- Roles: empty \(comes from the project context\)/);

    // Ticked without an answer: nothing will fill the section, so it is one to write.
    await box.edit(QUESTIONS, /- \[ \](?= What is the main success)/, "- [x]");
    await box.edit(QUESTIONS, /(?<=question:metric -->\n) {2}- Answer: TBD\n/, "");
    await box.ok("sync");
    assert.match(await box.ok("doctor"), /- Success Criteria: empty\n/);

    await box.edit("docs/04-prd.md", /(?<=answer-metric \w+ -->\n)/, "Half of them come back\n");
    await reply(box, "limits", "Opens in a second");
    await box.edit(QUESTIONS, /(?<=question:metric -->\n)/, "  - Answer: 100 families\n");
    assert.match(await box.ok("sync"), /- docs\/04-prd\.md: answer-metric\nTo take the value from docs\/01-open-questions\.md again, delete/);
    await box.edit("docs/04-prd.md", /(?<=beforecode:idea \w+ -->\n)Bills/, "My bills");
    await box.edit(CONTEXT, "Bills", "All bills");
    assert.match(await box.ok("sync"), /To take the value from docs\/00-project-context\.md or docs\/01-open-questions\.md again/);
  }));

test("when only answers are missing, doctor does not ask to fill in the sections as well", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Bills");
    await box.finish();
    for (const name of ["03-project-brief.md", "04-prd.md"]) await box.edit(`docs/${name}`, /(?<=beforecode:answer-metric) \w+ -->\n[^\n]+/, " fc828d16 -->\nTBD");
    await reply(box, "metric", "TBD");
    const doctor = await box.ok("doctor");
    assert.match(doctor, /Answer 1 open question in/);
    assert.doesNotMatch(doctor, /Fill in the other sections/);
  }));

test("a project type that nobody knows yet is guessed, and the interview says so", () =>
  Sandbox.use(async (box) => {
    for (const answer of ["dont know", "TBD, ask Ravi"]) {
      const { out, code, err } = await box.answer(["Demo", "Bills", "", "", "", answer, "", "", "", "", ""], "start", "--force");
      assert.equal(code, 0, err);
      assert.match(out, /Project type [^\n]*: Understood as "not decided yet", so BeforeCode will guess it from the idea\.\n/);
      assert.doesNotMatch(out, /stays open|not in the list|Saved as a note/);
    }
  }));

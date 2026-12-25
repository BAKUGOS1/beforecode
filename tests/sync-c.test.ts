import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { renderBlock } from "../src/core/blocks.js";
import { emptyContext, parseContextDocument, type ProjectContext } from "../src/core/context.js";
import { moveAnswers, renderQuestionsDocument, settleQuestions } from "../src/core/questions.js";
import { isRewording, readRequirements } from "../src/core/requirements.js";
import { renderTemplate, syncDocument } from "../src/core/template.js";
import { Sandbox } from "./helpers.js";

const CONTEXT = "docs/00-project-context.md";
const QUESTIONS = "docs/01-open-questions.md";
const PRD = "docs/04-prd.md";
const context = (values: Partial<ProjectContext>): ProjectContext => ({ ...emptyContext(), projectName: "Demo", projectType: "small", ...values });
const table = (...features: string[]) => renderTemplate("{{block:features-table}}", context({ features }));
const sync = (text: string, ...features: string[]) => syncDocument(text, context({ features }));
const start = (box: Sandbox, ...more: string[]) => box.ok("start", "--type", "small", "--idea", "Court booking", ...more);
/** Writes an answer below the question with this id. */
const reply = async (box: Sandbox, id: string, answer: string) => {
  const text = await box.read(QUESTIONS);
  await box.write(QUESTIONS, text.replace(new RegExp(`(question:${id} -->\\n  - Answer:) TBD`), (_, label: string) => `${label} ${answer}`));
};

test("answers to the open questions reach the context, the documents and the handoff", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await reply(box, "problem", "Nobody knows which slot is free");
    await reply(box, "users", "residents, committee");
    await reply(box, "features", "See free slots, book a slot, cancel a booking");
    await reply(box, "metric", "50 bookings a week");
    const doctor = await box.json("doctor");
    assert.match(doctor.nextSteps[0], /Run beforecode sync to move your answers/);
    assert.match(await box.ok("sync"), /Moved 3 answers into docs\/00-project-context\.md: Problem, MVP Features, Target Users/);

    const saved = await box.read(CONTEXT);
    assert.match(saved, /## Problem\n\nNobody knows which slot is free\n\n## Target Users\n\n- residents\n- committee\n/);
    assert.match(await box.read(PRD), /FR-003 \| cancel a booking/);
    const questions = await box.read(QUESTIONS);
    assert.match(questions, /\[x\] What user or business problem.*\n {2}- Answer: see 00-project-context\.md/);
    assert.match(questions, /Answer: 50 bookings a week/);
    assert.deepEqual((await box.json("check")).contextGaps, []);
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /### Build in v1\n\n- FR-001 \(Must\): See free slots\. Done when: TBD\n- FR-002 \(Must\): book a slot/);
    assert.doesNotMatch(agents, /### (?:Problem|Users|Build in v1)\n\n(?:- )?TBD/);
    assert.match(await box.ok("sync"), /already up to date/);
  }));

test("two different answers are reported and neither is changed", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await reply(box, "problem", "Slots get booked twice");
    await box.edit(CONTEXT, "## Problem\n\nTBD", "## Problem\n\nNobody knows which slot is free");
    const before = await box.read(QUESTIONS);
    assert.match(await box.ok("sync"), /Please review:\n- docs\/01-open-questions\.md: .*What user or business problem/);
    assert.equal(await box.read(QUESTIONS), before);
    assert.match(await box.read(CONTEXT), /Nobody knows which slot is free/);
  }));

test("an answer written as a list keeps its items, and a note in the context stays", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "TBD, ask Ravi");
    await box.edit(QUESTIONS, "Which features are mandatory for the first launch? <!-- question:features -->\n  - Answer: TBD", "Which features are mandatory for the first launch? <!-- question:features -->\n  - Answer:\n    - Book a slot, with OTP\n    - Reports:\n      - daily\n      - monthly");
    await box.ok("sync");
    assert.match(await box.read(CONTEXT), /- Book a slot, with OTP\n- Reports: daily; monthly\n\n- TBD, ask Ravi\n/);
    assert.match(await box.read(QUESTIONS), /question:features -->\n {2}- Answer: see 00-project-context\.md\n- \[ \]/);
    assert.match(await box.read(PRD), /FR-002 \| Reports: daily; monthly/);
  }));

test("an answer that cannot be moved whole stays where it is", () =>
  Sandbox.use(async (box) => {
    await start(box);
    await reply(box, "problem", "Double bookings <!-- heard this from Asha -->");
    await reply(box, "tech", "see the table in 07-trd.md");
    const before = await box.read(QUESTIONS);
    assert.match(await box.ok("sync"), /copy the answer to "What user or business problem/i);
    assert.equal(await box.read(QUESTIONS), before);
  }));

test("a question opens again when its answer leaves the context", () =>
  Sandbox.use(async (box) => {
    await start(box, "--tech", "Node, Postgres", "--out", "Invoicing");
    assert.match(await box.read(QUESTIONS), /\[x\] Which frontend.*\n {2}- Answer: see 00-project-context\.md/);
    await box.edit(CONTEXT, "- Node\n- Postgres", "- TBD");
    await box.edit(CONTEXT, "- Invoicing", "- TBD");
    assert.match(await box.ok("sync"), /Opened 2 questions again/);
    assert.match(await box.read(QUESTIONS), /\[ \] Which frontend.*\n {2}- Answer: TBD/);
  }));

test("a tick made by sync is taken back even when the answer line holds a note", () => {
  const before = "- [ ] Which tech? <!-- question:tech -->\n  - Answer: TBD, ask Ravi\n";
  const ticked = settleQuestions(before, context({ tech: ["Node"] })).content;
  assert.match(ticked, /^- \[x\] .*\n {2}- Answer: TBD, ask Ravi\n$/);
  const open = settleQuestions(ticked, context({}));
  assert.deepEqual([open.content, open.reopened], [before, ["Which tech?"]]);
  const own = before.replace("[ ]", "[x]");
  assert.equal(settleQuestions(own, context({})).content, own, "a tick by the person stays");
});

test("a cleared requirements table comes back", () => {
  const body = (text: string) => text.split("\n").slice(1, -1).join("\n");
  const full = table("Leads", "Reports");
  const cleared = full.replace(body(full), "");
  assert.equal(sync(cleared, "Leads", "Reports").content, full);
  const noRows = full.replace(/\| FR-.*\n/g, "");
  const headOnly = noRows.replace(/\|---.*\n/, "");
  const blank = full.replace(/\| FR-.*\n/g, "|  |  |  |  |\n");
  const reset = noRows.replace(/(\|---.*\n)/, "$1| FR-001 | TBD | Must | TBD |\n");
  for (const text of [noRows, headOnly, blank, reset, headOnly.replace("Criteria |\n", "Criteria |\n|  |  |  |  |\n")]) assert.equal(sync(text, "Leads", "Reports").content, full);
  const own = full.replace("| Leads | Must |", "| TBD | Should |").replace("| Reports |", "| TBD |");
  assert.equal(sync(own, "Leads", "Reports").content, own, "a priority the person chose is not empty");
  const noted = headOnly.replace("Criteria |\n", "Criteria |\nWe keep the list in the tracker.\n");
  assert.equal(sync(noted, "Leads", "Reports").content, noted);
  const prose = full.replace(body(full), "We keep the list in the tracker.");
  assert.equal(sync(prose, "Leads", "Reports").content, prose);
});

test("a reworded feature keeps its id, priority and criteria", () => {
  const filled = table("Login", "Export").replace("| Login | Must | TBD |", "|  Login  | Should | Code in 10 s |");
  for (const name of ["Log in", "Login: by phone", "Login with OTP", "Logins"]) {
    const { content, notes } = sync(filled, name, "Export");
    assert.match(content, new RegExp(`\\| FR-001 \\| ${name} \\| Should \\| Code in 10 s \\|`));
    assert.doesNotMatch(content, /FR-003/);
    assert.deepEqual(notes, [`renamed: Login -> ${name} (FR-001 kept)`]);
    assert.equal(sync(content, name, "Export").content, content);
    assert.deepEqual(sync(content, name, "Export").notes, []);
  }
});

test("a different feature never inherits a row", () => {
  const filled = table("Import customer data", "Login").replace("| Import customer data | Must | TBD |", "| Import customer data | Must | Reads CSV |");
  for (const name of ["Export customer data", "Invoices"]) {
    const { content, notes } = sync(filled, name, "Login");
    assert.match(content, /FR-001 \| Import customer data \| Must \| Reads CSV/);
    assert.match(content, new RegExp(`FR-003 \\| ${name} \\| Must \\| TBD`));
    assert.match(notes[0]!, new RegExp(`Import customer data.*${name}`));
  }
  assert.match(sync(filled, "Import customers", "Log in").content, /FR-004/, "two changes at once are not guessed");
});

test("a row that is planned for later is not a conflict", () => {
  const filled = table("Login", "Reports");
  for (const priority of ["Won't", "Won’t have", "**Later**", "Out of scope"]) {
    assert.deepEqual(sync(filled.replace("| Reports | Must", `| Reports | ${priority}`), "Login").notes, []);
  }
  assert.match(sync(filled, "Login").notes[0]!, /Reports/);
});

test("a reworded feature that is planned for later stays later", () => {
  const filled = table("Login", "Book slot").replace("| Login | Must | TBD |", "| Login | Later | Code in 10 s |");
  const { content, notes } = sync(filled, "Log in", "Book slot");
  assert.match(content, /FR-001 \| Log in \| Later \| Code in 10 s/);
  assert.doesNotMatch(content, /FR-003/);
  assert.deepEqual(notes, ["renamed: Login -> Log in (FR-001 kept)"]);

  // Another row that left the context long ago does not get in the way.
  const older = sync(table("Login", "Reports").replace("| Reports | Must", "| Reports | Later"), "Login").content;
  assert.deepEqual(sync(older, "Log in").notes, ["renamed: Login -> Log in (FR-001 kept)"]);

  // The same edit next to a new feature is not guessed, but it is not silent either.
  const both = sync(filled, "Log in", "Book slot", "Export");
  assert.match(both.notes[0]!, /FR-001 Login\. New: FR-003 Log in, FR-004 Export/);

  const two = table("Login: by phone", "Login with OTP").replaceAll("| Must |", "| Later |");
  const unsure = sync(two, "Login");
  assert.match(unsure.notes[0]!, /FR-001 Login: by phone, FR-002 Login with OTP\. New: FR-003 Login/);
  assert.deepEqual(unsure.conflicts, []);
  assert.deepEqual(sync(unsure.content, "Login").notes, []);
});

test("a deleted divider does not turn the heading into a requirement", () => {
  const broken = table("Login").replace(/\|---.*\n/, "");
  assert.deepEqual(readRequirements(broken).map((item) => item.text), ["Login"]);
  assert.equal(sync(broken, "Login", "Export").content, table("Login", "Export"));
});

test("the same edit in the context and in a document does not freeze the block", () => {
  const block = renderBlock("problem", "Lost in chats").replace("chats", "WhatsApp");
  const adopted = syncDocument(block, context({ problem: "Lost in WhatsApp" }));
  assert.equal(adopted.content, renderBlock("problem", "Lost in WhatsApp"));
  const next = syncDocument(adopted.content, context({ problem: "Lost in WhatsApp and email" }));
  assert.deepEqual([next.updated, next.kept], [["problem"], []]);
});

test("text outside the markers keeps every byte", () => {
  const block = renderBlock("idea", "old").replaceAll("\n", "\r\n");
  const text = `\uFEFF# Mine\r\none\ntwo\rthree  \n  ${block}  \nafter\r\nlast`;
  const expected = text.replace(block, renderBlock("idea", "new\n\nidea").replaceAll("\n", "\r\n"));
  assert.equal(syncDocument(text, context({ idea: "new\n\nidea" })).content, expected);
  const first = `\uFEFF${renderBlock("idea", "old")}\n\r\n`;
  assert.equal(syncDocument(first, context({ idea: "new" })).content, `\uFEFF${renderBlock("idea", "new")}\n\r\n`);

  const questions = renderQuestionsDocument(context({})).replace("# Open Questions\n", "\uFEFF# Open Questions\r\n");
  const settled = settleQuestions(questions, context({ problem: "p" })).content;
  assert.ok(settled.startsWith("\uFEFF# Open Questions\r\n\nAnswer these"));
});

test("files on disk keep their byte order mark and mixed line endings", () =>
  Sandbox.use(async (box) => {
    await start(box);
    const brief = join(box.cwd, "docs", "03-project-brief.md");
    await writeFile(brief, `\uFEFF${(await readFile(brief, "utf8")).replace("\n", "\r\n")}`);
    await box.write("AGENTS.md", "\uFEFF# House rules\r\n\nUse tabs.\n");
    await box.edit(CONTEXT, "Court booking", "Court and hall booking");
    await box.ok("sync");
    const after = await readFile(brief, "utf8");
    assert.ok(after.startsWith("\uFEFF# Project Brief\r\n\n"));
    assert.equal(after.match(/\r\n/g)!.length, 1);
    await box.ok("handoff", "--merge");
    const agents = await box.read("AGENTS.md");
    assert.ok(agents.startsWith("\uFEFF# House rules\r\n\nUse tabs.\n\n<!-- beforecode:handoff"));
  }));

test("a plan with the default name is asked for one, but stays ready", () =>
  Sandbox.use(async (box) => {
    await start(box);
    assert.match(await box.read("docs/03-project-brief.md"), /^# Project Brief\n/);
    assert.match((await box.json("doctor")).nextSteps.join("\n"), /name.*00-project-context\.md/);
    await box.finish();
    await box.ok("handoff");
    assert.equal((await box.json("doctor")).ready, true);
    await box.edit(CONTEXT, "Untitled Project", "CourtBook");
    await box.ok("sync");
    assert.deepEqual((await box.json("doctor")).nextSteps, ["The plan is ready. Run beforecode next to see what to build."]);
  }));

test("answers in every written form are read as a person means them", () => {
  const saved = (questions: string, document = "# Project Context\n\n## Problem\n\nTBD\n\n## MVP Features\n\n- TBD\n") => {
    const moved = moveAnswers(document, questions);
    return { ...moved, context: parseContextDocument(moved.content), questions: settleQuestions(questions, parseContextDocument(moved.content), moved.lines).content };
  };
  const old = saved("- Which features are mandatory for MVP launch?\n  1. Login\n  2. Reports, monthly\n- Next?\n");
  assert.deepEqual(old.context.features, ["Login", "Reports, monthly"]);
  assert.equal(old.questions, "- [x] Which features are mandatory for MVP launch?\n  - Answer: see 00-project-context.md\n- Next?\n");
  const lines = saved("- [ ] Why? <!-- question:problem -->\n  **Answer:** Slots clash.\n   ```\n   knows\n   ```\n");
  assert.equal(lines.context.problem, "", "a code block cannot be moved");
  assert.equal(lines.notes.length, 1);
  assert.equal(saved("- [ ] Why? <!-- question:problem -->\n  **Answer:** Slots clash.\n    ## Nobody knows\n").context.problem, "Slots clash.\n### Nobody knows");
  const lead = saved("- [ ] What? <!-- question:features -->\n  - Answer: These two:\n    - Login\n    - Export\n");
  assert.deepEqual([lead.context.features, lead.notes.length], [[], 1]);
  assert.equal(saved("- [ ] What? <!-- question:features -->\n  - Answer: ---\n").fields.length, 0, "it would not be read back");

  const twice = saved("- [ ] Why? <!-- question:problem -->\n  - Answer: One\n- [ ] Why again? <!-- question:problem -->\n  - Answer: Two\n");
  assert.deepEqual([twice.context.problem, twice.notes.length], ["One", 1]);
  assert.match(twice.questions, /Answer: Two/);

  const answer = "- [ ] Why? <!-- question:problem -->\n  - Answer: Clashes\n";
  assert.equal(saved(answer, "\uFEFF# C\r\n\r\n## Problem\r\n<!-- hint -->\r\nTBD\r\n\r\n## Mine\nkeep\r\n").content, "\uFEFF# C\r\n\r\n## Problem\r\n<!-- hint -->\r\nClashes\r\n\r\n## Mine\nkeep\r\n");
  assert.equal(saved(answer, "## Problem").content, "## Problem\n\nClashes\n");
  assert.equal(saved(answer, "## Problem\nTBD, ask Ravi").content, "## Problem\n\nClashes\n\nTBD, ask Ravi");
  assert.equal(saved(answer, "# C\n\n```\nopen").content, "# C\n\n```\nopen\n```\n\n## Problem\n\nClashes\n");
  assert.equal(saved(answer, "# C\n\n## The problem\n\nTBD <!-- Asha knows -->\n").content, "# C\n\n## The problem\n\nClashes\n\nTBD <!-- Asha knows -->\n");
});

/** The context after one answer was moved, and the questions file as sync leaves it. */
const move = (id: string, answer: string) => {
  const questions = `- [ ] What? <!-- question:${id} -->\n${answer}\n\n## Next\n\nMore text\n`;
  const moved = moveAnswers("# C\n", questions);
  const saved = parseContextDocument(moved.content);
  return { saved, notes: moved.notes, same: settleQuestions(questions, saved, moved.lines).content === questions, questions: settleQuestions(questions, saved, moved.lines).content };
};

test("an answer over several lines moves as one, or not at all", () => {
  for (const [answer, problem] of [
    ["  - Answer: Nobody sees who booked.\n  They fight every weekend.", "Nobody sees who booked.\nThey fight every weekend."],
    ["  - Answer: Nobody sees who booked.\nThey fight every weekend.", "Nobody sees who booked.\nThey fight every weekend."],
    ["  - Answer: Nobody sees who booked.\n\n  They fight every weekend.", "Nobody sees who booked.\n\nThey fight every weekend."]
  ]) {
    const { saved, notes, questions } = move("problem", answer!);
    assert.deepEqual([saved.problem, notes], [problem, []]);
    assert.equal(questions, "- [x] What? <!-- question:problem -->\n  - Answer: see 00-project-context.md\n\n## Next\n\nMore text\n");
  }
  for (const [id, answer] of [
    ["features", "  - Answer: Login\n  - Reports\n  - Export"],
    ["features", "  - Answer: Login\n  - [ ] Reports"],
    ["features", "  - Answer: Login, reports, TBD"],
    ["features", "  - Answer:\n    - Login\n    - TBD"],
    ["features", "  - Answer: Login, book a\n    slot"],
    ["problem", "  - Answer: Slots clash.\n\nMore about it here."],
    ["problem", "  - Answer: Slots clash.\n  ### Why\n  Nobody knows."],
    ["problem", "  - Answer: Slots clash.\n    <!-- from Asha -->\n    Nobody knows."]
  ]) {
    const { saved, notes, same } = move(id!, answer!);
    assert.ok(same, answer);
    assert.equal(notes.length, 1, answer);
    assert.deepEqual([saved.features, saved.problem], [[], ""], answer);
  }
  assert.equal(move("problem", "  - Answer: Slots clash.\n\n---\n\nMy own text").saved.problem, "Slots clash.", "a line of dashes ends the question");
});

test("an answer that is not a decision leaves the field open", () => {
  for (const [id, answer] of [
    ["features", "Login, ask Ravi"], ["features", "No"], ["features", "None."], ["problem", "Need to ask Ravi"],
    ["features", "See 04-prd.md, section 2"], ["features", "See the PRD"], ["features", "see the PRD, section 2"], ["features", "Same as Calendly, but simpler"], ["tech", "07-trd.md"], ["tech", "[TRD](07-trd.md)"], ["tech", "See 07-trd.md#stack"], ["tech", "`docs/07-trd.md`"]
  ]) {
    const { saved, notes, same } = move(id!, `  - Answer: ${answer}`);
    assert.deepEqual([saved.features, saved.users, saved.tech, saved.problem, same, notes.length], [[], [], [], "", true, 1], answer);
  }
  // These say "not decided" in plain words, so the question just stays open, like "TBD, ask Ravi".
  for (const answer of ["Not sure yet, ask Ravi", "I don’t know", "TBD, ask Ravi", "We haven't decided"]) {
    const { saved, notes, same } = move("features", `  - Answer: ${answer}`);
    assert.deepEqual([saved.features, same, notes.length], [[], true, 0], answer);
  }
  assert.equal(move("problem", "  - Need to ask Ravi").notes.length, 1, "a file from v0.2 has no label");
  assert.equal(move("problem", "  - Slots clash").saved.problem, "Slots clash");
  assert.deepEqual(move("features", "  - Answer: See free slots, book a slot").saved.features, ["See free slots", "book a slot"]);
  assert.deepEqual(move("features", "  - Answer:\n    - See free slots\n    - Ask questions").saved.features, ["See free slots", "Ask questions"]);
  assert.deepEqual(move("tech", "  - Answer: Next.js, Node").saved.tech, ["Next.js", "Node"]);
  assert.deepEqual(moveAnswers("## Tech\n\n- Node\n", "- [ ] What? <!-- question:tech -->\n  - Answer: see 07-trd.md\n").notes, []);
});

test("an undecided answer keeps the gap open and stays out of the build list", () =>
  Sandbox.use(async (box) => {
    await start(box, "--problem", "p", "--users", "residents");
    await reply(box, "features", "Login, ask Ravi");
    assert.match(await box.ok("sync"), /Please review:\n- docs\/01-open-questions\.md: .*still holds an open point/);
    assert.deepEqual((await box.json("check")).contextGaps, ["MVP Features"]);
    assert.doesNotMatch(await box.read(PRD), /Ravi/);
  }));

test("an answer in sentences stays whole", () => {
  const prose = "Residents can see free slots, book one, and cancel it. The committee can block days.";
  assert.deepEqual(move("features", `  - Answer: ${prose}`).saved.features, [prose]);
  assert.deepEqual(move("users", "  - Answer: Residents, who live here, and the committee.").saved.users, ["Residents, who live here, and the committee."]);
  assert.deepEqual(move("tech", "  Next.js, Postgres and Clerk.\n  Hosted on Vercel.").saved.tech, ["Next.js, Postgres and Clerk. Hosted on Vercel."]);
  assert.deepEqual(move("features", "  - Answer: Handle 1,000 bookings a day, cancel a booking").saved.features, ["Handle 1,000 bookings a day", "cancel a booking"]);
});

test("a moved text keeps its paragraphs and nested lists", () => {
  const text = "Three groups lose time.\n\nResidents:\n\n- book by phone\n  - often twice\n\nThe committee keeps a paper list.";
  const { saved, questions } = move("problem", `  - Answer: ${text.replace(/\n(?=.)/g, "\n    ")}`);
  assert.equal(saved.problem, text);
  assert.match(questions, /Answer: see 00-project-context\.md\n\n## Next/);
  assert.equal(move("problem", "  - Answer:\n\t\t- one\n\t\t\t- two").saved.problem, "- one\n    - two");
});

test("the same answer on both sides becomes a pointer", () => {
  const questions = "- [ ] What? <!-- question:features -->\n  - Answer: export, Login\n";
  const settle = (text: string) => settleQuestions(text, context({ features: ["Login", "Export"] })).content;
  assert.equal(settle(questions), "- [x] What? <!-- question:features -->\n  - Answer: see 00-project-context.md\n");
  const more = `${questions}  - Reports\n`;
  assert.equal(settle(more), more, "a bullet beside the answer can be one more feature");
});

test("conflicts are also returned as data", () => {
  const filled = table("Login", "Reports", "Export").replace("| Export | Must", "| Export | Later");
  assert.deepEqual(sync(filled, "Login").conflicts, [{ feature: "Reports", id: "FR-002", priority: "Must" }]);
  assert.deepEqual(sync(filled, "Login", "Reports").conflicts, []);
});

test("a feature and its row that got the same new wording match again without a note", () => {
  const { notes, content } = sync(table("Login", "Leads").replace("| Leads |", "| Contacts |"), "Login", "Contacts");
  assert.deepEqual(notes, []);
  assert.doesNotMatch(content, /FR-003/);
});

test("only a clear new wording counts as the same feature", () => {
  const same = [["Login", "Log in"], ["Login", "Login: by phone"], ["Track lead", "Track the leads"], ["Send recieved mail", "Send received mail"], ["Track leads", "Track the leads"], ["स्लॉट बुक करें", "स्लॉट बुक करें (OTP के साथ)"]];
  const other = [["Import data", "Export data"], ["Login", "Logout"], ["Login", "Login history"], ["Reports", "Delete reports"], ["Chat", "Chart"], ["Upload 5 files", "Upload 10 files"], ["???", "!!!"], ["Show prices", "Do not show prices"],
    ["Convert PDF to Word", "Convert Word to PDF"], ["Create invoice", "Create invoice template"], ["Email login", "Email login history"], ["Online payments", "Online payments refund"], ["Refund orders", "No refund orders"],
    ["Login", "Login and payments"], ["Login", "Login, payments"], ["Sync from Google to Outlook", "Sync from Outlook to Google"], ["Manage contacts", "Manage contracts"], ["Monthly PDF reports", "monthly reports in PDF"]];
  for (const [a, b] of same) assert.ok(isRewording(a!, b!) && isRewording(b!, a!), `${a} / ${b}`);
  for (const [a, b] of other) assert.ok(!isRewording(a!, b!) && !isRewording(b!, a!), `${a} / ${b}`);
});

test("requirements are read from any layout of the table", () => {
  const block = table("Login | OTP", "Export").replace("| Export | Must | TBD |", "| Export | **Later** | Opens in Excel |");
  assert.deepEqual(readRequirements(`# PRD\n\n| ID | Requirement |\n|---|---|\n| X-1 | Not this one |\n\n${block}\n`), [
    { id: "FR-001", text: "Login | OTP", priority: "Must", criteria: "TBD", line: 10 },
    { id: "FR-002", text: "Export", priority: "**Later**", criteria: "Opens in Excel", line: 11 }
  ]);
  const own = "\uFEFF| Priority | Requirement ID | Feature | How we check the criteria |\r\n|---|---|---|---|\r\n| P0 | A-7 | Login | Works |\r\n| Must | FR-002 | TBD | TBD |\r\n\r\n| ID | Other |\r\n|---|---|\r\n| 1 | x |\r\n";
  assert.deepEqual(readRequirements(own), [{ id: "A-7", text: "Login", priority: "P0", criteria: "Works", line: 3 }]);
  assert.deepEqual(readRequirements("# PRD\n\n```\n| ID | Feature |\n|---|---|\n| 1 | x |\n```\n"), []);
  assert.deepEqual(readRequirements(table()), []);
});

test("a cleared table starts at FR-001 again only while nothing else names a requirement", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Login, Export");
    const clear = async () => box.write(PRD, (await box.read(PRD)).replace(/\| FR-.*\n/g, ""));
    await clear();
    await box.edit(CONTEXT, "- Login\n", "");
    await box.ok("sync");
    assert.match(await box.read(PRD), /\| FR-001 \| Export \|/, "the ids in the hints of the templates are only examples");
    await box.edit("docs/05-build-plan.md", "| BP-001 | TBD | TBD |", "| BP-001 | Build the export | FR-001 |");
    await clear();
    await box.edit(CONTEXT, "- Export\n", "- Reminders\n- Export\n");
    await box.ok("sync");
    assert.match(await box.read(PRD), /\| FR-002 \| Reminders \|.*\n\| FR-003 \| Export \|/, "BP-001 must not become a task for the reminders");
  }));

test("a new feature never takes the number of a deleted requirement that a task still names", () =>
  Sandbox.use(async (box) => {
    await start(box, "--features", "Login, Export");
    await box.edit("docs/05-build-plan.md", "| BP-001 | TBD | TBD |", "| BP-001 | Build the export | FR-002 |");
    await box.edit(CONTEXT, "- Export\n", "");
    await box.edit(PRD, "| FR-002 | Export | Must | TBD |\n", "");
    await box.ok("sync");
    await box.edit(CONTEXT, "- Login", "- Login\n- Reminders");
    await box.ok("sync");
    assert.match(await box.read(PRD), /\| FR-003 \| Reminders \|/);
  }));

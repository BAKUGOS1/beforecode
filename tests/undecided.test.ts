import assert from "node:assert/strict";
import test from "node:test";
import { parseContextDocument, parseIdeaDetails, parseIdeaDocument, parseList, withoutPostponed } from "../src/core/context.js";
import { hasPlaceholder, isDecided, isUnknown } from "../src/core/placeholder.js";
import { collectAnswers, moveAnswers, parseQuestions, settleQuestions } from "../src/core/questions.js";
import { Sandbox } from "./helpers.js";

const QUESTIONS = "docs/01-open-questions.md";
const question = (id: string, answer: string, box = " ") => `- [${box}] What? <!-- question:${id} -->\n  - Answer: ${answer}\n`;
const DOUBTS = ["We don't know yet", "I do not know", "abhi socha nahi", "mujhe nahi pata", "Hume abhi nahi pata", "will decide later", "We'll decide later", "We haven't decided", "I'm not sure", "baad me sochenge", "मुझे नहीं पता", "Yet to be decided", "Still to be decided.", "Yet to be confirmed", "Yet to decide", "still thinking", "TBA", "kuch nahi pata"];

test("'we do not know' is no decision in any wording, and a sentence with these words is one", () => {
  for (const text of DOUBTS) assert.deepEqual([isUnknown(text), isDecided(text), hasPlaceholder(`- Users: ${text}`)], [true, false, true], text);
  for (const text of ["PDF bill ?? pata nahi", "Chat, not sure", "reports - not decided", "Export (not sure)", "Payment: pata nahi", "Postgres or Mongo? not decided yet.", "ask Ravi", "We haven't decided which database"]) assert.equal(isDecided(text), false, text);
  for (const text of ["We don't know who has paid", "I am not sure which slot is free", "Ask AI", "Ask the doctor", "ask questions", "Decide later button", "Orders: paid, pending", "Not sure? Ask the app. We will decide together", "Re-undecided"]) assert.equal(isDecided(text), true, text);
});

test("a doubt in a comma list stays with the item before it, and no word is lost", () => {
  assert.deepEqual(parseList("Flutter or React Native, not decided yet"), ["Flutter or React Native, not decided yet"]);
  assert.deepEqual(parseList("Login, chat, not decided yet, payments"), ["Login", "chat, not decided yet", "payments"]);
  assert.deepEqual(parseList("Residents, guests, and not sure"), ["Residents", "guests, and not sure"]);
  assert.deepEqual([parseList("not sure"), parseList("not sure, ask Ravi"), parseList("TBD")], [[], ["not sure, ask Ravi"], []]);

  const { context, understood } = parseIdeaDetails("# App\n\nFor one building.\n\nTech: Flutter or React Native, not decided yet\n\n## Users\n\nResidents, guests, not sure\n\n## Features\n\n- Login\n- not decided yet\n- TBD\n");
  assert.deepEqual([context.tech, context.users, context.features], [["Flutter or React Native, not decided yet"], ["Residents", "guests, not sure"], ["Login", "not decided yet"]]);
  assert.deepEqual(understood.map((item) => item.field), ["Target Users", "MVP Features"], "the technology is not understood as a decision");
});

test("a doubt with its own words stays with the item too", () => {
  assert.deepEqual(parseList("Login, chat, not sure yet if we need it, export"), ["Login", "chat, not sure yet if we need it", "export"]);
  assert.equal(isDecided("chat, not sure yet if we need it"), false);
  for (const text of ["People stand at the gate, not sure which slot is free", "We lose orders every day, not sure if we sent the bill"]) assert.equal(isDecided(text), true, text);
});

test("an answer that tells the product to ask is a decision, and a tick makes any answer final", () => {
  for (const answer of ["Ask the assistant a question and get an answer", "Ask the user before it sends, deletes or pays for anything", "Ask Claude a question and see the reply"]) {
    const [found] = parseQuestions(question("metric", answer));
    assert.deepEqual([found!.answered, found!.answer], [true, answer]);
  }
  for (const answer of ["ask the client about it", "Ask our project lead", "Ask Ravi about the target", "Ask Ravi and Priya", "Ask Ravi on Monday", "Ask Ravi, he knows", "ask the client which colour they want", "Ask my CA how long bills are kept", "I will ask Ravi which one is cheaper", "Yet to be decided"]) assert.equal(parseQuestions(question("metric", answer))[0]!.answered, false, answer);
  const ticked = question("metric", "maybe 50 a week", "x");
  assert.deepEqual([parseQuestions(ticked)[0]!.answer, collectAnswers(ticked).get("metric")], ["maybe 50 a week", "maybe 50 a week"]);
});

test("a bold line below a label is part of its value, unless it names a part", () => {
  const { context, understood } = parseIdeaDetails("# Shop\n\nBilling app.\n\nProblem:\nPeople forget to pay and\n**every month**\nmoney is lost.\n\nUsers:\n**Shop owner**\n**Helper**\n");
  assert.equal(context.problem, "People forget to pay and\n**every month**\nmoney is lost.");
  assert.deepEqual([context.users, context.idea], [["**Shop owner**", "**Helper**"], "Billing app."]);
  assert.deepEqual(understood.map((item) => item.field), ["Problem", "Target Users"]);
  assert.equal(parseIdeaDocument("Problem:\nMoney is lost\n**Users**\nOwners\n").problem, "Money is lost");

  // Bullets below bold lines are the items, and the bold lines are kept.
  const grouped = parseIdeaDetails("Shop app.\n\nFeatures:\n**Login**\n- by mail\n- by phone\n**Reports**\n- per day\n");
  assert.deepEqual(grouped.context.features, ["by mail", "by phone", "per day"]);
  for (const word of ["**Login**", "**Reports**"]) assert.ok(grouped.context.idea.includes(word), word);

  const apart = parseIdeaDetails("Shop app.\n\nUsers:\n\n**Shop owner**\nwrites the bills\n");
  assert.match(apart.context.idea, /Users:\n\n\*\*Shop owner\*\*\nwrites the bills/);
  assert.deepEqual(apart.notUsed.map((item) => item.section), ["Users"]);
});

test("a bold line above its text is a heading, like the bold headings around it", () => {
  const bold = parseIdeaDetails("**Problem**\nPeople forget to pay\n**every month**\n**Solution**\nAn app that reminds them\n**Users**\nShop owners\n**Budget**\n5000 rupees\n");
  assert.equal(bold.context.problem, "People forget to pay\n**every month**");
  assert.deepEqual(bold.context.users, ["Shop owners"]);
  assert.match(bold.context.idea, /\*\*Solution\*\*\nAn app that reminds them\n[^]*\*\*Budget\*\*\n5000 rupees/);
  assert.deepEqual(parseIdeaDocument("**Users**\n\n**Notes**\nKeep it cheap\n").users, []);
  for (const label of ["**Features**", "Features:", "**Features:**"]) assert.equal(parseIdeaDocument(`${label}\n- Login\n  **By phone**\n- Chat\n- Bills\n`).features.length, 3, label);
  const stacked = parseIdeaDetails("**Users**\n**Shop owner**\n**Helper**\n");
  assert.deepEqual([stacked.context.idea, stacked.notUsed[0]!.section], ["**Users**\n**Shop owner**\n**Helper**", "Users"]);
  const plain = parseIdeaDocument("Users:\nShop owners\n**Budget**\n5000\n");
  assert.deepEqual([plain.users, plain.idea], [["Shop owners"], "**Budget**\n5000"]);
});

test("a ticked answer is final, and sync never drops a part of it", () => {
  const features = parseContextDocument("## MVP Features\n\n- Login\n");
  const ticked = question("features", "Login, PDF bill, not sure", "x");
  assert.equal(settleQuestions(ticked, features).content, ticked);
  assert.match(moveAnswers("## MVP Features\n\n- Login\n", ticked).notes.join(), /not in the same way/);
  const tech = moveAnswers("# C\n", question("tech", "maybe React", "x"));
  assert.deepEqual([parseContextDocument(tech.content).tech, tech.notes], [["maybe React"], []]);
  assert.equal(parseQuestions(question("features", "yes", "x"))[0]!.answer, null, "nobody can build a yes");

  const twice = "## Problem\n\nMoney is lost (not sure)\n";
  const same = moveAnswers(twice, question("problem", "Money is lost (not sure)", "x"));
  assert.deepEqual([same.content, /still read as open/.test(same.notes.join())], [twice, true]);

  // A file from 0.2 has no comments, so the tick of sync has to add one.
  const old = "- [ ] Which features are mandatory for the first launch?\n  - Answer: chat, not sure\n";
  const settled = settleQuestions(old, features).content;
  assert.match(settled, /^- \[x\] Which features [^\n]*<!-- question:features by-context -->\n/);
  assert.equal(parseQuestions(settled, features)[0]!.answer, null);
  assert.equal(settleQuestions(settled, features).content, settled);
});

test("a roadmap that also names the first version is not called 'later'", () => {
  for (const line of ["After the MVP:\n- pay online", "v1 ke baad:\n- pay", "Phase 1 ke baad:\n- pay", "Version 1 is live. Next:\n- pay", "- Phase 2: pay after the first release is live", "- v1.1: export", "- Phase 10: pay"]) assert.equal(withoutPostponed(`Billing app.\n\n## Roadmap\n\n${line}`).now, "Billing app.", line);
  for (const line of ["1. MVP: login", "| v1 | login |", "- Login (phase 1)", "### Phase 1\n\nlogin", "- **Phase 1** login", "- Now: login", "First release - login"]) assert.equal(withoutPostponed(`Billing app.\n\n## Roadmap\n\n${line}`).later, "", line);
  const roadmap = "Billing app.\n\n## Roadmap\n\n- Phase 1: login\n- Phase 2: pay";
  assert.deepEqual(withoutPostponed(roadmap), { now: roadmap, later: "" });
  assert.equal(withoutPostponed("Billing app.\n\n## Roadmap\n\n- Phase 2: pay\n- v1.1: export").now, "Billing app.");
  assert.equal(withoutPostponed("Billing app.\n\n## Later\n\n- Phase 1 extras").now, "Billing app.");
});

test("start keeps the doubt, leaves the question open and gives the item no requirement", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Court booking", "--tech", "Flutter or React Native, not decided yet", "--features", "Login, chat, not sure, payments");
    assert.match(await box.read(QUESTIONS), /- \[ \] Which frontend/);
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /### Tech choices\n\n- Flutter or React Native, not decided yet\n/);
    assert.match(agents, /- FR-002 \(Must\): payments\. Done when: TBD\n- chat, not sure\n/);
  }));

test("an answer that leaves something open does not answer its question anywhere", () => {
  const read = (id: string, answer: string) => {
    const text = question(id, answer);
    const [found] = parseQuestions(text);
    return [found!.answered, found!.answer, collectAnswers(text).get(id)];
  };
  for (const id of ["metric", "features", "users"]) {
    for (const answer of [...DOUBTS, "ask Ravi", "Ask Ravi about it", "pending", "Need to ask Ravi", "50 a week, not sure", "maybe Postgres", "ask the client"]) assert.deepEqual(read(id, answer), [false, null, "TBD"], `${id}: ${answer}`);
  }
  assert.deepEqual(read("problem", "We don't know who has paid"), [true, "We don't know who has paid", "We don't know who has paid"]);
  for (const [id, answer] of [["scope", "None"], ["tech", "Nothing"], ["integrations", "No"], ["metric", "See 04-prd.md"]]) assert.equal(read(id!, answer!)[0], true, answer);
  assert.equal(parseQuestions(question("metric", "ask Ravi", "x"))[0]!.answered, true, "a tick by the person stays");
  assert.deepEqual(parseContextDocument(moveAnswers("# C\n", question("scope", "None")).content).outOfScope, ["None"]);
});

test("doctor, next and the handoff agree that such a question is open", () =>
  Sandbox.use(async (box) => {
    await box.ok("start", "--type", "small", "--idea", "Court booking", "--features", "Book a slot");
    await box.finish();
    await box.edit(QUESTIONS, /(?<=question:metric -->\n {2}- Answer:) .*/, " ask Ravi");
    await box.ok("sync");
    const doctor = await box.json("doctor");
    assert.deepEqual([doctor.ready, doctor.openQuestions], [false, 1]);
    assert.match((await box.json("next")).message, /an open question: What is the main success metric/);
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /### Open questions\n\n[^\n]*\n\n- What is the main success metric for v1\?\n/);
    assert.doesNotMatch(agents, /Ravi/);
  }));

test("a note below 'Answer: TBD' never turns into the answer", () => {
  const before = "- [ ] What? <!-- question:idea -->\n  - Answer: TBD\n    - ask Ravi about the name\n";
  const context = parseContextDocument("## Raw Idea\n\nCourt booking\n");
  const { content } = settleQuestions(before, context);
  assert.equal(content, before.replace("[ ]", "[x]").replace(" -->", " by-context -->"));
  const [found] = parseQuestions(content, context);
  assert.deepEqual([found!.answer, found!.answered, found!.inContext], [null, true, true]);
  // The same for a reply with an open point, although the rest of it is what the context says.
  const reply = "- [ ] What? <!-- question:features -->\n  - Answer: Login, ask Ravi\n";
  const settled = settleQuestions(reply, parseContextDocument("## MVP Features\n\n- Login\n")).content;
  assert.match(settled, /\[x\] [\s\S]*Answer: Login, ask Ravi\n$/);
  assert.equal(settleQuestions(settled, parseContextDocument("# C\n")).content, reply);
});

test("a decided idea file still reads as before", () => {
  assert.deepEqual(parseIdeaDocument("Features: Login, chat and calls, export").features, ["Login", "chat and calls", "export"]);
});

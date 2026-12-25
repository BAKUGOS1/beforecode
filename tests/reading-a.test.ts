import assert from "node:assert/strict";
import { describe, it as test } from "node:test";
import { auditDocument } from "../src/core/audit.js";
import { contextGaps, emptyContext, parseContextDetails, parseContextDocument, parseIdeaDetails, parseIdeaDocument, parseList, renderContextDocument } from "../src/core/context.js";
import { detectType } from "../src/core/detect.js";
import { hasPlaceholder, isDecided, isUnknown } from "../src/core/placeholder.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { loadRegistry } from "../src/workspace/packs.js";
import { Sandbox, cpuSeconds } from "./helpers.js";

const registry = await loadRegistry(PACKAGE_ROOT, []);
const features = (body: string) => parseIdeaDetails(`# Khata\n\nA ledger.\n\n## Features\n\n${body}\n`);

test("a first heading that names a field is a section, not the project name", () => {
  const all = parseIdeaDocument("# Problem\n\nResidents double-book the court.\n\n# Users\n\n- Residents\n\n# Features\n\n- Book a slot\n");
  assert.deepEqual([all.projectName, all.problem, all.users, all.features, all.idea], ["", "Residents double-book the court.", ["Residents"], ["Book a slot"], ""]);

  const late = parseIdeaDocument("kirana dukaan wala app\nudhaar likhna hai\n\n# Paisa kab aata hai\n\n- mahine ke end mein\n");
  assert.equal(late.projectName, "");
  assert.match(late.idea, /^kirana dukaan wala app\nudhaar likhna hai\n\n## Paisa kab aata hai\n\n- mahine ke end mein$/);

  assert.equal(parseIdeaDocument("# LeadDesk\n\n## Problem\n\nLeads get lost").projectName, "LeadDesk");
  assert.equal(parseIdeaDocument("# Overview\n\nA small CRM.").idea, "A small CRM.");
  for (const top of ["<!-- draft -->", "---\ntype: note\nname: x\n---", "<p align=\"center\"><img src=\"logo.png\"></p>", "[![build](a.svg)](b)"]) {
    assert.equal(parseIdeaDocument(`${top}\n\n# LeadDesk\n\nA CRM.`).projectName, "LeadDesk", top);
  }
});

test("everyday headings fill the field they mean", () => {
  const cases = {
    features: ["Features", "Key Features", "Main features", "Must have", "Must-haves!!", "Features (v1)", "Requirements", "Functional requirements", "Feature list", "MVP", "Core features for v1", "फीचर्स", "Zaroori features"],
    users: ["Target audience", "Personas", "Customers", "Who is this for?", "Who is it for?", "Kiske liye hai", "उपयोगकर्ता", "किसके लिए है?"],
    problem: ["Pain points", "Problems", "The Problem", "What problem does it solve?", "Dikkat kya hai", "समस्या"],
    outOfScope: ["Non-Goals", "Not in v1", "Not in the first version", "Later, not in v1", "Won't have", "Abhi nahi banana", "अभी नहीं"],
    tech: ["Technologies", "Our tech stack"]
  } as const;
  for (const [field, titles] of Object.entries(cases)) {
    for (const title of titles) {
      const { context, understood } = parseIdeaDetails(`# Khata\n\nA ledger.\n\n## ${title}\n\n- one\n- two\n`);
      const value = context[field as keyof typeof cases];
      assert.deepEqual(value, field === "problem" ? "- one\n- two" : ["one", "two"], title);
      assert.deepEqual([understood.length, understood[0]!.heading, context.idea], [1, title, "A ledger."], title);
    }
  }
  for (const title of ["Pricing", "Later", "Nice to have features", "Features (v2)", "Why payments are not in v1", "Customer support", "Main"]) {
    const { context, notUsed, understood } = parseIdeaDetails(`# Khata\n\n## ${title}\n\n- one\n`);
    assert.deepEqual([understood, notUsed], [[], [{ section: title, text: "- one" }]], title);
    assert.match(context.idea, /- one/);
  }
});

test("everyday Hinglish labels are read, and a label that nobody knows is named", () => {
  const text = "Problem kya hai:\n- log bhool jaate hai\n- hisaab nahi milta\n\n**Kaun use karega**\nDukaan wale\nunke bhai\n\nFeatures:\n- entry likhna\n\nBaad me:\n- payment link\n\nnahi chahiye:\n- GST\n- stock\n\nKuch aur:\n- ek\n\nसमस्या\nkuch bhi\n\nUsers - shops, homes\n\nThe end:\nnothing more.";
  const { context, notUsed } = parseIdeaDetails(text);
  assert.deepEqual([context.problem, context.users, context.features, context.outOfScope], ["- log bhool jaate hai\n- hisaab nahi milta", ["Dukaan wale", "unke bhai"], ["entry likhna"], ["GST", "stock"]]);
  assert.deepEqual(notUsed.map((item) => item.section).sort(), ["Baad me", "Kuch aur", "Users", "समस्या"].sort());
  assert.match(context.idea, /Kuch aur:\n- ek\n\nसमस्या\nkuch bhi\n\nUsers - shops, homes\n\nThe end:\nnothing more\./);
  for (const title of ["Kya nahi banana", "Nahin chahiye", "नहीं चाहिए"]) assert.deepEqual(parseIdeaDocument(`An app.\n\n## ${title}\n\n- GST`).outOfScope, ["GST"], title);
  // Bold words inside a list or a sentence are no heading.
  assert.deepEqual(parseIdeaDocument("Features:\n- **Login**\n- **Export**\n\n**Users** pay by card.").features, ["**Login**", "**Export**"]);
});

test("an idea file that only says what comes later has no idea yet", () => {
  const { context, notUsed } = parseIdeaDetails("# Problem\n\nSlots clash\n\n# Features\n\n- Book a slot\n\n## Later\n\n- Payments\n");
  assert.equal(context.idea, "TBD\n\n## Later\n\n- Payments");
  assert.deepEqual([contextGaps(context), notUsed.map((item) => item.section)], [["Raw Idea", "Target Users"], ["Later"]]);
  assert.equal(parseIdeaDocument("A court app.\n\n## Later\n\n- Payments\n").idea, "A court app.\n\n## Later\n\n- Payments");
});

test("the closest heading wins, and an empty one never hides a filled one", () => {
  const both = parseIdeaDocument("# K\n\n## Requirements\n\nRuns on old phones\n\n## Features\n\n- Login\n");
  assert.deepEqual([both.features, /## Requirements\n\nRuns on old phones/.test(both.idea)], [["Login"], true]);
  assert.deepEqual(parseIdeaDocument("# Features\n\n## Must have\n\n- Login\n\n## Later\n\n- Export\n").features, ["Login"]);
});

test("'Label: value' lines are read when the label is known", () => {
  const plain = parseIdeaDocument("Problem: Residents double-book the court.\nUsers: Residents, secretary\nFeatures: See free slots, book a slot");
  assert.deepEqual([plain.problem, plain.users, plain.features, plain.idea], ["Residents double-book the court.", ["Residents", "secretary"], ["See free slots", "book a slot"], ""]);

  const mixed = parseIdeaDocument("# Khata\n\nNote: made for shops: small ones.\n\n**Problem:** Udhaar is\nforgotten\n\nMore about us.\n\n**Users**:\n\n- owners\n\n- staff\n\nThe end.\n\n## Pricing\n\nProblem: none\n");
  assert.deepEqual([mixed.projectName, mixed.problem, mixed.users], ["Khata", "Udhaar is\nforgotten", ["owners", "staff"]]);
  assert.equal(mixed.idea, "Note: made for shops: small ones.\n\nMore about us.\n\nThe end.\n\n## Pricing\n\nProblem: none");

  const bullets = parseIdeaDocument("- **Problem:** Leads get lost\n- **Features:**\n  - Login\n  - Reports\n- Works offline\n");
  assert.deepEqual([bullets.problem, bullets.features, bullets.idea], ["Leads get lost", ["Login", "Reports"], "- Works offline"]);
  assert.equal(parseIdeaDocument("```\nProblem: x\n```").problem, "");
  assert.deepEqual(parseIdeaDocument("Out of scope: payments\n---\nMore text").outOfScope, ["payments"]);
});

test("features under a 'later' heading are never v1 features", () => {
  for (const title of ["### Later", "### Future scope", "### Phase 2: Payments", "### V2", "### Nice-to-have", "### Could have", "**Later:**", "Later:", "### Someday / maybe"]) {
    const { context, notUsed } = features(`### Must have\n\n- Login\n\n${title}\n\n- Online payments\n\nWait for the bank.`);
    assert.deepEqual([context.features, context.outOfScope], [["Login"], []], title);
    assert.equal(notUsed.length, 1, title);
    assert.match(notUsed[0]!.section, /^Features \/ \S/, title);
    assert.equal(notUsed[0]!.text, "- Online payments\n\nWait for the bank.", title);
    assert.match(context.idea, /### [^\n]+\n\n- Online payments\n\nWait for the bank\.$/, title);
    assert.doesNotMatch(context.idea, /Must have/, title);
  }
  for (const title of ["### Later, not in v1", "### Won’t have", "### Out of scope", "### Abhi nahi"]) {
    const { context, notUsed } = features(`- Login\n\n${title}\n\n- Online payments`);
    assert.deepEqual([context.features, context.outOfScope, notUsed, context.idea], [["Login"], ["Online payments"], [], "A ledger."], title);
  }
  assert.deepEqual(features("- Login\n- Later:\n  - Payments\n  - Export").notUsed, [{ section: "Features", text: "- Later: Payments; Export" }]);
  // A one-line item is kept as it is, so that a saved context always reads back the same.
  assert.deepEqual(features("- Later: payments").context.features, ["Later: payments"]);
  assert.deepEqual(features("### Login\n\n### Reports (later)").notUsed, [{ section: "Features", text: "Reports (later)" }]);
  assert.deepEqual(features("### Later\n\n- Export\n\n### Reports\n\n- Monthly PDF").context.features, ["Monthly PDF"]);
  // These describe real features.
  assert.deepEqual(features("### Future value calculator\n\n### Pay later checkout\n\n### Backlog board").context.features, ["Future value calculator", "Pay later checkout", "Backlog board"]);
  assert.deepEqual(features("### Must have\n\nLogin, Reports").context.features, ["Login", "Reports"]);
});

test("the context file reports everything that is not carried over", () => {
  const base = renderContextDocument({ ...emptyContext(), idea: "CRM", outOfScope: ["Invoicing"] });
  assert.deepEqual(parseContextDetails(base).notUsed, []);
  const edited = base.replace(/## MVP Features\n\n- TBD/, "## MVP Features\n\n### Must have\n\n- Capture leads\n\n### Later, not in v1\n\n- Online payments\n\nPayments wait for the bank.\n\n### Later\n\n- Export")
    + "\n## Summary\n\nMet the client on Monday\n\n## Notes\n\nTBD\n";
  const { context, notUsed } = parseContextDetails(edited);
  assert.deepEqual([context.idea, context.features, context.outOfScope], ["CRM", ["Capture leads"], ["Invoicing", "Online payments"]]);
  assert.deepEqual(notUsed, [
    { section: "MVP Features / Later, not in v1", text: "Payments wait for the bank." },
    { section: "MVP Features / Later", text: "- Export" },
    { section: "Summary", text: "Met the client on Monday" }
  ]);
  assert.deepEqual(parseContextDocument(edited), context);
  const again = parseContextDetails(renderContextDocument(context));
  assert.deepEqual([again.context, again.notUsed], [context, []]);
});

test("a comma inside a number does not split a list", () => {
  assert.deepEqual(parseList("Support 10,000 users, CSV export"), ["Support 10,000 users", "CSV export"]);
  assert.deepEqual(parseList("₹1,00,000 budget cap, 1,000,000 rows"), ["₹1,00,000 budget cap", "1,000,000 rows"]);
  assert.deepEqual(parseList("login,10,000 users"), ["login", "10,000 users"]);
  assert.deepEqual(parseList("10,20,30"), ["10", "20", "30"]);
  assert.deepEqual(parseList("React 18, Node 20"), ["React 18", "Node 20"]);
  assert.deepEqual(parseList("10,000, 20,000"), ["10,000", "20,000"]);
});

test("'I do not know' is not a decision, in English and in Hindi", () => {
  const unknown = ["dont know", "Don't know.", "I don’t know yet", "not sure", "No idea", "idk", "not decided", "Not decided yet", "not yet decided", "undecided", "pata nahi", "abhi pata nahi", "abhi decide nahi", "Pata nahin!", "पता नहीं", "अभी तय नहीं है"];
  for (const text of unknown) assert.deepEqual([isUnknown(text), isDecided(text), hasPlaceholder(`- Users: ${text}`)], [true, false, true], text);
  for (const text of ["nothing", "none", "whatever is easy", "Users who are not sure what to cook", "Not sure what to cook? Ask the app", "Undecided voters", "No idea board, only tasks"]) {
    assert.deepEqual([isUnknown(text), isDecided(text)], [false, true], text);
  }
  assert.deepEqual(parseList("dont know"), []);
});

test("undecided text inside a sentence is seen", () => {
  for (const text of ["- Launch date is still to be decided by Ravi", "- Undecided between two pricing plans", "Database: Postgres or Mongo, to be decided", "Price (to be decided)", "Not decided yet, ask Ravi", "No idea, ask Ravi", "[Describe the goals of the project here]", "- [Add the main goal]"]) {
    assert.equal(hasPlaceholder(text), true, text);
  }
  for (const text of ["The menu to be decided by guests", "- Undecided voters compare parties", "[Design file](https://example.com)", "- [ ] Print an invoice", "[[Meeting notes]]", "[roadmap]"]) {
    assert.equal(hasPlaceholder(text), false, text);
  }
  assert.deepEqual(["Not decided yet, ask Ravi", "Postgres or Mongo, to be decided", "[Describe the goal]"].map(isDecided), [false, false, false]);
  assert.equal(isDecided("A CRM for clinics. It has plans, to be decided."), true);
  assert.deepEqual(parseList("login, reports, to be decided"), ["login", "reports, to be decided"]);

  const template = registry.template("trd");
  const status = (body: string) => auditDocument(`# T\n\n## Architecture Overview\n\n${body}\n`, template, registry.boilerplate)[0]!.status;
  assert.deepEqual(["Not decided yet, ask Ravi", "[Describe the goals of the project here]", "Database: Postgres or Mongo, to be decided", "Not needed?", "None", "Not needed for v1"].map(status), ["empty", "empty", "partial", "partial", "done", "done"]);
});

test("a scope label ends the one above it, with or without an empty line", () => {
  const khata = parseIdeaDetails("# Khata\n\nA ledger for small shops.\n\nProblem: owners forget who owes them money\nUsers: shop owners\nMust have: add an entry, send a reminder\nNice to have: online payments, SMS alerts");
  assert.deepEqual([khata.context.problem, khata.context.users, khata.context.features], ["owners forget who owes them money", ["shop owners"], ["add an entry", "send a reminder"]]);
  assert.deepEqual(khata.notUsed, [{ section: "Nice to have", text: "online payments, SMS alerts" }]);
  assert.equal(khata.context.idea, "A ledger for small shops.\n\n## Nice to have\n\nonline payments, SMS alerts");

  const moscow = parseIdeaDetails("Must have: login\nShould have: reports\nCould have: themes, dark mode\nWon't have: invoicing");
  assert.deepEqual([moscow.context.features, moscow.context.outOfScope], [["login"], ["invoicing"]]);
  assert.deepEqual(moscow.notUsed.map(({ section, text }) => [section, text]), [["Should have", "reports"], ["Could have", "themes, dark mode"]]);

  for (const last of ["Later: payments, SMS", "**Later:** payments, SMS", "Later:\n- payments\n- SMS", "Budget: 5000", "I want this before Diwali."]) {
    const { context } = parseIdeaDetails(`Features:\n- login\n- reports\n${last}`);
    assert.deepEqual(context.features, ["login", "reports"], last);
    assert.match(context.idea, /payments|5000|Diwali/, last);
  }
  // The same lines below a heading.
  const below = features("Must have: login, reports\nNice to have: payments\nNot in v1: SMS");
  assert.deepEqual([below.context.features, below.context.outOfScope], [["login", "reports"], ["SMS"]]);
  assert.deepEqual(below.notUsed, [{ section: "Features / Nice to have", text: "payments" }]);
  assert.deepEqual(features("- login\n- reports\nLater: payments").context.features, ["login", "reports"]);
});

test("a label does not swallow the sentences below it", () => {
  const read = (text: string) => parseIdeaDocument(text);
  const open = read("An app.\nUsers: not sure\nBudget: 5000 rupees\nTech: not decided\nMust run on old phones");
  assert.deepEqual([open.users, open.tech, open.idea], [[], [], "An app.\nBudget: 5000 rupees\nMust run on old phones"]);
  const diwali = read("An app for my uncle.\nDeadline: Diwali\nIt must work offline and in Hindi, because he has no internet in the shop.\nBudget: 5000");
  assert.deepEqual([diwali.deadline, diwali.idea], ["Diwali", "An app for my uncle.\nIt must work offline and in Hindi, because he has no internet in the shop.\nBudget: 5000"]);
  const story = read("Users: shop owners\nThey write udhaar by hand and forget who paid.\nI want this before Diwali.");
  assert.deepEqual([story.users, story.idea], [["shop owners"], "They write udhaar by hand and forget who paid.\nI want this before Diwali."]);
  // The same without a value: several sentences are not a list, and an empty form is not an answer.
  const prose = read("Users:\nshop owners\nThey write udhaar by hand and forget who paid.");
  assert.deepEqual([prose.users, prose.idea], [[], "Users:\nshop owners\nThey write udhaar by hand and forget who paid."]);
  const form = read("Users:\nDeadline:\n\nAn app for my uncle.");
  assert.deepEqual([form.users, form.deadline, form.idea], [[], "", "An app for my uncle."]);

  assert.deepEqual(read("Users:\nshop owners\ntheir staff\n\nMore.").users, ["shop owners", "their staff"]);
  assert.deepEqual(read("Deadline:\nDiwali\nIt must work offline.").deadline, "Diwali");
  assert.deepEqual(read("Features:\n\n- Login\n- Users: add and remove staff\n  Note: only owners\n- Reports").features, ["Login", "Users: add and remove staff Note: only owners", "Reports"]);
  assert.deepEqual(read("- Users: shop owners and\n  their staff\n- Deadline: Diwali").users, ["shop owners and their staff"]);
  assert.equal(read("Problem: people forget at\n10:30 what they owe,\nfor example: rent\nBudget: 5000").problem, "people forget at\n10:30 what they owe,");
});

test("every usual way to say 'not in v1' keeps an item out of v1", () => {
  const excluded = ["Won't have this time", "Wont have", "Won’t do", "Won't have for now", "Won't have in v1", "Non-goals", "Not included", "Not in scope", "Excluded", "Do not build", "Don't build", "Not building in v1", "Not in v1.0", "Not planned for v1", "Abhi nahi chahiye", "अभी नहीं चाहिए"];
  const later = ["Phase 10", "Phase II", "Phase two", "Second version", "v1.1", "Version 1.2", "v2.0", "Phase 2.1: Payments", "Later on", "Future work", "Future roadmap", "Roadmap", "Deferred", "Deferred to v2", "Postponed", "Parked"];
  for (const title of [...excluded, ...later]) {
    for (const heading of [`### ${title}`, `***${title}***`]) {
      const { context, notUsed } = features(`- Login\n\n${heading}\n\n- Invoicing`);
      const isExcluded = excluded.includes(title);
      assert.deepEqual([context.features, context.outOfScope, notUsed.length], [["Login"], isExcluded ? ["Invoicing"] : [], isExcluded ? 0 : 1], heading);
    }
  }
  const saved = renderContextDocument({ ...emptyContext(), features: ["Login"] }).replace("- Login", "- Login\n\n### Won't have this time\n\n- Invoicing");
  assert.deepEqual([parseContextDocument(saved).features, parseContextDocument(saved).outOfScope], [["Login"], ["Invoicing"]]);
  // These name features of the first version.
  const real = ["Do not disturb mode", "Excluded days calendar", "Phase 1: 3 screens", "Phase 1. 3 screens", "v1.0", "Roadmap board", "Parked car finder", "Second version check"];
  for (const title of real) assert.deepEqual(features(`### ${title}\n\n### Login`).context.features, [title, "Login"], title);
});

test("a list of features comes before a note about the first version", () => {
  const read = (text: string) => parseIdeaDocument(`# Khata\n\nA ledger.\n\n${text}`);
  const list = "## Core features\n\n- Add an entry\n- Send a reminder\n\n";
  const note = read(`${list}## MVP\n\nReady in six weeks with two people.`);
  assert.deepEqual(note.features, ["Add an entry", "Send a reminder"]);
  assert.match(note.idea, /## MVP\n\nReady in six weeks with two people\.$/);
  // A real MVP list is the smaller scope, so it still wins.
  assert.deepEqual(read(`${list}## MVP\n\n- Add an entry`).features, ["Add an entry"]);
  assert.deepEqual(read(`${list}## MVP\n\nAdd an entry, print it`).features, ["Add an entry", "print it"]);
  assert.deepEqual(read(`${list}## Must have\n\nLogin with a phone code`).features, ["Login with a phone code"]);
  // In the context file the official heading always wins.
  const saved = `${renderContextDocument({ ...emptyContext(), features: [] }).replace(/## MVP Features\n\n- TBD/, "## MVP Features\n\nLogin with a phone code")}\n## Requirements\n\n- Old phones\n- Hindi\n`;
  assert.deepEqual(parseContextDocument(saved).features, ["Login with a phone code"]);
});

test("the project name and type need an exact heading and one value", () => {
  for (const title of ["Names", "Types", "Name", "Type", "Deadlines"]) {
    const { context, notUsed } = parseIdeaDetails(`# Khata\n\nA ledger.\n\n## ${title}\n\n- Cash\n- Credit`);
    assert.deepEqual([context.projectName, context.projectType, context.deadline], ["Khata", "", ""], title);
    assert.equal(context.idea, `A ledger.\n\n## ${title}\n\n- Cash\n- Credit`, title);
    assert.deepEqual(notUsed, [{ section: title, text: "- Cash\n- Credit" }], title);
  }
  const named = parseIdeaDocument("# Notes\n\n## Name\n\nKhata\n\n## Type\n\ncrm");
  assert.deepEqual([named.projectName, named.projectType], ["Khata", "crm"]);
});

test("the only '#' above '##' sections is the title, whatever stands before it", () => {
  for (const top of ["> Notes from the call on 3 December", "Draft v1", "---"]) {
    const { context, notUsed } = parseIdeaDetails(`${top}\n\n# LeadDesk\n\nCRM for small sales teams.\n\n## Problem\n\nLeads get lost`);
    assert.deepEqual([context.projectName, context.problem, notUsed], ["LeadDesk", "Leads get lost", []], top);
    assert.ok(context.idea.startsWith(top) && context.idea.endsWith("CRM for small sales teams."), top);
  }
  assert.equal(parseIdeaDocument("> Notes\n\n# LeadDesk\n\nA CRM.").projectName, "LeadDesk");
  assert.equal(parseIdeaDocument("Draft\n\n# Kab chahiye\n\nx\n\n# Paisa\n\ny").projectName, "");
});

test("buttons, names and explained words are not undecided", () => {
  for (const text of ["- [Add entry]", "- [See reports]", "| Home | [Add entry] |", "- Owner: [Priya Sharma]", "[Click here]", "- No idea - the user sees an empty page", "- Don't know: a third answer next to Yes and No", "- Undecided: voters who have not chosen are shown in grey", "- Not decided: requests that wait for the owner", "Undecided about dinner? The app picks a restaurant for you"]) {
    assert.deepEqual([hasPlaceholder(text), isDecided(text)], [false, true], text);
  }
  for (const text of ["[Your company name]", "[Insert goal]", "[Goals go here]", "- [List your users]", "Not sure - ask Ravi", "Not sure (ask Ravi)", "No idea; Ravi knows", "Undecided about the price", "Undecided between two plans?", "Not decided - ask Ravi", "Not decided by the client yet"]) {
    assert.equal(hasPlaceholder(text), true, text);
  }
});

test("one word with two meanings does not decide the project type", () => {
  const cases: [string, string][] = [
    ["Store and share recipes with family", "small"],
    ["A tool that leads kids through math lessons", "small"],
    ["Store photos offline on Android", "mobile"],
    ["Track leads and deals for a sales team", "crm"],
    ["A shop with a checkout", "ecommerce"],
    ["Online store for handmade soap", "ecommerce"],
    ["An online shop for my sister's pickles", "ecommerce"],
    ["A shop for second-hand books with home delivery", "ecommerce"],
    ["Shopify store clone", "ecommerce"],
    ["Lead management tool", "crm"],
    ["App to manage leads", "crm"],
    ["Deal tracker for real estate brokers", "crm"]
  ];
  for (const [idea, type] of cases) assert.equal(detectType(idea, registry).type, type, idea);
  assert.deepEqual(detectType("Track leads and deals", registry).matched, ["lead", "deal"]);
});

test("hostile text is still read quickly", () => {
  const started = process.cpuUsage();
  parseList("1,22,".repeat(20_000));
  features(`- ${" ".repeat(20_000)}x`);
  isDecided(`a${"? ".repeat(20_000)}b`);
  isDecided(`a${"_".repeat(50_000)}b`);
  parseList(`a${", not sure".repeat(5_000)}`);
  parseIdeaDocument(`${"Users: ".repeat(20_000)}\n${"- a\n\n".repeat(20_000)}`);
  parseIdeaDocument(`# K\n\n## Features\n\n${`### ${"later not in v1 ".repeat(2_000)}x\n`.repeat(20)}`);
  const words = ["not included in v1", "won't have this time", "excluded for now", "roadmap", "phase 2.1", "deferred to"];
  for (const word of words) features(`### ${`${word} `.repeat(5_000)}x`);
  parseIdeaDocument("Users:\nDeadline:\n\n".repeat(20_000) + "Users:\n- a\n\n".repeat(20_000) + "Users:\na.\nb.\n".repeat(5_000));
  hasPlaceholder(`undecided about ${"a ".repeat(50_000)}`);
  for (const text of ["[".repeat(50_000), `[a ${"b ".repeat(50_000)}`, ", ".repeat(50_000), "not ".repeat(20_000)]) hasPlaceholder(text);
  // About 2 seconds. A pattern that is tried in too many ways needs minutes.
  assert.ok(cpuSeconds(started) < 8);
});

describe("start --from", { concurrency: 4 }, () => {
  const IDEA = "# Khata\n\nA ledger with an online shop and a cart.\n\n## Pain points\n\nUdhaar is forgotten\n\n## Must haves\n\n- Add an entry\n\n### Later\n\n- Export\n\n## Pricing\n\nFree\n";

  test("what the idea mentions for later is not a part of what an agent builds", () =>
    Sandbox.use(async (box) => {
      await box.write("idea.md", IDEA);
      await box.ok("start", "--from", "idea.md");
      await box.ok("handoff");
      const agents = await box.read("AGENTS.md");
      assert.match(agents, /### What we are building\n\nA ledger with an online shop and a cart\.\n\n#### Pricing\n\nFree\n\n### Problem/);
      assert.match(agents, /### Do not build in v1\n\n- TBD\n\nThe idea mentions this for later, so it is not in v1 either:\n\n#+ Later\n\n- Export\n\n### Tech choices/);
    }));

  test("says what it understood and what is missing", () =>
    Sandbox.use(async (box) => {
      await box.write("idea.md", IDEA);
      const { reading } = await box.json("start", "--from", "idea.md", "--dry-run");
      assert.deepEqual(reading, {
        understood: [{ field: "Problem", heading: "Pain points" }, { field: "MVP Features", heading: "Must haves" }],
        notUsed: [{ section: "Must haves / Later", text: "- Export" }, { section: "Pricing", text: "Free" }],
        missing: ["Target Users"]
      });
      const out = await box.ok("start", "--from", "idea.md");
      assert.match(out, /Understood: Problem \(from "Pain points"\), MVP Features \(from "Must haves"\)\nKept in the idea: "Must haves \/ Later", "Pricing"\nStill missing: Target Users\n/);
      assert.equal((await box.json("start", "--idea", "x", "--force", "--dry-run")).reading, null);
    }));

  test("names the headings to use when nothing matched", () =>
    Sandbox.use(async (box) => {
      await box.write("idea.md", "A ledger.\n\nType: a web thing for shops\n");
      const out = await box.ok("start", "--from", "idea.md", "--dry-run");
      assert.match(out, /Understood: only the idea\. Headings such as Problem, Users and Features fill the other fields\.\nKept in the idea: "Type"\n/);
    }));

  test("the hint about a wrong type works", () =>
    Sandbox.use(async (box) => {
      await box.write("idea.md", IDEA);
      assert.match(await box.ok("start", "--from", "idea.md", "--dry-run"), /guessed from "online shop", "shop", "cart", use --type to change it/);
      const out = await box.ok("start", "--from", "idea.md");
      assert.match(out, /guessed from "online shop", "shop", "cart"\. To change it, edit Project Type in docs\/00-project-context\.md, then run beforecode init\)/);
      await box.edit("docs/00-project-context.md", "\necommerce\n", "\nmobile\n");
      await box.ok("init");
      assert.deepEqual((await box.json("check")).missing, []);
      await box.ok("handoff");
      const agents = await box.read("AGENTS.md");
      assert.match(agents, /ux-flows\.md/);
      assert.match(agents, /Still empty: .*research-report\.md/);
    }));

  test("'pata nahi' in the interview stays open", () =>
    Sandbox.use(async (box) => {
      await box.answer(["not sure", "Udhaar ledger", "pata nahi", "no idea", "", "dont know", "login", "", "abhi decide nahi", "", ""], "start");
      const saved = await box.read("docs/00-project-context.md");
      assert.doesNotMatch(saved, /not sure|pata nahi|no idea|dont know|decide nahi/);
      assert.match(saved, /## Project Name\n\nUntitled Project/);
      assert.match(await box.read("docs/01-open-questions.md"), /\[ \] Who are the primary/);
    }));

  test("an optional document with text above its first section is in the reading order", () =>
    Sandbox.use(async (box) => {
      await box.ok("start", "--idea", "A ledger", "--type", "small");
      await box.ok("add", "research-report");
      await box.ok("handoff");
      assert.match(await box.read("AGENTS.md"), /Still empty: .*research-report\.md/);
      const name = (await box.list("docs")).find((file) => file.includes("research-report"))!;
      await box.edit(`docs/${name}`, /^(# .*\n)/, "# Research Report\n\nWe interviewed 12 shop owners in November. All of them need Hindi and offline use.\n");
      await box.ok("handoff");
      assert.match(await box.read("AGENTS.md"), /\d\. `docs\/research-report\.md`/);
      assert.match(await box.read("docs/ai-handoff.md"), /\d\. `docs\/research-report\.md`/);
    }));
});

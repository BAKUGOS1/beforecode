import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { findDocuments } from "../src/core/audit.js";
import { headingKey, parseOutline } from "../src/core/markdown.js";
import { lintTemplates, parseManifest } from "../src/core/pack.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { loadRegistry } from "../src/workspace/packs.js";
import { Sandbox } from "./helpers.js";

const registry = await loadRegistry(PACKAGE_ROOT, []);
const start = (box: Sandbox, type: string, ...more: string[]) => box.ok("start", "--type", type, "--idea", "Something useful", ...more);
const readDoc = async (box: Sandbox, part: string) => box.read(`docs/${(await box.list("docs")).find((name) => name.endsWith(part))}`);
const headings = (markdown: string) => parseOutline(markdown).sections.map((section) => section.title);

test("each project type asks for what only this kind of project needs", () => {
  const seen = (type: string) => registry.type(type).documents.flatMap((name) => headings(registry.templateFor(type, name).content));
  const cases: Record<string, string[]> = {
    portfolio: ["Content Plan"],
    saas: ["Plans and Billing Limits", "Tenant Separation"],
    crm: ["Record Lifecycle", "Data Import and Migration"],
    ecommerce: ["Order and Payment States", "Refunds and Cancellations", "Stock and Failed Payments"],
    mobile: ["Offline and Slow Network", "Device Permissions", "Store Release"],
    "ai-agent": ["Goal and Stop Conditions", "Hard Limits", "Tools", "Memory and Data", "Cost and Step Limits", "Human Handover", "Test Set", "Pass Mark", "Failure Cases", "When to Run Again"],
    opensource: ["Public Interface and Versioning", "First Contribution"]
  };
  for (const [type, titles] of Object.entries(cases)) {
    for (const title of titles) {
      for (const other of registry.types.keys()) assert.equal(seen(other).includes(title), other === type, `${title} in ${other}`);
    }
  }
  assert.deepEqual(registry.type("small").documents, ["project-brief", "prd", "build-plan", "qa-test-plan"]);
  assert.ok(["crm", "mobile"].every((type) => registry.type(type).documents.includes("trd")));
  assert.ok(!registry.type("crm").documents.includes("srs"));
  assert.ok(!registry.type("ai-agent").documents.some((name) => name === "database-schema" || name === "api-documentation"));
});

test("added sections are written, required, scored and also used by add", () =>
  Sandbox.use(async (box) => {
    await start(box, "mobile");
    const ux = await readDoc(box, "ux-flows.md");
    assert.match(ux, /\n\n## Offline and Slow Network\n/);
    assert.doesNotMatch(ux, /\{\{/);
    const sections = async () => (await box.json("check")).documents.find((doc: any) => doc.template === "ux-flows").sections.map((item: any) => [item.title, item.status]);
    assert.ok((await sections()).some(([title, status]: string[]) => title === "Device Permissions" && status === "empty"));
    const file = (await box.list("docs")).find((name) => name.endsWith("ux-flows.md"))!;
    await box.edit(`docs/${file}`, /## Device Permissions[\s\S]*/, "");
    assert.ok((await sections()).some(([title, status]: string[]) => title === "Device Permissions" && status === "missing"));
    await rm(join(box.cwd, "docs", file));
    await box.ok("add", "ux-flows");
    assert.equal(await box.read("docs/ux-flows.md"), ux);
    await box.finish();
    assert.equal((await box.json("check")).score, 100);
  }));

test("a type can ask its own question, and the answer reaches its documents", () =>
  Sandbox.use(async (box) => {
    await start(box, "ai-agent");
    assert.match(await box.read("docs/01-open-questions.md"), /## Product\n[\s\S]*- \[ \] What must the agent never do[^\n]* <!-- question:agent-never -->\n {2}- Answer: TBD\n/);
    await box.edit("docs/01-open-questions.md", /(?<=question:agent-never -->\n {2}- Answer:) TBD/, " Pay a bill without a yes from a person");
    await box.ok("sync");
    assert.match(await readDoc(box, "agent-design.md"), /## Hard Limits[\s\S]*Pay a bill without a yes from a person/);
    await box.ok("handoff");
    assert.match(await box.read("AGENTS.md"), /never do.*\*\*Pay a bill without/);
  }));

test("a pack can add sections and questions, also to a built-in document", () =>
  Sandbox.use(async (box) => {
    const manifest = (type: object) => box.write("packs/clinic/pack.json", JSON.stringify({ schema: 1, name: "clinic", types: { clinic: { documents: ["prd"], ...type } } }));
    const sections = { prd: "consent.md" };
    const questions = [{ id: "consent-2", group: "Clinic", text: "Who signs for a child?" }];
    await manifest({ sections, questions });
    await box.write("packs/clinic/consent.md", "## Consent\n\n<!-- Also by phone? -->\n\n{{block:answer-consent-2}}\n\n## Records\n\nTBD\n");
    assert.match(await box.ok("pack", "check", "./packs/clinic"), /clinic is valid: 0 templates, 1 project type, 1 document with added sections, 1 question\./);
    await start(box, "clinic", "--pack", "./packs/clinic");
    assert.match(await box.read("docs/01-open-questions.md"), /## Clinic\n\n- \[ \] Who signs for a child\? <!-- question:consent-2 -->/);
    assert.match(await readDoc(box, "prd.md"), /## Consent\n[\s\S]*beforecode:answer-consent-2[\s\S]*## Records\n/);
    const { types } = await box.json("list", "types");
    assert.deepEqual(types.find((type: any) => type.name === "clinic").sections, [{ template: "prd", file: "consent.md" }]);

    const fails = async (pattern: RegExp, command = "pack") => assert.match((await box.run(...(command === "pack" ? ["pack", "check", "./packs/clinic"] : [command]))).err, pattern);
    await box.write("packs/clinic/consent.md", "Text\n\n# Consent\n\n{{block:answer-nobody}}\n\n## goals\n");
    await fails(/unknown placeholder \{\{block:answer-nobody\}\}[\s\S]*consent\.md: write only sections that start with "## "[\s\S]*"goals" is already in prd\.md/);
    await manifest({ sections: { "ux-flows": "consent.md" } });
    await fails(/consent\.md: type "clinic" does not use the template "ux-flows"/);
    await manifest({ sections: { prdd: "consent.md" } });
    await fails(/uses unknown templates: prdd/, "check");
    await manifest({ sections: { prd: "gone.md" } });
    await fails(/names gone\.md, but that file does not exist/);
  }));

test("mistakes in the sections and questions of a type are named", () => {
  const problems = (type: object, more: object = {}) => {
    try {
      parseManifest({ schema: 1, name: "x", types: { t: { documents: ["prd"], ...type }, ...more } }, "pack.json");
    } catch (error) {
      return (error as Error).message;
    }
    return "";
  };
  assert.match(problems({ sections: ["a.md"] }), /"types\.t\.sections" must be an object with a \.md file for each template/);
  assert.match(problems({ sections: { prd: "../a.md" } }), /"types\.t\.sections": "\.\.\/a\.md" must be a plain \.md file name/);
  assert.match(problems({ questions: "Why?" }), /"types\.t\.questions" must be a list/);
  assert.match(problems({ questions: [{ id: "Who?", group: "G" }] }), /"types\.t\.questions\[0\]\.id" uses small letters[\s\S]*"types\.t\.questions\[0\]\.text" must be one line/);
  const why = { id: "why", group: "G", text: "Why?" };
  assert.match(problems({ questions: [why] }, { u: { documents: ["prd"], questions: [why] } }), /the question id "why" is used twice/);
  assert.match(problems({ questions: [{ ...why, id: "metric" }] }), /the question id "metric" is used twice/);
  assert.equal(problems({ questions: [why], sections: { prd: "a.md" } }), "");
  assert.throws(() => parseManifest({ schema: 1, name: "x", templates: { a: { repeatable: "yes" } } }, "pack.json"), /"templates\.a\.repeatable" must be true or false/);
});

test("the built-in types are valid, and every hint is a comment", () => {
  for (const pack of registry.packs) assert.deepEqual(lintTemplates(pack), []);
  for (const type of registry.types.values()) {
    for (const template of registry.templatesFor(type.name)) {
      const keys = headings(template.content).map(headingKey);
      assert.equal(new Set(keys).size, keys.length, `${type.name}: ${template.name} has a heading twice`);
    }
  }
});

test("every decision gets its own numbered record", () =>
  Sandbox.use(async (box) => {
    await start(box, "small");
    await box.ok("add", "decision-record");
    const again = await box.run("add", "decision-record");
    assert.equal(again.code, 1);
    assert.match(again.err, /docs\/decision-record\.md already exists\.\n.*beforecode add decision-record "Use Postgres"/);
    assert.match(await box.ok("add", "decision-record", "Use Postgres & not  MySQL"), /Created docs\/decision-record-002-use-postgres-not-mysql\.md/);
    assert.match(await box.read("docs/decision-record-002-use-postgres-not-mysql.md"), /^# Decision Record: Use Postgres & not MySQL\n\n## Decision\n/);
    await box.ok("add", "decision-record", "भुगतान <!-- UPI");
    assert.match(await box.read("docs/decision-record-003-भुगतान-upi.md"), /^# Decision Record: भुगतान &lt;!-- UPI\n/);
    await rm(join(box.cwd, "docs", "decision-record-002-use-postgres-not-mysql.md"));
    assert.match(await box.ok("add", "decision-record", "Later"), /decision-record-004-later\.md/, "the number of a deleted record is not used again");

    assert.equal((await box.run("add", "decision-record", "--force")).code, 1, "nobody said which one to replace");
    const records = (await box.json("check")).documents.filter((doc: any) => doc.template === "decision-record");
    assert.deepEqual(records.map((doc: any) => [doc.file, doc.title, doc.required]), [
      ["decision-record.md", "Decision Record", false],
      ["decision-record-003-भुगतान-upi.md", "Decision Record: भुगतान &lt;!-- UPI", false],
      ["decision-record-004-later.md", "Decision Record: Later", false]
    ]);
    for (const { file } of records) await box.edit(`docs/${file}`, "TBD", "Postgres, because the team knows it well");
    await box.ok("handoff");
    const agents = await box.read("AGENTS.md");
    assert.match(agents, /`docs\/decision-record\.md`: Decision Record\n\d+\. `docs\/decision-record-003-भुगतान-upi\.md`: Decision Record: भुगतान &lt;!-- UPI\n\d+\. `docs\/decision-record-004-later\.md`: Decision Record: Later\n/);
  }));

test("only a repeatable document takes a name", () =>
  Sandbox.use(async (box) => {
    assert.match(await box.ok("add", "decision-record", "Use Postgres"), /Created docs\/decision-record-001-use-postgres\.md/);
    assert.match((await box.run("add", "decision-record")).err, /decision-record-001-use-postgres\.md already exists/);
    const wrong = await box.run("add", "prd", "two");
    assert.deepEqual([wrong.code, /Unexpected text: two\n.*Only these documents can be added more than once: decision-record/.test(wrong.err)], [2, true], wrong.err);
    assert.equal((await box.run("add", "decision-record", "???")).code, 2);
    assert.match(await box.ok("list", "templates"), /- decision-record: Decision Record \(one for each decision or topic\)/);

    const record = registry.template("decision-record");
    assert.deepEqual(findDocuments(record, ["002-decision-record.md", "adr-7-queue.md", "decision-record-queue.md", "decisions.md"]), ["002-decision-record.md", "adr-7-queue.md", "decision-record-queue.md"]);
    assert.deepEqual(findDocuments(registry.template("prd"), ["05-prd.md", "06-prd.md", "prd-old.md"]), ["05-prd.md"]);
  }));

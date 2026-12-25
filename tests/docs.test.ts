import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { test } from "node:test";
import { COMMANDS } from "../src/cli/commands/index.js";
import { parseHeading, scanLines, splitRow, type Line } from "../src/core/markdown.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { loadDefaultPack } from "../src/workspace/packs.js";
import { Sandbox } from "./helpers.js";

// The documentation is checked against the real files, commands and pack, so it cannot drift from them.

/** Files Git knows or would add, spelled exactly as Git has them: links must also work where capitals matter. */
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: PACKAGE_ROOT, encoding: "utf8" })
  .split("\0")
  .filter((path) => path && existsSync(join(PACKAGE_ROOT, path)));
const pages = files.filter((path) => path.endsWith(".md"));
const read = (path: string) => readFileSync(join(PACKAGE_ROOT, path), "utf8");
const withoutCode = (text: string) => text.replace(/(`+).*?\1/g, "");

/** The ids GitHub gives to the headings of a page, and the ones set by hand in HTML. */
function anchors(markdown: string): Set<string> {
  const found = new Set<string>();
  for (const line of scanLines(markdown)) {
    for (const match of line.code ? [] : withoutCode(line.text).matchAll(/<[^>]*\b(?:id|name)="([^"]+)"/g)) found.add(match[1]!);
    const heading = parseHeading(line);
    if (!heading) continue;
    const base = heading.title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, "").replaceAll(" ", "-");
    let id = base;
    for (let count = 1; found.has(id); count += 1) id = `${base}-${count}`;
    found.add(id);
  }
  return found;
}

function links(markdown: string): string[] {
  const text = scanLines(markdown).filter((line) => !line.code).map((line) => withoutCode(line.text)).join("\n");
  const patterns = [/\]\(\s*<?([^)\s>]+)/g, /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm, /<[^>]*\b(?:src|href)="([^"]+)"/g];
  return patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]!));
}

function brokenLinks(page: string, markdown: string): string[] {
  return links(markdown).filter((link) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link)) return false;
    const [path = "", anchor] = decodeURI(link).split("#");
    const target = path === "" ? page : posix.join(path.startsWith("/") ? "." : posix.dirname(page), path).replace(/\/$/, "");
    if (!files.includes(target) && target !== "." && !files.some((file) => file.startsWith(`${target}/`))) return true;
    return Boolean(anchor) && target.endsWith(".md") && !anchors(target === page ? markdown : read(target)).has(anchor!);
  });
}

/** The words of every "beforecode ..." command in the code of a page. */
function commands(markdown: string): string[][] {
  const lines = scanLines(markdown);
  const code = lines.filter((line) => line.code).map((line) => line.text).join("\n").replace(/\\\n\s*/g, " ").split("\n");
  const spans = lines.filter((line) => !line.code).flatMap((line) => [...line.text.matchAll(/(`+)(.+?)\1/g)].map((match) => match[2]!.replaceAll("\\|", "|")));
  return [...code, ...spans].flatMap(commandsInLine);
}

function commandsInLine(line: string): string[][] {
  const parts: string[][] = [[]];
  for (const word of line.match(/(?:"[^"]*"|'[^']*'|<[^<>\s][^<>]*>|[^\s"'<>])+|[<>]/g) ?? []) {
    if (word.startsWith("#")) break;
    if (/^(?:&&|\|\|?|;|→|>)$/.test(word)) parts.push([]);
    else if (word !== "[options]") parts.at(-1)!.push(word.replace(/^\[(?=--)|(?<=>)\]$/g, "").replace(/["']/g, ""));
  }
  return parts.flatMap((words) => {
    // What may stand before the name: a prompt, a CI step, npx with its options, or node.
    const start = words.findIndex((word) => !/^(?:\$|-|run:|npx|node|-y|--yes)$/.test(word));
    return start >= 0 && /^(?:beforecode(?:@\S+)?|(?:\.\/)?bin\/beforecode\.js)$/.test(words[start]!) ? [words.slice(start + 1)] : [];
  });
}

const isPlaceholder = (word: string) => /[<[|]|\.\.\./.test(word);

/** Says what is wrong with a command, or nothing. */
async function commandProblem(words: string[], types: Set<string>, templates: Set<string>): Promise<string | null> {
  const args = words[0] === "help" ? words.slice(1) : words;
  if (!args.length || isPlaceholder(args[0]!)) return null;
  let problem: string | null = null;
  // With --help the real parser reads every word, and then nothing runs.
  await Sandbox.use(async (box) => {
    const { code, err } = await box.run(...args, "--help");
    if (code !== 0) problem = err.trim();
  });
  if (problem) return problem;
  const [name, first] = args;
  const choices = /[<[]([\w-]+(?:\|[\w-]+)+)[>\]]/.exec(COMMANDS.find((command) => command.name === name)?.usage ?? "")?.[1]?.split("|");
  if (choices && first && !first.startsWith("-") && !isPlaceholder(first) && !choices.includes(first)) return `Use one of: ${choices.join(", ")}`;
  if (name === "add" && first && !first.startsWith("-") && !isPlaceholder(first) && !templates.has(first)) return `There is no template "${first}".`;
  const type = args[args.indexOf("--type") + 1];
  if (args.includes("--type") && type && !isPlaceholder(type) && !types.has(type)) return `There is no project type "${type}".`;
  return null;
}

/** The lines below a level-2 heading. */
function section(page: string, title: string): Line[] {
  const lines = scanLines(read(page));
  const from = lines.findIndex((line) => parseHeading(line)?.title === title);
  assert.ok(from >= 0, `${page} needs a section "${title}".`);
  const length = lines.slice(from + 1).findIndex((line) => (parseHeading(line)?.level ?? 9) <= 2);
  return lines.slice(from + 1, length < 0 ? undefined : from + 1 + length);
}

/** The rows of the first table, without its head. */
function rows(lines: Line[]): string[][] {
  const from = lines.findIndex((line) => !line.code && line.text.startsWith("|"));
  const table = from < 0 ? [] : lines.slice(from);
  const end = table.findIndex((line) => !line.text.startsWith("|"));
  return table.slice(2, end < 0 ? undefined : end).map((line) => splitRow(line.text)!.map((cell) => cell.trim()));
}

/** The files a page tells the reader to save: a line that ends with "`packs/...`:" and the code below it. */
function savedFiles(page: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of read(page).replaceAll("\r\n", "\n").matchAll(/`(packs\/[^`]+)`:\n\n(`{3,})\w*\n([\s\S]*?\n)\2\n/g)) found.set(match[1]!, match[3]!);
  return found;
}

test("the checks below notice broken links and commands", async () => {
  const markdown = "# One\n\n## One\n\n[a](#one-1) [b](#two) [c](NOPE.md) [d](README.md#nope) [e](https://example.com) `[f](g.md)`\n\n<img src=\"assets/none.svg\">\n\n[h]: gone.md\n";
  assert.deepEqual(brokenLinks("SUPPORT.md", markdown), ["#two", "NOPE.md", "README.md#nope", "gone.md", "assets/none.svg"]);

  const found = commands("`beforecode add prd` and `npm install beforecode`\n\n```bash\n$ npx beforecode start --idea \"a # b\" # why\nnpm ci && npx beforecode@^0.4 check \\\n  --min-score 80\n- run: npx beforecode sync | tee log\n```\n");
  assert.deepEqual(found, [["start", "--idea", "a # b"], ["check", "--min-score", "80"], ["sync"], ["add", "prd"]]);

  const problem = (line: string) => commandProblem(line.split(" "), new Set(["saas"]), new Set(["prd"]));
  for (const wrong of ["strat", "start --form x", "sync now", "list prompts", "add checklist", "init --type web", "help strat"]) assert.ok(await problem(wrong), wrong);
  for (const right of ["start", "list types", "list <types|templates>", "add prd", "add <template>", "init --type saas", "help start", "help <command>", "<command>"]) assert.equal(await problem(right), null, right);
});

test("every relative link and anchor in the Markdown files works", () => {
  assert.deepEqual(pages.flatMap((page) => brokenLinks(page, read(page)).map((link) => `${page}: ${link}`)), []);
});

test("every beforecode command in the documentation is one the CLI accepts", async () => {
  const pack = await loadDefaultPack();
  const example = JSON.parse(savedFiles("docs/template-packs.md").get("packs/health/pack.json") ?? "{}") as { types?: object; templates?: object };
  const types = new Set([...pack.types.map((type) => type.name), ...Object.keys(example.types ?? {})]);
  const templates = new Set([...pack.templates.map((template) => template.name), ...Object.keys(example.templates ?? {})]);
  const images = files.filter((path) => path.endsWith(".svg"));
  const found = [
    // The changelog also names commands of older versions.
    ...pages.filter((page) => page !== "CHANGELOG.md").flatMap((page) => commands(read(page)).map((words) => ({ page, words }))),
    ...images.flatMap((page) => [...read(page).matchAll(/<text[^>]*>([^<]*)/g)].flatMap((match) => commandsInLine(match[1]!)).map((words) => ({ page, words })))
  ];
  assert.ok(found.length > 20, "The commands were not found.");
  const problems: string[] = [];
  for (const { page, words } of found) {
    const problem = await commandProblem(words, types, templates);
    if (problem) problems.push(`${page}: beforecode ${words.join(" ")}\n  ${problem}`);
  }
  assert.deepEqual(problems, []);
});

test("the README lists every command", () => {
  const listed = rows(section("README.md", "Commands")).map(([cell]) => /^`beforecode ([a-z-]+)/.exec(cell!)?.[1]);
  assert.deepEqual([...new Set(listed)].sort(), COMMANDS.map((command) => command.name).sort());
});

test("the tables of project types say what pack.json says", async () => {
  const { types } = await loadDefaultPack();
  assert.deepEqual(rows(section("README.md", "Project types")), types.map((type) => [`\`${type.name}\``, type.bestFor]));
  assert.deepEqual(rows(scanLines(read("docs/project-types.md"))), types.map((type) => [`\`${type.name}\``, type.bestFor, type.documents.join(", ")]));
});

test("the pack in docs/template-packs.md works with the commands of that page", () =>
  Sandbox.use(async (box) => {
    const page = "docs/template-packs.md";
    const typed = commands(read(page)).filter((words) => words.includes("./packs/health"));
    assert.deepEqual(typed.map((words) => words[0]), ["pack", "pack", "start"]);
    const [create, check, start] = typed;
    await box.ok(...create!);
    const saved = savedFiles(page);
    assert.ok(saved.has("packs/health/pack.json") && saved.size > 1, "The files of the example were not found.");
    for (const [path, content] of saved) await box.write(path, content);
    await box.ok(...check!);
    await box.ok(...start!, "--idea", "Appointments for a clinic");
    const audit = await box.json("check");
    assert.deepEqual(audit.documents.flatMap((doc: any) => doc.sections.filter((item: any) => item.status === "missing")), []);
  }));

test("the context file of every example can start a plan", async () => {
  const folders = readdirSync(join(PACKAGE_ROOT, "examples"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  for (const { name } of folders) {
    const context = `examples/${name}/00-project-context.md`;
    if (!files.includes(context)) continue;
    await Sandbox.use(async (box) => {
      await box.write("idea.md", read(context));
      await box.ok("start", "--from", "idea.md");
    });
  }
});

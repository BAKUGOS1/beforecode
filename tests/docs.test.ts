import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { cp } from "node:fs/promises";
import { join, posix } from "node:path";
import { test } from "node:test";
import { COMMANDS } from "../src/cli/commands/index.js";
import { parseHeading, scanLines, splitRow, type Line } from "../src/core/markdown.js";
import { PACKAGE_ROOT } from "../src/workspace/package-info.js";
import { loadDefaultPack } from "../src/workspace/packs.js";
import { Sandbox } from "./helpers.js";

// The documentation is checked against the real files, commands and pack, so it cannot drift from them.

/** Git sets GIT_DIR and others when a hook runs the tests, and they would point to the wrong repository. */
function git(folder: string, ...args: string[]): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  return execFileSync("git", args, { cwd: folder, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

/** The files Git tracks, spelled as Git has them: links must also work where capitals matter, and private notes are not ours to check. */
function trackedFiles(folder: string): string[] {
  try {
    return git(folder, "ls-files", "-z").split("\0").filter((path) => path && existsSync(join(folder, path)));
  } catch {
    return [];
  }
}

const files = trackedFiles(PACKAGE_ROOT);
// A downloaded ZIP has no list of tracked files.
const needsGit = { skip: files.length ? false : "needs a Git checkout" };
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
  const spans = lines.filter((line) => !line.code).flatMap((line) => [...line.text.matchAll(/(`+)(.+?)\1|<code>(.+?)<\/code>/g)].map((match) => match[2]?.replaceAll("\\|", "|") ?? match[3]!.replaceAll("&lt;", "<").replaceAll("&gt;", ">")));
  return [...code, ...spans].flatMap(commandsInLine);
}

function commandsInLine(line: string): string[][] {
  const parts: string[][] = [[]];
  for (const word of line.match(/(?:"[^"]*"|'[^']*'|<[^<>\s][^<>]*>|[^\s"'<>;])+|[<>;]/g) ?? []) {
    if (word.startsWith("#")) break;
    if (/^(?:&&|\|\|?|;|→|>)$/.test(word)) parts.push([]);
    else if (word !== "[options]") parts.at(-1)!.push(word.replace(/^\[(?=--)|(?<=>)\]$/g, "").replace(/["']/g, ""));
  }
  return parts.flatMap((words) => {
    // What may stand before the name: a prompt, a CI step, NAME=value, or a program that runs packages, with its options.
    const start = words.findIndex((word) => !/^(?:\$|-\S*|run:|\w+=.*|npx|npm|pnpm|yarn|bunx|exec|dlx|node)$/.test(word));
    return start >= 0 && /^(?:beforecode(?:@\S+)?|(?:\S*\/)?bin\/beforecode\.js)$/.test(words[start]!) ? [words.slice(start + 1)] : [];
  });
}

const isPlaceholder = (word: string) => /[<[|]|\.\.\./.test(word);

/** Compares a value with the hint in the help of its command: "<type>", "<new|check>" or "<0-100>". Other hints allow any text. */
function valueProblem(hint: string, value: string | undefined, names: Record<string, string[]>): string | null {
  if (!value || value.startsWith("-") || isPlaceholder(value)) return null;
  const range = /^(\d+)-(\d+)$/.exec(hint);
  if (range) return /^\d+$/.test(value) && Number(value) >= Number(range[1]) && Number(value) <= Number(range[2]) ? null : `"${value}" is not a whole number from ${range[1]} to ${range[2]}.`;
  const allowed = names[hint] ?? (hint.includes("|") ? hint.split("|") : [value]);
  return allowed.includes(value) ? null : `"${value}" is not one of: ${allowed.join(", ")}`;
}

/** Says what is wrong with a command, or nothing. The names are the known values for a hint, such as "type". */
async function commandProblem(words: string[], names: Record<string, string[]>): Promise<string | null> {
  const typed = words[0] === "help" ? words.slice(1) : words;
  const args = typed.flatMap((word) => /^(--[\w-]+)=(.*)$/.exec(word)?.slice(1) ?? [word]);
  if (!args.length || isPlaceholder(args[0]!)) return null;
  let problem: string | null = null;
  // With --help the real parser reads every word, and then nothing runs.
  await Sandbox.use(async (box) => {
    const { code, err } = await box.run(...typed, "--help");
    if (code !== 0) problem = err.trim();
  });
  if (problem) return problem;
  const command = COMMANDS.find((item) => item.name === args[0]);
  const firstHint = /^beforecode [\w-]+ [<[]([\w|-]+)[>\]]/.exec(command?.usage ?? "")?.[1];
  const problems = args.map((word, at) => {
    const hint = at === 0 ? firstHint : word.startsWith("--") ? command?.options[word.slice(2)]?.value?.slice(1, -1) : undefined;
    return hint ? valueProblem(hint, args[at + 1], names) : null;
  });
  return problems.find((item) => item !== null) ?? null;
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

/**
 * A page in the order of a reader: the commands of each part, and the file to save after them.
 * A file is a line that ends with "`packs/...`:" and the code below it.
 */
function steps(page: string): { commands: string[][]; path?: string; content?: string }[] {
  const parts = read(page).replaceAll("\r\n", "\n").split(/`(packs\/[^`]+)`:\n\n(`{3,})\w*\n([\s\S]*?\n)\2\n/);
  return Array.from({ length: Math.ceil(parts.length / 4) }, (_, step) => {
    const [text, path, , content] = parts.slice(step * 4);
    return { commands: commands(text!), path, content };
  });
}

test("only files that Git tracks are checked, and a folder without Git has none", needsGit, () =>
  Sandbox.use(async (box) => {
    assert.deepEqual(trackedFiles(box.cwd), []);
    await box.write("page.md", "");
    await box.write("CLAUDE.local.md", "[plan](../private/plan.md)");
    git(box.cwd, "init");
    git(box.cwd, "add", "page.md");
    assert.deepEqual(trackedFiles(box.cwd), ["page.md"]);
  }));

test("the checks below notice broken links and commands", needsGit, async () => {
  const markdown = "# One\n\n## One\n\n[a](#one-1) [b](#two) [c](NOPE.md) [d](README.md#nope) [e](https://example.com) `[f](g.md)`\n\n<img src=\"assets/none.svg\">\n\n[h]: gone.md\n";
  assert.deepEqual(brokenLinks("SUPPORT.md", markdown), ["#two", "NOPE.md", "README.md#nope", "gone.md", "assets/none.svg"]);

  const found = commands("`beforecode add prd` and `npm install beforecode`\n\n```bash\n$ npx beforecode start --idea \"a # b\" # why\nnpm ci && npx beforecode@^0.4 check \\\n  --min-score 80\n- run: npx beforecode sync | tee log\n```\n");
  assert.deepEqual(found, [["start", "--idea", "a # b"], ["check", "--min-score", "80"], ["sync"], ["add", "prd"]]);

  for (const line of ["CI=1 npx beforecode x", "npm exec -- beforecode x", "pnpm dlx beforecode x", "yarn beforecode x", "npx --yes beforecode x", "node ../beforecode/bin/beforecode.js x", "cd app; beforecode x; ls"]) {
    assert.deepEqual(commandsInLine(line), [["x"]], line);
  }
  assert.deepEqual(commands("Run <code>beforecode add &lt;template&gt;</code> now."), [["add", "<template>"]]);

  const problem = (line: string) => commandProblem(line.split(" "), { type: ["saas"], template: ["prd"] });
  const wrongValues = ["init --type web", "init --type=web --name <name>", "check --min-score abc", "check --min-score=101", "score --min-score 8.5"];
  for (const wrong of ["strat", "start --form x", "sync now", "list prompts", "pack nwe <folder>", "add checklist", "help strat", ...wrongValues]) assert.ok(await problem(wrong), wrong);
  for (const right of ["start", "list types", "list <types|templates>", "list --json", "pack new ./x", "add prd", "add <template>", "init --type saas", "init --type=saas", "init --type=<type>", "check --min-score=100", "check --min-score <0-100>", "help start", "help <command>", "<command>"]) assert.equal(await problem(right), null, right);
});

test("every relative link and anchor in the Markdown files works", needsGit, () => {
  assert.deepEqual(pages.flatMap((page) => brokenLinks(page, read(page)).map((link) => `${page}: ${link}`)), []);
});

test("every beforecode command in the documentation is one the CLI accepts", needsGit, async () => {
  const pack = await loadDefaultPack();
  const example = JSON.parse(steps("docs/template-packs.md").find((step) => step.path === "packs/health/pack.json")?.content ?? "{}") as { types?: object; templates?: object };
  const names = {
    type: [...pack.types.map((type) => type.name), ...Object.keys(example.types ?? {})],
    template: [...pack.templates.map((template) => template.name), ...Object.keys(example.templates ?? {})]
  };
  const images = files.filter((path) => path.endsWith(".svg"));
  const found = [
    // The changelog also names commands of older versions.
    ...pages.filter((page) => page !== "CHANGELOG.md").flatMap((page) => commands(read(page)).map((words) => ({ page, words }))),
    ...images.flatMap((page) => [...read(page).matchAll(/<text[^>]*>([^<]*)/g)].flatMap((match) => commandsInLine(match[1]!)).map((words) => ({ page, words })))
  ];
  assert.ok(found.length > 20, "The commands were not found.");
  const problems: string[] = [];
  for (const { page, words } of found) {
    const problem = await commandProblem(words, names);
    if (problem) problems.push(`${page}: beforecode ${words.join(" ")}\n  ${problem}`);
  }
  assert.deepEqual(problems, []);
});

test("the sample output in the README is what the commands print", async () => {
  const [idea, doctor, next] = [...read("README.md").replaceAll("\r\n", "\n").matchAll(/^```(?:md|text)\n([\s\S]*?)^```$/gm)].map((match) => match[1]!);
  const compare = (sample: string, output: string) => {
    for (const line of sample.split("\n").filter((text) => text && text !== "...")) assert.ok(output.includes(line.replace(/ \.\.\.$/, "")), `Not printed: ${line}`);
  };
  await Sandbox.use(async (box) => {
    await box.write("idea.md", idea!);
    await box.ok("start", "--from", "idea.md");
    compare(doctor!, await box.ok("doctor"));
  });
  await Sandbox.use(async (box) => {
    await cp(join(PACKAGE_ROOT, "examples", "saas-crm-pro"), box.cwd, { recursive: true });
    await box.ok("done", ...[1, 2, 3, 4, 5, 6].map((number) => `BP-00${number}`));
    compare(next!, await box.ok("next"));
  });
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

test("start and init create the documents that docs/project-types.md names", async () => {
  const documents = rows(scanLines(read("docs/project-types.md"))).find(([type]) => type === "`small`")![2]!.split(", ");
  for (const [args, extra] of [[["init"], []], [["start", "--idea", "A small tool"], ["open-questions", "project-context"]]] as const) {
    await Sandbox.use(async (box) => {
      await box.ok(...args, "--type", "small");
      const created = (await box.list("docs")).map((name) => name.replace(/^\d+-|\.md$/g, ""));
      assert.deepEqual(created.sort(), [...documents, ...extra].sort());
    });
  }
});

test("the pack in docs/template-packs.md works when a reader follows the page from top to bottom", () =>
  Sandbox.use(async (box) => {
    const done: string[] = [];
    for (const step of steps("docs/template-packs.md")) {
      for (const words of step.commands.filter((typed) => typed.includes("./packs/health"))) {
        // The interview needs a terminal, so the idea is given here.
        await box.ok(...words, ...(words[0] === "start" ? ["--idea", "Appointments for a clinic"] : []));
        done.push(words[0] === "pack" ? `pack ${words[1]}` : words[0]!);
      }
      if (!step.path) continue;
      await box.write(step.path, step.content!);
      done.push(step.path);
    }
    for (const needed of ["pack new", "packs/health/pack.json", "pack check", "start", "init"]) assert.ok(done.includes(needed), `The page no longer shows ${needed}.`);
    const { documents } = await box.json("check");
    assert.deepEqual(documents.filter((doc: any) => doc.required && !doc.file), []);
    assert.deepEqual(documents.flatMap((doc: any) => doc.sections.filter((item: any) => item.status === "missing")), []);
  }));

test("the context file of every example can start a plan", needsGit, async () => {
  for (const context of files.filter((path) => /^examples\/[^/]+\/00-project-context\.md$/.test(path))) {
    await Sandbox.use(async (box) => {
      await box.write("idea.md", read(context));
      await box.ok("start", "--from", "idea.md");
    });
  }
});

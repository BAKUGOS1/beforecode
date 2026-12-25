/**
 * Packs the package, installs it in an empty project and uses it like a new user would.
 * With a folder as argument the tested package stays there, so a release can publish that file.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const project = mkdtempSync(join(tmpdir(), "beforecode-package-"));
const target = process.argv[2] ? resolve(process.argv[2]) : project;
// npm is a script on Windows, so run its JavaScript with Node instead of going through a shell.
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("Run this with: npm run verify:package");
const npm = (args, cwd) => execFileSync(process.execPath, [npmCli, ...args], {
  cwd,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
  // "npm publish --dry-run" passes this on, and then no package would be written here.
  env: { ...process.env, npm_config_dry_run: "false" }
});

try {
  mkdirSync(target, { recursive: true });
  const [{ filename, files }] = JSON.parse(npm(["pack", "--json", "--ignore-scripts", "--pack-destination", target], root));
  for (const { path } of files) {
    if (/^(src|tests|scripts|\.github)\//.test(path) || /(^|\/)\.env/.test(path)) throw new Error(`Should not be published: ${path}`);
  }

  // npm says nothing when "files" names something that no longer exists.
  for (const entry of JSON.parse(readFileSync(join(root, "package.json"), "utf8")).files) {
    if (!files.some(({ path }) => path === entry || path.startsWith(`${entry}/`))) throw new Error(`Named in "files" but not in the package: ${entry}`);
  }

  writeFileSync(join(project, "package.json"), '{ "private": true, "type": "module" }\n');
  npm(["install", join(target, filename), "--no-audit", "--no-fund", "--offline"], project);

  const bin = join(project, "node_modules", "beforecode", "bin", "beforecode.js");
  const run = (expected, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], { cwd: project, encoding: "utf8" });
    if (status !== expected) throw new Error(`beforecode ${args.join(" ")} exited with ${status}, expected ${expected}\n${stdout}${stderr}`);
    return stdout;
  };

  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (run(0, "--version").trim() !== `beforecode ${version}`) throw new Error("Wrong version");
  run(0, "start", "--idea", "CRM for small teams", "--type", "crm");
  run(0, "sync");
  run(0, "handoff");
  run(1, "score", "--min-score", "90");
  run(2, "not-a-command");

  writeFileSync(join(project, "use.js"), 'import { Project } from "beforecode";\nconsole.log((await Project.open({ cwd: "." })).audit().type);\n');
  const type = execFileSync(process.execPath, ["use.js"], { cwd: project, encoding: "utf8" }).trim();
  if (type !== "crm") throw new Error(`The library returned "${type}"`);

  // The types must work in a strict project without any other package, such as @types/node.
  writeFileSync(join(project, "use.ts"), 'import { Project, type NextStep, type ProjectAudit } from "beforecode";\nconst project = await Project.open({ cwd: "." });\nexport const audit: ProjectAudit = project.audit();\nexport const step: NextStep = await project.next();\n');
  writeFileSync(join(project, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2022", module: "NodeNext", strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ["use.ts"] }));
  const check = spawnSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", project], { encoding: "utf8" });
  if (check.status !== 0) throw new Error(`The published types do not compile:\n${check.stdout}${check.stderr}`);
  console.log(`Package verification passed: beforecode ${version}, ${files.length} files.`);
} finally {
  rmSync(project, { recursive: true, force: true });
}

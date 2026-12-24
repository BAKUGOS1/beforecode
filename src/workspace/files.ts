import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { BeforeCodeError } from "../errors.js";

export const STATE_FOLDER = ".beforecode";

export interface FileChange {
  /** Path inside the project, with forward slashes. */
  path: string;
  content: string;
  action: "create" | "update" | "replace";
}

export interface ApplyResult {
  /** Folder that holds the previous versions, or null when nothing was overwritten. */
  backup: string | null;
}

export async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return null;
    if (errorCode(error) === "EISDIR") throw new BeforeCodeError("NOT_A_FILE", `${path} is a folder, but a file was expected.`);
    throw error;
  }
}

/** Reads the Markdown files directly inside a folder. A missing folder is simply empty. */
export async function readMarkdownFolder(folder: string): Promise<Map<string, string>> {
  let names: string[];
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    names = entries.filter((entry) => !entry.isDirectory() && /\.md$/i.test(entry.name)).map((entry) => entry.name);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return new Map();
    if (errorCode(error) === "ENOTDIR") throw new BeforeCodeError("NOT_A_FOLDER", `${folder} is a file, but a folder was expected.`);
    throw error;
  }
  const files = await Promise.all(names.sort().map(async (name) => [name, await readOptional(join(folder, name))] as const));
  return new Map(files.filter((file): file is [string, string] => file[1] !== null));
}

export function toPosix(path: string): string {
  return path.split(sep).join("/");
}

function isInside(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

/** Turns a folder setting into a clean relative path and refuses anything outside the project. */
export function insideProject(cwd: string, path: string, label: string): string {
  const absolute = resolve(cwd, path);
  if (!isInside(resolve(cwd), absolute) || absolute === resolve(cwd)) {
    throw new BeforeCodeError("OUTSIDE_PROJECT", `${label} must be a folder inside the project: ${path}`);
  }
  return toPosix(relative(resolve(cwd), absolute));
}

/** Follows links, so a linked folder cannot lead a write out of the project. */
async function assertRealPathInside(cwd: string, target: string): Promise<void> {
  const root = await realpath(cwd);
  let existing = target;
  for (;;) {
    try {
      const real = await realpath(existing);
      if (isInside(root, real)) return;
      throw new BeforeCodeError("OUTSIDE_PROJECT", `${toPosix(relative(cwd, target))} is a link to a place outside the project, so it was not written.`);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
      existing = dirname(existing);
    }
  }
}

/**
 * The only function that writes to a project. It checks every path first, saves the old
 * version of each file it is about to overwrite, then swaps the new files in one by one.
 */
export async function applyChanges(cwd: string, changes: FileChange[], { backup = true } = {}): Promise<ApplyResult> {
  for (const change of changes) {
    insideProject(cwd, change.path, "The target");
    await assertRealPathInside(cwd, join(cwd, change.path));
  }

  const overwritten = changes.filter((change) => change.action !== "create" && change.path !== CONFIG_FILE);
  let backupFolder: string | null = null;
  if (backup && overwritten.length) {
    backupFolder = `${STATE_FOLDER}/backups/${timestamp()}-${randomUUID().slice(0, 4)}`;
    await assertRealPathInside(cwd, join(cwd, backupFolder));
    for (const change of overwritten) {
      const target = join(cwd, backupFolder, change.path);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(cwd, change.path), target);
    }
    const ignore = join(cwd, STATE_FOLDER, ".gitignore");
    if ((await readOptional(ignore)) === null) await writeFile(ignore, "backups/\n", "utf8");
  }

  for (const change of changes) await writeAtomic(join(cwd, change.path), change.content, change.action === "create");
  return { backup: backupFolder };
}

async function writeAtomic(path: string, content: string, mustBeNew: boolean): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  if (mustBeNew) {
    try {
      await writeFile(path, content, { encoding: "utf8", flag: "wx" });
      return;
    } catch (error) {
      if (errorCode(error) === "EEXIST") throw new BeforeCodeError("FILE_EXISTS", `${path} appeared while BeforeCode was running, so it was not overwritten.`);
      throw error;
    }
  }
  const real = await realpath(path).catch(() => path);
  const temporary = `${real}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await writeFile(temporary, content, "utf8");
    await rename(temporary, real);
  } finally {
    await rm(temporary, { force: true });
  }
}

export const CONFIG_FILE = ".beforecoderc.json";

function timestamp(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, "").replaceAll(":", "-");
}

export function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
}

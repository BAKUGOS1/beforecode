import { isUtf8 } from "node:buffer";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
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

/** Reads text in UTF-8, or in UTF-16 when the file says so. Windows PowerShell writes UTF-16. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes);
}

/** Text with unreadable characters would be saved as damage, so it is refused before that. */
export function assertReadable(text: string, path: string): void {
  if (/[\uFFFD\0]/.test(text)) throw notUtf8(path);
}

function notUtf8(path: string): BeforeCodeError {
  return new BeforeCodeError("NOT_UTF8", `${path} is not saved as UTF-8, so some characters cannot be read.`, "Save the file as UTF-8 in your editor and try again. Nothing was changed.");
}

export async function readOptional(path: string): Promise<string | null> {
  try {
    return decodeText(await readFile(path));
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

/** Follows links, so a linked folder or file cannot lead a write out of the project. */
async function assertRealPathInside(cwd: string, path: string): Promise<void> {
  const root = await realpath(cwd);
  for (let existing = join(cwd, path); ; existing = dirname(existing)) {
    try {
      if (isInside(root, await realpath(existing))) return;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
      // Nothing is here yet, so look at the folder above. A link to nowhere is different:
      // writing to it would create a file wherever it points.
      if (!(await lstat(existing).catch(() => null))?.isSymbolicLink()) continue;
    }
    throw new BeforeCodeError("OUTSIDE_PROJECT", `${path} is a link to a place outside the project, so nothing was written.`);
  }
}

interface PreparedChange {
  change: FileChange;
  target: string;
  temporary: string;
  /** The bytes before this run, or null for a new file. */
  original: Buffer | null;
}

/**
 * The only function that writes to a project. It checks everything first, saves the old
 * versions, and then puts the new files in place. When one file fails, all are put back.
 */
export async function applyChanges(cwd: string, changes: FileChange[]): Promise<ApplyResult> {
  const prepared: PreparedChange[] = [];
  for (const change of changes) {
    insideProject(cwd, change.path, "The target");
    await assertRealPathInside(cwd, change.path);
    const path = join(cwd, change.path);
    const target = await realpath(path).catch(() => path);
    let original: Buffer | null = null;
    if (change.action === "create") {
      if (await lstat(path).catch(() => null)) throw new BeforeCodeError("FILE_EXISTS", `${change.path} already exists. Nothing was changed.`);
    } else {
      original = await readFile(target);
      if (change.action === "update" && !isUtf8(original)) throw notUtf8(change.path);
    }
    prepared.push({ change, target, temporary: `${target}.${randomUUID().slice(0, 8)}.tmp`, original });
  }

  const backup = await saveBackup(cwd, prepared);
  const done: PreparedChange[] = [];
  let current = "";
  try {
    for (const { change, target, temporary, original } of prepared) {
      current = change.path;
      await mkdir(dirname(target), { recursive: true });
      // Reading drops the byte order mark, so an update puts it back.
      const mark = change.action === "update" && original?.subarray(0, 3).toString("hex") === "efbbbf" ? "\uFEFF" : "";
      await writeFile(temporary, mark + change.content, { encoding: "utf8", flag: "wx" });
    }
    for (const item of prepared) {
      current = item.change.path;
      // A new file must not replace one that appeared in the meantime.
      if (item.original === null) await copyFile(item.temporary, item.target, constants.COPYFILE_EXCL);
      else await rename(item.temporary, item.target);
      done.push(item);
    }
  } catch (error) {
    const restored = await putBack(done);
    const reason = errorCode(error) === "EEXIST" ? "the file already exists" : describe(error);
    throw new BeforeCodeError(
      "WRITE_FAILED",
      `Could not write ${current}: ${reason}.`,
      restored ? "All files are as they were before." : `Some files were already changed. The old versions are in ${backup}.`
    );
  } finally {
    await Promise.all(prepared.map(({ temporary }) => rm(temporary, { force: true })));
  }
  return { backup };
}

async function saveBackup(cwd: string, prepared: PreparedChange[]): Promise<string | null> {
  const overwritten = prepared.filter((item) => item.original !== null);
  if (!overwritten.length) return null;
  const folder = `${STATE_FOLDER}/backups/${timestamp()}-${randomUUID().slice(0, 4)}`;
  const ignore = `${STATE_FOLDER}/.gitignore`;
  await assertRealPathInside(cwd, folder);
  await assertRealPathInside(cwd, ignore);
  for (const { change, original } of overwritten) {
    const path = join(cwd, folder, change.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, original!);
  }
  if ((await readOptional(join(cwd, ignore))) === null) await writeFile(join(cwd, ignore), "backups/\n", { flag: "wx" });
  return folder;
}

async function putBack(done: PreparedChange[]): Promise<boolean> {
  let complete = true;
  for (const { target, original } of done) {
    try {
      if (original === null) await rm(target, { force: true });
      else await writeFile(target, original);
    } catch {
      complete = false;
    }
  }
  return complete;
}

function describe(error: unknown): string {
  const code = errorCode(error);
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") return "no permission, or the file is read-only";
  if (code === "EBUSY") return "the file is in use by another program";
  if (code === "ENOSPC") return "the disk is full";
  return error instanceof Error ? error.message : String(error);
}

export const CONFIG_FILE = ".beforecoderc.json";

function timestamp(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, "").replaceAll(":", "-");
}

export function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
}

import { isUtf8 } from "node:buffer";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { BeforeCodeError } from "../errors.js";
import { isPortableName } from "../core/pack.js";

export const STATE_FOLDER = ".beforecode";
const BACKUPS = `${STATE_FOLDER}/backups`;
const STATE_IGNORE = `${STATE_FOLDER}/.gitignore`;

export interface FileChange {
  /** Path inside the project, with forward slashes. */
  path: string;
  content: string;
  action: "create" | "update" | "replace";
  /** The text this change was made from. The write stops when the file says something else by then. */
  expected?: string | undefined;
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

/** Two names can mean one folder: links do that, and capital letters do not count on Windows and macOS. */
export async function isSameFolder(first: string, second: string): Promise<boolean> {
  const [one, other] = await Promise.all([first, second].map((path) => stat(path, { bigint: true }).catch(() => null)));
  return !!one && !!other && one.dev === other.dev && one.ino === other.ino;
}

/** Folders that belong to other tools, or that Git never sees. */
const FOREIGN_FOLDERS = [".git", STATE_FOLDER, "node_modules"];

/** Checks a folder that a person chose: inside the project, and usable on every system. */
export function chosenFolder(cwd: string, path: string, label: string): string {
  const folder = insideProject(cwd, path, label);
  const wrong = folder.split("/").find((name) => !isPortableName(name) || FOREIGN_FOLDERS.includes(name.toLowerCase()));
  if (wrong === undefined) return folder;
  const reason = isPortableName(wrong) ? "it is not a place for documents" : "it does not work on Windows";
  throw new BeforeCodeError("BAD_FOLDER", `${label} cannot use the name "${wrong}": ${reason}.`, 'Choose a plain folder name, such as "docs".');
}

/** Follows links, so a linked folder or file cannot lead a write out of the project. */
async function assertRealPathInside(cwd: string, path: string): Promise<void> {
  const root = await realpath(cwd);
  const target = join(cwd, path);
  for (let existing = target; ; existing = dirname(existing)) {
    try {
      if (isInside(root, await realpath(existing))) {
        if (existing === target || (await stat(existing)).isDirectory()) return;
        throw new BeforeCodeError("NOT_A_FOLDER", `${toPosix(relative(cwd, existing))} is a file, but a folder was expected.`, "Rename or move that file, then try again. Nothing was changed.");
      }
    } catch (error) {
      // Linux and macOS say ENOTDIR for a path below a file, and Windows says ENOENT.
      if (errorCode(error) !== "ENOENT" && errorCode(error) !== "ENOTDIR") throw error;
      // Nothing is here yet, so look at the folder above. A link to nowhere is different:
      // writing to it would create a file wherever it points.
      if (!(await lstat(existing).catch(() => null))?.isSymbolicLink()) continue;
    }
    throw new BeforeCodeError("OUTSIDE_PROJECT", `${path} is a link to a place outside the project, so nothing was written.`);
  }
}

const BYTE_ORDER_MARK = Buffer.from("\uFEFF");

/** @internal Buffer is a type of Node, and a project that imports the library may not have those types. */
interface PreparedChange {
  change: FileChange;
  target: string;
  temporary: string;
  /** The new bytes. */
  content: Buffer;
  /** The bytes before this run, or null for a new file. */
  original: Buffer | null;
}

export function fileChanged(path: string): BeforeCodeError {
  return new BeforeCodeError("FILE_CHANGED", `${path} changed while BeforeCode was running.`, "Nothing was written. Run the command again to use the new text.");
}

function writeFailed(path: string, reason: string): BeforeCodeError {
  return new BeforeCodeError("WRITE_FAILED", `Could not write ${path}: ${reason}.`, "All files are as they were before.");
}

/**
 * Every check that needs no writing. A dry run uses it too, so it promises only what can be done.
 * A file that already holds the new text needs no write, for example when a second run was faster.
 * @internal
 */
export async function prepareChanges(cwd: string, changes: FileChange[]): Promise<PreparedChange[]> {
  // One file can have two names, when one is a link to the other. It is written once, and the last text counts.
  const byTarget = new Map<string, PreparedChange>();
  for (const change of changes) {
    insideProject(cwd, change.path, "The target");
    await assertRealPathInside(cwd, change.path);
    const path = join(cwd, change.path);
    const target = await realpath(path).catch(() => path);
    let content = Buffer.from(change.content);
    let original: Buffer | null = null;
    if (change.action === "create") {
      const exists = await lstat(path).catch(() => null);
      if (exists && (await holds(target, content))) continue;
      if (exists) throw new BeforeCodeError("FILE_EXISTS", `${change.path} already exists. Nothing was changed.`);
    } else {
      original = await readFile(target).catch((error: unknown) => {
        throw errorCode(error) === "ENOENT" ? fileChanged(change.path) : error;
      });
      // Reading drops the byte order mark, so an update puts it back.
      if (change.action === "update" && original.subarray(0, 3).equals(BYTE_ORDER_MARK)) content = Buffer.concat([BYTE_ORDER_MARK, content]);
      if (change.expected !== undefined && !original.equals(content) && decodeText(original) !== change.expected) throw fileChanged(change.path);
      if (change.action === "update" && !isUtf8(original)) throw notUtf8(change.path);
      // Only Windows refuses to replace a read-only file.
      if (process.platform === "win32") {
        await access(target, constants.W_OK).catch((error: unknown) => {
          throw writeFailed(change.path, describe(error));
        });
      }
    }
    byTarget.set(target, { change, target, temporary: `${target}.${randomUUID().slice(0, 8)}.tmp`, content, original });
  }
  const prepared = [...byTarget.values()].filter(({ content, original }) => !original?.equals(content));
  if (prepared.some((item) => item.original !== null)) {
    for (const path of [`${BACKUPS}/new`, STATE_IGNORE]) await assertRealPathInside(cwd, path);
  }
  return prepared;
}

/**
 * The only function that writes to a project. It checks everything first, saves the old
 * versions, and then puts the new files in place. When one file fails, all are put back.
 * `verify` runs last and can still refuse the result by throwing.
 */
export async function applyChanges(cwd: string, changes: FileChange[], verify?: () => Promise<void>): Promise<ApplyResult> {
  const prepared = await prepareChanges(cwd, changes);
  const backup = await saveBackup(cwd, prepared);
  const done: PreparedChange[] = [];
  let current = "";
  try {
    for (const { change, target, temporary, content } of prepared) {
      current = change.path;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(temporary, content, { flag: "wx" });
    }
    for (const item of prepared) {
      current = item.change.path;
      // What another run has written is not ours, so it is never put back.
      if (await (item.original === null ? createFile(item) : replaceFile(item, item.original))) done.push(item);
    }
    await verify?.();
  } catch (error) {
    const restored = await putBack(done);
    const known = error instanceof BeforeCodeError ? error : writeFailed(current, errorCode(error) === "EEXIST" ? "the file already exists" : describe(error));
    if (restored) throw known;
    throw new BeforeCodeError(known.code, known.message, `Some files were already changed.${backup ? ` The old versions are in ${backup}.` : ""}`);
  } finally {
    await Promise.all(prepared.map(({ temporary }) => rm(temporary, { force: true })));
  }
  return { backup };
}

async function holds(path: string, content: Buffer): Promise<boolean> {
  return (await readFile(path).catch(() => null))?.equals(content) ?? false;
}

/** Never replaces a file that appeared in the meantime. False means that it already says the same. */
async function createFile({ target, temporary, content }: PreparedChange): Promise<boolean> {
  try {
    await copyFile(temporary, target, constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST" && (await holds(target, content))) return false;
    throw error;
  }
}

/**
 * Puts the new version in place, unless somebody saved the file since it was read. False means
 * that the file already says the same. Windows refuses this while a virus scanner or an editor
 * has the file open. That is often over in a moment, so it tries again for about a second.
 */
async function replaceFile({ change, target, temporary, content }: PreparedChange, original: Buffer): Promise<boolean> {
  for (let pause = 20; ; pause *= 2) {
    try {
      const current = await readFile(target);
      if (current.equals(content)) return false;
      if (!current.equals(original)) throw fileChanged(change.path);
      await rename(temporary, target);
      return true;
    } catch (error) {
      if (errorCode(error) === "ENOENT") throw fileChanged(change.path);
      if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(errorCode(error) ?? "")) throw error;
      if (pause > 1000) throw writeFailed(change.path, "the file is in use by another program");
    }
    await wait(pause);
  }
}

async function saveBackup(cwd: string, prepared: PreparedChange[]): Promise<string | null> {
  const overwritten = prepared.filter((item) => item.original !== null);
  if (!overwritten.length) return null;
  const folder = `${BACKUPS}/${timestamp()}-${randomUUID().slice(0, 4)}`;
  for (const { change, original } of overwritten) {
    const path = join(cwd, folder, change.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, original!);
  }
  await writeFile(join(cwd, STATE_IGNORE), "backups/\n", { flag: "wx" }).catch((error: unknown) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  return folder;
}

async function putBack(done: PreparedChange[]): Promise<boolean> {
  let complete = true;
  for (const { target, content, original } of done) {
    try {
      // Text that was saved after our own write is newer than both versions, so it stays.
      if (!(await readFile(target)).equals(content)) complete = false;
      else if (original === null) await rm(target, { force: true });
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

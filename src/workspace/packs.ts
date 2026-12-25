import { stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { BeforeCodeError } from "../errors.js";
import { Registry, parseManifest, type Pack } from "../core/pack.js";
import { DEFAULT_PACK } from "./package-info.js";
import { applyChanges, chosenFolder, readOptional, type FileChange } from "./files.js";

/** Reads a pack folder. A pack is only JSON and Markdown: no code from it is ever run. */
export async function loadPack(folder: string, label = folder): Promise<Pack> {
  const raw = await readOptional(join(folder, "pack.json"));
  if (raw === null) throw new BeforeCodeError("PACK_NOT_FOUND", `No pack.json found in ${label}.`);
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new BeforeCodeError("PACK_INVALID", `${label}/pack.json is not valid JSON.`);
  }
  const manifest = parseManifest(data, `${label}/pack.json`);
  const withContent = async <T extends { file: string }>(item: T): Promise<T & { content: string }> => {
    const content = await readOptional(join(folder, item.file));
    if (content === null) throw new BeforeCodeError("PACK_INVALID", `${label}/pack.json names ${item.file}, but that file does not exist.`);
    return { ...item, content };
  };
  const templates = await Promise.all(manifest.templates.map(withContent));
  const types = await Promise.all(manifest.types.map(async (type) => ({ ...type, sections: await Promise.all(type.sections.map(withContent)) })));
  return { ...manifest, templates, types };
}

/** "./packs/health" is a folder. "beforecode-pack-health" is an installed npm package. */
export async function resolvePack(cwd: string, reference: string): Promise<string> {
  // A project from the internet must not make Windows open a connection to a network share.
  if (/^[\\/]{2}/.test(reference)) {
    throw new BeforeCodeError("PACK_NOT_FOUND", `Packs cannot be loaded from a network path: ${reference}`, "Copy the pack into the project and use a path that starts with ./");
  }
  if (/^\.{1,2}(?:[\\/]|$)/.test(reference) || isAbsolute(reference)) return resolve(cwd, reference);
  if (!/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(reference)) {
    throw new BeforeCodeError("PACK_NOT_FOUND", `"${reference}" is not a pack folder or package name.`, "Start folder paths with ./");
  }
  for (let folder = resolve(cwd); ; folder = dirname(folder)) {
    const candidate = join(folder, "node_modules", reference);
    if (await stat(join(candidate, "pack.json")).catch(() => null)) return candidate;
    if (dirname(folder) === folder) break;
  }
  throw new BeforeCodeError("PACK_NOT_FOUND", `Pack "${reference}" is not installed.`, `Run npm install --save-dev ${reference}, or use ./${reference} for a folder.`);
}

let defaultPack: Promise<Pack> | undefined;

/** The built-in pack never changes while the program runs, so it is read once. */
export function loadDefaultPack(): Promise<Pack> {
  return (defaultPack ??= loadPack(DEFAULT_PACK, "templates"));
}

export async function loadRegistry(cwd: string, references: string[]): Promise<Registry> {
  const packs = [await loadDefaultPack()];
  for (const reference of references) packs.push(await loadPack(await resolvePack(cwd, reference), reference));
  return new Registry(packs);
}

/** Creates a small working pack that a person can edit. */
export async function createPack(cwd: string, folder: string): Promise<{ files: string[]; type: string }> {
  const base = chosenFolder(cwd, folder, "The pack folder");
  const name = base.split("/").pop()!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "my-pack";
  const manifest = {
    schema: 1,
    name,
    description: "Describe who this pack is for",
    templates: {
      "launch-notes": { file: "launch-notes.md", title: "Launch Notes", category: "delivery", required: ["Audience", "Message"] }
    },
    types: {
      [name]: { label: "My project type", bestFor: "Describe when to use it", documents: ["project-brief", "prd", "launch-notes", "build-plan", "qa-test-plan"], keywords: [] }
    }
  };
  const template = "# {{projectName}} Launch Notes\n\n## Audience\n\n{{block:users}}\n\n## Message\n\n<!-- What should people remember after reading the announcement? -->\n\nTBD\n";
  const changes: FileChange[] = [
    { path: `${base}/pack.json`, content: `${JSON.stringify(manifest, null, 2)}\n`, action: "create" },
    { path: `${base}/launch-notes.md`, content: template, action: "create" }
  ];
  if ((await readOptional(join(cwd, base, "pack.json"))) !== null) {
    throw new BeforeCodeError("FILE_EXISTS", `${folder} already contains a pack.`);
  }
  await applyChanges(cwd, changes);
  return { files: changes.map((change) => change.path), type: name };
}

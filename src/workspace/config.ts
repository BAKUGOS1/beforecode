import { stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { BeforeCodeError } from "../errors.js";
import { CONFIG_FILE, chosenFolder, readOptional, type FileChange } from "./files.js";

export const CONFIG_SCHEMA = 1;

export interface Config {
  projectName: string | null;
  projectType: string | null;
  docsPath: string;
  packs: string[];
  /** Keys this version does not know. They are written back unchanged. */
  extra: Record<string, unknown>;
}

export interface LoadedConfig {
  config: Config;
  /** The file as it is on disk, or null when there is none. */
  raw: string | null;
}

/** Keys that v0.2 wrote and that went stale as soon as a document was added or renamed. */
const RETIRED = ["documents", "context", "version", "workflow"];

/** The nearest folder with settings, from here upwards. The search never leaves a Git repository. */
export async function findProjectRoot(cwd: string): Promise<string | null> {
  const has = async (folder: string, name: string) => (await stat(join(folder, name)).catch(() => null)) !== null;
  for (let folder = resolve(cwd); ; folder = dirname(folder)) {
    if (await has(folder, CONFIG_FILE)) return folder;
    if ((await has(folder, ".git")) || dirname(folder) === folder) return null;
  }
}

export async function loadConfig(cwd: string): Promise<LoadedConfig> {
  const raw = await readOptional(join(cwd, CONFIG_FILE));
  if (raw === null) {
    return { raw, config: { projectName: null, projectType: null, docsPath: "docs", packs: [], extra: {} } };
  }

  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw invalid("it is not valid JSON");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw invalid("it must contain a JSON object");

  const { schema, projectName, projectType, docsPath, packs, ...extra } = data as Record<string, unknown>;
  if (typeof schema === "number" && schema > CONFIG_SCHEMA) {
    throw new BeforeCodeError("CONFIG_TOO_NEW", `${CONFIG_FILE} was written by a newer version of BeforeCode.`, "Update BeforeCode and try again.");
  }
  const text = (value: unknown, key: string): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") throw invalid(`"${key}" must be text`);
    if (value.includes("\0")) throw invalid(`"${key}" contains a character that cannot be used`);
    return value;
  };
  if (packs !== undefined && !(Array.isArray(packs) && packs.every((item) => typeof item === "string" && item.trim()))) {
    throw invalid(`"packs" must be a list of paths or package names`);
  }
  if (packs?.some((item) => item.includes("\0"))) throw invalid(`"packs" contains a character that cannot be used`);
  for (const key of RETIRED) delete extra[key];

  return {
    raw,
    config: {
      projectName: text(projectName, "projectName"),
      projectType: text(projectType, "projectType"),
      docsPath: chosenFolder(cwd, text(docsPath, "docsPath") ?? "docs", `"docsPath" in ${CONFIG_FILE}`),
      packs: (packs as string[] | undefined) ?? [],
      extra
    }
  };
}

/** Returns the change needed to save the config, or nothing when the file is already right. */
export function configChange(config: Config, raw: string | null): FileChange[] {
  const content = `${JSON.stringify(
    {
      schema: CONFIG_SCHEMA,
      projectName: config.projectName,
      projectType: config.projectType,
      docsPath: config.docsPath,
      ...(config.packs.length ? { packs: config.packs } : {}),
      createdBy: "beforecode",
      ...config.extra
    },
    null,
    2
  )}\n`;
  if (raw?.replaceAll("\r\n", "\n") === content) return [];
  return [{ path: CONFIG_FILE, content, action: raw === null ? "create" : "update", expected: raw ?? undefined }];
}

function invalid(reason: string): BeforeCodeError {
  return new BeforeCodeError("CONFIG_INVALID", `${CONFIG_FILE} could not be read: ${reason}.`, "Fix the file, or delete it and run beforecode init again.");
}

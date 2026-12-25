import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function findRoot(): string {
  let folder = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(folder, "templates", "pack.json"))) {
    const parent = dirname(folder);
    if (parent === folder) throw new Error("BeforeCode is not installed correctly: its templates folder is missing.");
    folder = parent;
  }
  return folder;
}

/** The installed package folder, found the same way from dist/ and from the test build. */
export const PACKAGE_ROOT = findRoot();
export const DEFAULT_PACK = join(PACKAGE_ROOT, "templates");

const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as { version: string };
export const VERSION = manifest.version;

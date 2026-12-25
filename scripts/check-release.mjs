/** Stops a release unless the Git tag, the package and the changelog name the same version. */
import { readFileSync } from "node:fs";

const ref = process.argv[2] ?? "";
const read = (path) => readFileSync(path, "utf8");
const versions = {
  "Git tag": /^refs\/tags\/v(.+)$/.exec(ref)?.[1] ?? `none (${ref || "no ref"} is not a tag such as v1.2.3)`,
  "package.json": JSON.parse(read("package.json")).version,
  "package-lock.json": JSON.parse(read("package-lock.json")).version,
  "CITATION.cff": /^version: *"?([^"\s]+)/m.exec(read("CITATION.cff"))?.[1],
  // The newest version is the first one in the file.
  "CHANGELOG.md": /^## \[?v?(\d[^\]\s]*)/m.exec(read("CHANGELOG.md"))?.[1]
};

if (new Set(Object.values(versions)).size > 1) {
  console.error("These must all name the same version:");
  for (const [place, version] of Object.entries(versions)) console.error(`- ${place}: ${version ?? "not found"}`);
  process.exit(1);
}
console.log(`Ready to release ${versions["package.json"]}.`);

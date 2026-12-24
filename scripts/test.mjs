import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

// Node 20 has no glob support in "node --test", and folder arguments changed in Node 21.
const folder = join(".test-build", "tests");
const files = readdirSync(folder).filter((name) => name.endsWith(".test.js")).map((name) => join(folder, name));
const { status } = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(status ?? 1);

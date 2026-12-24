# BeforeCode CLI TRD

## Overview

BeforeCode is a TypeScript engine with a small command line on top. It has no runtime dependencies. TypeScript is needed only to build it.

## Layers

| Folder | Job | May use |
|---|---|---|
| `src/core/` | Rules: Markdown, context, templates, scoring, sync, handoff | Nothing from Node, so it also runs in a browser |
| `src/workspace/` | Files, settings, packs, backups | `core` |
| `src/cli/` | Options, questions, printed text | `core`, `workspace` |
| `templates/` | The built-in pack: `pack.json` and Markdown | No code |

A test fails when `src/core/` imports from Node or from another layer.

## Rules that keep it honest

- Readiness is decided in one place, `auditProject()` in `src/core/audit.ts`.
- Files are written in one place, `applyChanges()` in `src/workspace/files.ts`. It checks the path, saves a backup, then swaps the file in.
- A command returns text and data. Only `src/cli/main.ts` prints them, so `--json` works everywhere.

## How to extend it

- **New project type or document:** edit `templates/pack.json`, or make a [template pack](template-packs.md).
- **New command:** add one file in `src/cli/commands/` and list it in `index.ts`. The help follows on its own.
- **Another interface:** import the engine.

```js
import { Project } from "beforecode";

const project = await Project.open({ cwd: process.cwd() });
console.log(project.audit().score);
```

## Settings file

`.beforecoderc.json` has a `schema` number. Files from version 0.2 are read as they are and upgraded on the next write. Unknown keys are kept.

## Tests

```bash
npm ci
npm test
npm run verify:package
```

`verify:package` packs BeforeCode, installs it in an empty project and uses it like a new user. GitHub Actions runs both on Linux, Windows and macOS with Node 20 and 24.

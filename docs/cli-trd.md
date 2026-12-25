# BeforeCode CLI TRD

## Overview

BeforeCode is a TypeScript engine with a small command line on top. It has no runtime dependencies. TypeScript is needed only to build it.

## Layers

| Folder | Job | May use |
|---|---|---|
| `src/core/` | Rules: Markdown, context, questions, templates, scoring, tracing, sync, next task, handoff | Nothing from Node, so it also runs in a browser |
| `src/workspace/` | Files, settings, packs, backups | `core` |
| `src/cli/` | Options, questions, printed text | `core`, `workspace` |
| `templates/` | The built-in pack: `pack.json` and Markdown | No code |

A test fails when `src/core/` imports from Node or from another layer.

The main modules in `src/core/`:

| Module | Job |
|---|---|
| `headings.ts` | What the headings and labels of a person mean |
| `placeholder.ts` | What counts as "not decided yet" |
| `context.ts`, `questions.ts` | Read and write the two source files. `moveAnswers()` carries answers into the context |
| `blocks.ts`, `template.ts` | The managed blocks between markers, and the sync of one document |
| `requirements.ts` | The one reader of the requirements table |
| `trace.ts` | Which tests and tasks name a requirement, and which ids do not exist |
| `scope.ts` | Which rows and features belong to v1 |
| `problems.ts` | What blocks a plan (problems) and what does not (gaps) |
| `audit.ts` | The score and the decision "ready" |
| `next.ts`, `done.ts` | Choose the next step, and change one Status cell |
| `handoff.ts`, `skill.ts` | The text of `AGENTS.md`, `ai-handoff.md` and the skill |
| `pack.ts` | Template packs, and the `Registry` that knows types and templates |

## Rules that keep it honest

- Readiness is decided in one place, `auditProject()` in `src/core/audit.ts`. `next` only chooses from what it found and adds no rule of its own.
- Whether a file is out of date is asked in one place, `Project.previewSync()`. It runs the real sync as a dry run, so `check`, `score`, `doctor` and `next` agree with `sync`.
- What counts as "not decided" is only in `placeholder.ts`: `isDecided()` for any text, and the wider `isOpenReply()` for the answer to a question.
- A link between a requirement, a test and a task is an id that a person wrote. Similar words are never a link.
- The output says "marked done" and "names", never "works" or "proven".
- Files are written in one place, `applyChanges()` in `src/workspace/files.ts`. It checks the path, saves a backup, then swaps the file in. All checks are in `prepareChanges()`, which a dry run uses too. A file that changed after it was read stops the run.
- Only `Registry.templateFor()` knows which sections a project type adds. All other code asks the registry.
- A command returns text and data. Only `src/cli/main.ts` prints them, so `--json` works everywhere.

## How to extend it

- **New project type or document:** edit `templates/pack.json`, or make a [template pack](template-packs.md). A type can add sections and questions there without code.
- **New command:** add one file in `src/cli/commands/` and list it in `index.ts`. The help follows on its own. A command works in the nearest folder with a plan. With `plan: "new"` it makes a plan in the current folder, and with `plan: "none"` it needs no plan.
- **New word for an idea file:** add it to `headings.ts`.
- **Another interface:** import the engine, as in [Use it as a library](cli-usage.md#use-it-as-a-library). A type from Node must not reach `dist/index.d.ts`, and `verify:package` checks that.

## Settings file

`.beforecoderc.json` has a `schema` number. Files from version 0.1 and 0.2 are read as they are and upgraded on the next write. Unknown keys are kept.

## Tests

```bash
npm ci
npm test
npm run verify:package
```

`npm test` also checks the links, commands and tables in the documentation, and that the [CRM example](../examples/saas-crm-pro/README.md) passes `beforecode check --strict`.

`verify:package` packs BeforeCode, installs it in an empty project and uses it like a new user. GitHub Actions runs both on Linux, Windows and macOS with Node 20 and 24.

After a change of a template or of the handoff text, bring the example up to date:

```bash
npm run build
cd examples/saas-crm-pro
node ../../bin/beforecode.js sync
node ../../bin/beforecode.js check --strict
```

Then delete `examples/saas-crm-pro/.beforecode`, which holds the backups, and commit the changed documents.

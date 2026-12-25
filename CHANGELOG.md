# Changelog

## 0.4.1

The commands and the plans they make are the same as in 0.4.0. This version brings the new README to npm.

### Changed

- The README starts with what BeforeCode is, when to use it and when something else fits better. It answers common questions and shows the total number of npm downloads.
- The npm description and keywords say what the tool does.

## 0.4.0

A plan now leads to the code: requirements, tests and tasks are linked, contradictions are found, and an agent gets one task at a time.

### Added

- `beforecode next` shows the one next thing: a gap in the plan, or a task with its requirement, acceptance criteria, tests and commands. `beforecode done BP-001` marks a task done.
- `beforecode trace` shows which tests and tasks name each requirement.
- `beforecode check --strict` fails when the plan is not ready, out of date or has a gap, and says why.
- `beforecode handoff --skill` writes a skill for Claude Code and Codex.
- Each project type has its own documents, and most have their own sections, such as refunds for a store or offline use for a mobile app. AI agents get the new documents Agent Design and Evaluation Plan.
- Goals and Commands in the project context. The interview asks for goals, and `--goals` sets them.
- An answer in the open questions reaches every document that shows it. Sections such as "Success metrics" in an idea file become answers.
- `beforecode add decision-record "Use Postgres"` makes numbered decision records.
- Commands work from any subfolder. `--here` makes a separate plan inside another project.
- Template packs can add sections and questions to a type, repeat a document, use weak keywords, and show goals, commands and answers.
- Template packs can ask a question of BeforeCode in other words. The open-source type uses it, so a command line tool is not asked about screens and a login system.
- A portfolio has a requirements table in its project brief, so its tests and tasks can be traced.
- `Project.next()` and `Project.previewSync()` in the library give the same answers as the commands. The types compile without `@types/node`.
- The SaaS CRM Pro example is now a finished plan made with BeforeCode. It passes the strict check.

### Changed

- A plan is not ready while a required section is empty, a planned requirement is no longer in v1, a test or task names an id that does not exist, or tasks wait for each other.
- `AGENTS.md` starts with the plan status and the commands. It lists each requirement with its id, priority and acceptance criteria.
- `doctor` starts with the same step as `next`, and its headline counts a missing fact once.
- The TRD has one section "Tech Stack" for the preferences and the choices, and no "Deployment Notes" where a deployment plan exists. Business Requirements show the goals and the success metric.
- `init` also adds the sections and questions that an existing plan lacks. Before, it added only documents.
- `sync` moves decided answers from the open questions into the project context.
- Features below "Later" or "Won't have" are not part of v1, in the idea file and in the project context.
- `start --from` says what it understood, what it kept in the idea and what is missing.
- `--docs` on `start` and `init` no longer moves an existing plan silently.
- An unknown name of a type or template on the command line exits with code 2.
- The npm package no longer has the folders `checklists` and `prompts`.

### Fixed

- Many more headings and labels in idea files are understood, also common Hindi and Hinglish names.
- "Not sure", "we don't know yet", "pata nahi" and "to be decided" count as not decided, also at the end of a line. In a list, the doubt stays with its item.
- `start` keeps the project type of an existing plan. Before, it could guess another one.
- The project type is guessed more carefully. One word such as "store" or "lead" is not enough.
- A small new wording of a feature keeps its row, priority and acceptance criteria. The id of a deleted requirement is not used again while a document still names it.
- `sync` changes no byte outside the markers, also no line ending.
- An edit that you make while a command runs is not overwritten. The command stops instead.
- Interview answers that cannot be saved are printed, so they are not lost.

### When you upgrade

Your documents from 0.1, 0.2 and 0.3 keep working. A plan that was ready can now be not ready, because the check looks at more.

1. Run `npx beforecode init`. It adds the new documents, sections and questions of your project type and keeps your text. All types except `small` get something new.
2. Fill them in, or write `N/A` where one does not apply.
3. Run `npx beforecode sync`, which also brings `AGENTS.md` up to date, and then `npx beforecode doctor`. A plan from 0.1 has no context file yet. `npx beforecode start` adds it and keeps your documents and the project type.
4. Run `npx beforecode handoff`. It replaces the `AGENTS.md` and `ai-handoff.md` of 0.1 and 0.2 when nobody has edited them. If you have, use `--force`, because `--merge` would leave the old text above the new plan.

- `crm` and `mobile` now need a TRD, and `ecommerce` an Implementation Plan. `ai-agent` now needs Agent Design and Evaluation Plan.
- `crm` no longer needs an SRS, and `ai-agent` no longer needs a database schema and API documentation. If you have these files, they stay.
- To add Goals or Commands to an old context file, write the heading `## Goals` or `## Commands` yourself. The [usage guide](docs/cli-usage.md#plans-from-older-versions) says how to show goals and answers in older documents.
- In scripts, `--json` has new keys, and a wrong name on the command line now has the error code `USAGE`.

## 0.3.0

Every command now runs on one TypeScript engine.

### Fixed

- **Readiness was wrong.** `score` and `check` looked only at file names, so empty documents were "100% ready". All commands now read the content of each section and give the same number.
- Following the advice of `doctor` no longer creates duplicate documents.
- The project type is guessed from whole words. "Ideal" is no longer a "deal", and "email" is no longer "AI".
- `start` no longer drops new input silently when a context already exists.
- `--from` accepts absolute paths, and options can come before the template name.

### Added

- `beforecode sync` carries changes of the context file into the other documents and leaves your own text alone.
- Backups in `.beforecode/backups/` before any document is changed or replaced.
- `--min-score` for CI and `--json` for every command.
- Template packs: `--pack`, `beforecode pack new` and `beforecode pack check`.
- `AGENTS.md` and `ai-handoff.md` contain the real facts, your answers, open questions and unfinished sections. `handoff --merge` adds them to an existing `AGENTS.md`.
- Suggestions for mistyped commands, options and names, and help for each command.
- The engine can be imported as a library.

### Changed

- Node.js 20 or later is required.
- Scores will drop after the upgrade, because they now measure content.
- Wrong usage exits with code 2.
- `--docs` must be a folder inside the project.
- Templates use `TBD` and hidden hints instead of sample text.
- Documents from 0.2 keep working. They have no markers, so `sync` cannot update them.

## 0.2.0

- Added `beforecode doctor` project health audit command.
- Doctor checks missing required docs, shallow or placeholder-heavy docs, `.beforecoderc.json`, and AI handoff readiness.
- Updated README and CLI usage docs for the doctor workflow.
- Added doctor command tests and package smoke verification.

## 0.1.0

- Initial release.
- CLI commands: `init`, `add`, `check`, `score`, `handoff`, `list`.
- 8 project types: small, portfolio, saas, crm, ecommerce, mobile, ai-agent, opensource.
- 17 document templates generated from `templates/` folder.
- 6 readiness checklists in `checklists/`.
- AI prompts for ChatGPT and Codex in `prompts/`.
- `.beforecoderc.json` config file for project persistence.
- `--dry-run` and `--force` safety flags.
- Category-based readiness scoring for product, experience, engineering, quality, and delivery.
- `AGENTS.md` and `ai-handoff.md` generation for AI coding agents.
- Zero runtime dependencies.
- GitHub Actions workflows for CI, docs quality, and npm publish.

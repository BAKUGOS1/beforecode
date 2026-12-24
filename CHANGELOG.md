# Changelog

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

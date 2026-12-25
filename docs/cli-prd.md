# BeforeCode CLI PRD

## Overview

BeforeCode CLI turns the Markdown toolkit into a project-integrated generator.

Users can run one command inside any software project and generate the right documentation set for the project type. After that, the CLI shows what is undecided, keeps the documents in step, and gives a coding agent one task at a time.

## Goal

Make BeforeCode usable without manual copying from GitHub.

## Target Users

- Developers starting a new project
- Existing project maintainers adding documentation
- AI coding users preparing source-of-truth docs
- Students creating structured project documentation

## MVP Commands

| Command | Purpose |
|---|---|
| `beforecode start` | Capture the context and generate the documents |
| `beforecode sync` | Carry changes of the context and the answers into the documents |
| `beforecode doctor` | Show what is left to do |
| `beforecode check` | Check required docs for a project type |
| `beforecode score` | Show readiness by area |
| `beforecode trace` | Show which tests and tasks name each requirement |
| `beforecode next` | Show the one next thing to decide or build |
| `beforecode done <task-id>` | Mark a task done |
| `beforecode handoff` | Generate AI handoff files and, on request, a skill |
| `beforecode init --type saas` | Generate a documentation set without an interview, or complete an existing one |
| `beforecode add prd` | Add one template to the project |
| `beforecode list` | Show project types, templates and packs |
| `beforecode pack` | Create or check a template pack |

## Supported Project Types

See [Project types](project-types.md).

## Success Criteria

- CLI can run with Node 20 or later
- CLI can generate docs into a local `docs/` folder
- CLI does not overwrite files unless `--force` is used
- CLI supports `--dry-run`
- CLI creates `.beforecoderc.json`
- CLI scores sections by content, not by file name
- CLI can check missing docs
- CLI does not call a plan ready while its parts contradict each other
- CLI never says that code works, only what is written or marked
- CLI can generate a basic AI handoff package
- CLI can run tests with Node built-in test runner
- CLI works with `npx beforecode` after package publishing

## Non-goals for MVP

- No web UI
- No remote API
- No AI generation inside CLI
- No code from template packs is run

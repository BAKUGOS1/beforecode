# BeforeCode CLI PRD

## Overview

BeforeCode CLI turns the Markdown toolkit into a project-integrated generator.

Users can run one command inside any software project and generate the right documentation set for the project type.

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
| `beforecode sync` | Carry context changes into the documents |
| `beforecode doctor` | Show what is left to do |
| `beforecode check` | Check required docs for a project type |
| `beforecode score` | Show readiness by area |
| `beforecode handoff` | Generate AI handoff files |
| `beforecode init --type saas` | Generate a documentation set without an interview |
| `beforecode add prd` | Add one template to the project |
| `beforecode list` | Show project types, templates and packs |
| `beforecode pack` | Create or check a template pack |

## Supported Project Types

- small
- portfolio
- saas
- crm
- ecommerce
- mobile
- ai-agent
- opensource

## Success Criteria

- CLI can run with Node 20 or later
- CLI can generate docs into a local `docs/` folder
- CLI does not overwrite files unless `--force` is used
- CLI supports `--dry-run`
- CLI creates `.beforecoderc.json`
- CLI scores sections by content, not by file name
- CLI can check missing docs
- CLI can generate a basic AI handoff package
- CLI can run tests with Node built-in test runner
- CLI works with `npx beforecode` after package publishing

## Non-goals for MVP

- No web UI
- No remote API
- No AI generation inside CLI
- No code from template packs is run

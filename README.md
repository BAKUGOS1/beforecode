<div align="center">

<img src="assets/beforecode-social-preview.svg" alt="BeforeCode — plan your software project before writing code" width="100%" />

<br />

[![npm version](https://img.shields.io/npm/v/beforecode?color=cb3837&label=npm)](https://www.npmjs.com/package/beforecode)
[![npm downloads](https://img.shields.io/npm/dm/beforecode?color=2563eb&label=downloads)](https://www.npmjs.com/package/beforecode)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933)](package.json)

[![License: MIT](https://img.shields.io/badge/License-MIT-111827)](LICENSE)
[![CLI test](https://github.com/BAKUGOS1/beforecode/actions/workflows/cli-test.yml/badge.svg)](https://github.com/BAKUGOS1/beforecode/actions/workflows/cli-test.yml)
[![GitHub stars](https://img.shields.io/github/stars/BAKUGOS1/beforecode?style=social)](https://github.com/BAKUGOS1/beforecode/stargazers)

**Context-first project planning toolkit for humans and AI coding agents.**

[Install](#install) · [Context-first flow](#context-first-flow) · [Commands](#commands) · [Readiness](#honest-readiness) · [Project types](#project-types) · [Examples](#examples-and-references)

</div>

---

## Why BeforeCode?

BeforeCode creates a planning workspace that captures the real idea first, asks for missing context, and then generates build-ready Markdown documentation.

| Without BeforeCode | With BeforeCode |
|---|---|
| Generic docs | Docs filled from your own context |
| Missing decisions hidden | Missing decisions become open questions |
| PRD, TRD, QA drift apart | One context file, carried over with `sync` |
| "The docs exist" means ready | Ready means every section is filled in |

## Install

Recommended project setup:

```bash
npm install --save-dev beforecode
npx beforecode start
```

Use without installing:

```bash
npx beforecode start
```

Use a prepared idea file:

```bash
npx beforecode start --from idea.md
```

Advanced quick-template mode:

```bash
npx beforecode init --type saas --name "My App"
```

## Context-first flow

<img src="assets/context-first-workflow.svg" alt="BeforeCode context-first workflow" width="100%" />

`beforecode start` captures your idea, target users, problem, MVP scope, out-of-scope items, technical preferences, and build mode before creating docs.

```mermaid
flowchart TD
    Context[00 Project Context] --> Questions[01 Open Questions]
    Context --> Brief[Project Brief]
    Questions --> PRD[PRD / SRS]
    Brief --> PRD
    PRD --> UX[UX Flows]
    PRD --> Access[Permission Matrix]
    PRD --> TRD[Technical Requirements]
    UX --> TRD
    Access --> TRD
    TRD --> DB[Database Schema]
    TRD --> API[API Documentation]
    DB --> API
    PRD --> QA[QA Test Plan]
    API --> QA
    QA --> Plan[Implementation Plan]
```

## Quick start

```bash
npx beforecode start      # capture the idea and create the documents
npx beforecode doctor     # see exactly what is left
npx beforecode sync       # after editing the context file
npx beforecode handoff    # before an AI agent starts coding
```

Generated structure:

```text
your-project/
├── .beforecoderc.json
└── docs/
    ├── 00-project-context.md
    ├── 01-open-questions.md
    ├── 03-project-brief.md
    ├── 04-research-report.md
    ├── 05-prd.md
    ├── 06-ux-flows.md
    ├── 07-trd.md
    └── ...
```

## Honest readiness

`check`, `score` and `doctor` share one engine, so they always give the same number. A section counts only when someone wrote real content in it. Template text, `TBD` and empty tables count as nothing.

```text
$ npx beforecode doctor
Small app: 17% ready
Not ready yet: Problem not decided in the project context, ...

04-prd.md  27%
  - Problem: empty (comes from the project context)
  - Goals: empty
  - Functional Requirements: unfinished
```

The score shows how complete the plan is. It cannot judge whether the plan is good.

Stop a build when the plan is not finished:

```bash
npx beforecode check --min-score 80
```

## One source of truth

Edit `docs/00-project-context.md`, then run `npx beforecode sync`. The new values reach the other documents. Text you wrote or changed yourself stays as it is, and the old version of every changed file is saved in `.beforecode/backups/`.

## Commands

| Command | Description |
|---|---|
| `beforecode start` | Capture the project context, then create the documents |
| `beforecode start --from idea.md` | The same, from an idea file |
| `beforecode sync` | Carry changes of the context into the other documents |
| `beforecode next` | Show the one next thing: a gap in the plan, or the task to build |
| `beforecode done <task-id>` | Mark a task done after you have checked it |
| `beforecode doctor` | Show exactly what is left to do |
| `beforecode check` | List the required documents and how complete each one is |
| `beforecode trace` | Show which tests and tasks name each requirement |
| `beforecode score` | Show readiness by area |
| `beforecode handoff` | Write `AGENTS.md` and `ai-handoff.md` with the facts of the project |
| `beforecode init --type <type>` | Create the documents without an interview, or only the missing ones |
| `beforecode add <template>` | Add one document |
| `beforecode list` | Show project types, templates and packs |
| `beforecode pack new <folder>` | Create your own template pack |

Every command accepts `--json`. Run `beforecode help <command>` for all options.

## Project types

| Type | Best for |
|---|---|
| `small` | Prototype or small app |
| `portfolio` | Portfolio or personal website |
| `saas` | Multi-user SaaS product |
| `crm` | CRM, ERP, or operations system |
| `ecommerce` | Store or marketplace |
| `mobile` | Mobile application |
| `ai-agent` | Tool-using or autonomous AI agent |
| `opensource` | Public library, CLI, or developer tool |

Need another type? [Make a template pack](docs/template-packs.md) with JSON and Markdown, no code.

## Safety defaults

- Existing files are not replaced unless `--force` is passed, and the old version is backed up first.
- `--dry-run` shows every change without writing.
- Nothing is written outside the project folder.
- Missing context is written as `TBD` instead of being invented.
- `.beforecoderc.json` saves project settings for future commands.

## Examples and references

- [Examples gallery](examples/README.md)
- [SaaS CRM Pro, a finished plan](examples/saas-crm-pro/README.md)
- [AI Video Editor reference pack](examples/ai-video-editor/README.md)
- [Browser QA Agent reference pack](examples/browser-qa-agent/README.md)
- [Example quality standard](examples/example-quality-standard.md)
- [CLI usage guide](docs/cli-usage.md)
- [Template packs](docs/template-packs.md)
- [Release runbook](docs/releasing.md)
- [Reference material](docs/references.md)

## Requirements

- Node.js 20 or later
- No other packages are installed

## License

[MIT](LICENSE)

<div align="center">

**BeforeCode helps teams start with clarity before opening the editor.**

</div>

<!-- mohitstack-portfolio -->
Built by [Mohit Kumar](https://mohit.phere.tech). [Project case study](https://mohit.phere.tech/work/beforecode).
<!-- /mohitstack-portfolio -->

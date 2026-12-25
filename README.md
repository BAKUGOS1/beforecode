<div align="center">

<img src="assets/beforecode-social-preview.svg" alt="BeforeCode: plan your software project before writing code" width="100%" />

<br />

[![npm version](https://img.shields.io/npm/v/beforecode?color=cb3837&label=npm)](https://www.npmjs.com/package/beforecode)
[![npm downloads](https://img.shields.io/npm/dm/beforecode?color=2563eb&label=downloads)](https://www.npmjs.com/package/beforecode)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933)](package.json)

[![License: MIT](https://img.shields.io/badge/License-MIT-111827)](LICENSE)
[![CLI test](https://github.com/BAKUGOS1/beforecode/actions/workflows/cli-test.yml/badge.svg)](https://github.com/BAKUGOS1/beforecode/actions/workflows/cli-test.yml)
[![GitHub stars](https://img.shields.io/github/stars/BAKUGOS1/beforecode?style=social)](https://github.com/BAKUGOS1/beforecode/stargazers)

**Context-first project planning toolkit for humans and AI coding agents.**

[What you get](#what-you-get) · [Install](#install) · [Commands](#commands) · [Readiness](#honest-readiness) · [Project types](#project-types) · [Examples](#examples-and-references)

</div>

---

BeforeCode turns a short idea into a project plan in Markdown: requirements, tests, tasks and open questions. It shows what nobody has decided yet, and it writes an `AGENTS.md` that a coding agent can follow. It runs on your computer, calls no AI model and no other service, and installs no other packages.

## What you get

You write one page, `idea.md`:

```md
# Table Book

A booking page for one small restaurant.

## Problem

Guests call during dinner. Nobody picks up, and tables stay empty.

## Users

- Guests
- The owner

## Features

- Book a table for a date and a time
- Cancel with a link in the email
- Show all bookings of a day

## Not in v1

- Online payment
```

`npx beforecode start --from idea.md` makes the documents. Then `doctor` says what is left. This is its real output, shortened at the `...`:

```text
$ npx beforecode doctor
Small app: 30% ready
Not ready yet: 16 unfinished sections, 9 open questions.

docs/04-prd.md  50%
  - Goals: empty (comes from the project context)
  - Functional Requirements: unfinished
...
Open questions:
  - What is the main success metric for v1?
  - What is the first successful action a new user should complete?
...
Gaps, which do not block the start:
  - No acceptance criteria for FR-001, FR-002, FR-003. Write in docs/04-prd.md how to check that it works.
...
Next steps:
1. Fill in "Goals" in docs/00-project-context.md, or write N/A there. Then run beforecode sync.
```

When the plan is finished, `npx beforecode handoff` writes what a coding agent reads first. These lines are from the [`AGENTS.md` of the CRM example](examples/saas-crm-pro/AGENTS.md):

```md
### Build in v1

- FR-004 (Must): Create and edit leads. Done when: A name and a phone number are enough. A wrong field shows its message beside it, and the typed text stays when saving fails
- FR-005 (Must): Stop a second lead with the same phone number. Done when: The number is refused in any spelling, such as with spaces or without the country code. The message links to the existing lead when the person may see it
...
### Do not build in v1

- Native mobile apps
- Marketing automation and email campaigns
...
### Decisions
...
- What counts as a duplicate? **The same phone number inside one organization, archived leads included. A lead has one phone number in v1.**
```

## Why BeforeCode?

| Without BeforeCode | With BeforeCode |
|---|---|
| Missing decisions stay hidden | They become open questions, and nothing is invented |
| Requirements, tests and tasks drift apart | One context file, carried over with `sync` |
| "The docs exist" means ready | Ready means that the sections have real content |
| The agent guesses what to build | It gets one task, how to check it, and what is not in v1 |

## Install

```bash
npm install --save-dev beforecode
npx beforecode start
```

Or run it without installing: `npx beforecode start`. It asks about your project, and you can skip what you do not know yet.

## Context-first flow

<img src="assets/context-first-workflow.svg" alt="BeforeCode context-first workflow" width="100%" />

```bash
npx beforecode start      # capture the idea and create the documents
npx beforecode next       # the one next thing: a gap to fill, or a task to build
npx beforecode sync       # after a change of the context file or an answer
npx beforecode handoff    # before an AI agent starts coding
```

`docs/00-project-context.md` is the source of truth. `sync` carries a change into every document that needs it. Text that you wrote or changed yourself stays as it is.

## Build with an AI agent

```bash
npx beforecode handoff --skill
npx beforecode next
npx beforecode done BP-001
```

- `handoff` writes `AGENTS.md`. `--skill` adds a skill for Claude Code and Codex that explains the loop: take one task, build it, check it, mark it done.
- `next` shows a task with its requirement, acceptance criteria, tests and project commands. While the plan is not ready, it shows the first gap instead.
- `done` writes "Done" into the task table. It means that someone marked the task, not that the code works. BeforeCode never runs your code.

## Commands

| Command | Description |
|---|---|
| `beforecode start` | Capture the project context, then create the documents |
| `beforecode sync` | Carry changes of the context and the answers into the other documents |
| `beforecode next` | Show the one next thing: a gap in the plan, or the task to build |
| `beforecode done <task-id>` | Mark a task done after you have checked it |
| `beforecode doctor` | Show exactly what is left to do |
| `beforecode check` | List the required documents and how complete each one is |
| `beforecode check --strict` | Fail when the plan is not ready, out of date or has a gap |
| `beforecode trace` | Show which tests and tasks name each requirement |
| `beforecode score` | Show readiness by area |
| `beforecode handoff` | Write `AGENTS.md` and `ai-handoff.md` with the facts of the project |
| `beforecode handoff --skill` | The same, plus a skill for Claude Code and Codex |
| `beforecode init` | Create the documents without an interview, or add what an existing plan still lacks |
| `beforecode add <template>` | Add one document |
| `beforecode list` | Show project types, templates and packs |
| `beforecode pack new <folder>` | Create your own template pack |

Every command accepts `--json`. Run `beforecode help <command>` for all options, or read the [CLI usage guide](docs/cli-usage.md).

## Honest readiness

All commands share one engine, so they always give the same number. A section counts only when someone wrote real content in it. Template text, `TBD` and empty tables count as nothing. A plan is not ready while a question is open or two parts contradict each other.

`trace` shows what no test or task covers yet. In the CRM example every requirement has both:

```text
$ npx beforecode trace
Requirement                                       Priority  Tests                                   Tasks
FR-001 Sign in and see only the data of your...   Must      TC-001, TC-002, TC-009                  BP-002, BP-003, BP-004
FR-002 Invite people and give each one a role     Must      TC-004, TC-005                          BP-005, BP-010
...
```

To stop a build in CI while the plan is not finished:

```bash
npx beforecode@0.4.0 check --strict
```

BeforeCode checks what is written. It cannot judge whether the plan is good.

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

Each type has its own documents, and most have their own sections, such as "Refunds and Cancellations" for a store. See [Project types](docs/project-types.md). Need another type? [Make a template pack](docs/template-packs.md) with JSON and Markdown, no code.

## Safety defaults

- Existing files are not replaced unless you pass `--force`, and old versions are saved in `.beforecode/backups/`.
- `--dry-run` shows every change without writing.
- Nothing is written outside the project folder.
- What nobody has decided is written as `TBD`.

## Examples and references

- [SaaS CRM Pro](examples/saas-crm-pro/README.md): a finished plan, from one page to a plan that passes `beforecode check --strict`
- [Examples gallery](examples/README.md), with two older plans that were written by hand
- [CLI usage guide](docs/cli-usage.md) and [template packs](docs/template-packs.md)
- [Changelog](CHANGELOG.md) and [roadmap](docs/cli-roadmap.md)
- [Contributing](CONTRIBUTING.md), [support](SUPPORT.md) and [security](SECURITY.md)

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

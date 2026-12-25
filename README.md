<div align="center">

<img src="assets/beforecode-social-preview.svg" alt="BeforeCode: plan your software project before writing code" width="100%" />

<br />

[![npm version](https://img.shields.io/npm/v/beforecode?color=cb3837&label=npm)](https://www.npmjs.com/package/beforecode)
[![Total npm downloads](https://img.shields.io/npm/dt/beforecode?color=2563eb&label=total%20downloads)](https://www.npmjs.com/package/beforecode)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933)](package.json)

[![License: MIT](https://img.shields.io/badge/License-MIT-111827)](LICENSE)
[![CLI test](https://github.com/BAKUGOS1/beforecode/actions/workflows/cli-test.yml/badge.svg)](https://github.com/BAKUGOS1/beforecode/actions/workflows/cli-test.yml)
[![GitHub stars](https://img.shields.io/github/stars/BAKUGOS1/beforecode?style=social)](https://github.com/BAKUGOS1/beforecode)

</div>

# BeforeCode

**BeforeCode is a free, open-source command line tool that helps you turn a one-page idea into a software plan that an AI coding agent can follow.** It puts what you already know into Markdown files for requirements, tests and tasks, and lists the questions that nobody has answered yet. You answer them, alone or with your agent. When the plan is ready, BeforeCode gives an agent such as Claude Code or Codex one task at a time and shows how to check it.

Without a plan, a coding agent guesses the decisions that you did not make.

- **Use it to** prepare a product requirements document (PRD), a test plan, a task list and an `AGENTS.md` before you build an app. Larger project types also get documents such as technical requirements and a database schema.
- **Works with** Claude Code and Codex through a skill, and with other agents that read `AGENTS.md`, such as Cursor.
- **Runs on** your computer with Node.js 20 or later. No AI calls, no account, no other packages.
- **Start with** `npx beforecode start`.

[When to use it](#when-to-use-beforecode) · [What you get](#what-you-get) · [Install](#install) · [Commands](#commands) · [Project types](#project-types) · [Questions](#common-questions) · [Examples](#examples-and-references)

## When to use BeforeCode

It fits when:

- You start a new app with an AI coding agent and want the plan first. This is often called spec-driven development.
- Your agent builds the wrong thing, or more than you asked for, because the requirements are not written down.
- You want to know which requirement has no test case or no task in the plan yet.
- You want the CI build to fail when the plan has open questions or gaps.

Use something else when:

- You fix a small bug or write one function. A plan is too much for that.
- You want a tool that invents the requirements for you. BeforeCode asks, and an answer that nobody has given stays `TBD`.
- You want a tool that writes, runs or tests the code itself. BeforeCode only works on the plan, and it cannot force an agent to follow it.
- You plan one feature of a large app that exists already. BeforeCode plans a whole project or its first version.
- You need a team board with people and dates.

## What you get

**1. You write one page**, `idea.md`:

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

**2. It shows what nobody has decided.** `npx beforecode start --from idea.md` makes the documents, and `npx beforecode doctor` says what is left. This is its real output, shortened at the `...`:

```text
Small app: 30% ready
Not ready yet: 10 unfinished sections, 9 open questions.
...
Open questions:
  - What is the main success metric for v1?
  - What is the first successful action a new user should complete?
...
```

**3. Your agent gets one task at a time.** When the plan is ready, `npx beforecode next` shows what to build and how to check it. This is a task of the [finished CRM example](examples/saas-crm-pro/README.md), shortened in the same way:

```text
6 of 19 tasks marked done.

Next task: BP-007: Build the lead list with search, filters, sorting and pages
...
FR-007 (Must): Search, filter and sort the lead list
  Done when: Search finds name, phone and email. Filters: owner, status, source, tag, overdue, archived. ...

Tests that must pass (docs/10-qa-test-plan.md):
  - TC-012: Search by name, phone and email, combine two filters, sort by each field, open page 2. ...
...
Build only this. Run the project commands and check the acceptance criteria. Then run beforecode done BP-007.
```

The agent reads the rest in [`AGENTS.md`](examples/saas-crm-pro/AGENTS.md): what to build, what not to build, your decisions and the questions that are still open.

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

`trace` shows what no test case or task covers yet. It reads the test plan, not your test code. In the CRM example every requirement has both:

```text
$ npx beforecode trace
Requirement                                       Priority  Tests                                   Tasks
FR-001 Sign in and see only the data of your...   Must      TC-001, TC-002, TC-009                  BP-002, BP-003, BP-004
FR-002 Invite people and give each one a role     Must      TC-004, TC-005                          BP-005, BP-010
...
```

To stop a build in CI while the plan is not finished:

```bash
npx beforecode@0.4.1 check --strict
```

BeforeCode checks its own planning documents, not other documentation in your project. It cannot judge whether the plan is good.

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

## Common questions

### Does BeforeCode use AI?

No. It checks the documents with fixed rules, so the same plan always gets the same result. Your text stays on your computer unless you give it to an agent.

### Does it write the PRD for me?

Only the part that you already know. It creates the PRD and fills in what you wrote about your idea. Acceptance criteria, test cases and tasks start as `TBD`. A portfolio has its requirements in the project brief instead of a PRD.

You write the rest, or your agent helps you. `npx beforecode handoff --skill` adds a skill, a file with instructions, that tells Claude Code or Codex to ask you instead of guessing.

### Which coding agents does it work with?

`npx beforecode handoff` writes `AGENTS.md` from your plan, not from your code. Codex, Cursor and other agents read this file. The option `--skill` adds a skill for Claude Code and Codex. If your project has a `CLAUDE.md`, add a line with `@AGENTS.md` to it, so that Claude Code reads the plan too.

### Can I use it in a project that already has code?

Yes. Run `npx beforecode start` in the project folder. It adds the planning documents and does not read or change your code. If you already have an `AGENTS.md`, `npx beforecode handoff --merge` adds the plan to it and keeps your text.

## Safety defaults

- Existing files are not replaced unless you pass `--force`, and old versions are saved in `.beforecode/backups/`.
- `--dry-run` shows every change without writing.
- Nothing is written outside the project folder.

## Examples and references

- [SaaS CRM Pro](examples/saas-crm-pro/README.md): a finished plan, from one page to a plan that passes `beforecode check --strict`
- [Examples gallery](examples/README.md), with two older plans that were written by hand
- [CLI usage guide](docs/cli-usage.md) and [template packs](docs/template-packs.md)
- [Use it as a library](docs/cli-usage.md#use-it-as-a-library) in an editor plugin or your own tool
- [Changelog](CHANGELOG.md) and [roadmap](docs/cli-roadmap.md)
- [Contributing](CONTRIBUTING.md), [support](SUPPORT.md) and [security](SECURITY.md)

## License

[MIT](LICENSE)

<div align="center">

**BeforeCode helps teams start with clarity before opening the editor.**

</div>

<!-- mohitstack-portfolio -->
Built by [Mohit Kumar](https://mohit.phere.tech). [Project case study](https://mohit.phere.tech/work/beforecode).
<!-- /mohitstack-portfolio -->

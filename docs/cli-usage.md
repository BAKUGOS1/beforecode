# CLI Usage

BeforeCode creates and checks planning documents inside a new or existing software project. It needs Node.js 20 or later and installs no other packages.

| You want to | Go to |
|---|---|
| Begin | [Start a plan](#start-a-plan), [Create documents without an interview](#create-documents-without-an-interview) |
| Work on the plan | [Change the plan](#change-the-plan), [See what is left](#see-what-is-left), [Link requirements, tests and tasks](#link-requirements-tests-and-tasks) |
| Build | [Hand over to an AI agent](#hand-over-to-an-ai-agent), [Build one task at a time](#build-one-task-at-a-time) |
| Automate | [Use it in CI](#use-it-in-ci), [Read the result in a script](#read-the-result-in-a-script), [Use it as a library](#use-it-as-a-library) |
| Go on with an older plan | [Plans from older versions](#plans-from-older-versions) |

## Start a plan

```bash
npx beforecode start
```

This asks about the project, then creates the documents. Skip any question you cannot answer yet: it becomes an open question.

Use an idea file instead of the interview:

```bash
npx beforecode start --from idea.md
```

The output says what was understood, what was kept in the idea, and what is still missing. How the file is read:

- The first `# Heading` is the project name.
- `Problem`, `Users`, `Goals`, `Features`, `Out of scope` and `Tech stack` fill the matching field. Close names work too, such as `Key Features`, `Who is it for?` and common Hindi or Hinglish names. A line such as `Problem: Leads get lost` also works.
- Features below a heading such as `Later`, `Phase 2` or `Nice to have` do not go into v1. Below `Won't have` or `Not in v1`, they go to "Out of Scope for v1".
- `Success metrics`, `Screens`, `Data model`, `Integrations`, `Performance` or `Security` answer the matching open question.
- `Commands` or `Setup` with a real command, such as `npm test`, fills "Commands". Agents run these to check their work.
- A doubt stays beside its item: in `Login, chat, not sure yet`, the chat is not decided and gets no requirement.
- All other text stays in the idea. The output names the headings and lists that were not read as something else.

Or pass everything as options:

```bash
npx beforecode start --name "LeadDesk" --idea "CRM for small teams" --goals "no lost leads" --features "leads, follow-ups" --out "invoicing"
```

Without `--type`, a project type that was saved before stays. Otherwise it is guessed from whole words in the idea, and the output says which words were used. To change it later, edit "Project Type" in `docs/00-project-context.md` and run `npx beforecode init`.

## Change the plan

`docs/00-project-context.md` is the source of truth, and `docs/01-open-questions.md` holds the answers. Write each fact once, in one of these two files. Then run:

```bash
npx beforecode sync
```

Text that comes from there sits between two markers in the other documents:

```md
<!-- beforecode:problem 1a2b3c4d -->
Clients need one place to track work
<!-- /beforecode:problem -->
```

- `sync` updates text between the markers only while nobody has edited it.
- If you edited it, your text stays and `sync` tells you. Delete the text between the markers to take the value from the context or the questions file again.
- Everything outside the markers is yours and is never touched.

### Answer questions

- Replace `TBD` after `Answer:`. Write a list as `Login, reports` on one line, or as one bullet per item below `Answer:`.
- An answer about the idea, problem, users, features, scope or tech stack moves into the context file. The question then says `see 00-project-context.md`.
- Only a decided answer counts. "Ask Ravi", "we don't know yet" and "Login, TBD" stay where they are, and the question stays open everywhere. If both files hold different answers, `sync` changes neither and tells you.
- Questions that the context answers are ticked. They open again if you remove the answer.
- You can add questions of your own. `AGENTS.md` lists them with the others.

### Change features

- A new feature becomes a new row in the requirements table, with an id that no document names yet.
- The Priority and Acceptance Criteria cells are yours, although the table stands between markers.
- A small new wording, such as "Login" to "Login with a code", keeps the row. If `sync` is not sure, it adds a new row and names both.
- When a feature leaves the context, its row stays and the plan is not ready until you settle it. Set the priority to `Won't` or `Later`. Delete the row only if no test or task names it.
- To rebuild the table from the context, delete all its rows and run `sync`. The ids start at FR-001 again only when no other document names an FR id, because a test or task must not get another feature. Your old priorities and criteria are in the backup.

## See what is left

```bash
npx beforecode next
npx beforecode doctor
npx beforecode check
npx beforecode score
```

`next` shows one thing to do. `doctor` lists everything and starts with the same thing, `check` lists the documents, and `score` the areas. All of them use the same score:

| Section | Counts as |
|---|---|
| Real content, no placeholder | Done |
| Real content with a `TBD`, or only a word or two | Half |
| Template text, `TBD`, empty tables | Nothing |
| `N/A` | Done, because you decided it |
| Required section missing | Nothing |

The headline of `doctor` counts a missing fact once, although it can leave a section empty in several documents. What waits for an open question counts only as that question.

A plan is **ready** when all of this is true:

- The score is at least 90%.
- No document is missing, and no required section is empty or missing.
- No question is open. Answer it, or tick its box and write which document has the answer.
- The idea, problem, users and features are decided in the context file.
- Nothing contradicts the plan: a planned requirement whose feature left the context or is out of scope, an id such as FR-009 that does not exist, or tasks that wait for each other.

`doctor` also lists **gaps**. They do not block the start: a Must requirement without acceptance criteria, a test or a task, a plan without any task, a feature or requirement that is not decided yet, an id that two rows share, or a feature without a row. The words must match, so use the same words in the context and in the requirements table.

"To be decided", "not sure", "we don't know yet", "will decide later", "pata nahi" and "TBD, ask Ravi" count as not decided, also at the end of a line, as in "Chat, not sure". "None" is an answer. If BeforeCode reads a real answer as open, tick its box: a ticked answer is final.

You can delete a template section you do not need, unless it is a required one. Write `N/A` there instead. To drop a whole required document, make `N/A` and the reason its only text.

## Link requirements, tests and tasks

```bash
npx beforecode trace
```

This shows which tests and tasks name each requirement. A link is an id that you write:

- Tests: the Requirement column in the QA test plan.
- Tasks: the Requirement column in the build plan or the implementation plan. "Depends on" holds the ids of other tasks.
- Write `FR-001, FR-002` or `FR-001 to FR-003`. Your own ids work too, such as `F1`. A bare `1` or `Login` does not, and `trace` shows `?` for it.

- Write `N/A` for a task that belongs to no requirement, such as the project setup.

`none` means that no row names the requirement, and `?` that an older table has no Requirement column. A link does not say that the test passed.

## Build one task at a time

```bash
npx beforecode next
npx beforecode done BP-001
```

`next` goes through the plan in this order: files that need `sync`, contradictions, the context, open questions, missing documents, empty sections. When the plan is ready, it shows the first task that can start, with its requirements, acceptance criteria, tests and project commands. To see a task before the plan is ready, use `npx beforecode next --task`.

Several tasks can work on one requirement. Its tests have to pass with the last of them. Before that, `next` lists them as "Tests that need another open task too". A task whose requirement is not decided yet waits.

`done` writes "Done" into the Status cell and changes nothing else. If a note stood there, the output shows it. It takes several ids, and one wrong id stops all of them. Put quotes around an id with a space: `npx beforecode done "Task 1"`. "Done" means that someone marked it, not that the code works.

How `next` reads the Status column:

| Status | Meaning |
|---|---|
| Done, Completed, Merged, Shipped, a tick, also with a date, a version or `#12` | Done |
| Done with any other word, such as "Done (tests failing)" or "Done 50%" | Not done, and `next` says why |
| Blocked, On hold, Paused, Waiting | Not started now |
| Cancelled, Dropped, Skipped, Won't, Not needed, Out of scope, Not in v1 | Not needed |
| Later, Deferred, Postponed, Parked, Phase 2, v2, Next release, After launch, Future, Nice to have | Not needed in v1 |
| Anything else, such as "Backlog" or "In review" | To do |

When every task is marked done, `next` lists what a person still has to check, and the tasks that were left out.

## Use it in CI

```yaml
- run: npx beforecode@0.4.0 check --strict
```

`--strict` fails when the plan is not ready, a file is out of date or a gap is left, and prints the reasons. The [CRM example](../examples/saas-crm-pro/README.md) passes it. It checks that sections are filled and ids are linked, not that the plan makes sense.

For a plan that is still growing, use only the score:

```yaml
- run: npx beforecode@0.4.0 check --min-score 80
```

| Exit code | Meaning |
|---|---|
| 0 | Done |
| 1 | A check did not pass, or something failed |
| 2 | Wrong command, option or name |

## Read the result in a script

Add `--json` to any command. Every result has `ok`. A failed command has `error` with `code`, `message` and `hint`.

| Command | Useful keys |
|---|---|
| `check`, `score`, `doctor` | `score`, `ready`, `documents`, `problems`, `gaps`, `outdated`, `syncProblem` |
| `check --strict` | also `strict`, with `passed` and `reasons` |
| `next` | `kind`, `message`, `how`, `file`, `progress`, `ready`, and for a task also `task`, `requirements`, `tests`, `laterTests`, `shared` |
| `trace` | `requirements`, `tests`, `tasks`, `unknownRefs` |
| `start`, `init`, `add`, `sync`, `handoff`, `done` | `changes`, `added`, `skipped`, `backup` |
| `start --from` | also `reading`, with `understood`, `notUsed` and `missing` |

Each problem and gap has `kind`, `message`, `file` and `fix`. The `kind` of `next` is one of these:

| Kind | Meaning |
|---|---|
| `plan` | Write or decide something first, or run `sync` |
| `task` | Build this task |
| `write-task` | A requirement has no task yet |
| `blocked` | Tasks are left, but none can start |
| `verify` | Every task is marked done, so check the project |

Set `BEFORECODE_DEBUG=1` to see the details of an error.

## Use it as a library

An editor plugin or your own tool can use the same engine. It has types for TypeScript and needs no other package.

```js
import { Project } from "beforecode";

const project = await Project.open({ cwd: process.cwd() });
console.log(project.audit().score);

const step = await project.next();
console.log(step.message, step.how);
```

`audit()` gives what `check` and `doctor` show, and `next()` gives the same step as `beforecode next`. `start()`, `sync()`, `done()` and `handoff()` write files, and `{ dryRun: true }` only shows what they would write.

## Hand over to an AI agent

```bash
npx beforecode handoff
```

This writes `AGENTS.md` with the commands, what to build and how to check it, what not to build, your answers, the open questions and the reading order. `docs/ai-handoff.md` lists the unfinished sections. `sync` keeps both up to date.

If you already have an `AGENTS.md`, it is not changed. Add the plan at the end of it with `--merge`.

Claude Code reads `CLAUDE.md`. If you have one that does not import `AGENTS.md`, `handoff` and `doctor` tell you which line to add. BeforeCode never edits that file.

To teach the agent the loop of `next` and `done`, add a skill:

```bash
npx beforecode handoff --skill
```

It writes `.claude/skills/beforecode/SKILL.md` for Claude Code and `.agents/skills/beforecode/SKILL.md` for Codex. Call it with `/beforecode` in Claude Code or `$beforecode` in Codex. Only `handoff --skill` updates these files.

## Create documents without an interview

```bash
npx beforecode init --type saas --name "My App"
npx beforecode add ux-flows
npx beforecode add decision-record "Use Postgres"
```

`init` creates the documents, but no context file and no questions file. For a plan with these two, use `start`.

In an existing plan, `init` adds what the project type still needs: missing documents, missing sections at the end of a document, and missing questions. The rest of each file stays as it is. If a section does not apply, write `N/A` in it, because `init` brings a deleted one back.

A plan can hold many decision records. Each one with a title gets the next number, such as `decision-record-001-use-postgres.md`.

## Project types

Run `npx beforecode list types`. The type decides which documents, sections and questions a plan has. To add your own, see [Template packs](template-packs.md).

## Safe behavior

- Existing files are replaced only with `--force`.
- The old version of every changed file is saved in `.beforecode/backups/`, which Git ignores.
- If one file cannot be written, all files are put back as they were. If a file changes while BeforeCode runs, it stops. Run the command again.
- `--dry-run` shows every change without writing. It fails when the real run would be refused.
- Nothing is written outside the project folder.
- Commit `.beforecoderc.json`, so everyone uses the same settings.

### Folders

- Commands work from any subfolder. They use the nearest plan above, but never leave the Git repository.
- For a separate plan in a subfolder, such as in a monorepo, add `--here` to `start` or `init`.
- `--docs <folder>` chooses another folder for the documents. To move a plan, rename the folder and change `docsPath` in `.beforecoderc.json`.

## Plans from older versions

Plans made with 0.1, 0.2 and 0.3 keep working without edits. After the update:

1. Run `npx beforecode init`. It adds the new documents, sections and questions of your project type. Fill them in or write `N/A`.
2. Run `npx beforecode sync`. It brings `AGENTS.md` up to date.
3. Run `npx beforecode doctor`.

Plans from 0.1 have no context file, and `sync` needs one. `npx beforecode start` adds it and keeps your documents and your project type.

`npx beforecode handoff` replaces the `AGENTS.md` and `ai-handoff.md` of 0.1 and 0.2 when nobody has edited them. If you have edited them, use `--force` to replace them, because `--merge` would leave the old text above the new plan. Both save the old version first.

Documents from 0.1 and 0.2 have no markers. `sync` cannot update them, and it lists them so you can check them by hand.

Documents from 0.3 have no markers for goals and answers. To use one there, put two empty markers into the section and run `sync`. For the success metric:

```md
<!-- beforecode:answer-metric -->
<!-- /beforecode:answer-metric -->
```

`goals` works in the same way. An old context file has no Goals or Commands. Add `## Goals` or `## Commands` yourself.

# CLI Usage

BeforeCode creates and checks planning documents inside a new or existing software project. It needs Node.js 20 or later and installs no other packages.

## Start a plan

```bash
npx beforecode start
```

This asks about the project, then creates the documents. Skip any question you cannot answer yet: it becomes an open question.

Use an idea file instead of the interview:

```bash
npx beforecode start --from idea.md
```

Headings such as `Problem`, `Users`, `Features`, `Out of scope` and `Tech stack` in that file fill the matching field. All other text stays in the idea.

Or pass everything as options:

```bash
npx beforecode start --name "LeadDesk" --idea "CRM for small teams" --features "leads, follow-ups" --out "invoicing"
```

Without `--type`, the project type is guessed from whole words in the idea, and the output says which words were used.

## Change the plan

`docs/00-project-context.md` is the source of truth. After editing it, run:

```bash
npx beforecode sync
```

Text that comes from the context sits between two markers:

```md
<!-- beforecode:problem 1a2b3c4d -->
Clients need one place to track work
<!-- /beforecode:problem -->
```

- `sync` updates text between the markers only while nobody has edited it.
- If you edited it, your text stays and `sync` tells you. Delete the text between the markers to take the context value again.
- Everything outside the markers is yours and is never touched.
- New features become new rows in the requirements table. Your priority and acceptance criteria stay.
- Questions that the context now answers are ticked. They open again if you remove the answer.

Documents made with version 0.2 have no markers. They keep working, but `sync` cannot update them, and it lists them so you can check them by hand.

## See what is left

```bash
npx beforecode doctor
npx beforecode check
npx beforecode score
```

All three use the same score:

| Section | Counts as |
|---|---|
| Real content, no placeholder | Done |
| Real content with a `TBD`, or only a word or two | Half |
| Template text, `TBD`, empty tables | Nothing |
| `N/A` | Done, because you decided it |
| Required section missing | Nothing |

A plan is **ready** when all of this is true:

- The score is at least 90%.
- No document is missing.
- No question is open. Answer one by replacing `TBD` after `Answer:`, or by ticking its box.
- The idea, problem, users and features are decided in the context file.

"To be decided" and "TBD, ask Ravi" count as not decided.

You can delete a template section you do not need, unless it is a required one.

## Use it in CI

```yaml
- run: npx beforecode check --min-score 80
```

| Exit code | Meaning |
|---|---|
| 0 | Done |
| 1 | The score is too low, or something failed |
| 2 | Wrong command or option |

Add `--json` to any command to read the result in a script.

## Hand over to an AI agent

```bash
npx beforecode handoff
```

This writes `AGENTS.md` with what to build, what not to build, your answers, the open questions and the reading order, and `docs/ai-handoff.md` with the unfinished sections. `sync` keeps both up to date.

If you already have an `AGENTS.md`, it is not changed. Add the plan at the end of it with `--merge`.

## Create documents without an interview

```bash
npx beforecode init --type saas --name "My App"
npx beforecode add decision-record
```

In an existing plan, `init` adds only the documents that are missing.

## Project types

Run `npx beforecode list types`. To add your own, see [Template packs](template-packs.md).

## Safe behavior

- Existing files are replaced only with `--force`.
- The old version of every changed file is saved in `.beforecode/backups/`, which Git ignores.
- If one file cannot be written, all files are put back as they were.
- `--dry-run` shows every change without writing.
- Nothing is written outside the project folder.
- Commit `.beforecoderc.json`, so everyone uses the same settings.

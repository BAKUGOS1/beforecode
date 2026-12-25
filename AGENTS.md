# BeforeCode: rules for AI agents

BeforeCode is a TypeScript CLI and library that plans a software project in Markdown files. It has no runtime dependencies. Read [docs/cli-trd.md](docs/cli-trd.md) before changing code.

## Commands

```bash
npm ci                    # once
npm run typecheck         # quick; npm test checks the types too
npm test                  # builds src and tests, then runs all tests
npm run verify:package    # packs the package and uses it like a new user
```

All of them must pass before you say that something is done.

To try the CLI by hand, run `npm run build`, go to an empty folder outside this repository, and use the full path of `bin/beforecode.js` with Node. The CLI writes `.beforecoderc.json`, `docs/` and `AGENTS.md` into the folder where it runs.

## Layers

- `src/core/`: the rules. Pure: no imports from Node, `src/workspace/` or `src/cli/`.
- `src/workspace/`: files, settings, packs and backups. May use `core`.
- `src/cli/`: options, questions and text. May use both. One file per command in `src/cli/commands/`.
- `templates/`: the built-in pack, `pack.json` and Markdown. New documents and project types go here, not into code.

## Rules

- Only `auditProject()` decides readiness, and only `applyChanges()` writes files.
- A command returns text and data. Only `src/cli/main.ts` prints.
- Never invent facts and never lose a word that a person wrote. What is not decided stays `TBD`.
- Plans made with an older version keep working without edits.
- Write a failing test first. Put it in `tests/<topic>.test.ts`.
- Keep functions small. Comments are short and say why. Messages are simple English and name the next step.
- Update the documentation with the code. `tests/docs.test.ts` fails when a link, a command, a table of commands or project types, or the pack example is wrong. It reads only pages that Git tracks, so run `git add` for a new page first.

## Never

- Add a runtime dependency, a network request or code that runs from a template pack.
- Push, tag, publish or change GitHub settings without a clear yes from the maintainer.
- Put tokens, passwords or personal data in code, documents or commits.
- Weaken a test to make it pass.

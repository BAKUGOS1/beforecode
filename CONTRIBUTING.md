# Contributing

Thanks for improving BeforeCode.

## Setup

You need Node.js 20 or later and a Git clone. In a copy without Git, most tests of the documentation are skipped. Then run:

```bash
npm ci
npm test
npm run verify:package
```

[CLI TRD](docs/cli-trd.md) explains the folders and the rules of the code. Try the CLI in an empty folder, not in this repository, because it writes a plan into the folder where you run it.

## Workflow

Maintainers may use a lightweight direct-to-main workflow for small verified changes. External contributors should open a pull request.

## Quality rules

- Keep Markdown readable and structured.
- Update affected docs with each feature. `npm test` checks the links, commands, project types and the pack example in every page that Git tracks, so run `git add` for a new page first.
- Prefer practical examples over abstract filler.
- Add or update tests for CLI behavior.
- Do not overwrite user files by default in CLI behavior.

The maintainer owns the root README. It must change whenever installation, commands, project types or the main workflow change.

## Commit style

Use clear conventional-style messages when possible:

```text
feat(cli): add handoff command
docs: improve project type guide
chore(release): prepare v0.1.0
```

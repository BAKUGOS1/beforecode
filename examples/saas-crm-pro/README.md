# SaaS CRM Pro: a finished plan

A small CRM for service businesses, planned from an idea of one page to a plan that a coding agent can build. `beforecode check --strict` passes in this folder. The product, the interviews and all numbers are invented.

## What to look at

1. [idea.md](idea.md): the page that the tool got at the start.
2. [Project context](docs/00-project-context.md) and [open questions](docs/01-open-questions.md): the source of truth. Eight questions, such as "What counts as a duplicate?", were added for this product. No template asks them.
3. [AGENTS.md](AGENTS.md): what a coding agent reads first. `beforecode handoff` wrote it.

Then follow one rule through the plan. "Stop a second lead with the same phone number" is a line in the idea and becomes:

| Where | What it says |
|---|---|
| [Requirements](docs/05-prd.md) | FR-005 and how to check it |
| [Business rules](docs/03-business-requirements.md) | BR-003: archived leads count, a shared email does not |
| [Database](docs/08-database-schema.md) | A unique phone number per organization |
| [API](docs/09-api-documentation.md) | The error `DUPLICATE_LEAD` |
| [Screens](docs/ux-flows.md) | What the person sees |
| [Tests](docs/10-qa-test-plan.md) and [tasks](docs/11-implementation-plan.md) | TC-010 and BP-006 |

## How it was made

```bash
npx beforecode start --from idea.md
npx beforecode add ux-flows
npx beforecode add decision-record "Let the database decide who sees a record"
```

These commands made the documents, already with the goals, users, features and limits from the idea. The tool never invents an answer, so most sections were still TBD. A coding agent answered the open questions and filled in the rest, based on an older hand-written plan for the same product. After a change of the context or the answers, `npx beforecode sync` updated the other documents. At the end:

```bash
npx beforecode check --strict
npx beforecode handoff
```

To try it, copy this folder out of the repository, change a feature in the project context, and run `npx beforecode sync`.

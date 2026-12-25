# Example Quality Standard

This is the bar for every new example in this folder. [SaaS CRM Pro](saas-crm-pro/README.md) meets it. The two hand-written packs are older and do not.

## Made With BeforeCode

- Create the plan with `beforecode start` and keep the file names of the CLI.
- Answer the open questions, or move them to a later version, until `beforecode check --strict` passes.
- Run `beforecode handoff`, and commit `idea.md`, `.beforecoderc.json` and `AGENTS.md` with the documents.
- Add a `README.md` that says what the product is and which document to read first.

## Depth

| Document | Minimum |
|---|---|
| Context | Clear idea, problem, users, features, and what is out of scope |
| PRD | At least 7 functional requirements, each with acceptance criteria |
| TRD | Architecture, tech stack with reasons, security, risks |
| Database and API | Enough detail for a developer or an AI agent to start safely |
| QA | Critical paths, negative tests, and a rule for when the release stops |

## Writing Rules

- Use concrete words from the domain of the product. Avoid empty phrases like "manage things" or "improve experience".
- Add measurable targets where possible.
- Every critical behavior must be testable.
- Keep assumptions separate from confirmed facts. If something is unknown, write `TBD` and add an open question.

## Traceability

A reader must be able to follow one requirement through the whole plan:

```text
Requirement → Database → API → Screen → Test → AI handoff
```

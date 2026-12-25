# BeforeCode Examples

## A finished plan

[SaaS CRM Pro](saas-crm-pro/README.md) is a small CRM, planned from a one-page idea to a plan that a coding agent can build. The CLI made the documents, a coding agent filled them in, and `beforecode check --strict` passes in its folder. Start here.

## Hand-written references

These two folders were written by hand, before BeforeCode had its present file names and checks. They show how much detail a plan can have, but `beforecode check` does not call them ready.

| Example | Product | Look here for |
|---|---|---|
| [AI Video Editor](ai-video-editor/README.md) | Browser video editor with AI suggestions | Architecture, AI workflows, rendering, failure states |
| [Browser QA Agent](browser-qa-agent/README.md) | AI agent that tests web apps | Safety rules, report format, evaluation |

In both, start with `00-project-context.md` and `01-open-questions.md`. Everything else follows from these two.

## Your own plan

Do not copy a folder. Run `npx beforecode start` in your project, and use these documents to see what a good answer looks like.

All products here are invented. New examples must meet the [example quality standard](example-quality-standard.md).

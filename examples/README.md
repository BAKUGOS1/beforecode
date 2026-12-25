# BeforeCode Examples

These folders are **hand-written reference documents** for invented products. They show how much detail a plan can have. They are not output of the CLI: they were written before BeforeCode had its present file names and checks, so `beforecode check` does not call them ready.

| Example | Product | Look here for |
|---|---|---|
| [SaaS CRM Pro](saas-crm-pro/README.md) | CRM for several companies | Requirements with acceptance criteria, database, API, permissions, QA |
| [AI Video Editor](ai-video-editor/README.md) | Browser video editor with AI suggestions | Architecture, AI workflows, rendering, failure states |
| [Browser QA Agent](browser-qa-agent/README.md) | AI agent that tests web apps | Safety rules, report format, evaluation |

## How to read them

Start with `00-project-context.md` and `01-open-questions.md`. Everything else follows from these two. The README of each folder explains the other files.

To plan your own project, do not copy a folder. Run `npx beforecode start` in your project and use these documents to see what a good answer looks like.

New examples must meet the [example quality standard](example-quality-standard.md).

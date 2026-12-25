# AI Coding Handoff

AI coding agents work better with bounded objectives, approved source documents, repository rules, and explicit verification.

## Minimum Package

- Repository instructions, with the commands to install, run and test
- Approved PRD, with acceptance criteria
- TRD and decision records
- Database/API/permission docs, when the project type has them
- UX flow, when the project has screens
- QA plan
- Implementation plan or build plan

`beforecode handoff` puts the facts from these documents into `AGENTS.md`: the commands, the requirements of v1 and how to check them, what is out of scope, the decisions, the open questions and the reading order. `docs/ai-handoff.md` lists the sections that are not finished. The [CRM example](../examples/saas-crm-pro/AGENTS.md) shows a complete one.

## One Task at a Time

1. `beforecode next` shows one task with its requirements, tests and commands.
2. The agent builds only that task and checks every acceptance criterion. When other open tasks work on the same requirement, it checks what this task can already show, and the last of them has to pass all.
3. `beforecode done <task-id>` marks it. Nobody may mark work that was not checked.

`beforecode handoff --skill` writes these rules as a skill for Claude Code and Codex.

## Decision Boundaries

Require human approval for destructive operations, production changes, new external services, permission changes, and undocumented scope expansion.

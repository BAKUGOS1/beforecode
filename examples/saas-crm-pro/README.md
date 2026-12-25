# SaaS CRM Pro Reference Pack

Hand-written reference documents for an invented multi-tenant B2B CRM.

They were written before BeforeCode had its present file names and checks. They show how much detail a plan can have, but they are not output of the CLI, and `beforecode check` does not call them ready.

## Product Summary

A lightweight CRM for small and mid-sized service businesses that need to capture leads, assign owners, schedule follow-ups, convert qualified leads into deals, and monitor pipeline health.

## Primary Workflow

```text
Lead captured
→ owner assigned
→ follow-up scheduled
→ notes and activities logged
→ lead qualified
→ converted to deal
→ deal moves through pipeline
→ manager reviews performance
```

## Document Map

| File | Purpose |
|---|---|
| `00-project-context.md` | Source-of-truth context and constraints |
| `01-open-questions.md` | Decisions that must not be invented |
| `03-prd.md` | Product requirements and acceptance criteria |
| `04-trd.md` | Architecture, modules, risks, and implementation sequence |
| `05-erd.md` | Database entities, relations, indexes, and RLS notes |
| `06-api-spec.md` | API/action contracts and validation rules |
| `07-ux-flows.md` | Screens, flows, states, and edge cases |
| `08-permission-matrix.md` | Role access rules and audit expectations |
| `09-qa-test-plan.md` | Regression suite, negative tests, and release gates |
| `10-ai-handoff.md` | Instructions for AI coding agents |

## What This Example Teaches

- How to define multi-tenant SaaS scope before coding.
- How to connect PRD requirements to database and API design.
- How to document archive-first delete, ownership, duplicate checks, and role access.
- How to prepare QA tests that map to real workflows.
- How to give AI coding agents safe implementation boundaries.

## Suggested Stack

| Layer | Recommendation |
|---|---|
| Frontend | Next.js with JavaScript/JSX |
| UI | shadcn/ui, light mode, responsive tables |
| Forms | React Hook Form + Zod |
| Data | TanStack Query |
| Backend | Next.js route handlers or server actions |
| Database | Supabase Postgres |
| Auth | Supabase Auth + JWT |
| Security | Supabase RLS with organization-level isolation |

## Start From This Context

Copy [00-project-context.md](00-project-context.md) into your own project as `idea.md`, then run:

```bash
npx beforecode start --from idea.md
```

This makes a new plan from the idea, the users and the scope. It does not recreate the documents in this folder.

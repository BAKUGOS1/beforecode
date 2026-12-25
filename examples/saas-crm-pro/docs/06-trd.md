# Technical Requirements Document

## Architecture Overview

One Next.js app and one Supabase project per environment.

```text
Browser: pages, forms, TanStack Query
→ Route handlers: check the session, check the input, run the business rule
→ Supabase Postgres, with the session of the person
→ Row-level security: decides which rows this person may read and write
→ Triggers: write the timeline and the audit log in the same transaction
```

The database is the last line of defence, see [the decision record](decision-record-001-let-the-database-decide-who-sees-a-record.md).

## Declared Preferences

<!-- beforecode:tech d3d9469f -->
- Next.js with JavaScript, not TypeScript
- shadcn/ui components, light mode first
- React Hook Form with Zod
- TanStack Query for server data
- Supabase for Postgres, login and row-level security
<!-- /beforecode:tech -->

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Frontend | Next.js, JavaScript, shadcn/ui | One app for pages and API, and ready components for tables and forms |
| Forms | React Hook Form with Zod | The browser and the server use the same schema |
| Server data | TanStack Query | Loading, error and refresh are solved once |
| Backend | Next.js route handlers, not server actions | A plain HTTP API that a test can call for every role |
| Database | Supabase Postgres | Row-level security, functions and triggers |
| Login | Supabase Auth, email and password | Sessions, invitations and password reset exist already |

## System Components

- Access: sign-up, sign-in, invitations, roles.
- Leads: create, edit, list, duplicate check, owner, archive.
- Timeline: notes, calls, follow-ups and automatic entries.
- Deals: conversion, stages, expected close date.
- Dashboard: totals, overdue follow-ups, stuck deals.
- Settings: sources, tags, stages and people.
- Audit log: sensitive changes, kept for 12 months. It has no page and no path in v1. The tech lead reads it in the database.

Business rules live in `lib/<component>/`, never in a page or a button.

## Data Flow

```text
Person presses Save
→ Zod checks the form in the browser
→ the route handler checks the same schema again
→ Postgres checks access, required fields and the unique phone number
→ a trigger writes the timeline entry
→ the answer goes back, and TanStack Query loads the changed lists again
```

Filters, sorting and the page number are part of the address, so a list can be shared as a link.

## Integrations

<!-- beforecode:answer-integrations cf7b5fc5 -->
Only a mail server, for the invitations and password resets that Supabase sends. It gets no lead data except the address of the invited person.
<!-- /beforecode:answer-integrations -->

While the mail server is down, only invitations and password resets wait. The rest of the product works. The first limit is the number of mails per hour, and a pilot company sends about ten in total. The tech lead owns the account.

## Reliability and Security

- Login: at least 12 characters, no forced change, and a reset by mail. Nobody can sign in as somebody else, support staff included.
- Access control: `organization_id` and the role come from the profile of the signed-in person, never from the request. Every business table refuses everything that no policy allows. The view `leads_masked` is not protected by a policy, so it has its own filter, see [the database schema](08-database-schema.md).
- Secrets: the Supabase service key stays on the server and is used only to send invitations. The browser never gets it.
- Logging: the server log has the request id, the route, the person id and the error code. It never has names, phone numbers or notes.
- Error handling: the person sees a short message, and the details are only in the server log. A failed save never clears the form.
- Backups: daily. Restoring one is tried on staging before the pilot starts.

## Deployment Notes

- Local, staging and production each have their own database and keys. Only production has real data.
- The app runs as a Node server in a container, so any host will do.
- Migrations are files in `supabase/migrations/`. They run on staging first, and a person starts them on production.

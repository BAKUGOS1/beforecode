# Project Context

This file is the source of truth. Edit it, then run `npx beforecode sync` to update the other documents.

## Project Name

SaaS CRM Pro

## Raw Idea

A lightweight CRM for small and mid-sized service businesses. A team captures leads, gives each one an owner, plans the next follow-up, and turns good leads into deals. Every company that signs up sees only its own data. It is a web dashboard, and it must also work on a phone.

## Problem

Leads live in spreadsheets, phone calls, chat messages, emails and personal reminders, so some are forgotten. Managers cannot see who owns a lead, which follow-ups are overdue, or which deals are close to closing. The big CRMs need weeks of setup and are too complex for a team of five.

## Target Users

- Owner: runs the business and wants to see the pipeline and the expected money
- Admin: sets up people, sources, tags and pipeline stages
- Manager: leads the sales team and looks for overdue follow-ups and stuck deals
- Sales rep: creates leads, calls them, follows up and converts them
- Viewer: only reads the dashboard and the lists

## Project Type

crm

## Goals

- Every lead is visible, has an owner and has a next step
- Fewer follow-ups are missed
- Managers see the pipeline without asking for a spreadsheet
- Small enough to ship in weeks, not months

## MVP Features

- Sign in and see only the data of your own organization
- Invite people and give each one a role
- Roles limit what each person can see and change
- Create and edit leads
- Stop a second lead with the same phone number
- Give a lead to another owner
- Search, filter and sort the lead list
- Lead page with contact details and a timeline
- Add notes and calls to a lead
- Schedule follow-ups and show the overdue ones
- Convert a lead into a deal
- Move a deal through the pipeline stages
- Archive and restore a lead
- Dashboard with pipeline totals and overdue follow-ups
- Settings for sources, tags and stages

## Out of Scope for v1

- Native mobile apps
- Marketing automation and email campaigns
- AI lead scoring
- Accounting, invoices, tax and payments
- Subscription billing
- Marketplace integrations
- Sales territories and teams inside a company
- Import and export screens

## Tech Preferences

- Next.js with JavaScript, not TypeScript
- shadcn/ui components, light mode first
- React Hook Form with Zod
- TanStack Query for server data
- Supabase for Postgres, login and row-level security

## AI Build Mode

A coding agent builds one task of the implementation plan at a time, and a person reviews every change. It works with invented data only, and never gets production data or the Supabase service key. It asks before it changes an access rule, a migration that already ran, or a dependency. It ends each task with the changed files, the finished requirement ids and the tests it ran.

## Deadline or Launch Target

Pilot with one company ten weeks after development starts

## Commands

<!-- How to install, run and test the project, such as npm test. AI agents run these to check their work. Optional. -->

- `npm ci`: installs everything. All these commands exist once task BP-001 is done
- `npm run dev`: starts the app with a local Supabase
- `npm test`: runs the quick tests
- `npm run test:access`: tries to cross every access rule

## BeforeCode Rule

Do not invent product details. If something is not decided, leave it as TBD or add it to the open questions.

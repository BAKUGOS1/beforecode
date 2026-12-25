# AGENTS.md

<!-- beforecode:handoff a665e75f -->
## Project plan

**Project:** SaaS CRM Pro (CRM or operations system)

### Commands

- `npm ci`: installs everything. All these commands exist once task BP-001 is done
- `npm run dev`: starts the app with a local Supabase
- `npm test`: runs the quick tests
- `npm run test:access`: tries to cross every access rule

### What we are building

A lightweight CRM for small and mid-sized service businesses. A team captures leads, gives each one an owner, plans the next follow-up, and turns good leads into deals. Every company that signs up sees only its own data. It is a web dashboard, and it must also work on a phone.

### Problem

Leads live in spreadsheets, phone calls, chat messages, emails and personal reminders, so some are forgotten. Managers cannot see who owns a lead, which follow-ups are overdue, or which deals are close to closing. The big CRMs need weeks of setup and are too complex for a team of five.

### Users

- Owner: runs the business and wants to see the pipeline and the expected money
- Admin: sets up people, sources, tags and pipeline stages
- Manager: leads the sales team and looks for overdue follow-ups and stuck deals
- Sales rep: creates leads, calls them, follows up and converts them
- Viewer: only reads the dashboard and the lists

### Build in v1

- FR-001 (Must): Sign in and see only the data of your own organization. Done when: A person who signs up creates an organization and becomes its owner. No page, link or search shows a record of another organization
- FR-002 (Must): Invite people and give each one a role. Done when: An owner or admin invites with a name, an email and a role, and the person signs in with that link. Deactivating somebody asks for a new owner for their leads and deals
- FR-003 (Must): Roles limit what each person can see and change. Done when: Every row of the permission matrix is true, also when the API is called directly. A sales rep gets "not found" for a lead of somebody else
- FR-004 (Must): Create and edit leads. Done when: A name and a phone number are enough. A wrong field shows its message beside it, and the typed text stays when saving fails
- FR-005 (Must): Stop a second lead with the same phone number. Done when: The number is refused in any spelling, such as with spaces or without the country code. The message links to the existing lead when the person may see it
- FR-006 (Must): Give a lead to another owner. Done when: A new lead belongs to its creator. Only a manager, admin or business owner gives it to somebody else, and the timeline shows the old and the new owner. A deal moves with its lead
- FR-007 (Must): Search, filter and sort the lead list. Done when: Search finds name, phone and email. Filters: owner, status, source, tag, overdue, archived. Sorting: created, value, next follow-up. Pages of 25, 50 or 100
- FR-008 (Must): Lead page with contact details and a timeline. Done when: The page shows contact, status, source, tags, value, owner, next follow-up, the linked deal, and the timeline with the newest entry first
- FR-009 (Must): Add notes and calls to a lead. Done when: The entry appears with its author and time without a reload. It cannot be changed later, so a correction is a new entry
- FR-010 (Must): Schedule follow-ups and show the overdue ones. Done when: A follow-up has a day, a time and a note. After its time it is marked overdue in the lead list and on the follow-up screen. A lead without one shows "No next step"
- FR-011 (Must): Convert a lead into a deal. Done when: Only a qualified lead can be converted. The deal keeps its source, owner and value, the lead and its timeline stay, and a second try opens the existing deal
- FR-012 (Must): Move a deal through the pipeline stages. Done when: A new stage is saved at once and is still there after a reload. The timeline shows the old and the new stage
- FR-013 (Must): Archive and restore a lead. Done when: An archived lead leaves the list, the search and the dashboard, and a linked deal stays. A manager, admin or business owner brings it back with its timeline
- FR-014 (Must): Dashboard with pipeline totals and overdue follow-ups. Done when: It shows number and value of deals per open stage, overdue follow-ups, deals without a move for 14 days, and deals that close within 30 days. A sales rep sees own numbers
- FR-015 (Should): Settings for sources, tags and stages. Done when: An owner or admin adds, renames, sorts and hides values. A hidden value stays on old records and is gone from forms

### Do not build in v1

- Native mobile apps
- Marketing automation and email campaigns
- AI lead scoring
- Accounting, invoices, tax and payments
- Subscription billing
- Marketplace integrations
- Sales territories and teams inside a company
- Import and export screens

### Tech choices

- Next.js with JavaScript, not TypeScript
- shadcn/ui components, light mode first
- React Hook Form with Zod
- TanStack Query for server data
- Supabase for Postgres, login and row-level security

### Deadline

Pilot with one company ten weeks after development starts

### How AI agents work here

A coding agent builds one task of the implementation plan at a time, and a person reviews every change. It works with invented data only, and never gets production data or the Supabase service key. It asks before it changes an access rule, a migration that already ran, or a dependency. It ends each task with the changed files, the finished requirement ids and the tests it ran.

### Decisions

- What is the main success metric for v1?

  - A sales rep creates a lead and plans its follow-up in under one minute
  - A manager finds all overdue follow-ups without exporting anything

- Can a company change the lead statuses? **No. New, contacted, qualified, converted and lost are fixed in v1. Only pipeline stages can be changed.**
- What counts as a duplicate? **The same phone number inside one organization, archived leads included. A lead has one phone number in v1.**
- Can one lead become more than one deal? **No, one deal per lead in v1.**
- Can a deal have another owner than its lead? **No. Both always change hands together, so whoever works on a deal can also call the customer.**
- What is the first successful action a new user should complete? **Add the first lead with a name and a phone number, and plan its follow-up.**
- Which screens or flows are critical for the first version? **Lead list, lead page, follow-ups, pipeline, dashboard and settings.**
- Does a lead open in a drawer or on a page? **On a page with its own address. Only the form for a new lead is a drawer.**
- Are there charts, or actions on many leads at once? **No, neither of them in v1.**
- What data must be stored, protected, exported or audited?

  - Stored: organizations, people with their role, leads, their timeline, deals, and the lists of sources, tags and stages
  - Protected: names, phone numbers, email addresses and notes of leads
  - Exported: nothing in v1. Later only owners and admins may export, and every export is recorded
  - Audited: changes of owner, status, stage and role, archive and restore, kept for 12 months. In v1 only the tech lead reads these entries, in the database

- Which integrations or third-party services are required? **Only a mail server, for the invitations and password resets that Supabase sends. It gets no lead data except the address of the invited person.**
- Do managers see all leads or only their team? **All leads of the organization. There are no teams in v1.**
- Does a viewer see phone numbers and emails? **No, both are masked, and a viewer cannot open the timeline.**
- Which workflows must never break?

  - Sign in and stay inside your own organization
  - Create a lead, with the duplicate check
  - Plan a follow-up and see when it is overdue
  - Convert a lead without losing its owner, source or value
  - Archive a lead and restore it

- What should be tested by hand before release?

  - A real sales rep adds the first lead on a phone in under one minute
  - Every core screen works with the keyboard only
  - The invitation and password mails arrive in a real inbox
  - The numbers on the dashboard match a count by hand

- Which performance, security or reliability limits matter for v1?

  - The lead list loads in under 3 seconds with 1,000 leads
  - Search and filters answer in under 2 seconds
  - Nobody can ever read the data of another company

### Open questions

None recorded.

### Read before you change code

1. `docs/00-project-context.md`: the source of truth
2. `docs/01-open-questions.md`: open questions and answers
3. `docs/03-business-requirements.md`: Business Requirements
4. `docs/04-research-report.md`: Research Report
5. `docs/05-prd.md`: Product Requirements
6. `docs/06-trd.md`: Technical Requirements
7. `docs/07-permission-matrix.md`: Permission Matrix
8. `docs/08-database-schema.md`: Database Schema
9. `docs/09-api-documentation.md`: API Documentation
10. `docs/10-qa-test-plan.md`: QA Test Plan
11. `docs/11-implementation-plan.md`: Implementation Plan
12. `docs/ux-flows.md`: UX Flows
13. `docs/decision-record-001-let-the-database-decide-who-sees-a-record.md`: Decision Record: Let the database decide who sees a record

### Rules

- Build only what is listed under "Build in v1". Ask before adding anything else.
- TBD means undecided. Do not invent the answer.
- If two documents disagree, stop and report it.
- Ask before deleting data, deploying, changing permissions or adding an outside service.
- Run `npx beforecode next` to get the next task. Run `npx beforecode done <task-id>` only after you have checked the work.
- When you finish, say what changed, how you checked it, and what is left.
<!-- /beforecode:handoff -->

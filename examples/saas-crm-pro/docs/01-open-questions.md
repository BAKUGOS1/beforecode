# Open Questions

Answer these before serious implementation starts, so nobody has to invent the answer. Write the answer in place of TBD, or tick the box once it is settled somewhere else.

## Product

- [x] What exactly are we building? <!-- question:idea -->
  - Answer: see 00-project-context.md
- [x] What user or business problem does this solve? <!-- question:problem -->
  - Answer: see 00-project-context.md
- [x] Which features are mandatory for the first launch? <!-- question:features -->
  - Answer: see 00-project-context.md
- [x] What is explicitly excluded from v1? <!-- question:scope -->
  - Answer: see 00-project-context.md
- [x] What is the main success metric for v1? <!-- question:metric -->
  - Answer:
    - A sales rep creates a lead and plans its follow-up in under one minute
    - A manager finds all overdue follow-ups without exporting anything
- [x] Can a company change the lead statuses?
  - Answer: No. New, contacted, qualified, converted and lost are fixed in v1. Only pipeline stages can be changed.
- [x] What counts as a duplicate?
  - Answer: The same phone number inside one organization, archived leads included. A lead has one phone number in v1.
- [x] Can one lead become more than one deal?
  - Answer: No, one deal per lead in v1.
- [x] Can a deal have another owner than its lead?
  - Answer: No. Both always change hands together, so whoever works on a deal can also call the customer.

## Users and UX

- [x] Who are the primary and secondary users? <!-- question:users -->
  - Answer: see 00-project-context.md
- [x] What is the first successful action a new user should complete? <!-- question:first-action -->
  - Answer: Add the first lead with a name and a phone number, and plan its follow-up.
- [x] Which screens or flows are critical for the first version? <!-- question:screens -->
  - Answer: Lead list, lead page, follow-ups, pipeline, dashboard and settings.
- [x] Does a lead open in a drawer or on a page?
  - Answer: On a page with its own address. Only the form for a new lead is a drawer.
- [x] Are there charts, or actions on many leads at once?
  - Answer: No, neither of them in v1.

## Technical

- [x] Which frontend, backend, database and login system should be used? <!-- question:tech -->
  - Answer: see 00-project-context.md
- [x] What data must be stored, protected, exported or audited? <!-- question:data -->
  - Answer:
    - Stored: organizations, people with their role, leads, their timeline, deals, and the lists of sources, tags and stages
    - Protected: names, phone numbers, email addresses and notes of leads
    - Exported: nothing in v1. Later only owners and admins may export, and every export is recorded
    - Audited: changes of owner, status, stage and role, archive and restore, kept for 12 months. In v1 only the tech lead reads these entries, in the database
- [x] Which integrations or third-party services are required? <!-- question:integrations -->
  - Answer: Only a mail server, for the invitations and password resets that Supabase sends. It gets no lead data except the address of the invited person.
- [x] Do managers see all leads or only their team?
  - Answer: All leads of the organization. There are no teams in v1.
- [x] Does a viewer see phone numbers and emails?
  - Answer: No, both are masked, and a viewer cannot open the timeline.

## QA and Release

- [x] Which workflows must never break? <!-- question:critical -->
  - Answer:
    - Sign in and stay inside your own organization
    - Create a lead, with the duplicate check
    - Plan a follow-up and see when it is overdue
    - Convert a lead without losing its owner, source or value
    - Archive a lead and restore it
- [x] What should be tested by hand before release? <!-- question:manual -->
  - Answer:
    - A real sales rep adds the first lead on a phone in under one minute
    - Every core screen works with the keyboard only
    - The invitation and password mails arrive in a real inbox
    - The numbers on the dashboard match a count by hand
- [x] Which performance, security or reliability limits matter for v1? <!-- question:limits -->
  - Answer:
    - The lead list loads in under 3 seconds with 1,000 leads
    - Search and filters answer in under 2 seconds
    - Nobody can ever read the data of another company

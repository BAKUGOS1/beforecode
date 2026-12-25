# Product Requirements Document

## Overview

<!-- beforecode:idea 389459dd -->
A lightweight CRM for small and mid-sized service businesses. A team captures leads, gives each one an owner, plans the next follow-up, and turns good leads into deals. Every company that signs up sees only its own data. It is a web dashboard, and it must also work on a phone.
<!-- /beforecode:idea -->

## Problem

<!-- beforecode:problem dbe14f0a -->
Leads live in spreadsheets, phone calls, chat messages, emails and personal reminders, so some are forgotten. Managers cannot see who owns a lead, which follow-ups are overdue, or which deals are close to closing. The big CRMs need weeks of setup and are too complex for a team of five.
<!-- /beforecode:problem -->

## Goals

<!-- beforecode:goals ff22e5b4 -->
- Every lead is visible, has an owner and has a next step
- Fewer follow-ups are missed
- Managers see the pipeline without asking for a spreadsheet
- Small enough to ship in weeks, not months
<!-- /beforecode:goals -->

## Non-goals

<!-- beforecode:out-of-scope 5b5f991a -->
- Native mobile apps
- Marketing automation and email campaigns
- AI lead scoring
- Accounting, invoices, tax and payments
- Subscription billing
- Marketplace integrations
- Sales territories and teams inside a company
- Import and export screens
<!-- /beforecode:out-of-scope -->

## Users and Personas

<!-- beforecode:users 3196034d -->
- Owner: runs the business and wants to see the pipeline and the expected money
- Admin: sets up people, sources, tags and pipeline stages
- Manager: leads the sales team and looks for overdue follow-ups and stuck deals
- Sales rep: creates leads, calls them, follows up and converts them
- Viewer: only reads the dashboard and the lists
<!-- /beforecode:users -->

## Functional Requirements

<!-- beforecode:features-table 55878539,5e163a61,934c7f21,2486b57b,c84571a4,90762d44,95528e2b,2c6322bd,7491d5a1,2f719334,ae5e9a0a,4e049aa4,2295d299,c64cf8f5,fde0016c -->
| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| FR-001 | Sign in and see only the data of your own organization | Must | A person who signs up creates an organization and becomes its owner. No page, link or search shows a record of another organization |
| FR-002 | Invite people and give each one a role | Must | An owner or admin invites with a name, an email and a role, and the person signs in with that link. Deactivating somebody asks for a new owner for their leads and deals |
| FR-003 | Roles limit what each person can see and change | Must | Every row of the permission matrix is true, also when the API is called directly. A sales rep gets "not found" for a lead of somebody else |
| FR-004 | Create and edit leads | Must | A name and a phone number are enough. A wrong field shows its message beside it, and the typed text stays when saving fails |
| FR-005 | Stop a second lead with the same phone number | Must | The number is refused in any spelling, such as with spaces or without the country code. The message links to the existing lead when the person may see it |
| FR-006 | Give a lead to another owner | Must | A new lead belongs to its creator. Only a manager, admin or business owner gives it to somebody else, and the timeline shows the old and the new owner. A deal moves with its lead |
| FR-007 | Search, filter and sort the lead list | Must | Search finds name, phone and email. Filters: owner, status, source, tag, overdue, archived. Sorting: created, value, next follow-up. Pages of 25, 50 or 100 |
| FR-008 | Lead page with contact details and a timeline | Must | The page shows contact, status, source, tags, value, owner, next follow-up, the linked deal, and the timeline with the newest entry first |
| FR-009 | Add notes and calls to a lead | Must | The entry appears with its author and time without a reload. It cannot be changed later, so a correction is a new entry |
| FR-010 | Schedule follow-ups and show the overdue ones | Must | A follow-up has a day, a time and a note. After its time it is marked overdue in the lead list and on the follow-up screen. A lead without one shows "No next step" |
| FR-011 | Convert a lead into a deal | Must | Only a qualified lead can be converted. The deal keeps its source, owner and value, the lead and its timeline stay, and a second try opens the existing deal |
| FR-012 | Move a deal through the pipeline stages | Must | A new stage is saved at once and is still there after a reload. The timeline shows the old and the new stage |
| FR-013 | Archive and restore a lead | Must | An archived lead leaves the list, the search and the dashboard, and a linked deal stays. A manager, admin or business owner brings it back with its timeline |
| FR-014 | Dashboard with pipeline totals and overdue follow-ups | Must | It shows number and value of deals per open stage, overdue follow-ups, deals without a move for 14 days, and deals that close within 30 days. A sales rep sees own numbers |
| FR-015 | Settings for sources, tags and stages | Should | An owner or admin adds, renames, sorts and hides values. A hidden value stays on old records and is gone from forms |
<!-- /beforecode:features-table -->

## Non-functional Requirements

<!-- beforecode:answer-limits 0227feec -->
- The lead list loads in under 3 seconds with 1,000 leads
- Search and filters answer in under 2 seconds
- Nobody can ever read the data of another company
<!-- /beforecode:answer-limits -->

| ID | Requirement | Target |
|---|---|---|
| NFR-001 | Lead list with 1,000 leads, 50 per page | Loads in under 3 seconds |
| NFR-002 | Search and filters with 1,000 leads | Answer in under 2 seconds |
| NFR-003 | Separate companies | Every business table has row-level security, the view `leads_masked` has its own filter, and a test tries to cross each of them |
| NFR-004 | Checked input | Every route that writes uses a Zod schema and refuses unknown fields |
| NFR-005 | Saving a lead on a normal connection | Under 3 seconds |
| NFR-006 | Accessibility | Every core flow works with the keyboard only |
| NFR-007 | Browsers | Latest Chrome, Edge and Safari, and Chrome on Android, from 375 px width |
| NFR-008 | Audit log | Every change of owner, status, stage or role, and every archive and restore, is kept for 12 months with the person, the time, the old and the new value |

## Edge Cases

- Double click on Save: the button is off while saving, and the phone number can exist only once.
- Connection lost while saving: the form keeps its text and offers "Try again".
- Session ended: the person signs in again and lands on the same page.
- No permission: the message says that the action is not allowed, and does not name the record.
- The last owner of an organization: cannot be deactivated or lose the role.
- A lead that is lost or archived: its open follow-ups no longer count as overdue.

## Success Metrics

<!-- beforecode:answer-metric 61ed7c1d -->
- A sales rep creates a lead and plans its follow-up in under one minute
- A manager finds all overdue follow-ups without exporting anything
<!-- /beforecode:answer-metric -->

The time of the first one runs from opening the lead form to saving the follow-up. The form sends the moment it was opened, and the `created` entry of the timeline keeps it. The second one is watched in the pilot: the manager gets the question and has to find the answer on the screen.

## Record Lifecycle

| State | Starts when | Who may change it | Next states |
|---|---|---|---|
| Lead: new | It is created | The person who works on it, a manager, admin or business owner | contacted, qualified, lost |
| Lead: contacted | Somebody reached the person | The same | qualified, lost |
| Lead: qualified | There is a real need and a budget | The same | converted, lost |
| Lead: converted | It became a deal, never by hand | Nobody. Only its owner can still change | None, the deal goes on |
| Lead: lost | A reason is chosen: no interest, no budget, wrong number, duplicate, other | The same | contacted, when the person comes back |
| Deal: open | The lead is converted | The person who works on it, a manager, admin or business owner | Any stage, won, lost |
| Deal: won or lost | The deal gets that stage | The same | Back to an open stage, and the timeline shows it |

- The owner of a record leaves the team: whoever deactivates the person picks a new owner, and all leads and deals move in one step.
- Two records are the same customer: this can only happen with two phone numbers. One lead is set to lost with the reason "duplicate". Merging is not in v1.
- Two people edit one record at the same time: the second save is refused and shows the newer version, so nothing is overwritten in silence.
- Deleted for good, or only hidden: only hidden, with the archive. When a person asks to be deleted by law, the tech lead does it in the database and writes it down.

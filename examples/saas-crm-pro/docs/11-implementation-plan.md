# Implementation Plan

## Goal

After ten weeks, one pilot company works with its real leads in production, and every P0 test passes.

## Phases

| Phase | Outcome | Tasks | Done when |
|---|---|---|---|
| 1. Foundation, weeks 1 and 2 | People sign up and invite others, and access rules are tested | BP-001 to BP-005, BP-019 | TC-001, TC-002 and TC-004 pass, and so do the access tests of BP-003 |
| 2. Leads, weeks 3 to 5 | A sales rep works a whole day with leads and follow-ups | BP-006 to BP-011 | TC-005 to TC-016 pass |
| 3. Deals, weeks 6 and 7 | Leads become deals, a manager uses the dashboard, and an admin changes the lists | BP-012 to BP-015 | TC-017 to TC-023, TC-025 and TC-026 pass |
| 4. Pilot, weeks 8 to 10 | The pilot company has its old leads in the product | BP-016 to BP-018 | TC-003 and TC-024 pass, then all P0 tests pass on staging, and the import numbers match |

Phases 1 to 3 also run TC-003, but only for the rows of the permission matrix that are built by then.

## Task Table

| ID | Task | Requirement | Depends on | Owner | Status |
|---|---|---|---|---|---|
| BP-001 | Set up the app, a local Supabase, staging, and the commands of the project context | N/A | None | Tech lead | To do |
| BP-002 | Write the migrations for all tables, constraints and indexes, and the seed data | FR-001, FR-004, FR-005 | BP-001 | Coding agent | To do |
| BP-003 | Write the access policies, the view `leads_masked` with its own filter, and one access test per role for every table and for the view | FR-001, FR-003 | BP-002 | Coding agent | To do |
| BP-004 | Build sign-up with the company details, sign-in and password reset | FR-001 | BP-003 | Coding agent | To do |
| BP-005 | Build invitations and changing a role | FR-002, FR-003 | BP-004 | Coding agent | To do |
| BP-006 | Build the lead form with checked input and the duplicate check | FR-004, FR-005 | BP-004 | Coding agent | To do |
| BP-007 | Build the lead list with search, filters, sorting and pages | FR-007 | BP-006 | Coding agent | To do |
| BP-008 | Build the lead page, the timeline, notes and calls, and the triggers that write entries | FR-008, FR-009 | BP-006 | Coding agent | To do |
| BP-009 | Build follow-ups, the follow-up screen and the overdue marks | FR-010 | BP-007, BP-008 | Coding agent | To do |
| BP-010 | Build changing the owner of a lead and its deal, and deactivating a person with a new owner for their records | FR-002, FR-006 | BP-005, BP-008 | Coding agent | To do |
| BP-011 | Build archive and restore | FR-013 | BP-007, BP-008 | Coding agent | To do |
| BP-012 | Build the conversion as one database function | FR-011 | BP-008 | Coding agent | To do |
| BP-013 | Build the pipeline by stage. A stage is changed with a menu, and dragging comes later | FR-012 | BP-012 | Coding agent | To do |
| BP-014 | Build the dashboard | FR-014 | BP-009, BP-013 | Coding agent | To do |
| BP-015 | Build the settings for sources, tags and stages | FR-015 | BP-005 | Coding agent | To do |
| BP-016 | Write the import script and try it with the test file | FR-004, FR-005 | BP-008 | Coding agent | To do |
| BP-017 | Run the full QA plan on staging and repair every P0 | N/A | BP-010, BP-011, BP-014, BP-015, BP-016, BP-019 | Tester | To do |
| BP-018 | Set up production and mail, try a restore, import the spreadsheet and start the pilot | N/A | BP-017 | Tech lead | To do |
| BP-019 | Write the triggers of the audit log and the daily clean-up after 12 months | NFR-008 | BP-002 | Coding agent | To do |

## Risks and Dependencies

- BP-003 comes before the first screen. Access rules that are added later always miss a table.
- BP-015 and TC-023 can move to the start of phase 4, because every organization starts with default lists. They cannot come after BP-017, because TC-003 also tries the rows for sources, tags and stages.
- BP-018 needs a mail account and the spreadsheet of the pilot company. The product owner asks for both in week 6.
- No coding agent touches production or real leads. The tech lead does BP-018 by hand.

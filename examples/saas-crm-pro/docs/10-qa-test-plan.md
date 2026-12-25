# QA Test Plan

## Objective

These workflows must work in every release:

<!-- beforecode:answer-critical cd58b098 -->
- Sign in and stay inside your own organization
- Create a lead, with the duplicate check
- Plan a follow-up and see when it is overdue
- Convert a lead without losing its owner, source or value
- Archive a lead and restore it
<!-- /beforecode:answer-critical -->

## Scope

- In scope: every requirement of the PRD, the permission matrix, the speed limits and the import script.
- Out of scope: load tests above 10,000 leads per organization, and browsers that NFR-007 does not name.

## Test Cases

P0 stops the release. P1 can wait when the product owner agrees in writing.

| ID | Requirement | Scenario | Expected Result | Priority |
|---|---|---|---|---|
| TC-001 | FR-001 | Sign up, enter the company details, sign out and in again | The person is the owner of the new organization, its country and currency are saved, and the default lists are there | P0 |
| TC-002 | FR-001, FR-003, NFR-003 | Straight against the database, as each role of company A and as a deactivated person: read and write every business table and the view `leads_masked`. Try the rows of company B, and those of company A that the role may not see | No row comes back, and every write is refused. The view refuses every write | P0 |
| TC-003 | FR-003 | Try every row of the permission matrix with each role through the API | Only what the matrix allows works | P0 |
| TC-004 | FR-002 | An admin invites a sales rep, and then tries to invite an owner | The sales rep signs in with the link. The second invitation is refused | P0 |
| TC-005 | FR-002, FR-006 | Deactivate a sales rep with five leads and pick a new owner | The next request of the sales rep fails, and all five leads have the new owner | P0 |
| TC-006 | FR-004 | Create a lead with a name and a phone number only | It is in the list with status new, and its owner is the creator | P0 |
| TC-007 | FR-004 | Save a lead without a phone number and with a wrong email | Both messages stand beside their fields, and the typed text stays | P0 |
| TC-008 | FR-004 | Two people open one lead, change it and save | The second save is refused and shows the newer version | P1 |
| TC-009 | FR-001, FR-004, NFR-004 | Create a lead through the API with the `organizationId` of company B | The unknown field is refused, and nothing is saved | P0 |
| TC-010 | FR-005 | Enter an existing number with spaces and without the country code, as a manager and as a sales rep who may not see that lead | Both are refused. Only the manager gets a link to the lead | P0 |
| TC-011 | FR-006 | A manager gives a lead to another person. A sales rep tries the same through the API | The timeline shows the old and the new owner. The sales rep gets `FORBIDDEN` | P0 |
| TC-012 | FR-007 | Search by name, phone and email, combine two filters, sort by each field, open page 2 | The results match the seed data, and the address repeats them in a new tab | P1 |
| TC-013 | FR-007, NFR-001, NFR-002 | Measure the list, one search and one filter with 1,000 leads | Under 3 seconds for the list, under 2 seconds for the others | P0 |
| TC-014 | FR-008, FR-009 | Add a note and a call on the lead page | Both are on top of the timeline, with author and time, without a reload | P0 |
| TC-015 | FR-010 | Plan a follow-up for two minutes from now, wait, then complete it | It becomes overdue in the list and on the follow-up screen, and leaves both when it is done | P0 |
| TC-016 | FR-010 | Archive a lead that has an overdue follow-up | It leaves the overdue part of the follow-up screen | P1 |
| TC-017 | FR-011 | Convert a qualified lead worth 25,000 | The deal has the same source, owner and value. The lead is converted and keeps its timeline | P0 |
| TC-018 | FR-011 | Convert the same lead twice, also with a double click, and convert a new lead | There is one deal, the second try opens it, and the new lead is refused | P0 |
| TC-019 | FR-012 | Move a deal to another stage and reload the page | The new stage stays, and the timeline shows both stages | P0 |
| TC-020 | FR-013 | Archive a lead that has a deal, then restore it | It leaves the list and the search, the deal stays, and the lead comes back with its timeline | P0 |
| TC-021 | FR-013 | A sales rep archives an own lead and tries to restore it. Then anybody sends `DELETE` for a lead | Archiving works, restoring and deleting are refused | P0 |
| TC-022 | FR-014 | Open the dashboard as a manager and as a sales rep with the seed data | The deals per stage, overdue follow-ups, stuck deals and closing deals match the seed data. The sales rep sees own numbers only | P0 |
| TC-023 | FR-015 | Hide a source that ten leads use | It is gone from the form, and the ten leads still show it | P1 |
| TC-024 | FR-004, FR-005 | Import the test file with 20 rows: 3 duplicates and 2 mistakes | 15 leads, 3 notes, a list with 2 rows, and an undo that removes all of it | P0 |
| TC-025 | NFR-008 | Change the owner and the status of a lead, the stage of a deal and the role of a person. Archive and restore a lead. Then run the clean-up with one more entry that is 13 months old | The audit log has one entry for each of the six changes, with the person, the time, the old and the new value. It has no phone number, email or note. Only the old entry is gone | P0 |
| TC-026 | FR-006 | A manager gives a lead that has a deal to another sales rep | The deal has the new owner too. That person opens both, with the phone number and the timeline. The sales rep who had them gets `NOT_FOUND` | P0 |

TC-003 grows with the product. Each phase runs it for the rows of the matrix that exist by then, and phase 4 runs all of them.

## Manual Checks

<!-- beforecode:answer-manual 92f661b0 -->
- A real sales rep adds the first lead on a phone in under one minute
- Every core screen works with the keyboard only
- The invitation and password mails arrive in a real inbox
- The numbers on the dashboard match a count by hand
<!-- /beforecode:answer-manual -->

The tester does this on staging with one account per role, on an Android phone and in the latest Safari. The first check needs a sales rep who has not seen the product before.

## Test Data and Environments

- The seed creates two companies. Company A has 100 leads, 20 deals and one person per role. Company B has 1,000 leads for the speed tests.
- All names are invented, all phone numbers come from the range reserved for examples, and all emails end with `example.com`.
- Automatic tests run against a local Supabase on every change. The full plan runs on staging before a release.

## Exit Criteria

- Every P0 test passes on staging, and every open P1 has a written decision.
- The release stops when one row of another company is readable, or when a conversion loses the owner, the source or the value.
- The release stops when a speed limit is missed by more than half. A smaller miss needs a task with a date.
- The release note names the passed and failed tests, the browsers, the known problems, and has screenshots of the core screens.

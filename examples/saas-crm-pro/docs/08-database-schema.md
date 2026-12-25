# Database Schema

## Overview

Supabase Postgres. Every business table has an `organization_id`, and row-level security compares it with the profile of the signed-in person. Ids are `uuid`, times are `timestamptz` in UTC, and the browser shows them in the time zone of the person.

## Entities

<!-- beforecode:answer-data d9ac2cdf -->
- Stored: organizations, people with their role, leads, their timeline, deals, and the lists of sources, tags and stages
- Protected: names, phone numbers, email addresses and notes of leads
- Exported: nothing in v1. Later only owners and admins may export, and every export is recorded
- Audited: changes of owner, status, stage and role, archive and restore, kept for 12 months. In v1 only the tech lead reads these entries, in the database
<!-- /beforecode:answer-data -->

| Table | Purpose |
|---|---|
| `organizations` | The companies that use the product |
| `profiles` | People, with their organization and role |
| `leads` | People who may become customers |
| `activities` | The timeline of a lead |
| `deals` | Sales chances that came from a lead |
| `lead_sources`, `pipeline_stages`, `tags` | Lists that an admin can change |
| `lead_tags` | Which lead has which tag |
| `audit_log` | Sensitive changes, kept for 12 months |

## Table Definitions

`id` and `created_at` are in every table except `lead_tags`. `organization_id` is in every table except `organizations`. All three are required and not repeated below.

### organizations

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | text | yes | |
| `country` | text | yes | Two letters, such as US. Completes a phone number without a country code |
| `currency` | text | yes | Three letters, such as USD |

The first owner enters all three at sign-up, and v1 has no setting to change them. While there is no deal yet, the tech lead can correct a mistake in the database.

### profiles

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | uuid | yes | The same as the id in Supabase Auth |
| `full_name` | text | yes | Entered at sign-up, or by the person who sends the invitation |
| `role` | text | yes | owner, admin, manager, sales_rep, viewer |
| `is_active` | boolean | yes | `false` ends the access with the next request |

### leads

| Field | Type | Required | Notes |
|---|---|---|---|
| `owner_id` | uuid | yes | Points to `profiles` |
| `name` | text | yes | |
| `phone` | text | yes | Saved as `+` and digits only |
| `email` | text | no | |
| `source_id` | uuid | yes | Points to `lead_sources`. The default is "manual" |
| `status` | text | yes | new, contacted, qualified, converted, lost |
| `lost_reason` | text | if lost | no_interest, no_budget, wrong_number, duplicate, other |
| `value` | numeric(12,2) | no | Estimated value, 0 or more |
| `next_follow_up_at` | timestamptz | no | The earliest open follow-up, set by a trigger |
| `archived_at` | timestamptz | no | Empty means active |
| `import_id` | uuid | no | Set only by the import script |
| `updated_at` | timestamptz | yes | Also detects two people editing at once |

### activities

| Field | Type | Required | Notes |
|---|---|---|---|
| `lead_id` | uuid | yes | Points to `leads` |
| `actor_id` | uuid | yes | Who did it |
| `type` | text | yes | By people: note, call, follow_up. By triggers: created, status_change, owner_change, stage_change, converted, archived, restored. A task is a follow-up |
| `body` | text | for a note | The text |
| `due_at` | timestamptz | for a follow-up | Overdue when it is past and `completed_at` is empty |
| `completed_at` | timestamptz | no | |
| `metadata` | jsonb | no | The old and the new value of a change. For `created`, the time when the form was opened |

### deals

| Field | Type | Required | Notes |
|---|---|---|---|
| `lead_id` | uuid | yes | Unique, so a lead has one deal |
| `owner_id` | uuid | yes | Always the owner of the lead. A trigger changes both together |
| `source_id` | uuid | yes | Copied from the lead |
| `stage_id` | uuid | yes | Points to `pipeline_stages` |
| `value` | numeric(12,2) | yes | Copied from the lead, and asked for when the lead has none |
| `expected_close_date` | date | no | |
| `stage_changed_at` | timestamptz | yes | A deal that has not moved for 14 days is stuck |
| `updated_at` | timestamptz | yes | |

### Lists and audit log

| Field | Type | Required | Notes |
|---|---|---|---|
| `lead_sources.name` | text | yes | Starts with website, referral, phone, chat, manual |
| `tags.name` | text | yes | Starts empty |
| `pipeline_stages.name` | text | yes | Starts with new, qualified, proposal, negotiation, won, lost |
| `pipeline_stages.kind` | text | yes | open, won or lost, so that totals survive a new name |
| `pipeline_stages.position` | integer | yes | The order in the pipeline |
| `is_hidden`, in all three lists | boolean | yes | Hidden values stay on old records |
| `audit_log.actor_id` | uuid | yes | Who did it |
| `audit_log.event` | text | yes | Such as `lead.owner_changed` or `profile.role_changed` |
| `audit_log.record_id` | uuid | yes | The record that changed |
| `audit_log.before`, `audit_log.after` | jsonb | yes | Only the changed field, never a phone number, an email or a note |

## Relationships

```text
organizations 1 → many  profiles, leads, deals, lists
profiles      1 → many  leads and deals, as owner
leads         1 → many  activities
leads         1 → 0..1  deals
leads      many ↔ many  tags, through lead_tags
```

- Nothing is deleted with its parent. Every foreign key uses `on delete restrict`.
- Two connected records always have the same `organization_id`. The foreign keys include it.

## Indexes and Constraints

- Unique: `leads(organization_id, phone)` and `deals(lead_id)`.
- Lead list: `leads(organization_id, ...)` with `owner_id`, `status`, `source_id`, `next_follow_up_at`, `archived_at` and `created_at`.
- Search: a trigram index on `leads.name`, `leads.phone` and `leads.email`. Full-text search is not needed.
- Timeline: `activities(organization_id, lead_id, created_at)`.
- Pipeline: `deals(organization_id, stage_id)`.
- Every organization keeps at least one open stage, exactly one won stage and exactly one lost stage.
- A viewer has no policy on `leads` and reads the view `leads_masked`, which shows the last four digits of a phone number and no email address.
- `leads_masked` runs with the rights of its creator, because a viewer could not read anything through it otherwise. So the policies of `leads` do not protect it, and it must filter by itself: rows come back only for an active viewer, and only from the organization of that viewer. It is a `security_barrier` view, and people get the right to select from it, nothing else.
- Nobody has a policy on `audit_log`. Triggers write it with the rights of their creator, and a daily job in the database deletes entries that are older than 12 months.

## Data Import and Migration

- Comes from: the lead spreadsheet of the pilot company, one sheet with about 800 rows.
- Old column to new field, and what is left behind: Customer → `name`, Mobile → `phone`, Mail → `email`, From → `source_id`, Seller → `owner_id`, State → `status`, Amount → `value`, Remarks → first note. The row colour and the old number are left behind.
- Duplicates are found by: the phone number in its saved form. The first row becomes the lead, and the others become notes on it.
- A row with a mistake: is not imported. It goes into a list with its row number and the reason, and the pilot company corrects it.
- The numbers that must match before and after: rows in the sheet = leads + duplicates + refused rows, and the sum of Amount for the imported rows.
- Undo a bad import by: removing everything with that `import_id`, on the same day and before anybody works with it.
- The old system is closed for edits on: the evening of the import. The spreadsheet stays readable for three months.

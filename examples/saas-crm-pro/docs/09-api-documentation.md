# API Documentation

## Overview

Route handlers of the Next.js app. Only our own pages call them, so there is no public API and no version number in v1. All bodies are JSON.

## Authentication

Supabase Auth keeps the session in a cookie. Every handler reads the person from it, loads the active profile and works with the rights of that person. A request never says which organization it means, and an unknown field such as `organizationId` is refused.

## Endpoints

| Method | Path | Purpose | Who may call it |
|---|---|---|---|
| POST | `/api/organizations` | Create an organization with its default lists. The caller becomes its owner | Signed in, without an organization |
| GET | `/api/leads` | List, search and filter leads | Everybody, see the permission matrix |
| POST | `/api/leads` | Create a lead | All but viewers |
| GET | `/api/leads/:id` | One lead with its timeline and deal | All but viewers |
| PATCH | `/api/leads/:id` | Change fields, status or owner. A deal gets the new owner too | All but viewers. The field `ownerId` only owner, admin, manager |
| POST | `/api/leads/:id/archive` | Archive | All but viewers |
| POST | `/api/leads/:id/restore` | Bring it back | Owner, admin, manager |
| POST | `/api/leads/:id/convert` | Make a deal from a qualified lead | All but viewers |
| POST | `/api/leads/:id/activities` | Add a note, a call or a follow-up | All but viewers |
| GET | `/api/follow-ups` | Overdue, today, later or done | All but viewers |
| POST | `/api/follow-ups/:id/complete` | Mark as done | All but viewers |
| GET | `/api/deals` | The pipeline by stage | Everybody |
| PATCH | `/api/deals/:id` | Change stage, value or close date | All but viewers |
| GET | `/api/dashboard` | Totals and lists of the dashboard | Everybody, a sales rep gets own numbers |
| GET | `/api/lists` | Sources, tags, stages and the currency for forms | Everybody |
| POST, PATCH | `/api/sources`, `/api/tags`, `/api/stages` | Add, rename, sort, hide | Owner, admin |
| GET | `/api/people` | Names and roles | Everybody |
| POST | `/api/people/invite` | Create the profile and send an invitation | Owner, admin |
| PATCH | `/api/people/:id` | Correct the name, change the role, or deactivate | Owner, admin |

A sales rep can use these paths only for own leads and deals. For all others the answer is `NOT_FOUND`.

## Example Request and Response

`POST /api/leads`

```json
{
  "name": "Test Lead One",
  "phone": "(202) 555-0143",
  "email": "lead.one@example.com",
  "sourceId": "6f1c0b1e-0000-4000-8000-000000000001",
  "value": 25000,
  "tagIds": [],
  "formOpenedAt": "2026-03-02T09:14:05Z"
}
```

Answer `201`:

```json
{
  "ok": true,
  "data": {
    "id": "0d9a7c52-0000-4000-8000-000000000002",
    "phone": "+12025550143",
    "status": "new",
    "ownerId": "a41be7d0-0000-4000-8000-000000000003",
    "updatedAt": "2026-03-02T09:14:31Z"
  }
}
```

The same number again, answer `409`:

```json
{
  "ok": false,
  "error": {
    "code": "DUPLICATE_LEAD",
    "message": "This phone number already belongs to a lead.",
    "leadId": "0d9a7c52-0000-4000-8000-000000000002"
  }
}
```

`leadId` is there only when the person may see that lead.

Fields of the requests that are not a plain copy of the table:

| Request | Fields |
|---|---|
| `POST /api/organizations` | `name`, `country`, `currency` and `fullName` of the caller. All are required |
| `POST /api/people/invite` | `fullName`, `email` and `role`. All are required |
| `PATCH /api/people/:id` | `fullName`, `role`, or `isActive: false` together with `newOwnerId` |
| `POST /api/leads/:id/convert` | `value`, `stageId` of an open stage, and `expectedCloseDate`, which is optional |

## Errors

| Code | Meaning | What the caller should do |
|---|---|---|
| 400 `VALIDATION_ERROR` | A field is missing, wrong or unknown. `fieldErrors` names each one | Show the message beside the field |
| 401 `NOT_SIGNED_IN` | No session, or the person was deactivated | Open the sign-in page |
| 403 `FORBIDDEN` | The role does not allow this action | Say so, and do not try again |
| 404 `NOT_FOUND` | No such record, or not for this person. Both look the same on purpose | Offer the way back to the list |
| 409 `DUPLICATE_LEAD` | The phone number exists already | Link to the lead when `leadId` is there |
| 409 `NOT_QUALIFIED` | The lead is not qualified yet | Offer to change the status |
| 409 `ALREADY_CONVERTED` | The lead has a deal. `dealId` names it | Open that deal |
| 409 `CHANGED_MEANWHILE` | `updatedAt` is older than the saved record | Load the record again and show both versions |
| 500 `SERVER_ERROR` | Something failed on our side | Keep the form and offer "Try again" |

## Pagination and Filtering

`GET /api/leads?q=0143&status=new,contacted&sort=nextFollowUpAt&page=1&size=50`

- `size`: 25, 50 or 100. The default is 50.
- `sort`: `createdAt`, `value` or `nextFollowUpAt`, with `-` in front for the other direction.
- `q`: at least 2 characters, found in name, phone and email. A viewer can search by name only.
- Filters: `owner`, `status`, `source`, `tag`, `overdue=true`, `archived=true`. Without the last one, archived leads never appear, not even in a search.
- The answer has `total`, so the page can show how many leads were found.

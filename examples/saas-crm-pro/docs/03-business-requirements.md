# Business Requirements

## Business Objective

<!-- beforecode:goals ff22e5b4 -->
- Every lead is visible, has an owner and has a next step
- Fewer follow-ups are missed
- Managers see the pipeline without asking for a spreadsheet
- Small enough to ship in weeks, not months
<!-- /beforecode:goals -->

Give small service businesses one shared place for leads and deals, so that no inquiry is lost and a manager sees the state of sales without asking anybody. The first version proves this with one pilot company.

## Stakeholders

| Stakeholder | Responsibility |
|---|---|
| Product owner | Decides the scope and answers open questions |
| Tech lead | Owns the architecture, reviews every change, looks after production |
| Sales manager of the pilot company | Tries each phase and says what blocks daily work |
| Tester | Runs the QA plan and signs the release |

## Business Rules

"Owner of a lead" is the person who works on it. "Business owner" is the role Owner.

- BR-001: Every business record belongs to exactly one organization.
- BR-002: A lead needs a name and one phone number. Email is optional.
- BR-003: A phone number exists once per organization, archived leads included. A shared email address is allowed, because colleagues often use one.
- BR-004: A lead has exactly one owner, who is active and not a viewer. A new lead belongs to the person who creates it, unless a manager, admin or business owner picks another person.
- BR-005: Only a manager, admin or business owner gives a lead to another person. Its deal always moves with it, so both have the same owner.
- BR-006: Only a qualified lead becomes a deal, and only once. Source, owner and value are copied. The lead and its timeline stay.
- BR-007: Nobody can delete a lead, a deal or a timeline entry in the product. A lead is archived and can be restored.
- BR-008: A change of owner, status, stage or role is recorded, and so is every archive and restore. The timeline shows it for leads and deals. The audit log keeps all of it for 12 months, and only the tech lead reads it.
- BR-009: A viewer never changes anything.
- BR-010: An organization works in one currency, so that totals can be added up.

## KPIs

<!-- beforecode:answer-metric 61ed7c1d -->
- A sales rep creates a lead and plans its follow-up in under one minute
- A manager finds all overdue follow-ups without exporting anything
<!-- /beforecode:answer-metric -->

The business watches these numbers during the pilot:

- Time to create a lead and plan its follow-up: median under one minute.
- Active leads with a next step: at least 90% in week 4 of the pilot.
- Open follow-ups that are overdue: under 10% in week 4 of the pilot.

## Risks

- A weak access rule shows one company the data of another. The rules are written before any real data exists, and a test tries to break each one (TC-002).
- The scope grows into a big CRM. New wishes go to the list for v1.1, and AGENTS.md tells coding agents what not to build.
- The team keeps its spreadsheet. The old leads are imported on day one, and the spreadsheet is closed for edits.
- The duplicate rule blocks a real customer. Only the phone number counts, and the message says which lead has it.

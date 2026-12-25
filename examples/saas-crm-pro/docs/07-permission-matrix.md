# Permission Matrix

## Roles

<!-- beforecode:answer-users 3196034d -->
- Owner: runs the business and wants to see the pipeline and the expected money
- Admin: sets up people, sources, tags and pipeline stages
- Manager: leads the sales team and looks for overdue follow-ups and stuck deals
- Sales rep: creates leads, calls them, follows up and converts them
- Viewer: only reads the dashboard and the lists
<!-- /beforecode:answer-users -->

A person has one role in one organization. Somebody who is not signed in, or was deactivated, gets nothing. There is no role for support staff in v1.

## Access Rules

"Own" means that the lead or deal belongs to this person. The role Owner is the business owner.

| Resource | Role | View | Create | Update | Delete |
|---|---|---|---|---|---|
| Leads | Owner, Admin, Manager | All | Yes, for any owner | All, with the owner. Archive and restore | Never |
| Leads | Sales rep | Own | Yes, for themselves | Own, without the owner. Archive, but not restore | Never |
| Leads | Viewer | All, phone and email masked | No | No | Never |
| Timeline: notes, calls, follow-ups | Owner, Admin, Manager | All | Yes | Complete a follow-up. Text cannot be changed | Never |
| Timeline: notes, calls, follow-ups | Sales rep | On own leads | On own leads | Complete a follow-up on own leads | Never |
| Timeline: notes, calls, follow-ups | Viewer | No | No | No | Never |
| Deals | Owner, Admin, Manager | All | By converting a lead | All, with the owner | Never |
| Deals | Sales rep | Own | By converting an own lead | Own, without the owner | Never |
| Deals | Viewer | All | No | No | Never |
| Dashboard | Owner, Admin, Manager, Viewer | Whole organization | No | No | No |
| Dashboard | Sales rep | Own numbers | No | No | No |
| Sources, tags, stages | Owner, Admin | All | Yes | Rename, sort, hide | Never |
| Sources, tags, stages | Manager, Sales rep, Viewer | In forms and filters | No | No | Never |
| People and roles | Owner | All | Invite with any role | Any role, deactivate | Never |
| People and roles | Admin | All | Invite managers, sales reps and viewers | The same three roles, deactivate | Never |
| People and roles | Manager, Sales rep, Viewer | Names and roles | No | No | Never |
| Audit log | Owner, Admin | All | Only the database writes it | Never | After 12 months, by the database |

Hiding a button is not a rule. The server and the database refuse the action too, and TC-003 tries every row of this table.

## Approval Rules

- In the product: nothing needs a second person, because a team of five would get stuck.
- In development: a change of an access policy, and every migration on production, needs the tech lead.

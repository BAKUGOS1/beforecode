# UX Flows

## Primary Journey

<!-- beforecode:answer-first-action 5d3f7b11 -->
Add the first lead with a name and a phone number, and plan its follow-up.
<!-- /beforecode:answer-first-action -->

1. Open the invitation, choose a password and land on the empty lead list.
2. Press "New lead". The form opens in a drawer, and the cursor is in the name field.
3. Enter a name and a phone number.
4. Press "Save and plan follow-up". The lead page opens with the date field ready. If the number exists already, nothing is saved, and the form says so beside the field.
5. Choose the day and the time, write a short note and save. The lead shows its next step in the list.

The first person of a company signs up before that:

1. Enter an email and a password. The product opens at once, without a confirmation mail.
2. Enter your name, the company name, the country and the currency. The country suggests the currency, and a note says that both are fixed later.
3. Land on the empty lead list. Whoever stops before step 2 is finished comes back to it at the next sign-in.

Later, the same lead becomes a deal:

1. Open the lead, set the status to qualified and press "Convert to deal".
2. Check the value, the stage and the expected close date, then confirm.
3. The lead page shows the new deal, and the lead stays where it was.

## Entry Points

- The invitation mail, for everybody but the first person.
- Sign-up, for the person who creates the organization.
- A link to a lead or a filtered list from a colleague.

## Screens

<!-- beforecode:answer-screens 1e33f48e -->
Lead list, lead page, follow-ups, pipeline, dashboard and settings.
<!-- /beforecode:answer-screens -->

| Screen | Purpose | Key Actions |
|---|---|---|
| Lead list | Find a lead. A sales rep starts with own active leads, next follow-up first | Search, filter, sort, new lead, open |
| Lead page | Everything about one lead, at its own address | Edit, note, call, follow-up, convert, archive, change owner |
| Follow-ups | What to do now: overdue, today, later, done | Complete, open the lead |
| Pipeline | All open deals by stage | Change stage, value and close date |
| Dashboard | Totals per stage, overdue follow-ups, deals without a move for 14 days, deals that close within 30 days | Open the list behind a number |
| Settings | People, sources, tags, stages | Invite with name, email and role, change role, deactivate, add, rename, sort, hide |

The lead list shows search, owner and status. The other filters are behind "More filters", because a small team gets lost in a wall of them. The dashboard uses numbers and tables. Charts, a separate report screen and actions on many leads at once are not in v1.

## Empty, Error, and Loading States

- Empty: a new organization sees "Add your first lead" with the button. A list without results offers "Clear filters". A dashboard without deals says when numbers will appear.
- Error: a wrong field has its message beside it. A duplicate shows the existing lead, or "Ask your manager" when the person may not see it. A failed save keeps the text and offers "Try again".
- Loading: lists show grey rows of the same height, so nothing jumps. A button that saves is off until the answer arrives.

## Mobile Behavior

From 375 px on, the lead list becomes cards with name, status, next step and a call button. Filters move into a panel, and the pipeline shows one stage at a time. A sales rep must be able to do the whole primary journey on a phone. Settings may need a bigger screen.

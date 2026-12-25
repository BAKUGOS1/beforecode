# Project Types

`beforecode start` guesses the type from the idea, and `--type` chooses it. The type decides which documents a plan must have.

| Type | Best for | Documents |
|---|---|---|
| `small` | Prototype or small app | project-brief, prd, build-plan, qa-test-plan |
| `portfolio` | Portfolio or personal website | project-brief, ux-flows, ui-system, build-plan, qa-test-plan |
| `saas` | Multi-user SaaS product | project-brief, research-report, prd, ux-flows, trd, database-schema, api-documentation, permission-matrix, qa-test-plan, implementation-plan, deployment-plan |
| `crm` | CRM, ERP, or operations system | business-requirements, research-report, prd, trd, permission-matrix, database-schema, api-documentation, qa-test-plan, implementation-plan |
| `ecommerce` | Store or marketplace | project-brief, research-report, business-requirements, prd, ux-flows, trd, database-schema, api-documentation, permission-matrix, qa-test-plan, implementation-plan, deployment-plan |
| `mobile` | Mobile application | project-brief, prd, ux-flows, trd, api-documentation, permission-matrix, qa-test-plan, implementation-plan, deployment-plan |
| `ai-agent` | Tool-using or autonomous AI agent | project-brief, research-report, prd, agent-design, trd, permission-matrix, evaluation-plan, qa-test-plan, implementation-plan, deployment-plan |
| `opensource` | Public library, CLI, or developer tool | project-brief, prd, trd, build-plan, qa-test-plan, deployment-plan |

`beforecode start` also creates the project context and the open questions. `beforecode init` creates only the documents in the table.

Every type has a table for its requirements, its tests and its tasks, so `beforecode trace` works for all of them. The requirements of a portfolio are in its project brief, and those of the other types in the PRD.

Add any other document with `beforecode add <template>`, and see all of them with `beforecode list templates`.

To see a finished plan, open the [CRM example](../examples/saas-crm-pro/README.md). It has the type `crm` and two extra documents.

Need another type? Make a [template pack](template-packs.md).

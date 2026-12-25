# Template Packs

A pack adds project types and documents to BeforeCode. It is a folder with one `pack.json` and some Markdown files. No code from a pack is ever run.

## Make one

```bash
npx beforecode pack new ./packs/health
```

`pack new` makes a small pack that already works, so you can edit it step by step.

## pack.json

To try this example, replace the new `packs/health/pack.json`:

```json
{
  "schema": 1,
  "name": "health",
  "description": "Plans for clinic software",
  "templates": {
    "consent-plan": {
      "file": "consent-plan.md",
      "title": "Consent Plan",
      "category": "quality",
      "aliases": ["consent.md"],
      "required": ["Who gives consent", ["Records", "Audit Trail"]]
    }
  },
  "types": {
    "health": {
      "label": "Clinic software",
      "bestFor": "Patient records and appointments",
      "documents": ["project-brief", "prd", "consent-plan", "build-plan", "qa-test-plan"],
      "sections": { "prd": "prd.health.md" },
      "questions": [{ "id": "consent", "group": "Clinic", "text": "Who gives consent for a child?" }],
      "keywords": ["clinic", "patient", "doctor?"]
    }
  }
}
```

| Field | Meaning |
|---|---|
| `category` | The area in `beforecode score` |
| `aliases` | Other file names that count as this document |
| `required` | Headings the document must have. The template must contain them too. A list inside the list means any one of them is enough |
| `repeatable` | Optional. `true` when a plan can hold many of this document, such as `decision-record`. Each one gets a title and a number |
| `documents` | Templates in reading order, from this pack or from BeforeCode |
| `sections` | Optional. Sections that this type adds to the end of a template. All of them are required |
| `questions` | Optional. Questions that this type adds to `01-open-questions.md`. An `id` has small letters, digits and hyphens, and must be new in the pack. With an id of BeforeCode, such as `screens`, the type asks that question in its own words, and `group` is not needed |
| `keywords` | Whole words or phrases in the idea that suggest this type. A word with `?` at the end is weak: it counts only when a second keyword matches |
| `boilerplate` | Optional. Text from older versions of your templates that must not count as real content. A line is always ignored. A list of lines is ignored only when a section holds exactly those lines in a document that was made from an old template |

A template or type with an existing name replaces the original one.

## Templates

Write `TBD` where the person has to add something, and put help in an HTML comment. For the example, save this as `packs/health/consent-plan.md`:

```md
# {{projectName}} Consent Plan

## Who gives consent

<!-- The answer comes from the open questions. -->

{{block:answer-consent}}

## Records

<!-- Where is a signed consent kept, and for how long? -->

TBD

## Users

{{block:users}}
```

- `{{projectName}}` and `{{projectType}}` work anywhere in the text.
- A block must be alone on its line, and `beforecode sync` keeps it up to date.

| Block | Shows |
|---|---|
| `idea`, `problem`, `users`, `goals`, `features`, `out-of-scope`, `tech`, `ai-mode`, `deadline`, `commands` | A part of the project context |
| `features-table` | The requirements table, with one row for each feature |
| `answer-<question id>` | The answer to an open question |

The questions of BeforeCode have the ids `idea`, `problem`, `features`, `scope`, `metric`, `users`, `first-action`, `screens`, `tech`, `data`, `integrations`, `critical`, `manual` and `limits`. The `questions` of your types work too, such as `answer-consent` above.

`beforecode check --strict` follows each feature to a test and a task. So every type needs a document with the block `features-table`, such as `prd`, and the documents `qa-test-plan` and `build-plan` or `implementation-plan`.

## Sections for one type

A type can add sections to a template without a copy of it, also to a template of BeforeCode. The file holds only sections with a `##` heading, and none that the template has already. For the example, save this as `packs/health/prd.health.md`:

```md
## Appointment Rules

<!-- How late can a patient cancel, and what happens then? -->

TBD
```

## Use it

Check the pack after every change, then start a plan with it:

```bash
npx beforecode pack check ./packs/health
npx beforecode start --pack ./packs/health --type health
```

The pack is saved in `.beforecoderc.json`, so later commands use it too.

For a plan that already exists, set `Project Type` to `health` in `docs/00-project-context.md`, then run `npx beforecode init --pack ./packs/health`. Run `npx beforecode init` again whenever the pack gets a new document, section or question. It adds what is missing and keeps your text.

## Share one

Publish the folder to npm, then:

```bash
npm install --save-dev beforecode-pack-health
npx beforecode start --pack beforecode-pack-health
```

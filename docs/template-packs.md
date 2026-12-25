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
      "documents": ["project-brief", "prd", "consent-plan", "qa-test-plan"],
      "keywords": ["clinic", "patient"]
    }
  }
}
```

| Field | Meaning |
|---|---|
| `category` | The area in `beforecode score` |
| `aliases` | Other file names that count as this document |
| `required` | Headings the document must have. The template must contain them too. A list inside the list means any one of them is enough |
| `documents` | Templates in reading order, from this pack or from BeforeCode |
| `keywords` | Whole words in the idea that suggest this type |
| `boilerplate` | Optional. Text from older versions of your templates that must not count as real content. A line is always ignored. A list of lines is ignored only when a section holds exactly those lines in a document that was made from an old template |

A template or type with an existing name replaces the original one.

## Templates

Write `TBD` where the person has to add something, and put help in an HTML comment. For the example, save this as `packs/health/consent-plan.md`:

```md
# {{projectName}} Consent Plan

## Who gives consent

<!-- The patient, a parent, or both? -->

TBD

## Records

<!-- Where is a signed consent kept, and for how long? -->

TBD

## Users

{{block:users}}
```

- `{{projectName}}` and `{{projectType}}` work anywhere in the text.
- A block must be alone on its line, and `beforecode sync` keeps it up to date: `idea`, `problem`, `users`, `features`, `features-table`, `out-of-scope`, `tech`, `ai-mode`, `deadline`.

## Use it

Check the pack after every change, then start a plan with it:

```bash
npx beforecode pack check ./packs/health
npx beforecode start --pack ./packs/health --type health
```

The pack is saved in `.beforecoderc.json`, so later commands use it too.

For a plan that already exists, set `Project Type` to `health` in `docs/00-project-context.md`, then run `npx beforecode init --pack ./packs/health`. Run `npx beforecode init` again whenever the pack gets a new document. Your own files stay as they are.

## Share one

Publish the folder to npm, then:

```bash
npm install --save-dev beforecode-pack-health
npx beforecode start --pack beforecode-pack-health
```

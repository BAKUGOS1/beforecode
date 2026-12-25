# AI Video Editor Reference Pack

Hand-written reference documents for ClipForge AI, an invented browser-based video editor with AI suggestions.

They were written before BeforeCode had its present file names and checks. They show how much detail a plan can have, but they are not output of the CLI, and `beforecode check` does not call them ready.

## Product Summary

The product helps creators and teams generate, edit, review, and export short-form videos from scripts, uploads, templates, captions, and AI-generated scene suggestions.

## Primary Workflow

```text
User creates workspace project
→ uploads or writes source content
→ AI suggests scenes and captions
→ user edits timeline
→ render job is queued
→ preview is reviewed
→ final export is generated
```

## Document Map

| File | Purpose |
|---|---|
| `00-project-context.md` | Source-of-truth product context |
| `01-open-questions.md` | Product, technical, and rights decisions |
| `03-prd.md` | Product requirements and user workflows |
| `04-trd.md` | System architecture and module boundaries |
| `05-system-architecture.md` | Services, database entities, and render job lifecycle |
| `06-agent-workflows.md` | AI planning, caption, scene, and review workflows |
| `07-rendering-pipeline.md` | Queue, FFmpeg/export, presets, failure states |
| `08-qa-regression-plan.md` | Regression suite for editor/rendering/AI |
| `09-ai-coding-handoff.md` | Safe implementation instructions for AI agents |

## What This Example Teaches

- How to document a complex AI product before implementation.
- How to separate editor UX, AI workflow, media storage, and rendering.
- How to define human review before export.
- How to write QA plans for timeline, captions, rendering, and failure states.
- How to prevent AI agents from inventing rights, rendering, or storage behavior.

## Start From This Context

Copy [00-project-context.md](00-project-context.md) into your own project as `idea.md`, then run:

```bash
npx beforecode start --from idea.md
```

This makes a new plan from the idea, the users and the scope. It does not recreate the documents in this folder.

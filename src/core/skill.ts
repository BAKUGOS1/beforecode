import { renderBlock } from "./blocks.js";

export const SKILL_BLOCK = "skill";
/** Codex and others read the first folder, and Claude Code reads the second. */
export const SKILL_FILES = [".agents/skills/beforecode/SKILL.md", ".claude/skills/beforecode/SKILL.md"];

/** The name must be the name of the folder. No colon stands in the text, because YAML would read it as a new key. */
const HEAD = `---
name: beforecode
description: Plans and builds a software project one step at a time from its BeforeCode plan. Use it when a project has a .beforecoderc.json file and you plan, build or continue the project, need the next task or a requirement, change the scope, or finish a task.
---`;

/** What an agent does with a plan. It is loaded on every use, so it stays short. */
export function renderSkill(contextPath: string): string {
  return `# Work with the BeforeCode plan

\`${contextPath}\` is the source of truth, and \`AGENTS.md\` is the summary. BeforeCode checks what is written in the plan. It never runs the code and cannot tell whether it works.

## The loop

1. Run \`npx beforecode doctor\` to see whether the plan is ready.
2. Run \`npx beforecode next\` to get the one next thing. While the plan has a gap, it is that gap. After that, it is a task with its requirement, acceptance criteria, tests and project commands.
3. Do only that one thing.
   - A gap: ask the person, write their answer where \`next\` says, and run \`npx beforecode sync\`.
   - A task: build it, and nothing that is not in v1.
4. For a task, run the project commands and check every acceptance criterion and linked test. When \`next\` says that another open task works on the same requirement or test, check only what this task can already show. If the plan has no commands, ask how to run the project and write the commands below Commands in \`${contextPath}\`.
5. If all of that passed, run \`npx beforecode done <task-id>\` with the id of the task.
6. Say what changed, how you checked it and what is left. Then go back to step 2.

Add \`--json\` to read the result as data. In \`next --json\`, \`kind\` is one of these:

- \`plan\`: decide, write or sync something first.
- \`task\`: build it.
- \`write-task\`: a requirement has no task yet. Suggest one and ask.
- \`blocked\`: no task can start. Say why and ask.
- \`verify\`: every task is marked done. Check the whole project now.

## Rules

- TBD means that nobody has decided it. Never fill it with a guess. Ask.
- When the scope changes, edit \`${contextPath}\` and run \`npx beforecode sync\`. Do not edit the text between two \`beforecode\` markers. The one exception is the requirements table: its Priority and Acceptance Criteria cells are yours to fill in.
- When two documents contradict each other, stop and ask which one is right.
- Never run \`done\` for work that you did not check. If a check failed or could not run, say so and leave the task open.
- Use \`npx beforecode next --task\` before the plan is ready only when the person wants to start anyway.
- When a message says \`beforecode sync\`, run \`npx beforecode sync\`. The same goes for the other commands.`;
}

export function skillFile(body: string): string {
  return `${HEAD}\n\n${renderBlock(SKILL_BLOCK, body)}\n`;
}

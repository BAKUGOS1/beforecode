import type { Command } from "../command.js";
import { add } from "./add.js";
import { check } from "./check.js";
import { doctor } from "./doctor.js";
import { done } from "./done.js";
import { handoff } from "./handoff.js";
import { init } from "./init.js";
import { list } from "./list.js";
import { next } from "./next.js";
import { pack } from "./pack.js";
import { score } from "./score.js";
import { start } from "./start.js";
import { sync } from "./sync.js";
import { trace } from "./trace.js";

/** To add a command, write one file in this folder and list it here. The help follows on its own. */
export const COMMANDS: Command[] = [start, sync, next, done, doctor, check, score, trace, handoff, init, add, list, pack];

import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough, Readable, Writable } from "node:stream";
import { main } from "../src/cli/main.js";

export interface Run {
  code: number;
  out: string;
  err: string;
}

/** A throwaway project folder with a command line that runs inside this process. */
export class Sandbox {
  readonly cwd: string;

  private constructor(cwd: string) {
    this.cwd = cwd;
  }

  static async use(work: (box: Sandbox) => Promise<void>): Promise<void> {
    const cwd = await mkdtemp(join(tmpdir(), "beforecode-test-"));
    try {
      await work(new Sandbox(cwd));
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  async run(...args: string[]): Promise<Run> {
    return this.runWith(Readable.from([]), ...args);
  }

  /** Runs with a fake terminal that gives one answer per question. */
  async answer(answers: string[], ...args: string[]): Promise<Run> {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const left = [...answers];
    return this.runWith(stdin, ...args, (chunk: string) => {
      if (!/: $/.test(chunk)) return;
      const next = left.shift();
      setImmediate(() => (next === undefined ? stdin.end() : stdin.write(`${next}\n`)));
    });
  }

  private async runWith(stdin: Readable & { isTTY?: boolean }, ...rest: (string | ((chunk: string) => void))[]): Promise<Run> {
    const args = rest.filter((item) => typeof item === "string");
    const watch = rest.find((item) => typeof item === "function");
    const result: Run = { code: 0, out: "", err: "" };
    const sink = (key: "out" | "err") =>
      new Writable({
        write(chunk, _encoding, done) {
          result[key] += String(chunk);
          if (key === "out") watch?.(String(chunk));
          done();
        }
      });
    result.code = await main(args, { cwd: this.cwd, stdin, stdout: sink("out"), stderr: sink("err") });
    return result;
  }

  async ok(...args: string[]): Promise<string> {
    const { code, out, err } = await this.run(...args);
    if (code !== 0) throw new Error(`${args.join(" ")} exited with ${code}: ${err}${out}`);
    return out;
  }

  async json(...args: string[]): Promise<any> {
    return JSON.parse((await this.run(...args, "--json")).out);
  }

  read(path: string): Promise<string> {
    return readFile(join(this.cwd, path), "utf8");
  }

  async write(path: string, content: string): Promise<void> {
    await mkdir(dirname(join(this.cwd, path)), { recursive: true });
    await writeFile(join(this.cwd, path), content, "utf8");
  }

  async edit(path: string, from: string | RegExp, to: string): Promise<void> {
    const before = await this.read(path);
    const after = before.replace(from, () => to);
    if (after === before) throw new Error(`${path} does not contain ${from}`);
    await this.write(path, after);
  }

  /** Fills every document, answers every question and names every requirement in a test and a task. */
  async finish(): Promise<void> {
    const documents = await Promise.all((await this.list("docs")).filter((name) => name.endsWith(".md")).map(async (name) => [name, await this.read(`docs/${name}`)] as const));
    const ids = [...new Set(documents.flatMap(([, text]) => text.match(/^\| FR-\d+/gm) ?? []))].map((row) => row.slice(2)).join(", ") || "TBD";
    for (const [name, text] of documents) {
      const linked = text
        .replace("| TC-001 | TBD |", `| TC-001 | ${ids} |`)
        .replace("| BP-001 | TBD | TBD |", `| BP-001 | TBD | ${ids} |`)
        // The same words as a feature would contradict it.
        .replace(/(## Out of Scope for v1\n\n- )TBD/, "$1nothing so far");
      await this.write(`docs/${name}`, linked.replaceAll("TBD", "decided and written down"));
    }
    await this.ok("sync");
  }

  async list(path = "."): Promise<string[]> {
    return (await readdir(join(this.cwd, path)).catch(() => [])).sort();
  }
}

/** Processor time in seconds since a start value. Other programs on a busy computer do not count. */
export function cpuSeconds(started: NodeJS.CpuUsage): number {
  return process.cpuUsage(started).user / 1e6;
}

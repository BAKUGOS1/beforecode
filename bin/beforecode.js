#!/usr/bin/env node
import process from "node:process";
import { main } from "../dist/cli/main.js";

// "beforecode list | head" closes the pipe early. That is not an error.
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

process.exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr
});

/**
 * Minimal reproduction: isolated multi-run syncOut of *uncommitted* changes.
 *
 * Uses this project directory as the host git repo. Run from the repo root:
 *
 *   npm install && npm run repro
 *
 * After run 1, syncOut applies `git apply changes.patch` onto the host worktree.
 * After run 2, syncOut tries to apply a fresh full `git diff HEAD` onto that
 * already-dirty worktree and prints:
 *
 *   Patch application failed at step 1 (uncommitted changes).
 *
 * Related (commits / SHA rewrite, different failure mode):
 *   https://github.com/mattpocock/sandcastle/issues/651
 *   https://github.com/mattpocock/sandcastle/issues/653
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createSandbox } from "@ai-hero/sandcastle";
import { testIsolated } from "./test-isolated.mjs";

const execFileAsync = promisify(execFile);
const hostDir = dirname(fileURLToPath(import.meta.url));
const fixtureRel = "fixture.txt";

const git = async (args) => {
  const { stdout } = await execFileAsync("git", args, { cwd: hostDir });
  return stdout.toString().trim();
};

/** Agent that runs a shell script in the sandbox, then emits a result event. */
const shellAgent = (shellScript) => ({
  name: "repro-shell-agent",
  env: {},
  captureSessions: false,
  buildPrintCommand() {
    const wrapped = `${shellScript}; printf '%s\\n' '{"type":"result","result":"ok"}'`;
    return { command: `sh -c ${JSON.stringify(wrapped)}` };
  },
  parseStreamLine(line) {
    try {
      const event = JSON.parse(line);
      if (event.type === "result") {
        return [{ type: "result", result: String(event.result ?? "") }];
      }
    } catch {
      // ignore non-JSON
    }
    return [];
  },
});

const main = async () => {
  const branch = `agent/uncommitted-sync-repro-${Date.now()}`;
  const syncErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    syncErrors.push(args.map(String).join(" "));
    originalConsoleError(...args);
  };

  try {
    console.log("host repo:", hostDir);
    console.log("branch:", branch);

    await using sandbox = await createSandbox({
      cwd: hostDir,
      branch,
      sandbox: testIsolated(),
    });

    console.log("host worktree:", sandbox.worktreePath);

    console.log("\n=== Run 1: leave uncommitted tracked + untracked changes ===");
    await sandbox.run({
      agent: shellAgent(
        `echo from-run-1 > ${fixtureRel} && echo untracked-1 > untracked.txt`,
      ),
      prompt: "run-1",
      maxIterations: 1,
    });

    const afterRun1 = await git(["-C", sandbox.worktreePath, "status", "--short"]);
    console.log("host worktree status after run 1:\n" + (afterRun1 || "(clean)"));
    if (!afterRun1.includes(fixtureRel)) {
      throw new Error(
        `Expected dirty tracked ${fixtureRel} after run 1 syncOut, got:\n${afterRun1 || "(clean)"}`,
      );
    }

    const fixtureAfterRun1 = (
      await readFile(join(sandbox.worktreePath, fixtureRel), "utf8")
    ).trim();
    console.log(`host ${fixtureRel} after run 1:`, JSON.stringify(fixtureAfterRun1));

    syncErrors.length = 0;
    console.log("\n=== Run 2: more uncommitted edits (triggers second syncOut) ===");
    // syncOut does not throw on apply failure — it prints a recovery message.
    await sandbox.run({
      agent: shellAgent(
        `echo from-run-2 > ${fixtureRel} && echo untracked-2 > untracked.txt && echo another > another.txt`,
      ),
      prompt: "run-2",
      maxIterations: 1,
    });

    const recovery = syncErrors.join("\n");
    console.log("\nCaptured console.error from run 2:\n" + (recovery || "(none)"));

    const fixtureAfterRun2 = (
      await readFile(join(sandbox.worktreePath, fixtureRel), "utf8")
    ).trim();
    console.log(`host ${fixtureRel} after run 2:`, JSON.stringify(fixtureAfterRun2));

    const matched =
      recovery.includes("Patch application failed") &&
      recovery.includes("uncommitted changes");

    if (matched) {
      console.log("\nReproduction confirmed.");
      if (fixtureAfterRun2 === "from-run-1") {
        console.log(
          "Host worktree still has run-1 content (run-2 uncommitted sync did not apply).",
        );
      }
      process.exitCode = 0;
    } else {
      console.error("\nDid not observe expected syncOut recovery message.");
      console.error(
        "host worktree status after run 2:\n" +
          (await git(["-C", sandbox.worktreePath, "status", "--short"])),
      );
      process.exitCode = 1;
    }
  } finally {
    console.error = originalConsoleError;
  }
};

await main();

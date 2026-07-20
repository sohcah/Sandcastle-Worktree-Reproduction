/**
 * Repro: second isolated syncOut of uncommitted changes fails.
 *   npm i && npm run repro
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createIsolatedSandboxProvider, createSandbox } from "@ai-hero/sandcastle";
import { execFile, spawn } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";

const root = dirname(fileURLToPath(import.meta.url));

// Minimal testIsolated (not exported from @ai-hero/sandcastle).
const testIsolated = () =>
  createIsolatedSandboxProvider({
    name: "test-isolated",
    create: async () => {
      const sandboxRoot = await mkdtemp(join(tmpdir(), "sandcastle-test-"));
      const worktreePath = join(sandboxRoot, "workspace");
      await mkdir(worktreePath, { recursive: true });
      const exec = (command, options = {}) =>
        new Promise((resolve, reject) => {
          if (options.onLine) {
            const proc = spawn("sh", ["-c", command], {
              cwd: options.cwd ?? worktreePath,
              stdio: ["ignore", "pipe", "pipe"],
            });
            const out = [];
            const err = [];
            createInterface({ input: proc.stdout }).on("line", (line) => {
              out.push(line);
              options.onLine(line);
            });
            proc.stderr.on("data", (c) => err.push(c.toString()));
            proc.on("error", reject);
            proc.on("close", (code) =>
              resolve({ stdout: out.join("\n"), stderr: err.join(""), exitCode: code ?? 0 }),
            );
            return;
          }
          execFile(
            "sh",
            ["-c", command],
            { cwd: options.cwd ?? worktreePath, maxBuffer: 10 * 1024 * 1024 },
            (error, stdout, stderr) => {
              if (error && error.code === undefined) reject(error);
              else
                resolve({
                  stdout: String(stdout),
                  stderr: String(stderr),
                  exitCode: typeof error?.code === "number" ? error.code : 0,
                });
            },
          );
        });
      return {
        worktreePath,
        exec,
        copyIn: async (hostPath, sandboxPath) => {
          const info = await stat(hostPath);
          if (info.isDirectory()) await cp(hostPath, sandboxPath, { recursive: true });
          else {
            await mkdir(dirname(sandboxPath), { recursive: true });
            await copyFile(hostPath, sandboxPath);
          }
        },
        copyFileOut: async (sandboxPath, hostPath) => {
          await mkdir(dirname(hostPath), { recursive: true });
          await copyFile(sandboxPath, hostPath);
        },
        close: () => rm(sandboxRoot, { recursive: true, force: true }),
      };
    },
  });

const agent = (sh) => ({
  name: "repro",
  env: {},
  captureSessions: false,
  buildPrintCommand: () => ({
    command: `sh -c ${JSON.stringify(`${sh}; printf '%s\\n' '{"type":"result","result":"ok"}'`)}`,
  }),
  parseStreamLine: (line) => {
    try {
      const e = JSON.parse(line);
      return e.type === "result" ? [{ type: "result", result: String(e.result ?? "") }] : [];
    } catch {
      return [];
    }
  },
});

const errors = [];
const prev = console.error;
console.error = (...a) => {
  errors.push(a.join(" "));
  prev(...a);
};

await using sandbox = await createSandbox({
  cwd: root,
  branch: `agent/repro-${Date.now()}`,
  sandbox: testIsolated(),
});

await sandbox.run({
  agent: agent("echo run-1 > fixture.txt"),
  prompt: "1",
  maxIterations: 1,
});
errors.length = 0;
await sandbox.run({
  agent: agent("echo run-2 > fixture.txt"),
  prompt: "2",
  maxIterations: 1,
});
console.error = prev;

const msg = errors.join("\n");
const fixture = (await readFile(join(sandbox.worktreePath, "fixture.txt"), "utf8")).trim();
if (msg.includes("Patch application failed") && msg.includes("uncommitted") && fixture === "run-1") {
  console.log("Reproduction confirmed.");
} else {
  console.error("Repro failed.\n", msg, "\nfixture=", fixture);
  process.exitCode = 1;
}

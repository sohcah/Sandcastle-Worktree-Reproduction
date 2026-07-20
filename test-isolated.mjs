/**
 * Faithful copy of Sandcastle's internal `testIsolated()` helper
 * (`src/sandboxes/test-isolated.ts`), using the public
 * `createIsolatedSandboxProvider` API — `testIsolated` is not exported from
 * `@ai-hero/sandcastle`.
 */
import { execFile, spawn } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { createIsolatedSandboxProvider } from "@ai-hero/sandcastle";

const createTempSandbox = async (prefix) => {
  const sandboxRoot = await mkdtemp(join(tmpdir(), prefix));
  const worktreePath = join(sandboxRoot, "workspace");
  await mkdir(worktreePath, { recursive: true });

  const exec = (command, options = {}) => {
    if (options.onLine) {
      const onLine = options.onLine;
      return new Promise((resolve, reject) => {
        const proc = spawn("sh", ["-c", command], {
          cwd: options.cwd ?? worktreePath,
          stdio: ["ignore", "pipe", "pipe"],
        });

        const stdoutChunks = [];
        const stderrChunks = [];
        const rl = createInterface({ input: proc.stdout });
        rl.on("line", (line) => {
          stdoutChunks.push(line);
          onLine(line);
        });
        proc.stderr.on("data", (chunk) => {
          stderrChunks.push(chunk.toString());
        });
        proc.on("error", (error) => reject(new Error(`exec failed: ${error.message}`)));
        proc.on("close", (code) => {
          resolve({
            stdout: stdoutChunks.join("\n"),
            stderr: stderrChunks.join(""),
            exitCode: code ?? 0,
          });
        });
      });
    }

    return new Promise((resolve, reject) => {
      execFile(
        "sh",
        ["-c", command],
        { cwd: options.cwd ?? worktreePath, maxBuffer: 10 * 1024 * 1024 },
        (error, stdout, stderr) => {
          if (error && error.code === undefined) {
            reject(new Error(`exec failed: ${error.message}`));
          } else {
            resolve({
              stdout: stdout.toString(),
              stderr: stderr.toString(),
              exitCode: typeof error?.code === "number" ? error.code : 0,
            });
          }
        },
      );
    });
  };

  return {
    worktreePath,
    exec,
    close: () => rm(sandboxRoot, { recursive: true, force: true }),
  };
};

/** Filesystem-backed isolated provider (Sandcastle `testIsolated`). */
export const testIsolated = () =>
  createIsolatedSandboxProvider({
    name: "test-isolated",
    create: async () => {
      const temp = await createTempSandbox("sandcastle-test-");
      return {
        worktreePath: temp.worktreePath,
        exec: temp.exec,
        copyIn: async (hostPath, sandboxPath) => {
          const info = await stat(hostPath);
          if (info.isDirectory()) {
            await cp(hostPath, sandboxPath, { recursive: true });
          } else {
            await mkdir(dirname(sandboxPath), { recursive: true });
            await copyFile(hostPath, sandboxPath);
          }
        },
        copyFileOut: async (sandboxPath, hostPath) => {
          await mkdir(dirname(hostPath), { recursive: true });
          await copyFile(sandboxPath, hostPath);
        },
        close: temp.close,
      };
    },
  });

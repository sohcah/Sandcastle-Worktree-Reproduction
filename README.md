# Sandcastle isolated multi-run uncommitted syncOut repro

Minimal reproduction of isolated-provider `syncOut` failing on a **second**
`sandbox.run()` when both runs leave **uncommitted** changes.

This directory is the host git repo.

## Bug

1. Run 1 makes uncommitted edits → `syncOut` succeeds (`git apply changes.patch`
   onto a clean host worktree).
2. Run 2 makes further uncommitted edits → `syncOut` builds a fresh full
   `git diff HEAD` and runs `git apply` again on the **already-dirty** host
   worktree → fails with:

   ```text
   Patch application failed at step 1 (uncommitted changes).
   ```

Related (commits / SHA rewrite, different failure mode):
[#651](https://github.com/mattpocock/sandcastle/issues/651) (fixed),
[#653](https://github.com/mattpocock/sandcastle/issues/653) (open, logging).

## Setup

```sh
npm install
npm run repro
```

Requires this directory to be a git repo with at least one commit (already set
up). Uses `@ai-hero/sandcastle@0.12.0` and a local copy of Sandcastle’s internal
`testIsolated()` helper (`test-isolated.mjs`).

## Expected

`npm run repro` prints `Reproduction confirmed.` and exits 0 when the second
sync prints the uncommitted `Patch application failed` recovery message
(`syncOut` logs via `console.error` and does **not** throw).

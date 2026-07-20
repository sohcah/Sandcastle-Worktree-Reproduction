# Isolated syncOut: second uncommitted run fails

```sh
npm i && npm run repro
```

Expect: `Reproduction confirmed.`

When you:
- Create an isolated sandbox in a worktree
- Run an agent in that sandbox which edits a file without committing
- Run another agent in that sandbox which edits the same file without committing

You end up with the second agent run failing with a `Patch application failed at step 1 (uncommitted changes)` error due to attempting to re-apply the patch to an already-dirty worktree.

Related: [#651](https://github.com/mattpocock/sandcastle/issues/651), [#653](https://github.com/mattpocock/sandcastle/issues/653).

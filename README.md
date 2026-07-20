# Isolated syncOut: second uncommitted run fails

```sh
npm i && npm run repro
```

Expect: `Reproduction confirmed.`

`createSandbox` + `testIsolated` + two `run()`s that edit `fixture.txt` without committing. Second `syncOut` prints `Patch application failed at step 1 (uncommitted changes)` (`console.error`, no throw). Host worktree stays on `run-1`.

Related: [#651](https://github.com/mattpocock/sandcastle/issues/651), [#653](https://github.com/mattpocock/sandcastle/issues/653).

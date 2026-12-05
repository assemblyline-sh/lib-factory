# Issue: `WorkpieceResult` Fails a Factory's Typecheck

## Status: OPEN
## Priority: P3: `npm run typecheck` fails in every factory on 0.53, so it can't catch a real type error
## Bet: assembly-line-public
## App: lib-factory (`src/each-workpiece.js`)

## Summary

`npm run typecheck` fails in a factory on lib-factory 0.53.0, even factory-template, with
nothing wrong in the factory's own code:

```
node_modules/@assemblyline/lib-factory/src/each-workpiece.js(111,11): error TS2322:
  Type '({ …; status: "waiting"; error?: undefined; } | …)[]' is not assignable to type 'WorkpieceResult[]'.
```

A factory's `jsconfig.json` sets `skipLibCheck`, but that skips only `.d.ts` files; the lib ships
`.js` with `// @ts-check`, so tsc checks it. The `waiting` row is `{ ...run.value, workpiece_id,
status }`, and tsc can't see the `wait` that `WorkpieceResult`'s `waiting` member requires.

A second error follows from the same type: a station that reads a key it returned, such as
factory-alex-mac's `VM2` (`r.verdict`), gets `Property 'verdict' does not exist on type
'WorkpieceResult'`, because the `failed` member has no index signature.

## What We Hit

Moving the Ather laptop factories to 0.53 (2026-12-05): both failed typecheck. factory-alex-mac
and factory-template fail the same way, so the failure isn't the migration's.

## Why It Matters

A typecheck that always fails is ignored, and then it catches nothing.

## Workaround

Read the output and ignore the two known errors. Tests and the runtime are unaffected.

## Proposal

Type the `waiting` row explicitly (`wait: run.value.wait`), and give the `failed` member
`& Record<string, any>` like the other two, or narrow on `status` in the station code.

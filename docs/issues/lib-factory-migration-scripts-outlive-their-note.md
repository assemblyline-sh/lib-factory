# Issue: The Migration Scripts Say They'll Be Deleted, but the Public Skill Depends on Them

## Status: OPEN
## Priority: P3: deleting them as their header says would break the public migration skill
## Bet: assembly-line-public
## App: lib-factory (`scripts/migrate-conveyor.js`, `scripts/migrate-to-stations.js`)

## Summary

Both scripts say "One-off… Delete it once the Ather laptop's factories have run it". The
README, the `assertStationFormat` error in `src/utils/orchestrator-files.js` and the public
`migrate-worker-to-factory` skill all tell people to run them. They aren't in the npm
package (`files` has no `scripts`), so users need a clone of this repo to run them.

## What We Hit

Found by the phase 7 docs pass of simplify stage 4 (2026-12-03).

## Why It Matters

Anyone moving an older factory or a worker hits the refusal, follows the error's advice, and
needs the script. Deleting it leaves that advice pointing nowhere.

## Workaround

Run them from a clone: `node <lib-factory>/scripts/migrate-to-stations.js --dry-run`.

## Proposal

Decide whether moving from a worker is supported. If it is, keep the scripts, drop "delete
it" from their headers, and ship them (add `scripts` to `files`, or a `factory migrate`
command). If not, delete them and change the error, the README and the skill together.

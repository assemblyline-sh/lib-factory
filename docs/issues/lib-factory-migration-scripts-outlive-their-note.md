# Issue: The Migration Scripts Say They'll Be Deleted, but the Public Skill Depends on Them

## Status: OPEN
## Priority: P3: deleting them as their header says would break the public migration skill
## Bet: assembly-line-public
## App: lib-factory (`scripts/`)

## Summary

The four scripts in `scripts/` each say they are one-off and to delete them with a WIP or once
the Ather laptop's factories have run them. The Orchestrator's refusal of `steps` and the
public `migrate-worker-to-factory` skill tell people to run two of them. None is in the npm
package (`files` has no `scripts`), so users need a clone of this repo to run them.

## What We Hit

Found by the phase 7 docs pass of simplify stage 4 (2026-12-03), and rechecked in the docs
audit (2026-12-05):

| Script | Header says | Pointed to by |
|---|---|---|
| `migrate-conveyor.js` | Delete once the Ather laptop's factories have run it | The skill (`name-map.md:17`, `scripts/apply-renames.sh:66`) |
| `migrate-to-stations.js` | Delete once the Ather laptop's factories have run it | The Orchestrator (`src/utils/api/stationConfig.js:28`, the `steps` refusal); the skill (`name-map.md:14,16,32,48,49,56,80`) |
| `migrate-intake-registry.js` | Delete it with the simplify stage 6 WIP | Nothing outside this repo |
| `check-intake.js` | Delete it with the simplify stage 6 WIP | Nothing outside this repo |

The README no longer mentions any of them.

## Why It Matters

Anyone moving an older factory or a worker hits the Orchestrator's refusal or follows the
skill, and needs `migrate-to-stations.js` or `migrate-conveyor.js`. Deleting them leaves that
advice pointing nowhere. The two intake scripts can go with their WIP once every line head's
registry is migrated.

## Workaround

Run them from a clone: `node <lib-factory>/scripts/migrate-to-stations.js --dry-run`.

## Proposal

Decide whether moving from a worker is supported. If it is, keep `migrate-conveyor.js` and
`migrate-to-stations.js`, drop "delete it" from their headers, and ship them (add `scripts` to
`files`, or a `factory migrate` command). If not, delete them and change the Orchestrator's
error and the skill together. Delete the two intake scripts with the stage 6 WIP.

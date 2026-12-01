# Handler Resolution

How a factory session turns the slug of an incoming task into the function that runs it.
Factory repos don't keep a registry: `discoverSteps()` walks `src/steps/` once at startup, and
`createGetHandler()` wraps the result in the `getHandler` that `startFactory()` takes.

```javascript
import 'dotenv/config';
import { startFactory, startBinWatcher, discoverSteps, createGetHandler, moveFilesStep } from '@assemblyline/lib-factory';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const steps_dir = join(dirname(fileURLToPath(import.meta.url)), 'steps');
const discovered = await discoverSteps(steps_dir);
const steps = {
  ...discovered,
  [moveFilesStep.slug]: moveFilesStep,   // bundled steps live in this package, not in src/steps/
};

startFactory({ getHandler: createGetHandler(steps), callerUrl: import.meta.url });
startBinWatcher();
```

This is factory-template's `src/index.js`; every factory uses the same shape.

## `discoverSteps(steps_dir)`

`steps_dir` is an absolute path string (`path.join` is applied to it, so a `URL` throws).
Every `.js` file under it, in any subfolder, is imported:

| File | Result |
|---|---|
| `index.js` | Skipped |
| Import throws | `[Factory] Failed to import <path>` warning; discovery continues |
| Default export isn't a `defineStep()` result | `[Factory] Skipping <path> — not a step definition` warning |
| `enabled: false` | `[Factory] Skipping disabled step: <slug>` |
| Slug already registered | Throws: the session doesn't start |
| Otherwise | `steps[slug] = definition`, with `_file` set to the path relative to `steps_dir` |

It ends with `[Factory] Discovered N steps from M files`. The bundled conveyor,
`lib-factory:move_files`, is outside `src/steps/`, so the factory adds `moveFilesStep` by hand;
without it every conveyor step fails as an unknown slug.

## `createGetHandler(steps)`

Returns `(slug) => handler | null`. For a known slug it returns `createHandler(definition)`:
the definition's `execute` wrapped with config resolution, input and output schema
validation, and the `[slug] Raw config:` / `[slug] Resolved config:` log lines.

The polling loop calls `getHandler(task.step.slug)` for each task (`executeTask` in
`src/factory.js`):

| `getHandler` returns | The loop |
|---|---|
| `null` | Logs `[Factory] wr:<id> No handler for slug: <slug>`, reports the task failed with `Unknown slug: <slug>` and `retryable: false`, so the run fails without retries |
| A handler | Calls `handler(task)`. A return value is reported to `/api/factory/complete`; a throw is logged as `[Factory] wr:<id> [<slug>] error: <message>` and reported to `/api/factory/failed` with `retryable: true` |

Every thrown error is reported as retryable: the orchestrator retries the step up to 3 times.
An `error.retryable` property is not read.

## Why discovery

A hand-kept registry (`src/steps/index.js` mapping slugs to imports) drifts: a new step whose
entry was forgotten is dispatched and fails as an unknown slug. With discovery, adding a step
is adding its file.

## Related Notes

- [task-structure.md](/docs/architecture/task-structure.md)
- [polling-loop.md](/docs/architecture/polling-loop.md)
- [start-factory.md](/docs/architecture/start-factory.md)

# Release lib-factory

A release of `@assemblyline/lib-factory` is a git tag (`v0.57.0`) and the same version on npm.
Factory repos take it with a version bump.

1. Run `/release`. It updates `CHANGELOG.md` and the `version` in `package.json`.
2. Tag the release commit with the version (`git tag v<version>`), and push the commit and the tag.
3. Publish to npm: `npm publish`.
4. Run `/bump-dependents` (`.claude/commands/bump-dependents.md`). It moves every factory repo in
   the workspace to the new version.

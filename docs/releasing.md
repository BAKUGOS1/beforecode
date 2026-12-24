# Release Runbook

## Before npm publish

1. Verify package name and owner.
2. Raise the version in `package.json` and `CITATION.cff`, and update `CHANGELOG.md`.
3. Run `npm ci` and `npm test`.
4. Run `npm run verify:package`. It installs the packed tarball in a temporary project and runs smoke tests.
5. Publish manually from a protected GitHub workflow or trusted environment.

Never share npm tokens in chat.

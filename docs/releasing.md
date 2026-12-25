# Release Runbook

The README on `main` describes the newest version. Publish in the same step as merging it, so its commands work for everyone who installs from npm.

1. Raise the version with `npm version <version> --no-git-tag-version`, write the same version in `CITATION.cff`, and add it at the top of `CHANGELOG.md`.
2. Run `npm ci`, `npm test` and `npm run verify:package`. The last one installs the packed file in an empty project and uses it like a new user.
3. Merge to `main`, then push the tag `vX.Y.Z` for that commit.
4. Start the workflow "Release package" by hand and choose that tag. Without the publish option it only checks and packs.
5. Start it again with the publish option. It publishes exactly the file it tested.

The workflow stops when the tag, `package.json`, `package-lock.json`, `CITATION.cff` and `CHANGELOG.md` do not name the same version.

npm accepts the workflow through the [trusted publisher](https://docs.npmjs.com/trusted-publishers/) in the package settings on npmjs.com, so no token is stored. All of these must match:

| Setting | Value |
|---|---|
| Organization or user | `BAKUGOS1` |
| Repository | `beforecode` |
| Workflow filename | `release.yml` |
| Environment name | `npm-publish` |
| Allowed actions | `npm publish` |

If the publish step fails with `404` on `PUT https://registry.npmjs.org/beforecode`, npm did not accept the publisher. The package is not missing. Look for "OIDC" in the log, which names the reason, and compare the table with the settings.

Never share npm tokens or passwords in a chat or with an AI tool.

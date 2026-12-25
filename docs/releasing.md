# Release Runbook

The README on `main` describes the newest version. Publish in the same step as merging it, so its commands work for everyone who installs from npm.

1. Raise the version with `npm version <version> --no-git-tag-version`, write the same version in `CITATION.cff`, and add it at the top of `CHANGELOG.md`.
2. Run `npm ci`, `npm test` and `npm run verify:package`. The last one installs the packed file in an empty project and uses it like a new user.
3. Merge to `main`, then push the tag `vX.Y.Z` for that commit.
4. Start the workflow "Release package" by hand and choose that tag. Without the publish option it only checks and packs.
5. Start it again with the publish option. It publishes exactly the file it tested.

The workflow stops when the tag, `package.json`, `package-lock.json`, `CITATION.cff` and `CHANGELOG.md` do not name the same version.

Before the first release from GitHub, add this repository and `release.yml` as a [trusted publisher](https://docs.npmjs.com/trusted-publishers/) on npm. Until then the workflow uses the secret `NPM_TOKEN`.

Never share npm tokens or passwords in a chat or with an AI tool.

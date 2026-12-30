# Release

A release is an annotated `v<version>` tag, not an npm package. A consumer pins
`github:<owner>/<name>-plugin#v<version>`, and the committed `dist/` is what that tag installs, with no build.

## Prepare it

A new plugin prepares its release in one pull request, which carries:

- the version in `package.json` and `package-lock.json` (for example, `0.0.0-beta`);
- the `CHANGELOG.md` section, headed `## <version> (YYYY-MM-DD)`;
- a fresh `dist/index.js`, from `npm run bundle`;
- `npm run docs`, if the manifest changed.

An annotated `v<version>` tag on a green commit of `master` (for example, `v0.0.0-beta` for `0.0.0-beta`) starts
`release.yml`. Never reuse or move a release tag.

## The release workflow

This template has no `release.yml` of its own. A new plugin adds one pinned to the shared plugin release workflow by a
full 40-character commit:

```yaml
name: Release

on:
  push:
    tags:
      - "v*"

permissions:
  contents: read

concurrency:
  group: release-${{ github.ref }}
  cancel-in-progress: false

jobs:
  release:
    name: release
    permissions:
      contents: write
    uses: we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@676c58ee37ae4d3661ffca68150f37bfe84adabc
    with:
      runner: boxd-public
```

## What the tag publishes

The workflow checks that the tag is on `master` and matches `package.json`, writes `conformance.json` from the committed
`dist/`, packs the tarball, writes `SHA256SUMS` with bare file names, and creates the GitHub Release:

| File | Is |
|---|---|
| `<name>-plugin-<version>.tgz` | the packed tarball |
| `conformance.json` | the conformance report for the generated copy |
| `SHA256SUMS` | the bare-filename SHA-256 digest list |

Releases are not published to npm. The version in the tarball's `package.json` matches the tag without its `v` prefix,
and `package.json` is the one a consumer reads. The docs site is published separately to GitHub Pages.

## Working on the template

The template's own package is named for its repository, `@we-the-rebel-alliance/plugin-template`, while its plugin id is
`example`. The contract derives a package from the plugin id, so `plugin-kit check` over this tree reports
`names.package`; a copy renamed by `scripts/new-plugin.sh` is an `<name>-plugin` and passes. `npm run check` proves the
generated cold copy with `node scripts/check-cold-copy.mjs`.

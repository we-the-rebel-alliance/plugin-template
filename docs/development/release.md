# Release

A release is a tag, not an npm package. A consumer pins `github:<owner>/<name>-plugin#v<version>`, and the committed
`dist/` is what that tag installs, with no build.

## Prepare it

A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`, which carries:

- the version in `package.json` and `package-lock.json`;
- the `CHANGELOG.md` section, headed `## X.Y.Z (YYYY-MM-DD)`;
- a fresh `dist/index.js`, from `npm run bundle`;
- `npm run docs`, if the manifest changed.

The release is a `0.0.x` version: `plugin-kit release` accepts nothing else while the contract is on v0.

## Cut the tag

The lead runs the release on `master`, level with `origin/master` and with nothing uncommitted:

```sh
npx plugin-kit release 0.0.1
```

It runs the whole gate, checks the version and the changelog section, and cuts an annotated tag locally. It pushes
nothing. The owner pushes the tag; an agent never pushes one.

## What the tag publishes

`release.yml` calls the organisation's reusable plugin release at a pinned full commit, with `runner: boxd-public` and
`contents: write` on the calling job. That workflow checks that the tag is on the default branch and names
`package.json`'s version, takes plugin-kit's conformance report, packs the package, writes `SHA256SUMS`, checks the files
against it and creates the non-draft GitHub Release:

| File | Is |
|---|---|
| `<name>-plugin-<version>.tgz` | the packed tarball |
| `conformance.json` | `plugin-kit check --json` over the tagged tree |
| `SHA256SUMS` | the two files' digests, each named by its bare file name so `sha256sum -c SHA256SUMS` passes in the download folder |

Releases are not published to npm. The version in the tarball's `package.json` is the tag without its `v`, and
`package.json` is the one a consumer reads. Releases are unsigned by default (decision 0034): no signing key is needed,
and `sha256sum -c SHA256SUMS` is the check a person runs.

## The template waits on one name rule

The reusable workflow runs `plugin-kit check` on the tagged tree. On this repository that step reports `names.package`,
because contract section 3 derives `@we-the-rebel-alliance/<plugin>-plugin` from `capabilities.plugin.name` and the
repository's own package is `@we-the-rebel-alliance/plugin-template`. A copy passes, which is why `npm run check` ends
with `scripts/check-copy.mjs`. The fix is the owner's to name; the pull request that added the reusable call lists it as
waiting.

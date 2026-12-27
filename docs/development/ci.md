# CI

The organisation's own workflows run on its runners. Every job asks for `boxd-public` by name; a pull request from a
fork waits for approval before it runs there.

## `ci.yml`

| Job | Does |
|---|---|
| `check` | `node scripts/bootstrap-ci.mjs`, then lint, typecheck, the bundle diff, the tests, the pack check, the generated cold copy check and the docs check |
| `install` | installs OpenCode 2.6.7 in an isolated `HOME` and checks the pushed plugin server, presentation and icons |
| `docs` | calls `reusable-docs.yml@master` to build the site with `mkdocs build --strict` |
| `actionlint` | calls `reusable-actionlint.yml@master` to check every workflow |
| `repo-check` | calls `reusable-repository-check.yml@master` (`kind: plugin`) for repository standards |
| `brand` | runs `scripts/brand-guard.mjs --self-test`, then the guard, so no runtime file names a product of ours |
| `ci` | passes only when the six jobs above passed |

`ci` is the one check the branch rule requires. It carries `if: always()` and fails when any job in its `needs` did not
succeed, so a red `docs` job fails the required check and not only a side workflow. The workflow also runs on
`merge_group`, so a merge queue waits for the same gate, and its concurrency group cancels a superseded pull request
run but never a push to `master`.

`package.json` pins the contract beta tag, so `bootstrap-ci.mjs` installs it with `npm ci --ignore-scripts` on a clean
checkout. The `check` job can also verify explicit staged inputs named by the repository variables
`PLUGIN_CONTRACT_STAGED_LOCK` and `PLUGIN_CONTRACT_STAGED_ASSETS`; explicit staged inputs require both paths, and empty
or whitespace-only values count as absent. The bootstrap verifies the lock and assets before installing
anything, runs `npm ci --ignore-scripts` without package or caller lifecycle execution, and extracts only the verified
tarball. No download URL or live ref is used by the bootstrap.
For a local offline run with a warmed npm cache:

```sh
export PLUGIN_CONTRACT_STAGED_LOCK="<path/to/staged-dependency.json>"
export PLUGIN_CONTRACT_STAGED_ASSETS="<path/to/assets>"
node scripts/bootstrap-ci.mjs --offline
npm run check
```

Without the explicit staged inputs, only dependency-free focused checks such as
`node --test test/unit/staged-contract.test.ts test/unit/release-contract-vectors.test.ts` can run in a clean checkout.

## `docs.yml`

A push to `master` builds the site and deploys it to GitHub Pages:

```sh
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

The deploy job carries `if: github.event_name == 'push' && github.ref == 'refs/heads/master'`, so a manual run on another
branch builds and stops. Pages itself is a repository setting.

## `release.yml`

This template has no `release.yml` of its own. A new plugin adds one pinned to the shared release workflow; pushing an
annotated `v<version>` tag on a green commit of `master` starts it.

## What the bundle proves

`check` runs `npm run bundle && git diff --exit-code dist/`, so the committed bundle is exactly the one the sources
produce. A source change without a fresh bundle fails there, not at install time.

## Template

The template's own package is named for its repository, `@we-the-rebel-alliance/plugin-template`, while its plugin id is
`example`. `plugin-contract` derives a plugin package from the plugin id, so `npm run check` ends with
`scripts/check-cold-copy.mjs`: it makes a cold copy, generates a new plugin with `scripts/new-plugin.sh acme`, installs
the generated tree cold against the exact contract input, validates its lock and metadata, and runs its gates including
`plugin-kit check`. The generated copy is the `<name>-plugin` the contract checks.

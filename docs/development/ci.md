# CI

Three workflows run on the organisation's own runners. Every job asks for `boxd-public` by name; a pull request from a
fork waits for approval before it runs there.

## `ci.yml`

| Job | Does |
|---|---|
| `check` | `npm ci --ignore-scripts`, then `npm run check`, which is lint, typecheck, the bundle diff, the tests, the pack check, the docs check and the conformance check |
| `install` | installs OpenCode 2.4.1 in an isolated `HOME` and the pushed commit as a plugin, then proves the package carries `dist/index.js` |
| `docs` | builds the site with `mkdocs build --strict` |
| `actionlint` | checks every workflow, with the org's runner labels named in `.github/actionlint.yaml` |
| `brand` | runs `scripts/brand-guard.mjs --self-test`, then the guard, so no runtime file names a product of ours |
| `ci` | passes only when the five jobs above passed |

`ci` is the one check the branch rule requires. It carries `if: always()` and fails when any job in its `needs` did not
succeed, so a red `docs` job fails the required check and not only a side workflow. The workflow also runs on
`merge_group`, so a merge queue waits for the same gate, and its concurrency group cancels a superseded pull request
run but never a push to `master`.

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

A `v*` tag on a `master` commit whose CI passed creates the GitHub Release. The workflow calls the organisation's
reusable plugin release at a pinned full commit, with `runner: boxd-public` and `contents: write` on the calling job.
That workflow checks the tag against `master` and `package.json`, takes plugin-kit's conformance report, packs the
package, writes bare-filename `SHA256SUMS`, checks the files against it and creates the non-draft Release. Nothing is
published to npm.

## What the bundle proves

`check` runs `npm run bundle && git diff --exit-code dist/`, so the committed bundle is exactly the one the sources
produce. A source change without a fresh bundle fails there, not at install time.

## Template

The template's own package is named for its repository, `@we-the-rebel-alliance/plugin-template`, while its plugin id is
`example`. `plugin-contract` derives a plugin package from the plugin id, so `npm run check` ends with
`scripts/check-copy.mjs`: it copies the repository, renames the copy with `scripts/new-plugin.sh acme`, and runs
`plugin-kit check` there. The copy is the `<name>-plugin` the contract checks.

That same name rule is why the reusable release's conformance step cannot pass on this repository as itself yet: contract
section 3 derives `@we-the-rebel-alliance/<plugin>-plugin`, and no plugin id turns that into the repository's own name.
The issue is listed as waiting in the pull request that added the reusable call.

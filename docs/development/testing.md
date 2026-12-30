# Testing

The tests are the plugin's evidence: every answer, every refusal, the exact host gate and the staged contract input.
They need no network, no credential and no sign-in, because the provider is a fake.

## Run them

```sh
export PLUGIN_CONTRACT_STAGED_LOCK="<path/to/staged-dependency.json>"
export PLUGIN_CONTRACT_STAGED_ASSETS="<path/to/assets>"
node scripts/bootstrap-ci.mjs
npm test
```

The staged lock and assets are explicit external inputs; never commit them. `scripts/bootstrap-ci.mjs` verifies both
nonempty inputs before any install, runs `npm ci --ignore-scripts`, and extracts only the verified tarball; add
`--offline` with a warmed npm cache. `package.json` pins the contract beta tag, so a clean checkout installs it through
`npm ci` as well. `npm test` runs the presentation pack check and every file under `test/` with Node's own
test runner. `npm run check` adds lint, typecheck, the bundle, the pack check, the docs check and the generated cold
copy check.

## What each test proves

| Suite | Proves |
|---|---|
| `test/unit/accounts.test.ts` | one MCP server per alias, the default server, and a bad alias refused |
| `test/unit/provider.test.ts` | the provider's pages, cursors, scope, `maxBytes` fit, refusals, and the send that writes into its feed |
| `test/unit/handlers.test.ts` | every handler, its answer checked by the contract's own consumer check, and the preview-then-commit pair with the `changed` nudge |
| `test/unit/manifest.test.ts` | the package name, the v2 manifest, the exact OpenCode host, the aliases, the handler table matching `capabilities.methods`, concise single-line tool and namespace descriptions, with a v1 manifest refused |
| `test/unit/presentation.test.ts` | neutral copy, scope descriptions against the fake probe, the no-account variant, icon indices and PNG dimensions |
| `test/unit/notice.test.ts` | every package inlined into the bundle has its licence in `NOTICE` |
| `test/unit/lockfile.test.ts` | no installed `cross-spawn` below the advisory's floor, and the override that keeps it there |
| `test/unit/telemetry.test.ts` | one sign-in event for a ready account, and none when the state repeats |
| `test/unit/skills.test.ts` | every skill file parses, its frontmatter is folded or literal as YAML says, its description fits the budget and names every exact tool, a malformed file is refused, and `registerSkills` adds each one |
| `test/unit/grants.test.ts` | the grant verifier's published key, its older-name fallback, and the single-use ledger |
| `test/unit/staged-contract.test.ts` | the staged dependency verifier accepts exact synthetic inputs and refuses malformed grammar, stale digests, mismatched manifests, missing roles or categories, expired exceptions, bad tarballs and trailing newlines before installation; the CI bootstrap and shared staged-input parser fail closed on empty or partial staged variables |
| `test/unit/release-contract-vectors.test.ts` | the validators consume all 90 applicable cases in a committed focused extraction of the central release-3a90d06 vectors (14 positive and 76 negative), including staged dependencies, every inventory entry case, all six exact #30 release profiles including service image targets, nested version-source paths, raw version-source path refusals, inventory identities and signing exceptions |
| `test/unit/docs-drift.test.ts` | every page names the exact host, the package pins and the release tag docs, the deleted legacy pin is absent, links resolve, and each suite is on this page |
| `test/conformance/fixture.test.ts` | the recorded answers, the action's preview and commit, and the emitted events replay through the handlers, so an answer cannot drift |
| `test/host/act.test.ts` | the action through `act` and the real trusted `register`: a preview that writes nothing, a granted commit answering `{ output, trust }`, the write in the feed, a spent plan refused, allow-by-default under `access: "all"`, forced asks under `access: "ask-changes"`, read-only refusals, and explicit deny rules |
| `test/host/entry.test.ts` | `createPlugin` and `setup` from `src/index.ts`: the entry point passes the grant verifier, so a commit without it is `GRANT_INVALID` |
| `test/host/host.test.ts` | the host gate: OpenCode 2.6.7 and other releases start with truthful tested or untested status, a missing required API is refused and named, and `allowUntestedHost` does not widen the gate |
| `test/host/skills.test.ts` | every skill loads in a real OpenCode 2.6.7 host, with the description it wrote |

`test/support/` holds the runtime and the call a handler test drives, so a test builds one call and not a whole plugin.
`test/fixtures/release-3a90d06-focused.json` is the committed byte-preserved focused projection of the shared central
vectors at signed master commit 3a90d06d28023ba90fb2d9c9f1c3c5c11db94402: all 90 applicable staged-dependency, inventory
and release cases (14 positive and 76 negative) out of the full 46 positive and 191 negative corpus, with each source
file's byte length, SHA-256 digest and case count recorded in the fixture. Generated-copy rewriting excludes the
fixture, the canonical staged-contract module and its two contract test suites, so a copy keeps them byte-for-byte and
runs the same vector suite without an environment path in local and CI runs.

## The generated cold copy

`npm run check` ends with `node scripts/check-cold-copy.mjs`. Supply the external staged input with
`PLUGIN_CONTRACT_STAGED_LOCK` and `PLUGIN_CONTRACT_STAGED_ASSETS`, or pass `--staged-lock` and `--staged-assets`. It
copies the repository without `node_modules`, installs the development tools cold, generates
`@we-the-rebel-alliance/acme-plugin` with `scripts/new-plugin.sh acme`, then copies the generated tree cold and checks
it. The generated tree is installed from the pinned contract beta tag; when an explicit staged input is supplied, a
separate copy is installed from the verified staged bytes. Both paths
check the generated lock, version, release tag docs, packaged files, skill and host checks. The script refuses a
stale digest, a v1 manifest and the deleted legacy contract pin.

## Package exports

`npm run pack` extracts the release tarball into an isolated consumer. It reads the manifest and presentation by
package name and checks that every exported icon matches its source bytes. The consumer never starts the server.

## The recorded fixture

`fixtures/conformance.json` is the plugin's evidence to the conformance kit. This repository records the fake provider;
`npm run fixtures` rebuilds the recording, and `test/conformance/fixture.test.ts` replays it. Once a real provider
replaces the fake one, record from two accounts instead:

```sh
npx plugin-kit record --account work
npx plugin-kit record --account personal
```

## The real host

`test/host/skills.test.ts` registers every skill with the real `@opencode/plugin` 2.6.7 host, not a stub, so a skill
OpenCode would reject fails the test. CI also installs the pushed commit with OpenCode 2.6.7 in an isolated home to
check the installed server, presentation and icons. The manifest keeps `tested` empty until stock binary proof.

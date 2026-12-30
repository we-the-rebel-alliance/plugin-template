# plugin-template

<!-- header:start -->
<!-- header:meta {"title":"Plugin Template","tagline_1":"Start every plugin compliant.","tagline_2":"One contract, five doors, zero boilerplate.","strip":"plugin-contract \u00b7 plugin-kit T0/T1 \u00b7 reusable CI \u00b7 OpenMono docs","licence":"MIT","lang":"TypeScript","has_release":true} -->

<div align="center">

[![ci](https://github.com/we-the-rebel-alliance/plugin-template/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/plugin-template/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg)](https://we-the-rebel-alliance.github.io/plugin-template/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/plugin-template?include_prereleases&label=release&logo=github)](https://github.com/we-the-rebel-alliance/plugin-template/releases)
[![licence](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)
[![runtime](https://img.shields.io/badge/runtime-TypeScript-orange.svg)](#development)

</div>

```text
 ____  _             _         _____                    _       _
|  _ \| |_   _  __ _(_)_ __   |_   _|__ _ __ ___  _ __ | | __ _| |_ ___
| |_) | | | | |/ _` | | '_ \    | |/ _ \ '_ ` _ \| '_ \| |/ _` | __/ _ \
|  __/| | |_| | (_| | | | | |   | |  __/ | | | | | |_) | | (_| | ||  __/
|_|   |_|\__,_|\__, |_|_| |_|   |_|\___|_| |_| |_| .__/|_|\__,_|\__\___|
               |___/                             |_|

   Start every plugin compliant.
   One contract, five doors, zero boilerplate.
```

<div align="center">

**Start every plugin compliant. One contract, five doors, zero boilerplate.**
plugin-contract · plugin-kit T0/T1 · reusable CI · OpenMono docs

[Docs](https://we-the-rebel-alliance.github.io/plugin-template/) · [Quickstart](#30-second-start) · [Contract](docs/reference/contract.md) · [Development](#development) · [Security](https://github.com/we-the-rebel-alliance/plugin-template/security/policy)

</div>

<!-- header:end -->

Example is a conforming beta OpenCode plugin on [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract)
v2: it reads one account's messages through an MCP server that holds the credentials, reports status and probe answers,
and sends one message after a preview a person confirms. Every answer comes from a deterministic fake provider, so its
tests and its conformance fixture run with no network and no sign-in.

This repository is a template. Copy it, run `npm ci --ignore-scripts`, then run `scripts/new-plugin.sh <name>` (2 to 31
lowercase letters or digits). The script renames every placeholder, rebuilds `dist/index.js`, records
`fixtures/conformance.json`, removes itself and `scripts/check-cold-copy.mjs`, and leaves a clean v2 plugin. Run
`npm run check` to verify the copy. The conformance gate runs on a generated cold copy, because this repository's own
package is named for the template repository rather than for the example plugin. `package.json` pins
`@we-the-rebel-alliance/plugin-contract`, so a normal install needs no external staged inputs.
[Replace the fake provider](docs/guides/replace-the-provider.md) then lists the pages to rewrite for the vendor.

## What it does

- **Reads one account's messages.** `events_list` pages the `messages` source oldest first, within the channels the
  person confirmed, and answers a cursor for what follows.
- **Lists the channels a person can confirm.** `list_channels` names them for the source's scope, so a person grants
  one channel and not another.
- **Identifies an account and its scopes.** `probe` answers one alias's owner and the scopes its sign-in holds, and
  reads no messages.
- **Says what is running.** `status` reports the plugin's version, the OpenCode host, every alias and the one next step.
- **Serves several aliases at once.** One MCP server per alias, each signed in separately: `example`,
  `example-work` and `example-personal`.
- **Sends one message, previewed first.** `plan_send` previews the exact words, the channel they reach and the cost, and
  `send_message` commits only the plan a person confirmed, then emits `changed` so every app re-reads the feed.
- **Gives the agent one skill.** The `example` skill says when to read, which account to pass, when to preview a send,
  shows titled inputs and what each error means.

## Contract

- **For:** a conforming beta OpenCode plugin on plugin-contract v2, whose vendor holds the credentials in an MCP server:
  one account per alias, one events source and one write.
- **Not for:** a real vendor integration as shipped: the provider is fake and every answer is invented. A plugin for a
  real service replaces `src/provider/` and lives in its own `<name>-plugin` repository.
- **Publishes:** a GitHub Release for each release tag (`v<version>` matching `package.json`) with the packed plugin
  tarball (manifest capabilities version 2, on plugin-contract v2) and the release assets; nothing to npm.
- **Consumes:** `@we-the-rebel-alliance/plugin-contract` v0.8.3, at commit `cccf84a31421717b335bde9f7d06bf86e5a863ec`, pinned directly in `package.json`. OpenCode's
  `@opencode/plugin` and `@opencode/sdk` 2.6.7 are pinned exactly in `devDependencies`. It has no runtime dependency:
  the contract modules are bundled into `dist/index.js`.
- **Run by:** the plugin repositories that start from it; `deploy` does not run it.

## Highlights

- **A neutral connection screen.** Hosts can [read the account prompt and icons](docs/guides/connection-presentation.md)
  without loading the server and apply their own branding.
- **No runtime dependency.** The contract is bundled into the committed `dist/index.js`, so an install builds nothing.
- **No credential in the plugin.** The vendor's MCP server holds it, and OpenCode keys OAuth per server.
- **Three access levels.** `all`, `ask-changes` and `read-only`, wired through the contract. Under `all` every
  non-denied method runs without a forced prompt, `ask-changes` asks before the one write and `read-only` refuses it;
  manifest `effect: "deny"` and explicit OpenCode ask and deny rules always apply.
- **Untrusted by default.** Every answer is `trust: "untrusted"`, and the provider screens secrets and instruction-shaped
  text before it delivers an event.
- **A truthful beta host gate.** `assertHost` checks the required host APIs and starts on any OpenCode release. OpenCode 2.6.7 is the target and `tested` stays empty until stock binary proof, so status reports an untested release in `host.note`; only a missing required API is refused, with its name. `allowUntestedHost` is reserved and ignored.
- **Generated docs.** The capability and error tables in this README come from `package.json` `capabilities`.
- **One recorded fixture.** The conformance answers replay through the handlers, so an answer cannot drift.

## 30-second start

This template is the demonstration: it has no plugin of its own to install. A copy installs from its own published
release tag:

```sh
opencode plugin add github:we-the-rebel-alliance/<name>-plugin#v0.0.0-beta
```

To try a copy before its first tag, run `npm run bundle`, then name its folder in the `opencode.json` of a project
(`opencode plugin add` takes only npm and Git packages):

```json
{ "plugins": ["file:///absolute/path/to/<name>-plugin"] }
```

On first use, ask the agent for the plugin's `status`: it names the version, the OpenCode host, the `default` alias and
the one next step. The
[quick start](https://we-the-rebel-alliance.github.io/plugin-template/getting-started/quick-start/) adds an alias, reads
the first page and previews a message.

## Documentation

- **Getting started:** [installation](https://we-the-rebel-alliance.github.io/plugin-template/getting-started/installation/)
  and [quick start](https://we-the-rebel-alliance.github.io/plugin-template/getting-started/quick-start/).
- **Guides:** [read messages](https://we-the-rebel-alliance.github.io/plugin-template/guides/read-messages/),
  [send a message](https://we-the-rebel-alliance.github.io/plugin-template/guides/send-a-message/) and
  [replace the fake provider](https://we-the-rebel-alliance.github.io/plugin-template/guides/replace-the-provider/).
- **Reference:** [contract](https://we-the-rebel-alliance.github.io/plugin-template/reference/contract/),
  [capabilities](https://we-the-rebel-alliance.github.io/plugin-template/capabilities/),
  [configuration](https://we-the-rebel-alliance.github.io/plugin-template/configuration/),
  [accounts](https://we-the-rebel-alliance.github.io/plugin-template/accounts/),
  [automations](https://we-the-rebel-alliance.github.io/plugin-template/automations/),
  [access](https://we-the-rebel-alliance.github.io/plugin-template/reference/access/),
  [errors](https://we-the-rebel-alliance.github.io/plugin-template/reference/errors/) and
  [security](https://we-the-rebel-alliance.github.io/plugin-template/security/).
- **Development:** [architecture](https://we-the-rebel-alliance.github.io/plugin-template/architecture/),
  [testing](https://we-the-rebel-alliance.github.io/plugin-template/development/testing/),
  [CI](https://we-the-rebel-alliance.github.io/plugin-template/development/ci/) and
  [release](https://we-the-rebel-alliance.github.io/plugin-template/development/release/).

## Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | none |
| `probe` | read | optional | `example.users.get` |
| `events_list` | read | optional | `example.messages.list`, `example.users.get` |
| `list_channels` | read | optional | `example.channels.list` |
| `plan_send` | read | optional | `example.messages.send`, `example.channels.list` |
| `send_message` | send | optional | `example.messages.send` |

### Sources

| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |
|---|---|---|---|---|---|---|---|
| `example.messages` | events | `message` | `events_list` | chat | true | `example.messages.list`, `example.users.get` | free |

### Actions

| Action | Effects | Preview | Commit |
|---|---|---|---|
| `example.messages.send` | notify | `plan_send` | `send_message` |

### Bus events

`rpc.example.changed`
<!-- /generated:capabilities -->

## Errors

<!-- generated:errors -->
| Code | Meaning |
|---|---|
| `NEEDS_SIGN_IN` | the account is not signed in |
| `SCOPE_MISSING` | the call needs a scope the person has not confirmed |
| `ACCOUNT_REQUIRED` | the plugin serves several accounts and the call names none |
| `ACCOUNT_UNKNOWN` | the call names an alias the plugin does not serve |
| `ACCOUNT_MISMATCH` | the item belongs to another account |
| `CURSOR_INVALID` | the cursor is malformed, or belongs to another source, account or scope |
| `CURSOR_EXPIRED` | the provider no longer keeps the history the cursor names |
| `RATE_LIMITED` | the provider asked the plugin to slow down |
| `BUDGET_EXCEEDED` | the read would cost more than the person allows |
| `SOURCE_DISABLED` | the person turned this source or action off |
| `TOO_LARGE` | the answer is larger than the source's maxBytes |
| `INPUT_INVALID` | the input does not match the method's schema |
| `SOURCE_UNKNOWN` | the plugin declares no such source |
| `NOT_FOUND` | the requested item does not exist |
| `SCHEMA_VIOLATION` | an answer does not keep the contract's shape |
| `PERMISSION_DENIED` | the person's grant does not cover the call, or the person declined the change |
| `PLAN_INVALID` | the plan is missing, or belongs to another method |
| `PLAN_USED` | the plan is already in flight or failed after starting |
| `GRANT_INVALID` | the action grant did not verify, or was already spent |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested range |
| `OPTIONS_INVALID` | the plugin's options do not match their schema |
| `UNAVAILABLE` | the provider could not be reached |
<!-- /generated:errors -->

## Development

Node 24 builds the plugin. `dist/index.js` is committed, because a tag installs with no build, so run `npm run bundle`
after a source change and commit it with the change. After changing the fake provider or a preview line, run
`npm run fixtures` to update `fixtures/conformance.json`.

```sh
npm ci --ignore-scripts
npm run check
npm run test
```

`package.json` pins `@we-the-rebel-alliance/plugin-contract` directly, so a clean checkout needs no extra environment
variables. `npm run check` is the gate CI runs: lint, typecheck, the bundle diff, the tests, the pack check,
`plugin-kit docs --check` and the generated cold copy's conformance checks (which becomes `plugin-kit check` in a
renamed copy). `npm run test` runs the tests alone.

If you need to test against an unpublished contract tarball from outside the repository, `scripts/staged-contract.mjs`
and `node scripts/bootstrap-ci.mjs` accept external `staged-dependency.v1` inputs.

Build the documentation site the way CI does:

```sh
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the layout, the conventions and the pull request rules, and
[AGENTS.md](AGENTS.md) is the working guide.

## Release

A release is an annotated `v<version>` tag on a green commit of `master`, matching `package.json` (for example,
`v0.0.0-beta` for `0.0.0-beta`). A new plugin enables its release workflow
and pushes `v<version>` to publish its GitHub Release. Releases are not published to npm; a consumer pins
`github:<owner>/<name>-plugin#v<version>`. The steps are in
[release](https://we-the-rebel-alliance.github.io/plugin-template/development/release/).

## Licence

MIT. See [LICENSE](LICENSE).

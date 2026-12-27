# Installation

Example is an OpenCode plugin with no runtime dependency: the committed `dist/index.js` carries the contract, so an
install builds nothing and needs no package from npm.

## Install

This template is the demonstration: it has no plugin of its own to install. A copy installs from its own release tag:

```sh
opencode plugin add github:we-the-rebel-alliance/<name>-plugin#v<version>
```

For example, the first beta of a new plugin uses `v0.0.0-beta` for `0.0.0-beta`.

The plugin targets OpenCode 2.6.7 and was not assigned a tested release in the manifest yet: `tested` stays empty
until stock binary proof. Another release starts and reports untested status in `host.note`; only a missing required
host API is refused, naming it, and `allowUntestedHost` is reserved and ignored.

## From a checkout

To work on the plugin, or to run it before its first tag, clone it, install the development tools, resolve the
pinned contract or supply an exact staged dependency input, then run the gate:

```sh
git clone https://github.com/we-the-rebel-alliance/plugin-template
cd plugin-template
export PLUGIN_CONTRACT_STAGED_LOCK="<path/to/staged-dependency.json>"
export PLUGIN_CONTRACT_STAGED_ASSETS="<path/to/assets>"
node scripts/bootstrap-ci.mjs
npm run check
```

The staged lock and assets are explicit external inputs in the shared `staged-dependency.v1` format. `bootstrap-ci.mjs`
verifies both nonempty inputs before installing, runs `npm ci --ignore-scripts`, and extracts only the verified tarball;
never commit the tarball, the lock or a development sample as a production pin.

Then add the checkout's commit as a plugin:

```sh
opencode plugin add "github:we-the-rebel-alliance/plugin-template#<commit>"
```

## What the install carries

`npm pack` ships `package.json`, `dist/index.js`, the `example` skill, `presentation.v1.json`, the icons,
`README.md`, `LICENSE` and `NOTICE`.
`NOTICE` carries the licence of every package inlined into the bundle.

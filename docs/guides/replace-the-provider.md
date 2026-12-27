# Replace the fake provider

Replace the fake client in `src/provider/client.ts`. Then update the manifest and the
[connection screen](connection-presentation.md) with the provider name, sign-in instructions and approved icons.
Keep the handlers, answer checks and error map in sync with what the provider returns.

## The one file

`src/provider/client.ts` exports `mcpServerUrl`, `SOURCE`, `SCOPE_KEYS`, `createProvider` and the `Provider` type the
handlers use. The fake answers are invented; a connector answers from the vendor's MCP server instead. The endpoint
itself is module-local: name the vendor's URL there once, and every account's server URL follows from it.

Keep the contract's shape:

- `eventsListResult` builds a page with `events`, `cursor`, `more` and `refused`;
- `encodeBoundCursor` and `decodeBoundCursor` bind the cursor to the plugin, source, account and scope;
- `screenEvents` refuses an item that holds a secret or instruction-shaped text;
- `fitPage` bounds a page by the call's `limit` and the source's `maxBytes`;
- `probeResult` answers the owner and the scopes the sign-in holds.

## The manifest

`package.json` `capabilities` is the source of truth. Change the operations to the vendor's own names, and keep one
entry per call the handlers make:

```json
"probe": {
  "class": "read",
  "accounts": "optional",
  "operations": ["acme.users.get"]
}
```

The account profile moves too: `accounts.additionalProperties` declares the fields the vendor needs, such as a region or
a workspace. A profile the vendor does not need stays empty. Keep manifest version 2, give each source its `category`,
`private`, `operations` and `cost`, and give each action `title`, `description`, `reversible` and its `effects` list;
the method `effect` (ask or deny) stays separate from the action's effects.

## The tests

- `test/unit/provider.test.ts` proves the fake provider's pages, cursors, scope, `maxBytes` fit and refusals. Replace it
  with the same cases for the vendor's client.
- `test/conformance/fixture.test.ts` replays `fixtures/conformance.json` through the handlers. Record it again with
  `npx plugin-kit record --account work` and `--account personal`, which redacts credentials, emails, phone numbers and
  home directories before writing.
- `test/host/host.test.ts` keeps the host gate, and `test/host/skills.test.ts` keeps the skill registration; neither
  needs a change.

## The docs

The tables in this site and in the README are generated from the manifest. Run `npm run docs`, then `npm run check`, and
commit the result with the change.

The rest of the site describes the fake provider. Rewrite it for the vendor:

- `mkdocs.yml`: `site_description`, and the nav when the pages change.
- `docs/index.md`: the subtitle, the paragraphs under it and "What it is not".
- `docs/getting-started/`: the install commands, and the quick start's aliases and payloads.
- `docs/guides/read-messages.md`: the fake provider's pages and cursors.
- `docs/reference/access.md` and `docs/reference/errors.md`: the vendor's scopes and errors, where they differ.
- `docs/security.md` and `docs/architecture.md`: what leaves the machine, and the provider's place in it.
- `README.md`: the title, the first paragraph, the highlights and the 30-second start.

The `docs` job in `ci.yml` and the `docs.yml` workflow stay as they are: `mkdocs build --strict` must pass, and the site
publishes to the plugin's Pages.

## The whole gate

```sh
export PLUGIN_CONTRACT_STAGED_LOCK="<path/to/staged-dependency.json>"
export PLUGIN_CONTRACT_STAGED_ASSETS="<path/to/assets>"
node scripts/bootstrap-ci.mjs
npm run check
```

`npm run check` runs lint, typecheck, the bundle, the tests, the pack check, the docs check and the generated cold
copy check, which runs `plugin-kit check` on the renamed copy. A source change also needs `npm run bundle`, because
`dist/index.js` is committed and a tag installs it with no build.

# Changelog

## 0.0.2 (2026-12-01)

- The plugin runs on plugin-contract v0.1.1 and records the contract's event envelope: a ready account writes
  `account.signed_in` once, and a repeated state writes nothing.
- A development install resolves `cross-spawn` 7.1.2, past GHSA-ghv9-86vm-4v8m, so a vulnerable copy is no longer
  installed.

## 0.0.1 (2026-12-01)

- The Release reports the conformance of a copy renamed by `scripts/new-plugin.sh`, so `conformance.json` is a passing
  report instead of the template's own `names.package` failure. `scripts/check-copy.mjs --json <path>` writes it.
- `SHA256SUMS` names each release file by its bare name, so `sha256sum -c SHA256SUMS` passes in a download folder.

## 0.0.0 (2026-11-25)

- The template: `Plugin.define`, `assertHost`, one `register` call, the `mcp` account mechanism with `work` and
  `personal`, a fake provider, one events source, `status` through `statusAnswer`, `probe`, generated docs and the
  conformance fixture.
- The shared `STATUS_SCHEMA`, `PAGE_SCHEMA`, `PROBE_SCHEMA`, `LIST_OPTIONS_SCHEMA` and `EVENTS_LIST_INPUT_SCHEMA`, and
  a page bounded by the source's `maxBytes`.
- Skills: `src/skills.ts` reads `skills/<name>/SKILL.md` and registers each one through `ctx.skill.transform`, so every
  plugin copied from this repository ships skills OpenCode actually loads.
- Skills: the YAML frontmatter is parsed with `yaml`, so `description: >` and `description: |` register the folded or
  literal text instead of the marker; an empty description or a bare `>`/`|` is refused with a schema error.
- NOTICE carries the verbatim licences of every package bundled into `dist/`: the contract, `yaml`, and the `zod`
  that the contract's prebundled dist carries. `npm pack` ships NOTICE and the pack check lists it. The NOTICE test
  shares the bundle options, follows the contract's own resolution for `zod`, accepts `LICENSE.md`/`LICENCE*` spellings,
  and rejects unversioned or extra blocks.
- The fake provider orders its feed by `(occurred_at, external_id)` and keeps that pair in its cursor, so two messages
  at the same time are paged without a skip or a repeat.
- Tests under `test/unit/`, `test/conformance/` and `test/host/`, a biome lint gate and a pack check.
- The repository style: the README has the standard's title, what it does, highlights, 30-second start, documentation,
  development, release and licence sections, with links that resolve and the generated capability and error tables.
- The docs site: MkDocs on the Material theme, `docs/index.md`, getting started, guides, reference and development
  pages, the CSS and JavaScript the theme loads, and a pinned `docs/requirements.txt`. The `docs` job builds it with
  `mkdocs build --strict` on the public runner and the required `ci` job needs it; `docs.yml` publishes it to GitHub
  Pages, with the deploy held to a push to master.
- `test/unit/repository.test.ts` keeps the README, the site, the workflows and the legacy words in place, and proves a
  renamed copy keeps them too.

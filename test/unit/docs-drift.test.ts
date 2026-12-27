/**
 * The docs against the files that decide them, so a bump or a rename cannot leave a page behind. Every assertion here
 * reads its truth from `package.json`, `package-lock.json`, the recorded fixture or the tree itself, never from a
 * number restated in prose.
 */
import assert from "node:assert/strict"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))))

const read = (path: string): string => readFileSync(join(root, path), "utf8")

/** Every page a person reads: the README, the working guides and the docs site. */
function pages(): string[] {
  const docs = readdirSync(join(root, "docs"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .map((path) => `docs/${path}`)
  return ["README.md", "AGENTS.md", "CONTRIBUTING.md", ...docs]
}

interface Manifest {
  readonly version?: string
  readonly devDependencies?: Record<string, string>
  readonly capabilities?: { readonly plugin?: { readonly host?: { readonly opencode?: string; readonly tested?: readonly string[] } } }
}

const manifest = JSON.parse(read("package.json")) as Manifest

test("the manifest names the exact beta host and the pinned host packages, and no page names an older host", () => {
  const host = manifest.capabilities?.plugin?.host
  assert.equal(host?.opencode, "2.6.7", "package.json capabilities.plugin.host.opencode must be exactly 2.6.7")
  assert.deepEqual(host?.tested, [], "tested stays empty until stock binary proof")
  for (const name of ["@opencode/plugin", "@opencode/sdk"]) {
    assert.equal(String(manifest.devDependencies?.[name]), "2.6.7", `package.json must pin ${name} to 2.6.7`)
  }
  const shapes = [
    /tested on `?(\d+\.\d+\.\d+)`?/g,
    /@opencode\/(?:plugin|sdk)`? (\d+\.\d+\.\d+)/g,
    /(?:installs?|real) OpenCode `?(\d+\.\d+\.\d+)`?/g,
  ]
  for (const page of pages()) {
    const text = read(page)
    for (const shape of shapes) {
      for (const match of text.matchAll(shape)) {
        assert.equal(match[1], "2.6.7", `${page} names OpenCode ${match[1]}, not the exact beta host 2.6.7`)
      }
    }
    for (const older of ["2.6.6", "2.6.4", "2.5.1", "2.7.0"]) {
      assert.ok(!text.includes(older), `${page} names the retired or unsupported OpenCode release ${older}`)
    }
  }
})

test("the deleted contract pin is absent, and any production pin is an exact beta tag with a full commit", () => {
  const legacyCommit = "2b82d278d07186852382fba26b51f974f3529466"
  const manifestText = read("package.json")
  const lockText = read("package-lock.json")
  assert.ok(!manifestText.includes("v0.10.0"), "package.json carries the deleted v0.10.0 contract pin")
  assert.ok(!manifestText.includes(legacyCommit), "package.json carries the deleted legacy commit")
  assert.ok(!lockText.includes(legacyCommit), "package-lock.json carries the deleted legacy commit")
  const lock = JSON.parse(lockText) as {
    readonly packages?: Record<string, { readonly version?: string; readonly resolved?: string }>
  }
  const dev = manifest.devDependencies?.["@we-the-rebel-alliance/plugin-contract"]
  const contract = lock.packages?.["node_modules/@we-the-rebel-alliance/plugin-contract"]
  if (dev === undefined) {
    assert.equal(contract, undefined, "the lockfile resolves plugin-contract without a package.json production pin")
    assert.ok(!lockText.includes("node_modules/@we-the-rebel-alliance/plugin-contract"), "the lockfile carries a contract resolution with no pin")
  } else {
    const match = /^(?:git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git|github:we-the-rebel-alliance\/plugin-contract)#(?:v((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)|beta-v0\.0\.(0|[1-9][0-9]*))$/.exec(dev)
    assert.ok(match !== null, `package.json pins plugin-contract ${dev}, not a supported version tag`)
    const version = match[1] ?? `0.0.${match[2]}-beta`
    assert.equal(contract?.version, version, "the lockfile contract version does not match its tag")
    const commit = /#([0-9a-f]{40})$/.exec(String(contract?.resolved))?.[1]
    assert.ok(commit !== undefined, `the lockfile contract resolution ${String(contract?.resolved)} names no full commit`)
    for (const page of pages()) {
      const text = read(page)
      for (const found of text.matchAll(/plugin-contract` v(\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?)/g)) {
        assert.equal(found[1], version, `${page} names plugin-contract v${found[1]}, and the lockfile resolves ${version}`)
      }
      for (const found of text.matchAll(/`([0-9a-f]{40})`/g)) {
        assert.equal(found[1], commit, `${page} names the contract commit ${found[1]}, and the lockfile resolves ${commit}`)
      }
    }
  }
  for (const page of pages()) {
    const text = read(page)
    assert.ok(!text.includes("2b82d278d07186852382fba26b51f974f3529466"), `${page} names the deleted legacy contract commit`)
    assert.ok(!text.includes("plugin-contract.git#v0.10.0"), `${page} pins the deleted legacy contract tag`)
    assert.ok(!text.includes("v0.10.0"), `${page} names the deleted legacy contract release`)
  }
})

test("the release docs describe the v<version> tag flow and keep the pinned plugin release caller", () => {
  const page = read("docs/development/release.md")
  assert.match(page, /annotated `v<version>` tag on a green commit of `master`/)
  assert.doesNotMatch(page, /plugin-kit release/, "docs/development/release.md shows the retired plugin-kit release command")
  assert.doesNotMatch(page, /github:we-the-rebel-alliance\/plugin-template#v/, "docs/development/release.md shows an old v* tag")
  assert.match(page, /reusable-plugin-release\.yml@[0-9a-f]{40}/, "docs/development/release.md shows no pinned reusable-plugin-release.yml caller")
  assert.doesNotMatch(page, /reusable-release\.yml/, "docs/development/release.md names reusable-release.yml instead of reusable-plugin-release.yml")
  assert.doesNotMatch(page, /kind:\s*plugin/, "docs/development/release.md passes the unsupported kind input")
})

test("every page reads the page it links to, and the docs site names every page", () => {
  for (const file of pages()) {
    const text = read(file).replace(/```[\s\S]*?```/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/`[^`\n]*`/g, "")
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const link = match[1] ?? ""
      if (/^(?:https?:|mailto:|#)/.test(link)) continue
      const path = link.split("#")[0] ?? ""
      if (path === "") continue
      assert.ok(existsSync(join(dirname(join(root, file)), path)), `${file} links to ${link}, which does not exist`)
    }
  }

  // The nav names every page a reader is meant to find. `docs/fonts/*/ATTRIBUTION.md` is deliberate: it is the face's
  // own licence record, beside the face, not a page the site sends a reader to.
  const nav = [...read("mkdocs.yml").matchAll(/:\s*([\w./-]+\.md)\s*$/gm)].map((match) => match[1] ?? "")
  assert.ok(nav.length > 0, "mkdocs.yml names no page in its nav")
  const navved = new Set(nav)
  const unnavved = readdirSync(join(root, "docs"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .filter((path) => !/^fonts\/.+\/ATTRIBUTION\.md$/.test(path))
    .filter((path) => !navved.has(path))
  assert.deepEqual(unnavved, [], "docs/ holds a page mkdocs.yml's nav does not name")
  for (const page of navved) assert.ok(existsSync(join(root, "docs", page)), `mkdocs.yml's nav names docs/${page}, which does not exist`)
})

test("every suite under test/ is named on the testing page, and in AGENTS.md", () => {
  const suites = readdirSync(join(root, "test"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".test.ts"))
    .map((path) => `test/${path}`)
  assert.ok(suites.length > 0, "test/ holds no suite")
  for (const page of ["docs/development/testing.md", "AGENTS.md"]) {
    const text = read(page)
    for (const suite of suites) assert.ok(text.includes(suite), `${page} does not name ${suite}`)
  }
})

test("the events guide describes the page the handlers answer", () => {
  const guide = read("docs/guides/read-messages.md")
  // The contract answers a read failure as `failed` and a permanent refusal as `refused`; the fake provider never
  // fails a read, so the field it fills is `refused`, and the guide may not call a refusal a failure.
  assert.match(guide, /`refused`/, "docs/guides/read-messages.md does not name the page's refused list")
  assert.doesNotMatch(guide, /refuses it into `failed`/, "docs/guides/read-messages.md puts a refusal in failed[]")
})

test("the errors page says what the generated errors table says", () => {
  const generated = /<!-- generated:errors -->([\s\S]*?)<!-- \/generated:errors -->/.exec(read("README.md"))?.[1] ?? ""
  const rows = (block: string): Map<string, string> =>
    new Map([...block.matchAll(/^\| `([A-Z_]+)` \| (.+?) \|$/gm)].map((match) => [match[1] ?? "", match[2] ?? ""]))
  const table = rows(generated)
  assert.ok(table.size > 0, "README.md has no generated errors table")
  const page = rows(read("docs/reference/errors.md"))
  for (const [code, meaning] of table) {
    assert.equal(page.get(code), meaning, `docs/reference/errors.md's ${code} does not say what the contract's table says`)
  }
  assert.equal(page.size, table.size, "docs/reference/errors.md names a code the contract's table does not")
})

test("the Pages caller grants the shared checkout read access and only the publication rights it needs", () => {
  const file = new URL("../../.github/workflows/docs.yml", import.meta.url)
  const workflow = parse(readFileSync(file, "utf8")) as {
    jobs: { pages: { uses: string; permissions: Record<string, string> } }
  }
  const pages = workflow.jobs.pages
  assert.match(pages.uses, /^we-the-rebel-alliance\/\.github\/\.github\/workflows\/reusable-docs-publish\.yml@[a-f0-9]{40}$/)
  assert.deepEqual(pages.permissions, { contents: "read", pages: "write", "id-token": "write" })
})

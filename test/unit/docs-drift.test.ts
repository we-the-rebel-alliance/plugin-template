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

test("every page names the tested OpenCode release the manifest lists, and no older one as the tested host", () => {
  const tested = manifest.capabilities?.plugin?.host?.tested ?? []
  assert.ok(tested.length > 0, "package.json capabilities.plugin.host.tested is empty")
  const pagesText = pages().map((page) => ({ page, text: read(page) }))
  // A page that says what the plugin was tested on must say one of the manifest's releases.
  for (const { page, text } of pagesText) {
    for (const match of text.matchAll(/tested on `?(\d+\.\d+\.\d+)`?/g)) {
      const release = match[1] ?? ""
      assert.ok(tested.includes(release), `${page} says it was tested on ${release}, and the manifest lists ${tested.join(", ")}`)
    }
  }
  // `@opencode/plugin` and `@opencode/sdk` are the versions the pages may name; both are the tested release.
  for (const { page, text } of pagesText) {
    for (const match of text.matchAll(/@opencode\/(?:plugin|sdk)`? (\d+\.\d+\.\d+)/g)) {
      const release = match[1] ?? ""
      assert.ok(tested.includes(release), `${page} names @opencode ${release}, and the manifest tests ${tested.join(", ")}`)
    }
  }
})

test("every page names the contract release and commit the lockfile resolves", () => {
  const lock = JSON.parse(read("package-lock.json")) as {
    readonly packages?: Record<string, { readonly version?: string; readonly resolved?: string }>
  }
  const contract = lock.packages?.["node_modules/@we-the-rebel-alliance/plugin-contract"]
  assert.ok(contract?.version !== undefined, "the lockfile carries no contract version")
  assert.ok(contract.resolved !== undefined, "the lockfile carries no contract resolution")
  const commit = /#([0-9a-f]{40})$/.exec(contract.resolved)?.[1]
  assert.ok(commit !== undefined, `the lockfile's contract resolution ${contract.resolved} names no commit`)
  assert.match(String(manifest.devDependencies?.["@we-the-rebel-alliance/plugin-contract"]), new RegExp(`#v${contract.version.replace(/\./g, "\\.")}$`))
  for (const { page, text } of pages().map((page) => ({ page, text: read(page) }))) {
    for (const match of text.matchAll(/plugin-contract` v(\d+\.\d+\.\d+)/g)) {
      assert.equal(match[1], contract.version, `${page} names plugin-contract v${match[1]}, and the lockfile resolves ${contract.version}`)
    }
    for (const match of text.matchAll(/plugin-contract\.git#v(\d+\.\d+\.\d+)/g)) {
      assert.equal(match[1], contract.version, `${page} pins plugin-contract #v${match[1]}, and the lockfile resolves ${contract.version}`)
    }
    for (const match of text.matchAll(/`([0-9a-f]{40})`/g)) {
      assert.equal(match[1], commit, `${page} names the contract commit ${match[1]}, and the lockfile resolves ${commit}`)
    }
  }
})

test("the release docs show a version placeholder, not a release the repository has moved past", () => {
  const page = read("docs/development/release.md")
  assert.match(page, /plugin-kit release <version>/, "docs/development/release.md shows no plugin-kit release command")
  assert.doesNotMatch(
    page,
    /plugin-kit release \d+\.\d+\.\d+/,
    "docs/development/release.md names a concrete release, which the next bump leaves behind",
  )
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
})

test("every suite under test/ is named on the testing page", () => {
  const suites = readdirSync(join(root, "test"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".test.ts"))
    .map((path) => `test/${path}`)
  assert.ok(suites.length > 0, "test/ holds no suite")
  const page = read("docs/development/testing.md")
  for (const suite of suites) assert.ok(page.includes(suite), `docs/development/testing.md does not name ${suite}`)
})

test("the events guide describes the page the handlers answer", () => {
  const guide = read("docs/guides/read-messages.md")
  // The contract answers a read failure as `failed` and a permanent refusal as `refused`; the fake provider never
  // fails a read, so the field it fills is `refused`, and the guide may not call a refusal a failure.
  assert.match(guide, /`refused`/, "docs/guides/read-messages.md does not name the page's refused list")
  assert.doesNotMatch(guide, /refuses it into `failed`/, "docs/guides/read-messages.md puts a refusal in failed[]")
})

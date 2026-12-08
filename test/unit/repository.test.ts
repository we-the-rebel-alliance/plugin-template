import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))))

/** The repository style's README sections, in the order it gives them. */
const SECTIONS = [
  "What it does",
  "Contract",
  "Highlights",
  "30-second start",
  "Documentation",
  "Development",
  "Release",
  "Licence",
]

/** The contract's five lines, as the repository style names them. */
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"]

/**
 * The standard's legacy words, as the checker matches them in prose. The brand names are assembled from fragments, so
 * this file carries no whole one: the repository's own brand guard refuses the full name, and it must pass on the file
 * that checks for it.
 */
const LEGACY: ReadonlyArray<readonly [RegExp, string]> = [
  [/joe-broadhead\//, "an old repository path"],
  [/opencode-mem/i, "opencode-mem"],
  [new RegExp(`\\bhey[- ]?${"jel"}${"ly"}\\b`, "i"), "the old app name"],
  [new RegExp(`\\b${"Jel"}${"ly"}\\b`), "the app name, capitalised"],
  [/\bParley\b/, "Parley"],
  [/\bMneme\b/, "Mneme"],
  [new RegExp(`${"to"}${"qan"} artifacts`, "i"), "a product's artifacts"],
  [/\b(?:split from|formerly|moved from|renamed from)\b/i, "history"],
]

interface Job {
  readonly "runs-on"?: unknown
  readonly needs?: unknown
  readonly if?: unknown
  readonly uses?: unknown
  readonly permissions?: Readonly<Record<string, unknown>>
  readonly with?: Readonly<Record<string, unknown>>
  readonly steps?: ReadonlyArray<{ readonly run?: unknown; readonly uses?: unknown }>
}

interface Workflow {
  readonly jobs?: Readonly<Record<string, Job>>
}

const read = (path: string): string => readFileSync(join(root, path), "utf8")

/** A Markdown file's prose: its fenced code blocks, HTML comments and inline code removed. */
function prose(text: string): string {
  return text.replace(/```[\s\S]*?```/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/`[^`\n]*`/g, "")
}

/** Every page a nav names, in order, flattening each section's list. */
function navPages(entries: unknown, into: string[] = []): string[] {
  if (typeof entries === "string") {
    into.push(entries)
    return into
  }
  if (Array.isArray(entries)) {
    for (const entry of entries) navPages(entry, into)
    return into
  }
  if (entries !== null && typeof entries === "object") for (const value of Object.values(entries)) navPages(value, into)
  return into
}

const workflow = (path: string): Workflow => parse(read(path), { logLevel: "error" }) as Workflow

/** The `run` scripts of a workflow's steps, in order across its jobs. */
function stepScripts(path: string): string[] {
  return Object.values(workflow(path).jobs ?? {}).flatMap((job) =>
    (job.steps ?? []).map((step) => (typeof step.run === "string" ? step.run : "")),
  )
}

/** The first step script and trimmed line that match the pattern, with the script's place in the workflow. */
function findLine(path: string, pattern: RegExp): { readonly at: number; readonly line: string } | undefined {
  const scripts = stepScripts(path)
  for (const [at, script] of scripts.entries()) {
    for (const line of script.split("\n")) {
      if (pattern.test(line.trim())) return { at, line: line.trim() }
    }
  }
  return undefined
}

/** What a README misses of the standard's sections, and any that come out of order. */
function readmeProblems(text: string): string[] {
  const heads = [...prose(text).matchAll(/^##\s+(.+)$/gm)].map((match) => (match[1] ?? "").trim())
  const at = SECTIONS.map((section) => heads.findIndex((head) => head.toLowerCase().startsWith(section.toLowerCase())))
  const problems: string[] = []
  at.forEach((position, index) => {
    if (position === -1) problems.push(`no ## ${SECTIONS[index]} section`)
    else if (index > 0 && position < (at[index - 1] ?? -1)) problems.push(`## ${SECTIONS[index]} comes before ## ${SECTIONS[index - 1]}`)
  })
  return problems
}

/** What a document misses of the contract's five lines, or a line that says nothing. */
function contractProblems(text: string): string[] {
  const body = text.replace(/```[\s\S]*?```/g, "").replace(/<!--[\s\S]*?-->/g, "")
  const section = /^#{1,2}\s+Contract\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(body)?.[1] ?? ""
  const problems: string[] = []
  for (const label of CONTRACT) {
    const line = new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*(.*)$`, "m").exec(section)
    if (line === null) problems.push(`no **${label}:** line`)
    else if ((line[1] ?? "").trim() === "") problems.push(`**${label}:** says nothing`)
  }
  return problems
}

interface Site {
  readonly theme?: { readonly name?: unknown; readonly features?: unknown }
  readonly repo_name?: unknown
  readonly repo_url?: unknown
  readonly site_url?: unknown
  readonly edit_uri?: unknown
  readonly strict?: unknown
  readonly markdown_extensions?: unknown
  readonly extra?: { readonly social?: unknown }
  readonly nav?: unknown
}

/** What a docs site misses of the standard: its addresses, every nav page on disk and the pinned requirements. */
function docsSiteProblems(directory: string, repository: string): string[] {
  const site = parse(readFileSync(join(directory, "mkdocs.yml"), "utf8"), { logLevel: "error" }) as Site
  const problems: string[] = []
  if (site.theme?.name !== "material") problems.push("not the Material theme")
  if (site.repo_name !== repository) problems.push(`repo_name is ${String(site.repo_name)}`)
  if (site.repo_url !== `https://github.com/we-the-rebel-alliance/${repository}`) problems.push(`repo_url is ${String(site.repo_url)}`)
  if (site.site_url !== `https://we-the-rebel-alliance.github.io/${repository}/`) problems.push(`site_url is ${String(site.site_url)}`)
  if (site.edit_uri !== "edit/master/docs/") problems.push(`edit_uri is ${String(site.edit_uri)}`)
  if (site.strict !== true) problems.push("strict is not true")
  const features = Array.isArray(site.theme?.features) ? site.theme.features : []
  if (!features.includes("toc.follow")) problems.push("the theme does not follow the table of contents")
  const extensions = Array.isArray(site.markdown_extensions) ? site.markdown_extensions : []
  if (!extensions.includes("tables")) problems.push("the tables extension is missing")
  const social = Array.isArray(site.extra?.social) ? site.extra.social : []
  const socialLink = `https://github.com/we-the-rebel-alliance/${repository}`
  if (!social.some((entry) => typeof entry === "object" && entry !== null && (entry as { link?: unknown }).link === socialLink))
    problems.push("extra.social does not link the repository")
  const pages = navPages(site.nav).filter((page) => page.endsWith(".md"))
  if (pages.length < 4) problems.push("the nav names fewer than four pages")
  for (const page of pages) if (!existsSync(join(directory, "docs", page))) problems.push(`docs/${page} does not exist`)
  if (!existsSync(join(directory, "docs/index.md"))) problems.push("docs/index.md does not exist")
  const requirements = readFileSync(join(directory, "docs/requirements.txt"), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.startsWith("#"))
  if (requirements.length === 0) problems.push("docs/requirements.txt is empty")
  for (const line of requirements) if (!line.includes("==")) problems.push(`docs/requirements.txt leaves ${line} unpinned`)
  return problems
}

test("the README has the repository style's sections, in its order", () => {
  const text = prose(read("README.md"))
  const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim()
  assert.equal(title, "plugin-template")
  assert.match(
    read("README.md"),
    /img\.shields\.io\/github\/v\/release\/we-the-rebel-alliance\/plugin-template/,
    "the README has no latest-release badge",
  )
  assert.deepEqual(readmeProblems(read("README.md")), [])
})

test("the README and the docs state the contract's five lines", () => {
  assert.deepEqual(contractProblems(read("README.md")), [], "README.md does not state the contract")
  assert.deepEqual(contractProblems(read("docs/reference/contract.md")), [], "the contract page does not state the contract")
  const site = parse(read("mkdocs.yml"), { logLevel: "error" }) as { nav?: unknown }
  const entries = Array.isArray(site.nav) ? (site.nav as unknown[]) : []
  const reference = entries
    .filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry === "object")
    .find((entry) => "Reference" in entry)?.Reference
  assert.ok(navPages(reference).includes("reference/contract.md"), "the Reference nav does not name reference/contract.md")
})

test("every local link in the README resolves", () => {
  for (const match of read("README.md").matchAll(/\]\(([^)\s]+)\)/g)) {
    const link = match[1] ?? ""
    if (/^(?:https?:|mailto:|#)/.test(link)) continue
    const path = link.split("#")[0] ?? ""
    assert.ok(existsSync(join(root, path)), `README.md links to ${link}, which does not exist`)
  }
})

/** Every plugin-contract page a Markdown file links to, as the path after `blob/<ref>/`. */
function contractPages(file: string): string[] {
  return [...read(file).matchAll(/https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\/blob\/[^/\s)]+\/([^\s)#]+)/g)].map(
    (match) => match[1] ?? "",
  )
}

test("every link to a plugin-contract page names one under docs/reference/", () => {
  const pages = readdirSync(join(root, "docs"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .map((path) => `docs/${path}`)
  const files = ["README.md", "AGENTS.md", "CONTRIBUTING.md", "CHANGELOG.md", ...pages]
  const links = files.flatMap((file) => contractPages(file).map((page) => ({ file, page })))
  assert.ok(links.length > 0, "no file links to a plugin-contract page")
  for (const { file, page } of links) {
    assert.match(page, /^docs\/reference\/[^/]+\.md$/, `${file} links plugin-contract's ${page}, not a page under docs/reference/`)
  }
  const agentPages = contractPages("AGENTS.md")
  for (const page of ["docs/reference/plugin-standard.md", "docs/reference/contract.md"]) {
    assert.ok(agentPages.includes(page), `AGENTS.md does not link ${page}`)
  }
})

test("the docs site is Material, and every page its nav names exists", () => {
  assert.deepEqual(docsSiteProblems(root, "plugin-template"), [])
  for (const page of ["architecture.md", "security.md"]) {
    assert.ok(existsSync(join(root, "docs", page)), `docs/${page} is missing: the plugin standard fixes its path`)
  }
})

test("the org's defaults are not copied into this repository", () => {
  for (const path of [
    ".github/PULL_REQUEST_TEMPLATE.md",
    ".github/ISSUE_TEMPLATE/bug.yml",
    ".github/ISSUE_TEMPLATE/feature.yml",
    "SECURITY.md",
  ]) {
    assert.ok(!existsSync(join(root, path)), `${path} duplicates a default owned by .github`)
  }
})

test("the contract page documents the copy's conformance check", () => {
  assert.match(
    read("docs/reference/contract.md"),
    /scripts\/check-copy\.mjs/,
    "docs/reference/contract.md does not name the copy's conformance check",
  )
})

test("the required ci job waits for a docs job that builds the site on the public runner", () => {
  const jobs = workflow(".github/workflows/ci.yml").jobs ?? {}
  const docs = jobs.docs
  assert.ok(docs !== undefined, "ci.yml has no docs job")
  assert.equal(docs["runs-on"], "boxd-public")
  assert.ok(
    (docs.steps ?? []).some((step) => typeof step.run === "string" && step.run.includes("mkdocs build --strict")),
    "the docs job does not run mkdocs build --strict",
  )
  const needs = jobs.ci?.needs
  assert.ok(Array.isArray(needs) && needs.includes("docs"), "the ci job does not need docs")
  assert.ok(Array.isArray(needs) && needs.includes("actionlint"), "the ci job does not need actionlint")
  assert.equal(jobs.ci?.if, "always()", "the ci job does not run when an earlier job failed")
  const actionlint = jobs.actionlint
  assert.ok(actionlint !== undefined, "ci.yml has no actionlint job")
  assert.equal(actionlint["runs-on"], "boxd-public")
})

test("the workflows join the merge queue, cancel stale runs and carry no ssh workaround", () => {
  const ci = read(".github/workflows/ci.yml")
  assert.match(ci, /^ {2}merge_group:$/m, "ci.yml does not trigger on merge_group")
  assert.match(ci, /group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}/, "ci.yml has the wrong concurrency group")
  assert.match(
    ci,
    /cancel-in-progress: \$\{\{ github\.ref != 'refs\/heads\/master' \}\}/,
    "ci.yml cancels a master run",
  )
  for (const file of [".github/workflows/ci.yml", ".github/workflows/release.yml"]) {
    assert.doesNotMatch(read(file), /insteadOf/, `${file} still rewrites the contract's ssh URL`)
  }
})

test("the docs workflow deploys to Pages only from a push to master", () => {
  const jobs = workflow(".github/workflows/docs.yml").jobs ?? {}
  for (const [name, job] of Object.entries(jobs)) assert.equal(job["runs-on"], "boxd-public", `the ${name} job does not run on boxd-public`)
  const deploying = Object.entries(jobs).filter(([, job]) =>
    (job.steps ?? []).some((step) => typeof step.uses === "string" && step.uses.startsWith("actions/deploy-pages@")),
  )
  assert.equal(deploying.length, 1, "docs.yml has no single deploy job")
  assert.equal(deploying[0]?.[1].if, "github.event_name == 'push' && github.ref == 'refs/heads/master'")
})

test("the Release's SHA256SUMS names bare files, so sha256sum -c passes on a download", () => {
  const write = findLine(".github/workflows/release.yml", /sha256sum\b.*> .*SHA256SUMS\)?$/)
  assert.ok(write !== undefined, "release.yml writes no SHA256SUMS")
  assert.equal(
    write.line,
    "(cd release && sha256sum -- *.tgz conformance.json > SHA256SUMS)",
    "release.yml writes SHA256SUMS with a folder in each name",
  )
  const check = findLine(".github/workflows/release.yml", /sha256sum -c SHA256SUMS\)?$/)
  assert.ok(check !== undefined, "release.yml does not check SHA256SUMS")
  assert.equal(check.line, "(cd release && sha256sum -c SHA256SUMS)", "release.yml checks SHA256SUMS somewhere else")
  assert.ok(check.at > write.at, "release.yml checks SHA256SUMS before it writes them")

  const directory = mkdtempSync(join(tmpdir(), "release-sums-"))
  const download = mkdtempSync(join(tmpdir(), "release-download-"))
  try {
    mkdirSync(join(directory, "release"))
    writeFileSync(join(directory, "release", "example-0.0.0.tgz"), "the tarball")
    writeFileSync(join(directory, "release", "conformance.json"), "{}\n")
    execFileSync("bash", ["-c", `set -euo pipefail\n${write.line}\n${check.line}`], { cwd: directory, stdio: "pipe" })
    const sums = readFileSync(join(directory, "release", "SHA256SUMS"), "utf8").trim().split("\n")
    assert.equal(sums.length, 2, "SHA256SUMS does not name both release files")
    for (const line of sums) {
      const name = line.split(/\s+/).slice(1).join(" ")
      assert.match(name, /^[^/]+$/, `SHA256SUMS names ${name}, not a bare file beside it`)
    }
    for (const file of ["example-0.0.0.tgz", "conformance.json", "SHA256SUMS"]) {
      copyFileSync(join(directory, "release", file), join(download, file))
    }
    execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: download, stdio: "pipe" })
  } finally {
    rmSync(directory, { recursive: true, force: true })
    rmSync(download, { recursive: true, force: true })
  }
})

test("the Release reports the renamed copy's conformance", () => {
  const report = findLine(".github/workflows/release.yml", /check-copy\.mjs/)
  assert.ok(report !== undefined, "release.yml does not run scripts/check-copy.mjs")
  assert.equal(
    report.line,
    'node scripts/check-copy.mjs --json "$PWD/release/conformance.json"',
    "release.yml does not report the renamed copy's conformance to release/conformance.json",
  )
  const pack = findLine(".github/workflows/release.yml", /npm pack --pack-destination release$/)
  assert.ok(pack !== undefined, "release.yml does not pack the release")
  assert.ok(report.at <= pack.at, "release.yml packs the release before it writes the conformance report")
})

test("check-copy --json writes the renamed copy's passing conformance report", () => {
  const directory = mkdtempSync(join(tmpdir(), "plugin-report-"))
  const report = join(directory, "conformance.json")
  try {
    execFileSync("node", ["scripts/check-copy.mjs", "--json", report], { cwd: root, stdio: "pipe" })
    const checked = JSON.parse(readFileSync(report, "utf8")) as {
      readonly ok?: unknown
      readonly findings?: ReadonlyArray<{ readonly level?: unknown }>
    }
    assert.equal(checked.ok, true, "the copy's conformance report is not a pass")
    assert.deepEqual(
      (checked.findings ?? []).filter((finding) => finding.level === "error"),
      [],
      "the copy's conformance report carries an error",
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("no metadata file or docs page uses a legacy word", () => {
  const pages = readdirSync(join(root, "docs"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .map((path) => `docs/${path}`)
  const files = ["README.md", "mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "package.json", ...pages]
  for (const file of files) {
    const text = prose(read(file))
    for (const [pattern, what] of LEGACY) assert.doesNotMatch(text, pattern, `${file} still uses ${what}`)
  }
})

test("the package, the lockfile and the repository metadata name this repository", () => {
  const pkg = JSON.parse(read("package.json")) as {
    readonly name?: unknown
    readonly private?: unknown
    readonly description?: unknown
    readonly repository?: { readonly url?: unknown }
    readonly homepage?: unknown
    readonly bugs?: { readonly url?: unknown }
    readonly devDependencies?: Record<string, unknown>
  }
  assert.equal(pkg.name, "@we-the-rebel-alliance/plugin-template")
  assert.equal(pkg.private, true, "package.json is not private")
  assert.equal(typeof pkg.description, "string")
  assert.ok(String(pkg.description).length <= 120, "the description is longer than 120 characters")
  assert.doesNotMatch(String(pkg.description), /\.$/, "the description ends with a full stop")
  assert.equal(pkg.repository?.url, "git+https://github.com/we-the-rebel-alliance/plugin-template.git")
  assert.equal(pkg.homepage, "https://github.com/we-the-rebel-alliance/plugin-template#readme")
  assert.equal(pkg.bugs?.url, "https://github.com/we-the-rebel-alliance/plugin-template/issues")
  assert.match(
    String(pkg.devDependencies?.["@we-the-rebel-alliance/plugin-contract"]),
    /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#v\d+\.\d+\.\d+$/,
    "the contract is not pinned over https at a released tag",
  )
  const lock = JSON.parse(read("package-lock.json")) as {
    readonly name?: unknown
    readonly packages?: Record<string, { readonly name?: unknown; readonly resolved?: unknown }>
  }
  assert.equal(lock.name, pkg.name)
  assert.equal(lock.packages?.[""]?.name, pkg.name)
  assert.match(
    String(lock.packages?.["node_modules/@we-the-rebel-alliance/plugin-contract"]?.resolved),
    /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#/,
    "the lockfile does not resolve the contract over https",
  )
  assert.doesNotMatch(read("package-lock.json"), /git\+ssh:/, "the lockfile records an ssh URL")
})

test("a copy is renamed to @we-the-rebel-alliance/<name>-plugin, site and all", (t) => {
  const script = join(root, "scripts/new-plugin.sh")
  if (!existsSync(script)) {
    t.skip("this repository is a copy, so it has no rename step")
    return
  }
  const before = parse(read("mkdocs.yml"), { logLevel: "error" }) as { site_name?: unknown }
  const oldName = String(before.site_name)
  const directory = mkdtempSync(join(tmpdir(), "plugin-rename-"))
  const skip = new Set(["node_modules", ".git", "site", ".venv", "release"])
  try {
    cpSync(root, directory, {
      recursive: true,
      filter: (source) => !relative(root, source).split(/[/\\]/).some((part) => skip.has(part)),
    })
    execFileSync("bash", ["scripts/new-plugin.sh", "acme"], { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    const after = parse(readFileSync(join(directory, "mkdocs.yml"), "utf8"), { logLevel: "error" }) as {
      site_name?: unknown
      site_url?: unknown
    }
    assert.equal(after.site_name, "acme-plugin")
    assert.match(String(after.site_url), /\/acme-plugin\/$/)
    const readme = readFileSync(join(directory, "README.md"), "utf8")
    assert.doesNotMatch(readme, new RegExp(oldName))
    assert.doesNotMatch(readme, /scripts\/new-plugin\.sh/)
    assert.match(readme, /^# Acme$/m)
    assert.match(readme, /\*\*Run by:\*\* the OpenCode hosts that install it/)
    const contractPage = readFileSync(join(directory, "docs/reference/contract.md"), "utf8")
    assert.match(contractPage, /\*\*Run by:\*\* the OpenCode hosts that install it/)
    assert.deepEqual(readmeProblems(readme), [], "the copy's README does not read to the repository style")
    assert.deepEqual(docsSiteProblems(directory, "acme-plugin"), [], "the copy's docs site does not read to the repository style")
    const guide = prose(readFileSync(join(directory, "docs/guides/replace-the-provider.md"), "utf8"))
    assert.doesNotMatch(guide, /\bthe example\b/i, "the copy's guide still calls the plugin the example")
    const pkg = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { name?: unknown }
    assert.equal(pkg.name, "@we-the-rebel-alliance/acme-plugin")
    const lock = JSON.parse(readFileSync(join(directory, "package-lock.json"), "utf8")) as {
      readonly name?: unknown
      readonly packages?: Record<string, { readonly name?: unknown }>
    }
    assert.equal(lock.name, "@we-the-rebel-alliance/acme-plugin")
    assert.equal(lock.packages?.[""]?.name, "@we-the-rebel-alliance/acme-plugin")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the ci job needs a brand guard that proves itself", () => {
  const jobs = workflow(".github/workflows/ci.yml").jobs ?? {}
  const brand = jobs.brand
  assert.ok(brand !== undefined, "ci.yml has no brand job")
  assert.equal(brand["runs-on"], "boxd-public")
  const runs = (brand.steps ?? []).map((step) => (typeof step.run === "string" ? step.run : "")).join("\n")
  assert.match(runs, /node scripts\/brand-guard\.mjs --self-test/, "the brand job does not prove the guard")
  assert.match(runs, /node scripts\/brand-guard\.mjs$/, "the brand job does not run the guard")
  const needs = jobs.ci?.needs
  assert.ok(Array.isArray(needs) && needs.includes("brand"), "the ci job does not need brand")
})

test("the docs job proves the built site carries its faces and asks no font host", () => {
  const docs = workflow(".github/workflows/ci.yml").jobs?.docs
  assert.ok(docs !== undefined)
  const runs = (docs.steps ?? []).map((step) => (typeof step.run === "string" ? step.run : "")).join("\n")
  for (const face of ["OpenMono-Regular.woff2", "OpenMono-Italic.woff2", "OpenMono-SemiBold.woff2", "OpenMono-Bold.woff2"]) {
    assert.ok(runs.includes(face), `the docs job does not check ${face}`)
  }
  assert.match(runs, /--md-code-font: "OpenMono"/, "the docs job does not check the code face")
  assert.match(runs, /fonts.*googleapis/, "the docs job does not refuse a font host")
  for (const path of ["docs/fonts/openmono/OFL.txt", "docs/fonts/openmono/ATTRIBUTION.md", "docs/fonts/inter/InterVariable.woff2", "docs/fonts/inter/OFL.txt"]) {
    assert.ok(existsSync(join(root, path)), `${path} is missing`)
  }
})

test("the site sets code in OpenMono and text in Inter, from its own files", () => {
  const site = read("mkdocs.yml")
  assert.match(site, /^ {2}font: false$/m, "the theme's own font loader is on")
  const css = read("docs/stylesheets/extra.css")
  assert.match(css, /--md-code-font: "OpenMono"/)
  assert.match(css, /--md-text-font: "Inter"/)
  for (const face of ["OpenMono-Regular.woff2", "OpenMono-Italic.woff2", "OpenMono-SemiBold.woff2", "OpenMono-Bold.woff2"]) {
    assert.ok(css.includes(`url("../fonts/openmono/${face}")`), `extra.css declares no ${face}`)
  }
})

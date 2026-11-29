import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))))

/** The repository style's README sections, in the order it gives them. */
const SECTIONS = ["What it does", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"]

/** The standard's legacy words, as the checker matches them in prose. */
const LEGACY: ReadonlyArray<readonly [RegExp, string]> = [
  [/joe-broadhead\//, "an old repository path"],
  [/opencode-mem/i, "opencode-mem"],
  [/\bhey[- ]?jelly\b/i, "HeyJelly"],
  [/\bJelly\b/, "Jelly, capitalised"],
  [/\bParley\b/, "Parley"],
  [/\bMneme\b/, "Mneme"],
  [/toqan artifacts/i, "toqan artifacts"],
  [/\b(?:split from|formerly|moved from|renamed from)\b/i, "history"],
]

interface Job {
  readonly "runs-on"?: unknown
  readonly needs?: unknown
  readonly if?: unknown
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

test("the README has the repository style's sections, in its order", () => {
  const text = prose(read("README.md"))
  const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim()
  assert.equal(title, "Example")
  const heads = [...text.matchAll(/^##\s+(.+)$/gm)].map((match) => (match[1] ?? "").trim())
  const at = SECTIONS.map((section) => heads.findIndex((head) => head.toLowerCase().startsWith(section.toLowerCase())))
  at.forEach((position, index) => {
    assert.notEqual(position, -1, `README.md has no ## ${SECTIONS[index]} section`)
    if (index > 0) assert.ok(position > (at[index - 1] ?? -1), `README.md puts ## ${SECTIONS[index]} before ## ${SECTIONS[index - 1]}`)
  })
})

test("every local link in the README resolves", () => {
  for (const match of read("README.md").matchAll(/\]\(([^)\s]+)\)/g)) {
    const link = match[1] ?? ""
    if (/^(?:https?:|mailto:|#)/.test(link)) continue
    const path = link.split("#")[0] ?? ""
    assert.ok(existsSync(join(root, path)), `README.md links to ${link}, which does not exist`)
  }
})

test("the docs site is Material, and every page its nav names exists", () => {
  const site = parse(read("mkdocs.yml"), { logLevel: "error" }) as { theme?: { name?: unknown }; nav?: unknown }
  assert.equal(site.theme?.name, "material")
  const pages = navPages(site.nav).filter((page) => page.endsWith(".md"))
  assert.ok(pages.length >= 4, "mkdocs.yml names no getting started, guides, reference and development pages")
  for (const page of pages) assert.ok(existsSync(join(root, "docs", page)), `mkdocs.yml names docs/${page}, which does not exist`)
  assert.ok(existsSync(join(root, "docs/index.md")), "docs/index.md does not exist")
  for (const page of ["architecture.md", "security.md"]) {
    assert.ok(existsSync(join(root, "docs", page)), `docs/${page} is missing: the plugin standard fixes its path`)
  }
  const requirements = read("docs/requirements.txt")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.startsWith("#"))
  assert.ok(requirements.length > 0, "docs/requirements.txt is empty")
  for (const line of requirements) assert.match(line, /==/, `docs/requirements.txt leaves ${line} unpinned`)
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
  assert.equal(jobs.ci?.if, "always()", "the ci job does not run when an earlier job failed")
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

test("no metadata file or docs page uses a legacy word", () => {
  const pages = readdirSync(join(root, "docs"), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .map((path) => `docs/${path}`)
  const files = ["README.md", "mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "package.json", ...pages]
  for (const file of files) {
    const text = prose(read(file))
    for (const [pattern, what] of LEGACY) assert.doesNotMatch(text, pattern, `${file} still uses ${what}`)
  }
})

test("a copy is renamed cleanly, site and all", (t) => {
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
    const pkg = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { name?: unknown }
    assert.equal(pkg.name, "@we-the-rebel-alliance/acme-plugin")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

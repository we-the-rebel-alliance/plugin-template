// Generates a new plugin in a clean copy and proves a cold installation against the exact contract input.
//
//   node scripts/check-cold-copy.mjs [--json <path>]
//   node scripts/check-cold-copy.mjs --staged-lock <staged-dependency.json> --staged-assets <directory> [--json <path>]
//
// The staged inputs are external to this repository. Without a final plugin-contract pin in package.json, both
// non-empty staged inputs are required; empty or whitespace-only environment values count as absent, and one input
// without the other fails before any install. When both a pin and staged inputs exist, the generated tree is installed
// and checked against both. The script never copies the repository's node_modules into a generated tree.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "./ci-options.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const skip = new Set(["node_modules", ".git", "site", ".venv", "release"])
const CONTRACT = "@we-the-rebel-alliance/plugin-contract"
const LEGACY_COMMIT = "2b82d278d07186852382fba26b51f974f3529466"

function fail(message) {
  console.error(`check-cold-copy: ${message}`)
  process.exit(1)
}

function copyTree(from, to) {
  cpSync(from, to, {
    recursive: true,
    filter: (source) => !relative(from, source).split(/[/\\]/).some((part) => skip.has(part)),
  })
}

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    env: { ...process.env, ...options.env },
  })
  if (result.status !== 0) {
    const detail = options.capture ? `${result.stdout ?? ""}${result.stderr ?? ""}` : ""
    throw new Error(`${command} ${args.join(" ")} exited ${result.status} in ${cwd}${detail === "" ? "" : `\n${detail}`}`)
  }
  return result.stdout ?? ""
}

function installStaged(copy, options) {
  run(process.execPath, ["scripts/staged-contract.mjs", "--lock", options.lock, "--assets", options.assets], copy)
}

function verifyInstalledContract(copy, expectedVersion) {
  const file = join(copy, "node_modules", ...CONTRACT.split("/"), "package.json")
  if (!existsSync(file)) fail(`the cold install did not resolve ${CONTRACT}`)
  const own = JSON.parse(readFileSync(file, "utf8"))
  assert.equal(own.name, CONTRACT)
  if (expectedVersion !== undefined) assert.equal(own.version, expectedVersion)
}

function checkCanonicalPreserved(source, copy) {
  for (const file of [
    "scripts/staged-contract.mjs",
    "test/fixtures/release-3a90d06-focused.json",
    "test/unit/release-contract-vectors.test.ts",
    "test/unit/staged-contract.test.ts",
  ]) {
    assert.deepEqual(readFileSync(join(copy, file)), readFileSync(join(source, file)), `new-plugin mutated canonical ${file}`)
  }
}

function checkGeneratedMetadata(copy) {
  const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const pkg = JSON.parse(readFileSync(join(copy, "package.json"), "utf8"))
  assert.equal(pkg.name, "@we-the-rebel-alliance/acme-plugin")
  assert.equal(pkg.version, rootPkg.version)
  assert.equal(pkg.private, true)
  assert.equal(pkg.capabilities?.version, 2)
  assert.equal(pkg.capabilities?.plugin?.name, "acme")
  assert.equal(pkg.capabilities?.plugin?.title, "Acme")
  assert.deepEqual(pkg.capabilities?.plugin?.host, { opencode: "2.6.7", tested: [] })
  for (const name of ["@opencode/plugin", "@opencode/sdk"]) assert.equal(pkg.devDependencies?.[name], "2.6.7")
  for (const name of ["dependencies", "peerDependencies"]) assert.equal(pkg[name], undefined, `package.json carries ${name}`)
  for (const name of ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"]) assert.equal(pkg.scripts?.[name], undefined, `package.json carries ${name} script`)
  const capabilities = pkg.capabilities
  const action = capabilities.actions?.[0]
  assert.ok(action !== undefined, "the generated manifest declares no action")
  assert.equal(typeof action.title, "string")
  assert.equal(typeof action.description, "string")
  assert.equal(action.reversible, false)
  assert.deepEqual(action.effects, ["notify"])
  assert.ok(action.input?.properties?.channel?.title && action.input?.properties?.text?.title, "the action's inputs carry no titles")
  const source = capabilities.sources?.[0]
  assert.ok(source !== undefined, "the generated manifest declares no source")
  assert.equal(source.category, "chat")
  assert.equal(source.private, true)
  assert.ok(source.operations?.length > 0)
  assert.deepEqual(source.cost, { class: "free" })

  const presentation = JSON.parse(readFileSync(join(copy, "presentation.v1.json"), "utf8"))
  assert.equal(presentation.schemaVersion, 1)
  assert.equal(presentation.provider.id, "acme")
  assert.ok(existsSync(join(copy, "skills", "acme", "SKILL.md")), "the generated package ships no acme skill")
  assert.ok(existsSync(join(copy, "docs", "development", "release.md")))
  assert.match(readFileSync(join(copy, "docs", "development", "release.md"), "utf8"), /v0\.0\.0-beta/)

  const lock = JSON.parse(readFileSync(join(copy, "package-lock.json"), "utf8"))
  assert.equal(lock.name, pkg.name)
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages?.[""]?.name, pkg.name)
  assert.equal(lock.packages?.[""]?.version, pkg.version)
  assert.deepEqual(lock.packages?.[""]?.devDependencies, pkg.devDependencies)
  for (const name of ["@opencode/plugin", "@opencode/sdk"]) {
    assert.equal(lock.packages?.[`node_modules/${name}`]?.version, "2.6.7", `the lockfile does not resolve ${name} 2.6.7`)
  }
  assert.doesNotMatch(readFileSync(join(copy, "package-lock.json"), "utf8"), /git\+ssh:|file:/)
  assert.doesNotMatch(JSON.stringify(pkg), new RegExp(`${CONTRACT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*#[v]?0\\.10\\.0`))
  assert.ok(!JSON.stringify(pkg).includes(LEGACY_COMMIT), "package.json carries the deleted legacy commit")
  assert.ok(!readFileSync(join(copy, "package-lock.json"), "utf8").includes(LEGACY_COMMIT), "package-lock.json carries the deleted legacy commit")

  const contractSpec = pkg.devDependencies?.[CONTRACT]
  const locked = lock.packages?.[`node_modules/${CONTRACT}`]
  if (contractSpec === undefined) {
    assert.equal(locked, undefined, "the lockfile resolves plugin-contract without a package.json pin")
  } else {
    assert.match(contractSpec, /^(?:git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git|github:we-the-rebel-alliance\/plugin-contract)#(?:v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?|beta-v0\.0\.(?:0|[1-9][0-9]*))$/)
    assert.ok(locked !== undefined, "package.json pins plugin-contract and the lockfile does not resolve it")
    assert.match(String(locked.resolved), /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#[0-9a-f]{40}$/)
    assert.ok(!String(locked.resolved).includes(LEGACY_COMMIT), "the lockfile still resolves the deleted legacy commit")
  }

  const releaseWorkflow = join(copy, ".github", "workflows", "release.yml")
  if (existsSync(releaseWorkflow)) {
    const workflow = readFileSync(releaseWorkflow, "utf8")
    assert.match(workflow, /tags:[\s\S]*["']v\*["']/, "release.yml does not trigger on v* tags")
    assert.match(
      workflow,
      /uses:\s*we-the-rebel-alliance\/\.github\/\.github\/workflows\/reusable-plugin-release\.yml@[0-9a-f]{40}/,
      "release.yml does not pin reusable-plugin-release.yml by full commit",
    )
    assert.match(workflow, /runner:\s*boxd-public/)
    assert.doesNotMatch(workflow, /kind:\s*plugin/, "release.yml passes the unsupported kind input")
  } else {
    console.log("check-cold-copy: no release.yml in template copy")
  }
  return { hasProductionPin: contractSpec !== undefined, spec: contractSpec }
}

function verifyGates(copy, reportPath) {
  run("npm", ["run", "lint"], copy)
  run("npm", ["run", "typecheck"], copy)
  const before = readFileSync(join(copy, "dist", "index.js"))
  run("npm", ["run", "bundle"], copy)
  assert.deepEqual(readFileSync(join(copy, "dist", "index.js")), before, "the generated dist/index.js is not the bundle its sources produce")
  run("npm", ["test"], copy)
  run("npm", ["run", "pack"], copy)
  run("npx", ["--no-install", "plugin-kit", "docs", "--check"], copy)
  const output = run("npx", ["--no-install", "plugin-kit", "check", "--json"], copy, { capture: true })
  const parsed = JSON.parse(output)
  if (parsed.ok !== true) throw new Error(`generated plugin-kit check failed:\n${output}`)
  if (reportPath !== undefined) writeFileSync(reportPath, output)
}

function coldInstall(copy, options, mode) {
  run("npm", ["ci", "--ignore-scripts"], copy)
  if (mode === "published") {
    const spec = JSON.parse(readFileSync(join(copy, "package.json"), "utf8")).devDependencies?.[CONTRACT]
    const match = /#(?:v((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)|beta-v0\.0\.(0|[1-9][0-9]*))$/.exec(spec ?? "")
    assert.ok(match !== null, "the published pin does not name a supported tag")
    verifyInstalledContract(copy, match[1] ?? `0.0.${match[2]}-beta`)
  } else {
    // Remove any installed package first, so the staged bytes are the only source of the contract in this tree.
    rmSync(join(copy, "node_modules", "@we-the-rebel-alliance", "plugin-contract"), { recursive: true, force: true })
    installStaged(copy, options)
    const lock = JSON.parse(readFileSync(options.lock, "utf8"))
    verifyInstalledContract(copy, lock.version)
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const rootHasPin = Object.hasOwn(rootPkg.devDependencies ?? {}, CONTRACT)
  if (!rootHasPin && options.lock === undefined) {
    fail("package.json carries no plugin-contract pin and no staged input was supplied; pass --staged-lock and --staged-assets (or PLUGIN_CONTRACT_STAGED_LOCK and PLUGIN_CONTRACT_STAGED_ASSETS) until the final production pin is handed off")
  }

  const work = mkdtempSync(join(tmpdir(), "plugin-cold-copy-"))
  try {
    const generation = join(work, "generation")
    copyTree(root, generation)
    run("npm", ["ci", "--ignore-scripts"], generation)
    if (rootHasPin) verifyInstalledContract(generation)
    else installStaged(generation, options)
    run("bash", ["scripts/new-plugin.sh", "acme"], generation)
    checkCanonicalPreserved(root, generation)
    checkGeneratedMetadata(generation)

    const generatedBase = join(work, "generated")
    copyTree(generation, generatedBase)
    let reportWritten = false
    const modes = []
    if (rootHasPin) modes.push("published")
    if (options.lock !== undefined) modes.push("staged")
    for (const mode of modes) {
      const copy = join(work, mode)
      copyTree(generatedBase, copy)
      coldInstall(copy, options, mode)
      verifyGates(copy, options.report !== undefined && !reportWritten ? options.report : undefined)
      reportWritten = options.report !== undefined
      console.log(`check-cold-copy: generated @we-the-rebel-alliance/acme-plugin passed cold ${mode} install and gates`)
    }
    if (options.report !== undefined && !reportWritten) fail(`no conformance report was written to ${options.report}`)
    console.log("check-cold-copy: @we-the-rebel-alliance/acme-plugin is a clean v2 plugin")
  } catch (error) {
    console.error(`check-cold-copy: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

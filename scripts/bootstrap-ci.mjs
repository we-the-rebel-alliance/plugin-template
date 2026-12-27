// Bootstraps the development toolchain and the exact verified plugin-contract input for CI or a local checkout.
//
//   node scripts/bootstrap-ci.mjs [--staged-lock <path> --staged-assets <dir>] [--offline] [--verify-only]
//
// Without an approved production pin in package.json the two explicit staged inputs are required; empty or
// whitespace-only environment values count as absent. They are verified before any install: the exact lock, asset
// names, byte lengths, SHA-256 digests, release manifest and tarball package identity, and the repository must be
// we-the-rebel-alliance/plugin-contract. The installer extracts the verified tarball directly and never runs its
// scripts or code. `npm ci` runs with --ignore-scripts so neither package nor caller lifecycle code executes.
// `--offline` adds npm's offline flag for a warmed local cache; no URL is fetched by this script.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { envPath, resolveStagedInputs } from "./ci-options.mjs"
import { CONTRACT_PACKAGE, installStagedContract, verifyStagedContract } from "./staged-contract.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

function fail(message) {
  console.error(`bootstrap-ci: ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const values = {
    lock: envPath(process.env, "PLUGIN_CONTRACT_STAGED_LOCK"),
    assets: envPath(process.env, "PLUGIN_CONTRACT_STAGED_ASSETS"),
    offline: false,
    verifyOnly: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--offline") {
      values.offline = true
      continue
    }
    if (arg === "--verify-only") {
      values.verifyOnly = true
      continue
    }
    if (arg === "--staged-lock" || arg === "--staged-assets") {
      const value = argv[++index]
      if (value === undefined || value.startsWith("--") || value.trim() === "") {
        fail(`${arg} needs a non-empty path`)
      }
      if (arg === "--staged-lock") values.lock = value
      else values.assets = value
      continue
    }
    fail(`unexpected argument ${arg}`)
  }
  try {
    const staged = resolveStagedInputs(values.lock, values.assets, "bootstrap-ci")
    values.lock = staged.lock
    values.assets = staged.assets
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
  return values
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" })
  if (result.status !== 0) fail(`${command} ${args.join(" ")} exited ${result.status}`)
}

const options = parseArgs(process.argv.slice(2))
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const hasPin = Object.hasOwn(pkg.devDependencies ?? {}, CONTRACT_PACKAGE)

if (options.verifyOnly && options.lock !== undefined) {
  const verified = verifyStagedContract({ lockPath: options.lock, assetsDir: options.assets })
  console.log(`bootstrap-ci: verified ${verified.packageName} ${verified.lock.tag} (${verified.lock.commit}) from explicit staged inputs`)
  process.exit(0)
}

if (hasPin) {
  if (options.verifyOnly) {
    console.log(`bootstrap-ci: production pin ${JSON.stringify(pkg.devDependencies[CONTRACT_PACKAGE])} is present in package.json`)
    process.exit(0)
  }
  const npmArgs = ["ci", "--ignore-scripts", ...(options.offline ? ["--offline"] : [])]
  run("npm", npmArgs)
  const installed = join(root, "node_modules", ...CONTRACT_PACKAGE.split("/"), "package.json")
  if (!existsSync(installed)) fail(`the production pin did not install ${CONTRACT_PACKAGE}`)
  const own = JSON.parse(readFileSync(installed, "utf8"))
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"))
  const resolved = lock.packages?.[`node_modules/${CONTRACT_PACKAGE}`]?.version
  if (typeof resolved !== "string" || own.name !== CONTRACT_PACKAGE || own.version !== resolved) fail("the installed contract does not match package-lock.json")
  console.log(`bootstrap-ci: installed ${CONTRACT_PACKAGE} ${own.version} from the production pin`)
  process.exit(0)
}

if (options.lock === undefined) {
  fail("package.json carries no approved plugin-contract pin; supply explicit verified PLUGIN_CONTRACT_STAGED_LOCK and PLUGIN_CONTRACT_STAGED_ASSETS inputs (or --staged-lock and --staged-assets). A clean checkout cannot install or check the contract until the production pin is handed off.")
}

verifyStagedContract({ lockPath: options.lock, assetsDir: options.assets })
run("npm", ["ci", "--ignore-scripts", ...(options.offline ? ["--offline"] : [])])
const installed = installStagedContract({ lockPath: options.lock, assetsDir: options.assets, nodeModules: join(root, "node_modules") })
console.log(`bootstrap-ci: installed verified ${installed.packageName} ${installed.lock.tag} (${installed.lock.commit}); production pin is still pending handoff`)

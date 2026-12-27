// Shared staged-input option parsing for the repository's CI bootstrap and cold-copy check.
import { resolve } from "node:path"

export function envPath(env, name) {
  const value = env[name]
  return typeof value === "string" && value.trim() !== "" ? value : undefined
}

export function resolveStagedInputs(lock, assets, label) {
  if ((lock === undefined) !== (assets === undefined)) {
    throw new Error(`${label}: a staged input needs both a non-empty lock and a non-empty assets directory`)
  }
  if (lock === undefined) return { lock: undefined, assets: undefined }
  return { lock: resolve(lock), assets: resolve(assets) }
}

export function parseArgs(argv, env = process.env) {
  let report
  let lock = envPath(env, "PLUGIN_CONTRACT_STAGED_LOCK")
  let assets = envPath(env, "PLUGIN_CONTRACT_STAGED_ASSETS")
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--json") {
      const value = argv[++index]
      if (value === undefined || value.startsWith("--") || value.trim() === "") {
        throw new Error("check-cold-copy: --json needs a non-empty path")
      }
      report = resolve(value)
      continue
    }
    if (arg === "--staged-lock" || arg === "--staged-assets") {
      const value = argv[++index]
      if (value === undefined || value.startsWith("--") || value.trim() === "") {
        throw new Error(`check-cold-copy: ${arg} needs a non-empty path`)
      }
      if (arg === "--staged-lock") lock = value
      else assets = value
      continue
    }
    throw new Error(`check-cold-copy: unexpected argument: ${arg}`)
  }
  return { report, ...resolveStagedInputs(lock, assets, "check-cold-copy") }
}

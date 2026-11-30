// Checks that a plugin made from the template passes the conformance gate.
//
//   node scripts/check-copy.mjs
//
// The template's own package is named for its repository, `@we-the-rebel-alliance/plugin-template`, while the plugin
// it demonstrates is `example`. plugin-contract derives a plugin package from the plugin id, so the template cannot
// pass that rule as itself; a copy, renamed by `scripts/new-plugin.sh`, is an `<name>-plugin` and must pass it.
import { execFileSync } from "node:child_process"
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const skip = new Set(["node_modules", ".git", "site", ".venv", "release"])
const directory = mkdtempSync(join(tmpdir(), "plugin-copy-"))

try {
  cpSync(root, directory, {
    recursive: true,
    filter: (source) => !relative(root, source).split(/[/\\]/).some((part) => skip.has(part)),
  })
  // The copy has no install of its own: the template's dependencies are the same, and `new-plugin.sh` rebuilds the
  // fixture and the bundle with them.
  symlinkSync(join(root, "node_modules"), join(directory, "node_modules"), "dir")
  execFileSync("bash", ["scripts/new-plugin.sh", "acme"], { cwd: directory, stdio: "inherit" })
  execFileSync("npx", ["plugin-kit", "check"], { cwd: directory, stdio: "inherit" })
  console.log("check-copy: @we-the-rebel-alliance/acme-plugin passes plugin-kit check")
} finally {
  rmSync(directory, { recursive: true, force: true })
}

// Packs the plugin and checks the files a consumer receives.
//
//   npm run pack
//
// `npm pack` reads package.json `files`; this check proves the tarball holds the manifest, the built server entry, the
// skill, the presentation, the assets, the README and the licence, and nothing else. It runs after `npm run bundle`, because
// `dist/index.js` is generated and committed.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))

const plugin = pkg.capabilities?.plugin?.name
if (typeof plugin !== "string" || plugin === "") {
  console.error("pack: package.json capabilities names no plugin id")
  process.exit(1)
}

const expected = [
  "LICENSE",
  "NOTICE",
  "README.md",
  "assets/icon-128.png",
  "assets/icon-256.png",
  "assets/icon.svg",
  "dist/index.js",
  "package.json",
  "presentation.v1.json",
  `skills/${plugin}/SKILL.md`,
].sort()

const directory = mkdtempSync(join(tmpdir(), "plugin-pack-"))
try {
  const output = execFileSync("npm", ["pack", "--json", "--pack-destination", directory], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
  const packed = JSON.parse(output)[0]
  if (typeof packed !== "object" || packed === null || !Array.isArray(packed.files)) {
    throw new Error("npm pack did not report the tarball's files")
  }
  const files = packed.files.map((file) => file.path).sort()
  const missing = expected.filter((file) => !files.includes(file))
  const unexpected = files.filter((file) => !expected.includes(file))
  if (missing.length > 0 || unexpected.length > 0) {
    if (missing.length > 0) console.error(`pack: the tarball is missing ${missing.join(", ")}`)
    if (unexpected.length > 0) console.error(`pack: the tarball carries unexpected ${unexpected.join(", ")}`)
    process.exitCode = 1
  } else {
    // Resolve public subpaths as a separate consumer of the tarball. Never load the plugin server.
    const installed = join(directory, "node_modules", pkg.name)
    mkdirSync(installed, { recursive: true })
    execFileSync("tar", ["-xzf", join(directory, packed.filename), "--strip-components=1", "-C", installed])
    const consumer = createRequire(join(directory, "consumer.cjs"))
    const { capabilities } = consumer(`${pkg.name}/package.json`)
    assert.deepEqual(capabilities, pkg.capabilities)
    assert.deepEqual(consumer(`${pkg.name}/presentation.v1.json`), JSON.parse(readFileSync(join(root, "presentation.v1.json"), "utf8")))
    for (const { src } of capabilities.plugin.icons) {
      const asset = consumer.resolve(`${pkg.name}/${basename(src)}`)
      assert.deepEqual(readFileSync(asset), readFileSync(join(root, src)), `incorrect export for ${src}`)
    }
    console.log(`pack: ${files.length} files: ${files.join(", ")}`)
  }
} finally {
  rmSync(directory, { recursive: true, force: true })
}

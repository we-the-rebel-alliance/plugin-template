import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { parseArgs as parseColdCopyArgs } from "../../scripts/ci-options.mjs"
import {
  CONTRACT_PACKAGE,
  CONTRACT_REPOSITORY,
  installStagedContract,
  validateRelease,
  validateSigningException,
  validateStagedDependency,
  verifyStagedContract,
  type StagedDependencyAsset,
  type StagedDependencyLock,
} from "../../scripts/staged-contract.mjs"

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex")

interface Staging {
  readonly root: string
  readonly assets: string
  readonly lockPath: string
  readonly lock: StagedDependencyLock
  readonly files: Map<string, Buffer>
  write(name: string, bytes: Buffer | string): void
  close(): void
}

interface Release {
  readonly schema: string
  readonly repository: string
  readonly tag: string
  readonly version: string
  readonly commit: string
  readonly profile: string
  readonly channel: string
  readonly workflow: { readonly repository: string; readonly path: string; readonly commit: string }
  readonly version_source: { readonly file: string; readonly field: string }
  readonly build: { readonly toolchain: string[]; readonly provenance: { readonly run_id: number; readonly attempt: number } }
  readonly signing: { readonly disposition: string; readonly exception: null | { readonly id: string; readonly owner: string; readonly reason: string; readonly expires: string } }
  readonly notes: { readonly features: string[]; readonly fixes: string[]; readonly breaks: string[]; readonly migration: string[] }
  readonly checks: Array<{ readonly name: string; readonly issuer: string; readonly category: string; readonly conclusion: string; readonly run_id: number; readonly attempt: number }>
  readonly targets: string[]
  readonly files: Array<{ name: string; bytes: number; sha256: string; readonly role: string; readonly target: string }>
  readonly images: unknown[]
  readonly dependencies: unknown[]
  readonly sbom: unknown
  readonly pack_digest: string | null
}

const CHECKS = [
  { name: "ci", issuer: "github-actions", category: "ci" },
  { name: "check-consumer-acceptance", issuer: "github-actions", category: "consumer-acceptance" },
  { name: "check-consumer-rejection", issuer: "github-actions", category: "consumer-rejection" },
  { name: "check-packed-exports", issuer: "github-actions", category: "packed-exports" },
].map((check) => ({ ...check, conclusion: "success", run_id: 1, attempt: 1 }))

/** A disposable synthetic contract release staging set, not a production input. */
function staging(): Staging {
  const root = mkdtempSync(join(tmpdir(), "staged-contract-test-"))
  const assets = join(root, "assets")
  mkdirSync(assets)
  const pkg = join(root, "pack", "package")
  mkdirSync(join(pkg, "bin"), { recursive: true })
  writeFileSync(
    join(pkg, "package.json"),
    `${JSON.stringify({ name: CONTRACT_PACKAGE, version: "0.0.0-beta", bin: { "plugin-kit": "./bin/plugin-kit.js" } }, null, 2)}\n`,
  )
  writeFileSync(join(pkg, "bin", "plugin-kit.js"), "#!/usr/bin/env node\nconsole.log('synthetic plugin-kit')\n", { mode: 0o755 })
  const tarball = join(assets, "plugin-contract-0.0.0-beta.tgz")
  execFileSync("tar", ["-czf", tarball, "-C", join(root, "pack"), "package"])
  const files = new Map<string, Buffer>()
  files.set("plugin-contract-0.0.0-beta.tgz", readFileSync(tarball))
  files.set("contract.schema.json", Buffer.from("{\"type\":\"object\"}\n"))
  files.set("compatibility-vectors.json", Buffer.from("{\"cases\":[]}\n"))
  files.set("consumer-accept.json", Buffer.from("{\"accept\":true}\n"))
  files.set("consumer-reject.json", Buffer.from("{\"reject\":true}\n"))
  files.set("conformance.mjs", Buffer.from("export const conformance = true\n"))
  for (const [name, bytes] of files) writeFileSync(join(assets, name), bytes)
  const entry = (name: string, role: string) => {
    const bytes = files.get(name) ?? Buffer.alloc(0)
    return { name, bytes: bytes.length, sha256: sha256(bytes), role, target: "universal" }
  }
  const release: Release = {
    schema: "release.v1",
    repository: CONTRACT_REPOSITORY,
    tag: "beta-v0.0.0",
    version: "0.0.0-beta",
    commit: "a".repeat(40),
    profile: "contract",
    channel: "beta",
    workflow: { repository: "we-the-rebel-alliance/.github", path: ".github/workflows/reusable-release.yml", commit: "b".repeat(40) },
    version_source: { file: "package.json", field: "version" },
    build: { toolchain: ["node@24.0.0"], provenance: { run_id: 1, attempt: 1 } },
    signing: { disposition: "minisign", exception: null },
    notes: { features: ["Synthetic contract staging."], fixes: [], breaks: [], migration: [] },
    checks: CHECKS,
    targets: ["universal"],
    files: [
      entry("plugin-contract-0.0.0-beta.tgz", "tarball"),
      entry("contract.schema.json", "schema"),
      entry("compatibility-vectors.json", "vectors"),
      entry("consumer-accept.json", "acceptance"),
      entry("consumer-reject.json", "rejection"),
      entry("conformance.mjs", "module"),
    ],
    images: [],
    dependencies: [],
    sbom: null,
    pack_digest: null,
  }
  const releaseBytes = Buffer.from(`${JSON.stringify(release, null, 2)}\n`)
  writeFileSync(join(assets, "release.json"), releaseBytes)
  files.set("release.json", releaseBytes)
  const sums = [...files.entries()]
    .filter(([name]) => name !== "SHA256SUMS")
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, bytes]) => `${sha256(bytes)}  ${name}`)
    .join("\n")
  writeFileSync(join(assets, "SHA256SUMS"), `${sums}\n`)
  files.set("SHA256SUMS", Buffer.from(`${sums}\n`))
  const assetsList: StagedDependencyAsset[] = [...files.entries()]
    .map(([name, bytes]) => ({ name, bytes: bytes.length, sha256: sha256(bytes) }))
    .sort((left, right) => left.name.localeCompare(right.name))
  const lock: StagedDependencyLock = {
    schema: "staged-dependency.v1",
    repository: CONTRACT_REPOSITORY,
    tag: "beta-v0.0.0",
    version: "0.0.0-beta",
    commit: "a".repeat(40),
    release_manifest_sha256: sha256(releaseBytes),
    assets: assetsList,
  }
  const lockPath = join(root, "staged-dependency.json")
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)
  return {
    root,
    assets,
    lockPath,
    lock,
    files,
    write(name, bytes) {
      writeFileSync(join(assets, name), bytes)
    },
    close() {
      rmSync(root, { recursive: true, force: true })
    },
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** Rewrite release.json and its lock/assets into a disposable directory, refreshing SHA256SUMS. */
function variant(fixture: Staging, release: unknown, lockUpdates: Partial<StagedDependencyLock> = {}) {
  const base = mkdtempSync(join(tmpdir(), "staged-contract-release-"))
  const assets = join(base, "assets")
  mkdirSync(assets)
  const bytes = Buffer.from(`${JSON.stringify(release, null, 2)}\n`)
  for (const [file, content] of fixture.files) writeFileSync(join(assets, file), file === "release.json" ? bytes : content)
  const sums = [...fixture.files.entries()]
    .filter(([file]) => file !== "SHA256SUMS" && file !== "release.json")
    .map(([file, content]) => `${sha256(content)}  ${file}`)
  sums.push(`${sha256(bytes)}  release.json`)
  sums.sort()
  const sumsBytes = Buffer.from(`${sums.join("\n")}\n`)
  writeFileSync(join(assets, "SHA256SUMS"), sumsBytes)
  const lock = clone(fixture.lock)
  const assetsList = lock.assets
    .map((asset) => {
      if (asset.name === "release.json") return { ...asset, bytes: bytes.length, sha256: sha256(bytes) }
      if (asset.name === "SHA256SUMS") return { ...asset, bytes: sumsBytes.length, sha256: sha256(sumsBytes) }
      return asset
    })
    .sort((left, right) => left.name.localeCompare(right.name))
  const updated = { ...lock, release_manifest_sha256: sha256(bytes), assets: assetsList, ...lockUpdates }
  const lockPath = join(base, "lock.json")
  writeFileSync(lockPath, JSON.stringify(updated))
  return { base, assets, lockPath, lock: updated, close: () => rmSync(base, { recursive: true, force: true }) }
}

function releaseOf(fixture: Staging): Release {
  return JSON.parse(readFileSync(join(fixture.assets, "release.json"), "utf8")) as Release
}

test("an exact staged dependency verifies and installs its tarball with the kit binary linked", () => {
  const fixture = staging()
  try {
    const verified = verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets })
    assert.equal(verified.packageName, CONTRACT_PACKAGE)
    assert.equal(verified.packageVersion, "0.0.0-beta")
    const nodeModules = join(fixture.root, "node_modules")
    const installed = installStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets, nodeModules })
    assert.equal(installed.lock.tag, "beta-v0.0.0")
    assert.equal(readFileSync(join(installed.directory, "package.json"), "utf8"), readFileSync(join(fixture.root, "pack", "package", "package.json"), "utf8"))
    assert.equal(execFileSync(join(nodeModules, ".bin", "plugin-kit"), { encoding: "utf8" }), "synthetic plugin-kit\n")
  } finally {
    fixture.close()
  }
})

test("the lock schema refuses malformed grammar, unknown fields and mismatched digests", () => {
  const fixture = staging()
  try {
    const base = fixture.lock
    const cases: Array<[string, unknown, RegExp]> = [
      ["not an object", [], /must be an object/],
      ["wrong schema", { ...base, schema: "staged-dependency.v2" }, /must equal 'staged-dependency\.v1'/],
      ["unknown field", { ...base, extra: true }, /unknown field/],
      ["missing field", { ...base, commit: undefined }, /missing required field 'commit'/],
      ["uppercase repository", { ...base, repository: "EXAMPLE/PLUGIN" }, /does not match/],
      ["unsafe repository", { ...base, repository: "../contract" }, /does not match/],
      ["dot repository component", { ...base, repository: "example/." }, /does not match/],
      ["dot dot repository component", { ...base, repository: "example/.." }, /does not match/],
      ["v1 tag", { ...base, tag: "v0.0.0", version: "0.0.0-beta" }, /does not match/],
      ["leading zero tag", { ...base, tag: "beta-v0.0.00" }, /does not match/],
      ["unicode digit tag", { ...base, tag: "beta-v0.0.\u0660" }, /does not match/],
      ["version mismatch", { ...base, tag: "beta-v0.0.1" }, /names patch 1/],
      ["short commit", { ...base, commit: "a".repeat(39) }, /does not match/],
      ["uppercase commit", { ...base, commit: "A".repeat(40) }, /does not match/],
      ["manifest digest mismatch", { ...base, release_manifest_sha256: "0".repeat(64) }, /does not match the release\.json/],
      ["duplicate asset", { ...base, assets: [...base.assets, base.assets[0]] }, /duplicate asset name/],
      ["unsafe asset name", { ...base, assets: base.assets.map((asset, index) => (index === 1 ? { ...asset, name: "../escape" } : asset)) }, /does not match/],
      ["reserved asset name", { ...base, assets: [...base.assets, { name: "approval.json", bytes: 1, sha256: "0".repeat(64) }] }, /belongs outside the sealed payload/],
      ["missing release manifest", { ...base, assets: base.assets.filter((asset) => asset.name !== "release.json") }, /missing required asset 'release\.json'/],
      ["missing sums", { ...base, assets: base.assets.filter((asset) => asset.name !== "SHA256SUMS") }, /missing required asset 'SHA256SUMS'/],
      ["too few assets", { ...base, assets: base.assets.slice(0, 1) }, /at least two assets/],
      ["negative bytes", { ...base, assets: base.assets.map((asset, index) => (index === 0 ? { ...asset, bytes: -1 } : asset)) }, /non-negative integer/],
      ["boolean bytes", { ...base, assets: base.assets.map((asset, index) => (index === 0 ? { ...asset, bytes: true } : asset)) }, /non-negative integer/],
      ["uppercase digest", { ...base, assets: base.assets.map((asset, index) => (index === 0 ? { ...asset, sha256: "A".repeat(64) } : asset)) }, /does not match/],
      ["repository trailing newline", { ...base, repository: `${base.repository}\n` }, /does not match/],
      ["tag trailing newline", { ...base, tag: `${base.tag}\n` }, /does not match/],
      ["version trailing newline", { ...base, version: `${base.version}\n` }, /does not match/],
      ["commit trailing newline", { ...base, commit: `${base.commit}\n` }, /does not match/],
      ["digest trailing newline", { ...base, release_manifest_sha256: `${base.release_manifest_sha256}\n` }, /does not match/],
      ["asset name trailing newline", { ...base, assets: base.assets.map((asset, index) => (index === 0 ? { ...asset, name: `${asset.name}\n` } : asset)) }, /does not match/],
      ["asset digest trailing carriage return", { ...base, assets: base.assets.map((asset, index) => (index === 0 ? { ...asset, sha256: `${asset.sha256}\r` } : asset)) }, /does not match/],
    ]
    for (const [name, document, expected] of cases) {
      assert.throws(() => validateStagedDependency(document), expected, name)
    }
  } finally {
    fixture.close()
  }
})

test("verify refuses a lock for another repository", () => {
  const fixture = staging()
  try {
    const lockPath = join(fixture.root, "other-repository.json")
    writeFileSync(lockPath, `${JSON.stringify({ ...fixture.lock, repository: "we-the-rebel-alliance/other" })}\n`)
    assert.throws(() => verifyStagedContract({ lockPath, assetsDir: fixture.assets }), /must name we-the-rebel-alliance\/plugin-contract/)
  } finally {
    fixture.close()
  }
})

test("verify refuses a stale digest, byte length, missing or extra asset and a symlink", () => {
  const fixture = staging()
  try {
    fixture.write("compatibility-vectors.json", "{\"cases\":[1]}\n")
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /STAGED_CONTRACT_STALE: assets\/compatibility-vectors\.json: has .* bytes/)
    rmSync(join(fixture.assets, "compatibility-vectors.json"))
    writeFileSync(join(fixture.assets, "compatibility-vectors.json"), "{\"cases\":[]}\nchanged")
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /STAGED_CONTRACT_STALE: assets\/compatibility-vectors\.json: has .* bytes/)
    writeFileSync(join(fixture.assets, "compatibility-vectors.json"), "{\"cases\":[]}\n")
    fixture.write("unexpected.txt", "not in the lock")
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /unexpected\.txt is not named by the lock/)
    rmSync(join(fixture.assets, "unexpected.txt"))
    symlinkSync(join(fixture.assets, "compatibility-vectors.json"), join(fixture.assets, "link.json"))
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /is not a regular file/)
    rmSync(join(fixture.assets, "link.json"))
    rmSync(join(fixture.assets, "consumer-reject.json"))
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /STAGED_CONTRACT_STALE: assets\/consumer-reject\.json: is missing/)
  } finally {
    fixture.close()
  }
})

test("the release manifest refuses old checks, wrong identities, missing special roles and bad signing exceptions", () => {
  const fixture = staging()
  try {
    const base = releaseOf(fixture)
    const check = (category: string) => base.checks.find((entry) => entry.category === category)
    const withoutCheck = (category: string) => ({ ...base, checks: base.checks.filter((entry) => entry.category !== category) })
    const file = (name: string) => base.files.find((entry) => entry.name === name)
    const removeFile = (name: string) => ({ ...base, files: base.files.filter((entry) => entry.name !== name) })
    const variants: Array<[string, unknown, RegExp, string?]> = [
      ["wrong schema", { ...base, schema: "release.v2" }, /must equal 'release\.v1'/],
      ["tag differs from lock", { ...base, tag: "beta-v0.0.1" }, /does not match the lock's tag/],
      ["repository differs from lock", { ...base, repository: "example/plugin" }, /does not match the lock's repository/],
      ["profile must be contract", { ...base, profile: "plugin" }, /requires the 'contract' profile/],
      ["lock files differ", { ...base, files: [...base.files, { name: "extra.bin", bytes: 1, sha256: "0".repeat(64), role: "payload", target: "universal" }] }, /does not match the lock's payload assets/],
      ["missing rejection role", { ...base, files: base.files.map((entry) => (entry.name === "consumer-reject.json" ? { ...entry, role: "payload" } : entry)) }, /requires a 'rejection' artifact/],
      ["missing check category", { ...base, checks: base.checks.map((entry) => ({ name: entry.name, issuer: entry.issuer, conclusion: entry.conclusion, run_id: entry.run_id, attempt: entry.attempt })) }, /missing required field 'category'/],
      ["invalid check category", { ...base, checks: base.checks.map((entry) => (entry.category === "ci" ? { ...entry, category: "unknown" } : entry)) }, /is not one of the check category values/],
      ["missing packed exports check", withoutCheck("packed-exports"), /requires independent successful check evidence for category 'packed-exports'/],
      ["missing consumer acceptance check", withoutCheck("consumer-acceptance"), /requires independent successful check evidence for category 'consumer-acceptance'/],
      ["missing consumer rejection check", withoutCheck("consumer-rejection"), /requires independent successful check evidence for category 'consumer-rejection'/],
      ["missing tarball role", removeFile("plugin-contract-0.0.0-beta.tgz"), /requires a 'tarball' artifact/],
      ["missing module role", removeFile("conformance.mjs"), /requires a standalone conformance module/],
      ["missing schema role", removeFile("contract.schema.json"), /requires a 'schema' artifact/],
      ["native role without provenance", { ...base, files: [...base.files, { name: "native.bin", bytes: 1, sha256: "0".repeat(64), role: "native", target: "universal" }] }, /native assets require native provenance/],
      ["module filename", { ...base, files: base.files.map((entry) => (entry.name === "conformance.mjs" ? { ...entry, name: "conformance.txt" } : entry)) }, /standalone conformance module must end/],
      ["duplicate file", { ...base, files: [...base.files, file("contract.schema.json")] }, /duplicate file name/],
      ["unknown field", { ...base, extra: true }, /unknown field/],
      ["skipped check", { ...base, checks: base.checks.map((entry) => (entry.name === "ci" ? { ...entry, conclusion: "skipped" } : entry)) }, /must be success/],
      ["contradictory signing", { ...base, signing: { disposition: "minisign", exception: { id: "e", owner: "maintainers", reason: "synthetic", expires: "2099-12-31" } } }, /must be null for minisign signing/],
      ["expired signing exception", { ...base, signing: { disposition: "exception", exception: { id: "e", owner: "maintainers", reason: "synthetic", expires: "2000-01-01" } } }, /expired/, "2026-12-22"],
      ["invalid signing date", { ...base, signing: { disposition: "exception", exception: { id: "e", owner: "maintainers", reason: "synthetic", expires: "2026-02-30" } } }, /invalid date/, "2026-12-22"],
      ["signing date trailing newline", { ...base, signing: { disposition: "exception", exception: { id: "e", owner: "maintainers", reason: "synthetic", expires: "2099-12-31\n" } } }, /expected a date in YYYY-MM-DD form/, "2026-12-22"],
    ]
    for (const [name, document, expected, asOf] of variants) {
      const changed = variant(fixture, document)
      try {
        assert.throws(() => verifyStagedContract({ lockPath: changed.lockPath, assetsDir: changed.assets, ...(asOf === undefined ? {} : { asOf }) }), expected, name)
      } finally {
        changed.close()
      }
    }
    const future = variant(fixture, {
      ...base,
      signing: { disposition: "exception", exception: { id: "e", owner: "maintainers", reason: "synthetic", expires: "2099-12-31" } },
    })
    try {
      assert.doesNotThrow(() => verifyStagedContract({ lockPath: future.lockPath, assetsDir: future.assets, asOf: "2026-12-22" }))
      assert.doesNotThrow(() => validateRelease(future.lock ? JSON.parse(readFileSync(join(future.assets, "release.json"), "utf8")) : base, { asOf: "2026-12-22" }))
    } finally {
      future.close()
    }
    const nativeWithProvenance = {
      ...base,
      files: [
        ...base.files,
        { name: "native.bin", bytes: 1, sha256: "0".repeat(64), role: "native", target: "universal" },
        { name: "provenance.json", bytes: 1, sha256: "0".repeat(64), role: "provenance", target: "universal" },
      ],
    }
    assert.doesNotThrow(() => validateRelease(nativeWithProvenance, { asOf: "2026-12-22" }))
    assert.ok(check("ci") !== undefined)
  } finally {
    fixture.close()
  }
})

test("signing exceptions require real calendar dates and expire against asOf", () => {
  const valid = { id: "e", owner: "maintainers", reason: "synthetic", expires: "2099-12-31" }
  assert.doesNotThrow(() => validateSigningException(valid, "2026-12-22"))
  assert.throws(() => validateSigningException({ ...valid, expires: "2000-01-01" }, "2026-12-22"), /expired/)
  assert.throws(() => validateSigningException({ ...valid, expires: "2026-02-30" }, "2026-12-22"), /invalid date/)
  assert.throws(() => validateSigningException({ ...valid, expires: "2026-12-22\n" }, "2026-12-22"), /does not match/)
})

test("release pattern fields reject trailing line breaks", () => {
  const fixture = staging()
  try {
    const base = releaseOf(fixture)
    const cases: Array<[string, Release, RegExp]> = [
      ["repository", { ...base, repository: `${base.repository}\n` }, /does not match/],
      ["tag", { ...base, tag: `${base.tag}\n` }, /does not match/],
      ["version", { ...base, version: `${base.version}\n` }, /does not match/],
      ["commit", { ...base, commit: `${base.commit}\n` }, /does not match/],
      ["workflow repository", { ...base, workflow: { ...base.workflow, repository: `${base.workflow.repository}\n` } }, /does not match/],
      ["workflow path", { ...base, workflow: { ...base.workflow, path: `${base.workflow.path}\n` } }, /does not match/],
      ["workflow commit", { ...base, workflow: { ...base.workflow, commit: `${base.workflow.commit}\n` } }, /does not match/],
      ["target", { ...base, targets: [`${base.targets[0]}\n`] }, /does not match/],
      ["file name", { ...base, files: base.files.map((entry, index) => (index === 0 ? { ...entry, name: `${entry.name}\n` } : entry)) }, /does not match/],
      ["file digest", { ...base, files: base.files.map((entry, index) => (index === 0 ? { ...entry, sha256: `${entry.sha256}\r\n` } : entry)) }, /does not match/],
    ]
    for (const [name, document, expected] of cases) {
      assert.throws(() => validateRelease(document, { asOf: "2026-12-22" }), expected, name)
    }
  } finally {
    fixture.close()
  }
})

test("version source paths are checked raw before any normalisation", () => {
  const fixture = staging()
  try {
    const base = releaseOf(fixture)
    for (const file of [
      "package.json",
      "config/release/package.json",
      "versions/plugin.json",
      "config/.release/package.json",
    ]) {
      assert.doesNotThrow(
        () => validateRelease({ ...base, version_source: { file, field: "version" } }, { asOf: "2026-12-22" }),
        file,
      )
    }
    for (const file of [
      "",
      ".",
      "..",
      "./package.json",
      "config/./package.json",
      "config/../package.json",
      "a//b",
      "a/",
      "/package.json",
      "C:/package.json",
      "C:package.json",
      "config\\package.json",
      "package.json\n",
      "package\u0000.json",
      "package\u007f.json",
    ]) {
      assert.throws(
        () => validateRelease({ ...base, version_source: { file, field: "version" } }, { asOf: "2026-12-22" }),
        /version_source\.file/,
        JSON.stringify(file),
      )
    }
  } finally {
    fixture.close()
  }
})

test("verify refuses a stale release manifest and a mismatched manifest file list", () => {
  const fixture = staging()
  try {
    const base = releaseOf(fixture)
    const stale = variant(fixture, base)
    try {
      const altered = { ...base, notes: { ...base.notes, features: ["Tampered! contract staging."] } }
      writeFileSync(join(stale.assets, "release.json"), `${JSON.stringify(altered, null, 2)}\n`)
      assert.throws(
        () => verifyStagedContract({ lockPath: stale.lockPath, assetsDir: stale.assets }),
        /STAGED_CONTRACT_STALE: assets\/release\.json: has SHA-256/,
      )
    } finally {
      stale.close()
    }
    const extraFile = variant(fixture, {
      ...base,
      files: [...base.files, { name: "extra.bin", bytes: 1, sha256: "0".repeat(64), role: "payload", target: "universal" }],
    })
    try {
      assert.throws(
        () => verifyStagedContract({ lockPath: extraFile.lockPath, assetsDir: extraFile.assets }),
        /release\.json\.files: does not match the lock's payload assets/,
      )
    } finally {
      extraFile.close()
    }
    const digestMismatch = variant(fixture, {
      ...base,
      files: base.files.map((entry, index) => (index === 0 ? { ...entry, sha256: "0".repeat(64) } : entry)),
    })
    try {
      assert.throws(
        () => verifyStagedContract({ lockPath: digestMismatch.lockPath, assetsDir: digestMismatch.assets }),
        /release\.json\.files: has a mismatched length or digest for/,
      )
    } finally {
      digestMismatch.close()
    }
  } finally {
    fixture.close()
  }
})

test("verify refuses stale SHA256SUMS", () => {
  const fixture = staging()
  try {
    const base = releaseOf(fixture)
    const stale = variant(fixture, base)
    try {
      const sumsPath = join(stale.assets, "SHA256SUMS")
      const sums = readFileSync(sumsPath, "utf8")
      writeFileSync(sumsPath, sums.replace(/^[0-9a-f]{64} {2}release\.json$/m, `${"0".repeat(64)}  release.json`))
      const sumsBytes = readFileSync(sumsPath)
      const lock = clone(stale.lock)
      lock.assets = lock.assets.map((asset) => (asset.name === "SHA256SUMS" ? { ...asset, bytes: sumsBytes.length, sha256: sha256(sumsBytes) } : asset))
      writeFileSync(stale.lockPath, JSON.stringify(lock))
      assert.throws(() => verifyStagedContract({ lockPath: stale.lockPath, assetsDir: stale.assets }), /STAGED_CONTRACT_STALE: SHA256SUMS: has a stale digest for release\.json/)
    } finally {
      stale.close()
    }
  } finally {
    fixture.close()
  }
})

test("verify refuses a tarball with the wrong package identity and a link inside the archive", () => {
  const fixture = staging()
  try {
    const rebuild = (transform: (dir: string) => void) => {
      const pack = join(fixture.root, "other-pack")
      const pkg = join(pack, "package")
      mkdirSync(join(pkg, "bin"), { recursive: true })
      writeFileSync(join(pkg, "package.json"), `${JSON.stringify({ name: CONTRACT_PACKAGE, version: "0.0.0-beta" })}\n`)
      transform(pkg)
      execFileSync("tar", ["-czf", join(fixture.assets, "plugin-contract-0.0.0-beta.tgz"), "-C", pack, "package"])
      const tarball = readFileSync(join(fixture.assets, "plugin-contract-0.0.0-beta.tgz"))
      fixture.files.set("plugin-contract-0.0.0-beta.tgz", tarball)
      const release = JSON.parse(readFileSync(join(fixture.assets, "release.json"), "utf8")) as Release
      const file = release.files.find((entry) => entry.name === "plugin-contract-0.0.0-beta.tgz")
      assert.ok(file !== undefined)
      file.bytes = tarball.length
      file.sha256 = sha256(tarball)
      const releaseBytes = Buffer.from(`${JSON.stringify(release, null, 2)}\n`)
      writeFileSync(join(fixture.assets, "release.json"), releaseBytes)
      fixture.files.set("release.json", releaseBytes)
      const sums = [...fixture.files.entries()]
        .filter(([name]) => name !== "SHA256SUMS")
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, bytes]) => `${sha256(bytes)}  ${name}`)
        .join("\n")
      writeFileSync(join(fixture.assets, "SHA256SUMS"), `${sums}\n`)
      fixture.files.set("SHA256SUMS", Buffer.from(`${sums}\n`))
      const lock = clone(fixture.lock)
      const assets = [...fixture.files.entries()]
        .map(([name, bytes]) => ({ name, bytes: bytes.length, sha256: sha256(bytes) }))
        .sort((left, right) => left.name.localeCompare(right.name))
      writeFileSync(fixture.lockPath, JSON.stringify({ ...lock, release_manifest_sha256: sha256(releaseBytes), assets }))
    }

    rebuild((pkg) => writeFileSync(join(pkg, "package.json"), `${JSON.stringify({ name: "@example/other", version: "0.0.0-beta" })}\n`))
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /must name @we-the-rebel-alliance\/plugin-contract/)

    rebuild((pkg) => writeFileSync(join(pkg, "package.json"), `${JSON.stringify({ name: CONTRACT_PACKAGE, version: "0.0.1-beta" })}\n`))
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /does not match the lock version/)

    rebuild((pkg) => symlinkSync("package.json", join(pkg, "link.json")))
    assert.throws(() => verifyStagedContract({ lockPath: fixture.lockPath, assetsDir: fixture.assets }), /holds a link or special file/)
  } finally {
    fixture.close()
  }
})

test("the command line prints verification output and fails closed on an invalid lock", () => {
  const fixture = staging()
  try {
    const script = new URL("../../scripts/staged-contract.mjs", import.meta.url).pathname
    const ok = spawnSync(process.execPath, [script, "--lock", fixture.lockPath, "--assets", fixture.assets, "--verify-only"], { encoding: "utf8" })
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stdout, /staged-contract: verified @we-the-rebel-alliance\/plugin-contract beta-v0\.0\.0/)
    const bad = join(fixture.root, "bad.json")
    writeFileSync(bad, "{}\n")
    const failed = spawnSync(process.execPath, [script, "--lock", bad, "--assets", fixture.assets, "--verify-only"], { encoding: "utf8" })
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /STAGED_CONTRACT_INVALID/)
  } finally {
    fixture.close()
  }
})

test("the CI bootstrap verifies explicit staged inputs without installing package code", () => {
  const fixture = staging()
  try {
    const script = new URL("../../scripts/bootstrap-ci.mjs", import.meta.url).pathname
    const env = { ...process.env }
    delete env.PLUGIN_CONTRACT_STAGED_LOCK
    delete env.PLUGIN_CONTRACT_STAGED_ASSETS
    const ok = spawnSync(process.execPath, [script, "--verify-only", "--staged-lock", fixture.lockPath, "--staged-assets", fixture.assets], { encoding: "utf8", env })
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stdout, /bootstrap-ci: verified @we-the-rebel-alliance\/plugin-contract beta-v0\.0\.0/)
    const oneEmpty = spawnSync(process.execPath, [script, "--verify-only"], {
      encoding: "utf8",
      env: { ...env, PLUGIN_CONTRACT_STAGED_LOCK: fixture.lockPath, PLUGIN_CONTRACT_STAGED_ASSETS: "  " },
    })
    assert.notEqual(oneEmpty.status, 0)
    assert.match(oneEmpty.stderr, /bootstrap-ci: a staged input needs both a non-empty lock and a non-empty assets directory/)
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { readonly devDependencies?: Record<string, string> }
    if (pkg.devDependencies?.["@we-the-rebel-alliance/plugin-contract"] === undefined) {
      const missing = spawnSync(process.execPath, [script, "--verify-only"], { encoding: "utf8", env })
      assert.notEqual(missing.status, 0)
      assert.match(missing.stderr, /no approved plugin-contract pin|supply explicit verified/)
      const blank = spawnSync(process.execPath, [script, "--verify-only"], {
        encoding: "utf8",
        env: { ...env, PLUGIN_CONTRACT_STAGED_LOCK: " ", PLUGIN_CONTRACT_STAGED_ASSETS: "\t" },
      })
      assert.notEqual(blank.status, 0)
      assert.match(blank.stderr, /no approved plugin-contract pin|supply explicit verified/)
    }
  } finally {
    fixture.close()
  }
})

test("the staged input options require both nonempty paths or neither", () => {
  const neither = parseColdCopyArgs([], { PLUGIN_CONTRACT_STAGED_LOCK: "", PLUGIN_CONTRACT_STAGED_ASSETS: "" })
  assert.equal(neither.lock, undefined)
  assert.equal(neither.assets, undefined)
  const bothEmptyWhitespace = parseColdCopyArgs([], { PLUGIN_CONTRACT_STAGED_LOCK: "  ", PLUGIN_CONTRACT_STAGED_ASSETS: "\t" })
  assert.equal(bothEmptyWhitespace.lock, undefined)
  assert.equal(bothEmptyWhitespace.assets, undefined)
  assert.throws(
    () => parseColdCopyArgs([], { PLUGIN_CONTRACT_STAGED_LOCK: "/tmp/lock.json", PLUGIN_CONTRACT_STAGED_ASSETS: "  " }),
    /needs both a non-empty lock and a non-empty assets directory/,
  )
  assert.throws(
    () => parseColdCopyArgs([], { PLUGIN_CONTRACT_STAGED_LOCK: " ", PLUGIN_CONTRACT_STAGED_ASSETS: "/tmp/assets" }),
    /needs both a non-empty lock and a non-empty assets directory/,
  )
  assert.throws(
    () => parseColdCopyArgs(["--staged-lock", "", "--staged-assets", "/tmp/assets"], {}),
    /non-empty path/,
  )
  assert.throws(
    () => parseColdCopyArgs(["--staged-lock", "   ", "--staged-assets", "/tmp/assets"], {}),
    /non-empty path/,
  )
  const both = parseColdCopyArgs([], { PLUGIN_CONTRACT_STAGED_LOCK: "/tmp/lock.json", PLUGIN_CONTRACT_STAGED_ASSETS: "/tmp/assets" })
  assert.equal(both.lock, "/tmp/lock.json")
  assert.equal(both.assets, "/tmp/assets")
})

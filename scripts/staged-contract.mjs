// Verifies and installs a staged plugin-contract dependency into node_modules.
//
//   node scripts/staged-contract.mjs --lock <staged-dependency.json> --assets <directory>
//   node scripts/staged-contract.mjs --lock <staged-dependency.json> --assets <directory> --verify-only
//
// The lock is a closed staged-dependency.v1 document from the shared release protocol. The two inputs are external to
// this repository: this script has no default path, reads no development sample as a production input, downloads
// nothing and installs only when every field and asset matches. It verifies the lock document, the exact asset names,
// byte lengths and SHA-256 digests, the release manifest's identity and file list, SHA256SUMS, and the tarball's
// package name and version before it writes node_modules.
//
// This is a focused staging check aligned with the six exact shared release profiles and their special repository
// requirements from #30 (contract, plugin, service, platform, app and tool), not a second release publisher. It does
// not validate bundles, receipts, ledgers or tags. Replace it with the contract release readers from #232 when they
// are available.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/** The package this interface installs. */
export const CONTRACT_PACKAGE = "@we-the-rebel-alliance/plugin-contract"
/** The repository a staged dependency for it must name. */
export const CONTRACT_REPOSITORY = "we-the-rebel-alliance/plugin-contract"

// The regexes use the shared schema's explicit end assertion rather than `$`, so a trailing line break can never
// become part of a repository, tag, version, digest, name, target or date.
const HEX40 = /^(?:[0-9a-f]{40})(?![\s\S])/
const HEX64 = /^(?:[0-9a-f]{64})(?![\s\S])/
const BETA_TAG = /^(?:beta-v0\.0\.(0|[1-9][0-9]*))(?![\s\S])/
const BETA_VERSION = /^(?:0\.0\.(0|[1-9][0-9]*)-beta)(?![\s\S])/
const REPOSITORY = /^(?:[a-z0-9](?:[a-z0-9]|-[a-z0-9])*\/(?!\.+(?![\s\S]))[a-z0-9._-]+)(?![\s\S])/
const SAFE_NAME = /^(?:[A-Za-z0-9][A-Za-z0-9._+-]*)(?![\s\S])/
const TARGET_NAME = /^(?:[A-Za-z0-9][A-Za-z0-9._+-]*)(?![\s\S])/
const DATE_TEXT = /^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})(?![\s\S])/
const WORKFLOW_PATH = /^(?:\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml)(?![\s\S])/
const FIELD_PATTERN = /^(?:[A-Za-z_][A-Za-z0-9_.-]*(?:\.[A-Za-z_][A-Za-z0-9_.-]*)*)(?![\s\S])/
const GHCR_NAME = /^(?:ghcr\.io\/[a-z0-9][a-z0-9._/-]*)(?![\s\S])/
const IMAGE_DIGEST = /^(?:sha256:[0-9a-f]{64})(?![\s\S])/
// A raw portable relative path, checked before any path normalisation. The raw value cannot start with a slash or
// drive prefix, contain a backslash or control character, or have an empty, "." or ".." slash-separated segment.
const DRIVE_PREFIX = /^[A-Za-z]:/
const hasControlCharacter = (value) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}
const SAFE_RELATIVE = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  !value.includes("\\") &&
  !hasControlCharacter(value) &&
  !value.startsWith("/") &&
  !DRIVE_PREFIX.test(value) &&
  !value.split("/").some((part) => part === "" || part === "." || part === "..")
const RESERVED_BUNDLE_NAMES = new Set(["approval.json", "receipt.json", "publication-receipt.json", "tag.json", "ledger.json"])
const RESERVED_RELEASE_NAMES = new Set(["release.json", "SHA256SUMS", "SHA256SUMS.minisig"])
const FILE_ROLES = new Set([
  "payload",
  "schema",
  "vectors",
  "acceptance",
  "rejection",
  "tarball",
  "module",
  "conformance",
  "coverage",
  "evaluation",
  "native",
  "provenance",
  "sbom",
  "binary",
  "installer",
  "signature",
  "package",
  "compatibility",
  "generator",
])
const CHECK_CATEGORIES = new Set([
  "ci",
  "consumer-acceptance",
  "consumer-rejection",
  "packed-exports",
  "plugin-conformance",
  "plugin-install",
  "template-generator",
  "api-wire",
  "migration",
  "config",
  "health",
  "upgrade",
  "rollback",
  "compatibility-matrix",
  "host-engine-sdk-pins",
  "install",
  "optional-service-degradation",
  "host-matrix",
  "install-smoke",
  "update-smoke",
  "usage",
  "clean-install-run",
])
// The six exact release profiles from #30; any other profile is rejected rather than downgraded or skipped.
const ALL_PROFILES = new Set(["contract", "plugin", "service", "platform", "app", "tool"])
const ALL_DISPOSITIONS = new Set(["releasing", "infrastructure", "docs-deploy", "frozen-legacy", "deferred"])
const PROFILE_POLICIES = {
  contract: {
    requiredRoles: ["schema", "vectors", "acceptance", "rejection"],
    perTargetRequired: ["schema", "vectors"],
    perTargetAny: [],
    requiredChecks: ["ci", "consumer-acceptance", "consumer-rejection"],
    requiresConformance: false,
    requiresSbom: false,
    allowsImages: false,
  },
  plugin: {
    requiredRoles: ["tarball", "conformance", "coverage", "evaluation"],
    perTargetRequired: ["tarball"],
    perTargetAny: [],
    requiredChecks: ["ci", "plugin-conformance", "plugin-install"],
    requiresConformance: true,
    requiresSbom: false,
    allowsImages: false,
  },
  service: {
    requiredRoles: ["sbom"],
    perTargetRequired: [],
    perTargetAny: [["binary", "image"]],
    requiredChecks: ["ci", "api-wire", "migration", "config", "health", "upgrade", "rollback"],
    requiresConformance: false,
    requiresSbom: true,
    allowsImages: true,
  },
  platform: {
    requiredRoles: ["package", "compatibility", "provenance", "sbom"],
    perTargetRequired: ["package"],
    perTargetAny: [],
    requiredChecks: ["ci", "compatibility-matrix", "host-engine-sdk-pins", "install", "upgrade", "optional-service-degradation", "rollback"],
    requiresConformance: false,
    requiresSbom: true,
    allowsImages: false,
  },
  app: {
    requiredRoles: ["installer", "signature", "sbom"],
    perTargetRequired: ["installer", "signature"],
    perTargetAny: [],
    requiredChecks: ["ci", "host-matrix", "install-smoke", "update-smoke"],
    requiresConformance: false,
    requiresSbom: true,
    allowsImages: false,
  },
  tool: {
    requiredRoles: ["sbom"],
    perTargetRequired: [],
    perTargetAny: [["binary", "package"]],
    requiredChecks: ["ci", "usage", "clean-install-run"],
    requiresConformance: false,
    requiresSbom: true,
    allowsImages: false,
  },
}
const SPECIAL_REPOSITORIES = {
  "we-the-rebel-alliance/plugin-contract": {
    profile: "contract",
    requiredRoles: ["tarball", "module", "schema"],
    requiredChecks: ["packed-exports"],
  },
  "we-the-rebel-alliance/plugin-template": {
    profile: "plugin",
    requiredRoles: ["generator"],
    requiredChecks: ["template-generator"],
  },
}
const CYCLONEDX_TYPES = new Set([
  "application",
  "framework",
  "library",
  "container",
  "operating-system",
  "device",
  "firmware",
  "file",
  "platform",
  "device-driver",
  "machine-learning-model",
  "data",
  "cryptographic-asset",
])
const SHA256_LINE = /^([0-9a-f]{64}) [ *]([A-Za-z0-9][A-Za-z0-9._+-]*)(?![\s\S])/

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)
const isInt = (value) => typeof value === "number" && Number.isInteger(value) && !Number.isNaN(value)
const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0
const q = (value) => `'${String(value)}'`

function invalid(path, what) {
  return new Error(`STAGED_CONTRACT_INVALID: ${path}: ${what}. Next step: supply the exact staged-dependency.v1 lock and its assets.`)
}

function stale(path, what) {
  return new Error(`STAGED_CONTRACT_STALE: ${path}: ${what}. Next step: replace the stale input with the exact staged dependency release files.`)
}

function closed(value, keys, path) {
  if (!isObject(value)) throw invalid(path, "must be an object")
  for (const key of keys) if (!Object.hasOwn(value, key) || value[key] === undefined) throw invalid(`${path}.${key}`, `missing required field ${q(key)}`)
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw invalid(`${path}.${key}`, "unknown field")
}

function checkNamed(value, path, pattern, description) {
  if (typeof value !== "string" || !pattern.test(value)) throw invalid(path, `${JSON.stringify(value)} does not match ${description}`)
  return value
}

function checkEnum(value, allowed, path, description) {
  if (!allowed.has(value)) throw invalid(path, `${JSON.stringify(value)} is not one of the ${description} values`)
  return value
}

function parseDate(value, path) {
  if (typeof value !== "string" || !DATE_TEXT.test(value)) throw invalid(path, "expected a date in YYYY-MM-DD form that does not match a longer string")
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw invalid(path, `invalid date ${JSON.stringify(value)}`)
  }
  return date
}

/** Check a reviewed signing exception: a real calendar date that has not expired on asOf (default today, UTC). */
export function validateSigningException(exception, asOf = new Date().toISOString().slice(0, 10)) {
  if (!isObject(exception)) throw invalid("$.signing.exception", "a reviewed exception is required")
  closed(exception, ["id", "owner", "reason", "expires"], "$.signing.exception")
  for (const key of ["id", "owner", "reason"]) if (!isNonEmptyString(exception[key])) throw invalid(`$.signing.exception.${key}`, "must be a non-empty string")
  const expires = parseDate(exception.expires, "$.signing.exception.expires")
  const asOfDate = parseDate(typeof asOf === "string" ? asOf : new Date(asOf).toISOString().slice(0, 10), "asOf")
  if (expires.getTime() < asOfDate.getTime()) throw invalid("$.signing.exception", `signing exception expired on ${exception.expires}`)
  return exception
}

/** The closed staged-dependency.v1 document, checked with the exact rules of the shared release protocol. */
export function validateStagedDependency(document) {
  closed(document, ["schema", "repository", "tag", "version", "commit", "release_manifest_sha256", "assets"], "$")
  if (document.schema !== "staged-dependency.v1") throw invalid("$.schema", "must equal 'staged-dependency.v1'")
  checkNamed(document.repository, "$.repository", REPOSITORY, "canonical lowercase owner/name")
  const tag = checkNamed(document.tag, "$.tag", BETA_TAG, "beta-v0.0.<patch> with ASCII digits and no leading zero")
  const version = checkNamed(document.version, "$.version", BETA_VERSION, "0.0.<patch>-beta with ASCII digits and no leading zero")
  const tagPatch = tag.slice("beta-v0.0.".length)
  const versionPatch = version.slice("0.0.".length, -"-beta".length)
  if (tagPatch !== versionPatch) {
    throw invalid("$.version", `tag ${JSON.stringify(tag)} names patch ${tagPatch}, but the manifest version ${JSON.stringify(version)} names patch ${versionPatch}`)
  }
  checkNamed(document.commit, "$.commit", HEX40, "a full 40-character lowercase hex commit OID")
  checkNamed(document.release_manifest_sha256, "$.release_manifest_sha256", HEX64, "a 64-character lowercase hex SHA-256 digest")
  if (!Array.isArray(document.assets) || document.assets.length < 2) throw invalid("$.assets", "must hold at least two assets")
  const names = new Set()
  let manifestDigest
  for (const [index, asset] of document.assets.entries()) {
    const at = `$.assets[${index}]`
    closed(asset, ["name", "bytes", "sha256"], at)
    const assetName = checkNamed(asset.name, `${at}.name`, SAFE_NAME, "a bare ASCII file name without separators or options")
    if (RESERVED_BUNDLE_NAMES.has(assetName)) throw invalid(`${at}.name`, `${q(assetName)} belongs outside the sealed payload`)
    if (names.has(assetName)) throw invalid(`${at}.name`, `duplicate asset name ${q(assetName)}`)
    names.add(assetName)
    if (!isInt(asset.bytes) || asset.bytes < 0) throw invalid(`${at}.bytes`, "must be a non-negative integer")
    checkNamed(asset.sha256, `${at}.sha256`, HEX64, "a 64-character lowercase hex SHA-256 digest")
    if (assetName === "release.json") manifestDigest = asset.sha256
  }
  for (const required of ["release.json", "SHA256SUMS"]) {
    if (!names.has(required)) throw invalid("$.assets", `missing required asset ${q(required)}`)
  }
  if (manifestDigest !== document.release_manifest_sha256) {
    throw invalid("$.release_manifest_sha256", "does not match the release.json asset digest")
  }
  return document
}

function validateDependencies(document) {
  if (!Array.isArray(document.dependencies)) throw invalid("$.dependencies", "must be an array")
  const keys = new Set()
  for (const [index, dependency] of document.dependencies.entries()) {
    const at = `$.dependencies[${index}]`
    closed(dependency, ["name", "version"], at)
    if (!isNonEmptyString(dependency.name) || !isNonEmptyString(dependency.version)) throw invalid(at, "name and version must not be blank")
    const key = `${dependency.name}\0${dependency.version}`
    if (keys.has(key)) throw invalid(at, "duplicate dependency")
    keys.add(key)
  }
  return keys
}

function validateSbom(document, files, dependencies) {
  const sbom = document.sbom
  const sbomFiles = [...files.values()].filter((entry) => entry.role === "sbom")
  if (sbom === null) {
    if (sbomFiles.length > 0) throw invalid("$.sbom", "release carries an SBOM file without sbom metadata")
    return
  }
  closed(sbom, ["file", "bom_format", "spec_version", "components"], "$.sbom")
  checkNamed(sbom.file, "$.sbom.file", SAFE_NAME, "a bare file name")
  if (sbom.bom_format !== "CycloneDX") throw invalid("$.sbom.bom_format", 'must equal "CycloneDX"')
  checkEnum(sbom.spec_version, new Set(["1.4", "1.5", "1.6"]), "$.sbom.spec_version", "CycloneDX spec version")
  if (!files.has(sbom.file) || files.get(sbom.file).role !== "sbom") throw invalid("$.sbom.file", "must name a file with role 'sbom'")
  if (!Array.isArray(sbom.components)) throw invalid("$.sbom.components", "must be an array")
  const seen = new Set()
  for (const [index, component] of sbom.components.entries()) {
    closed(component, ["type", "name", "version"], `$.sbom.components[${index}]`)
    checkEnum(component.type, CYCLONEDX_TYPES, `$.sbom.components[${index}].type`, "CycloneDX component type")
    if (!isNonEmptyString(component.name) || !isNonEmptyString(component.version)) throw invalid(`$.sbom.components[${index}]`, "name and version must not be blank")
    const key = `${component.name}\0${component.version}`
    if (seen.has(key)) throw invalid(`$.sbom.components[${index}]`, "duplicate component")
    seen.add(key)
  }
  const shipped = new Set([...dependencies].map((key) => key))
  if (seen.size !== shipped.size || [...shipped].some((key) => !seen.has(key))) {
    throw invalid("$.sbom", "CycloneDX components do not match shipped dependencies")
  }
}

/** Validate every entry of a closed release-inventory.v1 document. */
export function validateInventory(document) {
  closed(document, ["schema", "repositories"], "$")
  if (document.schema !== "release-inventory.v1") throw invalid("$.schema", "must equal 'release-inventory.v1'")
  if (!Array.isArray(document.repositories) || document.repositories.length === 0) throw invalid("$.repositories", "must be a non-empty array")
  const seen = new Set()
  for (const [index, entry] of document.repositories.entries()) {
    const path = `$.repositories[${index}]`
    closed(entry, ["repository", "owner", "disposition", "profile", "version_source", "targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies", "mirror"], path)
    const repository = checkNamed(entry.repository, `${path}.repository`, REPOSITORY, "canonical lowercase owner/name")
    if (seen.has(repository)) throw invalid(`${path}.repository`, `duplicate repository ${q(repository)}`)
    seen.add(repository)
    if (!isNonEmptyString(entry.owner)) throw invalid(`${path}.owner`, "expected a non-empty owner")
    checkEnum(entry.disposition, ALL_DISPOSITIONS, `${path}.disposition`, "repository disposition")
    for (const field of ["targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies"]) {
      if (!Array.isArray(entry[field])) throw invalid(`${path}.${field}`, "must be an array")
    }
    closed(entry.mirror, ["required", "mode"], `${path}.mirror`)
    if (typeof entry.mirror.required !== "boolean") throw invalid(`${path}.mirror.required`, "must be a boolean")
    if (!["none", "create-only"].includes(entry.mirror.mode)) throw invalid(`${path}.mirror.mode`, "is not one of the mirror mode values")
    if (entry.mirror.required && entry.mirror.mode !== "create-only") throw invalid(`${path}.mirror`, "a required mirror must use create-only mode")
    if (!entry.mirror.required && entry.mirror.mode !== "none") throw invalid(`${path}.mirror`, "contradictory mirror policy")
    const releasing = entry.disposition === "releasing"
    if (releasing) {
      if (entry.profile === null) throw invalid(`${path}.profile`, "a releasing repository requires a profile")
      checkEnum(entry.profile, ALL_PROFILES, `${path}.profile`, "release profile")
      const special = SPECIAL_REPOSITORIES[repository]
      if (special !== undefined && entry.profile !== special.profile) {
        throw invalid(`${path}.profile`, `${q(repository)} requires the ${q(special.profile)} profile`)
      }
      if (entry.version_source === null) throw invalid(`${path}.version_source`, "a releasing repository requires a canonical version source")
      closed(entry.version_source, ["file", "field"], `${path}.version_source`)
      if (!SAFE_RELATIVE(entry.version_source.file)) throw invalid(`${path}.version_source.file`, "must be a raw portable relative path checked before any normalisation")
      checkNamed(entry.version_source.field, `${path}.version_source.field`, FIELD_PATTERN, "a field name")
      if (entry.targets.length === 0) throw invalid(`${path}.targets`, "a releasing repository requires exact targets")
      const targets = new Set()
      for (const [targetIndex, target] of entry.targets.entries()) {
        const name = checkNamed(target, `${path}.targets[${targetIndex}]`, TARGET_NAME, "a bare target name")
        if (targets.has(name)) throw invalid(`${path}.targets`, "duplicate target")
        targets.add(name)
      }
      if (entry.outputs.length === 0) throw invalid(`${path}.outputs`, "a releasing repository requires its exact approved output set")
      const outputNames = new Set()
      const outputTargets = new Set()
      const outputRoles = new Set()
      for (const [outputIndex, output] of entry.outputs.entries()) {
        const at = `${path}.outputs[${outputIndex}]`
        closed(output, ["name", "role", "target"], at)
        const name = checkNamed(output.name, `${at}.name`, SAFE_NAME, "a bare ASCII file name without separators or options")
        if (RESERVED_RELEASE_NAMES.has(name)) throw invalid(`${at}.name`, `reserved name ${q(name)}`)
        if (outputNames.has(name)) throw invalid(`${at}.name`, `duplicate output name ${q(name)}`)
        outputNames.add(name)
        const target = checkNamed(output.target, `${at}.target`, TARGET_NAME, "a bare target name")
        if (!targets.has(target)) throw invalid(`${at}.target`, "not in targets")
        outputTargets.add(target)
        checkEnum(output.role, FILE_ROLES, `${at}.role`, "release file role")
        outputRoles.add(output.role)
      }
      if (special !== undefined) {
        for (const requiredRole of special.requiredRoles) {
          if (!outputRoles.has(requiredRole)) throw invalid(`${path}.outputs`, `${q(repository)} requires a ${q(requiredRole)} approved output`)
        }
      }
      if (entry.required_checks.length === 0) throw invalid(`${path}.required_checks`, "a releasing repository requires independent checks")
      const requiredChecks = []
      const requiredKeys = new Set()
      for (const [checkIndex, check] of entry.required_checks.entries()) {
        const at = `${path}.required_checks[${checkIndex}]`
        closed(check, ["name", "issuer", "category"], at)
        if (!isNonEmptyString(check.name) || !isNonEmptyString(check.issuer)) throw invalid(at, "expected non-empty name and issuer")
        checkEnum(check.category, CHECK_CATEGORIES, `${at}.category`, "check category")
        const key = `${check.name}\0${check.issuer}`
        if (requiredKeys.has(key)) throw invalid(at, "duplicate check")
        requiredKeys.add(key)
        requiredChecks.push({ name: check.name, issuer: check.issuer, category: check.category })
      }
      if (special !== undefined) {
        const knownCategories = new Set(requiredChecks.map((check) => check.category))
        for (const category of special.requiredChecks) {
          if (!knownCategories.has(category)) throw invalid(`${path}.required_checks`, `${q(repository)} requires the ${q(category)} check`)
        }
      }
      if (entry.trusted_issuers.length === 0) throw invalid(`${path}.trusted_issuers`, "a releasing repository requires trusted issuers")
      const trusted = new Set()
      for (const [issuerIndex, issuer] of entry.trusted_issuers.entries()) {
        if (!isNonEmptyString(issuer)) throw invalid(`${path}.trusted_issuers[${issuerIndex}]`, "expected a non-empty issuer")
        if (trusted.has(issuer)) throw invalid(`${path}.trusted_issuers[${issuerIndex}]`, "duplicate issuer")
        trusted.add(issuer)
      }
      for (const check of requiredChecks) if (!trusted.has(check.issuer)) throw invalid(`${path}.required_checks`, `issuer ${q(check.issuer)} is not trusted`)
      const imageTargets = new Set()
      const imageKeys = new Set()
      for (const [imageIndex, image] of entry.required_images.entries()) {
        const at = `${path}.required_images[${imageIndex}]`
        closed(image, ["target", "name", "digest"], at)
        const target = checkNamed(image.target, `${at}.target`, TARGET_NAME, "a bare target name")
        if (!targets.has(target)) throw invalid(`${at}.target`, "not in targets")
        checkNamed(image.name, `${at}.name`, GHCR_NAME, "a lowercase ghcr.io image name")
        checkNamed(image.digest, `${at}.digest`, IMAGE_DIGEST, "a sha256 image digest")
        const key = `${target}\0${image.name}`
        if (imageKeys.has(key)) throw invalid(at, "duplicate image target")
        imageKeys.add(key)
        imageTargets.add(target)
      }
      const coveredTargets = new Set([...outputTargets, ...imageTargets])
      if (coveredTargets.size !== targets.size || [...targets].some((target) => !coveredTargets.has(target))) {
        const missing = [...targets].filter((target) => !coveredTargets.has(target)).sort()
        throw invalid(path, `no approved output or image for targets [${missing.map(q).join(", ")}]`)
      }
      if (new Set(entry.repository_dependencies).size !== entry.repository_dependencies.length) throw invalid(`${path}.repository_dependencies`, "duplicate dependency")
      for (const [dependencyIndex, dependency] of entry.repository_dependencies.entries()) {
        const dependencyRepository = checkNamed(dependency, `${path}.repository_dependencies[${dependencyIndex}]`, REPOSITORY, "canonical lowercase owner/name")
        if (dependencyRepository === repository) throw invalid(`${path}.repository_dependencies[${dependencyIndex}]`, "repository depends on itself")
      }
    } else {
      if (entry.profile !== null) throw invalid(`${path}.profile`, "only a releasing repository has a profile")
      if (entry.version_source !== null) throw invalid(`${path}.version_source`, "only a releasing repository has a version source")
      for (const field of ["targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies"]) {
        if (entry[field].length > 0) throw invalid(`${path}.${field}`, `a ${q(entry.disposition)} repository has no release requirements`)
      }
    }
  }
  return document
}

function matchInventory(document, inventory) {
  validateInventory(inventory)
  const entry = inventory.repositories.find((item) => item.repository === document.repository)
  if (entry === undefined) throw invalid("$.inventory", `repository ${q(document.repository)} is absent from the authoritative inventory`)
  const path = "$.inventory.repositories"
  if (entry.disposition !== "releasing") throw invalid(`${path}.disposition`, `repository ${q(document.repository)} is ${q(entry.disposition)}, not a releasing repository`)
  if (entry.profile !== document.profile) {
    throw invalid(`${path}.profile`, `caller profile ${q(document.profile)} is weaker or different from the authoritative profile ${q(entry.profile)}`)
  }
  const declaredTargets = new Set(document.targets)
  const inventoryTargets = new Set(entry.targets)
  if (inventoryTargets.size !== declaredTargets.size || [...declaredTargets].some((target) => !inventoryTargets.has(target))) {
    const missing = [...inventoryTargets].filter((target) => !declaredTargets.has(target)).sort()
    const extra = [...declaredTargets].filter((target) => !inventoryTargets.has(target)).sort()
    throw invalid(path, `release targets do not match the authoritative target set (missing=${JSON.stringify(missing)} extra=${JSON.stringify(extra)})`)
  }
  if (!isObject(document.version_source) || entry.version_source.file !== document.version_source.file || entry.version_source.field !== document.version_source.field) {
    throw invalid("$.version_source", "release version_source contradicts the authoritative inventory version source")
  }
  const approved = new Map(entry.outputs.map((output) => [output.name, { name: output.name, role: output.role, target: output.target }]))
  const observed = new Map(document.files.map((file) => [file.name, { name: file.name, role: file.role, target: file.target }]))
  const missingOutputs = [...approved.keys()].filter((name) => !observed.has(name)).sort()
  if (missingOutputs.length > 0) throw invalid(path, `inventory requires the file ${q(missingOutputs[0])}`)
  const extraOutputs = [...observed.keys()].filter((name) => !approved.has(name)).sort()
  if (extraOutputs.length > 0) throw invalid(path, `release contains undeclared file ${q(extraOutputs[0])} not in inventory`)
  for (const name of [...approved.keys()].sort()) {
    const want = approved.get(name)
    const got = observed.get(name)
    if (got.role !== want.role) throw invalid(path, `file ${q(name)} has role ${q(got.role)}, inventory requires ${q(want.role)}`)
    if (got.target !== want.target) throw invalid(path, `file ${q(name)} has target ${q(got.target)}, inventory requires ${q(want.target)}`)
  }
  const trusted = new Set(entry.trusted_issuers)
  for (const [index, check] of document.checks.entries()) {
    if (!trusted.has(check.issuer)) throw invalid(`$.checks[${index}].issuer`, `${q(check.issuer)} is not a trusted issuer`)
  }
  for (const required of entry.required_checks) {
    const found = document.checks.some((check) => check.name === required.name && check.issuer === required.issuer && check.category === required.category)
    if (!found) throw invalid(path, `inventory required check (${q(required.name)}, ${q(required.issuer)}, ${q(required.category)}) has no successful evidence`)
  }
  const expectedImages = new Map(entry.required_images.map((image) => [`${image.target}\0${image.name}`, image.digest]))
  const observedImages = new Map(document.images.map((image) => [`${image.target}\0${image.name}`, image.digest]))
  if (expectedImages.size !== observedImages.size || [...expectedImages.keys()].some((key) => !observedImages.has(key))) {
    const missing = [...expectedImages.keys()].filter((key) => !observedImages.has(key))
    if (missing.length > 0) throw invalid("$.images", `release images do not match inventory required images (missing=${JSON.stringify(missing)})`)
    throw invalid("$.images", "release images do not match inventory required images")
  }
  for (const [key, digest] of expectedImages) {
    if (observedImages.get(key) !== digest) throw invalid("$.images", "image digest mismatch against inventory evidence")
  }
  return entry
}

/** Validate a closed release.v1 manifest against the six #30 release profiles and any authoritative inventory. */
export function validateRelease(document, options = {}) {
  const path = "release.json"
  closed(
    document,
    ["schema", "repository", "tag", "version", "commit", "profile", "channel", "workflow", "version_source", "build", "signing", "notes", "checks", "targets", "files", "images", "dependencies", "sbom", "pack_digest"],
    path,
  )
  if (document.schema !== "release.v1") throw invalid(`${path}.schema`, "must equal 'release.v1'")
  checkNamed(document.repository, `${path}.repository`, REPOSITORY, "canonical lowercase owner/name")
  checkEnum(document.profile, ALL_PROFILES, `${path}.profile`, "release profile")
  const special = SPECIAL_REPOSITORIES[document.repository]
  if (special !== undefined && document.profile !== special.profile) {
    throw invalid(`${path}.profile`, `repository ${q(document.repository)} requires the ${q(special.profile)} profile, not ${q(document.profile)}`)
  }
  if (options.lock !== undefined) {
    for (const field of ["repository", "tag", "version", "commit"]) {
      if (document[field] !== options.lock[field]) throw invalid(`${path}.${field}`, `does not match the lock's ${field}`)
    }
  }
  const tag = checkNamed(document.tag, `${path}.tag`, BETA_TAG, "beta-v0.0.<patch> with ASCII digits and no leading zero")
  const version = checkNamed(document.version, `${path}.version`, BETA_VERSION, "0.0.<patch>-beta with ASCII digits and no leading zero")
  const tagPatch = tag.slice("beta-v0.0.".length)
  const versionPatch = version.slice("0.0.".length, "-beta".length)
  if (tagPatch !== versionPatch) throw invalid(`${path}.version`, `tag ${JSON.stringify(tag)} names patch ${tagPatch}, but the manifest version ${JSON.stringify(version)} names patch ${versionPatch}`)
  checkNamed(document.commit, `${path}.commit`, HEX40, "a full 40-character lowercase hex commit OID")
  if (document.channel !== "beta") throw invalid(`${path}.channel`, 'must equal "beta"')

  const workflow = document.workflow
  closed(workflow, ["repository", "path", "commit"], `${path}.workflow`)
  checkNamed(workflow.repository, `${path}.workflow.repository`, REPOSITORY, "canonical lowercase owner/name")
  checkNamed(workflow.path, `${path}.workflow.path`, WORKFLOW_PATH, "a path under .github/workflows/")
  checkNamed(workflow.commit, `${path}.workflow.commit`, HEX40, "a full 40-character lowercase hex commit OID")

  const source = document.version_source
  closed(source, ["file", "field"], `${path}.version_source`)
  if (!SAFE_RELATIVE(source.file)) throw invalid(`${path}.version_source.file`, "must be a raw portable relative path checked before any normalisation")
  checkNamed(source.field, `${path}.version_source.field`, FIELD_PATTERN, "a field name")

  const build = document.build
  closed(build, ["toolchain", "provenance"], `${path}.build`)
  if (!Array.isArray(build.toolchain) || build.toolchain.length === 0) throw invalid(`${path}.build.toolchain`, "must be a non-empty array")
  if (build.toolchain.some((entry) => !isNonEmptyString(entry))) throw invalid(`${path}.build.toolchain`, "entries must not be blank")
  if (new Set(build.toolchain).size !== build.toolchain.length) throw invalid(`${path}.build.toolchain`, "duplicate entries")
  closed(build.provenance, ["run_id", "attempt"], `${path}.build.provenance`)
  if (!isInt(build.provenance.run_id) || build.provenance.run_id < 1) throw invalid(`${path}.build.provenance.run_id`, "must be a positive integer")
  if (!isInt(build.provenance.attempt) || build.provenance.attempt < 1) throw invalid(`${path}.build.provenance.attempt`, "must be a positive integer")

  closed(document.signing, ["disposition", "exception"], `${path}.signing`)
  if (!["minisign", "exception"].includes(document.signing.disposition)) throw invalid(`${path}.signing.disposition`, 'is not one of "minisign" or "exception"')
  if (document.signing.disposition === "minisign") {
    if (document.signing.exception !== null) throw invalid(`${path}.signing.exception`, "must be null for minisign signing")
  } else {
    validateSigningException(document.signing.exception, options.asOf)
  }

  const notes = document.notes
  closed(notes, ["features", "fixes", "breaks", "migration"], `${path}.notes`)
  for (const key of ["features", "fixes", "breaks", "migration"]) {
    if (!Array.isArray(notes[key]) || notes[key].some((item) => !isNonEmptyString(item))) throw invalid(`${path}.notes.${key}`, "must be an array of non-empty strings")
  }

  const policy = PROFILE_POLICIES[document.profile]
  if (policy === undefined) throw invalid(`${path}.profile`, `profile ${q(document.profile)} is not supported by the staged release validator`)

  if (!Array.isArray(document.checks) || document.checks.length < 1) throw invalid(`${path}.checks`, "must hold at least one check")
  const checkKeys = new Set()
  const checkCategories = new Set()
  for (const [index, check] of document.checks.entries()) {
    const at = `${path}.checks[${index}]`
    closed(check, ["name", "issuer", "category", "conclusion", "run_id", "attempt"], at)
    if (!isNonEmptyString(check.name) || !isNonEmptyString(check.issuer)) throw invalid(at, "needs a non-empty name and issuer")
    checkEnum(check.category, CHECK_CATEGORIES, `${at}.category`, "check category")
    if (check.conclusion !== "success") throw invalid(`${at}.conclusion`, `must be success, not ${JSON.stringify(check.conclusion)}`)
    if (!isInt(check.run_id) || check.run_id < 1) throw invalid(`${at}.run_id`, "must be a positive integer")
    if (!isInt(check.attempt) || check.attempt < 1) throw invalid(`${at}.attempt`, "must be a positive integer")
    const key = `${check.name}\0${check.issuer}`
    if (checkKeys.has(key)) throw invalid(at, "duplicate check evidence")
    checkKeys.add(key)
    checkCategories.add(check.category)
  }

  if (!Array.isArray(document.targets) || document.targets.length < 1) throw invalid(`${path}.targets`, "must hold at least one target")
  const targets = new Set()
  for (const [index, target] of document.targets.entries()) {
    const name = checkNamed(target, `${path}.targets[${index}]`, TARGET_NAME, "a bare target name")
    if (targets.has(name)) throw invalid(`${path}.targets[${index}]`, "duplicate target")
    targets.add(name)
  }

  if (!Array.isArray(document.files) || document.files.length < 1) throw invalid(`${path}.files`, "must hold at least one file")
  const files = new Map()
  const roles = new Set()
  const rolesByTarget = new Map([...targets].map((target) => [target, new Set()]))
  for (const [index, file] of document.files.entries()) {
    const at = `${path}.files[${index}]`
    closed(file, ["name", "bytes", "sha256", "role", "target"], at)
    const name = checkNamed(file.name, `${at}.name`, SAFE_NAME, "a bare ASCII file name")
    if (RESERVED_RELEASE_NAMES.has(name)) throw invalid(`${at}.name`, `${q(name)} is written by the release seal, not included in release.json`)
    if (files.has(name)) throw invalid(`${at}.name`, `duplicate file name ${q(name)}`)
    if (!isInt(file.bytes) || file.bytes < 0) throw invalid(`${at}.bytes`, "must be a non-negative integer")
    checkNamed(file.sha256, `${at}.sha256`, HEX64, "a 64-character lowercase hex SHA-256 digest")
    checkEnum(file.role, FILE_ROLES, `${at}.role`, "release file role")
    const target = checkNamed(file.target, `${at}.target`, TARGET_NAME, "a bare target name")
    if (!targets.has(target)) throw invalid(`${at}.target`, "is not a declared target")
    if (file.role === "conformance" && name !== "conformance.json") throw invalid(`${at}.name`, "the conformance report must be named conformance.json")
    if (file.role === "sbom" && !name.endsWith(".cdx.json")) throw invalid(`${at}.name`, "an SBOM must be a .cdx.json file")
    if (file.role === "tarball" && !name.endsWith(".tgz")) throw invalid(`${at}.name`, "a tarball must end in .tgz")
    if (file.role === "module" && ![".mjs", ".js", ".cjs"].some((extension) => name.endsWith(extension))) throw invalid(`${at}.name`, "a standalone conformance module must end in .mjs, .js or .cjs")
    files.set(name, { name, bytes: file.bytes, sha256: file.sha256, role: file.role, target })
    roles.add(file.role)
    rolesByTarget.get(target).add(file.role)
  }
  for (const required of policy.requiredRoles) {
    if (roles.has(required)) continue
    if (required === "conformance") throw invalid(`${path}.files`, `profile ${q(document.profile)} requires conformance.json`)
    if (required === "sbom") throw invalid(`${path}.files`, `profile ${q(document.profile)} requires a CycloneDX SBOM file`)
    throw invalid(`${path}.files`, `profile ${q(document.profile)} requires a ${q(required)} artifact`)
  }
  for (const target of targets) {
    for (const required of policy.perTargetRequired) {
      if (!rolesByTarget.get(target).has(required)) throw invalid(`${path}.files`, `profile ${q(document.profile)} requires a ${q(required)} artifact for target ${JSON.stringify(target)}`)
    }
    for (const choices of policy.perTargetAny) {
      const satisfiedByRole = choices.some((role) => role !== "image" && rolesByTarget.get(target).has(role))
      const satisfiedByImage = choices.includes("image") && Array.isArray(document.images) && document.images.some((image) => isObject(image) && image.target === target)
      if (!satisfiedByRole && !satisfiedByImage) {
        throw invalid(`${path}.files`, `profile ${q(document.profile)} requires one of [${choices.map(q).join(", ")}] for target ${q(target)}`)
      }
    }
  }
  if (roles.has("native") && !roles.has("provenance")) throw invalid(`${path}.files`, "native assets require native provenance")
  if (policy.requiresConformance && !roles.has("conformance")) throw invalid(`${path}.files`, `profile ${q(document.profile)} requires conformance.json`)
  if (policy.requiresSbom && (!roles.has("sbom") || document.sbom === null)) throw invalid(`${path}.files`, `profile ${q(document.profile)} requires a CycloneDX SBOM and sbom metadata`)
  if (special !== undefined) {
    for (const required of special.requiredRoles) {
      if (roles.has(required)) continue
      if (required === "generator") throw invalid(`${path}.files`, `repository ${q(document.repository)} requires template generator evidence`)
      if (required === "module") throw invalid(`${path}.files`, `repository ${q(document.repository)} requires a standalone conformance module`)
      throw invalid(`${path}.files`, `repository ${q(document.repository)} requires a ${q(required)} artifact`)
    }
  }
  const requiredCategories = [...policy.requiredChecks, ...(special?.requiredChecks ?? [])]
  for (const category of [...new Set(requiredCategories)]) {
    if (!checkCategories.has(category)) throw invalid(`${path}.checks`, `profile ${JSON.stringify(document.profile)} requires independent successful check evidence for category ${q(category)}`)
  }

  if (!Array.isArray(document.images)) throw invalid(`${path}.images`, "must be an array")
  const imageKeys = new Set()
  for (const [index, image] of document.images.entries()) {
    const at = `${path}.images[${index}]`
    closed(image, ["target", "name", "digest"], at)
    const target = checkNamed(image.target, `${at}.target`, TARGET_NAME, "a bare target name")
    if (!targets.has(target)) throw invalid(`${at}.target`, "is not a declared target")
    checkNamed(image.name, `${at}.name`, GHCR_NAME, "a lowercase ghcr.io image name")
    checkNamed(image.digest, `${at}.digest`, IMAGE_DIGEST, "a sha256 image digest")
    const key = `${target}\0${image.name}`
    if (imageKeys.has(key)) throw invalid(at, "duplicate image target")
    imageKeys.add(key)
  }
  if (!policy.allowsImages && document.images.length > 0) throw invalid(`${path}.images`, `profile ${JSON.stringify(document.profile)} does not allow image targets`)

  const dependencies = validateDependencies(document)
  validateSbom(document, files, dependencies)

  if (typeof document.pack_digest === "string") checkNamed(document.pack_digest, `${path}.pack_digest`, HEX64, "a 64-character lowercase hex SHA-256 digest")
  else if (document.pack_digest !== null) throw invalid(`${path}.pack_digest`, "must be a string or null")
  if (document.profile === "plugin" && document.pack_digest === null) throw invalid(`${path}.pack_digest`, "profile 'plugin' requires pack_digest")
  if (document.profile !== "plugin" && document.pack_digest !== null) throw invalid(`${path}.pack_digest`, `profile ${JSON.stringify(document.profile)} must not carry a plugin pack_digest`)

  if (options.lock !== undefined) {
    const payload = new Map()
    for (const asset of options.lock.assets) {
      if (asset.name === "release.json" || asset.name === "SHA256SUMS" || asset.name.endsWith(".minisig")) continue
      payload.set(asset.name, { name: asset.name, bytes: asset.bytes, sha256: asset.sha256 })
    }
    if (files.size !== payload.size || [...files.keys()].some((name) => !payload.has(name))) {
      throw invalid(`${path}.files`, "does not match the lock's payload assets")
    }
    for (const [name, entry] of files) {
      const locked = payload.get(name)
      if (locked.bytes !== entry.bytes || locked.sha256 !== entry.sha256) throw invalid(`${path}.files`, `has a mismatched length or digest for ${name}`)
    }
  }
  if (options.inventory !== undefined) matchInventory(document, options.inventory)
  return document
}

function parseSums(text) {
  if (text.includes("\0")) throw invalid("SHA256SUMS", "contains a NUL byte")
  const lines = text.split("\n")
  if (lines.at(-1) === "") lines.pop()
  if (lines.length === 0) throw invalid("SHA256SUMS", "lists no file")
  const sums = new Map()
  for (const [index, line] of lines.entries()) {
    const match = SHA256_LINE.exec(line)
    if (match === null) throw invalid("SHA256SUMS", `line ${index + 1} is not a bare sha256sum line`)
    const [, digest, name] = match
    if (sums.has(name)) throw invalid("SHA256SUMS", `lists ${name} twice`)
    sums.set(name, digest)
  }
  return sums
}

function verifyTarball(tarballPath, expectedVersion) {
  const list = spawnSync("tar", ["-tzf", tarballPath], { encoding: "utf8" })
  if (list.status !== 0) throw invalid("tarball", `cannot be listed: ${list.stderr.trim() || "tar failed"}`)
  const entries = list.stdout.split("\n").filter((line) => line !== "")
  if (entries.length === 0) throw invalid("tarball", "is empty")
  if (!entries.includes("package/package.json")) throw invalid("tarball", "has no package/package.json")
  for (const entry of entries) {
    const clean = entry.endsWith("/") ? entry.slice(0, -1) : entry
    if (!(clean === "package" || clean.startsWith("package/"))) throw invalid("tarball", `entry ${JSON.stringify(entry)} escapes the package root`)
    if (clean.split("/").some((part) => part === ".." || part === "")) throw invalid("tarball", `entry ${JSON.stringify(entry)} is not normalized`)
  }
  const verbose = spawnSync("tar", ["-tvzf", tarballPath], { encoding: "utf8" })
  if (verbose.status !== 0) throw invalid("tarball", "cannot be inspected")
  for (const line of verbose.stdout.split("\n").filter(Boolean)) {
    const kind = line[0]
    if (kind !== "-" && kind !== "d") throw invalid("tarball", "holds a link or special file")
  }
  const read = spawnSync("tar", ["-xOf", tarballPath, "package/package.json"], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 })
  if (read.status !== 0) throw invalid("tarball", "package/package.json cannot be read")
  let own
  try {
    own = JSON.parse(read.stdout)
  } catch {
    throw invalid("tarball", "package/package.json is not valid JSON")
  }
  if (!isObject(own) || own.name !== CONTRACT_PACKAGE) throw invalid("tarball", `package.json must name ${CONTRACT_PACKAGE}`)
  if (own.version !== expectedVersion) throw invalid("tarball", `package.json version ${JSON.stringify(own.version)} does not match the lock version ${expectedVersion}`)
  return own
}

/** Verify the lock and every exact input file without writing to the repository. */
export function verifyStagedContract({ lockPath, assetsDir, asOf }) {
  let lock
  try {
    lock = JSON.parse(readFileSync(lockPath, "utf8"))
  } catch (error) {
    throw invalid("lock", `cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  validateStagedDependency(lock)
  if (lock.repository !== CONTRACT_REPOSITORY) throw invalid("$.repository", `must name ${CONTRACT_REPOSITORY}`)
  const directory = resolve(assetsDir)
  let stat
  try {
    stat = lstatSync(directory)
  } catch {
    throw invalid("assets", `${directory} does not exist`)
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid("assets", `${directory} is not a directory`)
  const expected = new Map(lock.assets.map((asset) => [asset.name, asset]))
  const contents = new Map()
  for (const name of readdirSync(directory).sort()) {
    const file = join(directory, name)
    const held = lstatSync(file)
    if (!held.isFile() || held.isSymbolicLink()) throw invalid("assets", `${name} is not a regular file`)
    if (!expected.has(name)) throw invalid("assets", `${name} is not named by the lock`)
  }
  for (const asset of lock.assets) {
    const file = join(directory, asset.name)
    let bytes
    try {
      const held = lstatSync(file)
      if (!held.isFile() || held.isSymbolicLink()) throw invalid("assets", `${asset.name} is not a regular file`)
      bytes = readFileSync(file)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("STAGED_CONTRACT")) throw error
      throw stale(`assets/${asset.name}`, "is missing")
    }
    if (bytes.length !== asset.bytes) throw stale(`assets/${asset.name}`, `has ${bytes.length} bytes, not the locked ${asset.bytes}`)
    const digest = createHash("sha256").update(bytes).digest("hex")
    if (digest !== asset.sha256) throw stale(`assets/${asset.name}`, `has SHA-256 ${digest}, not the locked ${asset.sha256}`)
    contents.set(asset.name, bytes)
  }

  let release
  try {
    release = JSON.parse(contents.get("release.json").toString("utf8"))
  } catch {
    throw invalid("release.json", "is not valid JSON")
  }
  validateRelease(release, { lock, asOf })

  const sums = parseSums(contents.get("SHA256SUMS").toString("utf8"))
  const payloadNames = lock.assets
    .map((asset) => asset.name)
    .filter((name) => name !== "release.json" && name !== "SHA256SUMS" && !name.endsWith(".minisig"))
  const listedNames = [...payloadNames, "release.json"]
  if (sums.size !== listedNames.length || listedNames.some((name) => !sums.has(name))) {
    throw invalid("SHA256SUMS", "does not name exactly the payload assets and release.json")
  }
  for (const asset of lock.assets) {
    if (asset.name === "SHA256SUMS" || asset.name.endsWith(".minisig")) continue
    if (sums.get(asset.name) !== asset.sha256) throw stale("SHA256SUMS", `has a stale digest for ${asset.name}`)
  }

  const tarballs = lock.assets.filter((asset) => asset.name.endsWith(".tgz"))
  if (tarballs.length !== 1) throw invalid("$.assets", "must name exactly one plugin-contract tarball ending .tgz")
  const tarball = tarballs[0]
  const tarballPath = join(directory, tarball.name)
  const own = verifyTarball(tarballPath, lock.version)
  return { lock, release, packageName: own.name, packageVersion: own.version, tarball: tarball.name, tarballPath, assetsDir: directory }
}

/** Verify the staged dependency and extract its tarball into node_modules with the plugin-kit binary linked. */
export function installStagedContract({ lockPath, assetsDir, nodeModules, asOf }) {
  const verified = verifyStagedContract({ lockPath, assetsDir, asOf })
  const root = resolve(nodeModules)
  const scope = join(root, "@we-the-rebel-alliance")
  const target = join(scope, "plugin-contract")
  mkdirSync(scope, { recursive: true })
  const staging = mkdtempSync(join(scope, ".plugin-contract-"))
  try {
    const unpack = spawnSync("tar", ["-xzf", verified.tarballPath, "--strip-components=1", "--no-same-owner", "--no-same-permissions", "-C", staging], { encoding: "utf8" })
    if (unpack.status !== 0) throw invalid("tarball", `cannot be extracted: ${unpack.stderr.trim() || "tar failed"}`)
    const own = JSON.parse(readFileSync(join(staging, "package.json"), "utf8"))
    if (own.name !== verified.packageName || own.version !== verified.packageVersion) throw stale("tarball", "does not hold the verified package after extraction")
    rmSync(target, { recursive: true, force: true })
    renameSync(staging, target)
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    throw error
  }
  const bin = join(target, "bin", "plugin-kit.js")
  chmodSync(bin, 0o755)
  const binDir = join(root, ".bin")
  mkdirSync(binDir, { recursive: true })
  const link = join(binDir, "plugin-kit")
  rmSync(link, { force: true })
  if (process.platform === "win32") writeFileSync(join(binDir, "plugin-kit.cmd"), `@echo off\r\nnode "%~dp0\\..\\@we-the-rebel-alliance\\plugin-contract\\bin\\plugin-kit.js" %*\r\n`)
  else symlinkSync("../@we-the-rebel-alliance/plugin-contract/bin/plugin-kit.js", link)
  return { ...verified, directory: target }
}

function parseArgs(argv) {
  const values = { lock: undefined, assets: undefined, nodeModules: undefined, asOf: undefined, verifyOnly: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--verify-only") {
      values.verifyOnly = true
      continue
    }
    if (arg === "--lock" || arg === "--assets" || arg === "--node-modules" || arg === "--as-of") {
      const value = argv[++index]
      if (value === undefined || value.startsWith("--")) throw new Error(`staged-contract: ${arg} needs a path`)
      if (arg === "--lock") values.lock = value
      else if (arg === "--assets") values.assets = value
      else if (arg === "--node-modules") values.nodeModules = value
      else values.asOf = value
      continue
    }
    throw new Error(`staged-contract: unexpected argument ${arg}`)
  }
  if (values.lock === undefined || values.assets === undefined) throw new Error("usage: node scripts/staged-contract.mjs --lock <staged-dependency.json> --assets <directory> [--node-modules <directory>] [--as-of YYYY-MM-DD] [--verify-only]")
  return values
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2))
    if (args.verifyOnly) {
      const verified = verifyStagedContract({ lockPath: args.lock, assetsDir: args.assets, asOf: args.asOf })
      console.log(`staged-contract: verified ${verified.packageName} ${verified.lock.tag} (${verified.lock.commit})`)
    } else {
      const root = dirname(dirname(fileURLToPath(import.meta.url)))
      const installed = installStagedContract({ lockPath: args.lock, assetsDir: args.assets, nodeModules: args.nodeModules ?? join(root, "node_modules"), asOf: args.asOf })
      console.log(`staged-contract: installed ${installed.packageName} ${installed.lock.tag} (${installed.lock.commit}) into ${installed.directory}`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  validateInventory,
  validateRelease,
  validateSigningException,
  validateStagedDependency,
} from "../../scripts/staged-contract.mjs"

interface FocusedCase {
  readonly id: string
  readonly validator: string
  readonly expect: "accept" | "reject"
  readonly document: Record<string, unknown>
  readonly context?: {
    readonly inventory?: { readonly $ref: string } | unknown
    readonly as_of?: string
  }
  readonly error_contains?: string
}

interface FocusedSourceFile {
  readonly name: string
  readonly bytes: number
  readonly sha256: string
  readonly cases: number
}

interface FocusedFixture {
  readonly schema: string
  readonly source: {
    readonly repository: string
    readonly commit: string
    readonly path: string
    readonly positive: FocusedSourceFile
    readonly negative: FocusedSourceFile
  }
  readonly inventories: Readonly<Record<string, unknown>>
  readonly cases: readonly FocusedCase[]
}

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/release-3a90d06-focused.json", import.meta.url), "utf8"),
) as FocusedFixture

function inventoryOf(item: FocusedCase): unknown {
  const inventory = item.context?.inventory
  if (typeof inventory === "object" && inventory !== null && "$ref" in inventory) {
    const reference = (inventory as { readonly $ref: string }).$ref
    assert.ok(Object.hasOwn(fixture.inventories, reference), `unknown inventory reference ${reference}`)
    return fixture.inventories[reference]
  }
  return inventory
}

function failureIncludes(expected: string | undefined): (error: unknown) => boolean {
  return (error: unknown) => error instanceof Error && (expected === undefined || error.message.includes(expected))
}

test("the focused vector fixture names its exact central release-3a90d06 source and projected counts", () => {
  assert.equal(fixture.schema, "focused-release-vectors.v1")
  assert.equal(fixture.source.repository, "we-the-rebel-alliance/.github")
  assert.equal(fixture.source.commit, "3a90d06d28023ba90fb2d9c9f1c3c5c11db94402")
  assert.equal(fixture.source.path, "scripts/release-contract/vectors")
  assert.deepEqual(fixture.source.positive, {
    name: "positive.json",
    bytes: 361607,
    sha256: "d090eba00566aca3ef0ad7aac2d6b3adb11f3bb812eeaff1c2227200f2e378e7",
    cases: 46,
  })
  assert.deepEqual(fixture.source.negative, {
    name: "negative.json",
    bytes: 1380659,
    sha256: "828442ebfc81b34b21dbd837cc3fe45fbaf8246da0365da98ddece51c544639c",
    cases: 191,
  })
  assert.deepEqual([...new Set(fixture.cases.map((item) => item.validator))].sort(), [
    "inventory",
    "release",
    "staged-dependency",
  ])
  assert.deepEqual(Object.keys(fixture.inventories), ["inventory-1", "inventory-2", "inventory-3", "inventory-4"])
  assert.equal(new Set(fixture.cases.map((item) => item.id)).size, fixture.cases.length)
  assert.equal(fixture.cases.filter((item) => item.expect === "accept").length, 14)
  assert.equal(fixture.cases.filter((item) => item.expect === "reject").length, 76)
  assert.equal(fixture.cases.length, 90)
  const nestedRelease = fixture.cases.find((item) => item.id === "release/nested-version-source")
  const nestedInventory = fixture.cases.find((item) => item.id === "inventory/nested-version-source")
  assert.ok(nestedRelease !== undefined && nestedRelease.expect === "accept")
  assert.deepEqual(nestedRelease.document.version_source, { file: "config/release/package.json", field: "version" })
  assert.ok(nestedInventory !== undefined && nestedInventory.expect === "accept")
  assert.equal(nestedInventory.document.schema, "release-inventory.v1")
  const pathFailures = [
    "empty",
    "dot",
    "dot-prefix",
    "double-slash",
    "dot-segment",
    "trailing-slash",
    "parent-segment",
    "leading-parent",
    "absolute",
    "backslash",
    "nul",
    "drive-prefix",
    "newline",
  ]
  for (const validator of ["release", "inventory"]) {
    for (const suffix of pathFailures) {
      const item = fixture.cases.find((candidate) => candidate.id === `${validator}/version-source-file-${suffix}`)
      assert.ok(item !== undefined && item.expect === "reject", `${validator}/version-source-file-${suffix}`)
      assert.equal(item.error_contains, "version_source.file")
    }
  }
})

test("the staged dependency validator consumes the focused central positive and negative cases", () => {
  const cases = fixture.cases.filter((item) => item.validator === "staged-dependency")
  assert.equal(cases.filter((item) => item.expect === "accept").length, 1)
  assert.equal(cases.filter((item) => item.expect === "reject").length, 6)
  assert.equal(cases.length, 7)
  for (const item of cases) {
    if (item.expect === "accept") assert.doesNotThrow(() => validateStagedDependency(item.document), item.id)
    else assert.throws(() => validateStagedDependency(item.document), failureIncludes(item.error_contains), item.id)
  }
})

test("the inventory validator consumes every focused central inventory entry case", () => {
  const cases = fixture.cases.filter((item) => item.validator === "inventory")
  assert.equal(cases.filter((item) => item.expect === "accept").length, 2)
  assert.equal(cases.filter((item) => item.expect === "reject").length, 22)
  assert.equal(cases.length, 24)
  for (const item of cases) {
    if (item.expect === "accept") assert.doesNotThrow(() => validateInventory(item.document), item.id)
    else assert.throws(() => validateInventory(item.document), failureIncludes(item.error_contains), item.id)
  }
})

test("the release validator consumes every focused central release case for the six exact #30 profiles", () => {
  const cases = fixture.cases.filter((item) => item.validator === "release")
  const accepted = cases.filter((item) => item.expect === "accept")
  assert.equal(accepted.length, 11)
  assert.equal(cases.filter((item) => item.expect === "reject").length, 48)
  assert.equal(cases.length, 59)
  assert.deepEqual(
    [...new Set(accepted.map((item) => String(item.document.profile)))].sort(),
    ["app", "contract", "platform", "plugin", "service", "tool"],
  )
  const imageTargetPositives = accepted.filter(
    (item) =>
      item.document.profile === "service" &&
      Array.isArray(item.document.images) &&
      item.document.images.length > 0,
  )
  assert.equal(imageTargetPositives.length, 2, "service image-target positive cases are exercised")
  assert.ok(
    imageTargetPositives.some((item) => (item.document.images as readonly unknown[]).length >= 2),
    "the two-image target service positive case is exercised",
  )
  for (const item of cases) {
    const options: { inventory?: unknown; asOf?: string } = {}
    if (item.context?.inventory !== undefined) options.inventory = inventoryOf(item)
    if (item.context?.as_of !== undefined) options.asOf = item.context.as_of
    if (item.expect === "accept") assert.doesNotThrow(() => validateRelease(item.document, options), item.id)
    else assert.throws(() => validateRelease(item.document, options), failureIncludes(item.error_contains), item.id)
  }
})

test("the signing exception validator consumes the focused central exception cases", () => {
  const cases = fixture.cases.filter((item) => {
    if (item.validator !== "release") return false
    const signing = item.document.signing as { readonly disposition?: unknown; readonly exception?: unknown } | undefined
    return signing?.disposition === "exception" && signing.exception !== null && typeof signing.exception === "object"
  })
  assert.equal(cases.filter((item) => item.expect === "accept").length, 1)
  assert.equal(cases.filter((item) => item.expect === "reject").length, 1)
  assert.equal(cases.length, 2)
  for (const item of cases) {
    const signing = item.document.signing as { readonly exception: unknown }
    if (item.expect === "accept") assert.doesNotThrow(() => validateSigningException(signing.exception, item.context?.as_of), item.id)
    else assert.throws(() => validateSigningException(signing.exception, item.context?.as_of), failureIncludes(item.error_contains), item.id)
  }
})

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { checkManifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { connectionExample } from "../../scripts/preview-connection.ts"
import { createProvider } from "../../src/provider/client.ts"
import { manifest, packageName } from "../../src/manifest.ts"

const { plugin } = manifest
const account = connectionExample("account")

test("the neutral account screen follows the manifest and carries no grants or host settings", () => {
  assert.deepEqual(account.capabilities, manifest)
  assert.equal(account.stage, "review")
  assert.equal(account.raw.schemaVersion, 1)
  assert.deepEqual(account.raw.provider, { id: plugin.name, label: plugin.title })
  assert.deepEqual(Object.keys(account.raw).sort(), ["artwork", "connection", "provider", "schemaVersion"])
  assert.ok("connection" in account.raw)
  const { connection } = account.raw
  assert.deepEqual(Object.keys(connection).sort(), ["accountLabel", "instructions", "scopeDescriptions"])
  assert.equal(connection.accountLabel, `${plugin.title} account`)
  assert.ok(connection.instructions.trim())
  assert.doesNotMatch(connection.instructions, /[<>]|https?:/i)
})

test("descriptions explain the scopes reported by the fake provider", () => {
  assert.ok("connection" in account.raw)
  const { scopeDescriptions } = account.raw.connection
  const provider = createProvider({ plugin: plugin.name, package: packageName })
  assert.deepEqual(Object.keys(scopeDescriptions).sort(), provider.probe("work").scopes)
  for (const text of Object.values(scopeDescriptions)) {
    assert.ok(text.trim())
    assert.doesNotMatch(text, /[<>]|https?:/i)
  }
})

test("a plugin with no accounts can show its identity without a sign-in prompt", () => {
  const passive = connectionExample("passive")
  assert.equal(checkManifest(passive.capabilities).ok, true)
  assert.equal(passive.stage, "ready")
  assert.equal("accounts" in passive.capabilities, false)
  assert.equal("connection" in passive.raw, false)
  assert.deepEqual(passive.raw.provider, account.raw.provider)
  assert.deepEqual(passive.raw.artwork, account.raw.artwork)
})

test("each artwork entry names the matching package export and actual image dimensions", () => {
  const expected = plugin.icons.map(({ src, type }, iconIndex) => {
    const asset = { iconIndex, purpose: "plugin", background: "either" }
    const filename = src.slice("assets/".length)
    const url = new URL(import.meta.resolve(`${packageName}/${filename}`))
    assert.equal(url.href, new URL(`../../${src}`, import.meta.url).href)
    const bytes = readFileSync(url)
    if (type === "image/svg+xml") {
      assert.equal(filename, "icon.svg")
      assert.ok(bytes.toString("utf8").includes(`aria-label="${plugin.title} plugin icon"`))
      return asset
    }
    assert.equal(type, "image/png")
    assert.equal(bytes.subarray(0, 16).toString("hex"), "89504e470d0a1a0a0000000d49484452")
    const size = bytes.readUInt32BE(16)
    assert.equal(bytes.readUInt32BE(20), size)
    assert.equal(filename, `icon-${size}.png`)
    return { ...asset, size }
  })
  assert.deepEqual(account.raw.artwork, expected)
})

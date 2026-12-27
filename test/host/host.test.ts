import assert from "node:assert/strict"
import { test } from "node:test"
import { assertHost, missingHostApis } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../../src/manifest.ts"

const context = (version: string, options: Readonly<Record<string, unknown>> = {}) => ({ app: { version }, options })

test("the exact beta host starts", () => {
  const status = assertHost(context("2.6.7"), manifest)
  assert.equal(status.version, "2.6.7")
  assert.equal(status.tested, false)
  assert.match(String(status.note), /not been recorded as tested/)
})

test("another host starts, reports untested status and does not widen tested", () => {
  for (const version of ["2.6.6", "2.6.4", "2.5.1", "2.5.0", "2.7.0", "3.0.0", "not a version"]) {
    const status = assertHost(context(version), manifest)
    assert.equal(status.version, version)
    assert.equal(status.tested, false)
    assert.ok(status.testedOn.length === 0)
    assert.match(String(status.note), new RegExp(`OpenCode ${version} is untested`))
    assert.doesNotThrow(() => assertHost(context(version, { allowUntestedHost: true }), manifest))
  }
})

test("a missing required host API is refused and named", () => {
  const missing = { app: { version: "2.7.0" }, options: { allowUntestedHost: true }, agent: {} }
  assert.deepEqual(missingHostApis(missing), ["ctx.agent.list", "ctx.agent.transform", "ctx.agent.get", "ctx.tool.transform", "ctx.session.get", "ctx.permission.assert", "ctx.permission.hook", "ctx.rpc.register"])
  assert.throws(() => assertHost(missing, manifest), /^Error: UNAVAILABLE: example needs ctx\.agent\.list, .*ctx\.rpc\.register.*does not provide them\. Next step: /)
  assert.throws(() => assertHost({ app: { version: "2.6.7" }, agent: {}, tool: {}, session: {}, permission: {}, rpc: {} }, manifest), /needs ctx\.agent\.list, ctx\.agent\.transform, ctx\.agent\.get, ctx\.tool\.transform, ctx\.session\.get, ctx\.permission\.assert, ctx\.permission\.hook, ctx\.rpc\.register/)
})

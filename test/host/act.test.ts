/**
 * The action end to end: preview, the person's confirmation, then commit, over `register` and `act` together.
 *
 * The consumer side is `@we-the-rebel-alliance/plugin-contract/act`; the plugin side is this repository's own
 * `register`, plan store, grant verifier and permission rules. The context here stands in for OpenCode's doors: it
 * records the tools and the RPC handlers, generates the agents' rules through the real transform, and answers an ask the
 * way the host does. The providers, handlers, manifest, grant wires and plan store are the real ones.
 *
 * This is the shape `act` requires: the preview answers `{ planId, method, output, reaches, changes, cost, trust }` and
 * writes nothing; the commit answers `{ output, trust }`, and `output` is checked against the action's declared schema.
 * A commit that answered the message's fields at the top level fails here with `SCHEMA_VIOLATION`.
 */
import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { effectFor, effectForMethod, evaluate, type AgentLike, type PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import { act, type ActHost } from "@we-the-rebel-alliance/plugin-contract/act"
import { accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { signGrant } from "@we-the-rebel-alliance/plugin-contract/grant"
import { register, type HandlerTable, type RegisterContext } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor } from "../../src/handlers/index.ts"
import { grantWiring } from "../../src/grants.ts"
import { readInstalledManifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { manifest, maxBytes, packageName } from "../../src/manifest.ts"
import { createProvider } from "../../src/provider/client.ts"
import { trustedHost } from "../support/trusted-host.ts"

const ACCOUNT = "work"
const CONSUMER = "consumer:test"
const NOW = 1_800_000_000

/** The installed manifest, as an app reads it from disk: the action's declared output is what `act` checks. */
const packageVersion = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { readonly version: string }).version
const read = readInstalledManifest(fileURLToPath(new URL("../..", import.meta.url)), { version: packageVersion })
assert.equal(read.ok, true, read.ok ? "" : read.problems.join("; "))
if (!read.ok) throw new Error("fixtures")
const installed = read.value
const ALLOW: PermissionRule = { action: "*", resource: "*", effect: "allow" }
const OPTIONS = { accounts: { [ACCOUNT]: {}, personal: {} }, access: "all" }

/** The pieces of OpenCode's context this test drives, in this repository's own style: no copied contract code. */
interface Doors {
  readonly ctx: RegisterContext
  readonly tools: Map<string, (input: unknown, call?: unknown) => Promise<unknown>>
  readonly asks: Array<Readonly<Record<string, unknown>>>
  readonly call: (sessionID: string, method: string, input: unknown, grant?: { readonly grant: string; readonly consumer: string }) => Promise<unknown>
}

/** A context whose doors record what `register` installs and answer a call the way the host does. */
function doors(options: Readonly<Record<string, unknown>> = OPTIONS, sessionRules: readonly PermissionRule[] = [ALLOW]): Doors {
  const agents: { id: string; permissions: PermissionRule[] }[] = [{ id: "build", permissions: [] }]
  const sessions = new Map<string, PermissionRule[]>([["ses_test", [...sessionRules]]])
  const tools = new Map<string, (input: unknown, call?: unknown) => Promise<unknown>>()
  const asks: Array<Readonly<Record<string, unknown>>> = []
  let rpc: { methods: Record<string, { input: unknown; handler: (raw: unknown, call: unknown) => Promise<unknown> }> } | undefined
  let namespace = ""

  const context = {
    options,
    agent: {
      async list() {
        return { data: agents as readonly AgentLike[] }
      },
      async get({ agentID }: { readonly agentID: string }) {
        return { data: { permissions: agents.find((agent) => agent.id === agentID)?.permissions ?? [] } }
      },
      async transform(callback: (editor: { list(): typeof agents; update(id: string, change: (agent: { permissions: PermissionRule[] }) => void): void }) => void) {
        callback({
          list: () => agents,
          update(id, change) {
            const agent = agents.find((held) => held.id === id)
            if (agent !== undefined) change(agent)
          },
        })
        return { dispose: async () => undefined }
      },
    },
    tool: {
      async transform(callback: (editor: {
        namespace(value: { readonly name: string; readonly description: string }): void
        add(tool: { readonly name: string; readonly execute: (input: unknown, call: unknown) => Promise<unknown> }): void
        list(): readonly unknown[]
      }) => void) {
        const added: string[] = []
        callback({
          namespace(value) {
            namespace = value.name.replaceAll(".", "_")
          },
          list: () => [],
          add(tool) {
            const id = namespace === "" ? tool.name : `${namespace}_${tool.name}`
            tools.set(id, tool.execute)
            added.push(id)
          },
        })
        return {
          async dispose() {
            for (const id of added) tools.delete(id)
          },
        }
      },
    },
    session: {
      async get({ sessionID }: { readonly sessionID: string }) {
        return { agent: "build", permissions: sessions.get(sessionID) ?? [] }
      },
    },
    permission: {
      async hook() {
        return { dispose: async () => undefined }
      },
      // Every ask is answered yes: the person confirmed, which is what `act` models.
      async assert(request: Readonly<Record<string, unknown>>) {
        asks.push(request)
        return undefined
      },
      async list() {
        return []
      },
      async reply() {
        return undefined
      },
    },
    rpc: {
      async register(definition: unknown, handlers: unknown) {
        const held = definition as { readonly methods: Record<string, unknown> }
        const table = handlers as Record<string, (raw: unknown, call: unknown) => Promise<unknown>>
        rpc = {
          methods: Object.fromEntries(
            Object.keys(held.methods).flatMap((method) => {
              const handler = table[method]
              return handler === undefined ? [] : [[method, { input: held.methods[method], handler }] as const]
            }),
          ),
        }
        return { events: [], dispose: async () => undefined }
      },
    },
  } as unknown as RegisterContext

  // The envelope is `{ sessionID, input }`, and a commit adds `{ grant, consumer }` beside them.
  const call = async (sessionID: string, method: string, input: unknown, grant?: { readonly grant: string; readonly consumer: string }) => {
    const entry = rpc?.methods[method]
    if (entry === undefined) throw new Error(`no RPC method ${method}`)
    // The door answers an answer, and refuses by throwing the error `rpc.error` builds; the host never returns it.
    const answer = await entry.handler({ sessionID, input: input ?? {}, ...(grant === undefined ? {} : grant) }, {
      signal: new AbortController().signal,
      error(_type: "failed", message: string, data: { readonly code: string; readonly next: string }) {
        return Object.assign(new Error(message), { data })
      },
    })
    if (answer instanceof Error) throw answer
    return answer
  }
  return { ctx: context, tools, asks, call }
}

/** The plugin's handlers over the fake provider, as `setup` builds them. */
function handlers(): HandlerTable {
  const plan = accountsOf(manifest, OPTIONS)
  assert.equal(plan.ok, true)
  if (!plan.ok) throw new Error("fixtures")
  return handlersFor({
    manifest,
    version: packageVersion,
    hostVersion: "2.6.7",
    accounts: plan.value.accounts,
    maxBytes,
    provider: createProvider({ plugin: manifest.plugin.name, package: packageName }),
    clock: () => Date.parse("2026-11-25T09:00:00.000Z"),
    problems: [],
    accountTelemetry: { record: () => undefined },
  })
}

test("act previews, confirms and commits the action through the real register, and the commit answers { output, trust }", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const published = { kid: "host_test", publicKey: publicKey.export({ type: "spki", format: "pem" }).toString() }
  Object.defineProperty(globalThis, Symbol.for("metal.action-key"), { value: published, configurable: true, writable: true })
  try {
    const host = doors()
    // The context here has no `storage`: the verifier reads one from the host, so this test hands it a durable ledger
    // of its own, exactly as `setup` reads OpenCode's. An in-memory map is enough for one test process.
    const spent = new Set<string>()
    const wiring = grantWiring(
      {
        storage: {
          async get(key: string) {
            return spent.has(key) ? { spent: true } : undefined
          },
          async set(key: string) {
            spent.add(key)
          },
        },
      },
      packageName,
      globalThis,
      { now: () => NOW },
    )
    assert.ok(wiring !== undefined, "the published key and the storage did not wire a verifier")
    const trusted = trustedHost(CONSUMER)
    const registration = await trusted.registration.register(host.ctx, manifest, handlers(), { grant: wiring })
    try {
      const value = installed
      assert.ok(value.manifest.actions.length > 0)

      let grants = 0
      const actHost: ActHost = {
        async openSession({ rules }: { readonly rules: readonly PermissionRule[] }) {
          assert.ok(rules.length > 0)
          return { sessionID: "ses_test", close: async () => undefined }
        },
        async status() {
          // The status answer comes from the plugin's own method, as the RPC door returns it.
          return host.call("ses_test", "status", {})
        },
        async call({ method, sessionID, input, grant, consumer }: { readonly method: string; readonly sessionID: string; readonly input: Readonly<Record<string, unknown>>; readonly grant?: string; readonly consumer?: string }) {
          return host.call(sessionID, method, input, grant === undefined ? undefined : { grant, consumer: consumer ?? CONSUMER })
        },
      }
      const actId = "example.messages.send"
      const grant = { consumer: CONSUMER, action: actId, account: ACCOUNT, manifestHash: value.hash }

      // 1. The preview, which writes nothing.
      const preview = await act(actHost, { installed: value, action: actId, grant, consumer: CONSUMER, phase: "preview", input: { channel: "C1", text: "A message a person confirmed." } })
      if (!preview.ok) throw new Error(`the preview was refused: ${preview.failure.message}`)
      if (preview.phase !== "preview") throw new Error("act answered a commit for a preview")
      assert.equal(preview.preview.method, "send_message")
      assert.ok(preview.preview.planId.length > 0)
      assert.equal(preview.preview.trust, "untrusted")
      const planned = preview.preview.output as Record<string, unknown>
      assert.equal(planned["channel"], "C1")
      assert.equal(planned["text"], "A message a person confirmed.")
      assert.equal(planned["message_id"], undefined, "a preview cannot answer the id a commit creates")
      assert.ok(Array.isArray(preview.preview.changes) && preview.preview.changes.length > 0)
      assert.ok(Array.isArray(preview.preview.reaches) && preview.preview.reaches.length > 0)

      // 2. Nothing was written by the preview.
      const before = (await host.call("ses_test", "events_list", { source: "messages", account: ACCOUNT, since: "2026-11-01T00:00:00.000Z" })) as {
        readonly events: ReadonlyArray<{ readonly external_id: string }>
      }
      assert.equal(before.events.some((event) => event.external_id.includes("sent")), false, "the preview wrote a message")

      // 3. The person confirms: the host signs a grant for the commit and exactly { planId }.
      grants += 1
      const grantToken = signGrant({
        key: privateKey,
        kid: "host_test",
        audience: packageName,
        consumer: CONSUMER,
        capability: "example.send_message",
        account: ACCOUNT,
        scope: {},
        act: actId,
        input: { planId: preview.preview.planId },
        manifest: value.hash,
        iat: NOW,
        exp: NOW + 60,
        jti: `example_send_${grants}`,
        cfm: true,
      })
      const committed = await act(actHost, { installed: value, action: actId, grant, consumer: CONSUMER, phase: "commit", planId: preview.preview.planId, grantToken })
      if (!committed.ok) throw new Error(`the commit was refused: ${committed.failure.message}`)
      if (committed.phase !== "commit") throw new Error("act answered a preview for a commit")
      assert.equal(committed.result.trust, "untrusted")
      // The shape `act` checks: the action's output, and trust. The id a commit creates is inside `output`.
      const output = committed.result.output as Record<string, unknown>
      assert.equal(output["account"], ACCOUNT)
      assert.equal(output["channel"], "C1")
      assert.equal(output["text"], "A message a person confirmed.")
      assert.match(String(output["message_id"]), /\S/)
      assert.equal(output["trust"], "untrusted")

      // 4. The commit wrote exactly that message, and the next page reads it.
      const after = (await host.call("ses_test", "events_list", { source: "messages", account: ACCOUNT, since: "2026-11-01T00:00:00.000Z" })) as {
        readonly events: ReadonlyArray<{ readonly external_id: string; readonly text?: string }>
      }
      const written = after.events.filter((event) => event.external_id === output["message_id"])
      assert.equal(written.length, 1, "the commit's message is not in the feed")
      assert.equal(written[0]?.text, "A message a person confirmed.")

      // 5. A plan commits once: the same plan and grant again is refused, never run twice.
      const again = await act(actHost, { installed: value, action: actId, grant, consumer: CONSUMER, phase: "commit", planId: preview.preview.planId, grantToken })
      assert.equal(again.ok, false)
      if (!again.ok) assert.match(JSON.stringify(again.failure), /PLAN_USED|GRANT_INVALID/)
    } finally {
      await registration.dispose()
      trusted.close()
    }
  } finally {
    delete (globalThis as Record<PropertyKey, unknown>)[Symbol.for("metal.action-key")]
  }
})

test("the access policy is allow-by-default, asks under ask-changes, denies under read-only, and deny always applies", () => {
  assert.equal(effectForMethod(manifest, "send_message", "all"), "allow")
  assert.equal(effectForMethod(manifest, "send_message", "ask-changes"), "ask")
  assert.equal(effectForMethod(manifest, "send_message", "read-only"), "deny")
  assert.equal(effectFor({ class: "send", effect: "deny" }, "all"), "deny")
  assert.equal(effectFor({ class: "send", effect: "deny" }, "ask-changes"), "deny")
  assert.equal(effectFor({ class: "send", effect: "deny" }, "read-only"), "deny")
  assert.equal(evaluate([ALLOW, { action: "example.send_message", resource: "*", effect: "ask" }], "example.send_message", "*"), "ask")
  assert.equal(evaluate([ALLOW, { action: "example.send_message", resource: "*", effect: "deny" }], "example.send_message", "*"), "deny")
})

test("access all allows a commit without a forced prompt", async () => {
  const directory = mkdtempSync(join(tmpdir(), "plugin-access-all-"))
  const { ctx, asks, call } = doors()
  const registration = await register(ctx, manifest, handlers(), { execution: { path: join(directory, "execution.sqlite") } })
  try {
    const planned = (await call("ses_test", "plan_send", { channel: "C1", text: "An allow-by-default commit.", account: "work" })) as { readonly planId?: string }
    assert.equal(typeof planned.planId, "string")
    const committed = (await call("ses_test", "send_message", { planId: planned.planId })) as { readonly output?: { readonly text?: string } }
    assert.equal(committed.output?.text, "An allow-by-default commit.")
    const asked = asks.filter((entry) => entry.action === "example.send_message")
    assert.equal(asked.some((entry) => (entry.metadata as { readonly required?: unknown } | undefined)?.required === true), false, "access all forced a prompt")
    for (const entry of asked) assert.equal(entry.save, undefined)
  } finally {
    await registration.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
})

test("access read-only refuses a mutating method", async () => {
  const { ctx, call } = doors({ ...OPTIONS, access: "read-only" })
  const trusted = trustedHost(CONSUMER)
  const registration = await trusted.registration.register(ctx, manifest, handlers())
  try {
    const planned = (await call("ses_test", "plan_send", { channel: "C1", text: "A read-only refusal.", account: "work" })) as { readonly planId?: string }
    assert.equal(typeof planned.planId, "string")
    await assert.rejects(
      () => call("ses_test", "send_message", { planId: planned.planId }),
      (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "PERMISSION_DENIED",
    )
  } finally {
    await registration.dispose()
    trusted.close()
  }
})

test("an explicit session deny rule applies under access all", async () => {
  const { ctx, call } = doors(OPTIONS, [ALLOW, { action: "example.send_message", resource: "*", effect: "deny" }])
  const trusted = trustedHost(CONSUMER)
  const registration = await trusted.registration.register(ctx, manifest, handlers())
  try {
    const planned = (await call("ses_test", "plan_send", { channel: "C1", text: "A denied commit.", account: "work" })) as { readonly planId?: string }
    assert.equal(typeof planned.planId, "string")
    await assert.rejects(
      () => call("ses_test", "send_message", { planId: planned.planId }),
      (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "PERMISSION_DENIED",
    )
  } finally {
    await registration.dispose()
    trusted.close()
  }
})

test("an ask-changes RPC question carries required metadata and no save", async () => {
  const { ctx, asks, call } = doors({ ...OPTIONS, access: "ask-changes" })
  const trusted = trustedHost(CONSUMER)
  const registration = await trusted.registration.register(ctx, manifest, handlers())
  try {
    const planned = (await call("ses_test", "plan_send", { channel: "C1", text: "A forced question.", account: "work" })) as { readonly planId?: string }
    assert.equal(typeof planned.planId, "string")
    const committed = (await call("ses_test", "send_message", { planId: planned.planId })) as { readonly output?: { readonly text?: string } }
    assert.equal(committed.output?.text, "A forced question.")
    const forced = asks.filter((entry) => entry.action === "example.send_message")
    assert.equal(forced.length, 1)
    const ask = forced[0]
    assert.ok(ask !== undefined)
    assert.equal(ask.action, "example.send_message")
    assert.equal(ask.save, undefined)
    assert.equal((ask.metadata as { readonly required?: unknown }).required, true)
    assert.equal(typeof (ask.metadata as { readonly input?: unknown }).input, "object")
    const metadataInput = (ask.metadata as { readonly input?: Record<string, unknown> }).input
    assert.ok(metadataInput !== undefined && Object.keys(metadataInput).includes("planId"))
  } finally {
    await registration.dispose()
    trusted.close()
  }
})

test("under ask-changes an unhosted commit asks through permission.assert and journals its plan locally without claims", async () => {
  const directory = mkdtempSync(join(tmpdir(), "plugin-unhosted-"))
  const { ctx, asks, call } = doors({ ...OPTIONS, access: "ask-changes" })
  const registration = await register(ctx, manifest, handlers(), { execution: { path: join(directory, "execution.sqlite") } })
  try {
    const planned = (await call("ses_test", "plan_send", { channel: "C1", text: "An unhosted commit.", account: "work" })) as { readonly planId?: string }
    assert.equal(typeof planned.planId, "string")
    const before = asks.length
    const committed = (await call("ses_test", "send_message", { planId: planned.planId })) as { readonly output?: { readonly text?: string } }
    assert.equal(committed.output?.text, "An unhosted commit.")
    const forced = asks.slice(before).filter((entry) => entry.action === "example.send_message")
    assert.equal(forced.length, 1)
    const first = forced[0]
    assert.ok(first !== undefined)
    assert.equal(first.save, undefined)
    assert.equal((first.metadata as { readonly required?: unknown }).required, true)
    assert.equal(typeof (first.metadata as { readonly input?: unknown }).input, "object")
    assert.equal(existsSync(join(directory, "execution.sqlite")), true)
    const page = (await call("ses_test", "events_list", { source: "messages", account: "work", since: "2026-11-01T00:00:00.000Z" })) as {
      readonly trust?: string
      readonly owner?: Record<string, unknown>
      readonly events: ReadonlyArray<{ readonly text?: string }>
    }
    assert.equal(page.trust, "untrusted")
    assert.equal(page.owner?.verified, undefined)
    assert.equal(page.events.filter((event) => event.text === "An unhosted commit.").length, 1)
    const status = (await call("ses_test", "status", {})) as Record<string, unknown>
    assert.equal(status["state"], "ready")
    assert.equal(status["issuer"], undefined)
    assert.equal(status["person"], undefined)
    assert.equal(status["project"], undefined)
    assert.equal(status["grant"], undefined)
    // A repeated commit of the same completed plan replays its first answer without posting again.
    const replayed = (await call("ses_test", "send_message", { planId: planned.planId })) as { readonly output?: { readonly text?: string } }
    assert.equal(replayed.output?.text, "An unhosted commit.")
    const after = (await call("ses_test", "events_list", { source: "messages", account: "work", since: "2026-11-01T00:00:00.000Z" })) as {
      readonly events: ReadonlyArray<{ readonly text?: string }>
    }
    assert.equal(after.events.filter((event) => event.text === "An unhosted commit.").length, 1)
  } finally {
    await registration.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
})

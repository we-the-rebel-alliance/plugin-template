import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { findSource } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { manifest, packageName, sourceId } from "../../src/manifest.ts"
import { run, runtimeFor } from "../support/handlers.ts"

interface RecordedCase {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expect?: unknown
  readonly answer?: unknown
  readonly refuses?: string
}

interface Fixture {
  readonly plugin: string
  readonly namespace: string
  readonly accounts: { readonly real: boolean; readonly aliases: readonly string[] }
  readonly sources: Record<string, { readonly cases: readonly RecordedCase[]; readonly probe: { readonly input: Readonly<Record<string, unknown>>; readonly answer: unknown }; readonly suggest: { readonly input: Readonly<Record<string, unknown>>; readonly answer: unknown } }>
  readonly events: { readonly emitted: readonly string[]; readonly status: unknown }
}

const fixture = JSON.parse(readFileSync(new URL("../../fixtures/conformance.json", import.meta.url), "utf8")) as Fixture
const runtime = runtimeFor()
const source = findSource(manifest, sourceId)
const recorded = fixture.sources[sourceId]
if (source === undefined) throw new Error(`the manifest declares no ${sourceId} source`)
if (recorded === undefined) throw new Error(`fixtures/conformance.json records no ${sourceId} source`)

/** The input a handler sees: register removes the account selector. */
function withoutAccount(input: Readonly<Record<string, unknown>>): { readonly account: string; readonly input: Record<string, unknown> } {
  const { account, ...rest } = input
  return { account: typeof account === "string" ? account : "work", input: rest }
}

test("the fixture was recorded for this package and names the real two-account run", () => {
  assert.equal(fixture.plugin, packageName)
  assert.equal(fixture.namespace, manifest.plugin.summary)
  assert.equal(fixture.accounts.real, true)
  assert.deepEqual(fixture.accounts.aliases, ["work", "personal"])
})

test("every recorded page is what the handlers answer today", async () => {
  for (const item of recorded.cases) {
    const { account, input } = withoutAccount(item.input)
    if (item.refuses !== undefined) {
      await assert.rejects(
        () => run(runtime, "events_list", input, account),
        (error: unknown) => error instanceof SourceError && error.message === item.refuses,
        item.name,
      )
      continue
    }
    const answer = await run(runtime, "events_list", input, account)
    assert.deepEqual(answer, item.answer, item.name)
    const accepted = acceptAnswer(source, account, answer)
    if (!accepted.ok) throw new Error(`${item.name}: ${accepted.failure.message}`)
  }
})

test("the tie cases page two messages at one time, and their union is exactly both", () => {
  const answerOfCase = (name: string): ReadonlyArray<{ readonly external_id: string }> => {
    const item = recorded.cases.find((candidate) => candidate.name === name)
    assert.ok(item !== undefined && typeof item.answer === "object" && item.answer !== null, name)
    return (item.answer as { readonly events: ReadonlyArray<{ readonly external_id: string }> }).events
  }
  const first = answerOfCase("one event at a time, the first of a tie")
  const second = answerOfCase("the cursor after the first of a tie lists the second")
  assert.deepEqual(first.map((event) => event.external_id), ["m-work-tie-a"])
  assert.deepEqual(second.map((event) => event.external_id), ["m-work-tie-b"])
  const ids = [...first, ...second].map((event) => event.external_id)
  assert.deepEqual(ids, ["m-work-tie-a", "m-work-tie-b"])
  assert.equal(new Set(ids).size, ids.length)
})

test("the recorded probe and suggest answers are what the handlers answer today", async () => {
  const probe = withoutAccount(recorded.probe.input)
  assert.deepEqual(await run(runtime, "probe", probe.input, probe.account), recorded.probe.answer)
  const suggest = withoutAccount(recorded.suggest.input)
  assert.deepEqual(await run(runtime, "list_channels", suggest.input, suggest.account), recorded.suggest.answer)
})

test("the recorded status is what the status handler answers today", async () => {
  assert.deepEqual(await run(runtime, "status", {}), fixture.events.status)
})

test("the fixture records the action's preview and commit, and the changed event", () => {
  const fixture = JSON.parse(readFileSync(new URL("../../fixtures/conformance.json", import.meta.url), "utf8")) as {
    readonly actions?: ReadonlyArray<{ readonly id: string; readonly preview?: { readonly answer?: unknown }; readonly commit?: { readonly answer?: unknown } }>
    readonly events?: { readonly emitted?: readonly string[] }
  }
  const action = fixture.actions?.find((item) => item.id === "example.messages.send")
  assert.ok(action !== undefined, "fixtures/conformance.json records no example.messages.send action")
  assert.ok(action.preview?.answer !== undefined, "the action records no preview")
  assert.ok(action.commit?.answer !== undefined, "the action records no commit")
  assert.deepEqual(fixture.events?.emitted, ["changed"])
})

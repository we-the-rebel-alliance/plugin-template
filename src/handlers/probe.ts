/** `probe`: whose an account is. It reads the account, never any content. */
import { PROBE_SCHEMA, parseProbeInput } from "@we-the-rebel-alliance/plugin-contract/events"
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { refuseInput, refuseSource } from "./shared.ts"
import { SOURCE } from "../provider/client.ts"
import type { HandlerRuntime } from "./index.ts"

/** `probe`: the owner and the provider sign-in's scopes for one account. */
export function probeHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description: "Use to identify one Example account: read its signed-in owner and scopes without reading messages. Pass account when several aliases exist; an unknown alias is refused with ACCOUNT_UNKNOWN.",
    input: {
      type: "object",
      properties: { source: { type: "string", description: "The source to probe; only messages." } },
      additionalProperties: false,
    },
    output: PROBE_SCHEMA,
    async run(input, call) {
      const parsed = parseProbeInput(input)
      if (!parsed.ok) refuseInput(parsed.problems)
      if (parsed.value.source !== undefined && parsed.value.source !== SOURCE) refuseSource(runtime.manifest.plugin.name, parsed.value.source)
      return runtime.provider.probe(call.account)
    },
  }
}

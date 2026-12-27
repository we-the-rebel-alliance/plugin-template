/**
 * A synthetic trusted host for the action and entry tests: a durable execution journal, a host execution provider
 * that authorizes the plugin's one action, and an invocation authenticator for the RPC door. These stand in for the
 * loader pieces stock OpenCode does not supply, so protected calls fail closed unless a host installs them.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHostExecution, openExecutionJournal, type HostExecutionGrant } from "@we-the-rebel-alliance/plugin-contract/execution"
import { createHostRegistration, type HostRegistration } from "@we-the-rebel-alliance/plugin-contract/register"

export interface TrustedHost {
  readonly registration: HostRegistration
  close(): void
}

/** Build a trusted host registration for one test, and close its journal directory afterwards. */
export function trustedHost(consumer: string): TrustedHost {
  const directory = mkdtempSync(join(tmpdir(), "trusted-host-"))
  const journal = openExecutionJournal({ path: join(directory, "execution.sqlite") })
  const expiresAt = Date.now() + 86_400_000
  const principal = { actor: { kind: "agent" as const, id: "agt_test" } }
  const execution = createHostExecution({
    journal,
    authorize(request): HostExecutionGrant {
      return {
        operationId: "op_example_send_1",
        package: request.package,
        principal,
        credential: "credential:test",
        policyVersion: "policy:test:1",
        authority: { policy: "test" },
        authorityExpiresAt: expiresAt,
        targets: { target: "example.messages.send" },
      }
    },
  })
  const registration = createHostRegistration({
    execution,
    authenticateInvocation(request) {
      return {
        sessionID: request.claimedSessionID,
        agent: "build",
        consumer: request.claimedConsumer ?? consumer,
      }
    },
  })
  return {
    registration,
    close() {
      journal.close()
      rmSync(directory, { recursive: true, force: true })
    },
  }
}

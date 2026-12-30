# Access

`access` is the plugin's ceiling. It has three levels, and the default is `all`.

| Level | Runs a read | Runs a write |
|---|---|---|
| `all` | yes | yes |
| `ask-changes` | yes | asks the person first |
| `read-only` | yes | no |

Under `all`, the default, every method that is not denied evaluates to `allow` and runs without a forced prompt. Under
`ask-changes`, mutating methods force a fresh ask with `metadata.required: true` and no `save`; under `read-only`,
mutating methods are denied. Every read runs at all three levels. A manifest `effect: "deny"` turns a method off at every
level, and explicit OpenCode `ask` and `deny` rules always apply. Example has one write, `send_message`, and its action
declares `effects: ["notify"]`. OpenCode 2.6.7 is the supported target; an untested release starts and reports untested status, and `allowUntestedHost` is ignored.

## How the write asks

A write is a planning read and a commit. `plan_send` previews `output`, `reaches`, `changes`, `cost` and `trust`.
`send_message` receives that stored plan as `call.plan` and writes only what the preview showed. Under `ask-changes` the
person confirms the plan with a fresh ask; under `all` the commit runs without a forced prompt unless an OpenCode rule
asks; under `read-only` the call is refused.

## Permissions

The plugin declares no OpenCode scope of its own. The vendor's MCP OAuth scopes are the provider's, and `probe` reports
the scopes the sign-in holds, so a person can tell a read-only sign-in from a wider one.

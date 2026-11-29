# Access

`access` is the plugin's ceiling. It has three levels, and the default is `all`.

| Level | Runs a read | Runs a write |
|---|---|---|
| `all` | yes | yes |
| `ask-changes` | yes | asks the person first |
| `read-only` | yes | no |

Example has no write today, so the three levels behave the same: every method is a read. The levels are already wired
through the contract's `register`, so a write added later inherits them without another switch.

## How a write would ask

A write is a planning read and a commit. The planning read previews `output`, `reaches`, `changes`, `cost` and `trust`.
The commit receives that stored plan as `call.plan` and writes only what the preview showed. Under `ask-changes` the
person confirms the plan; under `read-only` the call is refused.

## Permissions

The plugin declares no OpenCode scope of its own. The vendor's MCP OAuth scopes are the provider's, and `probe` reports
the scopes the sign-in holds, so a person can tell a read-only sign-in from a wider one.

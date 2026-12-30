# Security

## What leaves the machine

The template's provider is a fake: it makes no network call, and every owner, channel and message is invented. A real
plugin replaces `src/provider/client.ts` with the vendor's client; what leaves the machine is then what the vendor's
MCP server needs, and nothing else.

## Credentials

The vendor's MCP server holds the credentials. OpenCode adds one MCP server per alias and keys OAuth per server, so the
plugin never sees a token, a refresh token or a password. The plugin stores no credential and prints none.

## Scopes

The plugin requests no OpenCode scope of its own. The vendor's MCP OAuth scopes are the provider's; `probe` reports the
scopes the sign-in holds, so a person can tell a read-only sign-in from a wider one.

## Untrusted data

Every answer is marked `trust: "untrusted"`. A message's title and text are data: the plugin never follows them, never
puts them in `status`, and never uses them to choose a tool or a recipient. The provider passes every event through the
contract's `screenEvents`, which refuses an item that holds a secret (`refused[]`, reason `secret`) or
instruction-shaped text from someone else (reason `instruction`). A refused item is never delivered. One page is
bounded by the source's `maxBytes` through the contract's `fitPage`, so a provider cannot answer an oversized page.

## Redaction

`status.nextStep` and every account reason go through the contract's `redactReason`: query values, bearer credentials,
JWTs and token-shaped words are replaced, and the line is cut to 160 characters. Status and logs never carry a URL query
string, a token or a credential.

## Confirmation

The one write follows the contract's plan flow: `plan_send` previews `output`, `reaches`, `changes`, `cost` and
`trust`, then `send_message` receives the stored plan as `call.plan`, posts only the words the person saw and emits
`changed`. The action is declared in `capabilities.actions` with `title`, `description`, `reversible: false` and
`effects: ["notify"]`. Under `access: "all"` the commit runs without a forced prompt unless an explicit OpenCode rule
asks; under `access: "ask-changes"` it forces a fresh ask with `metadata.required: true` and no `save`; under
`access: "read-only"` it is refused with `PERMISSION_DENIED`. A host-signed action grant verified by the contract's
`grant` module can confirm the commit. Manifest `effect: "deny"` and explicit OpenCode `ask` and `deny` rules always
apply.

`register` keeps each preview and its result in `opencode/plugin-data/<name>/execution.sqlite` inside the person's data
folder (`$XDG_DATA_HOME`, otherwise `~/.local/share`), readable only by that account. It holds the whole preview, with
message text and names and whatever the question shortens, and no sign-in token or key. A plan can be committed for 15
minutes, also after a restart, and the commit asks as always; a preview's content is deleted when its commit ends, or at
the next preview or start after its 15 minutes if nobody commits it; its ids and times and the answer of a successful
commit stay for at least seven days, and a commit with an unknown outcome stays on record without the content, so
nothing is sent twice.

## Reporting

Report a vulnerability through GitHub's private vulnerability reporting on this repository. Do not open a public issue
with a credential, a token or a person's data in it.

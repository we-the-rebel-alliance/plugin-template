---
name: example
description: >-
  Use when asked to read, probe, list channels, check status or send a message through the fake Example plugin on
  OpenCode 2.6.7; untested releases report untested status. Reads stay in confirmed channels; preview before send; nothing leaves the machine.
---

# Example

Use this skill for the fake Example plugin: read the messages its fake provider holds, inspect an account, list the
channels a person may confirm, or preview and send one message. The provider is fake: every owner, channel and message
is invented, the send stays in memory for the life of the process, and no network call leaves the machine. The plugin
targets OpenCode 2.6.7; `tested` stays empty until stock binary proof, so another release starts and reports untested
status, and `allowUntestedHost` is reserved and ignored. Do not claim a live vendor connection or a tested host.

## Pick an account

The plugin serves `default` when no accounts option is configured, and any aliases the options name; the fixture uses
`work` and `personal`. With several aliases, pass `account` on every call that takes one. Without an account the call is
refused with `ACCOUNT_REQUIRED`. An alias the plugin does not serve is `ACCOUNT_UNKNOWN`; the next step lists the
aliases it does.

## Read

- `tools.example.status` reports the plugin's version, OpenCode host, accounts and any next step. It needs no account,
  reads no messages and keeps no credential.
- `tools.example.probe` identifies one account and its scopes. It reads no messages.
- `tools.example.list_channels` lists the channels a person may confirm for the source, and the channels a message can
  be sent to.
- `tools.example.events_list` reads the `example.messages` events source (`source: "messages"`) and lists messages
  oldest first for one account, within the channels the person confirmed. Pass the `cursor` a page returned to read
  what follows it; a cursor from another account or scope is `CURSOR_INVALID`.

## Send one message

The `example.messages.send` action is a preview and then a commit, and the commit takes only the `planId` the
preview answered.

1. `tools.example.plan_send` previews the message: who it reaches, the exact words and the cost, with nothing posted.
   Pass the channel id `tools.example.list_channels` answered and the text.
2. Show the preview to the person.
3. `tools.example.send_message` commits it with `{ planId }`, posts exactly the planned words and emits `changed`, so
   every app re-reads the feed. The answer names the message id the provider created.

Never commit a plan the person did not see, and never pass different words to the commit: it writes only what the
preview showed.

## Access

`all` is the default: every method that is not denied evaluates to `allow` and runs without a forced prompt unless an
explicit OpenCode rule asks or denies. `ask-changes` forces a fresh ask before the write, with `metadata.required: true`
and no save. `read-only` denies the write with `PERMISSION_DENIED` and still runs every read. Manifest `effect: "deny"`
and explicit OpenCode ask and deny rules always apply.

## Errors

- `ACCOUNT_REQUIRED`: pass `account` with one of the aliases.
- `ACCOUNT_UNKNOWN`: use an alias the plugin serves.
- `CURSOR_INVALID`: read again without the cursor; do not reuse another account's cursor.
- `INPUT_INVALID`: the channel is not one this account has, or the text is empty or too long.
- `PLAN_INVALID`: plan the message again, then commit the new `planId`.
- `PLAN_USED`: that plan was already committed; plan the message again.
- `NEEDS_SIGN_IN`: sign in to the MCP server `example` or `example-<alias>` through OpenCode.
- `SOURCE_UNKNOWN`: this plugin has one source, `messages`; omit `source`.

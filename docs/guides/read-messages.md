# Read messages

The `messages` source is an events feed. Reading it is three habits: name the account, keep the cursor, and never reuse
another account's cursor.

## Name the account

Every read that takes an account accepts `account: "<alias>"`. A plugin with one alias serves `default` when the call
names none. With two aliases a call without one is refused with `ACCOUNT_REQUIRED`, whose next step lists the aliases
the plugin serves. An alias the plugin does not serve is `ACCOUNT_UNKNOWN`.

## Confirm the channels

The source's scope is `channels`. `list_channels` answers the channels a person may confirm for one account, each an
`id` and a `label`. Confirm one or more, then read: an event outside the confirmed channels is never delivered.

## Page with the cursor

`events_list` answers `events` oldest first, `cursor`, `more` and `failed`:

| Field | Means |
|---|---|
| `events` | the page's events, oldest first, each with an `id`, `occurred_at` and its content |
| `cursor` | where the next page starts; opaque to the caller |
| `more` | another page is ready now, not that the source is done |
| `failed` | events the contract refused; their reasons stay with them |

A cursor is bound to the plugin, source, account and scope. One issued for `work` and passed with `personal` is
`CURSOR_INVALID`, never a silent restart at the oldest event. The provider, not the plugin, decides how long a cursor
lives; a cursor the provider no longer keeps is `CURSOR_EXPIRED`, and the next read starts without it.

## Read on a timer

In an automation, save the cursor in the automation's state after the page is applied:

```ts
const page = await tools.example.events_list({ source: "messages", account: "work", cursor: state.cursor })
state.cursor = page.cursor
```

If `failed` is not empty, keep the old cursor: a failed event holds the read back. A page is bounded by the call's
`limit` and by the source's `maxBytes` (64 KB), so a large answer is cut rather than delivered whole.

## What the page holds

Every answer is `trust: "untrusted"`. An event's title and text are data: the plugin never follows them, never puts them
in `status`, and never uses them to choose a tool or a recipient. The provider screens every event for secrets and for
instruction-shaped text from someone else, and refuses it into `failed` rather than delivering it.

# Configuration

The options and their defaults, generated from `capabilities.options`.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do. |
| `accounts` | object | none | One profile per account alias. |
| `allowUntestedHost` | boolean | `false` | Accepted and has no effect. The plugin starts on other OpenCode versions, and status reports them as untested. |
<!-- /generated:configuration -->

## Configure two accounts

```json
{
  "access": "ask-changes",
  "accounts": {
    "work": { "region": "eu" },
    "personal": { "region": "us" }
  },
  "allowUntestedHost": false
}
```

- `access` is the ceiling. `all` runs every method without a forced prompt, `ask-changes` forces a fresh ask before a non-read and `read-only` refuses one. Manifest `effect: "deny"` and explicit OpenCode ask and deny rules always apply.
- `accounts` is one profile per alias. A profile's `region` is a placeholder the fake provider ignores; a real plugin
  declares the fields its vendor needs.
- `allowUntestedHost` is accepted and has no effect. The plugin starts on other OpenCode versions, and `status` reports
  them as untested.

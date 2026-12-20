# Connection screen and icons

A host can show the provider name, icon and sign-in instructions before it loads any plugin code.
The plugin supplies plain text and images. The host chooses its own name, colours and controls.
The provider still handles sign-in.

## Read the installed package

Use the following Node example in a host that has installed the plugin. These exports travel together in the
release tarball. Reading them does not import `./server`.

```js
import { readFileSync } from "node:fs"
import pkg from "@we-the-rebel-alliance/plugin-template/package.json" with { type: "json" }
import raw from "@we-the-rebel-alliance/plugin-template/presentation.v1.json" with { type: "json" }

const icon = new URL(import.meta.resolve("@we-the-rebel-alliance/plugin-template/icon-128.png"))
const providerIcon = `data:image/png;base64,${readFileSync(icon).toString("base64")}`
```

Match `raw.provider.id` and `raw.provider.label` to `pkg.capabilities.plugin.name` and `title`.
Each `artwork` entry refers to an index in `pkg.capabilities.plugin.icons`. Choose the correct background
and resolution. `./icon.svg` scales for lists, while `./icon-128.png` and `./icon-256.png` work for sign-in pages.
Use the SVG as an image. Keep SVG markup out of the page source.

## Preview a connection

The optional preview needs a trusted local build of `plugin-contract` with the `./presentation` export.
The pinned release in this repository predates that export. The preview loads the file you choose and does
not fetch a branch or change any dependency. Run from this checkout with Node 24.2 or newer.

```sh
kit=../plugin-contract/dist/presentation.js
mkdir -p release
node scripts/preview-connection.ts "$kit" account > release/neutral.html
node scripts/preview-connection.ts "$kit" account "My workspace" > release/branded.html
node scripts/preview-connection.ts "$kit" passive > release/passive.html
```

Open the HTML files locally. The first two show the same account prompt with different host branding.
The third shows a status-only plugin with no sign-in. These are static previews. They never contact a provider.

In a host with a compatible kit, validate both files together before rendering.

```js
import { checkManifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { connectionPage, parsePresentation } from "@we-the-rebel-alliance/plugin-contract/presentation"

const checked = checkManifest(pkg.capabilities)
if (!checked.ok) throw new Error("Invalid plugin manifest")
const presentation = parsePresentation(raw, checked.value)
const html = connectionPage({
  presentation,
  providerIcon,
  stage: checked.value.accounts ? "review" : "ready",
  brand: { name: "My workspace", accent: "#3454bc" },
})
```

Omit `brand` for the neutral view. Use trusted host settings for branding. If validation fails, show a generic
plugin label and leave sign-in unavailable. For older packages without this file, keep the existing host flow.

## Adapt the plugin

- **With accounts**, keep `connection.accountLabel` and `connection.instructions` short. Explain which account to
  choose. Add `setup` only when a person must first register the provider. A `scopeDescriptions` entry explains
  a scope the provider actually uses, such as `messages.read`. The host gets requested scopes from the active flow and granted scopes from
  `probe`. A description grants nothing.
- **Without accounts**, omit both `capabilities.accounts` and `connection`. Remove account options and calls
  that depend on an alias. See `connectionExample("passive")` in `scripts/preview-connection.ts` for a complete
  manifest with only `status`.
- **Artwork** must have a documented source and permission to redistribute. Replace the sample icons and update
  the SVG label. Reserve `purpose: "provider"` for approved provider artwork. Use `purpose: "plugin"` for a
  plugin's own icon. Set `background` to `light`, `dark` or `either` and give each square PNG its pixel size.
- **Sign-in state** belongs to the host. For this plugin start OAuth for the selected MCP alias and check that
  alias's owner with `probe` before showing a connected state. Keep credentials, callback URLs and grants out
  of the presentation. A successful sign-in leaves [write confirmation](../reference/access.md) in place.

Update the example assertions in `test/unit/presentation.test.ts` when changing provider copy or artwork conventions.
Run `npm run check` to verify the metadata and the packed exports together.

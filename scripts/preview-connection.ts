// Render with an explicitly chosen, trusted build of the presentation kit. No account is contacted.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { checkManifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import pkg from "../package.json" with { type: "json" }
import raw from "../presentation.v1.json" with { type: "json" }

export function connectionExample(mode: "account" | "passive") {
  const { capabilities } = pkg
  if (mode === "account") return { capabilities, raw, stage: "review" as const }

  // A separate status-only plugin. Its manifest, methods and presentation all omit sign-in.
  const { version, plugin, methods, options } = capabilities
  const { schemaVersion, provider, artwork } = raw
  return {
    capabilities: {
      version,
      plugin: { ...plugin, summary: "Reports local status without an account." },
      options: { ...options, properties: { access: options.properties.access } },
      methods: { status: methods.status },
      sources: [],
      actions: [],
      events: {},
    },
    raw: { schemaVersion, provider, artwork },
    stage: "ready" as const,
  }
}

if (import.meta.main) {
  const [kit, mode = "account", name] = process.argv.slice(2)
  if (!kit || (mode !== "account" && mode !== "passive")) {
    throw new Error("Usage: node scripts/preview-connection.ts <local presentation.js> [account|passive] [host name]")
  }
  const { parsePresentation, connectionPage } = await import(pathToFileURL(resolve(kit)).href)
  const example = connectionExample(mode)
  const checked = checkManifest(example.capabilities)
  if (!checked.ok) throw new Error(checked.problems.join("\n"))
  const presentation = parsePresentation(example.raw, checked.value)
  const bytes = readFileSync(new URL(import.meta.resolve(`${pkg.name}/icon-128.png`)))
  const providerIcon = `data:image/png;base64,${bytes.toString("base64")}`
  const brand = name ? { name, accent: "#3454bc" } : undefined
  process.stdout.write(connectionPage({ presentation, stage: example.stage, providerIcon, brand }))
}

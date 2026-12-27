export interface ColdCopyOptions {
  readonly report?: string
  readonly lock?: string
  readonly assets?: string
}

export function envPath(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined

export function resolveStagedInputs(
  lock: string | undefined,
  assets: string | undefined,
  label: string,
): { readonly lock: string | undefined; readonly assets: string | undefined }

export function parseArgs(
  argv: readonly string[],
  env?: Readonly<Record<string, string | undefined>>,
): ColdCopyOptions

export const CONTRACT_PACKAGE: string
export const CONTRACT_REPOSITORY: string

export interface StagedDependencyAsset {
  readonly name: string
  readonly bytes: number
  readonly sha256: string
}

export interface StagedDependencyLock {
  readonly schema: "staged-dependency.v1"
  readonly repository: string
  readonly tag: string
  readonly version: string
  readonly commit: string
  readonly release_manifest_sha256: string
  readonly assets: readonly StagedDependencyAsset[]
}

export interface SigningException {
  readonly id: string
  readonly owner: string
  readonly reason: string
  readonly expires: string
}

export interface ValidateReleaseOptions {
  readonly lock?: StagedDependencyLock
  readonly inventory?: unknown
  readonly asOf?: string
}

export interface VerifiedStagedContract {
  readonly lock: StagedDependencyLock
  readonly release: Readonly<Record<string, unknown>>
  readonly packageName: string
  readonly packageVersion: string
  readonly tarball: string
  readonly tarballPath: string
  readonly assetsDir: string
}

export interface InstalledStagedContract extends VerifiedStagedContract {
  readonly directory: string
}

export function validateStagedDependency(document: unknown): StagedDependencyLock
export function validateInventory(document: unknown): Readonly<Record<string, unknown>>
export function validateSigningException(exception: unknown, asOf?: string): SigningException
export function validateRelease(document: unknown, options?: ValidateReleaseOptions): Readonly<Record<string, unknown>>
export function verifyStagedContract(input: { readonly lockPath: string; readonly assetsDir: string; readonly asOf?: string }): VerifiedStagedContract
export function installStagedContract(input: { readonly lockPath: string; readonly assetsDir: string; readonly nodeModules: string; readonly asOf?: string }): InstalledStagedContract

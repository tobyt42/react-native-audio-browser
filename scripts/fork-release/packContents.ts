/**
 * What the published tarball must hold beyond its manifest. The publish packs
 * with lifecycle scripts off, because `prepack` runs `yarn build:lib` and Yarn
 * cannot run a script once the fork identity renames the package. The
 * workflow builds `lib/` first instead, and this catches a pack without it.
 */

type EntryPoints = { main?: string; module?: string; types?: string }

/** `bob build` writes this marker so `lib/typescript` reads as CommonJS. */
const TYPES_MARKER = 'lib/typescript/package.json'

/** Each entry point of `manifest`, and the types marker, that `paths` (the
 * tarball's entries, under `package/`) lacks. */
export function missingPackedFiles(
  manifest: EntryPoints,
  paths: readonly string[]
): string[] {
  const packed = new Set(paths.map((path) => path.replace(/^package\//, '')))
  const required = [manifest.main, manifest.module, manifest.types]
    .filter((entry): entry is string => entry !== undefined)
    .map((entry) => entry.replace(/^\.\//, ''))
  return [...required, TYPES_MARKER].filter((file) => !packed.has(file))
}

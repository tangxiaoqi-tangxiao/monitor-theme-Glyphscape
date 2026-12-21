// Build and pack artifacts all go under the project's `output/` directory:
//   output/dist/                  built theme files
//   output/theme/theme.zip        installable Komari theme package
//   output/theme/theme.zip.sha256 checksum for theme.zip
import { resolve } from "node:path"

export const root = resolve(import.meta.dirname, "..")
export const outputDir = resolve(root, "output")
export const distDir = resolve(outputDir, "dist")
export const themeDir = resolve(outputDir, "theme")

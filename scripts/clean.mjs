// Removes the previous build output before `vite build`. Kept explicit so a
// local build after changing code never packs stale hashed chunks from an
// earlier bundle into theme.zip.
//
// Walks the tree with unlinkSync/rmdirSync rather than fs.rmSync: some Node
// builds on Windows return from rmSync(recursive) without removing anything,
// which left old hashed assets in dist and therefore in the archive.
import { existsSync, lstatSync, readdirSync, rmdirSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { distDir } from "./output.mjs"

function remove(path) {
  if (!existsSync(path)) return
  if (!lstatSync(path).isDirectory()) {
    unlinkSync(path)
    return
  }
  for (const name of readdirSync(path)) remove(join(path, name))
  rmdirSync(path)
}

remove(distDir)

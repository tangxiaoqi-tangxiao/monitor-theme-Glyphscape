// Packs the built theme into `theme.zip`, the file a Komari administrator
// uploads or the theme market publishes as a release asset. At the ZIP root it
// carries komari-theme.json, the built dist/ tree and the preview image -- the
// layout Komari expects when it unpacks a theme under data/theme/<short>/.
//
// The ZIP writer is built on Node's zlib so no external zip tool is needed on
// CI or Windows; entries are sorted and carry a fixed timestamp, so packing the
// same build twice yields the same bytes and SHA-256.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { crc32, deflateRawSync } from "node:zlib"
import { root, distDir, themeDir } from "./output.mjs"

const MiB = 1024 * 1024
const zipName = "theme.zip"
const checksumName = `${zipName}.sha256`
// Same generous limits the old hub applied; a theme archive is a few MiB.
const LIMIT = { archive: 32 * MiB, unpacked: 64 * MiB, file: 8 * MiB, entries: 2000 }

const fail = (why) => {
  console.error(`✗ ${why}`)
  process.exit(1)
}

// ---- manifest validation ---------------------------------------------------

const manifestPath = join(root, "komari-theme.json")
if (!existsSync(manifestPath)) fail("缺少 komari-theme.json")
const theme = JSON.parse(readFileSync(manifestPath, "utf8"))

const localized = (value) =>
  typeof value === "string"
    ? value.trim() !== ""
    : !!value && typeof value === "object" && Object.values(value).some((v) => typeof v === "string" && v.trim() !== "")

if (!localized(theme.name)) fail("komari-theme.json: name 不能为空")
if (typeof theme.short !== "string" || !/^[A-Za-z0-9_-]+$/.test(theme.short) || theme.short.toLowerCase() === "default") {
  fail("komari-theme.json: short 只能包含字母、数字、下划线和连字符，且不能为空或 default")
}
if (typeof theme.version !== "string" || !theme.version) fail("komari-theme.json: version 要是非空字符串")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
if (pkg.version !== theme.version) fail(`版本不一致：package.json ${pkg.version}，komari-theme.json ${theme.version}`)

if (theme.configuration !== undefined) {
  const cfg = theme.configuration
  const type = cfg && typeof cfg.type === "string" && cfg.type ? cfg.type : "managed"
  if (type !== "managed") fail(`komari-theme.json: 本主题只使用 managed 配置，收到 ${type}`)
  if (!Array.isArray(cfg.data)) fail("komari-theme.json: configuration.data 要是数组")
  const keys = new Set()
  for (const item of cfg.data) {
    if (!item || typeof item !== "object") fail("komari-theme.json: configuration.data 项要是对象")
    if (item.type === "title") {
      if (!localized(item.name)) fail("komari-theme.json: title 项缺少 name")
      continue
    }
    const at = `komari-theme.json: 设置 ${item.key ?? "(无 key)"}`
    if (typeof item.key !== "string" || !item.key) fail(`${at} 缺少 key`)
    if (keys.has(item.key)) fail(`${at} 的 key 重复`)
    keys.add(item.key)
    if (!localized(item.name)) fail(`${at} 缺少 name`)
    const ok =
      item.type === "switch" ? typeof item.default === "boolean"
      : item.type === "number" ? typeof item.default === "number" && Number.isFinite(item.default)
      : item.type === "select"
        ? typeof item.default === "string" &&
          String(item.options ?? "").split(",").map((s) => s.trim()).filter(Boolean).includes(item.default)
      : ["string", "text", "richtext", "textbox", "nodes", "pingtasks"].includes(item.type)
        ? typeof item.default === "string"
      : false
    if (!ok) fail(`${at} 的 type 与 default 不匹配（type=${item.type}）`)
  }
}

// Komari replaces these exact strings when it serves dist/index.html.
const indexHtmlPath = join(distDir, "index.html")
if (!existsSync(indexHtmlPath)) fail("没有构建产物 dist/index.html，先运行 npm run build")
const indexHtml = readFileSync(indexHtmlPath, "utf8")
if (!indexHtml.includes("<title>Komari Monitor</title>")) fail("dist/index.html 缺少 <title>Komari Monitor</title>")
if (!indexHtml.includes('name="description" content="A simple server monitor tool."')) {
  fail('dist/index.html 缺少 <meta name="description" content="A simple server monitor tool." />')
}

// ---- entries ---------------------------------------------------------------

function walk(dir) {
  const out = []
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (entry.isFile()) out.push(full)
    else fail(`${relative(root, full)} 不是普通文件`)
  }
  return out
}

const entriesMap = new Map()
const addFile = (zipPath, absolute) => entriesMap.set(zipPath, readFileSync(absolute))
addFile("komari-theme.json", manifestPath)
for (const file of walk(distDir)) {
  const rel = relative(distDir, file).split(sep).join("/")
  // Defensive: never include an archive or checksum if one was placed here.
  if (rel === zipName || rel === checksumName) continue
  entriesMap.set(`dist/${rel}`, readFileSync(file))
}
const previewRel = typeof theme.preview === "string" && theme.preview ? theme.preview : "preview.png"
const previewPath = join(root, previewRel)
if (existsSync(previewPath)) addFile(previewRel, previewPath)
else console.warn(`警告：缺少 ${previewRel}，Komari 主题列表将没有预览图`)
for (const name of ["LICENSE", "README.md", "THIRD_PARTY_NOTICES.md"]) {
  if (existsSync(join(root, name))) addFile(name, join(root, name))
}

const entries = [...entriesMap.entries()]
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([zipPath, data]) => ({ zipPath, data }))

let unpacked = 0
for (const entry of entries) {
  if (entry.data.length > LIMIT.file) fail(`${entry.zipPath} 有 ${(entry.data.length / MiB).toFixed(1)} MiB，单个文件上限 8 MiB`)
  unpacked += entry.data.length
}
if (entries.length > LIMIT.entries) fail(`共 ${entries.length} 个文件，上限 ${LIMIT.entries}`)
if (unpacked > LIMIT.unpacked) fail(`解压后共 ${(unpacked / MiB).toFixed(1)} MiB，上限 64 MiB`)

// ---- minimal deterministic ZIP writer --------------------------------------

const STORED_EXTENSIONS = new Set([".webp", ".woff2", ".woff", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".zip", ".gz"])
const extensionOf = (name) => {
  const dot = name.lastIndexOf(".")
  return dot === -1 ? "" : name.slice(dot).toLowerCase()
}

// 1980-01-01 00:00:00, the DOS epoch: stable bytes across builds.
const DOS_TIME = 0
const DOS_DATE = (0 << 9) | (1 << 5) | 1

function buildZip(list) {
  const chunks = []
  const central = []
  let offset = 0
  for (const entry of list) {
    const name = Buffer.from(entry.zipPath, "utf8")
    const raw = entry.data
    const compressed = STORED_EXTENSIONS.has(extensionOf(entry.zipPath)) ? null : deflateRawSync(raw, { level: 9 })
    const useDeflate = compressed !== null && compressed.length < raw.length
    const payload = useDeflate ? compressed : raw
    const method = useDeflate ? 8 : 0
    const checksum = crc32(raw)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, payload)

    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0)
    dir.writeUInt16LE(20, 4)
    dir.writeUInt16LE(20, 6)
    dir.writeUInt16LE(0x0800, 8)
    dir.writeUInt16LE(method, 10)
    dir.writeUInt16LE(DOS_TIME, 12)
    dir.writeUInt16LE(DOS_DATE, 14)
    dir.writeUInt32LE(checksum, 16)
    dir.writeUInt32LE(payload.length, 20)
    dir.writeUInt32LE(raw.length, 24)
    dir.writeUInt16LE(name.length, 28)
    dir.writeUInt16LE(0, 30)
    dir.writeUInt16LE(0, 32)
    dir.writeUInt16LE(0, 34)
    dir.writeUInt16LE(0, 36)
    dir.writeUInt32LE(((0o100644 << 16) >>> 0), 38)
    dir.writeUInt32LE(offset, 42)
    central.push(dir, name)
    offset += local.length + name.length + payload.length
  }
  const centralBuffer = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(list.length, 8)
  end.writeUInt16LE(list.length, 10)
  end.writeUInt32LE(centralBuffer.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuffer, end])
}

const zip = buildZip(entries)
if (zip.length > LIMIT.archive) fail(`压缩包有 ${(zip.length / MiB).toFixed(1)} MiB，上限 32 MiB`)

mkdirSync(themeDir, { recursive: true })
writeFileSync(join(themeDir, zipName), zip)
const sha256 = createHash("sha256").update(zip).digest("hex")
writeFileSync(join(themeDir, checksumName), `${sha256}  ${zipName}\n`)

console.log(`${zipName}  ${typeof theme.name === "string" ? theme.name : theme.name["zh-CN"] ?? theme.name.en}  ${theme.version}  (short: ${theme.short})`)
console.log(`  ${entries.length} 个文件，解压后 ${(unpacked / MiB).toFixed(2)} MiB，压缩后 ${(zip.length / MiB).toFixed(2)} MiB`)
console.log(`  sha256 ${sha256}`)

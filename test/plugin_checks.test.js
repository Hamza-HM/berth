const fs = require("fs")
const path = require("path")

const root = path.join(__dirname, "..")

let failed = 0
function check(condition, message) {
  if (condition) {
    console.log("ok", message)
    return
  }
  failed += 1
  console.error("FAIL", message)
}

// 1. Validate manifest.json contract.
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
check(manifest.schemaVersion === 1, "manifest schemaVersion is 1")
check(typeof manifest.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(manifest.id) && !manifest.id.startsWith("omarchy."), "manifest id is valid and non-reserved")
check(Array.isArray(manifest.kinds) && manifest.kinds.includes("bar-widget"), "manifest declares bar-widget kind")
check(manifest.entryPoints && typeof manifest.entryPoints.barWidget === "string", "manifest defines barWidget entryPoint")
const ep = manifest.entryPoints.barWidget
check(!ep.startsWith("/") && !ep.includes("..") && fs.existsSync(path.join(root, ep)), "manifest barWidget entryPoint exists and is relative")
check(["left", "centerBegin", "center", "centerEnd", "tray", "right"].includes(manifest.barWidget.defaultSection), "manifest defaultSection is valid")

// 2. Validate i18n catalogs against en.json.
const i18nDir = path.join(root, "i18n")
const en = JSON.parse(fs.readFileSync(path.join(i18nDir, "en.json"), "utf8"))
const enKeys = Object.keys(en).sort()
check(enKeys.length > 0, "i18n/en.json has translation entries")

function placeholders(str) {
  return (String(str).match(/%\d+/g) || []).sort().join(",")
}

const catalogs = fs.readdirSync(i18nDir).filter((f) => f.endsWith(".json")).sort()
check(catalogs.length >= 2, "ships en.json plus world-language catalogs")
for (const file of catalogs) {
  const data = JSON.parse(fs.readFileSync(path.join(i18nDir, file), "utf8"))
  const keys = Object.keys(data).sort()
  check(JSON.stringify(keys) === JSON.stringify(enKeys), file + " matches en.json keys exactly")
  let allValid = true
  for (const key of enKeys) {
    if (typeof data[key] !== "string" || data[key].trim() === "") allValid = false
    if (placeholders(data[key]) !== placeholders(en[key])) allValid = false
  }
  check(allValid, file + " preserves all non-empty strings and placeholders")
}

// 3. UI safety regression: no raw QML Text {} without Text.PlainText outside PlainText.qml.
const qmlFiles = fs.readdirSync(root).filter((f) => f.endsWith(".qml"))
for (const file of qmlFiles) {
  const src = fs.readFileSync(path.join(root, file), "utf8")
  if (file === "PlainText.qml") {
    check(src.includes("textFormat: Text.PlainText"), "PlainText.qml enforces Text.PlainText")
    continue
  }
  const hasRawText = /(^|\s)Text\s*\{/m.test(src)
  check(!hasRawText, file + " uses PlainText instead of raw Text (no AutoText sink)")
}

// FileView reads the whole file by itself unless preload is off and nobody calls text().
const views = qmlFiles.flatMap((file) => fs.readFileSync(path.join(root, file), "utf8").match(/FileView \{[^}]*\}/g) || [])
check(views.length > 0 && views.every((view) => view.includes("preload: false") && !/text\(\)|data\(\)/.test(view)), "a FileView only watches; files are read by BoundedFile's process")

const panel = fs.readFileSync(path.join(root, "SetupPanel.qml"), "utf8")
check(/id: editor\s[^{]*enabled: !root\.saving && !root\.savedLayout\.error/.test(panel), "the editor is locked while a save runs and until the layout could be read")
const shown = (panel.match(/"(setup|notice|error|widget)\.[A-Za-z]+"/g) || []).map((key) => key.slice(1, -1))
check(shown.every((key) => en[key]), "every text the panel shows exists in en.json")

const readme = fs.readFileSync(path.join(root, "README.md"), "utf8")
check(readme.indexOf("cp ~/.config/omarchy/plugins/hamza.berth/layout.json") < readme.indexOf("omarchy plugin remove hamza.berth\n"), "README backs up the legacy layout before the command that deletes it")

// 4. Layout example parses cleanly.
const example = JSON.parse(fs.readFileSync(path.join(root, "layout.example.json"), "utf8"))
check(Array.isArray(example.screens) && example.screens.length > 0, "layout.example.json is valid JSON")

// 5. The marketplace accepts one plugin per repository, with a root preview image.
const nested = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(root, e.name, "manifest.json")))
check(nested.length === 0, "the root manifest is the only plugin manifest")
check(["png", "webp", "jpg", "gif"].some((ext) => fs.existsSync(path.join(root, "preview." + ext))), "a root preview image exists")

if (failed) {
  console.error(failed + " failed")
  process.exit(1)
}
console.log("passed")

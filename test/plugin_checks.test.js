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

// 4. Layout example parses cleanly.
const example = JSON.parse(fs.readFileSync(path.join(root, "layout.example.json"), "utf8"))
check(Array.isArray(example.screens) && example.screens.length > 0, "layout.example.json is valid JSON")

// Companion setup button plugin.
const companion = JSON.parse(fs.readFileSync(path.join(root, "setup", "manifest.json"), "utf8"))
check(companion.id === "hamza.berth.setup" && companion.entryPoints.barWidget === "SetupButton.qml" && fs.existsSync(path.join(root, "setup", companion.entryPoints.barWidget)), "companion manifest points at an existing SetupButton.qml")

if (failed) {
  console.error(failed + " failed")
  process.exit(1)
}
console.log("passed")

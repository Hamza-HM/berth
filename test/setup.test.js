const fs = require("fs")
const path = require("path")

function load(file, names) {
  const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  return new Function(src + "\nreturn { " + names.join(", ") + " }")()
}

const layout = load("Layout.js", ["matches", "normalize"])
const setup = load("Setup.js", [
  "MAX_NAME_LENGTH",
  "MAX_WORKSPACES_PER_SCREEN",
  "draft",
  "save",
  "addWorkspace",
  "removeWorkspace",
  "setHome",
  "rowKey",
  "keyLabel",
  "keyFromScan",
  "setRowKey",
  "validateWorkspaceName",
  "validateKey",
  "bindingsInstalled",
  "withBindings"
])

let failed = 0
function check(condition, message) {
  if (condition) {
    console.log("ok", message)
    return
  }
  failed += 1
  console.error("FAIL", message)
}

const stored = layout.normalize({
  screens: [
    { model: "Wide", serial: "000", home: "web", workspaces: [{ name: "web", key: "code:87" }, { name: "extra", key: "" }] },
    { model: "Tall", serial: "SERIAL", home: "chat", workspaces: [{ name: "chat", key: "code:88" }] }
  ]
})
const monitors = [
  { name: "DP-2", model: "Wide", description: "Maker Wide 000", serial: "000", x: 100, y: 0 },
  { name: "HDMI-A-1", model: "Tall", description: "Maker Tall SERIAL", serial: "SERIAL", x: 0, y: 0 }
]
const sections = setup.draft(stored, monitors, layout.matches)
check(sections[0].model === "Tall" && sections[0].workspaces[0].name === "chat", "screens are ordered from left to right")
check(sections[1].workspaces.map((row) => row.name).join(",") === "web,extra", "a matched screen keeps its names")
check(!sections[1].twin, "different models are not treated as a pair")

const added = setup.addWorkspace(sections, 1)
check(added[1].workspaces.length === 3 && added[1].workspaces[2].name === "", "a screen can grow by one row")
const homed = setup.setHome(added, 1, 1)
const removed = setup.removeWorkspace(homed, 1, 0)
check(removed[1].homeIndex === 0 && removed[1].workspaces[0].name === "extra", "removing a row keeps home on the name that remains")

homed[1].workspaces[1].name = "api"
homed[1].workspaces[2].name = "notes"
const saved = setup.save(homed, stored, monitors, layout.matches)
check(saved.ok && saved.layout.screens.filter((screen) => screen.model === "Wide")[0].home === "api", "renaming the home row keeps that row as home")
const wide = saved.layout.screens.filter((screen) => screen.model === "Wide")[0]
check(saved.ok && wide.workspaces[1].key === "code:89" && wide.workspaces[2].key === "code:83", "new names receive the next free numpad keys")
check(wide.workspaces[0].key === "code:87", "an existing key stays where it was")

const unplugged = setup.save(sections.filter((section) => section.model === "Wide"), stored, monitors.filter((monitor) => monitor.name === "DP-2"), layout.matches)
const kept = unplugged.layout.screens.map((screen) => screen.model).sort().join(",")
check(unplugged.ok && kept === "Tall,Wide", "a screen that is unplugged keeps its names")

// Regression: an unplugged shorter-named model must not be dropped when a longer-named model is connected.
const subStored = layout.normalize({
  screens: [
    { model: "Pro", serial: "000", home: "small", workspaces: [{ name: "small", key: "code:87" }] },
    { model: "Pro Max", serial: "000", home: "big", workspaces: [{ name: "big", key: "code:88" }] }
  ]
})
const subLive = [{ name: "DP-1", model: "Pro Max", description: "Vendor Pro Max 000", serial: "000", x: 0, y: 0 }]
const subDraft = setup.draft(subStored, subLive, layout.matches)
check(subDraft[0].model === "Pro Max" && subDraft[0].workspaces[0].name === "big", "draft binds the most specific matching model")
const subSaved = setup.save(subDraft, subStored, subLive, layout.matches)
check(subSaved.ok && subSaved.layout.screens.map((s) => s.model).sort().join(",") === "Pro,Pro Max", "saving with Pro Max connected preserves unplugged Pro screen")

const twins = setup.draft(stored, [
  { name: "DP-7", model: "Wide", description: "Maker Wide 000", serial: "000", x: 0, y: 0 },
  { name: "DP-8", model: "Wide", description: "Maker Wide 000", serial: "000", x: 10, y: 0 }
], layout.matches)
check(twins[0].twin && twins[0].workspaces.length === 1 && twins[0].workspaces[0].name === "", "identical screens are not guessed")
const untouched = setup.save(twins, stored, [
  { name: "DP-7", model: "Wide", description: "Maker Wide 000", serial: "000" },
  { name: "DP-8", model: "Wide", description: "Maker Wide 000", serial: "000" }
], layout.matches)
check(untouched.layout.screens.some((screen) => screen.model === "Wide"), "saving before a pair is chosen does not drop the old names")

const clash = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, home: "web", workspaces: [{ name: "web", key: "code:87" }] },
  { connector: "HDMI-A-1", model: "Tall", serial: "SERIAL", twin: false, bound: true, home: "web", workspaces: [{ name: "web", key: "" }] }
], [], monitors, layout.matches)
check(!clash.ok && clash.error === "duplicateName" && clash.name === "web", "a repeated name is refused with structured error")

// Regression: workspace name bounds and Hyprland delimiter validation.
const tooLong = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: "a".repeat(setup.MAX_NAME_LENGTH + 1), key: "" }] }
], [], monitors, layout.matches)
check(!tooLong.ok && tooLong.error === "nameTooLong" && tooLong.max === setup.MAX_NAME_LENGTH, "overlong workspace names are refused")

const withComma = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: "a,b", key: "" }] }
], [], monitors, layout.matches)
check(!withComma.ok && withComma.error === "invalidName", "commas in workspace names are refused")

const withSpecial = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: "special:scratch", key: "" }] }
], [], monitors, layout.matches)
check(!withSpecial.ok && withSpecial.error === "reservedName", "special: prefix is refused")

// Regression: markup-shaped input is preserved as plain data (rendered via PlainText).
const markupName = "<img src=\"https://example.invalid/x\">"
const markupSaved = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: markupName, key: "code:87" }] }
], [], monitors, layout.matches)
check(markupSaved.ok && markupSaved.layout.screens[0].workspaces[0].name === markupName, "markup-shaped name stays intact as plain text data")

check(setup.rowKey(homed, 1, 1) === "code:89", "a new name shows the key it will receive")
check(setup.keyFromScan(10, 49) === "code:10", "the number row is stored as a Hyprland keycode")
check(setup.keyFromScan(87, 0) === "code:87", "the numpad is stored as a Hyprland keycode")
check(setup.keyFromScan(86, 43) === "code:86" && setup.keyLabel("code:86") === "Numpad +", "numpad plus is stored as code 86")
check(setup.keyFromScan(42, 16777248) === "", "a modifier by itself is not a shortcut")
const keyed = setup.setRowKey(homed, 1, 1, "code:20")
check(keyed.ok && keyed.sections[1].workspaces[1].key === "code:20", "a row can take a new key")
const clashKey = setup.setRowKey(keyed.sections, 1, 2, "code:87")
check(!clashKey.ok && clashKey.error === "keyInUse" && clashKey.key === "code:87", "a key already used by another workspace is refused with structured error")
check(setup.keyLabel("code:87") === "Numpad 1" && setup.keyLabel("code:38") === "A" && setup.keyLabel("") === "Click only", "keys are shown as numpad labels")
check(setup.keyLabel("code:87", "Pavé %1", "Clic seul") === "Pavé 1" && setup.keyLabel("", "Pavé %1", "Clic seul") === "Clic seul", "keyLabel supports localized templates")

const bindingsOut = setup.withBindings("")
check(!setup.bindingsInstalled("hl.unbind()") && setup.bindingsInstalled(bindingsOut), "the keybinding loader is added once")
check(bindingsOut.indexOf("io.open(") !== -1, "the keybinding loader guards against missing plugin files")
check(setup.withBindings(setup.withBindings("keep\n")).split("hyprland.lua").length === 2, "a second save does not add the loader again")
check(setup.bindingsInstalled('dofile((os.getenv("HOME") or "") .. "/.config/omarchy/plugins/hamza.berth/hyprland.lua")'), "legacy one-liner bindings are still detected")

if (failed) {
  console.error(failed + " failed")
  process.exit(1)
}
console.log("passed")

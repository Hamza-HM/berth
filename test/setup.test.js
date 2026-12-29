const fs = require("fs")
const path = require("path")

function load(file, names) {
  const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  return new Function(src + "\nreturn { " + names.join(", ") + " }")()
}

const layout = load("Layout.js", ["matches", "normalize", "assign"])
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
  "withBindings",
  "parseBinds",
  "takenKey",
  "screensToken",
  "keyConflict",
  "missingBinds",
  "orphanedWorkspaces",
  "reservedKeys",
  "blockedKeys",
  "parseLayout",
  "windowCheck"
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
const saved = setup.save(homed, stored)
check(saved.ok && saved.layout.screens.filter((screen) => screen.model === "Wide")[0].home === "api", "renaming the home row keeps that row as home")
const wide = saved.layout.screens.filter((screen) => screen.model === "Wide")[0]
check(saved.ok && wide.workspaces[1].key === "code:89" && wide.workspaces[2].key === "code:83", "new names receive the next free numpad keys")
check(wide.workspaces[0].key === "code:87", "an existing key stays where it was")

const unplugged = setup.save(sections.filter((section) => section.model === "Wide"), stored)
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
const subSaved = setup.save(subDraft, subStored)
check(subSaved.ok && subSaved.layout.screens.map((s) => s.model).sort().join(",") === "Pro,Pro Max", "saving with Pro Max connected preserves unplugged Pro screen")

const twins = setup.draft(stored, [
  { name: "DP-7", model: "Wide", description: "Maker Wide 000", serial: "000", x: 0, y: 0 },
  { name: "DP-8", model: "Wide", description: "Maker Wide 000", serial: "000", x: 10, y: 0 }
], layout.matches)
check(twins[0].twin && twins[1].twin && twins[0].workspaces.map((w) => w.name).join() === "web,extra" && twins[1].workspaces[0].name === "", "a saved entry without a port is shown on the first identical screen")
const untouched = setup.save(twins, stored)
check(untouched.layout.screens.map((s) => s.model + (s.connector || "")).sort().join() === "Tall,WideDP-7", "saving records the port it is shown on")

const clash = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, home: "web", workspaces: [{ name: "web", key: "code:87" }] },
  { connector: "HDMI-A-1", model: "Tall", serial: "SERIAL", twin: false, bound: true, home: "web", workspaces: [{ name: "web", key: "" }] }
], [])
check(!clash.ok && clash.error === "duplicateName" && clash.name === "web", "a repeated name is refused with structured error")

// Regression: workspace name bounds and Hyprland delimiter validation.
const tooLong = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: "a".repeat(setup.MAX_NAME_LENGTH + 1), key: "" }] }
], [])
check(!tooLong.ok && tooLong.error === "nameTooLong" && tooLong.max === setup.MAX_NAME_LENGTH, "overlong workspace names are refused")

const withComma = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: "a,b", key: "" }] }
], [])
check(!withComma.ok && withComma.error === "invalidName", "commas in workspace names are refused")

const withSpecial = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: "special:scratch", key: "" }] }
], [])
check(!withSpecial.ok && withSpecial.error === "reservedName", "special: prefix is refused")

// Regression: markup-shaped input is preserved as plain data (rendered via PlainText).
const markupName = "<img src=\"https://example.invalid/x\">"
const markupSaved = setup.save([
  { connector: "DP-2", model: "Wide", serial: "000", twin: false, bound: true, workspaces: [{ name: markupName, key: "code:87" }] }
], [])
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

// ---- Live binds: conflicts, verification, orphans, reserved keys ----------
const binds = setup.parseBinds(JSON.stringify([
  { modmask: 64, keycode: 12, description: "Switch to workspace 3" },
  { modmask: 65, keycode: 12, description: "Move window to workspace 3" },
  { modmask: 73, keycode: 12, description: "Move window silently to workspace 3" },
  { modmask: 64, keycode: 40, description: "Launch editor" },
  { modmask: 68, keycode: 12, description: "Bar panel 3" },
  { modmask: 64, keycode: 87, description: "Workspace web" },
  { modmask: 65, keycode: 87, description: "Move window to web" },
  { modmask: 73, keycode: 87, description: "Move window silently to web" },
  { modmask: 64, keycode: 0, key: "F5", description: "Reload thing" },
  { modmask: 64, keycode: 0, key: "W", description: "Close window" },
  { modmask: 64, keycode: 0, key: "RETURN", description: "Terminal" }
]))
check(binds.length === 11 && setup.parseBinds("not json") === null && setup.parseBinds("{}") === null && setup.parseBinds("[]").length === 0, "parseBinds tells an empty list from an unreadable one")
check(setup.keyConflict(binds, "code:12", []).kind === "omarchy", "a top-row key is reported as replacing Omarchy's workspace keys")
check(setup.keyConflict(binds, "code:12", []).description === "Switch to workspace 3", "the replaced Omarchy bind is named")
check(setup.keyConflict(binds, "code:40", []).kind === "other" && setup.keyConflict(binds, "code:40", []).description === "Launch editor", "a user bind on the key is a conflict")
check(setup.keyConflict(binds, "code:87", ["web"]).kind === "none", "Berth's own binds are not a conflict")
check(setup.keyConflict(binds, "code:87", ["other"]).kind === "other", "binds of an unknown name are a conflict")
check(setup.keyConflict(binds, "code:13", []).kind === "none", "a free key has no conflict")
check(setup.keyConflict(binds, "code:25", []).kind === "other" && setup.keyConflict(binds, "code:25", []).description === "Close window", "a code matches a bind that names the same key (W)")
check(setup.keyConflict(binds, "code:36", []).description === "Terminal", "Enter matches a RETURN bind")
check(setup.keyConflict([{ modmask: 64, keycode: 40, submap: "resize", description: "Grow" }], "code:40", []).kind === "none", "a bind inside a submap is not a conflict")
check(setup.keyConflict(binds, "F5", []).kind === "other", "a named key is matched by name")
check(setup.keyConflict(binds, "code:87", ["web"]).kind === "none" && setup.keyConflict([{ modmask: 64, keycode: 40, description: "Switch to workspace 3" }], "code:40", []).kind === "other", "stock workspace binds only count as replaceable on the top row")

const live = [
  { modmask: 64, keycode: 12, description: "Workspace douga" },
  { modmask: 65, keycode: 12, description: "Move window to douga" },
  { modmask: 73, keycode: 12, description: "Move window silently to douga" },
  { modmask: 64, keycode: 87, description: "Workspace web" }
]
check(setup.missingBinds(live, [{ name: "douga", key: "code:12" }]).length === 0, "missingBinds is empty when all three binds are live")
const miss = setup.missingBinds(live, [{ name: "web", key: "code:87" }, { name: "click", key: "" }, { name: "", key: "code:10" }])
check(miss.length === 1 && miss[0].name === "web", "missingBinds reports a workspace with a missing combo and skips click-only rows")
check(setup.missingBinds(live, [{ name: "douga", key: "code:13" }]).length === 1, "missingBinds checks the key as well as the name")

const sectionsNow = [{ workspaces: [{ name: "web" }, { name: "dev2" }] }]
const orphans = setup.orphanedWorkspaces(["web", "dev", "idle"], sectionsNow, [
  { workspace: { name: "dev" } }, { workspace: { name: "dev" } }, { workspace: { name: "web" } }
])
check(orphans.length === 1 && orphans[0].name === "dev" && orphans[0].count === 2, "orphanedWorkspaces lists removed names that still hold windows")
check(setup.orphanedWorkspaces(["a"], [{ workspaces: [{ name: "a" }] }], [{ workspace: { name: "a" } }]).length === 0, "a kept workspace is never an orphan")

// A key held by an unplugged screen cannot be taken by a connected one.
const prevR = layout.normalize({ screens: [
  { model: "Wide", serial: "000", home: "web", workspaces: [{ name: "web", key: "code:87" }] },
  { model: "Gone", serial: "999", home: "away", workspaces: [{ name: "away", key: "code:88" }] }
] })
const wideR = { name: "DP-1", description: "Maker Wide 000", model: "Wide", serial: "000", x: 0, y: 0 }
const draftedR = setup.draft(prevR, [wideR], layout.matches)
const reservedR = setup.reservedKeys(prevR, draftedR)
check(reservedR["code:88"] === "away" && !reservedR["code:87"], "reservedKeys holds the keys of unplugged screens only")
const takenR = setup.setRowKey(draftedR, 0, 0, "code:88", reservedR)
check(!takenR.ok && takenR.error === "keyInUse" && takenR.name === "away", "a connected screen cannot take an unplugged screen's key")
check(setup.setRowKey(draftedR, 0, 0, "code:88").ok === true, "without reserved keys the same key is accepted (old behaviour)")
check(setup.rowKey([{ workspaces: [{ name: "x", key: "" }] }], 0, 0, { "code:87": "a" }) === "code:88", "rowKey skips keys that an unplugged screen holds")

// ---- Keys the panel fills in must skip binds that are already taken --------
const numpadBinds = [{ modmask: 64, keycode: 87, description: "My launcher" }]
const blocked = setup.blockedKeys(numpadBinds, [])
check(blocked["code:87"] === "My launcher" && Object.keys(blocked).length === 1, "blockedKeys lists numpad keys another bind uses")
check(Object.keys(setup.blockedKeys(numpadBinds, [])).length === 1 && Object.keys(setup.blockedKeys([{ modmask: 64, keycode: 87, description: "Workspace web" }], ["web"])).length === 0, "Berth's own numpad binds are not blocked")
check(setup.rowKey([{ workspaces: [{ name: "x", key: "" }] }], 0, 0, blocked) === "code:88", "the displayed key skips a blocked numpad key")
const filled = setup.save([{ connector: "DP-1", model: "Wide", serial: "000", homeIndex: 0, workspaces: [{ name: "a" }, { name: "b" }] }], [], blocked)
check(filled.ok && filled.layout.screens[0].workspaces[0].key === "code:88" && filled.layout.screens[0].workspaces[1].key === "code:89", "save fills keys while skipping a blocked key")

// ---- Identical screens: one unplugged, or on another port ------------------
const pair = layout.normalize({ screens: [
  { model: "M", serial: "000", connector: "DP-1", home: "w1", workspaces: [{ name: "w1", key: "code:87" }] },
  { model: "M", serial: "000", connector: "DP-2", home: "w2", workspaces: [{ name: "w2", key: "code:88" }] }
] })
const port = (name) => ({ name: name, model: "M", description: "Maker M 000", serial: "000", x: 0, y: 0 })
const summary = (result) => result.ok ? result.layout.screens.map((s) => (s.connector || "-") + ":" + s.workspaces.map((w) => w.name + "=" + (w.key || "")).join("+")).sort().join(" ") : result.error
const oneLeft = setup.draft(pair, [port("DP-1")], layout.matches)
check(oneLeft[0].workspaces[0].name === "w1", "the connected twin shows its own names")
check(summary(setup.save(oneLeft, pair)) === "DP-1:w1=code:87 DP-2:w2=code:88", "saving with one twin unplugged keeps both entries and both connectors")
check(setup.reservedKeys(pair, oneLeft)["code:88"] === "w2", "the unplugged twin's key stays reserved")
const viaCopy = setup.addWorkspace(oneLeft, 0)
viaCopy[0].workspaces[1].name = "extra"
check(summary(setup.save(viaCopy, pair)) === "DP-1:w1=code:87+extra=code:89 DP-2:w2=code:88", "adding a row still knows which saved entry is edited")
const single = layout.normalize({ screens: [{ model: "M", serial: "000", connector: "DP-1", home: "w1", workspaces: [{ name: "w1", key: "code:87" }] }] })
check(summary(setup.save(setup.draft(single, [port("DP-4")], layout.matches), single)) === "DP-4:w1=code:87", "one saved screen on another port is shown there and saved with that port")
const lone = setup.draft(pair, [port("DP-3")], layout.matches)
check(lone[0].workspaces.length === 1 && lone[0].workspaces[0].name === "", "one screen that could be either of two is not guessed")
lone[0].workspaces[0].name = "new"
check(summary(setup.save(lone, pair)) === "DP-1:w1=code:87 DP-2:w2=code:88 DP-3:new=code:89", "both possible entries are kept")
lone[0].workspaces[0].name = "w2"
const retyped = setup.save(lone, pair)
check(!retyped.ok && retyped.error === "duplicateName" && retyped.name === "w2", "a name of a kept entry is refused, never taken from it")

// The two reproductions of the second review.
const names = (section) => section.workspaces.map((w) => w.name + "=" + w.key).join("+")
const original = layout.normalize({ screens: [{ model: "M", serial: "000", home: "two", workspaces: [{ name: "one", key: "code:10" }, "two"] }] })
const second = setup.draft(original, [port("DP-1"), port("DP-2")], layout.matches)
check(names(second[0]) === "one=code:10+two=" && second[0].homeIndex === 1 && names(second[1]) === "=", "a second identical screen does not hide the saved entry")
second[1].workspaces[0].name = "new"
const both = setup.save(second, original)
check(summary(both) === "DP-1:one=code:10+two=code:87 DP-2:new=code:88" && both.layout.screens[0].home === "two", "both are saved, with names, keys, home and ports")
const bothPlan = layout.assign(both.layout, [port("DP-1"), port("DP-2")])
check(bothPlan.owner.one === "DP-1" && bothPlan.owner.new === "DP-2", "and each is pinned to its own screen")
const trio = layout.normalize({ screens: [
  { model: "M", serial: "000", connector: "DP-1", home: "two", workspaces: [{ name: "one", key: "code:10" }, "two"] },
  { model: "M", serial: "000", connector: "DP-2", home: "three", workspaces: [{ name: "three", key: "code:88" }] }
] })
const swapped = setup.draft(trio, [port("DP-2"), port("DP-3")], layout.matches)
check(names(swapped[0]) === "three=code:88" && names(swapped[1]) === "one=code:10+two=" && swapped[1].homeIndex === 1, "a twin on a new port shows its whole entry")
check(summary(setup.save(swapped, trio)) === "DP-2:three=code:88 DP-3:one=code:10+two=code:87", "and is saved with the new port")
const docked = setup.draft(trio, [port("DP-8"), port("DP-9")], layout.matches)
check(names(docked[0]) === "one=code:10+two=" && names(docked[1]) === "three=code:88", "two twins on two new ports are both shown")
const short = layout.normalize({ screens: [{ model: "Wide", serial: "000", workspaces: ["a"] }] })
const longModel = (name) => ({ name: name, model: "Wide 27", description: "Maker Wide 27 000", serial: "000", x: 0, y: 0 })
const shortDraft = setup.draft(short, [longModel("DP-1"), longModel("DP-2")], layout.matches)
shortDraft[1].workspaces[0].name = "b"
const shortPlan = layout.assign(setup.save(shortDraft, short).layout, [longModel("DP-1"), longModel("DP-2")])
check(shortPlan.owner.a === "DP-1" && shortPlan.owner.b === "DP-2", "a shortened model still pins both identical screens")
const proDraft = setup.draft(layout.normalize({ screens: [{ model: "Pro", serial: "000", workspaces: ["a"] }] }), [
  { name: "DP-1", model: "Pro Max", description: "Vendor Pro Max 000", serial: "000", x: 0 },
  { name: "DP-2", model: "Pro", description: "Vendor Pro 000", serial: "000", x: 1 }
], layout.matches)
check(proDraft[0].workspaces[0].name === "" && proDraft[1].workspaces[0].name === "a", "the exact model is preferred over one that contains it")

// A screen that reports no model is saved by its description, or not at all.
const nameless = setup.draft([], [{ name: "DP-1", model: "", description: "Odd Panel", serial: "", x: 0 }, { name: "DP-2", model: "", description: "", serial: "", x: 1 }], layout.matches)
nameless[0].workspaces[0].name = "dev"
const namelessSaved = setup.save(nameless, [])
check(namelessSaved.ok && setup.parseLayout("ok", JSON.stringify(namelessSaved.layout), layout.normalize).entries.length === 1, "a screen without a model can be read back")
nameless[1].workspaces[0].name = "ops"
check(!setup.save(nameless, []).ok, "a screen that cannot be identified is not saved")

const many = layout.normalize({ screens: Array.from({ length: 16 }, (_, i) => ({ model: "Old" + i + "x", serial: "S" + i, workspaces: [{ name: "old" + i, key: "" }] })) })
const seventeenth = setup.save([{ connector: "DP-1", model: "New", serial: "N", homeIndex: 0, workspaces: [{ name: "new", key: "" }] }], many)
check(!seventeenth.ok && seventeenth.error === "tooManyScreens" && seventeenth.max === 16, "a seventeenth screen is refused, not dropped")

// ---- The saved file: valid, missing, broken --------------------------------
const goodText = JSON.stringify({ screens: [{ model: "M", serial: "1", workspaces: [{ name: "a" }, "b"] }] })
const state = (status, text) => setup.parseLayout(status, text, layout.normalize)
check(state("ok", goodText).error === "" && state("ok", goodText).entries[0].names.join() === "a,b", "a valid layout is read")
check(state("missing", "").error === "" && state("missing", "").entries.length === 0, "a missing layout is an empty one")
check(state("unreadable", "").error === "fileUnreadable" && state("unread", "").error === "fileUnreadable", "an unreadable layout is an error")
check(["", "{", "[]", "null", "{}", '{"screens":{}}'].every((text) => state("ok", text).error === "fileBroken"), "a broken layout is an error")
check(state("ok", JSON.stringify({ screens: Array(17).fill({ model: "M", workspaces: [] }) })).error === "tooManyScreens", "a file with seventeen screens is not cut to sixteen")
const screenWith = (change) => state("ok", JSON.stringify({ screens: [Object.assign({ model: "M", serial: "1", home: "a", workspaces: [{ name: "a", key: "code:87" }, "b"] }, change)] })).error
check(screenWith({}) === "" && screenWith({ home: undefined, connector: "", old: 42 }) === "", "optional and unknown fields do not break a layout")
const broken = {
  "workspaces as an object": { workspaces: { name: "one" } }, "no workspaces": { workspaces: undefined }, "no model": { model: undefined },
  "a model that is not text": { model: 5 }, "a serial that is not text": { serial: 123 }, "a null connector": { connector: null },
  "a home that is not a name": { home: "zzz" }, "a name used twice": { workspaces: ["a", "a"] }, "an empty name": { workspaces: ["a", ""] },
  "a null workspace": { workspaces: ["a", null] }, "a number as a name": { workspaces: ["a", { name: 5 }] },
  "an object as a name": { workspaces: ["a", { name: { toString: 1, valueOf: 1 } }] }, "a list as a workspace": { workspaces: ["a", ["b"]] },
  "a name with a comma": { workspaces: ["a", "b,c"] }, "an invalid key": { workspaces: [{ name: "a", key: "bad key!" }] },
  "a key that is not text": { workspaces: [{ name: "a", key: 87 }] }, "too many workspaces": { workspaces: ["a"].concat(Array.from({ length: 32 }, (_, i) => "n" + i)) },
  "a serial that is too long": { serial: "9".repeat(129) }
}
for (const what of Object.keys(broken)) check(screenWith(broken[what]) === "fileBroken", "a layout is broken by " + what)
check(state("ok", '{"screens":[null]}').error === "fileBroken" && state("ok", '{"screens":[["M"]]}').error === "fileBroken", "a layout is broken by a screen that is not an object")

// ---- Physical keys ---------------------------------------------------------
const mine = (key) => [{ modmask: 64, keycode: 0, key: key, description: "Mine" }]
const physical = {
  "code:87": ["KP_1", "KP_End"], "code:88": ["KP_2", "kp_down"], "code:89": ["KP_3", "KP_Next", "KP_Page_Down"],
  "code:83": ["KP_4", "KP_Left"], "code:84": ["KP_5", "KP_Begin"], "code:85": ["KP_6", "KP_Right"],
  "code:79": ["KP_7", "KP_Home"], "code:80": ["KP_8", "KP_Up"], "code:81": ["KP_9", "KP_Prior", "KP_Page_Up"],
  "code:90": ["KP_0", "KP_Insert"], "code:91": ["KP_Decimal", "KP_Delete"], "code:104": ["KP_Enter"],
  "code:86": ["KP_Add"], "code:82": ["KP_Subtract"], "code:63": ["KP_Multiply"], "code:106": ["KP_Divide"],
  "code:67": ["F1"], "code:76": ["F10"], "code:95": ["F11"], "code:96": ["F12"],
  "code:20": ["minus"], "code:21": ["equal"], "code:34": ["bracketleft"], "code:35": ["bracketright"],
  "code:47": ["semicolon"], "code:48": ["apostrophe"], "code:49": ["grave"], "code:51": ["backslash"],
  "code:59": ["comma"], "code:60": ["period"], "code:61": ["slash"], "code:113": ["LEFT"], "code:9": ["ESCAPE"]
}
for (const code of Object.keys(physical)) {
  for (const name of physical[code]) check(setup.keyConflict(mine(name), code, []).kind === "other", name + " is the same key as " + code)
}
check(setup.keyConflict([{ modmask: 64, keycode: 87, description: "Mine" }], "KP_End", []).kind === "other", "a key saved by name matches a bind by code")
check(setup.keyConflict(mine("KP_1"), "code:10", []).kind === "none", "numpad 1 is not top-row 1")
check(setup.blockedKeys(mine("KP_1"), [])["code:87"] === "Mine", "a numpad key bound by name is not filled in")
const byName = [{ workspaces: [{ name: "a", key: "KP_1" }, { name: "b", key: "" }] }]
check(setup.rowKey(byName, 0, 1) === "code:88" && setup.setRowKey(byName, 0, 1, "code:87").error === "keyInUse", "a key saved by name counts as taken")
check(setup.save([{ connector: "DP-1", model: "Wide", serial: "000", homeIndex: 0, workspaces: byName[0].workspaces }], []).layout.screens[0].workspaces[1].key === "code:88", "a save does not fill in a key saved by name")
check(setup.keyConflict([
  { modmask: 64, keycode: 12, description: "Switch to workspace 3" }, { modmask: 73, keycode: 12, description: "My script" }
], "code:12", []).description === "My script", "a top-row key with a bind that is not Omarchy's own is a conflict")

// Binds that could not be read: say so, and fill nothing in.
check(setup.keyConflict(null, "code:87", []).kind === "unknown", "unread binds are not reported as free")
const unreadable = setup.blockedKeys(null, [])
check(Object.keys(unreadable).length === 10 && setup.rowKey(byName, 0, 1, unreadable) === "", "no key is filled in when binds are unread")
check(setup.missingBinds(live.map((bind) => Object.assign({ submap: "resize" }, bind)), [{ name: "douga", key: "code:12" }]).length === 1, "binds inside a submap do not count as active")

// ---- Windows still open on a removed name ----------------------------------
const held = JSON.stringify([{ workspace: { name: "dev" } }, { workspace: { name: "constructor" } }])
const seenCheck = setup.windowCheck(["web", "dev"], sectionsNow, held)
check(!seenCheck.failed && seenCheck.orphans.length === 1 && seenCheck.signature === "dev", "the window check names the removed workspace")
const failedCheck = setup.windowCheck(["web"], sectionsNow, "")
check(failedCheck.failed && failedCheck.signature !== "" && setup.windowCheck(["web"], sectionsNow, "{}").failed, "a failed window check asks for a second Save")
check(setup.windowCheck(["web"], sectionsNow, "[]").signature === "", "nothing to confirm when no window is left behind")

// ---- Names that are also JavaScript object properties ----------------------
const oddNames = ["constructor", "toString", "__proto__"]
const odd = setup.save([{ connector: "DP-1", model: "Wide", serial: "000", homeIndex: 0, workspaces: oddNames.map((name) => ({ name: name, key: "" })) }], [])
check(odd.ok && odd.layout.screens[0].workspaces.map((w) => w.name).join() === oddNames.join(), "names such as constructor can be saved")
check(setup.orphanedWorkspaces(["constructor"], sectionsNow, []).length === 0 && setup.keyLabel("constructor") === "constructor", "such names are not looked up on Object")

// ---- Malformed hyprctl members, a key taken since, a commented-out loader --
check(["[null]", "[{}]", "[[]]", '[{"modmask":"x"}]'].every((text) => setup.parseBinds(text) === null), "binds with a malformed member are unread")
check(["[null]", "[{}]", '[{"workspace":null}]', '[{"workspace":{"name":5}}]'].every((text) => setup.windowCheck(["dev"], [], text).failed), "windows with a malformed member are a failed check")
const berthLive = [64, 65, 73].map((mods, i) => ({ modmask: mods, keycode: 87, description: ["Workspace web", "Move window to web", "Move window silently to web"][i] }))
const webRow = [{ name: "click", key: "" }, { name: "web", key: "code:87" }]
check(setup.takenKey(berthLive, webRow, ["web"]) === null, "a key only Berth uses is not reported")
const taken = setup.takenKey(berthLive.concat(mine("KP_End")), webRow, ["web"])
check(taken && taken.key === "code:87" && taken.description === "Mine", "a saved key that another bind uses is reported")
check(!setup.bindingsInstalled("-- " + bindingsOut.split("\n").join("\n-- ")) && !setup.bindingsInstalled("--[[\n" + bindingsOut + "\n]]"), "a commented-out loader is not installed")
check(setup.bindingsInstalled(setup.withBindings("-- plugins/hamza.berth/hyprland.lua\n")), "and a real one can be added")

// ---- Third review ----------------------------------------------------------
const noted = layout.normalize({ screens: [{ model: "M", make: "My note", connector: "DP-1", workspaces: [] }] })
const notedDraft = setup.draft(noted, [port("DP-1")], layout.matches)
const notedSaved = setup.save(notedDraft, noted).layout.screens
check(notedSaved.length === 1 && notedSaved[0].make === "My note" && notedSaved[0].connector === "DP-1" && notedSaved[0].workspaces.length === 0, "a saved screen without workspaces is kept as it is")
check(state("ok", JSON.stringify({ screens: notedSaved })).error === "", "and can be read back")
notedDraft[0].workspaces[0].name = "dev"
const notedNamed = setup.save(notedDraft, noted).layout.screens
check(notedNamed.length === 1 && notedNamed[0].make === "My note" && notedNamed[0].workspaces[0].name === "dev", "until it is given a name")
check(setup.save(setup.removeWorkspace(oneLeft, 0, 0), pair).layout.screens.map((s) => s.connector).join() === "DP-2", "a screen emptied by hand is removed, and only that one")

const keyless = layout.normalize({ screens: [pair[0], pair[1]].map((entry, i) => ({ model: "M", serial: "000", connector: entry.connector, workspaces: i ? ["w2", { name: "w3", key: "code:87" }] : ["w1"] })) })
check(summary(setup.save(setup.draft(keyless, [port("DP-1")], layout.matches), keyless)) === "DP-1:w1=code:88 DP-2:w2=+w3=code:87", "a hidden entry keeps its workspaces without a key, and its keys stay taken")

check(screenWith({ make: " Maker ", model: " M ", serial: "1 ", connector: " ", home: "a " }) === "", "spaces around a field do not break a layout")

const here = [port("DP-1"), port("DP-2")]
check(setup.screensToken(here) === setup.screensToken([Object.assign({}, here[1], { x: 50 }), here[0]]), "moving screens around is not a change of screens")
check(setup.screensToken(here) !== setup.screensToken([here[0]]) && setup.screensToken(here) !== setup.screensToken([here[0], Object.assign({}, here[1], { serial: "7" })]), "a screen plugged in, out or swapped is")

// A block comment that never ends hides the rest, and is scanned only once.
const openComments = "--[[\n".repeat(200000)
const scanStarted = Date.now()
check(!setup.bindingsInstalled(openComments + setup.withBindings("")) && Date.now() - scanStarted < 2000, "a file of unclosed comments is scanned in time")

if (failed) {
  console.error(failed + " failed")
  process.exit(1)
}
console.log("passed")

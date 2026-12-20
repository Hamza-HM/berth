// Draft and save for the setup panel. Keys are filled in numpad order.
// A name past the tenth workspace stays on the bar and has no key.

var MAX_SCREENS = 16
var MAX_WORKSPACES_PER_SCREEN = 32
var MAX_NAME_LENGTH = 40
var MAX_KEY_LENGTH = 32

var numpadKeys = [
  { key: "code:87", digit: "1" },
  { key: "code:88", digit: "2" },
  { key: "code:89", digit: "3" },
  { key: "code:83", digit: "4" },
  { key: "code:84", digit: "5" },
  { key: "code:85", digit: "6" },
  { key: "code:79", digit: "7" },
  { key: "code:80", digit: "8" },
  { key: "code:81", digit: "9" },
  { key: "code:90", digit: "0" }
]

var bindingsSnippet = [
  "-- Berth. The plugin owns the workspace rules and keys.",
  "local berth = (os.getenv(\"HOME\") or \"\") .. \"/.config/omarchy/plugins/hamza.berth/hyprland.lua\"",
  "local berth_file = io.open(berth, \"r\")",
  "if berth_file then",
  "  berth_file:close()",
  "  dofile(berth)",
  "end"
].join("\n")

// Qt's nativeScanCode is already the Hyprland code: number. Do not add 8.
var modifierKeys = {
  16777248: true,
  16777249: true,
  16777250: true,
  16777251: true,
  16777252: true,
  16777253: true,
  16777254: true,
  16777299: true,
  16777300: true,
  16781571: true
}

function validateWorkspaceName(raw) {
  var name = String(raw || "").trim()
  if (!name) return { ok: true, name: "" }
  if (name.length > MAX_NAME_LENGTH) {
    return { ok: false, error: "nameTooLong", name: name, max: MAX_NAME_LENGTH }
  }
  if (/[\x00-\x1f\x7f,]/.test(name)) {
    return { ok: false, error: "invalidName", name: name }
  }
  if (name.toLowerCase().indexOf("special:") === 0) {
    return { ok: false, error: "reservedName", name: name }
  }
  return { ok: true, name: name }
}

function validateKey(raw) {
  var key = String(raw || "").trim()
  if (!key) return { ok: true, key: "" }
  if (key.length > MAX_KEY_LENGTH) return { ok: false, error: "invalidKey", key: key }
  if (/^code:[1-9][0-9]*$/.test(key) || /^[A-Za-z0-9_+-]+$/.test(key)) {
    return { ok: true, key: key }
  }
  return { ok: false, error: "invalidKey", key: key }
}

function keyFromScan(scan, qtKey) {
  if (modifierKeys[qtKey]) return ""
  var code = Number(scan)
  if (!isFinite(code) || code <= 0 || Math.floor(code) !== code) return ""
  return "code:" + code
}

// Keys held by screens that are not connected right now, from the saved layout:
// { "code:87": "chat", ... }. They return when the screen does, so a connected
// screen must not take them.
function reservedKeys(previousEntries, sections, monitors, matches) {
  var reserved = {}
  var entries = uncoveredEntries(previousEntries, sections, monitors, matches)
  for (var e = 0; e < entries.length; e++) {
    for (var i = 0; i < entries[e].names.length; i++) {
      var key = String(entries[e].keys[i] || "").trim()
      if (key) reserved[key] = entries[e].names[i]
    }
  }
  return reserved
}

function setRowKey(sections, sectionIndex, rowIndex, key, reserved) {
  var wanted = String(key || "").trim()
  if (!wanted) return { ok: false, error: "pressKey" }
  var checked = validateKey(wanted)
  if (!checked.ok) return checked
  for (var s = 0; s < (sections || []).length; s++) {
    var rows = sections[s].workspaces || []
    for (var r = 0; r < rows.length; r++) {
      if (s === sectionIndex && r === rowIndex) continue
      if (String(rows[r].key || "") !== wanted) continue
      var name = String(rows[r].name || "").trim()
      return { ok: false, error: "keyInUse", key: wanted, name: name }
    }
  }
  if (reserved && Object.prototype.hasOwnProperty.call(reserved, wanted)) {
    return { ok: false, error: "keyInUse", key: wanted, name: String(reserved[wanted] || "") }
  }
  var next = []
  for (var i = 0; i < (sections || []).length; i++) next.push(copySection(sections[i]))
  if (!next[sectionIndex] || !next[sectionIndex].workspaces[rowIndex]) {
    return { ok: false, error: "rowMissing" }
  }
  next[sectionIndex].workspaces[rowIndex].key = wanted
  return { ok: true, sections: next, key: wanted }
}

var keyNames = {
  "code:10": "1", "code:11": "2", "code:12": "3", "code:13": "4", "code:14": "5",
  "code:15": "6", "code:16": "7", "code:17": "8", "code:18": "9", "code:19": "0",
  "code:24": "Q", "code:25": "W", "code:26": "E", "code:27": "R", "code:28": "T",
  "code:29": "Y", "code:30": "U", "code:31": "I", "code:32": "O", "code:33": "P",
  "code:38": "A", "code:39": "S", "code:40": "D", "code:41": "F", "code:42": "G",
  "code:43": "H", "code:44": "J", "code:45": "K", "code:46": "L",
  "code:52": "Z", "code:53": "X", "code:54": "C", "code:55": "V", "code:56": "B",
  "code:57": "N", "code:58": "M",
  "code:65": "Space", "code:36": "Enter", "code:22": "Backspace", "code:23": "Tab"
}

var numpadExtra = {
  "code:86": "+",
  "code:82": "-",
  "code:63": "*",
  "code:106": "/",
  "code:104": "Enter",
  "code:91": "."
}

function keyLabel(key, numpadTemplate, clickOnlyLabel) {
  var value = String(key || "").trim()
  var tpl = numpadTemplate !== undefined ? String(numpadTemplate) : "Numpad %1"
  var emptyLabel = clickOnlyLabel !== undefined ? String(clickOnlyLabel) : "Click only"
  for (var i = 0; i < numpadKeys.length; i++) {
    if (numpadKeys[i].key === value) return tpl.replace("%1", numpadKeys[i].digit)
  }
  if (numpadExtra[value]) return tpl.replace("%1", numpadExtra[value])
  if (keyNames[value]) return keyNames[value]
  return value ? value : emptyLabel
}

function bindingsInstalled(text) {
  return String(text || "").indexOf("plugins/hamza.berth/hyprland.lua") !== -1
}

function withBindings(text) {
  if (bindingsInstalled(text)) return String(text || "")
  var base = String(text || "")
  if (base && base.charAt(base.length - 1) !== "\n") base += "\n"
  return base + "\n" + bindingsSnippet + "\n"
}

function copySection(section) {
  var workspaces = []
  var rows = section && section.workspaces ? section.workspaces : []
  for (var i = 0; i < rows.length; i++) {
    workspaces.push({ name: String(rows[i].name || ""), key: String(rows[i].key || "") })
  }
  return {
    connector: String(section.connector || ""),
    model: String(section.model || ""),
    serial: String(section.serial || ""),
    make: String(section.make || ""),
    twin: !!section.twin,
    bound: !!section.bound,
    homeIndex: Math.max(0, Number(section.homeIndex) || 0),
    workspaces: workspaces
  }
}

function hardwareMatch(entry, monitor, matches) {
  var description = String(monitor.description || "")
  if (!description) description = [monitor.make, monitor.model, monitor.serial].join(" ")
  return matches(entry, { description: description, serial: String(monitor.serial || "") })
}

function isBlankSerial(serial) {
  var value = String(serial || "").trim()
  if (!value) return true
  for (var i = 0; i < value.length; i++) {
    if (value.charAt(i) !== "0") return false
  }
  return true
}

function bestMatchingEntries(entries, monitor, matches) {
  var best = []
  var bestHasSerial = false
  var bestModelLen = -1
  for (var e = 0; e < (entries || []).length; e++) {
    var entry = entries[e]
    if (!hardwareMatch(entry, monitor, matches)) continue
    var hasSerial = !isBlankSerial(entry.serial)
    var modelLen = String(entry.model || "").length
    if (!best.length
        || (hasSerial && !bestHasSerial)
        || (hasSerial === bestHasSerial && modelLen > bestModelLen)) {
      best = [entry]
      bestHasSerial = hasSerial
      bestModelLen = modelLen
    } else if (hasSerial === bestHasSerial && modelLen === bestModelLen
        && String(entry.model || "") === String(best[0].model || "")) {
      best.push(entry)
    }
  }
  return best
}

function draft(entries, monitors, matches) {
  var live = (monitors || []).slice().sort(function(a, b) {
    return (Number(a.x) || 0) - (Number(b.x) || 0) || (Number(a.y) || 0) - (Number(b.y) || 0)
  })
  var sections = []
  for (var i = 0; i < live.length; i++) {
    var monitor = live[i]
    var group = bestMatchingEntries(entries, monitor, matches)
    var twin = false
    for (var n = 0; n < live.length; n++) {
      if (n !== i && hardwareMatch(group[0] || { model: monitor.model, serial: monitor.serial }, live[n], matches)) twin = true
    }
    if (!group.length) {
      for (var t = 0; t < live.length; t++) {
        if (t !== i && String(live[t].model || "") === String(monitor.model || "") && String(live[t].serial || "") === String(monitor.serial || "") && String(monitor.model || "")) twin = true
      }
    }
    var entry = null
    if (!twin && group.length === 1) entry = group[0]
    else {
      for (var g = 0; g < group.length; g++) {
        if (group[g].connector && group[g].connector === monitor.name) {
          entry = group[g]
          break
        }
      }
    }
    var workspaces = []
    var homeIndex = 0
    if (entry) {
      for (var w = 0; w < entry.names.length; w++) {
        workspaces.push({ name: entry.names[w], key: entry.keys[w] || "" })
        if (entry.names[w] === entry.home) homeIndex = w
      }
    }
    if (!workspaces.length) workspaces.push({ name: "", key: "" })
    sections.push({
      connector: String(monitor.name || ""),
      model: entry ? entry.model : String(monitor.model || ""),
      serial: String(monitor.serial || ""),
      make: entry ? entry.make : String(monitor.make || ""),
      twin: twin,
      bound: !!entry,
      homeIndex: homeIndex,
      workspaces: workspaces
    })
  }
  return sections
}

function addWorkspace(sections, index) {
  var next = []
  for (var i = 0; i < sections.length; i++) next.push(copySection(sections[i]))
  if (!next[index]) return next
  if (next[index].workspaces.length >= MAX_WORKSPACES_PER_SCREEN) return next
  next[index].workspaces.push({ name: "", key: "" })
  return next
}

function removeWorkspace(sections, sectionIndex, rowIndex) {
  var next = []
  for (var i = 0; i < sections.length; i++) next.push(copySection(sections[i]))
  var section = next[sectionIndex]
  if (!section || !section.workspaces[rowIndex]) return next
  var homeIndex = section.homeIndex
  section.workspaces.splice(rowIndex, 1)
  if (homeIndex === rowIndex) section.homeIndex = 0
  else if (homeIndex > rowIndex) section.homeIndex = homeIndex - 1
  return next
}

function setHome(sections, sectionIndex, rowIndex) {
  var next = []
  for (var i = 0; i < sections.length; i++) next.push(copySection(sections[i]))
  if (!next[sectionIndex]) return next
  next[sectionIndex].homeIndex = Math.max(0, Number(rowIndex) || 0)
  return next
}

function freeNumpad(used) {
  var pool = []
  for (var k = 0; k < numpadKeys.length; k++) {
    if (!used[numpadKeys[k].key]) pool.push(numpadKeys[k].key)
  }
  return pool
}

function rowKey(sections, sectionIndex, rowIndex, reserved) {
  var used = {}
  if (reserved) for (var held in reserved) used[held] = true
  var plan = []
  for (var s = 0; s < (sections || []).length; s++) {
    var rows = sections[s].workspaces || []
    for (var r = 0; r < rows.length; r++) {
      if (!String(rows[r].name || "").trim()) continue
      var key = String(rows[r].key || "").trim()
      if (key) used[key] = true
      plan.push({ s: s, r: r, key: key })
    }
  }
  var pool = freeNumpad(used)
  var cursor = 0
  for (var i = 0; i < plan.length; i++) {
    var item = plan[i]
    var assigned = item.key || (cursor < pool.length ? pool[cursor++] : "")
    if (item.s === sectionIndex && item.r === rowIndex) return assigned
  }
  return ""
}

function screenFromEntry(entry) {
  var workspaces = []
  for (var i = 0; i < entry.names.length; i++) {
    var row = { name: entry.names[i] }
    if (entry.keys[i]) row.key = entry.keys[i]
    workspaces.push(row)
  }
  var screen = {
    make: entry.make,
    model: entry.model,
    serial: entry.serial,
    home: entry.home,
    workspaces: workspaces
  }
  if (entry.connector) screen.connector = entry.connector
  return screen
}

function fillKeys(screens, blocked) {
  var used = {}
  if (blocked) for (var held in blocked) used[held] = true
  for (var s = 0; s < screens.length; s++) {
    var rows = screens[s].workspaces
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].key) used[rows[i].key] = true
    }
  }
  var pool = freeNumpad(used)
  var cursor = 0
  for (var n = 0; n < screens.length; n++) {
    var list = screens[n].workspaces
    for (var r = 0; r < list.length; r++) {
      if (list[r].key) continue
      list[r].key = cursor < pool.length ? pool[cursor++] : ""
    }
  }
  return screens
}

// Saved entries the panel did not edit: screens that are unplugged, or that no
// section covers. Save keeps them as they are.
function uncoveredEntries(previousEntries, sections, monitors, matches) {
  var kept = []
  for (var p = 0; p < (previousEntries || []).length; p++) {
    var entry = previousEntries[p]
    var covered = false
    for (var m = 0; m < (monitors || []).length; m++) {
      if (bestMatchingEntries(previousEntries, monitors[m], matches).indexOf(entry) === -1) continue
      for (var s = 0; s < (sections || []).length; s++) {
        var edited = sections[s]
        if (String(edited.connector || "") !== String(monitors[m].name || "")) continue
        var typed = false
        var editedRows = edited.workspaces || []
        for (var er = 0; er < editedRows.length; er++) {
          if (String(editedRows[er].name || "").trim()) typed = true
        }
        if (edited.bound || typed) covered = true
      }
    }
    if (!covered) kept.push(entry)
  }
  return kept
}

function save(sections, previousEntries, monitors, matches, blocked) {
  var screens = []
  var seen = {}
  var duplicate = ""
  for (var i = 0; i < (sections || []).length; i++) {
    var section = sections[i]
    var rows = []
    var source = section.workspaces || []
    for (var r = 0; r < source.length; r++) {
      var checkedName = validateWorkspaceName(source[r].name)
      if (!checkedName.ok) return checkedName
      var name = checkedName.name
      if (!name) continue
      if (rows.length >= MAX_WORKSPACES_PER_SCREEN) {
        return { ok: false, error: "tooManyWorkspaces", max: MAX_WORKSPACES_PER_SCREEN }
      }
      var checkedKey = validateKey(source[r].key)
      if (!checkedKey.ok) return checkedKey
      if (seen[name]) duplicate = name
      seen[name] = true
      var row = { name: name }
      if (checkedKey.key) row.key = checkedKey.key
      rows.push(row)
    }
    if (!rows.length) continue
    var preferred = ""
    if (typeof section.homeIndex === "number" && source[section.homeIndex]) {
      preferred = String(source[section.homeIndex].name || "").trim()
    } else {
      preferred = String(section.home || "").trim()
    }
    var homeFound = false
    for (var h = 0; h < rows.length; h++) if (rows[h].name === preferred) homeFound = true
    var screen = {
      make: String(section.make || "").trim(),
      model: String(section.model || "").trim(),
      serial: String(section.serial || "").trim(),
      home: homeFound ? preferred : rows[0].name,
      workspaces: rows
    }
    if (section.twin) screen.connector = String(section.connector || "").trim()
    screens.push(screen)
  }

  var kept = uncoveredEntries(previousEntries, sections, monitors, matches)
  for (var k = 0; k < kept.length; k++) {
    var entry = kept[k]
    for (var u = 0; u < entry.names.length; u++) {
      if (seen[entry.names[u]]) duplicate = entry.names[u]
      seen[entry.names[u]] = true
    }
    if (screens.length < MAX_SCREENS) {
      screens.push(screenFromEntry(entry))
    }
  }

  if (duplicate) return { ok: false, error: "duplicateName", name: duplicate }
  if (screens.length > MAX_SCREENS) {
    return { ok: false, error: "tooManyScreens", max: MAX_SCREENS }
  }
  return { ok: true, layout: { screens: fillKeys(screens, blocked) } }
}

// ---- Live Hyprland binds (from `hyprctl -j binds`) -------------------------

// Hyprland modmasks: SHIFT 1, ALT 8, SUPER 64. Berth binds three combos per key.
var COMBOS = [
  { mods: 64, describe: function(name) { return "Workspace " + name } },
  { mods: 65, describe: function(name) { return "Move window to " + name } },
  { mods: 73, describe: function(name) { return "Move window silently to " + name } }
]

var omarchyWorkspaceBind = /^(Switch to workspace|Move window to workspace|Move window silently to workspace) \d+$/

function parseBinds(text) {
  try {
    var parsed = JSON.parse(String(text || ""))
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

function isTopRowKey(key) {
  var match = /^code:(\d+)$/.exec(String(key || ""))
  return !!match && Number(match[1]) >= 10 && Number(match[1]) <= 19
}

// Another bind may name the same physical key by name (`SUPER + W`) while
// Berth stores a code, so a code also matches the names a bind would use for it.
var keyNameAliases = { "code:36": ["return", "enter"], "code:65": ["space"], "code:23": ["tab"], "code:22": ["backspace"] }

function bindMatchesKey(bind, key) {
  var wanted = String(key || "").trim()
  var code = /^code:(\d+)$/.exec(wanted)
  var named = String(bind.key || "").toLowerCase()
  if (code) {
    if (Number(bind.keycode) === Number(code[1])) return true
    if (!named) return false
    var names = (keyNameAliases[wanted] || []).slice()
    if (keyNames[wanted]) names.push(String(keyNames[wanted]).toLowerCase())
    return names.indexOf(named) !== -1
  }
  return !!wanted && named === wanted.toLowerCase()
}

function isBerthBind(description, names) {
  for (var i = 0; i < (names || []).length; i++) {
    var name = String(names[i] || "")
    if (!name) continue
    for (var c = 0; c < COMBOS.length; c++) {
      if (description === COMBOS[c].describe(name)) return true
    }
  }
  return false
}

// What else already answers Super, Super+Shift or Super+Shift+Alt on this key.
// kind: "none"; "omarchy" for a stock workspace key that Berth replaces (only
// the top row, which hyprland.lua unbinds first); "other" for anything else.
function keyConflict(binds, key, berthNames) {
  var result = { kind: "none", description: "" }
  for (var i = 0; i < (binds || []).length; i++) {
    var bind = binds[i]
    var mods = Number(bind.modmask)
    if (mods !== 64 && mods !== 65 && mods !== 73) continue
    // A bind inside a submap only answers while that submap is active.
    if (bind.submap) continue
    if (!bindMatchesKey(bind, key)) continue
    var description = String(bind.description || bind.dispatcher || "")
    if (isBerthBind(description, berthNames)) continue
    if (isTopRowKey(key) && omarchyWorkspaceBind.test(description)) {
      if (result.kind === "none") result = { kind: "omarchy", description: description }
      continue
    }
    return { kind: "other", description: description }
  }
  return result
}

// Which of the three binds a keyed workspace should have are not live.
// rows: [{ name, key }]. Returns [{ name, key }] for each workspace missing one.
function missingBinds(binds, rows) {
  var missing = []
  for (var r = 0; r < (rows || []).length; r++) {
    var name = String(rows[r].name || "").trim()
    var key = String(rows[r].key || "").trim()
    if (!name || !key) continue
    var complete = true
    for (var c = 0; c < COMBOS.length && complete; c++) {
      var found = false
      for (var b = 0; b < (binds || []).length; b++) {
        var bind = binds[b]
        if (Number(bind.modmask) !== COMBOS[c].mods) continue
        if (String(bind.description || "") !== COMBOS[c].describe(name)) continue
        if (!bindMatchesKey(bind, key)) continue
        found = true
        break
      }
      if (!found) complete = false
    }
    if (!complete) missing.push({ name: name, key: key })
  }
  return missing
}

// ---- Renamed or removed workspaces that still hold windows -----------------

function namesOf(sections) {
  var names = []
  for (var s = 0; s < (sections || []).length; s++) {
    var rows = sections[s].workspaces || []
    for (var r = 0; r < rows.length; r++) {
      var name = String(rows[r].name || "").trim()
      if (name && names.indexOf(name) === -1) names.push(name)
    }
  }
  return names
}

// baseline: names when the panel loaded; sections: the edited draft; clients:
// `hyprctl -j clients`. Returns [{ name, count }] for names that disappeared
// while windows are still open on them.
function orphanedWorkspaces(baseline, sections, clients) {
  var current = namesOf(sections)
  var counts = {}
  for (var c = 0; c < (clients || []).length; c++) {
    var workspace = clients[c] && clients[c].workspace
    var name = workspace ? String(workspace.name || "") : ""
    if (name) counts[name] = (counts[name] || 0) + 1
  }
  var orphans = []
  for (var i = 0; i < (baseline || []).length; i++) {
    var old = baseline[i]
    if (current.indexOf(old) !== -1) continue
    if (counts[old]) orphans.push({ name: old, count: counts[old] })
  }
  return orphans
}

// The numpad keys that another live bind already answers, { key: description }.
// Berth fills keys in from this pool, so it must pass over these.
function blockedKeys(binds, berthNames) {
  var blocked = {}
  for (var i = 0; i < numpadKeys.length; i++) {
    var conflict = keyConflict(binds, numpadKeys[i].key, berthNames)
    if (conflict.kind === "other") blocked[numpadKeys[i].key] = conflict.description
  }
  return blocked
}

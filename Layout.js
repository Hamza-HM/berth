// Which workspaces belong to which physical monitor.
//
// Ports change when a cable moves. Make, model, and serial do not.
// A serial of all zeros is ignored, and the model has to appear in
// Hyprland's description so two panels from the same maker stay distinct.
// Two live monitors that match one entry are left unpinned unless the entry
// recorded the connector it was bound to.

var MAX_SCREENS = 16
var MAX_WORKSPACES_PER_SCREEN = 32
var MAX_NAME_LENGTH = 40
var MAX_KEY_LENGTH = 32
var MAX_MODEL_LENGTH = 160
var MAX_SERIAL_LENGTH = 128

function blankSerial(serial) {
  var value = String(serial || "").trim()
  if (!value) return true
  for (var i = 0; i < value.length; i++) {
    if (value.charAt(i) !== "0") return false
  }
  return true
}

function validWorkspaceName(raw) {
  var name = String(raw || "").trim()
  if (!name || name.length > MAX_NAME_LENGTH) return false
  if (/[\x00-\x1f\x7f,]/.test(name)) return false
  if (name.toLowerCase().indexOf("special:") === 0) return false
  return true
}

function validKey(raw) {
  var key = String(raw || "").trim()
  if (!key) return true
  if (key.length > MAX_KEY_LENGTH) return false
  if (/^code:[1-9][0-9]*$/.test(key)) return true
  return /^[A-Za-z0-9_+-]+$/.test(key)
}

function capString(raw, limit) {
  var value = String(raw || "").trim()
  return value.length > limit ? value.slice(0, limit) : value
}

function normalize(raw) {
  var screens = raw && raw.screens
  if (!Array.isArray(screens)) return []
  // Bare objects: a workspace may be called "constructor".
  var taken = Object.create(null)
  var out = []
  var screenLimit = Math.min(screens.length, MAX_SCREENS)
  for (var i = 0; i < screenLimit; i++) {
    var screen = screens[i]
    if (!screen || typeof screen !== "object") continue
    var model = capString(screen.model, MAX_MODEL_LENGTH)
    if (!model) continue
    var names = []
    var keys = []
    var list = Array.isArray(screen.workspaces) ? screen.workspaces : []
    for (var n = 0; n < list.length && names.length < MAX_WORKSPACES_PER_SCREEN; n++) {
      var item = list[n]
      var name = ""
      var key = ""
      if (item && typeof item === "object") {
        name = String(item.name || "").trim()
        key = String(item.key || "").trim()
      } else {
        name = String(item || "").trim()
      }
      if (!validWorkspaceName(name) || taken[name]) continue
      if (!validKey(key)) key = ""
      taken[name] = true
      names.push(name)
      keys.push(key)
    }
    var home = String(screen.home || "").trim()
    if (names.indexOf(home) === -1) home = names.length ? names[0] : ""
    out.push({
      make: capString(screen.make, MAX_MODEL_LENGTH),
      model: model,
      serial: capString(screen.serial, MAX_SERIAL_LENGTH),
      connector: capString(screen.connector, MAX_KEY_LENGTH),
      home: home,
      names: names,
      keys: keys
    })
  }
  return out
}

function matches(entry, monitor) {
  var model = String(entry.model || "")
  var description = String(monitor.description || "")
  if (!model || description.indexOf(model) === -1) return false
  var wanted = String(entry.serial || "")
  var serial = String(monitor.serial || "")
  if (!blankSerial(wanted)) return wanted === serial
  return blankSerial(serial)
}

function groupIdentity(entry) {
  var serial = blankSerial(entry.serial) ? "" : String(entry.serial || "").trim()
  return String(entry.model || "") + "\u0000" + serial
}

function bind(result, entry, monitor) {
  var connector = String(monitor.name || "")
  if (!connector) return
  result.byConnector[connector] = entry.names.slice()
  result.home[connector] = entry.home
  for (var i = 0; i < entry.names.length; i++) {
    result.owner[entry.names[i]] = connector
    result.rows.push({
      name: entry.names[i],
      key: entry.keys[i] || "",
      connector: connector,
      home: entry.names[i] === entry.home
    })
  }
}

function reserve(result, entry) {
  for (var i = 0; i < entry.names.length; i++) {
    result.reserved[entry.names[i]] = true
    if (!result.owner[entry.names[i]]) {
      result.rows.push({
        name: entry.names[i],
        key: entry.keys[i] || "",
        connector: "",
        home: entry.names[i] === entry.home
      })
    }
  }
}

function assign(raw, monitors) {
  var entries = normalize(raw)
  var live = monitors || []
  var result = {
    byConnector: Object.create(null),
    owner: Object.create(null),
    reserved: Object.create(null),
    home: Object.create(null),
    rows: []
  }
  var groups = []
  var groupById = {}

  for (var i = 0; i < entries.length; i++) {
    var key = groupIdentity(entries[i])
    if (groupById[key] === undefined) {
      groupById[key] = groups.length
      groups.push({ entries: [entries[i]], monitors: [] })
    } else {
      groups[groupById[key]].entries.push(entries[i])
    }
  }

  for (var m = 0; m < live.length; m++) {
    var monitor = live[m]
    if (!monitor || !monitor.name) continue
    var bestIndex = -1
    var bestHasSerial = false
    var bestModelLen = -1
    for (var k = 0; k < groups.length; k++) {
      var sample = groups[k].entries[0]
      if (!matches(sample, monitor)) continue
      var hasSerial = !blankSerial(sample.serial)
      var modelLen = sample.model.length
      if (bestIndex === -1
          || (hasSerial && !bestHasSerial)
          || (hasSerial === bestHasSerial && modelLen > bestModelLen)) {
        bestIndex = k
        bestHasSerial = hasSerial
        bestModelLen = modelLen
      }
    }
    if (bestIndex !== -1) groups[bestIndex].monitors.push(monitor)
  }

  for (var n = 0; n < groups.length; n++) {
    var group = groups[n]
    if (group.entries.length === 1 && group.monitors.length === 1) {
      bind(result, group.entries[0], group.monitors[0])
      group.entries[0].bound = true
      continue
    }
    var used = {}
    for (var e = 0; e < group.entries.length; e++) {
      var entry = group.entries[e]
      if (!entry.connector) continue
      for (var c = 0; c < group.monitors.length; c++) {
        var candidate = group.monitors[c]
        if (used[candidate.name] || candidate.name !== entry.connector) continue
        bind(result, entry, candidate)
        used[candidate.name] = true
        entry.bound = true
        break
      }
    }
  }

  for (var s = 0; s < entries.length; s++) {
    reserve(result, entries[s])
  }
  return result
}

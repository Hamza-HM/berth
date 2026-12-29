// Draft and save for the setup panel. Keys are filled in numpad order.
// A name past the tenth workspace has no key: click only.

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

// Writes $3 to $1, only while the file is still what $2 says was read: its md5,
// or "missing". Exit 3: it is not, and nothing was written. A symlink stays and
// its target is written; the rename keeps the file whole if this is interrupted.
// The lock keeps two Berth writers from passing the check together. The old file
// is read only if it is a regular file of at most $4 bytes, and never past that.
// A read that fails is not the same file, whatever it printed.
var fileWrite = [
  'set -o pipefail',
  'token=$2 limit=$4',
  'file=$(realpath -m -- "$1") || exit 1',
  'same() {',
  '  if [[ ! -e $file && ! -L $file ]]; then [[ $token == missing ]]; return; fi',
  '  local sum',
  '  sum=$(head -c "$((limit + 1))" -- "$file" | md5sum) && [[ $sum == "$token  -" ]]',
  '}',
  '[[ ! -e $file || ( -f $file && -r $file && -w $file && $(stat -Lc %s -- "$file") -le $limit ) ]] || exit 1',
  'same || exit 3',
  'mkdir -p -- "${file%/*}" || exit 1',
  'exec 9>> "${XDG_RUNTIME_DIR:-${file%/*}}/.hamza.berth.lock" && flock -w 5 9 || exit 1',
  'tmp=$(mktemp -- "$file.tmp.XXXXXX") || exit 1',
  'trap \'rm -f -- "$tmp"\' EXIT',
  'printf "%s" "$3" > "$tmp" || exit 1',
  '[[ ! -e $file ]] || cp --attributes-only --preserve=mode,ownership -- "$file" "$tmp" || exit 1',
  'same || exit 3',
  'mv -fT -- "$tmp" "$file"'
].join("\n")

// The time limit is for a file replaced by a FIFO after the checks, or a disk
// that does not answer. The lock may take 5 of the 10 seconds.
function writeCommand(path, token, payload, limit) {
  return ["timeout", "10", "bash", "-c", fileWrite, "berth-write", path, token, payload, String(limit)]
}

// What fileWrite compares with. status: "ok", "missing", "unreadable", "unread".
function fileToken(status, text, md5) {
  return status === "ok" ? md5(text) : status
}

function isObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function isTextOrAbsent(value) {
  return value === undefined || typeof value === "string"
}

var screenFields = ["make", "model", "serial", "connector", "home"]

function wellFormed(screen) {
  return isObject(screen) && Array.isArray(screen.workspaces)
    && screenFields.every(function(field) { return isTextOrAbsent(screen[field]) })
    && screen.workspaces.every(function(row) {
      return typeof row === "string" || (isObject(row) && typeof row.name === "string" && isTextOrAbsent(row.key))
    })
}

// Whether normalize kept every value of a screen, apart from spaces around a field.
function keptWhole(screen, entry) {
  return screenFields.every(function(field) {
    var value = (screen[field] || "").trim()
    return !value || value === entry[field]
  })
    && screen.workspaces.length === entry.names.length
    && screen.workspaces.every(function(row, i) {
      if (typeof row === "string") return row === entry.names[i]
      return row.name === entry.names[i] && (row.key || "") === entry.keys[i]
    })
}

// The saved layout, or why a save must not replace it: a value that normalize
// drops or changes would be lost, so the file counts as broken.
function parseLayout(status, text, normalize) {
  if (status === "missing") return { error: "", entries: [] }
  if (status !== "ok") return { error: "fileUnreadable", entries: [] }
  var broken = { error: "fileBroken", entries: [] }
  var parsed = null
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return broken
  }
  if (!isObject(parsed) || !Array.isArray(parsed.screens) || !parsed.screens.every(wellFormed)) return broken
  if (parsed.screens.length > MAX_SCREENS) return { error: "tooManyScreens", max: MAX_SCREENS, entries: [] }
  var entries = normalize(parsed)
  if (entries.length !== parsed.screens.length) return broken
  if (!parsed.screens.every(function(screen, i) { return keptWhole(screen, entries[i]) })) return broken
  return { error: "", entries: entries }
}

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
function reservedKeys(previousEntries, sections) {
  var reserved = Object.create(null)
  var entries = hiddenEntries(previousEntries, sections)
  for (var e = 0; e < entries.length; e++) {
    for (var i = 0; i < entries[e].names.length; i++) {
      var key = physicalKey(entries[e].keys[i])
      if (key) reserved[key] = entries[e].names[i]
    }
  }
  return reserved
}

function setRowKey(sections, sectionIndex, rowIndex, key, reserved) {
  var wanted = String(key || "").trim()
  if (!wanted) return { ok: false, error: "pressKey" }
  var physical = physicalKey(wanted)
  var checked = validateKey(wanted)
  if (!checked.ok) return checked
  for (var s = 0; s < (sections || []).length; s++) {
    var rows = sections[s].workspaces || []
    for (var r = 0; r < rows.length; r++) {
      if (s === sectionIndex && r === rowIndex) continue
      if (physicalKey(rows[r].key) !== physical) continue
      var name = String(rows[r].name || "").trim()
      return { ok: false, error: "keyInUse", key: wanted, name: name }
    }
  }
  if (reserved && Object.prototype.hasOwnProperty.call(reserved, physical)) {
    return { ok: false, error: "keyInUse", key: wanted, name: String(reserved[physical] || "") }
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
  "code:65": "Space", "code:36": "Enter", "code:22": "Backspace", "code:23": "Tab",
  "code:67": "F1", "code:68": "F2", "code:69": "F3", "code:70": "F4", "code:71": "F5", "code:72": "F6",
  "code:73": "F7", "code:74": "F8", "code:75": "F9", "code:76": "F10", "code:95": "F11", "code:96": "F12"
}

// Other names a bind may use for a key, with and without Num Lock on the numpad.
// Hyprland reports a bind by the name it was written with, and Berth stores codes.
// Letters and punctuation are the US positions.
var keysyms = {
  "code:79": "kp_7 kp_home", "code:80": "kp_8 kp_up", "code:81": "kp_9 kp_prior kp_page_up",
  "code:83": "kp_4 kp_left", "code:84": "kp_5 kp_begin", "code:85": "kp_6 kp_right",
  "code:87": "kp_1 kp_end", "code:88": "kp_2 kp_down", "code:89": "kp_3 kp_next kp_page_down",
  "code:90": "kp_0 kp_insert", "code:91": "kp_decimal kp_delete kp_separator", "code:104": "kp_enter",
  "code:86": "kp_add", "code:82": "kp_subtract", "code:63": "kp_multiply", "code:106": "kp_divide",
  "code:20": "minus", "code:21": "equal", "code:34": "bracketleft", "code:35": "bracketright",
  "code:47": "semicolon", "code:48": "apostrophe", "code:49": "grave", "code:51": "backslash",
  "code:59": "comma", "code:60": "period", "code:61": "slash", "code:94": "less",
  "code:9": "escape", "code:36": "return", "code:23": "iso_left_tab", "code:66": "caps_lock",
  "code:107": "print", "code:78": "scroll_lock", "code:127": "pause", "code:135": "menu",
  "code:110": "home", "code:115": "end", "code:112": "prior page_up", "code:117": "next page_down",
  "code:118": "insert", "code:119": "delete",
  "code:111": "up", "code:113": "left", "code:114": "right", "code:116": "down"
}

var codeByName = Object.create(null)
for (var labelled in keyNames) codeByName[keyNames[labelled].toLowerCase()] = labelled
for (var named in keysyms) keysyms[named].split(" ").forEach(function(name) { codeByName[name] = named })

// One spelling per physical key: "KP_1", "KP_End" and "code:87" are all "code:87".
function physicalKey(key) {
  var name = String(key || "").trim().toLowerCase()
  return codeByName[name] || name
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
  if (value.indexOf("code:") === 0) {
    if (numpadExtra[value]) return tpl.replace("%1", numpadExtra[value])
    if (keyNames[value]) return keyNames[value]
  }
  return value ? value : emptyLabel
}

function bindingsInstalled(text) {
  // An unclosed block comment runs to the end, in one pass.
  var code = String(text || "").replace(/--\[\[[\s\S]*?(?:\]\]|$)|--.*/g, "")
  return code.indexOf("plugins/hamza.berth/hyprland.lua") !== -1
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
    source: section.source >= 0 ? section.source : -1,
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

// Such screens share one place in the layout, so each needs its connector.
function sameHardware(a, b) {
  if (a.model !== b.model) return false
  return a.serial === b.serial || (isBlankSerial(a.serial) && isBlankSerial(b.serial))
}

// The saved entry each monitor shows, or null. An entry is shown on its own
// port. The rest go to the identical screens that are left, from left to right,
// unless there are more entries than screens: then it is a guess, and Save
// keeps those entries as they are.
function shownEntries(live, groups) {
  var shown = live.map(function(monitor, i) {
    return groups[i].filter(function(entry) { return entry.connector && entry.connector === monitor.name })[0] || null
  })
  groups.forEach(function(group) {
    var left = group.filter(function(entry) { return shown.indexOf(entry) === -1 })
    var free = []
    for (var i = 0; i < live.length; i++) if (!shown[i] && groups[i][0] === group[0]) free.push(i)
    if (left.length > free.length) return
    left.forEach(function(entry) {
      var exact = free.filter(function(i) { return live[i].model === entry.model })
      var at = exact.length ? exact[0] : free[0]
      shown[at] = entry
      free.splice(free.indexOf(at), 1)
    })
  })
  return shown
}

function draft(entries, monitors, matches) {
  // Some screens report no model. The description identifies them as well.
  var live = (monitors || []).map(function(monitor) {
    return Object.assign({}, monitor, { model: String(monitor.model || monitor.description || "").trim() })
  }).sort(function(a, b) {
    return (Number(a.x) || 0) - (Number(b.x) || 0) || (Number(a.y) || 0) - (Number(b.y) || 0)
  })
  var groups = live.map(function(monitor) { return bestMatchingEntries(entries, monitor, matches) })
  var shown = shownEntries(live, groups)
  var sections = []
  for (var i = 0; i < live.length; i++) {
    var monitor = live[i]
    var entry = shown[i]
    var model = monitor.model
    var twin = false
    for (var n = 0; n < live.length; n++) {
      if (n === i) continue
      var identical = sameHardware(monitor, live[n])
      if (groups[i].length ? groups[n][0] === groups[i][0] : identical) twin = true
      // Identical screens share the model as it was saved, maybe shortened.
      if (identical && shown[n]) model = shown[n].model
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
      model: entry ? entry.model : model,
      serial: String(monitor.serial || ""),
      make: entry ? entry.make : String(monitor.make || ""),
      twin: twin,
      // Which saved entry this section edits, or -1.
      source: entry ? entries.indexOf(entry) : -1,
      homeIndex: homeIndex,
      workspaces: workspaces
    })
  }
  return sections
}

// Which screens are connected, whatever their place. A draft is only good for these.
function screensToken(monitors) {
  return monitors.map(function(monitor) {
    return JSON.stringify([monitor.name, monitor.description, monitor.model, monitor.serial])
  }).sort().join()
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
  var used = Object.create(null)
  if (reserved) for (var held in reserved) used[held] = true
  var plan = []
  for (var s = 0; s < (sections || []).length; s++) {
    var rows = sections[s].workspaces || []
    for (var r = 0; r < rows.length; r++) {
      if (!String(rows[r].name || "").trim()) continue
      var key = String(rows[r].key || "").trim()
      if (key) used[physicalKey(key)] = true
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

// Only the edited screens get keys, but the keys of hidden ones are taken too.
function fillKeys(screens, hidden, blocked) {
  var used = Object.create(null)
  if (blocked) for (var held in blocked) used[held] = true
  var all = screens.concat(hidden)
  for (var s = 0; s < all.length; s++) {
    var rows = all[s].workspaces
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].key) used[physicalKey(rows[i].key)] = true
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

// Saved entries that no section shows. Save keeps them as they are.
function hiddenEntries(previousEntries, sections) {
  return (previousEntries || []).filter(function(entry, index) {
    return !(sections || []).some(function(section) { return section.source === index })
  })
}

function save(sections, previousEntries, blocked) {
  var screens = []
  var seen = Object.create(null)
  var duplicate = ""
  var kept = hiddenEntries(previousEntries, sections)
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
    if (!rows.length) {
      // Saved without workspaces: keep it. Emptied by hand: remove it.
      var saved = section.source >= 0 ? previousEntries[section.source] : null
      if (saved && !saved.names.length) screens.push(screenFromEntry(saved))
      continue
    }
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
    // It could not be matched to a monitor again.
    if (!screen.model) return { ok: false, error: "noModel" }
    var hadPort = section.source >= 0 && previousEntries[section.source].connector
    if (section.twin || hadPort || kept.some(function(entry) { return sameHardware(entry, screen) })) {
      screen.connector = String(section.connector || "").trim()
    }
    screens.push(screen)
  }

  for (var k = 0; k < kept.length; k++) {
    var entry = kept[k]
    for (var u = 0; u < entry.names.length; u++) {
      if (seen[entry.names[u]]) duplicate = entry.names[u]
      seen[entry.names[u]] = true
    }
  }

  if (duplicate) return { ok: false, error: "duplicateName", name: duplicate }
  if (screens.length + kept.length > MAX_SCREENS) {
    return { ok: false, error: "tooManyScreens", max: MAX_SCREENS }
  }
  var hidden = kept.map(screenFromEntry)
  return { ok: true, layout: { screens: fillKeys(screens, hidden, blocked).concat(hidden) } }
}

// ---- Live Hyprland binds (from `hyprctl -j binds`) -------------------------

// Hyprland modmasks: SHIFT 1, ALT 8, SUPER 64. Berth binds three combos per key.
var COMBOS = [
  { mods: 64, describe: function(name) { return "Workspace " + name } },
  { mods: 65, describe: function(name) { return "Move window to " + name } },
  { mods: 73, describe: function(name) { return "Move window silently to " + name } }
]

var omarchyWorkspaceBind = /^(Switch to workspace|Move window to workspace|Move window silently to workspace) \d+$/

// A list printed by `hyprctl -j`, or null when it, or a member, is not as expected.
function parseList(text, valid) {
  try {
    var parsed = JSON.parse(String(text || ""))
    return Array.isArray(parsed) && parsed.every(valid) ? parsed : null
  } catch (e) {
    return null
  }
}

function parseBinds(text) {
  return parseList(text, function(bind) { return isObject(bind) && typeof bind.modmask === "number" })
}

function parseClients(text) {
  return parseList(text, function(client) {
    return isObject(client) && isObject(client.workspace) && typeof client.workspace.name === "string"
  })
}

function isTopRowKey(key) {
  var match = /^code:(\d+)$/.exec(String(key || ""))
  return !!match && Number(match[1]) >= 10 && Number(match[1]) <= 19
}

function bindMatchesKey(bind, key) {
  var bound = Number(bind.keycode) > 0 ? "code:" + Number(bind.keycode) : physicalKey(bind.key)
  return bound !== "" && bound === physicalKey(key)
}

// A bind inside a submap only answers while that submap is active.
function inSubmap(bind) {
  return !!bind.submap && String(bind.submap_universal) !== "true"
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
// the top row, which hyprland.lua unbinds first); "other" for anything else;
// "unknown" when the binds could not be read.
function keyConflict(binds, key, berthNames) {
  if (!binds) return { kind: "unknown", description: "" }
  var result = { kind: "none", description: "" }
  for (var i = 0; i < (binds || []).length; i++) {
    var bind = binds[i]
    var mods = Number(bind.modmask)
    if (mods !== 64 && mods !== 65 && mods !== 73) continue
    if (inSubmap(bind)) continue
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

// The first keyed row whose key another bind answers too, or null.
function takenKey(binds, rows, berthNames) {
  for (var r = 0; r < rows.length; r++) {
    if (!rows[r].key) continue
    var conflict = keyConflict(binds, rows[r].key, berthNames)
    if (conflict.kind === "other") return { key: rows[r].key, description: conflict.description }
  }
  return null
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
        if (inSubmap(bind)) continue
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

// baseline: the saved names; sections: the screens about to be saved; clients:
// `hyprctl -j clients`. Returns [{ name, count }] for names that disappeared
// while windows are still open on them.
function orphanedWorkspaces(baseline, sections, clients) {
  var current = namesOf(sections)
  var counts = Object.create(null)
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

// The check before a save. A signature other than "" needs a second Save.
function windowCheck(baseline, sections, clientsText) {
  var clients = parseClients(clientsText)
  // No workspace name contains a comma, so this is never a list of names.
  if (!clients) return { failed: true, orphans: [], signature: "," }
  var orphans = orphanedWorkspaces(baseline, sections, clients)
  return { failed: false, orphans: orphans, signature: orphans.map(function(o) { return o.name }).join("|") }
}

// The numpad keys that another live bind already answers, { key: description }.
// Berth fills keys in from this pool, so it must pass over these. When the binds
// could not be read that is every key.
function blockedKeys(binds, berthNames) {
  var blocked = {}
  for (var i = 0; i < numpadKeys.length; i++) {
    var conflict = keyConflict(binds, numpadKeys[i].key, berthNames)
    if (conflict.kind !== "none") blocked[numpadKeys[i].key] = conflict.description
  }
  return blocked
}

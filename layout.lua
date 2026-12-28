-- Same rules as Layout.js. Hyprland's Lua config has no JSON library,
-- so this reader accepts the layout file the bar plugin also reads.

local M = {}

local MAX_SCREENS = 16
local MAX_WORKSPACES_PER_SCREEN = 32
local MAX_NAME_LENGTH = 40
local MAX_KEY_LENGTH = 32
local MAX_MODEL_LENGTH = 160
local MAX_SERIAL_LENGTH = 128
local MAX_FILE_BYTES = 262144
local MAX_DEPTH = 32

-- The same white space as JavaScript's trim(): %s and these Unicode spaces.
local SPACES = {
  "\u{A0}", "\u{1680}", "\u{2028}", "\u{2029}", "\u{202F}", "\u{205F}", "\u{3000}", "\u{FEFF}",
}
for code = 0x2000, 0x200A do table.insert(SPACES, utf8.char(code)) end

local function trim(value)
  local text = tostring(value or "")
  local before
  repeat
    before = text
    text = text:match("^%s*(.-)%s*$") or ""
    for _, space in ipairs(SPACES) do
      if text:sub(1, #space) == space then text = text:sub(#space + 1) end
      if text:sub(-#space) == space then text = text:sub(1, -#space - 1) end
    end
  until text == before
  return text
end

-- JavaScript counts a character outside the basic plane (an emoji) as two.
local function js_length(text)
  local length = utf8.len(text)
  if not length then return math.huge end
  local _, wide = text:gsub("[\xF0-\xF4]", "")
  return length + wide
end

local function cap_string(value, limit)
  local text = trim(value)
  if #text > limit then return text:sub(1, limit) end
  return text
end

local function blank_serial(serial)
  local value = trim(serial)
  if value == "" then return true end
  return value:match("^0+$") ~= nil
end

local function valid_workspace_name(raw)
  local name = trim(raw)
  if name == "" or js_length(name) > MAX_NAME_LENGTH then return false end
  if name:find("[%z\1-\31\127,]") then return false end
  if name:lower():sub(1, 8) == "special:" then return false end
  return true
end

local function valid_key(raw)
  local key = trim(raw)
  if key == "" then return true end
  if #key > MAX_KEY_LENGTH then return false end
  if key:match("^code:[1-9][0-9]*$") then return true end
  return key:match("^[A-Za-z0-9_+-]+$") ~= nil
end

function M.matches(entry, monitor)
  local model = tostring(entry.model or "")
  local description = tostring(monitor.description or "")
  if model == "" or not description:find(model, 1, true) then return false end
  local wanted = tostring(entry.serial or "")
  local serial = tostring(monitor.serial or "")
  if not blank_serial(wanted) then return wanted == serial end
  return blank_serial(serial)
end

local function decode(text)
  if type(text) ~= "string" or #text == 0 or #text > MAX_FILE_BYTES then
    return nil
  end

  local index = 1
  local length = #text

  local function peek()
    if index > length then return "" end
    return text:sub(index, index)
  end

  local function skip()
    while index <= length do
      local char = text:sub(index, index)
      if char ~= " " and char ~= "\t" and char ~= "\n" and char ~= "\r" then break end
      index = index + 1
    end
  end

  local function parse_hex4()
    if index + 3 > length then return nil end
    local hex = text:sub(index, index + 3)
    if not hex:match("^[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]$") then return nil end
    index = index + 4
    return tonumber(hex, 16)
  end

  local function parse_string()
    if peek() ~= "\"" then return false, nil end
    index = index + 1
    local out = {}
    while index <= length do
      local char = text:sub(index, index)
      if char == "\"" then
        index = index + 1
        return true, table.concat(out)
      end
      if char == "\\" then
        index = index + 1
        if index > length then return false, nil end
        local escaped = text:sub(index, index)
        index = index + 1
        local map = {
          ["\""] = "\"",
          ["\\"] = "\\",
          ["/"] = "/",
          b = "\b",
          f = "\f",
          n = "\n",
          r = "\r",
          t = "\t",
        }
        if map[escaped] then
          table.insert(out, map[escaped])
        elseif escaped == "u" then
          local code = parse_hex4()
          if not code then return false, nil end
          if code >= 0xD800 and code <= 0xDBFF then
            if text:sub(index, index + 1) ~= "\\u" then return false, nil end
            index = index + 2
            local low = parse_hex4()
            if not low or low < 0xDC00 or low > 0xDFFF then return false, nil end
            code = 0x10000 + ((code - 0xD800) * 0x400) + (low - 0xDC00)
          elseif code >= 0xDC00 and code <= 0xDFFF then
            return false, nil
          end
          table.insert(out, utf8.char(code))
        else
          return false, nil
        end
      elseif char:byte() < 0x20 then
        return false, nil
      else
        table.insert(out, char)
        index = index + 1
      end
    end
    return false, nil
  end

  local function parse_value(depth)
    if depth > MAX_DEPTH then return false, nil end
    skip()
    if index > length then return false, nil end
    local char = peek()

    if char == "\"" then
      return parse_string()
    end

    if char == "{" then
      index = index + 1
      local object = {}
      skip()
      if peek() == "}" then
        index = index + 1
        return true, object
      end
      while index <= length do
        skip()
        local key_ok, key = parse_string()
        if not key_ok or key == nil then return false, nil end
        skip()
        if peek() ~= ":" then return false, nil end
        index = index + 1
        local val_ok, value = parse_value(depth + 1)
        if not val_ok then return false, nil end
        object[key] = value
        skip()
        local mark = peek()
        if mark == "}" then
          index = index + 1
          return true, object
        elseif mark == "," then
          index = index + 1
        else
          return false, nil
        end
      end
      return false, nil
    end

    if char == "[" then
      index = index + 1
      local array = {}
      skip()
      if peek() == "]" then
        index = index + 1
        return true, array
      end
      while index <= length do
        local val_ok, value = parse_value(depth + 1)
        if not val_ok then return false, nil end
        table.insert(array, value)
        skip()
        local mark = peek()
        if mark == "]" then
          index = index + 1
          return true, array
        elseif mark == "," then
          index = index + 1
        else
          return false, nil
        end
      end
      return false, nil
    end

    if text:sub(index, index + 3) == "true" then
      index = index + 4
      return true, true
    end
    if text:sub(index, index + 4) == "false" then
      index = index + 5
      return true, false
    end
    if text:sub(index, index + 3) == "null" then
      index = index + 4
      return true, nil
    end

    local token = text:match("^-?%d+%.?%d*[eE]?[+%-]?%d*", index)
    if token and token ~= "" then
      local num = tonumber(token)
      if num == nil then return false, nil end
      index = index + #token
      return true, num
    end

    return false, nil
  end

  local ok, value = parse_value(1)
  if not ok or type(value) ~= "table" then return nil end
  skip()
  if index <= length then return nil end
  return value
end

function M.normalize(raw)
  local screens = type(raw) == "table" and type(raw.screens) == "table" and raw.screens or {}
  local taken = {}
  local out = {}
  local screen_limit = math.min(#screens, MAX_SCREENS)
  for s = 1, screen_limit do
    local screen = screens[s]
    if type(screen) == "table" then
      local model = cap_string(screen.model, MAX_MODEL_LENGTH)
      if model ~= "" then
        local names = {}
        local keys = {}
        local list = type(screen.workspaces) == "table" and screen.workspaces or {}
        for i = 1, #list do
          if #names >= MAX_WORKSPACES_PER_SCREEN then break end
          local item = list[i]
          local name, key = "", ""
          if type(item) == "table" then
            name = trim(item.name)
            key = trim(item.key)
          else
            name = trim(item)
          end
          if valid_workspace_name(name) and not taken[name] then
            if not valid_key(key) then key = "" end
            taken[name] = true
            table.insert(names, name)
            table.insert(keys, key)
          end
        end
        local home = trim(screen.home)
        local found = false
        for _, name in ipairs(names) do
          if name == home then found = true end
        end
        if not found then home = names[1] or "" end
        table.insert(out, {
          make = cap_string(screen.make, MAX_MODEL_LENGTH),
          model = model,
          serial = cap_string(screen.serial, MAX_SERIAL_LENGTH),
          connector = cap_string(screen.connector, MAX_KEY_LENGTH),
          home = home,
          names = names,
          keys = keys,
        })
      end
    end
  end
  return out
end

local function group_identity(entry)
  local serial = blank_serial(entry.serial) and "" or trim(entry.serial)
  return tostring(entry.model or "") .. "\0" .. serial
end

local function push_row(rows, name, key, connector, home)
  table.insert(rows, { name = name, key = key or "", connector = connector or "", home = home and true or false })
end

function M.assign(raw, monitors)
  local entries = M.normalize(raw)
  local groups = {}
  local group_by_id = {}

  for _, entry in ipairs(entries) do
    local id = group_identity(entry)
    local group = group_by_id[id]
    if not group then
      group = { entries = {}, monitors = {} }
      group_by_id[id] = group
      table.insert(groups, group)
    end
    table.insert(group.entries, entry)
  end

  for _, monitor in ipairs(monitors or {}) do
    if type(monitor) == "table" and monitor.name and monitor.name ~= "" then
      local best_group = nil
      local best_has_serial = false
      local best_model_len = -1
      for _, group in ipairs(groups) do
        local sample = group.entries[1]
        if M.matches(sample, monitor) then
          local has_serial = not blank_serial(sample.serial)
          local model_len = #sample.model
          if best_group == nil
              or (has_serial and not best_has_serial)
              or (has_serial == best_has_serial and model_len > best_model_len) then
            best_group = group
            best_has_serial = has_serial
            best_model_len = model_len
          end
        end
      end
      if best_group then
        table.insert(best_group.monitors, monitor)
      end
    end
  end

  local rows = {}
  local owner = {}
  local reserved = {}

  local function bind(entry, monitor)
    for index, name in ipairs(entry.names) do
      owner[name] = monitor.name
      push_row(rows, name, entry.keys[index], monitor.name, name == entry.home)
    end
    entry.bound = true
  end

  for _, group in ipairs(groups) do
    if #group.entries == 1 and #group.monitors == 1 then
      bind(group.entries[1], group.monitors[1])
    else
      local used = {}
      for _, entry in ipairs(group.entries) do
        if entry.connector ~= "" then
          for _, monitor in ipairs(group.monitors) do
            if not used[monitor.name] and monitor.name == entry.connector then
              bind(entry, monitor)
              used[monitor.name] = true
              break
            end
          end
        end
      end
    end
  end

  for _, entry in ipairs(entries) do
    for index, name in ipairs(entry.names) do
      reserved[name] = true
      if not owner[name] then
        push_row(rows, name, entry.keys[index], "", name == entry.home)
      end
    end
  end

  return { rows = rows, owner = owner, reserved = reserved }
end

function M.decode(text)
  return decode(text)
end

function M.read(path)
  if type(path) ~= "string" or path == "" then return { screens = {} } end
  local handle = io.open(path, "r")
  if not handle then return { screens = {} } end
  local text = handle:read(MAX_FILE_BYTES + 1)
  handle:close()
  if not text or #text > MAX_FILE_BYTES then return { screens = {} } end
  return decode(text) or { screens = {} }
end

function M.path()
  local config_home = os.getenv("XDG_CONFIG_HOME")
  if not config_home or config_home == "" then
    config_home = (os.getenv("HOME") or "") .. "/.config"
  end
  return config_home .. "/omarchy/berth/layout.json"
end

function M.legacy_path()
  return (os.getenv("HOME") or "") .. "/.config/omarchy/plugins/hamza.berth/layout.json"
end

function M.read_default()
  local override = os.getenv("BERTH_LAYOUT_PATH")
  if override and override ~= "" then
    return M.read(override)
  end
  local primary = M.path()
  local handle = io.open(primary, "r")
  if handle then
    handle:close()
    return M.read(primary)
  end
  return M.read(M.legacy_path())
end

return M

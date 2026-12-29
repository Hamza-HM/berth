-- Same rules as Layout.js. Hyprland's Lua config has no JSON library,
-- so this reader accepts the layout file the bar plugin also reads.

local M = {}

local MAX_SCREENS = 16
local MAX_WORKSPACES_PER_SCREEN = 32
local MAX_NAME_LENGTH = 40
local MAX_KEY_LENGTH = 32
local MAX_MODEL_LENGTH = 160
local MAX_SERIAL_LENGTH = 128
-- The reason for the number is in Reader.js.
local MAX_FILE_BYTES = 1048576
local MAX_DEPTH = 32

-- The same white space as JavaScript's trim(): %s and these Unicode spaces.
local SPACES = {}
for _, code in ipairs({ 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF }) do
  SPACES[utf8.char(code)] = true
end
for code = 0x2000, 0x200A do SPACES[utf8.char(code)] = true end

-- One step per space. A pattern such as "^%s*(.-)%s*$" takes minutes on a long
-- run of spaces, and Hyprland waits for it.
local function trim(value)
  local text = tostring(value or "")
  local first, last = 1, #text
  while first <= last do
    if text:find("^%s", first) then first = first + 1
    elseif SPACES[text:sub(first, first + 1)] then first = first + 2
    elseif SPACES[text:sub(first, first + 2)] then first = first + 3
    else break end
  end
  while first <= last do
    if text:find("^%s", last) then last = last - 1
    elseif SPACES[text:sub(last - 1, last)] then last = last - 2
    elseif SPACES[text:sub(last - 2, last)] then last = last - 3
    else break end
  end
  return text:sub(first, last)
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

-- Prints the layout file, then a dot. Hyprland waits for this and Lua cannot
-- look at a file without opening it, so the shell checks that it is a regular
-- file, or a link to one, within the limit. The read stops one byte past the
-- limit, and after a second: a config load has 1.5 in total. That limit is on
-- head itself, because a killed shell can leave it waiting with the pipe open.
-- The outer one is for a disk that does not answer the checks. The paths come
-- from the environment, never from this text.
local READ = [[exec timeout -s KILL 1.2 sh -c '
  file=$BERTH_LAYOUT_PATH
  if [ -z "$file" ]; then
    file=${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/berth/layout.json
    [ -e "$file" ] || file=$HOME/.config/omarchy/plugins/hamza.berth/layout.json
  fi
  [ -f "$file" ] && [ "$(stat -Lc %s -- "$file")" -le ]] .. MAX_FILE_BYTES .. [[ ] || exit
  timeout -s KILL 1 head -c ]] .. MAX_FILE_BYTES + 1 .. [[ -- "$file" && printf .
' 2>/dev/null]]

-- The layout: BERTH_LAYOUT_PATH if set, else the new file, else the legacy one.
-- A file that cannot be read gives no layout. Hyprland reaps its own children,
-- so the dot, not an exit status, says that the read was complete. An error here
-- would stop the user's own config, so a missing or failing io.popen is caught.
function M.read_default()
  local ok, text = pcall(function()
    local pipe = io.popen(READ, "r")
    local out = pipe:read("a")
    pipe:close()
    return out
  end)
  if not ok or not text or text:sub(-1) ~= "." then return { screens = {} } end
  return decode(text:sub(1, -2)) or { screens = {} }
end

return M

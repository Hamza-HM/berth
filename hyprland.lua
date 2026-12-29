-- Workspace rules and keys. bindings.lua loads this with one guarded dofile.
-- The layout file is the list of names. This file does not name monitors.

local function script_dir()
  local info = debug and debug.getinfo and debug.getinfo(1, "S")
  local source = info and info.source or ""
  if source:sub(1, 1) == "@" then
    local dir = source:sub(2):match("(.*/)")
    if dir then return dir end
  end
  return (os.getenv("HOME") or "") .. "/.config/omarchy/plugins/hamza.berth/"
end

local berth = dofile(script_dir() .. "layout.lua")

local function live_monitors()
  local list = {}
  for _, monitor in ipairs(hl.get_monitors()) do
    table.insert(list, {
      name = monitor.name,
      description = monitor.description or "",
      serial = monitor.serial or "",
    })
  end
  return list
end

-- Read once per config load. A monitor event has 50 ms in Hyprland, too little
-- to wait for a file, and the keys follow the file only on a reload anyway.
local layout = berth.read_default()

local function berth_plan()
  return berth.assign(layout, live_monitors())
end

local function apply_workspace_rules(plan)
  for _, workspace in ipairs(plan.rows) do
    if workspace.connector ~= "" then
      hl.workspace_rule({
        workspace = "name:" .. workspace.name,
        monitor = workspace.connector,
        persistent = true,
        default = workspace.home or false,
      })
    end
  end
end

local function is_omarchy_workspace_key(key)
  local code = tonumber(tostring(key or ""):match("^code:(%d+)$"))
  return code ~= nil and code >= 10 and code <= 19
end

-- Moves the active window by its address, as Omarchy's own move helper does,
-- so a key press and the keybindings menu act on the same window.
local function move_window(id, follow)
  local function run()
    local window = hl.get_active_window and hl.get_active_window() or nil
    if not window or not window.address then return end
    hl.dispatch(hl.dsp.window.move({ workspace = id, follow = follow, window = "address:" .. window.address }))
  end
  if type(o.bind_expressions) == "table" then
    o.bind_expressions[run] = string.format(
      "hl.dispatch(hl.dsp.window.move({ workspace = %q, follow = %s }))",
      id,
      tostring(follow)
    )
  end
  return run
end

local function refresh_rules()
  apply_workspace_rules(berth_plan())
end

local initial = berth_plan()
apply_workspace_rules(initial)
hl.on("monitor.added", refresh_rules)
hl.on("monitor.removed", refresh_rules)

for _, workspace in ipairs(initial.rows) do
  if workspace.key ~= "" then
    local id = "name:" .. workspace.name
    -- Omarchy binds top-row 1-0 (code:10..code:19) across all three combos.
    if is_omarchy_workspace_key(workspace.key) then
      hl.unbind("SUPER + " .. workspace.key)
      hl.unbind("SUPER + SHIFT + " .. workspace.key)
      hl.unbind("SUPER + SHIFT + ALT + " .. workspace.key)
    end
    o.bind("SUPER + " .. workspace.key, "Workspace " .. workspace.name, hl.dsp.focus({ workspace = id }))
    o.bind("SUPER + SHIFT + " .. workspace.key, "Move window to " .. workspace.name, move_window(id, true))
    o.bind(
      "SUPER + SHIFT + ALT + " .. workspace.key,
      "Move window silently to " .. workspace.name,
      move_window(id, false)
    )
  end
end

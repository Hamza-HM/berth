-- Regression tests for hyprland.lua workspace rules and Omarchy keybinding unbinds.

local dir = (arg[0]:match("(.*/)") or "./")
local tmp_layout = os.tmpname()

local layout_json = [[
{
  "screens": [
    {
      "model": "Wide",
      "serial": "SERIAL1",
      "home": "web",
      "workspaces": [
        { "name": "web", "key": "code:10" },
        { "name": "dev", "key": "code:12" },
        { "name": "ops", "key": "code:19" },
        { "name": "chat", "key": "code:87" },
        { "name": "clickonly", "key": "" }
      ]
    }
  ]
}
]]

local f = assert(io.open(tmp_layout, "w"))
f:write(layout_json)
f:close()

_G.test_dispatched = {}
_G.test_active_window = { address = "0xabc" }
local rules = {}
local unbinds = {}
local binds = {}
local hooks = {}

_G.hl = {
  get_monitors = function()
    return {
      { name = "DP-1", description = "Maker Wide SERIAL1", serial = "SERIAL1" },
    }
  end,
  workspace_rule = function(rule)
    table.insert(rules, rule)
  end,
  unbind = function(combo)
    unbinds[combo] = (unbinds[combo] or 0) + 1
  end,
  on = function(event, fn)
    hooks[event] = fn
  end,
  get_active_window = function()
    return _G.test_active_window
  end,
  dispatch = function(action)
    table.insert(_G.test_dispatched, action)
  end,
  dsp = {
    focus = function(spec)
      return { kind = "focus", workspace = spec.workspace }
    end,
    window = {
      move = function(spec)
        return { kind = "move", workspace = spec.workspace, follow = spec.follow, window = spec.window }
      end,
    },
  },
}

_G.o = {
  bind_expressions = {},
  bind = function(combo, desc, action)
    binds[combo] = { desc = desc, action = action }
  end,
}

local real_popen = io.popen
local reads = 0
io.popen = function(command, mode)
  reads = reads + 1
  return real_popen("export BERTH_LAYOUT_PATH=" .. tmp_layout .. "\n" .. command, mode)
end

dofile(dir .. "../hyprland.lua")

os.remove(tmp_layout)

local failed = 0
local function check(condition, message)
  if condition then
    print("ok", message)
    return
  end
  failed = failed + 1
  print("FAIL", message)
end

check(#rules == 5, "all five workspaces receive Hyprland workspace rules")
check(rules[1].workspace == "name:web" and rules[1].monitor == "DP-1" and rules[1].default == true, "home workspace rule sets default=true on matched connector")
check(rules[2].workspace == "name:dev" and rules[2].default == false, "non-home workspace rule sets default=false")

check(type(hooks["monitor.added"]) == "function" and type(hooks["monitor.removed"]) == "function", "monitor hotplug hooks are registered")

-- A callback has 50 ms in Hyprland, so it uses the layout read at load.
rules = {}
hooks["monitor.added"]()
check(#rules == 5 and reads == 1, "a new monitor gets its rules without reading the file again")

-- All top-row keys code:10..code:19 must unbind SUPER, SUPER+SHIFT, and SUPER+SHIFT+ALT.
for _, code in ipairs({ "code:10", "code:12", "code:19" }) do
  check(unbinds["SUPER + " .. code] == 1, "unbinds SUPER + " .. code)
  check(unbinds["SUPER + SHIFT + " .. code] == 1, "unbinds SUPER + SHIFT + " .. code)
  check(unbinds["SUPER + SHIFT + ALT + " .. code] == 1, "unbinds SUPER + SHIFT + ALT + " .. code)
end

-- Numpad keys must NOT emit top-row unbinds.
check(unbinds["SUPER + code:87"] == nil, "does not unbind non-top-row key code:87")

-- Every keyed workspace gets focus, move, and silent move bindings.
local expected = {
  { key = "code:10", ws = "name:web" },
  { key = "code:12", ws = "name:dev" },
  { key = "code:19", ws = "name:ops" },
  { key = "code:87", ws = "name:chat" },
}
for _, item in ipairs(expected) do
  local b_focus = binds["SUPER + " .. item.key]
  local b_move = binds["SUPER + SHIFT + " .. item.key]
  local b_silent = binds["SUPER + SHIFT + ALT + " .. item.key]
  check(b_focus and b_focus.action.kind == "focus" and b_focus.action.workspace == item.ws, "binds focus for " .. item.key)
  check(type(b_move and b_move.action) == "function", "binds move as a function for " .. item.key)
  check(type(b_silent and b_silent.action) == "function", "binds silent move as a function for " .. item.key)
  _G.test_dispatched = {}
  b_move.action()
  local moved = _G.test_dispatched[1]
  check(moved and moved.kind == "move" and moved.workspace == item.ws and moved.follow == true and moved.window == "address:0xabc", "move acts on the active window by address and follows for " .. item.key)
  _G.test_dispatched = {}
  b_silent.action()
  local stayed = _G.test_dispatched[1]
  check(stayed and stayed.kind == "move" and stayed.workspace == item.ws and stayed.follow == false and stayed.window == "address:0xabc", "silent move does not follow for " .. item.key)
  check(type(_G.o.bind_expressions[b_move.action]) == "string", "move registers a keybindings-menu expression for " .. item.key)
end

-- No active window: the move does nothing.
_G.test_active_window = nil
_G.test_dispatched = {}
binds["SUPER + SHIFT + code:10"].action()
check(#_G.test_dispatched == 0, "move without an active window dispatches nothing")

-- Click-only workspace gets no keybindings.
local total_binds = 0
for _ in pairs(binds) do total_binds = total_binds + 1 end
check(total_binds == 12, "click-only workspace receives no keybindings")

if failed > 0 then
  os.exit(1)
end
print("passed")

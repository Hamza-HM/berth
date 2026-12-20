-- Berth. The plugin owns the workspace rules and keys.
local berth = (os.getenv("HOME") or "") .. "/.config/omarchy/plugins/hamza.berth/hyprland.lua"
local berth_file = io.open(berth, "r")
if berth_file then
  berth_file:close()
  dofile(berth)
end

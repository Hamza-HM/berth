local berth = dofile((arg[0]:match("(.*/)") or "./") .. "../layout.lua")

local failed = 0
local function check(condition, message)
  if condition then
    print("ok", message)
    return
  end
  failed = failed + 1
  print("FAIL", message)
end

local layout = {
  screens = {
    {
      model = "Hero",
      serial = "0000000000000",
      home = "ui",
      workspaces = {
        { name = "ui", key = "code:81" },
        { name = "term", key = "code:90" },
      },
    },
    {
      model = "Tall",
      serial = "SERIAL123",
      home = "chat",
      workspaces = { { name = "chat", key = "code:88" } },
    },
  },
}

local live = {
  { name = "DP-9", description = "Maker Hero 0000000000000", serial = "0000000000000" },
  { name = "HDMI-A-1", description = "Maker Tall SERIAL123", serial = "SERIAL123" },
}

local plan = berth.assign(layout, live)
check(plan.owner.term == "DP-9", "a renamed port still receives the matching panel")
check(plan.owner.chat == "HDMI-A-1", "a real serial stays on its panel")
check(plan.reserved.chat == true, "matched names are reserved")

local unplugged = berth.assign(layout, { live[1] })
check(unplugged.owner.chat == nil, "an unplugged panel does not claim a port")
check(unplugged.reserved.chat == true, "an unplugged name stays reserved")

-- Regression: substring model specificity regardless of order (parity with Layout.js).
local sub_a = {
  screens = {
    { model = "Pro", serial = "000", home = "small", workspaces = { { name = "small", key = "code:87" } } },
    { model = "Pro Max", serial = "000", home = "big", workspaces = { { name = "big", key = "code:88" } } },
  },
}
local sub_b = { screens = { sub_a.screens[2], sub_a.screens[1] } }
local sub_live = {
  { name = "DP-1", description = "Vendor Pro 000", serial = "000" },
  { name = "DP-2", description = "Vendor Pro Max 000", serial = "000" },
}
local sub_plan_a = berth.assign(sub_a, sub_live)
local sub_plan_b = berth.assign(sub_b, sub_live)
check(sub_plan_a.owner.small == "DP-1" and sub_plan_a.owner.big == "DP-2", "more specific model wins when shorter model is listed first")
check(sub_plan_b.owner.small == "DP-1" and sub_plan_b.owner.big == "DP-2", "more specific model wins when longer model is listed first")

-- Regression: malformed and truncated JSON must return nil instead of looping or throwing.
local bad_inputs = {
  "",
  "   ",
  "[1",
  "{\"a\":1",
  "{\"a\":",
  "[1,]",
  "{\"a\":1,}",
  "{\"a\":\"unterminated",
  "{} trailing",
  "{\"a\":\"\\z\"}",
  string.rep("[", 40) .. string.rep("]", 40),
}
for _, raw in ipairs(bad_inputs) do
  check(berth.decode(raw) == nil, "malformed JSON returns nil safely: " .. raw:sub(1, 20))
end

-- Regression: unicode escapes (BMP and surrogate pairs) decode cleanly.
local decoded = berth.decode('{"screens":[{"model":"Caf\\u00e9 \\uD83D\\uDE80","serial":"1","workspaces":[{"name":"dev","key":"code:87"}]}]}')
check(decoded ~= nil and decoded.screens[1].model == "Café 🚀", "unicode escapes and surrogate pairs decode to UTF-8")

-- Regression: invalid names and keys are filtered identically to Layout.js.
local dirty = berth.normalize({
  screens = {
    {
      model = "Panel",
      serial = "000",
      workspaces = {
        { name = "ok", key = "code:87" },
        { name = "bad,comma", key = "code:88" },
        { name = "special:scratch", key = "code:89" },
        { name = string.rep("a", 41), key = "code:83" },
        { name = "plain", key = "bad key!" },
      },
    },
  },
})
check(#dirty[1].names == 2 and dirty[1].names[1] == "ok" and dirty[1].names[2] == "plain", "invalid workspace names are dropped")
check(dirty[1].keys[2] == "", "invalid keys are cleared during normalization")

local example_file = assert(io.open((arg[0]:match("(.*/)") or "./") .. "../layout.example.json"))
local example = berth.decode(example_file:read("a"))
example_file:close()
local example_plan = berth.assign(example, {
  { name = "DP-1", description = "Example Maker Panel SERIAL", serial = "SERIAL" },
})
check(example_plan.owner.main == "DP-1", "the example layout binds its home workspace")

-- Same rules as Layout.js (see test/layout.test.js).
local parity = berth.normalize({
  screens = {
    {
      model = "Panel",
      workspaces = {
        "constructor", "__proto__", ("界"):rep(40), ("界"):rep(41), ("🚀"):rep(20), ("🚀"):rep(21), "\u{3000}wide\u{a0}",
      },
    },
  },
})
check(
  table.concat(parity[1].names, ",") == table.concat({ "constructor", "__proto__", ("界"):rep(40), ("🚀"):rep(20), "wide" }, ","),
  "names follow the same limit as JavaScript"
)

-- Trimming matches JavaScript at both ends and leaves the middle alone.
local trimmed = berth.normalize({ screens = { { model = " \t\u{feff}a \u{2003} b\u{1680}\n\u{a0} ", workspaces = { " \u{3000} ", "\u{a0}", "é", "x " } } } })
check(trimmed[1].model == "a \u{2003} b" and table.concat(trimmed[1].names, ",") == "é,x", "spaces are trimmed at the ends only")

-- No way to read the file: no layout, and never an error in the user's config.
local real_io = io
local broken_pipe = { read = function() error("read") end, close = function() end }
for what, fake in pairs({
  ["without io"] = false,
  ["without io.popen"] = {},
  ["when io.popen fails"] = { popen = function() return nil, "no memory" end },
  ["when io.popen throws"] = { popen = function() error("not supported") end },
  ["when the pipe fails"] = { popen = function() return broken_pipe end },
  ["when the pipe is empty"] = { popen = function() return { read = function() end, close = function() end } end },
}) do
  io = fake or nil
  local ok, result = pcall(berth.read_default)
  io = real_io
  check(ok and type(result) == "table" and #result.screens == 0, "there is no layout " .. what)
end

if failed > 0 then
  os.exit(1)
end
print("passed")

// Every read of a file, run for real in a throwaway folder: the command the
// bar and the panel start (Reader.js), and what Hyprland loads (layout.lua).
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawn, spawnSync } = require("child_process")

const root = path.join(__dirname, "..")
const reader = new Function(fs.readFileSync(path.join(root, "Reader.js"), "utf8") + "\nreturn { command, status, MAX_LAYOUT_BYTES, MAX_BINDINGS_BYTES }")()
const layout = new Function(fs.readFileSync(path.join(root, "Layout.js"), "utf8") + "\nreturn { normalize }")()
const lua = process.env.LUA || "lua"

let failed = 0
function check(condition, message) {
  if (condition) {
    console.log("ok", message)
    return
  }
  failed += 1
  console.error("FAIL", message)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "berth-reader-"))
const at = (name) => path.join(dir, name)
const limit = reader.MAX_LAYOUT_BYTES

// A read that hangs is killed after 10 seconds and reports "hung".
function run(command, env) {
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn(command[0], command.slice(1), { env: Object.assign({}, process.env, env), stdio: ["ignore", "pipe", "inherit"], detached: true })
    const chunks = []
    let hung = false
    const guard = setTimeout(() => {
      hung = true
      process.kill(-child.pid, "SIGKILL")
    }, 10000)
    child.stdout.on("data", (chunk) => chunks.push(chunk))
    child.on("close", (code) => {
      clearTimeout(guard)
      done({ code: hung ? "hung" : code, out: Buffer.concat(chunks), ms: Date.now() - started })
    })
  })
}

async function shellRead(file, env, max) {
  const got = await run(reader.command(file, max || limit), env)
  return { status: got.code === "hung" ? "hung" : reader.status(got.code, got.out.length, max || limit), out: got.out, ms: got.ms }
}

// The model of the first screen that Hyprland's side reads, or "none".
const luaScript = 'local b = dofile(arg[1]); local r = b.read_default(); io.write(r.screens[1] and r.screens[1].model or "none")'
fs.writeFileSync(at("read.lua"), luaScript)
async function luaRead(env) {
  const got = await run([lua, at("read.lua"), path.join(root, "layout.lua")], Object.assign({ BERTH_LAYOUT_PATH: "" }, env))
  return { model: got.code === 0 ? got.out.toString() : String(got.code), ms: got.ms }
}

const text = (model) => JSON.stringify({ screens: [{ model: model, workspaces: ["a"] }] })
const padded = (model, size) => text(model) + " ".repeat(size - text(model).length)

// The largest file Layout.js would keep whole: every field at its limit, in
// characters that take the most bytes, each written as \uXXXX.
function largestLayout() {
  const wide = (tag, length) => tag + "界".repeat(length - tag.length)
  const screens = Array.from({ length: 16 }, (_, s) => {
    const names = Array.from({ length: 32 }, (_, i) => wide(s + "-" + i, 40))
    return { make: wide("", 160), model: wide(s + "-", 160), serial: wide("", 128), connector: wide("", 32), home: names[0], workspaces: names.map((name) => ({ name: name, key: "k".repeat(32) })) }
  })
  const kept = layout.normalize({ screens: screens })
  const whole = kept.length === 16 && kept.every((entry, s) => entry.names.length === 32 && entry.model === screens[s].model && entry.keys[31].length === 32)
  const escaped = JSON.stringify({ screens: screens }, null, 2).replace(/"([^"]*)"/g, (_, value) => '"' + Array.from(value, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")).join("") + '"')
  return { whole: whole, bytes: Buffer.byteLength(escaped), same: JSON.stringify(JSON.parse(escaped)) === JSON.stringify({ screens: screens }) }
}

async function main() {
  const largest = largestLayout()
  check(largest.whole && largest.same && limit >= 3 * largest.bytes, "the limit is over three times the largest layout (" + largest.bytes + " bytes)")
  check(reader.MAX_BINDINGS_BYTES > limit, "bindings.lua has its own, larger limit")
  check(Number(/MAX_FILE_BYTES = (\d+)/.exec(fs.readFileSync(path.join(root, "layout.lua"), "utf8"))[1]) === limit, "layout.lua has the same limit")

  fs.writeFileSync(at("normal"), text("Normal"))
  fs.writeFileSync(at("empty"), "")
  fs.writeFileSync(at("exact"), padded("Exact", limit))
  fs.writeFileSync(at("over"), padded("Over", limit + 1))
  fs.symlinkSync("normal", at("link"))
  fs.symlinkSync("nowhere", at("dangling"))
  fs.symlinkSync("/dev/zero", at("zero"))
  fs.mkdirSync(at("folder"))
  spawnSync("mkfifo", [at("fifo")])
  fs.symlinkSync("fifo", at("fifolink"))
  fs.writeFileSync(at("-n $(touch hacked) 'x' \"y\""), text("Odd"))

  const cases = [
    ["normal", "ok", "Normal", "a normal file"], ["link", "ok", "Normal", "a link to a normal file"],
    ["exact", "ok", "Exact", "a file exactly at the limit"], ["over", "unreadable", "none", "a file one byte over the limit"],
    ["fifo", "unreadable", "none", "a FIFO"], ["fifolink", "unreadable", "none", "a link to a FIFO"],
    ["folder", "unreadable", "none", "a folder"], ["zero", "unreadable", "none", "a link to /dev/zero"],
    ["absent", "missing", "none", "a missing file"], ["dangling", "missing", "none", "a link to a missing file"],
    ["empty", "ok", "none", "an empty file"], ["-n $(touch hacked) 'x' \"y\"", "ok", "Odd", "a name full of shell syntax"]
  ]
  if (process.getuid() !== 0) {
    fs.writeFileSync(at("secret"), text("Secret"), { mode: 0o200 })
    cases.push(["secret", "unreadable", "none", "a file without read permission"])
  }
  for (const [name, status, model, what] of cases) {
    const [shell, hypr] = await Promise.all([shellRead(at(name)), luaRead({ BERTH_LAYOUT_PATH: at(name) })])
    check(shell.status === status && shell.ms < 1000, "shell: " + what + " is " + status + ", at once")
    check(status !== "ok" || shell.out.equals(fs.readFileSync(at(name))), "shell: " + what + " arrives byte for byte, or not at all")
    check(hypr.model === model && hypr.ms < 1000, "Hyprland: " + what + " gives " + model + ", at once")
  }
  check(!fs.existsSync(at("hacked")) && !fs.existsSync("hacked"), "no part of a path is run")
  check((await shellRead(at("over"), {}, reader.MAX_BINDINGS_BYTES)).status === "ok", "the larger limit lets the same file through")

  // The file changes between the check and the read.
  fs.mkdirSync(at("grown"))
  fs.writeFileSync(at("grown/stat"), "#!/bin/sh\necho 10\n", { mode: 0o755 })
  const grown = { PATH: at("grown") + ":" + process.env.PATH }
  const [grownShell, grownLua] = await Promise.all([shellRead(at("over"), grown), luaRead(Object.assign({ BERTH_LAYOUT_PATH: at("over") }, grown))])
  check(grownShell.status === "unreadable" && grownShell.out.length === limit + 1, "shell: a file that grew after the check is refused, one byte past the limit")
  check(grownLua.model === "none", "Hyprland: a file that grew after the check is refused")
  fs.mkdirSync(at("swapped"))
  const head = spawnSync("bash", ["-c", "type -P head"]).stdout.toString().trim()
  fs.writeFileSync(at("swapped/head"), '#!/bin/sh\nexec ' + head + ' -c 10 "$BERTH_FIFO"\n', { mode: 0o755 })
  const swapped = { PATH: at("swapped") + ":" + process.env.PATH, BERTH_FIFO: at("fifo") }
  const [swappedShell, swappedLua] = await Promise.all([shellRead(at("normal"), swapped), luaRead(Object.assign({ BERTH_LAYOUT_PATH: at("normal") }, swapped))])
  check(swappedShell.status === "unreadable" && swappedShell.ms < 7000, "shell: a read that blocks after the check is stopped (" + swappedShell.ms + " ms)")
  check(swappedLua.model === "none" && swappedLua.ms < 1500, "Hyprland: a read that blocks after the check is stopped, inside its 1.5 s config limit (" + swappedLua.ms + " ms)")
  // Some timeouts stop only the command they start, not what that command started.
  const timeout = spawnSync("bash", ["-c", "type -P timeout"]).stdout.toString().trim()
  fs.writeFileSync(at("swapped/timeout"), "#!/bin/sh\nexec " + timeout + ' --foreground "$@"\n', { mode: 0o755 })
  const alone = await luaRead(Object.assign({ BERTH_LAYOUT_PATH: at("normal") }, swapped))
  check(alone.model === "none" && alone.ms < 1500, "Hyprland: also where timeout does not stop the children (" + alone.ms + " ms)")

  // Which file Hyprland reads.
  const home = { HOME: at("home"), XDG_CONFIG_HOME: "" }
  const primary = at("home/.config/omarchy/berth")
  const legacy = at("home/.config/omarchy/plugins/hamza.berth")
  fs.mkdirSync(primary, { recursive: true })
  fs.mkdirSync(legacy, { recursive: true })
  check((await luaRead(home)).model === "none", "Hyprland: without any file there is no layout")
  fs.writeFileSync(path.join(legacy, "layout.json"), text("Legacy"))
  check((await luaRead(home)).model === "Legacy", "Hyprland: the legacy file is read while the new one is missing")
  fs.writeFileSync(path.join(primary, "layout.json"), text("Primary"))
  check((await luaRead(home)).model === "Primary", "Hyprland: a file created later is read")
  fs.writeFileSync(path.join(primary, "new"), text("Renamed"))
  fs.renameSync(path.join(primary, "new"), path.join(primary, "layout.json"))
  check((await luaRead(home)).model === "Renamed", "Hyprland: a file replaced by a rename is read")
  fs.rmSync(path.join(primary, "layout.json"))
  spawnSync("mkfifo", [path.join(primary, "layout.json")])
  check((await luaRead(home)).model === "none", "Hyprland: a FIFO in its place does not bring the legacy file back")
  fs.mkdirSync(at("xdg/omarchy/berth"), { recursive: true })
  fs.writeFileSync(at("xdg/omarchy/berth/layout.json"), text("Xdg"))
  check((await luaRead({ HOME: at("home"), XDG_CONFIG_HOME: at("xdg") })).model === "Xdg", "Hyprland: XDG_CONFIG_HOME is followed")

  // Text within the limit that a careless trim or parser would take minutes for.
  const row = (value) => '{"screens":[{"model":"Slow","workspaces":[' + value + "]}]}"
  const slow = {
    "a run of spaces inside a name": row('"x' + " ".repeat(limit - 100) + 'x"'),
    "a name of wide spaces": row('"' + "\u3000".repeat((limit - 100) / 3) + '"'),
    "half a million rows": row("0,".repeat(limit / 2 - 50) + "0")
  }
  for (const what of Object.keys(slow)) {
    fs.writeFileSync(at("slow"), slow[what])
    const got = await luaRead({ BERTH_LAYOUT_PATH: at("slow") })
    check(got.model === "Slow" && got.ms < 1500, "Hyprland: " + what + " is read in time (" + got.ms + " ms)")
  }
}

main().catch((error) => {
  failed += 1
  console.error(error)
}).finally(() => {
  fs.rmSync(dir, { recursive: true, force: true })
  if (failed) {
    console.error(failed + " failed")
    process.exit(1)
  }
  console.log("passed")
})

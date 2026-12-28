// The safe writer, run for real in a throwaway folder.
const fs = require("fs")
const os = require("os")
const path = require("path")
const crypto = require("crypto")
const { spawn, spawnSync } = require("child_process")

const src = fs.readFileSync(path.join(__dirname, "..", "Setup.js"), "utf8")
const setup = new Function(src + "\nreturn { fileWrite, fileToken }")()

let failed = 0
function check(condition, message) {
  if (condition) {
    console.log("ok", message)
    return
  }
  failed += 1
  console.error("FAIL", message)
}

const md5 = (text) => crypto.createHash("md5").update(text).digest("hex")
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "berth-writer-"))
const env = Object.assign({}, process.env, { XDG_RUNTIME_DIR: dir })
const at = (name) => path.join(dir, name)
const read = (name) => fs.readFileSync(at(name), "utf8")
const write = (name, token, text) => spawnSync("bash", ["-c", setup.fileWrite, "berth-write", at(name), token, text], { env: env }).status
const token = (status, text) => setup.fileToken(status, text, md5)

async function run() {
  check(token("ok", "a\n") === md5("a\n") && token("missing", "") === "missing" && token("unreadable", "") === "unreadable", "a token is the hash of what was read, or the state of the file")

  fs.writeFileSync(at("plain"), "old\n")
  check(write("plain", token("ok", "old\n"), "new\n") === 0 && read("plain") === "new\n", "an unchanged file is written")
  check(write("plain", token("ok", "old\n"), "stale\n") === 3 && read("plain") === "new\n", "a file changed since it was read is refused")
  check(write("plain", "missing", "x") === 3 && read("plain") === "new\n", "a file that appeared since is refused")
  check(write("plain", "unreadable", "x") === 3 && write("plain", "unread", "x") === 3 && read("plain") === "new\n", "a file that was never read is refused")

  check(write("sub/dir/fresh", "missing", "a 'quoted' $HOME `x`\n") === 0 && read("sub/dir/fresh") === "a 'quoted' $HOME `x`\n", "a missing file is created with its folder, text untouched")
  check(write("gone", token("ok", "was here"), "x") === 3 && !fs.existsSync(at("gone")), "a file deleted since is refused")
  check(write("gone", "unreadable", "x") === 3 && !fs.existsSync(at("gone")), "a missing file with no known state is refused")

  fs.mkdirSync(at("dotfiles"))
  fs.writeFileSync(at("dotfiles/real"), "old")
  fs.chmodSync(at("dotfiles/real"), 0o640)
  fs.symlinkSync("dotfiles/real", at("link"))
  check(write("link", token("ok", "old"), "new") === 0 && fs.lstatSync(at("link")).isSymbolicLink() && read("dotfiles/real") === "new", "a symlink stays and its target is written")
  check((fs.statSync(at("dotfiles/real")).mode & 0o777) === 0o640, "file permissions stay")
  fs.symlinkSync("dotfiles/later", at("dangling"))
  check(write("dangling", "missing", "made") === 0 && fs.lstatSync(at("dangling")).isSymbolicLink() && read("dotfiles/later") === "made", "a symlink to a missing file creates the target")

  fs.mkdirSync(at("folder"))
  check(write("folder", "missing", "x") !== 0 && fs.readdirSync(at("folder")).length === 0, "a folder in the way is refused")
  if (process.getuid() !== 0) {
    fs.writeFileSync(at("secret"), "mine")
    fs.chmodSync(at("secret"), 0o200)
    check(write("secret", "missing", "x") !== 0 && write("secret", "unreadable", "x") !== 0, "an unreadable file is refused")
    fs.chmodSync(at("secret"), 0o400)
    check(write("secret", token("ok", "mine"), "x") !== 0 && read("secret") === "mine", "a read-only file is refused")
  }
  // Two writers that read the same file, with a rename slow enough to overlap.
  fs.mkdirSync(at("bin"))
  fs.writeFileSync(at("bin/mv"), '#!/bin/bash\nsleep 0.3\nPATH=${PATH#*:} exec mv "$@"\n', { mode: 0o755 })
  const slow = Object.assign({}, env, { PATH: at("bin") + ":" + process.env.PATH })
  const race = (name, token) => Promise.all(["A", "B"].map((text) => new Promise((done) => {
    spawn("bash", ["-c", setup.fileWrite, "berth-write", at(name), token, text], { env: slow }).on("exit", done)
  })))
  fs.writeFileSync(at("shared"), "old")
  check((await race("shared", token("ok", "old"))).sort().join() === "0,3", "of two overlapping writers, one is refused")
  check((await race("first", "missing")).sort().join() === "0,3", "also when the file did not exist")

  delete slow.XDG_RUNTIME_DIR
  check((await race("bare/one", "missing")).sort().join() === "0,3" && fs.readdirSync(at("bare")).length === 2, "without XDG_RUNTIME_DIR the lock is in the target's folder")

  const left = fs.readdirSync(dir, { recursive: true }).filter((name) => String(name).includes(".tmp."))
  check(left.length === 0, "no temporary file is left behind")
}

run().catch((error) => {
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

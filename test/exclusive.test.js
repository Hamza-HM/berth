const fs = require("fs")
const path = require("path")
const src = fs.readFileSync(path.join(__dirname, "..", "Exclusive.js"), "utf8").replace(/^\.pragma library\s*/m, "")
const ex = new Function(src + "\nreturn { claim, release, state: function() { return current } }")()

let failed = 0
function check(condition, message) {
  if (condition) { console.log("ok", message); return }
  failed += 1
  console.error("FAIL", message)
}

function panel(name) {
  return { name, opened: false, closed: 0, close() { this.opened = false; this.closed += 1 } }
}
const a = panel("a")
const b = panel("b")

a.opened = true
ex.claim(a)
check(ex.state() === a && a.closed === 0, "the first panel to open owns the slot")
b.opened = true
ex.claim(b)
check(a.closed === 1 && !a.opened && ex.state() === b, "opening a second panel closes the first")
ex.release(a)
check(ex.state() === b, "a panel that is not the owner cannot release the slot")
ex.release(b)
check(ex.state() === null, "the owner releases the slot on close")
a.closed = 0
a.opened = true
ex.claim(a)
ex.claim(a)
check(a.closed === 0, "claiming twice does not close the panel itself")

if (failed) process.exit(1)
console.log("passed")

// How Berth reads its files. See BoundedFile.qml; layout.lua does the same.

// The largest layout the limits in Layout.js allow is 326,616 bytes: 16 screens
// of 32 workspaces, every field full and every character written as \uXXXX.
// The panel writes such a layout in 134,038 bytes. The rest is room for spacing.
var MAX_LAYOUT_BYTES = 1048576

// bindings.lua is the user's own file and may be of any length. This is about
// 40,000 lines; Omarchy's own is about 1 KB.
var MAX_BINDINGS_BYTES = 4194304

var MISSING = 66

// Prints $1 if it is a regular file, or a link to one, of at most $2 bytes. It
// stops one byte past the limit, so a file that grew since the check shows.
var fileRead = [
  '[[ -e $1 ]] || exit ' + MISSING,
  '[[ -f $1 && $(stat -Lc %s -- "$1") -le $2 ]] || exit 1',
  'exec head -c "$(($2 + 1))" -- "$1"'
].join("\n")

// The time limit is for what the checks cannot see: a file replaced by a FIFO
// after them, or a disk that does not answer.
function command(path, limit) {
  return ["timeout", "-s", "KILL", "5", "bash", "-c", fileRead, "berth-read", path, String(limit)]
}

// "ok", "missing" or "unreadable", from the exit code and the bytes printed.
function status(code, bytes, limit) {
  if (code === MISSING) return "missing"
  return code === 0 && bytes <= limit ? "ok" : "unreadable"
}

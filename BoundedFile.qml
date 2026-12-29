import QtQuick
import Quickshell
import Quickshell.Io
import "Reader.js" as Reader

// One of Berth's files, read at start, on every change and on reload(). The
// shell never opens it: a short process does, within a size and a time limit.
Scope {
  id: root

  required property string path
  required property int limit
  // "unread", "ok", "missing" or "unreadable". text is empty unless "ok".
  property string status: "unread"
  property string text: ""
  property bool changed: false

  signal loaded()

  // Watch first, then read, so a change in between is not lost.
  function reload() {
    settle.stop()
    watcher.reload()
    if (reader.running) changed = true
    else reader.running = true
  }

  Component.onCompleted: reload()

  // Only watches. FileView reads the whole file by itself unless preload is
  // off and nothing asks for its text; its reload() then just renews the watch,
  // which a file replaced by a rename needs.
  FileView {
    id: watcher
    path: root.path
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: root.reload()
  }

  // The watch above needs the folder to exist, and follows a link to its target.
  // This one sees the folder created and the link replaced, and anything else
  // that changes in the folder.
  FileView {
    path: root.path.replace(/\/[^\/]*$/, "")
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: if (!settle.running) settle.start()
  }

  // Once per folder change, never by itself: a save makes a temporary file and
  // then renames it, and one read after both is enough.
  Timer {
    id: settle
    interval: 50
    onTriggered: root.reload()
  }

  Process {
    id: reader
    command: Reader.command(root.path, root.limit)
    stdout: StdioCollector { id: output }
    // The output is complete by now: Process ends the stream before this signal.
    onExited: function(code) {
      root.status = Reader.status(code, output.data.byteLength, root.limit)
      root.text = root.status === "ok" ? output.text : ""
      root.loaded()
      if (!root.changed) return
      root.changed = false
      reader.running = true
    }
  }
}

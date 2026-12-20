.pragma library

// Every bar builds its own copy of the widget, and the companion button hosts
// another, so several setup panels can exist in one shell. Only one may be open:
// they all read and write the same layout file.
var current = null

function claim(panel) {
  var previous = current
  current = panel
  if (previous && previous !== panel && previous.opened) previous.close()
}

function release(panel) {
  if (current === panel) current = null
}

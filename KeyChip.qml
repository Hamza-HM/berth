import QtQuick
import QtQuick.Controls
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// The key of one workspace, drawn as a keycap. Click it (or Tab to it) and the
// next key pressed is assigned; the owner handles the key itself through
// Keys.onPressed. This item only paints the states.
BorderSurface {
  id: root

  property string label: ""
  // Shown while the chip waits for a key.
  property string captureLabel: ""
  property string tooltipText: ""
  property bool assigned: false
  property color foreground: Commons.Color.foreground
  property color accent: Commons.Color.accent

  signal activated()

  readonly property bool capturing: activeFocus
  readonly property bool hot: hover.hovered

  activeFocusOnTab: true
  radius: Style.cornerRadius
  implicitHeight: Style.space(26)
  implicitWidth: Style.space(92)

  color: capturing ? Util.alpha(accent, 0.16)
    : hot ? Util.alpha(foreground, 0.13)
    : Util.alpha(foreground, assigned ? 0.08 : 0.04)
  borderSpec: capturing ? Border.flat(accent, 1)
    : Border.flat(Util.alpha(foreground, assigned ? 0.22 : 0.12), 1)

  Behavior on color { ColorAnimation { duration: Style.duration(120) } }

  HoverHandler {
    id: hover
    cursorShape: Qt.PointingHandCursor
  }

  TapHandler {
    onTapped: {
      root.forceActiveFocus()
      root.activated()
    }
  }

  ToolTip {
    visible: root.tooltipText !== "" && hover.hovered && !root.capturing
    text: root.tooltipText
    delay: 500
    padding: 0
    background: BorderSurface {
      color: Commons.Color.tooltip.background
      borderSpec: Border.flat(Commons.Color.tooltip.border, Math.max(1, Style.normalBorderWidth))
      radius: 0
    }
    contentItem: PlainText {
      text: root.tooltipText
      color: Commons.Color.tooltip.text
      font.pixelSize: Style.font.bodySmall
      leftPadding: Style.spacing.controlPaddingX
      rightPadding: Style.spacing.controlPaddingX
      topPadding: Style.spacing.controlPaddingY
      bottomPadding: Style.spacing.controlPaddingY
    }
  }

  PlainText {
    anchors.fill: parent
    anchors.leftMargin: Style.space(6)
    anchors.rightMargin: Style.space(6)
    horizontalAlignment: Text.AlignHCenter
    verticalAlignment: Text.AlignVCenter
    elide: Text.ElideRight
    text: root.capturing ? root.captureLabel : root.label
    color: root.capturing ? root.accent : (root.assigned ? root.foreground : Qt.darker(root.foreground, 1.45))
    font.pixelSize: Style.font.caption
    font.bold: root.assigned && !root.capturing
  }
}

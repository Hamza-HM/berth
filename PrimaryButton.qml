import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// The one filled button of the panel. The label colour is whichever of the
// theme's background and foreground reads better on the accent.
BorderSurface {
  id: root

  property string text: ""
  property string iconText: ""
  property bool spinning: false
  property color accent: Commons.Color.accent

  signal clicked()

  readonly property real _accentLuma: Util.luminance(accent)
  readonly property color labelColor: Math.abs(Util.luminance(Commons.Color.background) - _accentLuma)
    >= Math.abs(Util.luminance(Commons.Color.foreground) - _accentLuma)
    ? Commons.Color.background : Commons.Color.foreground
  readonly property bool hot: hover.hovered || activeFocus

  activeFocusOnTab: true
  radius: Style.cornerRadius
  implicitHeight: Style.space(30)
  implicitWidth: Math.max(Style.space(104), content.implicitWidth + Style.space(28))
  scale: press.pressed ? 0.97 : 1
  color: enabled ? Util.mix(accent, labelColor, hot ? 0.14 : 0) : Util.alpha(accent, 0.4)
  borderSpec: activeFocus ? Border.flat(Commons.Color.foreground, 1) : Border.none()

  Behavior on color { ColorAnimation { duration: Style.duration(120) } }
  Behavior on scale {
    NumberAnimation {
      duration: Style.duration(160)
      easing.type: Easing.Bezier
      easing.bezierCurve: Style.easeOut
    }
  }

  Keys.onReturnPressed: if (enabled) root.clicked()
  Keys.onEnterPressed: if (enabled) root.clicked()
  Keys.onSpacePressed: if (enabled) root.clicked()

  HoverHandler {
    id: hover
    cursorShape: Qt.PointingHandCursor
  }

  TapHandler {
    id: press
    onTapped: if (root.enabled) root.clicked()
  }

  Row {
    id: content
    anchors.centerIn: parent
    spacing: Style.space(6)

    PlainText {
      id: glyph
      visible: root.iconText !== ""
      anchors.verticalCenter: parent.verticalCenter
      text: root.iconText
      color: root.labelColor
      font.pixelSize: Style.font.body
      transformOrigin: Item.Center

      RotationAnimation on rotation {
        from: 0
        to: 360
        duration: Style.duration(900)
        loops: Animation.Infinite
        running: root.spinning && !Style.reduceMotion
        onRunningChanged: if (!running) glyph.rotation = 0
      }
    }

    PlainText {
      anchors.verticalCenter: parent.verticalCenter
      text: root.text
      color: root.labelColor
      font.pixelSize: Style.font.body
      font.bold: true
    }
  }
}

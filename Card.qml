import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// A quiet grouping surface: a faint fill and hairline border that follow the
// theme's corner radius. Children go inside; the card sizes itself to them.
BorderSurface {
  id: root

  property color foreground: Commons.Color.foreground
  // Tints the hairline, for a notice card (for example the urgent colour).
  property color edge: foreground
  property real edgeAlpha: 0.14
  default property alias content: inner.data

  padding: Style.space(10)
  radius: Style.cornerRadius
  color: Util.alpha(foreground, 0.045)
  borderSpec: Border.flat(Util.alpha(edge, edgeAlpha), 1)

  implicitWidth: inner.implicitWidth + leftPadding + rightPadding + borderLeft + borderRight
  implicitHeight: inner.implicitHeight + topPadding + bottomPadding + borderTop + borderBottom

  // Assigned to `data` explicitly: inside this file a plain child would land
  // in the default `content` alias, which points at this very column.
  data: [
    Column {
      id: inner
      x: root.contentLeftInset
      y: root.contentTopInset
      width: root.width - root.contentLeftInset - root.contentRightInset
      spacing: Style.space(8)
    }
  ]
}

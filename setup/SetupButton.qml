import QtQuick
import Quickshell
import qs.Commons as Commons
import qs.Ui

// Companion bar widget: an edit icon that can sit anywhere on the bar
// (for example the far end of the right section). It hosts its own copy of
// the Berth setup panel, loaded from the hamza.berth plugin.
BarWidget {
  id: root
  moduleName: "hamza.berth.setup"

  readonly property string berthDir: Quickshell.env("HOME") + "/.config/omarchy/plugins/hamza.berth"

  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false
  readonly property bool popoutSwitchClosing: panelLoader.item ? panelLoader.item.popoutSwitchClosing === true : false
  readonly property Item openPanelIndicatorItem: editButton

  Commons.Translations {
    id: strings
    directory: "file://" + root.berthDir + "/i18n"
  }

  function open() {
    if (panelLoader.item && panelLoader.item.open) panelLoader.item.open()
  }

  function close() {
    if (panelLoader.item && panelLoader.item.close) panelLoader.item.close()
  }

  function togglePanel() {
    if (panelLoader.item && panelLoader.item.toggle) panelLoader.item.toggle()
  }

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    if ("bar" in target) target.bar = root.bar
    if ("anchorItem" in target) target.anchorItem = editButton
    if ("hostWidget" in target) target.hostWidget = root
  }

  onBarChanged: injectPanel()

  implicitWidth: editButton.implicitWidth
  implicitHeight: editButton.implicitHeight

  Loader {
    id: panelLoader
    active: true
    source: "file://" + root.berthDir + "/SetupPanel.qml"
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  BarIconButton {
    id: editButton
    bar: root.bar
    text: "\u{F03EB}"
    tooltipText: strings.t("widget.editTooltip")
    slotSize: root.barSize
    onPressed: function() { root.togglePanel() }
  }
}

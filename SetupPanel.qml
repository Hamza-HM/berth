import QtQuick
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Layout.js" as Layout
import "Setup.js" as Setup

Panel {
  id: root
  moduleName: "hamza.berth"
  manageIpc: false

  property var anchorItem: null
  property var hostWidget: null
  property var sections: []
  property var layoutScreens: []
  property bool hasPrimaryLayout: false
  property string primaryLayoutText: ""
  property string legacyLayoutText: ""
  property string bindingsText: ""
  property string noticeKey: ""
  property var noticeArgs: []
  property bool noticeIsError: false
  property bool confirming: false
  property bool saving: false
  property bool savedFlash: false
  property bool dirty: false
  property string reloadReason: ""
  property var flashScreen: null
  property int editRevision: 0
  property int activeInputCount: 0

  Commons.Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  readonly property string configHome: Quickshell.env("XDG_CONFIG_HOME") || (Quickshell.env("HOME") + "/.config")
  readonly property string layoutPath: configHome + "/omarchy/berth/layout.json"
  readonly property string legacyLayoutPath: Quickshell.env("HOME") + "/.config/omarchy/plugins/hamza.berth/layout.json"
  readonly property string fileWrite: "dir=${1%/*}; mkdir -p -- \"$dir\" || exit 1; tmp=$(mktemp \"${1}.tmp.XXXXXX\") || exit 1; if printf '%s' \"$2\" > \"$tmp\" && mv -- \"$tmp\" \"$1\"; then exit 0; else rm -f -- \"$tmp\"; exit 1; fi"
  readonly property string bindingsPath: Quickshell.env("HOME") + "/.config/hypr/bindings.lua"
  readonly property bool bindingsReady: Setup.bindingsInstalled(bindingsText)
  readonly property color ink: bar ? bar.foreground : Commons.Color.foreground
  readonly property color quiet: Qt.darker(ink, 1.45)

  readonly property string noticeText: {
    if (noticeKey === "") return bindingsReady ? strings.t("setup.bindingsReady") : ""
    var out = strings.t(noticeKey)
    var args = noticeArgs || []
    for (var i = 0; i < args.length; i++) {
      var arg = args[i]
      if (arg && typeof arg === "object") {
        if (arg.kind === "key") arg = formatKeyLabel(arg.value)
        else if (arg.kind === "number") arg = Commons.I18n.formatNumber(arg.value)
        else if (arg.kind === "t") arg = strings.t(arg.key)
      }
      out = out.arg(String(arg))
    }
    return out
  }

  onOpenedChanged: {
    if (!opened) activeInputCount = 0
  }

  function formatKeyLabel(key) {
    return Setup.keyLabel(key, strings.t("setup.numpad"), strings.t("setup.clickOnly"))
  }

  function setNotice(key, args, isError) {
    noticeKey = key || ""
    noticeArgs = args || []
    noticeIsError = !!isError
  }

  function clearNotice() {
    noticeKey = ""
    noticeArgs = []
    noticeIsError = false
  }

  function showSetupError(result) {
    if (!result || result.ok) return
    var code = String(result.error || "")
    if (code === "pressKey") {
      setNotice("error.pressKey", [], true)
    } else if (code === "keyInUse") {
      var owner = result.name ? String(result.name) : { kind: "t", key: "setup.anotherWorkspace" }
      setNotice("error.keyInUse", [{ kind: "key", value: result.key }, owner], true)
    } else if (code === "rowMissing") {
      setNotice("error.rowMissing", [], true)
    } else if (code === "duplicateName") {
      setNotice("error.duplicateName", [String(result.name || "")], true)
    } else if (code === "nameTooLong") {
      setNotice("error.nameTooLong", [{ kind: "number", value: result.max }], true)
    } else if (code === "invalidName") {
      setNotice("error.invalidName", [], true)
    } else if (code === "reservedName") {
      setNotice("error.reservedName", [], true)
    } else if (code === "invalidKey") {
      setNotice("error.invalidKey", [], true)
    } else if (code === "tooManyWorkspaces") {
      setNotice("error.tooManyWorkspaces", [{ kind: "number", value: result.max }], true)
    } else if (code === "tooManyScreens") {
      setNotice("error.tooManyScreens", [{ kind: "number", value: result.max }], true)
    } else {
      setNotice("error.saveFailed", [], true)
    }
  }

  function open() {
    dirty = false
    activeInputCount = 0
    reloadDraft()
    clearNotice()
    savedFlash = false
    confirming = false
    controller.show()
  }

  function liveMonitors() {
    var list = []
    var values = Hyprland.monitors.values
    for (var i = 0; i < values.length; i++) {
      var monitor = values[i]
      if (!monitor) continue
      var ipc = monitor.lastIpcObject || {}
      list.push({
        name: String(monitor.name || ipc.name || ""),
        description: String(ipc.description || ""),
        make: String(ipc.make || ""),
        model: String(ipc.model || ""),
        serial: String(ipc.serial || ""),
        x: Number(ipc.x || 0),
        y: Number(ipc.y || 0)
      })
    }
    return list
  }

  function reloadDraft() {
    sections = Setup.draft(Layout.normalize({ screens: layoutScreens }), liveMonitors(), Layout.matches)
    dirty = false
  }

  function flash(connector) {
    var screens = Quickshell.screens || []
    flashScreen = null
    for (var i = 0; i < screens.length; i++) {
      if (String(screens[i].name || "") === String(connector || "")) {
        flashScreen = screens[i]
        break
      }
    }
    if (flashScreen) flashTimer.restart()
  }

  function commit() {
    if (saving || layoutWrite.running) return
    var result = Setup.save(sections, Layout.normalize({ screens: layoutScreens }), liveMonitors(), Layout.matches)
    if (!result.ok) {
      showSetupError(result)
      return
    }
    saving = true
    savedFlash = false
    clearNotice()
    layoutWrite.payload = JSON.stringify(result.layout, null, 2) + "\n"
    layoutWrite.running = true
  }

  function finishSave(code) {
    if (code !== 0) {
      saving = false
      setNotice("error.saveFailed", [], true)
      return
    }
    hasPrimaryLayout = true
    primaryLayoutText = layoutWrite.payload
    applyEffectiveLayout()
    reloadDraft()
    if (bindingsReady) {
      reloadReason = "save"
      reloadHypr.running = true
      return
    }
    markSaved()
  }

  function markSaved() {
    saving = false
    clearNotice()
    savedFlash = true
    savedTimer.restart()
  }

  function installBindings() {
    if (bindingsWrite.running) return
    bindingsWrite.payload = Setup.withBindings(bindingsText)
    bindingsWrite.running = true
  }

  function applyEffectiveLayout() {
    var raw = hasPrimaryLayout ? primaryLayoutText : legacyLayoutText
    var parsed
    try {
      parsed = JSON.parse(String(raw || ""))
    } catch (e) {
      parsed = null
    }
    layoutScreens = parsed && Array.isArray(parsed.screens) ? parsed.screens : []
  }

  FileView {
    id: layoutFile
    path: root.layoutPath
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      root.hasPrimaryLayout = true
      root.primaryLayoutText = String(text() || "")
      root.applyEffectiveLayout()
      if (root.opened && !root.dirty) root.reloadDraft()
    }
    onLoadFailed: {
      root.hasPrimaryLayout = false
      root.primaryLayoutText = ""
      root.applyEffectiveLayout()
      if (root.opened && !root.dirty) root.reloadDraft()
    }
  }

  FileView {
    id: legacyLayoutFile
    path: root.legacyLayoutPath
    watchChanges: false
    printErrors: false
    onLoaded: {
      root.legacyLayoutText = String(text() || "")
      if (!root.hasPrimaryLayout) {
        root.applyEffectiveLayout()
        if (root.opened && !root.dirty) root.reloadDraft()
      }
    }
    onLoadFailed: root.legacyLayoutText = ""
  }

  FileView {
    id: bindingsFile
    path: root.bindingsPath
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.bindingsText = String(text() || "")
    onLoadFailed: root.bindingsText = ""
  }

  Process {
    id: layoutWrite
    property string payload: ""
    command: ["bash", "-c", root.fileWrite, "berth-write", root.layoutPath, payload]
    onExited: function(code) { root.finishSave(code) }
  }

  Process {
    id: bindingsWrite
    property string payload: ""
    command: ["bash", "-c", root.fileWrite, "berth-write", root.bindingsPath, payload]
    onExited: function(code) {
      root.confirming = false
      if (code !== 0) {
        root.setNotice("error.bindingsFailed", [], true)
        return
      }
      root.bindingsText = bindingsWrite.payload
      root.setNotice("notice.bindingsAdded", [], false)
      root.reloadReason = "bindings"
      reloadHypr.running = true
    }
  }

  Process {
    id: reloadHypr
    command: ["hyprctl", "reload"]
    onExited: function(code) {
      var reason = root.reloadReason
      root.reloadReason = ""
      if (reason === "save") {
        if (code !== 0) {
          root.saving = false
          root.setNotice("error.reloadAfterSaveFailed", [], true)
          return
        }
        root.markSaved()
      } else if (reason === "bindings" && code !== 0) {
        root.setNotice("error.reloadAfterBindingsFailed", [], true)
      }
    }
  }

  Timer {
    id: savedTimer
    interval: 1200
    repeat: false
    onTriggered: root.savedFlash = false
  }

  Timer {
    id: flashTimer
    interval: 700
    repeat: false
    onTriggered: root.flashScreen = null
  }

  PanelWindow {
    visible: root.flashScreen !== null
    screen: root.flashScreen
    exclusionMode: ExclusionMode.Ignore
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
    color: "transparent"
    // Empty input region, so the outline does not take clicks.
    mask: Region {}
    anchors.top: true
    anchors.left: true
    anchors.right: true
    anchors.bottom: true

    Rectangle {
      anchors.fill: parent
      anchors.margins: Style.space(10)
      color: "transparent"
      radius: Style.space(12)
      border.width: Math.max(2, Style.space(3))
      border.color: Commons.Color.accent
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root.hostWidget || root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(420))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight, Style.space(560))

    content: PanelKeyCatcher {
      id: keyCatcher
      implicitHeight: editor.implicitHeight
      anchors.fill: parent
      blocked: root.activeInputCount > 0
      onCloseRequested: root.close()

      Flickable {
        id: scroll
        anchors.fill: parent
        contentWidth: width
        contentHeight: editor.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        interactive: contentHeight > height

        Column {
          id: editor
          width: scroll.width
          spacing: Style.space(14)

          Column {
            width: parent.width
            spacing: Style.space(4)

            PlainText {
              text: strings.t("setup.title")
              color: root.ink
              font.pixelSize: Style.font.title
            }
            PlainText {
              width: parent.width
              wrapMode: Text.WordWrap
              text: strings.t("setup.subtitle")
              color: root.quiet
              font.pixelSize: Style.font.bodySmall
            }
          }

          PlainText {
            visible: root.sections.length === 0
            width: parent.width
            wrapMode: Text.WordWrap
            text: strings.t("setup.noScreens")
            color: root.ink
            font.pixelSize: Style.font.body
          }

          Repeater {
            model: root.sections

            Column {
              id: sectionBox
              required property var modelData
              required property int index
              width: editor.width
              spacing: Style.space(6)

              PanelSeparator {
                visible: sectionBox.index > 0
                foreground: root.ink
              }

              Item {
                width: parent.width
                height: Math.max(screenTitle.implicitHeight, showButton.implicitHeight)

                PanelSectionHeader {
                  id: screenTitle
                  text: sectionBox.modelData.model || strings.t("setup.defaultScreen")
                  foreground: root.ink
                  anchors.left: parent.left
                  anchors.verticalCenter: parent.verticalCenter
                }

                Button {
                  id: showButton
                  anchors.right: parent.right
                  anchors.verticalCenter: parent.verticalCenter
                  text: strings.t("setup.show")
                  fontSize: Style.font.bodySmall
                  foreground: root.quiet
                  verticalPadding: 0
                  horizontalPadding: Style.space(4)
                  focusable: true
                  onClicked: root.flash(sectionBox.modelData.connector)
                }
              }

              PlainText {
                visible: sectionBox.modelData.twin
                text: strings.t("setup.sameModel")
                color: root.quiet
                font.pixelSize: Style.font.caption
              }

              Repeater {
                model: sectionBox.modelData.workspaces

                Row {
                  id: nameRow
                  required property var modelData
                  required property int index
                  width: sectionBox.width
                  spacing: Style.space(6)

                  TextField {
                    id: nameField
                    width: nameRow.width - keyText.width - homeButton.width - removeButton.width - nameRow.spacing * 3
                    text: nameRow.modelData.name
                    placeholderText: strings.t("setup.namePlaceholder")
                    foreground: root.ink
                    verticalPadding: Style.space(4)
                    maximumLength: 40
                    onActiveFocusChanged: root.activeInputCount = Math.max(0, root.activeInputCount + (activeFocus ? 1 : -1))
                    Component.onDestruction: if (activeFocus) root.activeInputCount = Math.max(0, root.activeInputCount - 1)
                    Keys.onEscapePressed: root.close()
                    onTextEdited: nameField.keepName()
                    onEditingFinished: nameField.keepName()
                    function keepName() {
                      var rows = root.sections[sectionBox.index] && root.sections[sectionBox.index].workspaces
                      if (rows && rows[nameRow.index]) rows[nameRow.index].name = text
                      root.dirty = true
                      root.editRevision += 1
                    }
                  }

                  Item {
                    id: keyText
                    readonly property string assignedKey: {
                      var bump = root.editRevision
                      return Setup.rowKey(root.sections, sectionBox.index, nameRow.index)
                    }
                    readonly property string label: root.formatKeyLabel(assignedKey)
                    width: Style.space(88)
                    height: nameField.implicitHeight
                    anchors.verticalCenter: parent.verticalCenter
                    activeFocusOnTab: true
                    onActiveFocusChanged: root.activeInputCount = Math.max(0, root.activeInputCount + (activeFocus ? 1 : -1))
                    Component.onDestruction: if (activeFocus) root.activeInputCount = Math.max(0, root.activeInputCount - 1)

                    PlainText {
                      anchors.fill: parent
                      horizontalAlignment: LayoutMirroring.enabled ? Text.AlignLeft : Text.AlignRight
                      verticalAlignment: Text.AlignVCenter
                      text: keyText.activeFocus
                        ? strings.t("setup.pressKey")
                        : (keyText.assignedKey !== "" ? keyText.label : strings.t("setup.setKey"))
                      color: keyText.activeFocus ? root.ink : root.quiet
                      font.pixelSize: Style.font.caption
                      elide: Text.ElideRight
                    }

                    MouseArea {
                      anchors.fill: parent
                      cursorShape: Qt.PointingHandCursor
                      onClicked: keyText.forceActiveFocus()
                    }

                    Keys.onPressed: function(event) {
                      if (event.key === Qt.Key_Escape) {
                        keyText.focus = false
                        event.accepted = true
                        return
                      }
                      var key = Setup.keyFromScan(event.nativeScanCode, event.key)
                      if (!key) {
                        event.accepted = true
                        return
                      }
                      nameField.keepName()
                      var result = Setup.setRowKey(root.sections, sectionBox.index, nameRow.index, key)
                      if (!result.ok) {
                        root.showSetupError(result)
                      } else {
                        var rows = root.sections[sectionBox.index] && root.sections[sectionBox.index].workspaces
                        if (rows && rows[nameRow.index]) rows[nameRow.index].key = key
                        root.dirty = true
                        root.editRevision += 1
                        root.setNotice("notice.keyPendingSave", [{ kind: "key", value: key }], false)
                      }
                      keyText.focus = false
                      event.accepted = true
                    }
                  }

                  PanelActionButton {
                    id: homeButton
                    readonly property bool marked: {
                      var bump = root.editRevision
                      return sectionBox.modelData.homeIndex === nameRow.index
                    }
                    anchors.verticalCenter: parent.verticalCenter
                    iconText: marked ? "●" : "○"
                    tooltipText: strings.t("setup.homeTooltip")
                    foreground: marked ? root.ink : root.quiet
                    hoverColor: root.ink
                    focusable: true
                    onClicked: {
                      root.dirty = true
                      root.sections = Setup.setHome(root.sections, sectionBox.index, nameRow.index)
                    }
                  }

                  PanelActionButton {
                    id: removeButton
                    anchors.verticalCenter: parent.verticalCenter
                    iconText: "–"
                    tooltipText: strings.t("setup.removeTooltip")
                    foreground: root.ink
                    focusable: true
                    onClicked: {
                      root.dirty = true
                      root.sections = Setup.removeWorkspace(root.sections, sectionBox.index, nameRow.index)
                    }
                  }
                }
              }

              Button {
                text: strings.t("setup.addWorkspace")
                fontSize: Style.font.bodySmall
                foreground: root.quiet
                verticalPadding: Style.space(2)
                focusable: true
                onClicked: {
                  root.dirty = true
                  root.sections = Setup.addWorkspace(root.sections, sectionBox.index)
                }
              }
            }
          }

          Button {
            readonly property string label: root.saving
              ? strings.t("setup.saving")
              : (root.savedFlash ? strings.t("setup.saved") : strings.t("setup.save"))
            width: Style.space(112)
            text: label
            iconText: root.saving ? "\uf110" : ""
            iconSize: fontSize
            iconSpinning: root.saving
            bordered: true
            focusable: true
            onClicked: root.commit()
          }

          PlainText {
            width: parent.width
            wrapMode: Text.WordWrap
            text: root.noticeText
            visible: text !== ""
            color: root.noticeIsError ? Commons.Color.urgent : root.quiet
            font.pixelSize: Style.font.caption
          }

          Button {
            visible: !root.bindingsReady && !root.confirming
            text: strings.t("setup.addBindings")
            fontSize: Style.font.bodySmall
            foreground: root.quiet
            verticalPadding: Style.space(2)
            focusable: true
            onClicked: root.confirming = true
          }

          Column {
            visible: root.confirming
            width: parent.width
            spacing: Style.space(8)

            PlainText {
              width: parent.width
              wrapMode: Text.WordWrap
              text: strings.t("setup.bindingsConfirm")
              color: root.ink
              font.pixelSize: Style.font.bodySmall
            }

            Row {
              spacing: Style.space(8)

              Button {
                text: strings.t("setup.confirmAdd")
                fontSize: Style.font.bodySmall
                foreground: root.ink
                verticalPadding: Style.space(2)
                focusable: true
                onClicked: root.installBindings()
              }
              Button {
                text: strings.t("setup.cancel")
                fontSize: Style.font.bodySmall
                foreground: root.quiet
                verticalPadding: Style.space(2)
                focusable: true
                onClicked: root.confirming = false
              }
            }
          }
        }
      }
    }
  }
}

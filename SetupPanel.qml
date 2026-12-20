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
import "Exclusive.js" as Exclusive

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
  // Connector name of the screen being identified, or "" for none.
  property string flashName: ""
  property int editRevision: 0
  property int activeInputCount: 0
  // `hyprctl -j binds`, read when the panel opens and after a save.
  property var liveBinds: []
  // Workspace names when the draft was loaded, to spot a rename or removal.
  property var baselineNames: []
  // The orphan warning the user has already seen, so a second Save goes through.
  property string confirmedOrphans: ""
  property int verifyAttempts: 0
  property var pendingLayout: null
  // Keys held by screens that are not connected right now.
  readonly property var reservedKeyMap: {
    var bump = editRevision
    var held = Setup.reservedKeys(Layout.normalize({ screens: layoutScreens }), sections, liveMonitors(), Layout.matches)
    // Keys the panel would fill in by itself must not land on another bind.
    var taken = Setup.blockedKeys(liveBinds, berthNames())
    for (var key in taken) if (!(key in held)) held[key] = taken[key]
    return held
  }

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
    if (opened) {
      Exclusive.claim(root)
    } else {
      activeInputCount = 0
      Exclusive.release(root)
    }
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
    confirmedOrphans = ""
    refreshBinds("refresh")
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
    baselineNames = Setup.namesOf(sections)
    dirty = false
  }

  // Every workspace name Berth has bound or is about to bind.
  function berthNames() {
    var names = Setup.namesOf(sections)
    var screens = Layout.normalize({ screens: layoutScreens })
    for (var i = 0; i < screens.length; i++) {
      for (var n = 0; n < screens[i].names.length; n++) {
        if (names.indexOf(screens[i].names[n]) === -1) names.push(screens[i].names[n])
      }
    }
    return names
  }

  function refreshBinds(purpose) {
    if (bindsProc.running) {
      // A read already under way answers a verify too; the retry covers stale data.
      if (purpose === "verify") bindsProc.purpose = "verify"
      return
    }
    bindsProc.purpose = purpose || "refresh"
    bindsProc.running = true
  }

  function flash(connector) {
    var name = String(connector || "")
    var screens = Quickshell.screens || []
    flashName = ""
    for (var i = 0; i < screens.length; i++) {
      if (String(screens[i].name || "") === name) {
        flashName = name
        break
      }
    }
    if (flashName !== "") flashTimer.restart()
  }

  function commit() {
    if (saving || layoutWrite.running || clientsProc.running) return
    var result = Setup.save(sections, Layout.normalize({ screens: layoutScreens }), liveMonitors(), Layout.matches, Setup.blockedKeys(liveBinds, berthNames()))
    if (!result.ok) {
      showSetupError(result)
      return
    }
    pendingLayout = result.layout
    saving = true
    savedFlash = false
    clearNotice()
    // A renamed or removed workspace may still hold windows: look first.
    clientsProc.running = true
  }

  function afterClients(text) {
    var clients = []
    try {
      var parsed = JSON.parse(String(text || ""))
      if (Array.isArray(parsed)) clients = parsed
    } catch (e) {
      clients = []
    }
    var orphans = Setup.orphanedWorkspaces(baselineNames, sections, clients)
    var signature = orphans.map(function(o) { return o.name }).join("|")
    if (orphans.length > 0 && signature !== confirmedOrphans) {
      confirmedOrphans = signature
      saving = false
      pendingLayout = null
      var parts = []
      for (var i = 0; i < orphans.length; i++) parts.push(orphans[i].name + " (" + orphans[i].count + ")")
      setNotice("notice.orphans", [parts.join(", ")], true)
      return
    }
    confirmedOrphans = ""
    startWrite()
  }

  function startWrite() {
    if (!pendingLayout) {
      saving = false
      return
    }
    layoutWrite.payload = JSON.stringify(pendingLayout, null, 2) + "\n"
    pendingLayout = null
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

  // After the reload, read the live binds back and make sure each keyed
  // workspace really has its three. A short retry covers a slow reload.
  function checkKeys() {
    var rows = []
    for (var s = 0; s < sections.length; s++) {
      var list = sections[s].workspaces || []
      for (var r = 0; r < list.length; r++) rows.push({ name: list[r].name, key: list[r].key })
    }
    var missing = Setup.missingBinds(liveBinds, rows)
    if (missing.length === 0) {
      markSaved()
      setNotice("notice.keysActive", [], false)
      return
    }
    if (verifyAttempts < 2) {
      verifyAttempts += 1
      verifyTimer.restart()
      return
    }
    saving = false
    var names = []
    for (var m = 0; m < missing.length; m++) names.push(missing[m].name)
    setNotice("error.keysMissing", [names.join(", ")], true)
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
        root.verifyAttempts = 0
        root.refreshBinds("verify")
      } else if (reason === "bindings" && code !== 0) {
        root.setNotice("error.reloadAfterBindingsFailed", [], true)
      }
    }
  }

  Process {
    id: bindsProc
    property string purpose: "refresh"
    command: ["hyprctl", "-j", "binds"]
    stdout: StdioCollector {
      onStreamFinished: {
        root.liveBinds = Setup.parseBinds(text)
        if (bindsProc.purpose === "verify") root.checkKeys()
      }
    }
  }

  Process {
    id: clientsProc
    command: ["hyprctl", "-j", "clients"]
    stdout: StdioCollector {
      onStreamFinished: root.afterClients(text)
    }
    onExited: function(code) {
      if (code !== 0 && root.saving && !layoutWrite.running) root.afterClients("")
    }
  }

  Timer {
    id: verifyTimer
    interval: 500
    repeat: false
    onTriggered: root.refreshBinds("verify")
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
    onTriggered: root.flashName = ""
  }

  // One outline window per screen, each bound to its own screen for good.
  // Moving a single window between screens is not reliable: it can appear on
  // the screen the panel was opened on instead of the one asked for.
  Variants {
    model: Quickshell.screens

    PanelWindow {
      id: outline
      required property var modelData
      screen: modelData
      visible: root.flashName !== "" && String(modelData.name || "") === root.flashName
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
  }

  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root.hostWidget || root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(440))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight, Style.space(600))

    content: PanelKeyCatcher {
      id: keyCatcher
      implicitHeight: editor.implicitHeight + footer.implicitHeight + Style.space(10)
      anchors.fill: parent
      blocked: root.activeInputCount > 0
      onCloseRequested: root.close()

      Flickable {
        id: scroll
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: footer.top
        anchors.bottomMargin: Style.space(10)
        contentWidth: width
        contentHeight: editor.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        interactive: contentHeight > height

        Column {
          id: editor
          width: scroll.width
          spacing: Style.space(12)

          Column {
            width: parent.width
            spacing: Style.space(3)

            PlainText {
              text: strings.t("setup.title")
              color: root.ink
              font.pixelSize: Style.font.heading
              font.bold: true
            }
            PlainText {
              width: parent.width
              wrapMode: Text.WordWrap
              text: strings.t("setup.subtitle")
              color: root.quiet
              font.pixelSize: Style.font.bodySmall
            }
          }

          Card {
            visible: root.sections.length === 0
            width: parent.width
            foreground: root.ink

            PlainText {
              width: parent.width
              wrapMode: Text.WordWrap
              text: strings.t("setup.noScreens")
              color: root.quiet
              font.pixelSize: Style.font.body
            }
          }

          Repeater {
            model: root.sections

            Card {
              id: sectionBox
              required property var modelData
              required property int index
              width: editor.width
              foreground: root.ink

              Item {
                width: parent.width
                height: Math.max(screenInfo.implicitHeight, showButton.implicitHeight)

                Row {
                  id: screenInfo
                  anchors.left: parent.left
                  anchors.right: showButton.left
                  anchors.rightMargin: Style.space(8)
                  anchors.verticalCenter: parent.verticalCenter
                  spacing: Style.space(8)

                  PlainText {
                    anchors.verticalCenter: parent.verticalCenter
                    text: "\u{F0379}"
                    color: root.quiet
                    font.pixelSize: Style.font.icon
                  }

                  Column {
                    width: parent.width - Style.font.icon - parent.spacing
                    anchors.verticalCenter: parent.verticalCenter

                    PlainText {
                      width: parent.width
                      elide: Text.ElideRight
                      text: sectionBox.modelData.model || strings.t("setup.defaultScreen")
                      color: root.ink
                      font.pixelSize: Style.font.body
                      font.bold: true
                    }
                    PlainText {
                      visible: text !== ""
                      width: parent.width
                      elide: Text.ElideRight
                      text: String(sectionBox.modelData.connector || "")
                      color: root.quiet
                      font.pixelSize: Style.font.caption
                    }
                  }
                }

                PanelActionButton {
                  id: showButton
                  anchors.right: parent.right
                  anchors.verticalCenter: parent.verticalCenter
                  iconText: "\u{F06D0}"
                  tooltipText: strings.t("setup.show")
                  foreground: root.quiet
                  hoverColor: root.ink
                  focusable: true
                  onClicked: root.flash(sectionBox.modelData.connector)
                }
              }

              PlainText {
                visible: sectionBox.modelData.twin
                width: parent.width
                wrapMode: Text.WordWrap
                text: strings.t("setup.sameModel")
                color: root.quiet
                font.pixelSize: Style.font.caption
              }

              Column {
                width: parent.width
                spacing: Style.space(6)

                Repeater {
                  model: sectionBox.modelData.workspaces

                  Row {
                    id: nameRow
                    required property var modelData
                    required property int index
                    width: parent.width
                    spacing: Style.space(6)

                    HoverHandler { id: rowHover }

                    TextField {
                      id: nameField
                      width: nameRow.width - keyChip.width - homeButton.width - removeButton.width - nameRow.spacing * 3
                      anchors.verticalCenter: parent.verticalCenter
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

                    KeyChip {
                      id: keyChip
                      readonly property string assignedKey: {
                        var bump = root.editRevision
                        return Setup.rowKey(root.sections, sectionBox.index, nameRow.index, root.reservedKeyMap)
                      }
                      anchors.verticalCenter: parent.verticalCenter
                      foreground: root.ink
                      accent: Commons.Color.accent
                      assigned: assignedKey !== ""
                      label: assignedKey !== "" ? root.formatKeyLabel(assignedKey) : strings.t("setup.setKey")
                      captureLabel: strings.t("setup.pressKey")
                      tooltipText: assignedKey !== ""
                        ? strings.t("setup.shortcutsTooltip").arg(root.formatKeyLabel(assignedKey))
                        : strings.t("setup.noShortcut")
                      onActiveFocusChanged: root.activeInputCount = Math.max(0, root.activeInputCount + (activeFocus ? 1 : -1))
                      Component.onDestruction: if (activeFocus) root.activeInputCount = Math.max(0, root.activeInputCount - 1)

                      Keys.onPressed: function(event) {
                        if (event.key === Qt.Key_Escape) {
                          keyChip.focus = false
                          event.accepted = true
                          return
                        }
                        var key = Setup.keyFromScan(event.nativeScanCode, event.key)
                        if (!key) {
                          event.accepted = true
                          return
                        }
                        nameField.keepName()
                        var conflict = Setup.keyConflict(root.liveBinds, key, root.berthNames())
                        var result = Setup.setRowKey(root.sections, sectionBox.index, nameRow.index, key, root.reservedKeyMap)
                        if (!result.ok) {
                          root.showSetupError(result)
                        } else if (conflict.kind === "other") {
                          root.setNotice("error.keyTaken", [{ kind: "key", value: key }, conflict.description], true)
                        } else {
                          var rows = root.sections[sectionBox.index] && root.sections[sectionBox.index].workspaces
                          if (rows && rows[nameRow.index]) rows[nameRow.index].key = key
                          root.dirty = true
                          root.editRevision += 1
                          if (conflict.kind === "omarchy") {
                            root.setNotice("notice.keyReplacesDefault", [{ kind: "key", value: key }, conflict.description], false)
                          } else {
                            root.setNotice("notice.keyPendingSave", [{ kind: "key", value: key }], false)
                          }
                        }
                        keyChip.focus = false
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
                      iconText: marked ? "\u{F0403}" : "\u{F0931}"
                      tooltipText: strings.t("setup.homeTooltip")
                      foreground: marked ? Commons.Color.accent : root.quiet
                      hoverColor: marked ? Commons.Color.accent : root.ink
                      focusable: true
                      onClicked: {
                        root.dirty = true
                        root.sections = Setup.setHome(root.sections, sectionBox.index, nameRow.index)
                      }
                    }

                    PanelActionButton {
                      id: removeButton
                      anchors.verticalCenter: parent.verticalCenter
                      iconText: "\u{F0156}"
                      tooltipText: strings.t("setup.removeTooltip")
                      foreground: root.quiet
                      hoverColor: Commons.Color.urgent
                      focusable: true
                      opacity: (rowHover.hovered || activeFocus || nameField.activeFocus) ? 1 : 0.45
                      Behavior on opacity { NumberAnimation { duration: Style.duration(120) } }
                      onClicked: {
                        root.dirty = true
                        root.sections = Setup.removeWorkspace(root.sections, sectionBox.index, nameRow.index)
                      }
                    }
                  }
                }
              }

              Button {
                iconText: "\u{F0415}"
                iconSize: Style.font.bodySmall
                text: strings.t("setup.addWorkspace")
                fontSize: Style.font.bodySmall
                foreground: root.quiet
                verticalPadding: Style.space(2)
                horizontalPadding: Style.space(6)
                leftAlign: true
                focusable: true
                onClicked: {
                  root.dirty = true
                  root.sections = Setup.addWorkspace(root.sections, sectionBox.index)
                }
              }
            }
          }

          Card {
            visible: !root.bindingsReady
            width: parent.width
            foreground: root.ink
            edge: Commons.Color.warning
            edgeAlpha: 0.5

            Row {
              width: parent.width
              spacing: Style.space(8)

              PlainText {
                text: "\u{F02FD}"
                color: Commons.Color.warning
                font.pixelSize: Style.font.icon
              }
              PlainText {
                width: parent.width - Style.font.icon - parent.spacing
                wrapMode: Text.WordWrap
                text: strings.t("setup.bindingsConfirm")
                color: root.ink
                font.pixelSize: Style.font.bodySmall
              }
            }

            Row {
              spacing: Style.space(8)

              Button {
                visible: !root.confirming
                text: strings.t("setup.addBindings")
                fontSize: Style.font.bodySmall
                bordered: true
                foreground: root.ink
                verticalPadding: Style.space(2)
                focusable: true
                onClicked: root.confirming = true
              }
              Button {
                visible: root.confirming
                text: strings.t("setup.confirmAdd")
                fontSize: Style.font.bodySmall
                bordered: true
                foreground: root.ink
                verticalPadding: Style.space(2)
                focusable: true
                onClicked: root.installBindings()
              }
              Button {
                visible: root.confirming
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

      // Pinned below the scrolling content, so Save and the result of the last
      // action stay in view however long the list grows.
      Column {
        id: footer
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        spacing: Style.space(10)

        PanelSeparator {
          foreground: root.ink
        }

        Row {
          width: parent.width
          spacing: Style.space(10)

          Row {
            id: status
            readonly property bool shown: root.noticeText !== ""
            width: parent.width - saveButton.width - parent.spacing
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(6)
            opacity: shown ? 1 : 0
            Behavior on opacity { NumberAnimation { duration: Style.duration(160) } }

            PlainText {
              text: root.noticeIsError ? "\u{F0026}"
                : ((root.noticeKey === "" || root.noticeKey === "notice.keysActive") ? "\u{F012C}" : "\u{F02FD}")
              color: root.noticeIsError ? Commons.Color.urgent : root.quiet
              font.pixelSize: Style.font.icon
            }
            PlainText {
              width: parent.width - Style.font.icon - parent.spacing
              wrapMode: Text.WordWrap
              text: root.noticeText
              color: root.noticeIsError ? Commons.Color.urgent : root.quiet
              font.pixelSize: Style.font.caption
            }
          }

          PrimaryButton {
            id: saveButton
            text: root.saving ? strings.t("setup.saving")
              : (root.savedFlash ? strings.t("setup.saved") : strings.t("setup.save"))
            iconText: root.saving ? "\uf110" : (root.savedFlash ? "\u{F012C}" : "")
            spinning: root.saving
            onClicked: root.commit()
          }
        }
      }
    }
  }
}

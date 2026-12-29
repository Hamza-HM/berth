# Berth

Pin named Hyprland workspaces to a physical monitor by model and serial, and show only that screen's occupied workspaces, and the active one, on the Omarchy bar.

The active workspace stays marked. Occupied workspaces stay listed. Empty ones stay hidden. Each name belongs to one monitor. The matcher reads the model inside Hyprland's monitor description and compares the serial. A serial of all zeros matches only another blank serial. The port name is not the identity, except between identical screens (see [Layout](#layout)).

Monitor position and resolution stay in your Hyprland monitor config. Berth only decides which workspace names belong to which panel.

![Berth setup panel](preview.png)

## Install

```sh
omarchy plugin add https://github.com/Hamza-HM/berth.git --enable
```

If you install without `--enable`, enable it in your bar afterward:

```sh
omarchy plugin enable hamza.berth --section left
```

## Set up

Open the Berth setup panel in any of three ways:

- Click the edit icon (`󰏫`) beside the workspace names on the bar.
- Right-click any Berth workspace name on the bar.
- Run `omarchy-shell hamza.berth toggle` (or bind it to a hotkey).

Each connected screen is listed by its model. **Show** flashes that screen. Add workspace names, mark one as home, and click **Save**. Empty keys are filled in with the free numpad digits, 1 to 9 and then 0; click a key and press another to replace it, then save. Once those ten are used, a new workspace has no key unless you set one. It is on the bar while it has windows or is active, and a click opens it. Empty, it is hidden like any other, so give it a key if you want to reach it then.

To hide the edit icon and open setup by right-click or command only, set `"showSetupButton": false` on the `hamza.berth` entry in `~/.config/omarchy/shell.json`:

```json
{ "id": "hamza.berth", "showSetupButton": false }
```

Each keyed workspace gets three shortcuts: `Super + key` goes there, `Super + Shift + key` moves the active window there and follows it, and `Super + Shift + Alt + key` moves it and stays. Press **Left Alt** for that last one: if dictation is installed, Omarchy binds its push-to-talk to Right Alt, so Right Alt in this chord can start a recording. Omarchy's own `Super + Shift + Alt + 1..0` has the same clash. Hover a key chip to see them.

When you assign a key the panel compares it with the live binds (`hyprctl -j binds`). A key that another bind already uses is refused and the bind is named. A top-row key (`1`-`0`) is allowed with a notice when Omarchy's own workspace binds are the only ones on it, because Berth replaces those three; any other bind there is refused. A key held by a screen that is unplugged is refused too. If the live binds cannot be read, the panel says so and assigns no key. A key that is already in your layout is kept on Save, even if another bind has taken it since.

After Save and reload, the panel reads the binds back. It names the first saved key that another bind uses too; if there is none, it lists the workspaces whose shortcuts are missing. It recognizes Berth's shortcuts by key and description, not by what they run. A bind that Berth has already replaced on a top-row key is no longer there to report.

Binds are compared by physical key, so `KP_1`, `KP_End` and `code:87` are the same key. The panel cannot detect:

- letters and punctuation bound by name on a layout other than US, where the name sits on another physical key;
- less common key names, such as media keys;
- binds that ignore modifiers, binds inside a submap, and shortcuts taken by an application or a key remapper;
- a bind that is added after you save, or one of your own whose description is the same as Omarchy's or Berth's.

Renaming or removing a workspace that still has windows asks for a second Save first. So does a Save when the list of open windows cannot be read.

If the keybindings are not installed yet, the panel can append a guarded loader to `~/.config/hypr/bindings.lua` that loads `hyprland.lua` only when Berth is installed. The other lines of the file stay as they are.

The panel creates `layout.json` or `bindings.lua` if it does not exist. It replaces one only if it could read it and it has not changed since. Otherwise it says why and writes nothing: fix the file, or reopen the panel to load the new version (unsaved edits are lost). If a screen is plugged in or out while the panel is open, the panel shows the new screens, or refuses to save if you had already made edits. Two Berth panels cannot overwrite each other. The one case Berth cannot stop is another program writing the file in the same instant. A symlinked file stays a symlink, and permissions are kept.

## Layout

The panel writes `${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/berth/layout.json` (and reads a legacy `~/.config/omarchy/plugins/hamza.berth/layout.json` only while that file does not exist). You can edit `layout.json` directly: the bar follows at once, the keys and workspace rules after `hyprctl reload`.

- `model` must appear in the description printed by `hyprctl monitors`.
- `serial` must match that monitor (all-zero serials match only blank/all-zero serials).
- `home` is the workspace the monitor opens on.
- `key` is a Hyprland key name, usually a keycode such as `code:87`.
- `make` is a note for you. The matcher does not use it.

Save keeps these fields, `connector`, and each workspace's `name` and `key`. Any other field you add is not kept. A file with a value Berth cannot use, such as a name used twice or with spaces around it, is refused and left as it is.

Berth reads only regular files, or links to them: a layout of at most 1 MiB and a `bindings.lua` of at most 4 MiB. With anything else in their place, the bar keeps the last good layout, Hyprland loads none, and the panel does not save over it.

Two identical panels stay unpinned unless an entry sets `connector` to the port it was bound to. The panel sets it on Save:

- When a second identical screen appears, the saved names are shown on the first one, from left to right.
- When a twin moves to another port, its names are shown there. Save to pin them to the new port.
- When Berth cannot tell which saved screen a twin is, because more are saved than connected, it shows none of them there. They stay in the file, and their names and keys cannot be used on another screen. Connect the other screen, or change `connector` in the file.

A saved entry is always shown whole or kept whole. An entry without workspaces is kept too. If you remove every name of a screen in the panel, Save removes that screen's entry from the file, with its `make` and `connector`.

An unknown monitor shows only workspaces that have windows, and the active one. While a matched panel is unplugged, its names stay off the other bars.

## Keybindings

Add the contents of `examples/bindings.lua` to `~/.config/hypr/bindings.lua` (or click **Add keybindings** in the setup panel), then run `hyprctl reload`.

Omarchy binds top-row `1`–`0` (`code:10`–`code:19`) for focus, move, and silent move. When your Berth layout uses any of those keys, `hyprland.lua` unbinds whatever is on that key and replaces all three combos (`SUPER`, `SUPER + SHIFT`, `SUPER + SHIFT + ALT`) with your named workspace. The panel checks for binds that are not Omarchy's only when you assign the key there; if you edit `layout.json` by hand, check it yourself.

## Languages

Berth follows Omarchy's active language live via `i18n/` catalogs (`en`, `ar`, `de`, `es`, `fr`, `hi`, `ja`, `ko`, `pt`, `pt-BR`, `ru`, `zh-CN`), with automatic RTL mirroring for right-to-left languages.

## Update

```sh
omarchy plugin update hamza.berth
hyprctl reload
```

The update reloads the bar. Hyprland keeps the old keys until `hyprctl reload`.

Earlier versions had a separate button that you copied to `hamza.berth.setup`. It is no longer part of Berth and an update does not remove it:

```sh
omarchy plugin remove hamza.berth.setup
```

Then delete any `hamza.berth.setup` entry left in `~/.config/omarchy/shell.json`, and remove `"showSetupButton": false` from the `hamza.berth` entry to get the built-in icon back.

## Remove

Older versions kept the layout inside the plugin folder, which is deleted with the plugin. If you have that file, copy it first, then check that the new file has the workspaces you want:

```sh
cp ~/.config/omarchy/plugins/hamza.berth/layout.json ~/berth-legacy-layout.json
cat "${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/berth/layout.json"
```

Then remove Berth:

```sh
omarchy plugin remove hamza.berth
hyprctl reload
```

Without the reload, Berth's keys stay active and Omarchy's top-row keys stay replaced. Your `bindings.lua` still works: the Berth lines check that `hyprland.lua` exists before loading it, and you can delete them whenever you like.

The new layout file stays until you delete it.

## Verify

```sh
node test/layout.test.js
node test/clients.test.js
node test/setup.test.js
node test/writer.test.js
node test/reader.test.js
node test/exclusive.test.js
node test/plugin_checks.test.js
lua test/layout_test.lua
lua test/hyprland_test.lua
omarchy plugin validate .
omarchy agent look plugin .
```

## Dependencies

Berth runs inside Omarchy. It uses the Hyprland tools that ship with Omarchy and installs no other packages. Files are read and written with Bash, coreutils and `flock` (util-linux). The lock is an empty file, `.hamza.berth.lock`, in `$XDG_RUNTIME_DIR`, or beside the written file when that is not set.

## License

MIT. See [LICENSE](LICENSE).

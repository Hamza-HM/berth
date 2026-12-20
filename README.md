# Berth

Pin named Hyprland workspaces to a physical monitor by model and serial, and show only that screen's occupied workspaces on the Omarchy bar.

The active workspace stays marked. Occupied workspaces stay listed. Empty ones stay hidden. Each name belongs to one monitor. The matcher reads the model inside Hyprland's monitor description and compares the serial. A serial of all zeros matches only another blank serial. The port name is not the identity.

Monitor position and resolution stay in your Hyprland monitor config. Berth only decides which workspace names belong to which panel.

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

- Click the edit icon (`󰏫`) beside the workspace names on the bar, or use the optional companion button (below) to put it anywhere else.
- Right-click any Berth workspace name on the bar.
- Run `omarchy-shell hamza.berth toggle` (or bind it to a hotkey).

Each connected screen is listed by its model. **Show** flashes that screen. Add workspace names, mark one as home, and click **Save**. Keys are filled in from Numpad 1 onward; click a key and press another to replace it, then save. Past the tenth name, a workspace with no key stays on the bar and is opened with a click.

To put the edit icon elsewhere (for example the far end of the right section), install the companion widget and hide the inline one:

```sh
cp -r setup ~/.config/omarchy/plugins/hamza.berth.setup
omarchy-shell shell rescanPlugins
```

Then add `{ "id": "hamza.berth.setup" }` where you want it in `~/.config/omarchy/shell.json`. The companion needs `hamza.berth` installed. To hide the inline icon, or to open setup by right-click or IPC only, set `"showSetupButton": false` on the `hamza.berth` entry in `~/.config/omarchy/shell.json`:

```json
{ "id": "hamza.berth", "showSetupButton": false }
```

Each keyed workspace gets three shortcuts: `Super + key` goes there, `Super + Shift + key` moves the active window there and follows it, and `Super + Shift + Alt + key` moves it and stays. Hover a key chip to see them.

When you assign a key the panel reads the live binds (`hyprctl -j binds`). A key that another bind already uses is refused and the bind is named. A top-row key (`1`-`0`) that Omarchy uses for its own workspaces is allowed with a notice, because Berth replaces those three binds. A key held by a screen that is unplugged is refused too. After Save and reload, the panel reads the binds back and reports any workspace whose shortcuts are not active. Renaming or removing a workspace that still has windows asks for a second Save first.

If the keybindings are not installed yet, the panel can append a guarded loader to `~/.config/hypr/bindings.lua` that loads `hyprland.lua` only when Berth is installed. Your other bindings stay untouched.

## Layout

The panel writes `${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/berth/layout.json` (and reads a legacy `~/.config/omarchy/plugins/hamza.berth/layout.json` automatically if present). You can edit `layout.json` directly; both the bar and Hyprland keybindings read it.

- `model` must appear in the description printed by `hyprctl monitors`.
- `serial` must match that monitor (all-zero serials match only blank/all-zero serials).
- `home` is the workspace the monitor opens on.
- `key` is a Hyprland key name, usually a keycode such as `code:87`.
- `make` is a note for you. The matcher does not use it.

Two identical panels stay unpinned unless an entry sets `connector` to the port it was bound to. An unknown monitor shows only workspaces that currently have windows. While a matched panel is unplugged, its names stay off the other bars.

## Keybindings

Add the contents of `examples/bindings.lua` to `~/.config/hypr/bindings.lua` (or click **Add keybindings** in the setup panel), then run `hyprctl reload`.

Omarchy binds top-row `1`–`0` (`code:10`–`code:19`) for focus, move, and silent move. When your Berth layout uses any of those keys, `hyprland.lua` unbinds Omarchy's default bindings for that key and replaces all three combos (`SUPER`, `SUPER + SHIFT`, `SUPER + SHIFT + ALT`) with your named workspace.

## Languages

Berth follows Omarchy's active language live via `i18n/` catalogs (`en`, `ar`, `de`, `es`, `fr`, `hi`, `ja`, `ko`, `pt`, `pt-BR`, `ru`, `zh-CN`), with automatic RTL mirroring for right-to-left languages.

## Remove

```sh
omarchy plugin remove hamza.berth
```

Your saved layout stays at `~/.config/omarchy/berth/layout.json` until you delete it. Because the `bindings.lua` snippet checks that `hyprland.lua` exists before loading it, removing Berth will not break `hyprctl reload`; you can remove the Berth lines from `~/.config/hypr/bindings.lua` whenever you like.

## Verify

```sh
node test/layout.test.js
node test/clients.test.js
node test/setup.test.js
node test/plugin_checks.test.js
lua test/layout_test.lua
lua test/hyprland_test.lua
omarchy plugin validate .
omarchy agent look plugin .
```

## Dependencies

Berth runs inside Omarchy. It uses the Hyprland tools that ship with Omarchy and installs no other packages.

## License

MIT. See [LICENSE](LICENSE).

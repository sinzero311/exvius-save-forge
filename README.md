# Exvius Save Forge

A friendly, picture-based save editor for **Exvius Offline**. Open your save, click pictures instead of editing text files, and the editor checks everything before it writes anything back.

**Use it right now, nothing to install:** https://exvius-save-forge.pages.dev

| I want... | Get it here |
|---|---|
| Android app (edit on your phone) | [Exvius Save Forge APK](https://exvius-save-forge.pages.dev/downloads/ExviusSaveForge-latest.apk) |
| Windows app (zip with the .exe and the APK) | [Exvius Save Forge zip](https://exvius-save-forge.pages.dev/downloads/ExviusSaveForge-latest.zip) |
| Browser version (phone or PC) | [exvius-save-forge.pages.dev](https://exvius-save-forge.pages.dev) |
| Latest version number and checksums | [version.json](https://exvius-save-forge.pages.dev/version.json) |

![Units page](docs/screenshots/Units.png)

## Works with

- **Elvlin's Exvius Offline v0.2.11 and newer** (Android). Older v0.2.10 saves open fine too.
- **Exvius Revival Desktop** (Windows). It uses the same save format (`save\state\campaign.json`).

It does not work with other games or with saves from different projects.

## What you can do

- **Units:** add any unit, set level, Limit Burst, EX rank, trust and pots, switch forms, and see which ones you already own. Units you just added stay pinned at the top.
- **Unit Copies:** find a single copy by name, copy number or master ID. Change its level, EXP, Limit Burst level, LB EXP and EX level, or clone it.
- **Training Points:** fill the EXP and LB EXP banks, the six stat pot banks and the six EX limit-raise banks. Buttons: Nearly full, Biggest possible, Empty.
- **Equipment, Materia, Vision Cards, Espers, Items:** pick from picture grids, set amounts, sort gear by any stat, hover for details.
- **Profile and Lapis:** name, rank, Rank EXP, lapis (free and paid), gil, friend points.
- **Add Random Vision and Merge Up** for units, with a preview you approve first.
- **Safe saving:** every save is checked first, refused if something is wrong, and backed up before it is written. Undo and redo are always there.
- **Advanced area:**
  - **Raw save file:** edit the save text directly. It is checked before it is applied.
  - **Backups:** see and re-open the copies the editor made.
  - **Game names:** refresh the names from your own copy of the game's data.
- **Windows app extras:** read and write the save straight on a phone over USB for debuggable game builds, so there is no export step. It will not send anything unless the phone's current save was read and backed up on your PC first.
- **Import your old box** from FFBE Equip.

| | |
|---|---|
| ![Training Points](docs/screenshots/Training-Points.png) | ![Unit Copies](docs/screenshots/Unit-Copies.png) |
| ![Profile and Rank EXP](docs/screenshots/Profile-and-Rank-EXP.png) | ![Raw save file](docs/screenshots/Raw-Save-File.png) |
| ![Backups](docs/screenshots/Backups.png) | ![Game names](docs/screenshots/Game-Names.png) |

## What's new in v1.0.11

- **Phone:** the row of tabs at the top (Units, Equipment, Materia...) now stays one slim row, even when the Advanced group is open. Before, opening Advanced stretched those tabs into tall boxes that took up about a third of the screen.
- **Phone:** the title, search and filter area is tighter, so your units start higher on the screen.
- Clear gold borders around each section (top buttons, tabs, search and filters, and every unit or item row) so it is easy to see where one section ends and the next begins.

## What's new in v1.0.10

- **Windows app:** the editor no longer loses its connection while a file picker is open.
- **Windows app:** if the connection to the editor drops, a message shows up and it reconnects by itself.
- The APK check page is a developer tool now, so it no longer shows in the Advanced menu.

## How to use it (the short version)

1. In Exvius Offline open **Manage saves** and choose **Export**. Keep a spare copy of that file somewhere safe.
2. Open Exvius Save Forge (website, APK or Windows app) and choose **Open a save**.
3. Make your changes and press **Save**.
4. Put the new file back on your phone and use **Manage saves > Import** in the game. Importing into a new slot keeps your other saves safe.

Your save stays on your own device. The web version reads the file inside your browser and never uploads it.

## Run it from source

```
git clone https://github.com/sinzero311/exvius-save-forge
cd exvius-save-forge
python3 -m exvius_editor        # opens the editor in your browser (Python 3.10+, no extra packages)
```

On Windows you can also double-click `Run-ExviusSaveForge.bat`.

Other builds:

- **Windows exe:** `packaging\build_windows.bat`
- **Website:** `python3 tools/build_web.py` (put an unpacked [Pyodide 0.27.7](https://github.com/pyodide/pyodide/releases) in `web-src/pyodide/` first)
- **Android APK:** `sh android/build_apk.sh` (needs the Android SDK build-tools 35, a JDK and your own signing key, which stays out of the repository)
- **Tests:** `FORGE_TEST_APK=path/to/any-forge.apk python3 tests/test_parity.py <save.json or Manage-saves .zip> ...` and `python3 tests/test_editor.py <save.json or .zip> <units_GL.json> <itemInventory_GL.json> <espers_GL.json>` (use your own exported saves; none are included)

## Thanks

Huge thanks to **Elvlin** for making [Exvius Offline](https://github.com/Elvlin/exvius-offline). This editor only reads and writes the save file his game exports, and contains no code from it. Thanks as well to CreamySeaman6 for Exvius Revival Desktop, to the [FFBE Equip](https://github.com/lyrgard/ffbeEquip) project and the FFBE data community for reference data, and to the Pyodide project.

## Coming soon

A full Exvius Offline fork with extra features is coming soon from sinzero311.

## Disclaimer

This is a fan-made, **non-commercial** tool. It is not made, endorsed or supported by Square Enix, gumi, or Elvlin. FINAL FANTASY BRAVE EXVIUS and all related names, data, art and the crystal logo belong to Square Enix Co., Ltd. and gumi Inc. No money is asked for or made from it. Use it at your own risk and always keep a backup of your save.

## License

The editor's own source code is under the [MIT License](LICENSE).

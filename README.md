<p align="center">
  <img src="build/icon.png" width="256" alt="A cassette player with a mix tape inside, in front of orange and red stripes">
</p>

# TapePlayer

An MP3 player but the albums are tapes.

A Mac and Windows app that plays albums as cassette tapes. The reels turn, the tape winds from one side to the other as the album goes on, and the tape remembers where you stopped it.

## Download

| Computer | Download |
| --- | --- |
| Mac with Apple silicon (M1 or later) | [TapePlayer-1.0.0-mac-arm64.zip](https://github.com/rezponze/TapePlayer/releases/download/v1.0.0/TapePlayer-1.0.0-mac-arm64.zip) |
| Mac with an Intel processor | [TapePlayer-1.0.0-mac-intel.zip](https://github.com/rezponze/TapePlayer/releases/download/v1.0.0/TapePlayer-1.0.0-mac-intel.zip) |
| Windows 10 or 11, 64-bit | [TapePlayer-1.0.0-windows-x64.zip](https://github.com/rezponze/TapePlayer/releases/download/v1.0.0/TapePlayer-1.0.0-windows-x64.zip) |

The app is not signed with a paid certificate, so your computer warns you the first time.

**Mac:** unzip it, move TapePlayer to Applications and try to open it. Then go to System Settings > Privacy & Security, scroll down and click Open Anyway.

**Windows:** right-click the zip, choose Extract All, and open `TapePlayer.exe` in the extracted folder. If Windows shows a blue warning, click More info, then Run anyway. Keep the other files in the folder next to it.

No music is included. Make a folder for your albums (see [Add an album](#add-an-album)), then pick it with File > Choose Albums Folder.

## Run from source

    npm install
    npm start

`npm run package` builds a double-clickable app for your computer in `dist`. Add `-- win32 x64` for Windows or `-- darwin x64` for Intel Macs. `npm test -- <path to the built app's executable>` checks that it plays.

The app uses the nearest `albums` folder above it. If you move it elsewhere, use File > Choose Albums Folder.

## Add an album

Create a folder for the album inside your albums folder, with:

- the MP3s
- `tape.jpg`: a picture of the whole cassette (required)
- `cover.jpg`: the album cover, shown below the track list (optional)

Both pictures can also be `.jpeg`, `.png`, `.webp` or `.avif`. Then choose File > Reload Albums. Switch tapes from the Tape menu.

To make a tape picture, start from the templates in [`tape-template`](tape-template/README.md). The cassette must keep the same position and proportions as the template (3:2, any size), because the moving parts are drawn over the reels and window. If a picture differs, add a `layout` object to `album.json` that overrides values from `DEFAULT_LAYOUT` in `src/ui/cassette.js`.

The background stripes take their colours from the strongest colour on the cassette's label, softened if the label is muted. Labels without colour get the default orange set.

## Track order and names

Without `album.json`, tracks sort by their track number tag, then by file name. To change that, choose File > Edit Track Order, edit the list, save, and reload.

## Keys

| Key | Action |
| --- | --- |
| Space | Play or stop |
| ← / → | Rewind / fast forward: tap to latch, hold to wind until released |
| ⌘← / ⌘→ (Ctrl on Windows) | Previous / next track |
| ↑ / ↓ | Volume |
| P | Pause |
| E | Eject; again to load the next tape |
| Z | Close-up of the tape (or click the tape) |
| T | Track list |

Turn the key clunks and motor whirr off in Playback > Mechanical Sounds.

## App icon

`npx electron build/make-icon.js` remakes the icons in `build` from the player pictures in `src/ui` and the cassette in `tape-template`. Run `npm run package` afterwards.

## Tape template

`npx electron build/make-tape-template.js` remakes the two PNG templates from `tape-template/tape-template.svg`.

## License

[GPL v3](LICENSE). The bundled PT Mono font has its own [Open Font License](src/ui/PTMono-OFL.txt).

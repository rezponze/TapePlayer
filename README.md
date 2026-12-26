<p align="center">
  <img src="build/icon.png" width="256" alt="A cassette player with a mix tape inside, in front of orange and red stripes">
</p>

# TapePlayer

An MP3 player but the albums are tapes.

A Mac app that plays albums as cassette tapes. The reels turn, the tape winds from one side to the other as the album goes on, and the tape remembers where you stopped it.

## Download

Get the app from [Releases](https://github.com/rezponze/TapePlayer/releases). It needs a Mac with Apple silicon (M1 or later).

The app is not notarized by Apple, so macOS blocks it the first time:

1. Unzip it, move TapePlayer to Applications and try to open it.
2. Go to System Settings > Privacy & Security, scroll down and click Open Anyway.

No music is included. Make a folder for your albums (see [Add an album](#add-an-album)), then pick it with File > Choose Albums Folder.

## Run from source

    npm install
    npm start

`npm run package` builds a double-clickable app at `dist/TapePlayer-darwin-<arch>/TapePlayer.app`.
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
| ⌘← / ⌘→ | Previous / next track |
| ↑ / ↓ | Volume |
| P | Pause |
| E | Eject; again to load the next tape |
| Z | Close-up of the tape (or click the tape) |
| T | Track list |

Turn the key clunks and motor whirr off in Playback > Mechanical Sounds.

## App icon

`npx electron build/make-icon.js` remakes `build/icon.icns` and `build/icon.png` from the player pictures in `src/ui` and the cassette in `tape-template`. Run `npm run package` afterwards.

## Tape template

`npx electron build/make-tape-template.js` remakes the two PNG templates from `tape-template/tape-template.svg`.

## License

[GPL v3](LICENSE)

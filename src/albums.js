// Finds albums on disk. An album is a folder holding MP3s, a picture of the
// cassette named tape.jpg and, optionally, the album cover named cover.jpg.
const fs = require('node:fs/promises');
const path = require('node:path');

const AUDIO = /\.mp3$/i;
const IMAGE_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'avif'];

// Finds "tape.jpg", "Tape.PNG" and so on. If there are several, the earlier type wins.
function findImage(files, name) {
  for (const type of IMAGE_TYPES) {
    const found = files.find((f) => f.toLowerCase() === `${name}.${type}`);
    if (found) return found;
  }
  return null;
}

// "Achterhuis_EastwardWestward.mp3" in folder "Achterhuis" -> "Eastward Westward"
function titleFromFile(file, albumName) {
  let name = file.replace(AUDIO, '');
  if (name.toLowerCase().startsWith(albumName.toLowerCase())) {
    name = name.slice(albumName.length).replace(/^[\s_-]+/, '') || name;
  }
  return name
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/(\S)\(/g, '$1 (')
    .replace(/\s+/g, ' ')
    .trim();
}

async function readConfig(dir) {
  let text;
  try {
    text = await fs.readFile(path.join(dir, 'album.json'), 'utf8');
  } catch {
    return { config: {} };
  }
  try {
    return { config: JSON.parse(text) ?? {} };
  } catch (err) {
    return { config: {}, warning: `album.json could not be read, so it was ignored. ${err.message}` };
  }
}

async function readAlbum(dir) {
  const id = path.basename(dir);
  const files = (await fs.readdir(dir)).filter((f) => !f.startsWith('.'));
  const audio = files.filter((f) => AUDIO.test(f));
  if (!audio.length) return null;

  const { config, warning } = await readConfig(dir);
  const { parseFile } = await import('music-metadata');
  const tracks = await Promise.all(audio.map(async (file) => {
    const track = { file, title: titleFromFile(file, id), duration: 0, number: null };
    try {
      const { format, common } = await parseFile(path.join(dir, file), { duration: true, skipCovers: true });
      track.duration = format.duration || 0;
      track.title = common.title || track.title;
      track.number = common.trackNumber ?? null;
      track.artist = common.artist;
      track.album = common.album;
    } catch (err) {
      console.warn(`Skipping unreadable file ${file}: ${err.message}`);
    }
    return track;
  }));

  const playable = tracks.filter((t) => t.duration > 0);
  if (!playable.length) return null;
  playable.sort((a, b) =>
    (a.number ?? Infinity) - (b.number ?? Infinity) || a.file.localeCompare(b.file, undefined, { numeric: true }));

  // album.json order wins; anything it does not mention goes at the end.
  const listed = (Array.isArray(config.tracks) ? config.tracks : [])
    .map((t) => (typeof t === 'string' ? { file: t } : t))
    .map((t) => {
      const found = playable.find((p) => p.file === t?.file);
      return found && { ...found, title: t.title || found.title };
    })
    .filter(Boolean);
  const names = new Set(listed.map((t) => t.file));
  const ordered = [...listed, ...playable.filter((t) => !names.has(t.file))];

  return {
    id,
    dir,
    warning,
    artist: config.artist || ordered[0].artist || id,
    title: config.title || ordered[0].album || id,
    tape: findImage(files, 'tape'),
    cover: findImage(files, 'cover'),
    layout: config.layout || {},
    tracks: ordered.map(({ file, title, duration }) => ({ file, title, duration })),
  };
}

async function readAlbums(root) {
  const entries = await fs.readdir(root, { withFileTypes: true });
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => path.join(root, e.name));
  const albums = await Promise.all(dirs.map((d) => readAlbum(d)));
  return albums.filter(Boolean).sort((a, b) => a.id.localeCompare(b.id));
}

module.exports = { readAlbums };

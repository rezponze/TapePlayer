const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { readAlbums } = require('./albums');

const MAC = process.platform === 'darwin';
const UI = path.join(__dirname, 'ui');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ttf': 'font/ttf',
};

let win = null;
let albums = [];
let currentId = null;

protocol.registerSchemesAsPrivileged([
  { scheme: 'tape', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// ---------- settings and album folder ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function saveSettings(patch) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...patch }, null, 2));
}

// The chosen folder, or the nearest "albums" folder above the app (works for
// `npm start` and for the packaged app while it sits inside the project).
function albumsRoot() {
  const saved = readSettings().albumsRoot;
  if (saved && fs.existsSync(saved)) return saved;
  for (let dir = __dirname; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'albums');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
  }
  return null;
}

async function loadAlbums() {
  const root = albumsRoot();
  try {
    albums = root ? await readAlbums(root) : [];
  } catch (err) {
    albums = [];
    return { root, albums, currentId: null, error: err.message };
  }
  const wanted = currentId || readSettings().album;
  currentId = albums.some((a) => a.id === wanted) ? wanted : albums[0]?.id ?? null;
  buildMenu();
  return { root, albums, currentId };
}

async function chooseFolder() {
  const result = await dialog.showOpenDialog(win, {
    message: 'Choose the folder that holds your album folders', properties: ['openDirectory'],
  });
  if (result.canceled) return false;
  saveSettings({ albumsRoot: result.filePaths[0] });
  win.webContents.reload();
  return true;
}

async function editAlbum() {
  const album = albums.find((a) => a.id === currentId);
  if (!album) return;
  const file = path.join(album.dir, 'album.json');
  if (!fs.existsSync(file)) {
    const body = {
      artist: album.artist, title: album.title,
      tracks: album.tracks.map(({ file: f, title }) => ({ file: f, title })),
    };
    fs.writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
  }
  const failed = await shell.openPath(file);
  if (failed) shell.showItemInFolder(file);
}

// ---------- tape:// serves the interface and the files of known albums ----------
function resolveRequest(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'albums' && parts.length === 3) {
    const album = albums.find((a) => a.id === parts[1]);
    const known = album && ([album.tape, album.cover].includes(parts[2]) || album.tracks.some((t) => t.file === parts[2]));
    return known ? path.join(album.dir, parts[2]) : null;
  }
  const name = parts[0] || 'index.html';
  return parts.length <= 1 && fs.readdirSync(UI).includes(name) ? path.join(UI, name) : null;
}

// Answers byte ranges itself, because seeking in audio depends on them.
async function serve(request) {
  let file;
  try { file = resolveRequest(request.url); } catch { file = null; }
  if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });

  const { size } = await fs.promises.stat(file);
  const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  // Otherwise a replaced tape.jpg or cover.jpg keeps showing the old picture after Reload Albums.
  if (headers['Content-Type'].startsWith('image/')) headers['Cache-Control'] = 'no-store';
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = String(end - start + 1);
  const body = size ? Readable.toWeb(fs.createReadStream(file, { start, end })) : null;
  return new Response(body, { status: headers['Content-Range'] ? 206 : 200, headers });
}

// ---------- window and menu ----------
const send = (name, value) => win?.webContents.send('command', name, value);

function buildMenu() {
  const sounds = readSettings().sounds !== false;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(MAC ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Choose Albums Folder…', accelerator: 'CmdOrCtrl+O', click: chooseFolder },
        { label: MAC ? 'Show Albums in Finder' : 'Show Albums Folder', enabled: !!albumsRoot(), click: () => shell.openPath(albumsRoot()) },
        { label: 'Edit Track Order…', enabled: !!currentId, click: editAlbum },
        { label: 'Reload Albums', accelerator: 'CmdOrCtrl+R', click: () => win?.webContents.reload() },
        { type: 'separator' },
        { role: MAC ? 'close' : 'quit' },
      ],
    },
    {
      label: 'Tape',
      submenu: albums.length
        ? albums.map((a) => ({
          label: `${a.artist} – ${a.title}`, type: 'radio', checked: a.id === currentId,
          click: () => {
            send('album', a.id);
          },
        }))
        : [{ label: 'No tapes found', enabled: false }],
    },
    {
      label: 'Playback',
      submenu: [
        { label: 'Play or Stop', click: () => send('toggle') },
        { label: 'Previous Track', accelerator: 'CmdOrCtrl+Left', click: () => send('prev') },
        { label: 'Next Track', accelerator: 'CmdOrCtrl+Right', click: () => send('next') },
        { type: 'separator' },
        { label: 'Track List', accelerator: 'CmdOrCtrl+T', click: () => send('tracks') },
        { label: 'Close-Up', click: () => send('close') },
        {
          label: 'Mechanical Sounds', type: 'checkbox', checked: sounds,
          click: (item) => { saveSettings({ sounds: item.checked }); send('sounds', item.checked); },
        },
      ],
    },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' },
  ]));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1040, height: 940, minWidth: 420, minHeight: 520,
    title: 'TapePlayer', titleBarStyle: MAC ? 'hiddenInset' : 'default', backgroundColor: '#141617', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('tape://app/')) e.preventDefault(); });
  win.loadURL('tape://app/index.html');
}

app.whenReady().then(() => {
  protocol.handle('tape', serve);
  ipcMain.handle('albums:load', async () => ({ ...(await loadAlbums()), sounds: readSettings().sounds !== false }));
  ipcMain.handle('albums:choose', chooseFolder);
  ipcMain.on('albums:select', (_e, id) => { // the interface says which tape is in
    if (id === currentId || !albums.some((a) => a.id === id)) return;
    currentId = id;
    saveSettings({ album: id });
    buildMenu();
  });
  buildMenu();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (!MAC) app.quit(); });

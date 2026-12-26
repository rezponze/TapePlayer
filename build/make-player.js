// Turns the angled photo of the Panasonic into the front-on pictures the app uses.
// Only needed if the photo changes. Needs ffmpeg:  npx electron build/make-player.js
// The app's body picture, src/ui/player-body.jpeg, was edited by hand to change the name on the
// player, so the plain body is written next to this script and never over the edited one.
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PHOTO = path.join(__dirname, '../images/PanasonicPlayer.jpg.png');
const UI = path.join(__dirname, '../src/ui');
const FLAT = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'player-')), 'flat.png');

// Runs in the page. Coordinates are pixels in the straightened 1240 x 2520 photo.
async function compose(src) {
  const W = 1240;
  const H = 2458;
  const img = new Image();
  img.src = src;
  await img.decode();
  const make = () => {
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    return [c, c.getContext('2d', { willReadFrequently: true })];
  };
  const [body, b] = make();
  b.drawImage(img, 0, 0);

  // Straight sides around the keys, in place of the angled cheeks seen in the photo.
  for (const [x, w] of [[0, 42], [1198, 42]]) {
    b.save();
    b.translate(0, 2050 * 2);
    b.scale(1, -1);
    b.drawImage(img, x, 1690, w, 360, x, 1690, w, 360);
    b.restore();
  }
  for (const [outer, inner] of [[42, 108], [1198, 1141]]) {
    const recess = b.createLinearGradient(outer, 0, inner, 0);
    recess.addColorStop(0, '#060606');
    recess.addColorStop(0.75, '#161616');
    recess.addColorStop(1, '#1f1f1f');
    b.fillStyle = recess;
    b.fillRect(Math.min(outer, inner), 2054, Math.abs(inner - outer), 346);
  }
  const lip = b.createLinearGradient(0, 2052, 0, 2090); // shadow under the metal strip
  lip.addColorStop(0, 'rgb(0 0 0 / .8)');
  lip.addColorStop(1, 'rgb(0 0 0 / 0)');
  b.fillStyle = lip;
  b.fillRect(42, 2054, 1156, 36);
  b.drawImage(img, 104, 2400, 1130, 58, 0, 2400, W, 58);

  // Empty the door and the counter window.
  b.fillStyle = '#08090a';
  b.fillRect(63, 1069, 1111, 608);
  b.fillStyle = '#050505';
  b.fillRect(146, 1774, 150, 74);

  // Key caps move, so lift them on to their own layer and leave dark wells behind.
  const [keys, k] = make();
  const caps = [[134, 2178, 279, 171], [475, 2180, 119, 171], [651, 2180, 120, 171], [829, 2182, 117, 171], [1005, 2184, 120, 170], [94, 1905, 51, 53]];
  caps.forEach(([x, y, w, h], i) => {
    const bow = i === 5 ? 0 : 7;
    const shape = (c, g) => {
      c.beginPath();
      c.moveTo(x + bow + 8 - g, y + 4 - g);
      c.quadraticCurveTo(x + w / 2, y - (bow ? 2 : -2) - g, x + w - bow - 8 + g, y + 4 - g);
      c.quadraticCurveTo(x + w - bow + g, y + 5 - g, x + w - bow + 1 + g, y + 14);
      c.quadraticCurveTo(x + w + (bow ? 3 : 0) + g, y + h / 2, x + w - bow + g, y + h - 13);
      c.quadraticCurveTo(x + w - bow - 1 + g, y + h - 4 + g, x + w - bow - 10 + g, y + h - 3 + g);
      c.quadraticCurveTo(x + w / 2, y + h + (bow ? 2 : -2) + g, x + bow + 10 - g, y + h - 3 + g);
      c.quadraticCurveTo(x + bow + 1 - g, y + h - 4 + g, x + bow - g, y + h - 13);
      c.quadraticCurveTo(x - (bow ? 3 : 0) - g, y + h / 2, x + bow - 1 - g, y + 14);
      c.quadraticCurveTo(x + bow - g, y + 5 - g, x + bow + 8 - g, y + 4 - g);
      c.closePath();
    };
    k.save();
    shape(k, -2);
    k.clip();
    k.drawImage(img, 0, 0);
    k.restore();
    b.fillStyle = '#070707';
    shape(b, 5);
    b.fill();
  });

  // The printing on the door glass sits in front of the tape: keep only its light pixels.
  const [glass, g] = make();
  const area = [100, 1090, 670, 74];
  g.drawImage(img, ...area, ...area);
  const px = g.getImageData(...area);
  for (let i = 0; i < px.data.length; i += 4) {
    const light = Math.max(px.data[i], px.data[i + 1], px.data[i + 2]);
    px.data[i] = px.data[i + 1] = px.data[i + 2] = 236;
    px.data[i + 3] = Math.max(0, Math.min(255, (light - 120) * 2.6));
  }
  g.putImageData(px, area[0], area[1]);

  return { body: body.toDataURL('image/webp', 0.9), keys: keys.toDataURL('image/webp', 0.92), glass: glass.toDataURL('image/webp', 0.92) };
}

app.whenReady().then(async () => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', PHOTO, '-vf',
    'scale=3176:3176:flags=lanczos,'
    + 'perspective=x0=1004:y0=314:x1=2246:y1=392:x2=821:y2=2827:x3=2043:y3=2978:interpolation=cubic:sense=source,'
    + 'scale=1240:2520:flags=lanczos', FLAT]);
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,');
  const src = `data:image/png;base64,${fs.readFileSync(FLAT).toString('base64')}`;
  const out = await win.webContents.executeJavaScript(`(${compose})(${JSON.stringify(src)})`);
  for (const [name, url] of Object.entries(out)) {
    fs.writeFileSync(path.join(name === 'body' ? __dirname : UI, `player-${name}.webp`), Buffer.from(url.split(',')[1], 'base64'));
  }
  app.quit();
});

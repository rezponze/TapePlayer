// Makes build/icon.icns (Mac), build/icon.ico (Windows) and build/icon.png (README) from the player in src/ui with a cassette from tape-template inside.
// Run: npx electron build/make-icon.js
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'icon.icns');
const read = (file, encoding = 'base64') => fs.readFileSync(path.join(ROOT, file), encoding);

const tape = read('tape-template/tape-template.svg', 'utf8')
  .replace('fill="#1f7fb5"', 'fill="#e8602c"')
  .replace('font-size="84"', 'font-size="150"').replace('y="452"', 'y="522"').replace('ALBUM TITLE', 'MIX TAPE')
  .replace(/ *<text id="(artist|small-print)".*\n/g, '')
  .replace(/ *<path id="writing-lines".*\n/, '');
const images = {
  body: `data:image/jpeg;base64,${read('src/ui/player-body.jpeg')}`,
  keys: `data:image/webp;base64,${read('src/ui/player-keys.webp')}`,
  tape: `data:image/svg+xml;base64,${Buffer.from(tape).toString('base64')}`,
};

// Runs in the page, after cassette.js.
async function compose(sources, Cassette, crop) {
  const img = {};
  for (const [name, src] of Object.entries(sources)) {
    img[name] = new Image();
    img[name].src = src;
    await img[name].decode();
  }

  // The app's own drawing code puts the reels and tape on the cassette.
  const layers = [0, 1].map(() => {
    const c = document.createElement('canvas');
    c.style.cssText = 'position:absolute;width:900px;height:570px';
    document.body.append(c);
    return c;
  });
  const cassette = new Cassette(...layers);
  cassette.setImage(img.tape);
  cassette.draw(0.4);

  // The player, in the pixels of its 1240 x 2458 picture.
  const player = Object.assign(document.createElement('canvas'), { width: 1240, height: 2458 });
  const p = player.getContext('2d');
  p.imageSmoothingQuality = 'high';
  p.drawImage(img.body, 0, 0, 1240, 2458);
  for (const layer of layers) p.drawImage(layer, 168, 1104, 900, 570);
  p.drawImage(img.keys, 0, 0);
  p.fillStyle = '#dfdcd2';
  p.fillRect(152, 1779, 138, 64);
  p.fillStyle = '#17191a';
  p.font = '54px Menlo';
  p.textAlign = 'center';
  [0, 1, 2].forEach((i) => p.fillText('042'[i], 175 + i * 46, 1830));
  const led = p.createRadialGradient(934, 1830, 2, 934, 1830, 40);
  led.addColorStop(0, '#ffd9cf');
  led.addColorStop(0.3, '#ff4a2e');
  led.addColorStop(0.45, 'rgb(255 60 30 / .5)');
  led.addColorStop(1, 'rgb(255 60 30 / 0)');
  p.fillStyle = led;
  p.fillRect(890, 1786, 88, 88);

  // Apple's icon grid: an 824 px rounded square centred on a 1024 px canvas.
  const shape = new Path2D();
  shape.roundRect(100, 100, 824, 824, 185);
  const render = (size, zoom = 1) => {
    const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const g = c.getContext('2d');
    const k = size / 1024;
    g.scale(k, k);
    g.translate(512, 512);
    g.scale(zoom, zoom);
    g.translate(-512, -512);
    g.imageSmoothingQuality = 'high';
    g.save();
    g.shadowColor = 'rgba(0,0,0,.3)';
    g.shadowBlur = 20 * k;
    g.shadowOffsetY = 10 * k;
    g.fill(shape);
    g.restore();
    g.clip(shape);
    g.fillStyle = '#eee0c4';
    g.fillRect(100, 100, 824, 824);
    g.save(); // the app's stripes
    g.translate(512, 512);
    g.rotate(-28 * Math.PI / 180);
    ['#e3b04f', '#ec7f3c', '#d14a30', '#6b2429'].forEach((colour, i) => {
      g.fillStyle = colour;
      g.fillRect(-700, -196 + i * 100, 1400, 88);
    });
    g.restore();
    const { width, bottom } = crop;
    const height = width * 2458 / 1240;
    const x = 512 - width / 2;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.6)';
    g.shadowBlur = 40 * k;
    g.shadowOffsetY = 12 * k;
    g.fillRect(x + 2, bottom - height, width - 4, height - 2);
    g.restore();
    g.drawImage(player, x, bottom - height, width, height);
    return c.toDataURL('image/png').split(',')[1];
  };
  const set = (sizes, zoom) => Object.fromEntries(sizes.map((s) => [s, render(s, zoom)]));
  // Windows icons fill their square, without the margin Apple asks for.
  return { mac: set([64, 128, 256, 512, 1024]), win: set([16, 24, 32, 48, 64, 128, 256], 1.2) };
}

// Width of the player and position of its foot in the icon. The speaker grille runs off the top.
const CROP = { width: 610, bottom: 880 };

// An .ico file is a small directory followed by the PNGs.
function makeIco(pngs) {
  const images = Object.entries(pngs).map(([size, data]) => [Number(size), Buffer.from(data, 'base64')]);
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, data], i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size % 256; // 0 means 256
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(([, data]) => data)]);
}

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tapeplayer-icon-'));
  try {
    const win = new BrowserWindow({ show: false, width: 1000, height: 700 });
    await win.loadURL('about:blank');
    const { mac: png, win: ico } = await win.webContents.executeJavaScript(
      `(() => { ${read('src/ui/cassette.js', 'utf8')}\nreturn (${compose})(${JSON.stringify(images)}, Cassette, ${JSON.stringify(CROP)}); })()`);
    const set = path.join(tmp, 'icon.iconset');
    fs.mkdirSync(set);
    // No 16 or 32 px files: macOS puts those on a grey tile, but scales the 64 px one cleanly.
    for (const s of [32, 128, 256, 512]) {
      if (s > 32) fs.writeFileSync(path.join(set, `icon_${s}x${s}.png`), png[s], 'base64');
      fs.writeFileSync(path.join(set, `icon_${s}x${s}@2x.png`), png[s * 2], 'base64');
    }
    execFileSync('iconutil', ['-c', 'icns', set, '-o', OUT]);
    fs.writeFileSync(path.join(__dirname, 'icon.png'), png[512], 'base64'); // shown in the README
    fs.writeFileSync(path.join(__dirname, 'icon.ico'), makeIco(ico));
    console.log('wrote', OUT);
    app.exit(0);
  } catch (err) {
    console.error(err);
    app.exit(1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

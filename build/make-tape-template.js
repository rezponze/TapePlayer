// Exports the PNG versions of tape-template/tape-template.svg.
// Run: npx electron build/make-tape-template.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '../tape-template');
const svg = fs.readFileSync(path.join(DIR, 'tape-template.svg'), 'utf8');
const without = (source, id) => source.replace(new RegExp(`  <g id="${id}"[\\s\\S]*?\\n  </g>\\n`), '');

const blank = without(svg, 'text');
// The background gets the same opening as the shell, so artwork placed underneath shows through.
const label = /<clipPath id="label-shape"><path d="([^"]+)"/.exec(svg)[1];
const frame = without(blank, 'label').replace(/<rect id="background"[^>]*fill="([^"]+)"\/>/,
  (_, fill) => `<path id="background" fill="${fill}" fill-rule="evenodd" d="M0 0H2400V1600H0Z${label}"/>`);

const render = (source) => `(async () => {
  const img = new Image();
  img.src = 'data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}';
  await img.decode();
  const c = Object.assign(document.createElement('canvas'), { width: 2400, height: 1600 });
  c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/png').split(',')[1];
})()`;

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    for (const [name, source] of [['tape-blank.png', blank], ['tape-frame.png', frame]]) {
      fs.writeFileSync(path.join(DIR, name), await win.webContents.executeJavaScript(render(source)), 'base64');
      console.log('wrote', name);
    }
    app.exit(0);
  } catch (err) {
    console.error(err);
    app.exit(1);
  }
});

// Starts a packaged app with a two-track test album and checks that it really plays.
// Run: node test/smoke.js <path to the app's executable> [folder for screenshots]
const { spawn } = require('node:child_process');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const exe = path.resolve(process.argv[2]);
const shots = path.resolve(process.argv[3] || 'dist/screenshots');
const PORT = 9391;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tapeplayer-test-'));
const album = path.join(tmp, 'albums', 'Smoke Test #1');
fs.cpSync(path.join(__dirname, 'albums', 'Smoke'), album, { recursive: true });
fs.copyFileSync(path.join(__dirname, '../tape-template/tape-blank.png'), path.join(album, 'tape.png'));
fs.copyFileSync(path.join(__dirname, '../build/icon.png'), path.join(album, 'cover.png'));
const user = path.join(tmp, 'user');
fs.mkdirSync(user);
fs.writeFileSync(path.join(user, 'settings.json'), JSON.stringify({ albumsRoot: path.join(tmp, 'albums') }));
fs.mkdirSync(shots, { recursive: true });

async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(fn).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await wait(200);
  }
}

(async () => {
  const child = spawn(exe, [`--user-data-dir=${user}`, `--remote-debugging-port=${PORT}`, '--mute-audio'], { stdio: 'inherit' });
  let failed = false;
  try {
    const page = await until('the window', async () =>
      (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('tape://')), 40000);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    const waiting = new Map();
    let id = 0;
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    };
    const cdp = (method, params = {}) => new Promise((ok, no) => {
      waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
    const js = async (expression) => {
      const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    const press = async (key, code, keyCode) => {
      for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
    };
    const shot = async (name) => {
      const { data } = await cdp('Page.captureScreenshot');
      fs.writeFileSync(path.join(shots, `${name}.png`), data, 'base64');
    };
    const pass = (what) => console.log(`ok  ${what}`);

    await until('the album', () => js('!!state.album && document.getElementById("cover").naturalWidth > 0'));
    assert.equal(await js('state.album.tracks.map((t) => t.title).join()'), '01 Tone 1,02 Tone 2');
    pass('album, cassette and cover load');

    assert.ok(await js('document.fonts.load(\'16px "PT Mono Bundled"\').then((f) => f.length === 1)'));
    pass('bundled font loads');

    await press(' ', 'Space', 32);
    await until('playback', () => js('state.mode === "play" && state.position > 1'));
    pass('Space plays');
    await shot('playing');

    await until('track 2', () => js('state.index === 1 && state.position > state.starts[1] + 0.5'));
    pass('runs on to track 2');

    await until('end of tape', () => js('state.mode === "stop"'));
    pass('stops at the end of the tape');

    await js('document.querySelector(".mini[data-key=prev]").click()');
    await until('previous track', () => js('state.position < state.total - 1'));
    pass('previous track winds back');

    await press('e', 'KeyE', 69);
    await until('eject', () => js('!!state.ejected'));
    pass('E ejects');
  } catch (err) {
    failed = true;
    console.error('FAILED', err);
  } finally {
    child.kill();
    await wait(1500);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  process.exit(failed ? 1 : 0);
})();

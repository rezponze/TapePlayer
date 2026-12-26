// Builds a double-clickable app in dist/.
// Run: npm run package                  for this computer
//      npm run package -- win32 x64     for Windows
//      npm run package -- darwin x64    for Intel Macs
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const root = path.join(__dirname, '..');

(async () => {
  const { packager } = await import('@electron/packager');
  const [dir] = await packager({
    dir: root,
    out: process.env.OUT || path.join(root, 'dist'),
    name: 'TapePlayer',
    platform,
    arch,
    overwrite: true,
    icon: path.join(__dirname, platform === 'win32' ? 'icon.ico' : 'icon.icns'),
    appBundleId: 'local.tapeplayer',
    win32metadata: { CompanyName: 'rezponze', FileDescription: 'TapePlayer', ProductName: 'TapePlayer' },
    ignore: [/^\/(albums|images|dist|tape-template|test|\.git|\.github)($|\/)/, /\.DS_Store/],
  });
  if (platform === 'darwin') {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', path.join(dir, 'TapePlayer.app')], { stdio: 'inherit' });
  }
  console.log(dir);
})();

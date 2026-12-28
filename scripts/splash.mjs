// Draws build/splash.bmp, shown while the single-file program unpacks itself, from the same page
// the program shows while it loads. Run it again after changing electron/splash.
//   npx electron scripts/splash.mjs   (on Linux without a screen: xvfb-run -a npx electron …)
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
// Not a top-level await: Electron is ready only once this module has loaded.
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 520, height: 300, frame: false, show: true });
  await win.loadFile(path.join(root, 'electron/splash/splash.html'), { query: { square: '1' } });
  await new Promise((done) => setTimeout(done, 500));
  const image = await win.webContents.capturePage();
  const { width, height } = image.getSize();
  const pixels = image.toBitmap(); // BGRA, top row first
  const stride = Math.ceil((width * 3) / 4) * 4;
  const bmp = Buffer.alloc(54 + stride * height);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(width, 18);
  bmp.writeInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  bmp.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      pixels.copy(bmp, 54 + (height - 1 - y) * stride + x * 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
  fs.writeFileSync(path.join(root, 'build/splash.bmp'), bmp);
  app.quit();
});

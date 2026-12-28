// Draws the program's icons from the company's logo (electron/splash/logo.svg): the whole logo
// where it can be read, and its mark alone in the small sizes. The .ico needs ImageMagick.
//   npx electron scripts/icons.mjs   (on Linux without a screen: xvfb-run -a npx electron …)
import { app, BrowserWindow } from 'electron';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const logo = fs.readFileSync(path.join(root, 'electron/splash/logo.svg'), 'utf8');
const url = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
// The mark is the logo's upper part.
const MARK = { image: url(logo.replace('viewBox="0 0 2084 1850"', 'viewBox="0 0 2084 1175"').replace('height="1850"', 'height="1175"')), width: 2084, height: 1175 };
const WHOLE = { image: url(logo), width: 2084, height: 1850 };

/** A white tile with the logo in it. `square`: no rounded corners, for systems that round them. */
const draw = async (size, { image, width, height }, square) => {
  const picture = Object.assign(new Image(), { src: image });
  await picture.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(0, 0, size, size, square ? 0 : size * 0.18);
  g.fill();
  if (!square && size >= 48) {
    g.strokeStyle = '#d9dce1';
    g.lineWidth = Math.max(1, size / 128);
    g.beginPath();
    g.roundRect(g.lineWidth / 2, g.lineWidth / 2, size - g.lineWidth, size - g.lineWidth, size * 0.18);
    g.stroke();
  }
  const w = size * (size < 48 ? 0.86 : 0.7);
  const h = (w * height) / width;
  g.drawImage(picture, (size - w) / 2, (size - h) / 2, w, h);
  return canvas.toDataURL('image/png').split(',')[1];
};
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const png = async (size, square = false, art = size < 128 ? MARK : WHOLE) =>
    Buffer.from(
      await win.webContents.executeJavaScript(
        `(${draw})(${size}, ${JSON.stringify(art)}, ${square})`,
      ),
      'base64',
    );
  const save = async (file, size, square, art) =>
    fs.writeFileSync(path.join(root, file), await png(size, square, art));
  for (const size of [16, 32, 48]) await save(`app/public/favicon-${size}x${size}.png`, size);
  await save('app/public/apple-touch-icon.png', 180, true);
  // Shown small, beside the program's name.
  await save('app/public/icons/icon-192.png', 192, false, MARK);
  await save('app/public/icons/icon-512.png', 512);
  await save('app/icon-128.png', 128);
  await save('app/icon.png', 1024);
  await save('build/icon.png', 1024);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
  const ico = async (file, sizes) => {
    const parts = [];
    for (const size of sizes) {
      parts.push(path.join(work, `${size}.png`));
      fs.writeFileSync(parts.at(-1), await png(size));
    }
    execFileSync('convert', [...parts, path.join(root, file)]);
  };
  await ico('build/icon.ico', [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  await ico('app/public/favicon.ico', [16, 32, 48]);
  app.quit();
});

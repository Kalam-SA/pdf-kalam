// Rounds the corners of the picture the portable .exe shows while it unpacks itself, as those of
// electron/splash/splash.html. electron-builder has no setting for it, so this adds three calls to
// its template; if Windows refused them the picture would only keep its square corners.
import fs from 'node:fs';
import path from 'node:path';
const file = path.resolve(import.meta.dirname, '../node_modules/app-builder-lib/templates/nsis/portable.nsi');
const RADIUS = 24;
const mark = '    BgImage::SetBg $PLUGINSDIR\\splash.bmp\n';
// Without the calls of an earlier run, which may have had another size.
const template = fs
  .readFileSync(file, 'utf8')
  .replace(/^ +System::Call '.*(?:NSISBGImage|CreateRoundRectRgn|SetWindowRgn).*\n/gm, '');
if (!template.includes(mark)) throw new Error('portable.nsi has changed: review scripts/portable.mjs.');
const picture = fs.readFileSync(path.resolve(import.meta.dirname, '../build/splash.bmp'));
const [width, height] = [18, 22].map((at) => picture.readInt32LE(at));
const calls = `    System::Call 'user32::FindWindow(t "NSISBGImage", p 0) p .r0'
    System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i ${width + 1}, i ${height + 1}, i ${RADIUS * 2}, i ${RADIUS * 2}) p .r1'
    System::Call 'user32::SetWindowRgn(p r0, p r1, i 1)'
`;
fs.writeFileSync(file, template.replace(mark, () => mark + calls));

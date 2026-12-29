// electron-builder gets the uninstaller by running the installer with Wine when it works on Linux.
// On a Mac it reads it from the file instead, which does as well here and needs no Wine.
import fs from 'node:fs';
import path from 'node:path';
const file = path.resolve(import.meta.dirname, '../node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js');
const source = fs.readFileSync(file, 'utf8');
const before = 'if ((0, macosVersion_1.isMacOsCatalina)()) {';
const after = "if (process.platform !== 'win32') {";
if (source.includes(before)) fs.writeFileSync(file, source.replace(before, after));
else if (!source.includes(after)) throw new Error('NsisTarget.js has changed: review scripts/installer.mjs.');

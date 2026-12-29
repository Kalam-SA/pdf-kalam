// Makes the programs that people get, in release/: the installer, the portable .exe and the .zip.
//   node scripts/dist.mjs [targets of electron-builder, all three if none]
// PDF_KALAM_COMPANY=folder packs a company's own settings into them (see electron/company.cjs).
// Without it they are the public ones, with no sign-in.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import './portable.mjs';
import './installer.mjs';
const root = path.resolve(import.meta.dirname, '..');
const { build } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const company = process.env.PDF_KALAM_COMPANY;
if (company) {
  const from = path.resolve(company);
  JSON.parse(fs.readFileSync(path.join(from, 'empresa.json'), 'utf8')); // Better now than when it opens.
  build.extraResources.push({ from, to: 'empresa' });
}
const settings = path.join(root, 'build', `.dist-${process.pid}.json`);
fs.writeFileSync(settings, JSON.stringify(build));
const targets = process.argv.slice(2);
try {
  const { status } = spawnSync(
    process.execPath,
    [
      path.join(root, 'node_modules/electron-builder/cli.js'),
      ...['--win', ...(targets.length ? targets : ['nsis', 'portable', 'zip'])],
      ...['--x64', '--publish', 'never', '--config', settings],
    ],
    { cwd: root, stdio: 'inherit' },
  );
  process.exitCode = status ?? 1;
} finally {
  fs.rmSync(settings);
}
console.log(company ? `With the settings of ${company}` : 'Public programs: no sign-in');

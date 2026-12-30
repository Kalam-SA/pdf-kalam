// Makes the programs that people get, in release/: the portable .exe, the .zip and the .msi.
//   node scripts/dist.mjs [targets: portable zip msi, all three if none]
// PDF_KALAM_COMPANY=folder packs a company's own settings into them (see electron/company.cjs).
// Without it they are the public ones, with no sign-in.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import './portable.mjs';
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
const targets = process.argv.length > 2 ? process.argv.slice(2) : ['portable', 'zip', 'msi'];
const others = targets.filter((one) => one !== 'msi');
const run = (...args) => {
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
};
process.on('exit', () => fs.rmSync(settings, { force: true }));
run(
  path.join(root, 'node_modules/electron-builder/cli.js'),
  ...['--win', ...(others.length ? others : ['dir'])],
  ...['--x64', '--publish', 'never', '--config', settings],
);
if (targets.includes('msi')) run(path.join(root, 'scripts/msi.mjs'));
console.log(company ? `With the settings of ${company}` : 'Public programs: no sign-in');

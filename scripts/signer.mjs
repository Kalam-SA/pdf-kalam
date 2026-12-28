// Builds build/signer/PDF_KALAM-firma.exe from signer/, with the C# compiler that comes with
// Windows, or with Mono's (package mono-mcs) on Linux.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'build/signer/PDF_KALAM-firma.exe');
fs.mkdirSync(path.dirname(out), { recursive: true });
const compiler =
  process.platform === 'win32'
    ? path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
    : 'mcs';
execFileSync(
  compiler,
  [
    '-nologo',
    '-optimize+',
    '-target:winexe',
    '-r:System.Core.dll',
    `-win32icon:${path.join(root, 'build/icon.ico')}`,
    `-out:${out}`,
    path.join(root, 'signer/PDF_KALAM-firma.cs'),
  ].filter((arg) => compiler !== 'mcs' || arg !== '-nologo'),
  { stdio: 'inherit' },
);
console.log(path.relative(root, out));

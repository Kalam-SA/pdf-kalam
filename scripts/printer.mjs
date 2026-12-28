// Builds build/printer/PDF_KALAM-impresion.exe from printer/, with the C# compiler that comes with
// Windows, or with Mono's (package mono-mcs) on Linux, and puts PDFium next to it. PDFium draws
// the pages; it comes from NuGet, always the same version and the same file.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const VERSION = '162.0.8230';
const FILES = {
  win32: {
    entry: 'runtimes/win-x64/native/pdfium.dll',
    sha256: '1e87882fd4e480fc1ced12d6fb5c1b39f0d920f00a228832422cc8bbc128cb8f',
  },
  // To try the drawing under Mono; not shipped.
  linux: {
    entry: 'runtimes/linux-x64/native/libpdfium.so',
    sha256: '340067b494c56e33cd99e952cb0f35e34b66e2bc5a92681b877ea3a54162c931',
  },
};
const root = path.resolve(import.meta.dirname, '..');
const folder = path.join(root, 'build/printer');
fs.mkdirSync(folder, { recursive: true });

/** One file out of a zip (a NuGet package is one). */
function unzip(zip, name) {
  for (let at = zip.lastIndexOf('PK\x01\x02'); at >= 0; at = zip.lastIndexOf('PK\x01\x02', at - 1)) {
    const length = zip.readUInt16LE(at + 28);
    if (zip.toString('utf8', at + 46, at + 46 + length) !== name) continue;
    const start = zip.readUInt32LE(at + 42);
    const data = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const body = zip.subarray(data, data + zip.readUInt32LE(at + 20));
    return zip.readUInt16LE(at + 10) ? inflateRawSync(body) : body;
  }
  throw new Error(`${name} is not in the package.`);
}

async function pdfium(system, to) {
  const { entry, sha256 } = FILES[system];
  const file = path.join(to, path.basename(entry));
  const good = (bytes) => createHash('sha256').update(bytes).digest('hex') === sha256;
  if (fs.existsSync(file) && good(fs.readFileSync(file))) return;
  const id = `bblanchon.pdfium.${system}`;
  const response = await fetch(
    `https://api.nuget.org/v3-flatcontainer/${id}/${VERSION}/${id}.${VERSION}.nupkg`,
  );
  if (!response.ok) throw new Error(`PDFium could not be downloaded (${response.status}).`);
  const bytes = unzip(Buffer.from(await response.arrayBuffer()), entry);
  if (!good(bytes)) throw new Error('The PDFium downloaded is not the expected one.');
  fs.mkdirSync(to, { recursive: true });
  fs.writeFileSync(file, bytes);
}

const out = path.join(folder, 'PDF_KALAM-impresion.exe');
const windows = process.platform === 'win32';
execFileSync(
  windows ? path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe') : 'mcs',
  [
    ...(windows ? ['-nologo'] : []),
    '-optimize+',
    '-target:winexe',
    '-platform:x64',
    '-r:System.Core.dll',
    '-r:System.Web.Extensions.dll',
    `-win32icon:${path.join(root, 'build/icon.ico')}`,
    `-out:${out}`,
    path.join(root, 'printer/PDF_KALAM-impresion.cs'),
  ],
  { stdio: 'inherit' },
);
await pdfium('win32', folder);
if (process.platform === 'linux') await pdfium('linux', path.join(root, 'build/printer-linux'));
console.log(path.relative(root, out));

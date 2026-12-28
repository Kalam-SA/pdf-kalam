// Stands in for PDF_KALAM-impresion.exe in tests/printing.mjs: two printers that exist nowhere.
// Keeps what it is asked to print in the folder FAKE_PRINTER_OUT.
import fs from 'node:fs';
import path from 'node:path';

const out = process.env.FAKE_PRINTER_OUT;
const say = (answer) => process.stdout.write(`${JSON.stringify(answer)}\n`);
const action = process.argv[2];
const even = (margin) => ({ margins: Array(4).fill(margin), marginsLandscape: Array(4).fill(margin) });
const settings = (change = {}) => ({
  devmode: 'AAAA',
  paper: 9,
  bin: 7,
  landscape: false,
  copies: 1,
  collate: true,
  duplex: 1,
  color: true,
  ...change,
});
const PRINTERS = {
  'Oficina A3': {
    papers: [
      { id: 9, name: 'A4', size: [21000, 29700], ...even(420) },
      { id: 8, name: 'A3', size: [29700, 42000], ...even(420) },
      { id: 11, name: 'A5', size: [14800, 21000], ...even(420) },
    ],
    bins: [
      { id: 7, name: 'Automática' },
      { id: 257, name: 'Bandeja 1' },
      { id: 258, name: 'Bandeja 2' },
    ],
    duplex: true,
    color: true,
    collate: true,
    copies: 999,
  },
  'Obra A4': {
    papers: [{ id: 9, name: 'A4', size: [21000, 29700], ...even(600) }],
    bins: [],
    duplex: false,
    color: false,
    collate: false,
    copies: 1,
  },
};

const chunks = [];
let started = false;
process.stdin.on('data', (chunk) => {
  chunks.push(chunk);
  const all = Buffer.concat(chunks);
  const end = all.indexOf('\n');
  if (started || end < 0) return;
  const request = JSON.parse(all.toString('utf8', 0, end));
  const bytes = all.subarray(end + 1);
  if (bytes.length < (request.length ?? 0)) return;
  started = true;
  if (action === 'list') say({ printers: Object.keys(PRINTERS), usual: 'Oficina A3' });
  else if (action === 'describe')
    say({
      ...PRINTERS[request.printer],
      settings: settings(request.devmode === 'BBBB' ? { devmode: 'BBBB', paper: 8, bin: 258, duplex: 2 } : {}),
    });
  else if (action === 'properties') {
    fs.writeFileSync(path.join(out, 'properties.json'), JSON.stringify(request));
    say({ settings: settings({ devmode: 'BBBB' }) });
  } else if (action === 'print') {
    fs.writeFileSync(path.join(out, 'job.json'), JSON.stringify(request));
    fs.writeFileSync(path.join(out, 'job.pdf'), bytes);
    request.pages.forEach((_page, i) => say({ page: i + 1 }));
    say({ done: true, otherPaper: false });
  }
  process.exit(0);
});

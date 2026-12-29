// PDF Kalam: the texts of a table are edited cell by cell.
import { afterEach, expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectText, pageSource } from '../src/core/text-edit.js';
import { groupTextRuns, replaceTextGroup } from '../src/core/text-group.js';
import { groupTextParagraphs } from '../src/core/text-paragraph.js';

const tasks = [];
afterEach(async () => {
  await Promise.all(tasks.splice(0).map((task) => task.destroy()));
});
async function read(bytes) {
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
  });
  tasks.push(task);
  const page = await (await task.promise).getPage(1),
    doc = await PDFDocument.load(bytes);
  const runs = await inspectText(doc, 0, page, pdfjs.OPS);
  return { doc, runs, groups: groupTextParagraphs(groupTextRuns(runs)) };
}
const metrics = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
const measure = (text) => metrics.widthOfTextAtSize(text, 10);
/** `copy` is the same font a second time, as Word embeds one for some of its lines. */
async function fixture(source, rotate = 0) {
  const doc = await PDFDocument.create(),
    page = doc.addPage([400, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed();
  const copy = doc.context.register(doc.context.lookup(font.ref).clone(doc.context));
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F: font.ref, G: copy } }));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(source)));
  page.node.set(PDFName.of('Rotate'), doc.context.obj(rotate));
  return doc.save();
}
const text = (x, y, string, font = 'F') =>
  `BT /${font} 10 Tf 1 0 0 1 ${x} ${y} Tm (${string}) Tj ET\n`;
/** The borders of a table, in the thin filled boxes that Word draws them with. */
function grid(xs, ys) {
  let out = '';
  for (const y of ys)
    for (let i = 1; i < xs.length; i++)
      out += `${xs[i - 1]} ${y} ${xs[i] - xs[i - 1]} 0.48 re f*\n`;
  for (const x of xs)
    for (let i = 1; i < ys.length; i++) out += `${x} ${ys[i]} 0.48 ${ys[i - 1] - ys[i]} re f*\n`;
  return out;
}
const xs = [40, 140, 240, 340],
  ys = [320, 290, 260, 230];
const centred = (string, x0, x1) => (x0 + x1 - measure(string)) / 2;
const table =
  text(45, 308, 'Red de seguridad') +
  text(45, 296, 'de la fachada') +
  text(centred('12', 140, 240), 308, '12') +
  text(335 - measure('98,00'), 308, '98,00') +
  text(45, 278, 'Vallas') +
  text(centred('4', 140, 240), 278, '4') +
  text(335 - measure('1.234,50'), 278, '1.234,50') +
  text(45, 248, 'Otros') +
  text(centred('1500', 140, 240), 248, '1500') +
  text(335 - measure('7,00'), 248, '7,00') +
  grid(xs, ys);
const find = ({ groups }, wanted) => groups.find((group) => group.text.trim() === wanted);
const reach = (group) => [
  group.transform[4],
  group.transform[4] +
    (group.advance / group.state.size) * Math.hypot(...group.transform.slice(0, 2)),
];

it('takes each cell whole, as wide as its column, on its own side', async () => {
  const r = await read(await fixture(table));
  const seen = r.groups.map((group) => [group.text, group.paragraph?.align ?? 'left']);
  expect(seen).toEqual([
    ['Red de seguridad de la fachada', 'left'],
    ['12', 'center'],
    ['98,00', 'right'],
    ['Vallas', 'left'],
    ['4', 'center'],
    ['1.234,50', 'right'],
    ['Otros', 'left'],
    ['1500', 'center'],
    ['7,00', 'right'],
  ]);
  r.groups.forEach((group, i) => {
    const [start, end] = reach(group);
    expect(start).toBeGreaterThan(xs[i % 3]);
    expect(end).toBeLessThan(xs[(i % 3) + 1]);
    expect(end - start).toBeGreaterThan(80);
  });
});

it('keeps an amount at the right and a figure in the middle once edited, and again', async () => {
  let r = await read(await fixture(table));
  const edits = [
    ['98,00', '12.098,00'],
    ['4', '4000'],
  ];
  for (const [from, to] of [...edits, ['12.098,00', '8,00']]) {
    const group = find(r, from);
    await replaceTextGroup(r.doc, 0, group, to);
    r = await read(await r.doc.save());
    expect(find(r, to).paragraph.align).toBe(group.paragraph.align);
  }
  const at = (string) => r.runs.find((run) => run.text === string).transform[4];
  expect(at('8,00') + measure('8,00')).toBeCloseTo(335, 1);
  expect(at('4000') + measure('4000') / 2).toBeCloseTo(190, 1);
  expect(r.groups).toHaveLength(9);
});

it('places every line of a wrapped cell by its side', async () => {
  const r = await read(await fixture(table));
  const group = find(r, '98,00'),
    value = 'uno\ncuarenta';
  await replaceTextGroup(r.doc, 0, group, value, {
    reflow: true,
    paragraph: { ...group.paragraph, softBreaks: [3] },
  });
  const after = await read(await r.doc.save());
  for (const word of ['uno', 'cuarenta']) {
    const run = after.runs.find((one) => one.text === word);
    expect(run.transform[4] + measure(word)).toBeCloseTo(335, 1);
  }
  expect(find(after, 'unocuarenta')).toBeTruthy();
});

it('does not join two cells whose texts nearly touch', async () => {
  const long = 'Andamio de la fachad';
  const r = await read(
    await fixture(text(139 - measure(long), 278, long) + text(142, 278, 'Dos') + grid(xs, ys)),
  );
  expect(r.groups.map((group) => group.text)).toEqual([long, 'Dos']);
});

it('finds the cells of a page turned on its side', async () => {
  const turned = `q 0 1 -1 0 400 0 cm ${table} Q`;
  const r = await read(await fixture(turned, 90));
  expect(find(r, '98,00').paragraph.align).toBe('right');
  expect(find(r, 'Red de seguridad de la fachada')).toBeTruthy();
});

it('does not take a frame around some text for a table', async () => {
  const r = await read(await fixture(text(60, 300, 'Nota suelta') + grid([40, 340], [320, 200])));
  expect(r.groups[0].paragraph).toBeUndefined();
});

it('lets the text of a Word cell grow past the box that clips it', async () => {
  // Word clips the cell, and inside it each of its texts and the space that ends it.
  const clip = '40 290 100 30 re W* n ';
  const cell = `q ${clip} /P <</MCID 0>> BDC q ${clip}${text(45, 308, 'Red')}Q q ${clip}${text(45 + measure('Red'), 308, ' ', 'G')}Q Q EMC\n`;
  const r = await read(await fixture(cell + text(145, 308, '12') + grid(xs, ys)));
  const group = find(r, 'Red');
  expect(group.text).toBe('Red ');
  await replaceTextGroup(r.doc, 0, group, 'Red nueva');
  expect(pageSource(r.doc.getPage(0))).not.toContain('W*');
});

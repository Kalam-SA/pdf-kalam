// PDF Kalam: the paragraphs that Word writes are edited whole.
import { afterEach, expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectText } from '../src/core/text-edit.js';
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
it('joins the lines of a paragraph written with two copies of one font', async () => {
  const lines = [
    'Creadas las filas de precio con la',
    'tabla de 2025, que es la vigente',
    'en la provincia.',
  ];
  const r = await read(
    await fixture(
      lines.map((line, i) => text(40, 300 - i * 12, line, i === 1 ? 'G' : 'F')).join(''),
    ),
  );
  expect(r.groups.map((group) => group.text)).toEqual([lines.join(' ')]);
});

it('keeps the hyphen between two figures where a line broke', async () => {
  const r = await read(
    await fixture(
      text(40, 300, 'Faltan todas las tablas de 2025-') + text(40, 288, '2026 de la provincia.'),
    ),
  );
  expect(r.groups[0].text).toBe('Faltan todas las tablas de 2025-2026 de la provincia.');
});

it('leaves out the space in another font that Word ends a paragraph with', async () => {
  const source = (string) =>
    `0.4 g ${text(40, 300, string)}0 g BT /G 12 Tf 1 0 0 1 ${40 + measure(string)} 300 Tm ( ) Tj ET`;
  const r = await read(await fixture(source('Nueve personas')));
  expect(r.groups.map((group) => group.text)).toEqual(['Nueve personas']);
  await replaceTextGroup(r.doc, 0, r.groups[0], 'Nueve personas hoy');
  const after = await read(await r.doc.save());
  expect(after.runs.filter((run) => run.text.trim()).map((run) => run.state.size)).toEqual([10]);
});

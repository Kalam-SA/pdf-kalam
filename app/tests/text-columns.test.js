// PDF Kalam: a table row written as one string is edited column by column.
import { afterEach, expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import { inspectText, pageSource } from '../src/core/text-edit.js';
import { groupTextRuns, replaceTextGroup } from '../src/core/text-group.js';
import { groupTextParagraphs } from '../src/core/text-paragraph.js';

const tasks = [];
afterEach(async () => {
  await Promise.all(tasks.splice(0).map((task) => task.destroy()));
});
export async function read(bytes) {
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url)
      .pathname,
  });
  tasks.push(task);
  const page = await (await task.promise).getPage(1),
    doc = await PDFDocument.load(bytes);
  const runs = await inspectText(doc, 0, page, pdfjs.OPS);
  return { doc, page, runs, groups: groupTextParagraphs(groupTextRuns(runs)) };
}
async function fixture(source) {
  const doc = await PDFDocument.create(),
    page = doc.addPage([400, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F: font.ref } }));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(source)));
  return doc.save();
}
async function pixels({ page }) {
  const canvas = createCanvas(800, 800),
    canvasContext = canvas.getContext('2d');
  await page.render({ canvasContext, viewport: page.getViewport({ scale: 2 }) }).promise;
  return Buffer.from(canvasContext.getImageData(0, 0, 800, 800).data);
}
const texts = ({ groups }) => groups.map((group) => group.text);
const row =
  'BT /F 10 Tf 40 300 Td [(1) -2054 (22,40) -4264 (1) 14 (4,50) -1904 (227,36) -634 (0.70)] TJ ET';

it('finds the columns of a row shown as one string', async () => {
  const bytes = await fixture(row),
    r = await read(bytes);
  expect(texts(r)).toEqual(['1', '22,40', '14,50', '227,36', '0.70']);
  // Reading changes nothing in the document.
  expect(pageSource(r.doc.getPage(0))).toContain('-2054 (22,40)');
});

it('changes one amount, and leaves the other columns where they were', async () => {
  const before = await read(await fixture(row));
  const amount = before.groups[3];
  await replaceTextGroup(before.doc, 0, amount, '1.227,36');
  const after = await read(await before.doc.save());
  expect(texts(after)).toEqual(['1', '22,40', '14,50', '1.227,36', '0.70']);
  after.groups.forEach((group, i) =>
    group.transform.forEach((n, j) => expect(n).toBeCloseTo(before.groups[i].transform[j], 3)),
  );
  // And a second change to the same row.
  await replaceTextGroup(after.doc, 0, after.groups[1], '9,5');
  const again = await read(await after.doc.save());
  expect(texts(again)).toEqual(['1', '9,5', '14,50', '1.227,36', '0.70']);
  expect(again.groups[4].transform[4]).toBeCloseTo(before.groups[4].transform[4], 3);
});

it('draws the row exactly as before when a column is only moved and moved back', async () => {
  const bytes = await fixture(row),
    r = await read(bytes);
  await replaceTextGroup(r.doc, 0, r.groups[2], r.groups[2].text, {
    offset: [30, 0],
  });
  const moved = await read(await r.doc.save());
  await replaceTextGroup(moved.doc, 0, moved.groups[2], '14,50', {
    offset: [-30, 0],
  });
  expect(
    (await pixels(await read(await moved.doc.save()))).equals(await pixels(await read(bytes))),
  ).toBe(true);
});

it('keeps words together: jumps used as spaces, justified lines, and leaders', async () => {
  const lines = [
    '40 300 Td [(Two) -280 (words) -300 (here)] TJ',
    // Justified, with no spaces of its own.
    '0 -40 Td [(a) -800 (wide) -802 (justified) -799 (line)] TJ',
    // Justified, with spaces.
    '0 -40 Td [(wide ) -900 (spaces ) -900 (here)] TJ',
  ];
  const r = await read(await fixture(`BT /F 10 Tf ${lines.join(' ')} ET`));
  expect(texts(r)).toEqual(['Two words here', 'a wide justified line', 'wide spaces here']);
});

/** A line as Windows' Print to PDF writes it: clipped to its own box, by itself. */
const line = (x, y, text, width) =>
  `q ${x} ${y - 4} m ${x + width} ${y - 4} l ${x + width} ${y + 10} l ${x} ${y + 10} l h W* n
   0 0 0 rg BT /F 10 Tf 1 0 0 1 ${x} ${y} Tm [(${text})] TJ ET Q `;

it('joins the lines of a paragraph that are each clipped to their own box', async () => {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  // The hyphen that cuts a word comes in a box of its own, right after the line's.
  const broken = (y, text) => {
    const width = font.widthOfTextAtSize(text, 10);
    return line(40, y, text, width) + line(40 + width, y, '-', 5);
  };
  const bytes = await fixture(
    broken(300, 'Andamio modular formado por plataformas modula') +
      broken(288, 'res con rodapies, barandillas y red de protec') +
      line(40, 276, 'cion.', 40),
  );
  const r = await read(bytes);
  expect(texts(r)).toEqual([
    'Andamio modular formado por plataformas modulares con rodapies, barandillas y red de proteccion.',
  ]);
  // Without those clips the page looks the same.
  await replaceTextGroup(r.doc, 0, r.groups[0], r.groups[0].text, { offset: [10, 0] });
  const moved = await read(await r.doc.save());
  expect(pageSource(moved.doc.getPage(0))).not.toMatch(/W\*?\s+n/);
  await replaceTextGroup(moved.doc, 0, moved.groups[0], moved.groups[0].text, { offset: [-10, 0] });
  const back = await read(await moved.doc.save());
  // But for the faint edge a clip leaves on the letters beside it.
  const [was, is] = [await pixels(await read(bytes)), await pixels(back)];
  let differ = 0;
  for (let n = 0; n < was.length; n += 4) if (Math.abs(was[n + 3] - is[n + 3]) > 40) differ++;
  expect(differ).toBeLessThan(5);
});

it('shows all of a text made longer than the box that clipped it', async () => {
  const r = await read(await fixture(line(40, 300, 'Corto', 30)));
  await replaceTextGroup(r.doc, 0, r.groups[0], 'Corto pero ahora mucho mas largo');
  const next = await read(await r.doc.save()),
    image = await pixels(next);
  let right = 0;
  for (let i = 0; i < image.length; i += 4)
    if (image[i + 3] && image[i] < 128) right = Math.max(right, ((i / 4) % 800) / 2);
  expect(right).toBeGreaterThan(150);
});

it('keeps a clip that hides part of a text', async () => {
  const r = await read(await fixture(line(40, 300, 'Texto que no cabe en su celda', 40)));
  await replaceTextGroup(r.doc, 0, r.groups[0], 'Otro texto que no cabe en su celda');
  expect(pageSource(r.doc.getPage(0))).toMatch(/W\*\s+n/);
});

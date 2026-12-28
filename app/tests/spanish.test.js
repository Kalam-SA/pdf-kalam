import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addOcrTextLayer } from '../src/core/ocr.js';
import { translateSource } from '../scripts/i18n.mjs';
import es from '../src/i18n/es.json';

const fontBytes = readFileSync(new URL('../public/fonts/NotoSans-Regular.ttf', import.meta.url));
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(fontBytes));
});
afterEach(() => vi.restoreAllMocks());

describe('Spanish text', () => {
  it('keeps the plain letters that follow the same ones with an accent', async () => {
    const lines = ['Medición de la instalación según', 'Año dos mil presupuesto pingüino'];
    const result = {
      lines: lines.map((line, row) => ({
        words: line.split(' ').map((text, i) => ({
          text,
          bbox: { x0: 10 + i * 110, x1: 110 + i * 110, y0: 20 + row * 60, y1: 50 + row * 60 },
        })),
      })),
    };
    const doc = await PDFDocument.create();
    doc.addPage([600, 300]);
    await addOcrTextLayer(doc, 0, result, { imageWidth: 600, imageHeight: 300 });
    const pdf = await pdfjs.getDocument({ data: await doc.save() }).promise;
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const text = items.map((item) => item.str).join(' ').replace(/\s+/g, ' ');
    for (const line of lines) expect(text).toContain(line);
  });
});

describe('the Spanish interface', () => {
  const wrap = (code, file = '/src/editor.js') => translateSource(code, file, es);
  it('wraps texts with their arguments, and nested ones', () => {
    expect(wrap('toast(`Page ${n} of ${count()}`);')).toContain(
      '__t("Page {0} of {1}", (n), (count()))',
    );
    expect(wrap("f(`${n} ${n === 1 ? 'page' : 'pages'} selected`, 'Save');")).toContain('__t("Save")');
    expect(wrap("toast(`Rotate page ${on ? 'Save' : 1} clockwise`);")).toContain(
      '__t("Rotate page {0} clockwise", (on ? __t("Save") : 1))',
    );
  });
  it('leaves names the program compares or writes in the file', () => {
    for (const code of [
      "if (key === 'Delete') go();",
      "['Delete', 'Text'].includes(key);",
      "el('Text', { id: 'Save', class: 'Text' });",
      "const tool = ['x', y, 'Text'];",
    ])
      expect(wrap(code)).toBe(null);
    expect(wrap("dict.set(k, make('Highlight'));", '/src/core/annotations.js')).toBe(null);
  });
  it('keeps every argument the sentence needs in place', () => {
    for (const [english, spanish] of Object.entries(es)) {
      const slots = (text) => new Set(text.match(/\{\d+\}/g));
      for (const slot of slots(spanish)) expect(slots(english), english).toContain(slot);
    }
  });
});

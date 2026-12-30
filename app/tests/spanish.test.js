import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { NUMBER_FORMATS, NUMBER_POSITIONS, WATERMARK_SIZES } from '../src/core/page-marks.js';
import { STAMP_PRESETS } from '../src/core/stamp.js';
import { addOcrTextLayer } from '../src/core/ocr.js';
import { translateSource } from '../scripts/i18n.mjs';
import es from '../src/i18n/es.json';
import words from '../src/i18n/es-words.json';
import pt from '../src/i18n/pt-PT.json';
import ptWords from '../src/i18n/pt-PT-words.json';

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
    for (const [english, spanish] of Object.entries({ ...es, ...words })) {
      const slots = (text) => new Set(text.match(/\{\w+\}/g));
      for (const slot of slots(spanish)) expect(slots(english), english).toContain(slot);
    }
  });
  it('has the same texts in Portuguese, with the same arguments', () => {
    expect(Object.keys(pt)).toEqual(Object.keys(es));
    expect(Object.keys(ptWords)).toEqual(Object.keys(words));
    const slots = (text) => [...new Set(text.match(/\{\w+\}/g))].sort();
    for (const [key, text] of Object.entries({ ...ptWords, ...pt }))
      expect(slots(text), key).toEqual(slots({ ...words, ...es }[key]));
  });
  it('has the single words that dialogs put together', () => {
    const known = { ...words, ...es };
    const label = (word) => word[0].toUpperCase() + word.slice(1);
    for (const text of [
      ...Object.keys(WATERMARK_SIZES).map(label),
      ...NUMBER_POSITIONS.map((key) => label(key).replace('-', ' ')),
      ...Object.values(NUMBER_FORMATS).filter((format) => /[a-z]{2}/i.test(format)),
      ...STAMP_PRESETS.map((preset) => preset.text),
    ])
      expect(Object.hasOwn(known, text), text).toBe(true);
  });
});

it.each(['es', 'pt-PT'])('puts the day first in new date fields (%s)', async (language) => {
  vi.resetModules();
  vi.stubGlobal('desktop', { language });
  try {
    const { addFormField, listFormFields } = await import('../src/core/form-create.js');
    const doc = await PDFDocument.create();
    doc.addPage();
    await addFormField(doc, 0, { type: 'date', name: 'Fecha', rect: { x: 50, y: 50, width: 90, height: 20 } });
    expect(listFormFields(doc)[0].props).toMatchObject({ format: 'date', dateFormat: 'dd/mm/yyyy' });
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

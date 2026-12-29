import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { embedFont, embedInstalledFont, addText } from '../src/core/document.js';
import {
  fontLabel,
  installedFace,
  installedFontNames,
  isNameless,
  nameInFontFile,
  plainFontName,
  setInstalledFonts,
} from '../src/core/installed-fonts.js';
import { fallbackFace, fontChoice, prepareText } from '../src/core/text-edit.js';

const file = (name) => new URL(`../public/fonts/${name}`, import.meta.url);
const read = (name) => async () => {
  const bytes = await readFile(file(name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const face = (family, style, postscriptName, name = 'NotoSans-Regular.ttf') => ({
  family,
  style,
  fullName: style === 'Regular' ? family : `${family} ${style}`,
  postscriptName,
  read: read(name),
});
const list = [
  face('Century Gothic', 'Regular', 'CenturyGothic'),
  face('Century Gothic', 'Negrita', 'CenturyGothic-Bold', 'NotoSans-Bold.ttf'),
  face('Segoe UI', 'Regular', 'SegoeUI'),
  face('Segoe UI', 'Light', 'SegoeUI-Light'),
];
const run = (fontName, letters = 'abc') => ({
  fontName,
  map: new Map([...letters].map((c) => [c, c])),
});
afterEach(() => {
  setInstalledFonts([]);
  vi.restoreAllMocks();
});

describe('installed fonts', () => {
  it('groups styles under one name and keeps other weights apart', () => {
    setInstalledFonts(list);
    expect(installedFontNames()).toEqual(['Century Gothic', 'Segoe UI', 'Segoe UI Light']);
  });
  it('finds the font of a PDF by any of its names', () => {
    setInstalledFonts(list);
    for (const name of ['ABCDEF+CenturyGothic', 'Century Gothic', 'CenturyGothic-48213'])
      expect(installedFace(run(name)).postscriptName).toBe('CenturyGothic');
    for (const name of ['CenturyGothic,Bold', 'ABCDEF+CenturyGothic-Bold'])
      expect(installedFace(run(name)).postscriptName).toBe('CenturyGothic-Bold');
    expect(installedFace(run('Garamond'))).toBeNull();
    // Its italic is not installed, so the bundled italic is used.
    expect(installedFace(run('CenturyGothic'), { variant: 'italic' })).toBeNull();
    expect(fontLabel('ABCDEF+CenturyGothic-Bold')).toBe('Century Gothic');
    expect(fontLabel('ABCDEF+OpenSans-BoldItalic')).toBe('Open Sans');
  });
  it('tells names that say nothing', () => {
    for (const name of ['CIDFont+F1', 'F1', 'TT2', 'ABCDEF+F3', ''])
      expect(isNameless(name)).toBe(true);
    for (const name of ['Arial', 'CenturyGothic', 'ISOCPEUR']) expect(isNameless(name)).toBe(false);
    expect(plainFontName('ABCDEF+Arial-BoldMT')).toBe('Arial-BoldMT');
  });
  it('reads the name a font file gives itself', async () => {
    expect(nameInFontFile(new Uint8Array(await readFile(file('NotoSans-Bold.ttf'))))).toBe(
      'NotoSans-Bold',
    );
    expect(nameInFontFile(new Uint8Array(20))).toBeNull();
  });
  it('writes the letters a run lacks in the same font, installed', async () => {
    setInstalledFonts(list);
    const doc = await PDFDocument.create();
    const own = await prepareText(doc, run('ABCDEF+CenturyGothic'), 'cab');
    expect(own.font).toBeUndefined();
    const { font } = await prepareText(doc, run('ABCDEF+CenturyGothic'), 'caño');
    expect(font).toBe(await embedInstalledFont(doc, installedFace(run('CenturyGothic'))));
    const page = doc.addPage();
    page.drawText('caño', { font });
    const saved = await PDFDocument.load(await doc.save());
    const names = saved.context.enumerateIndirectObjects().map(([, o]) => String(o));
    expect(names.some((o) => /\/BaseFont \/[A-Z]{6}\+CenturyGothic\b/.test(o))).toBe(true);
  });
  it('keeps the font when it turns bold, and takes one chosen by name', async () => {
    setInstalledFonts(list);
    const doc = await PDFDocument.create();
    const own = run('CenturyGothic');
    const bold = await prepareText(doc, own, 'abc', fontChoice(own, { fontStyle: { bold: true } }));
    expect(bold.font.embedder.customName).toMatch(/\+CenturyGothic-Bold$/);
    const other = await prepareText(
      doc,
      own,
      'abc',
      fontChoice(own, { fontFamily: 'Segoe UI Light' }),
    );
    expect(other.font.embedder.customName).toMatch(/\+SegoeUI-Light$/);
    expect(fontChoice(own, {})).toBeUndefined();
  });
  it('leaves the text to the bundled font when the installed one cannot write it', async () => {
    const broken = { ...list[0], read: async () => new ArrayBuffer(4) };
    setInstalledFonts([broken]);
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(await readFile(file('NotoSans-Regular.ttf'))),
    );
    const doc = await PDFDocument.create();
    const own = run('CenturyGothic');
    const { font } = await prepareText(doc, own, 'xyz');
    expect(font).toBe(await embedFont(doc, fallbackFace(own, 'xyz')));
    await expect(
      prepareText(doc, own, 'xyz', fontChoice(own, { fontFamily: 'Century Gothic' })),
    ).rejects.toThrow('cannot be used in a PDF');
  });
  it('adds new text in a chosen font', async () => {
    setInstalledFonts(list);
    const doc = await PDFDocument.create();
    doc.addPage();
    await addText(doc, 0, {
      text: 'Año',
      x: 10,
      y: 10,
      family: 'Century Gothic',
    });
    const face = installedFace(null, { family: 'Century Gothic' });
    expect([...face.covers]).toContain('ñ'.codePointAt(0));
    expect(fontkit.create(new Uint8Array(face.bytes)).postscriptName).toBe('NotoSans-Regular');
  });
});

/**
 * PDF Kalam: the fonts installed on the computer, for editing text without changing its face.
 *
 * A PDF usually holds only the letters it uses of each font, so typing any other letter needs the
 * whole font. The faces come from the system (see loadInstalledFonts in ../text-fonts.js) as
 * { family, fullName, postscriptName, style, read }, where read() gives the font file.
 */
import { fallbackStyle, textVariant } from './font-style.js';

/** Fonts by the name they are chosen by: { name, faces: { regular, bold, italic, boldItalic } }. */
let fonts = new Map();
/** Faces by each of the names a PDF may call them. */
let byName = new Map();

const plain = (name) =>
  name
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
/** A PDF font's name without the tag of a subset or the number of an earlier edit's copy. */
export const plainFontName = (name = '') =>
  name.replace(/^[A-Z]{6}\+/, '').replace(/-\d{1,10}$/, '');

// Windows may name the styles in its own language.
const BOLD = /^(?:bold|negrita)$/i;
const ITALIC = /^(?:italic|oblique|cursiva|inclinada)$/i;
const REGULAR = /^(?:regular|normal|book|roman)$/i;

export function setInstalledFonts(list) {
  fonts = new Map();
  byName = new Map();
  for (const face of list) {
    if (!face.postscriptName || !face.family || /^[@.]/.test(face.family)) continue;
    // Bold and italic have their own buttons; any other style (Light, Condensed…) is a font apart.
    const words = (face.style || '').split(/[\s-]+/).filter(Boolean);
    const bold = words.some((word) => BOLD.test(word)),
      italic = words.some((word) => ITALIC.test(word));
    const others = words.filter((w) => ![BOLD, ITALIC, REGULAR].some((kind) => kind.test(w)));
    const name = [face.family, ...others].join(' ');
    if (!fonts.has(name)) fonts.set(name, { name, faces: {} });
    const font = fonts.get(name),
      variant = textVariant(bold, italic);
    if (font.faces[variant]) continue;
    const entry = { ...face, variant, font, other: others.length > 0 };
    font.faces[variant] = entry;
    const called = `${name}${bold ? ' Bold' : ''}${italic ? ' Italic' : ''}`;
    for (const key of [face.postscriptName, face.fullName, called])
      if (key && !byName.has(plain(key))) byName.set(plain(key), entry);
  }
}
/** The names of the fonts to choose from. */
export const installedFontNames = () =>
  [...fonts.keys()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

/** The installed face a PDF font was made from, by its name. */
export const installedMatch = (fontName) =>
  (fontName && byName.get(plain(plainFontName(fontName)))) || null;

/** A PDF font's name as a person knows it: “Century Gothic” for ABCDEF+CenturyGothic-Bold. */
export function fontLabel(fontName) {
  const match = installedMatch(fontName);
  if (match) return match.font.name;
  if (isNameless(fontName)) return null;
  return plainFontName(fontName)
    .replace(/[-,_ ]?(?:PS)?(?:Regular|Bold|Italic|Oblique|MT)+$/i, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
}

/**
 * The installed face for a run (none for new text) and a choice of { family, variant }: a font
 * chosen by name, or the run's own when only the style changes or nothing does. A chosen font
 * without that style gives the nearest it has.
 */
export function installedFace(run, { family, variant } = {}) {
  const style = variant || (run ? fallbackStyle(run) : 'regular');
  if (family) {
    const faces = fonts.get(family)?.faces;
    if (!faces) return null;
    return (
      faces[style] ||
      (style === 'boldItalic' && (faces.bold || faces.italic)) ||
      faces.regular ||
      Object.values(faces)[0]
    );
  }
  const match = installedMatch(run?.fontName);
  if (!match || match.failed) return null;
  const face = variant ? match.font.faces[variant] || null : match;
  return face?.failed ? null : face;
}

/** Whether a loaded face has every letter of the text. */
export const faceWrites = (face, text) =>
  [...text.normalize('NFC')].every((char) => char === '\n' || face.covers.has(char.codePointAt(0)));

/** One font of a collection (.ttc), as a file of its own. */
function fromCollection(bytes, index) {
  const data = new DataView(bytes);
  const start = data.getUint32(12 + index * 4);
  const count = data.getUint16(start + 4),
    head = 12 + count * 16;
  const tables = Array.from({ length: count }, (_, i) => {
    const at = start + 12 + i * 16;
    return {
      at,
      offset: data.getUint32(at + 8),
      length: data.getUint32(at + 12),
    };
  });
  const out = new Uint8Array(head + tables.reduce((n, t) => n + ((t.length + 3) & ~3), 0));
  const view = new DataView(out.buffer);
  out.set(new Uint8Array(bytes, start, 12));
  let offset = head;
  for (const [i, table] of tables.entries()) {
    out.set(new Uint8Array(bytes, table.at, 16), 12 + i * 16);
    view.setUint32(12 + i * 16 + 8, offset);
    out.set(new Uint8Array(bytes, table.offset, table.length), offset);
    offset += (table.length + 3) & ~3;
  }
  return out.buffer;
}

/** Read a face's file and the letters it has. Rejects when the font cannot go into a PDF. */
export function loadFace(face) {
  face.loading ||= (async () => {
    try {
      const { default: fontkit } = await import('@pdf-lib/fontkit');
      let bytes = await face.read();
      let font = fontkit.create(new Uint8Array(bytes));
      if (font.fonts) {
        const index = font.fonts.findIndex((one) => one.postscriptName === face.postscriptName);
        bytes = fromCollection(bytes, Math.max(0, index));
        font = fontkit.create(new Uint8Array(bytes));
      }
      // The font's maker decides whether documents may carry it.
      const rights = font['OS/2']?.fsType;
      if (rights?.noEmbedding && !rights.viewOnly && !rights.editable)
        throw new Error('not embeddable');
      // Only the plain style of a variable font can be written: its others are not stored whole.
      if (
        Object.keys(font.variationAxes || {}).length &&
        (face.other || face.variant !== 'regular')
      )
        throw new Error('variable font');
      const { tables } = font.directory;
      if (tables.CFF2) throw new Error('variable font');
      // A PDF takes PostScript outlines (.otf) without the rest of the font file.
      const outlines = tables['CFF '];
      face.cff = outlines && new Uint8Array(bytes, outlines.offset, outlines.length);
      face.covers = new Set(font.characterSet);
      face.bytes = bytes;
      return face;
    } catch (cause) {
      face.failed = true;
      throw new Error(
        `The font “${face.font.name}” cannot be used in a PDF. Choose another font.`,
        {
          cause,
        },
      );
    }
  })();
  return face.loading;
}

/** The name an embedded font file gives itself, when the PDF calls it only “F1”. */
export function nameInFontFile(bytes) {
  try {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < data.getUint16(4); i++) {
      const at = 12 + i * 16;
      if (data.getUint32(at) !== 0x6e616d65) continue; // 'name'
      const table = data.getUint32(at + 8),
        texts = table + data.getUint16(table + 4);
      for (let n = 0; n < data.getUint16(table + 2); n++) {
        const record = table + 6 + n * 12;
        if (data.getUint16(record + 6) !== 6) continue; // The PostScript name.
        const from = texts + data.getUint16(record + 10);
        let name = '';
        for (let k = 0; k < data.getUint16(record + 8); k++)
          name += String.fromCharCode(data.getUint8(from + k));
        name = name.replaceAll('\0', '');
        if (/^[\x21-\x7e]{2,63}$/.test(name)) return name;
      }
    }
  } catch {
    /* A damaged or cut font file has no name to give. */
  }
  return null;
}
/** Names such as CIDFont+F1 or TT2, which programs give in place of the font's own. */
export const isNameless = (name) =>
  !name || /^(?:[A-Z]{6}\+)?(?:(?:CID|TrueType|Type\d)?Font[+_-]?)?[A-Z]{0,2}\d*$/i.test(name);

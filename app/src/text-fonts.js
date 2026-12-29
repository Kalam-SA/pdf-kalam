import { cjkWeight, hasCjkText, textFontFile } from './core/document.js';
import { CjkFace, cjkRegions } from './core/cjk-fonts.js';
import { fallbackFace, fallbackVariant, originalGlyphs, spells } from './core/text-edit.js';
import { faceWrites, installedFace, loadFace, setInstalledFonts } from './core/installed-fonts.js';

/** The family a draft of CJK text is previewed in: the face its regions will be embedded with. */
const cjkFamily = (text) => `Puter CJK ${cjkRegions(text)[0].toUpperCase()}`;

/**
 * Match the CJK replacement face when the source subset cannot spell the draft. `context`, the
 * whole draft that `text` is part of, picks the regional forms, as it does when saving.
 */
export function cjkDraftFace(run, text, variant, context = text) {
  if (!hasCjkText(text)) return null;
  if (run && !variant && text.split('\n').every((line) => originalGlyphs(run.map, line)))
    return null;
  const style = variant || (run ? fallbackVariant(run) : 'regular');
  return {
    family: `'${cjkFamily(context)}'`,
    weight: style.startsWith('bold') ? 'bold' : 'normal',
    style: 'normal',
    ligatures: 'normal',
  };
}

/**
 * The face a draft is previewed in when the source subset cannot spell it and it will be saved
 * in Noto Sans: previewed in the source font, a paragraph wrapped narrower than it is written.
 */
export function fallbackDraftFace(run, text) {
  const variant = !hasCjkText(text) && fallbackFace(run, text);
  if (!variant) return null;
  return {
    family: "'Noto Sans Styled'",
    weight: variant.startsWith('bold') ? 'bold' : 'normal',
    style: variant.toLowerCase().includes('italic') ? 'italic' : 'normal',
    ligatures: 'normal',
    variant,
  };
}

let installed;
/** Ask the system once for the fonts installed on the computer. Without them, nothing changes. */
export function loadInstalledFonts() {
  installed ||= (async () => {
    // A browser would stop to ask the reader for permission; the desktop program grants it.
    if (!globalThis.desktop || typeof globalThis.queryLocalFonts !== 'function') return false;
    const list = await globalThis.queryLocalFonts();
    setInstalledFonts(
      list.map((font) => ({
        family: font.family,
        fullName: font.fullName,
        postscriptName: font.postscriptName,
        style: font.style,
        read: async () => (await font.blob()).arrayBuffer(),
      })),
    );
    return true;
  })().catch(() => {
    installed = null; // Asked again with the next text.
    return false;
  });
  return installed;
}
const previews = new Map();
/** Register an installed face for drafts, from the same file the PDF will take it from. */
export function ensureInstalledFace(face) {
  const name = face.postscriptName;
  if (!previews.has(name))
    previews.set(
      name,
      loadFace(face)
        .then(() => new FontFace(`Installed ${name}`, face.bytes).load())
        .then((loaded) => {
          document.fonts.add(loaded);
          return true;
        })
        .catch(() => false),
    );
  return previews.get(name);
}
/**
 * The installed font a draft is previewed in: the one chosen for it, or the run's own when the
 * source subset cannot spell the draft. Mirrors the choice that saving makes.
 */
export function installedDraftFace(run, text, choice) {
  if (!choice && spells(run, text)) return null;
  const face = installedFace(run, choice);
  if (!face || face.failed) return null;
  if (!choice?.family && face.covers && !faceWrites(face, text)) return null;
  return {
    family: `'Installed ${face.postscriptName}'`,
    weight: 'normal',
    style: 'normal',
    ligatures: 'none',
    installed: face,
  };
}

const BLANK = 'Blank Spaces';
let blank;
/** A face that has only spaces, to draw them where the PDF's font cannot. */
export function ensureBlankSpaces() {
  blank ||= new FontFace(BLANK, `url(${import.meta.env.BASE_URL}fonts/${textFontFile()})`, {
    unicodeRange: 'U+20, U+A0',
  })
    .load()
    .then((face) => {
      document.fonts.add(face);
      return true;
    })
    .catch(() => {
      blank = null;
      return false;
    });
  return blank;
}
const spaces = new Map();
let ruler;
/**
 * Some PDFs draw a space with a code their font has no glyph for: the page leaves it blank, but
 * typed in a draft it shows a box, or takes no room. For such a run this gives the font families
 * that draw its spaces blank, and the width to add to each, in units of the font size.
 */
export function blankSpaces(run) {
  if (!run?.fontFamily || !run.widths) return null;
  const known = [' ', '\u00a0'].filter((char) => run.widths.has(char));
  if (!known.length) return null;
  const width = run.widths.get(known[0]).width;
  const key = `${run.fontFamily} ${run.fontWeight} ${run.fontStyle} ${known.join('')} ${width}`;
  if (!spaces.has(key)) {
    ruler ||= document.createElement('canvas').getContext('2d');
    ruler.font = `${run.fontStyle || 'normal'} ${run.fontWeight || 'normal'} 100px ${run.fontFamily}`;
    const wrong = known.some((char) => {
      const drawn = ruler.measureText(char);
      return (
        drawn.actualBoundingBoxLeft + drawn.actualBoundingBoxRight > 1 ||
        Math.abs(drawn.width - run.widths.get(char).width * 100) > 2
      );
    });
    spaces.set(key, wrong);
  }
  if (!spaces.get(key)) return null;
  ruler.font = `100px '${BLANK}'`;
  return {
    family: `'${BLANK}', ${run.fontFamily}`,
    extra: width - ruler.measureText(' ').width / 100,
  };
}

const loading = new Map();
/**
 * Load only the selected face, under the same family for regular and styled drafts.
 * Failed requests can be retried without registering duplicate faces.
 */
export function ensureStyledFontFaces(variant = 'regular', text = '') {
  if (typeof FontFace !== 'function' || !document.fonts) return Promise.resolve(false);
  if (hasCjkText(text)) return ensureCjkFace(variant, text);
  let file;
  try {
    file = textFontFile(variant);
  } catch {
    return Promise.resolve(false);
  }
  if (loading.has(file)) return loading.get(file);
  const pending = new FontFace(
    'Noto Sans Styled',
    `url(${import.meta.env.BASE_URL}fonts/${file})`,
    {
      weight: variant.startsWith('bold') ? '700' : '400',
      style: variant.toLowerCase().includes('italic') ? 'italic' : 'normal',
    },
  )
    .load()
    .then((face) => {
      document.fonts.add(face);
      return true;
    })
    .catch(() => {
      loading.delete(file);
      return false;
    });
  loading.set(file, pending);
  return pending;
}

// A draft face grows with the text typed, like the document's own; each build replaces the
// last, which it covers.
const drafts = new Map();
function ensureCjkFace(variant, text) {
  let weight;
  try {
    weight = cjkWeight(variant, text);
  } catch {
    return Promise.resolve(false);
  }
  const family = cjkFamily(text);
  const key = `${family}:${weight}`;
  let draft = drafts.get(key);
  if (!draft) drafts.set(key, (draft = { face: new CjkFace(cjkRegions(text), weight) }));
  const grow = async () => {
    await draft.face.include(text);
    const size = draft.face.characters.size;
    if (draft.added && draft.built === size) return true;
    const face = await new FontFace(family, draft.face.bytes(), {
      weight: weight === 'bold' ? '700' : '400',
    }).load();
    if (draft.added) document.fonts.delete(draft.added);
    document.fonts.add(face);
    draft.added = face;
    draft.built = size;
    return true;
  };
  draft.pending = (draft.pending || Promise.resolve())
    .catch(() => {})
    .then(grow)
    .catch(() => false);
  return draft.pending;
}

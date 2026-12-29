import { PDFArray, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } from 'pdf-lib';
import { tokenize } from './content-filter.js';

/**
 * Remove headers, footers, page numbers, Bates numbers, and watermarks: the pagination
 * artifacts (`/Artifact <</Type /Pagination /Subtype /Header>> BDC … EMC`) that this app
 * writes and that other editors tag the same way. Everything else on the page is kept
 * byte for byte. `kinds` picks the subtypes; returns how many marks were removed.
 */
export const PAGE_MARK_KINDS = ['Header', 'Footer', 'Watermark'];

const latin1 = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return text;
};
const bytesOf = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** The Type and Subtype a BDC's inline property list names. */
function paginationKind(command) {
  const [tag, properties] = command.args || [];
  if (tag?.type !== 'name' || tag.value !== 'Artifact' || properties?.type !== 'dict') return null;
  const entries = {};
  for (let i = 0; i + 1 < properties.value.length; i += 2)
    entries[properties.value[i].value] = properties.value[i + 1].value;
  return entries.Type === 'Pagination' ? entries.Subtype || null : null;
}

/**
 * The source with every matching artifact section cut out, and how many were cut. `chosen`
 * can keep a mark: it is asked with each one's place among the source's matching marks.
 */
export function stripPaginationArtifacts(source, kinds = PAGE_MARK_KINDS, chosen = () => true) {
  const commands = tokenize(source);
  const cuts = [];
  let place = 0;
  for (let i = 0; i < commands.length; i++) {
    if (commands[i].op !== 'BDC' || !kinds.includes(paginationKind(commands[i]))) continue;
    let depth = 0,
      end = -1;
    for (let k = i; k < commands.length; k++) {
      const op = commands[k].op;
      if (op === 'BDC' || op === 'BMC') depth++;
      else if (op === 'EMC' && --depth === 0) {
        end = k;
        break;
      }
    }
    if (end === -1) continue; // an unbalanced section is left alone
    // The section starts at its tag's operands, which precede the BDC operator.
    if (chosen(place++, paginationKind(commands[i])))
      cuts.push([commands[i].start, commands[end].end]);
    i = end;
  }
  if (!cuts.length) return { source, removed: 0 };
  let out = '',
    at = 0;
  for (const [start, end] of cuts) {
    out += source.slice(at, start);
    at = end;
  }
  return { source: out + source.slice(at), removed: cuts.length };
}

/** `chosen(page, place)` picks among the marks, by their place among those of their page. */
export function removePageMarks(
  doc,
  indices = doc.getPageIndices(),
  kinds = PAGE_MARK_KINDS,
  chosen = () => true,
) {
  const CONTENTS = PDFName.of('Contents');
  let removed = 0;
  for (const index of indices) {
    let place = 0;
    const node = doc.getPage(index).node;
    const contents = node.get(CONTENTS);
    const array = doc.context.lookup(contents);
    const refs = array instanceof PDFArray ? array.asArray() : contents ? [contents] : [];
    refs.forEach((ref, k) => {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFStream)) return;
      let bytes;
      try {
        bytes =
          stream instanceof PDFRawStream
            ? decodePDFRawStream(stream).decode()
            : stream.getContents();
      } catch {
        return; // an undecodable stream is left as it is
      }
      const result = stripPaginationArtifacts(latin1(bytes), kinds, () =>
        chosen(index, place++),
      );
      if (!result.removed) return;
      removed += result.removed;
      // A stream shared with another page is replaced on this page only.
      const replacement = doc.context.register(doc.context.flateStream(bytesOf(result.source)));
      if (array instanceof PDFArray) array.set(k, replacement);
      else node.set(CONTENTS, replacement);
    });
  }
  return removed;
}

/**
 * PDF Kalam: the marks of `kinds`, put together as they were added: the same header on several
 * pages is one entry, `{ kind, text, marks: [{ page, place }] }`, and so are page numbers.
 * `readText(page)` resolves to PDF.js's text items with marked content, to tell them apart.
 */
export async function listPageMarks(doc, kinds, readText) {
  const groups = new Map();
  for (const page of doc.getPageIndices()) {
    const found = [];
    // Asked about each mark and told to keep them all, the removal only reads.
    const artifacts = [];
    removeProbe(doc, page, kinds, (kind) => found.push(kind), (isMark) => artifacts.push(isMark));
    if (!found.length) continue;
    const texts = artifactTexts(await readText(page));
    const own = texts.length === artifacts.length ? texts.filter((_, i) => artifacts[i]) : [];
    const seen = new Map();
    found.forEach((kind, place) => {
      const text = (own[place] ?? '').replace(/\s+/g, ' ').trim();
      // Page numbers, dates and the like change from page to page.
      const same = `${kind}|${text.replace(/\d+/g, '#')}`;
      const nth = (seen.get(same) ?? 0) + 1;
      seen.set(same, nth);
      const key = `${same}|${nth}`;
      if (!groups.has(key)) groups.set(key, { kind, text, marks: [] });
      groups.get(key).marks.push({ page, place });
    });
  }
  return [...groups.values()];
}
/** Tells the kind of each mark on a page, and which of its outermost artifacts are marks. */
function removeProbe(doc, index, kinds, onMark, onArtifact) {
  for (const source of pageSources(doc, index)) {
    let depth = 0;
    let inside = 0; // The depth the open artifact started at.
    for (const command of tokenize(source)) {
      if (command.op === 'BDC' || command.op === 'BMC') {
        depth++;
        const tag = command.args?.[0];
        if (inside || tag?.type !== 'name' || tag.value !== 'Artifact') continue;
        inside = depth;
        const kind = command.op === 'BDC' ? paginationKind(command) : null;
        const isMark = kinds.includes(kind);
        onArtifact(isMark);
        if (isMark) onMark(kind);
      } else if (command.op === 'EMC') {
        if (inside === depth) inside = 0;
        depth = Math.max(0, depth - 1);
      }
    }
  }
}
function pageSources(doc, index) {
  const contents = doc.context.lookup(doc.getPage(index).node.get(PDFName.of('Contents')));
  const list = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  return list.flatMap((ref) => {
    const stream = doc.context.lookup(ref);
    if (!(stream instanceof PDFStream)) return [];
    try {
      return [
        latin1(
          stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents(),
        ),
      ];
    } catch {
      return [];
    }
  });
}
/** The text in each outermost artifact of a page, in the order they are drawn. */
function artifactTexts(items) {
  const texts = [];
  let depth = 0;
  let inside = 0;
  for (const item of items) {
    if (/^beginMarkedContent/.test(item.type ?? '')) {
      depth++;
      if (!inside && item.tag === 'Artifact') {
        inside = depth;
        texts.push('');
      }
    } else if (item.type === 'endMarkedContent') {
      if (inside === depth) inside = 0;
      depth = Math.max(0, depth - 1);
    } else if (inside && item.str) texts[texts.length - 1] += item.str;
  }
  return texts;
}

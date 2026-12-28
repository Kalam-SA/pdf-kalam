/**
 * The PDF the printing program gets: the open one, with its comments and form fields drawn into
 * the pages as they print, and its layers set to what should be on paper.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib';
import { flattenDocument } from './flatten.js';
import { savePdf } from './version.js';

const n = PDFName.of;

/** Whether a layer that PDF.js did not know, added while flattening, prints. */
const prints = (group) =>
  group.lookup(n('Usage'))?.lookup?.(n('Print'))?.lookup?.(n('PrintState')) !== n('OFF');

/**
 * Leave each layer simply on or off. `visible` answers for a PDF.js layer id ("12R"), or
 * undefined for a layer it does not know. Returns whether the document has layers.
 */
export function fixLayers(doc, visible) {
  const properties = doc.catalog.lookup(n('OCProperties'));
  const groups = properties instanceof PDFDict && properties.lookup(n('OCGs'));
  if (!(groups instanceof PDFArray) || !groups.size()) return false;
  const off = [];
  for (const ref of groups.asArray()) {
    const group = doc.context.lookup(ref);
    if (!(ref instanceof PDFRef) || !(group instanceof PDFDict)) continue;
    const id = `${ref.objectNumber}R${ref.generationNumber || ''}`;
    if (!(visible(id) ?? prints(group))) off.push(ref);
    // What a layer says of its use would win over the choice made here.
    group.delete(n('Usage'));
  }
  properties.set(n('D'), doc.context.obj({ BaseState: 'ON', OFF: off }));
  return true;
}

export async function printCopy(bytes, { visible = () => undefined, fonts } = {}) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const drawn = flattenDocument(doc, { fonts: await fonts?.(doc) });
  const layers = fixLayers(doc, visible);
  return drawn || layers ? savePdf(doc) : bytes;
}

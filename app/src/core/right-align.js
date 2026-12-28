/**
 * PDF Kalam: amounts in a right-aligned column keep their right edge when they are edited.
 *
 * A PDF records only where each text starts, so a longer amount would grow past its column.
 * Whether a column is right-aligned is read from the page: other texts end where this one ends
 * while starting somewhere else, and more of them do so than start where it starts.
 */
import { fallbackVariant, prepareText } from './text-edit.js';
import { advance } from './text-group.js';
import { textVariant } from './document.js';

const AMOUNT = /^[-+(]?\s*(?:[€$£]\s*)?\d[\d.,'\s\u00a0\u202f]*(?:\s*(?:€|\$|£|%|[\p{L}²³]{1,4}))?\s*\)?$/u;
const TOLERANCE = 0.8; // Points: programs round each amount's position.

/** Where a run starts and ends along the baseline of `line`, and how far it sits from it. */
function extent(run, line) {
  const [a, b] = line.transform,
    length = Math.hypot(a, b);
  const u = [a / length, b / length];
  const t = run.transform;
  const runLength = Math.hypot(t[0], t[1]);
  if (Math.abs((t[0] * u[0] + t[1] * u[1]) / runLength - 1) > 1e-4) return null; // Another direction.
  const start = t[4] * u[0] + t[5] * u[1];
  return {
    start,
    end: start + (runLength * run.advance) / run.state.size,
    across: t[5] * u[0] - t[4] * u[1],
  };
}

export function isRightAligned(run, runs) {
  if (run.paragraph || !AMOUNT.test(run.text.trim())) return false;
  const own = extent(run, run);
  let ends = 0,
    starts = 0;
  for (const other of runs) {
    if (other === run || other.paragraph || !other.text.trim()) continue;
    const at = extent(other, run);
    // The same line holds other columns, not other rows of this one.
    if (!at || Math.abs(at.across - own.across) < 1) continue;
    const sameStart = Math.abs(at.start - own.start) < TOLERANCE;
    const sameEnd = Math.abs(at.end - own.end) < TOLERANCE;
    if (sameEnd && !sameStart) ends++;
    if (sameStart && !sameEnd) starts++;
  }
  return ends > starts;
}

/** The shift, in points of the page, that puts the new text's end where the old one was. */
export async function rightAlignedOffset(doc, run, text, { size, segments, fontStyle } = {}) {
  const parts = run.parts || [run];
  const factor = size / run.state.size;
  let width = 0;
  for (const { text: piece, part } of segments || [{ text, part: 0 }]) {
    const source = parts[part];
    if (!source || !piece) continue;
    let variant;
    if (fontStyle) {
      const original = fallbackVariant(source);
      variant = textVariant(
        fontStyle.bold ?? original.startsWith('bold'),
        fontStyle.italic ?? original.toLowerCase().includes('italic'),
      );
    }
    const { encoded, font } = await prepareText(doc, source, piece, variant, text);
    const drawn = advance(source, piece, source.state.size * factor, font, encoded[0]);
    const t = source.transform;
    width += (drawn * Math.hypot(t[0], t[1])) / source.state.size;
  }
  const t = run.transform,
    scale = Math.hypot(t[0], t[1]);
  const shift = (scale * run.advance) / run.state.size - width;
  return [(t[0] / scale) * shift, (t[1] / scale) * shift];
}

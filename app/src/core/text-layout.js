/**
 * PDF Kalam: some programs (Windows' "Print to PDF" above all) write a page in ways that draw
 * well but edit badly. Here the same page is written so that it draws the same and its text can
 * be edited as a person sees it:
 *
 * - A table row shown as one string, its columns set apart by jumps inside it, becomes a string
 *   per column. Edited as one, the jumps turned into spaces and the columns were lost.
 *
 * Nothing changes in the PDF until its text is edited: see `writeLayout`.
 */

/** A jump that alone sets columns apart, in the text's size; beside a space it must be wider. */
const COLUMN = 0.6,
  COLUMN_BESIDE_SPACE = 1.5;

/** Whether a jump, as a TJ writes it, is wide enough to set columns apart. */
export const isColumn = (number) => -number / 1000 >= COLUMN;

/** The jumps in a TJ's glyphs that set two columns apart, by their place among its numbers. */
export function columnJumps(glyphs) {
  const jumps = [];
  let count = 0;
  for (const [i, glyph] of glyphs.entries()) {
    if (typeof glyph !== 'number') continue;
    const at = count++;
    const before = glyphs[i - 1],
      after = glyphs[i + 1];
    // Between two letters: a lone jump at either end only moves the text.
    if (typeof before !== 'object' || typeof after !== 'object') continue;
    const beside = /^\s/.test(after?.unicode || '') || /\s$/.test(before?.unicode || '');
    jumps.push({ at, glyph: i, size: -glyph / 1000, beside });
  }
  // Text justified without spaces of its own jumps the same distance after every word.
  const words = jumps.filter((jump) => jump.size > 0.15 && !jump.beside);
  const usual = words.map((jump) => jump.size).sort((a, b) => a - b)[words.length >> 1];
  const even =
    words.length >= 3 && words.filter((jump) => Math.abs(jump.size / usual - 1) < 0.15).length;
  return jumps.filter(
    (jump) =>
      jump.size >= (jump.beside ? COLUMN_BESIDE_SPACE : COLUMN) &&
      !(even >= 3 && even >= words.length * 0.6 && usual < 1.2 && jump.size < usual * 1.5),
  );
}

/** The commands that show each column of a TJ by itself, with the jumps between them. */
export function splitColumns(source, command, jumps) {
  const items = command.args[0].value,
    numbers = items.map((item, i) => (item.type === 'number' ? i : -1)).filter((i) => i >= 0);
  const out = [];
  let from = 0;
  for (const { at } of jumps) {
    const i = numbers[at];
    out.push(items.slice(from, i), [items[i]]);
    from = i + 1;
  }
  out.push(items.slice(from));
  return out.map((part) => `[${source.slice(part[0].start, part.at(-1).end)}] TJ`).join('\n');
}

/**
 * PDF Kalam: some programs (Windows' "Print to PDF" above all) write a page in ways that draw
 * well but edit badly. Here the same page is written so that it draws the same and its text can
 * be edited as a person sees it:
 *
 * - A table row shown as one string, its columns set apart by jumps inside it, becomes a string
 *   per column. Edited as one, the jumps turned into spaces and the columns were lost.
 * - A line clipped to its own box, or a table cell clipped to its own (Word), loses the clip,
 *   which hid nothing. With it, the lines of a paragraph could not be joined, and whatever was
 *   added beyond the box did not show.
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

const OUTLINE = new Set(['m', 'l', 'h', 're']);
/** What may stand between a clip and its end for the clip to be about text alone. */
const TEXT_ONLY = new Set(
  `BT ET Tf Tc Tw Tz TL Ts Tr Tm TD Td T* Tj TJ ' " g rg k G RG K cs CS sc SC scn SCN w J j M d i ri
  BMC BDC EMC MP DP BX EX`.split(/\s+/),
);
const point = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** The corners of a clip that is one upright rectangle on the page; null for any other. */
function clipBox(outline, ctm) {
  let corners;
  const values = outline.map((command) => command.args.map((arg) => arg.value));
  if (outline.length === 1 && outline[0].op === 're') {
    const [x, y, w, h] = values[0];
    corners = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
  } else {
    if (outline.at(-1)?.op === 'h') values.pop();
    if (outline[0]?.op !== 'm' || outline.slice(1, values.length).some(({ op }) => op !== 'l'))
      return null;
    corners = values;
    if (corners.length === 5 && corners[4].every((n, i) => n === corners[0][i])) corners.pop();
    if (corners.length !== 4) return null;
  }
  const at = corners.map(([x, y]) => point(ctm, x, y));
  if (!at.flat().every(Number.isFinite)) return null;
  const xs = at.map((p) => p[0]),
    ys = at.map((p) => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  // Each side runs along one edge of the box, and the four go around it.
  const close = (a, b) => Math.abs(a - b) < 0.01;
  const upright = at.every(([x, y], i) => {
    const [nx, ny] = at[(i + 1) % 4];
    return (
      (close(x, box[0]) || close(x, box[2])) &&
      (close(y, box[1]) || close(y, box[3])) &&
      close(x, nx) !== close(y, ny)
    );
  });
  return upright ? box : null;
}

/** Whether a line of text fits in the box, but for the little its letters may overhang. */
function fits(run, box) {
  const m = run.transform,
    size = Math.hypot(m[2], m[3]),
    spare = size * 0.12,
    // The spaces a text ends with show nothing beyond the box.
    space = run.widths.get(' ')?.width || 0,
    trailing = run.text.length - run.text.trimEnd().length,
    end = Math.max(0, run.advance / run.state.size - trailing * space);
  return [
    [0, 0],
    [end, 0],
    [0, 0.6],
    [end, 0.6],
    [0, -0.1],
    [end, -0.1],
  ].every(([x, y]) => {
    const [px, py] = point(m, x, y);
    return (
      px >= box[0] - spare && py >= box[1] - spare && px <= box[2] + spare && py <= box[3] + spare
    );
  });
}

/** Where the page content clips lines of text to a box that already holds them whole. */
export function idleClips(commands, runs) {
  const found = [];
  const starts = new Map(runs.filter((run) => !run.path.length).map((run) => [run.start, run]));
  for (let i = 0; i < commands.length; i++) {
    if (commands[i].op !== 'q') continue;
    let at = i + 1;
    while (OUTLINE.has(commands[at]?.op)) at++;
    const outline = commands.slice(i + 1, at);
    if (!outline.length || !['W', 'W*'].includes(commands[at]?.op) || commands[at + 1]?.op !== 'n')
      continue;
    const inside = [];
    let end = at + 2,
      depth = 0;
    for (; ; end++) {
      const op = commands[end]?.op;
      if (op === 'q') depth++;
      else if (op === 'Q' && depth) depth--;
      // A clip within this one may clip more, never less.
      else if (!TEXT_ONLY.has(op) && !OUTLINE.has(op) && !['W', 'W*', 'n'].includes(op)) break;
      if (['Tj', 'TJ', "'", '"'].includes(commands[end].op))
        inside.push(starts.get(commands[end].start));
    }
    if (commands[end]?.op !== 'Q' || !inside.length || inside.some((run) => !run?.editable))
      continue;
    // Spaces, and the moves that an edited text leaves behind, show nothing.
    const shown = inside.filter((run) => run.text.trim());
    const box = shown.length ? clipBox(outline, shown[0].state.ctm) : null;
    if (!shown.length || (box && shown.every((run) => fits(run, box))))
      found.push({ start: outline[0].start, end: commands[at + 1].end });
  }
  return found;
}

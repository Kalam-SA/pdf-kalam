import { groupTextRuns } from './text-group.js';
import { paragraphVector } from './paragraph-data.js';
import { hasRightToLeft } from './bidi.js';
import { turned } from './text-table.js';

const parts = (line) => line.parts || [line];
// A line that starts a list item: a bullet symbol (Word's symbol-font bullets included), a dash
// or star, or a number, letter, or roman numeral with "." or ")", or in brackets. A bullet may
// stand alone, its item text kept apart beyond a tab.
const LIST_ITEM =
  /^\s*(?:[•·◦▪▫■□●○‣⁃∙➢➤►▶✓✔❖♦◆◇\uf0a7\uf0b7\uf0d8\uf0fc](?:\s*\S|\s*$)|[-–—*]\s|\(?(?:\d+|[a-zA-Z]|[ivxlcIVXLC]{1,6})[.)]\s)/u;
const pathKey = (run) => run.path.map((call) => call.start).join(':');
const height = (line) => Math.hypot(line.transform[2], line.transform[3]);
const width = (line) => (line.advance / line.state.size) * height(line);

function glyphWidth(run, char) {
  const glyph = run.widths.get(char);
  return glyph
    ? ((glyph.width * run.state.size + run.state.charSpacing) / run.state.size) * height(run)
    : NaN;
}

function wordWidth(line) {
  let total = 0;
  for (const run of parts(line)) {
    const text = run.text.match(/^\s*\S+/)?.[0] || '';
    for (const char of text) {
      const glyph = run.widths.get(char);
      if (!glyph) return height(line) * text.length * 0.6;
      total +=
        ((glyph.width * run.state.size +
          run.state.charSpacing +
          (glyph.space ? run.state.wordSpacing : 0)) /
          run.state.size) *
        height(run);
    }
    if (text.length < run.text.length) break;
  }
  return total;
}

/**
 * A line's glyphs at their own widths, without word spacing, kerning or the jumps between
 * words, and the width of the spaces it ends with: NaN where a glyph cannot be measured.
 */
function naturalWidth(line) {
  let total = 0,
    trailing = 0;
  for (const run of parts(line))
    for (const char of run.text) {
      const width = glyphWidth(run, char);
      total += width;
      trailing = /\s/.test(char) ? trailing + width : 0;
    }
  return { total, trailing };
}

/**
 * Whether a paragraph's lines are justified: every line but the last ends at the same right
 * edge, and at least one of them spaces its words wider than the last line does (a ragged
 * paragraph's lines rarely end together, and never by stretching their spaces).
 */
function justified(paragraph, reach) {
  const { lines } = paragraph.paragraph,
    h = height(paragraph);
  if (lines.length < 2) return 0;
  const measured = lines.map((line) => {
    const { total, trailing } = naturalWidth(line);
    const spaces = (line.text.trim().match(/\s/g) || []).length;
    return {
      edge: reach(line) - trailing,
      stretch: spaces ? (width(line) - total) / spaces : null,
    };
  });
  const body = measured.slice(0, -1),
    last = measured.at(-1);
  const right = Math.max(...body.map((m) => m.edge));
  if (
    !Number.isFinite(right) ||
    body.some((m) => !Number.isFinite(m.edge) || right - m.edge > h * 0.04) ||
    last.edge > right + h * 0.04 ||
    (last.stretch === null && body.length < 2)
  )
    return 0;
  const base = Number.isFinite(last.stretch) ? last.stretch : 0;
  // Kerning tightens a line's spaces as often as it loosens them: only spaces wider than
  // their glyphs, and wider than the last line's, say the line was stretched.
  return body.some(
    (m) => m.stretch !== null && m.stretch > h * 0.015 && m.stretch - base > h * 0.015,
  )
    ? right
    : 0;
}

function restoreParagraph(lines, data) {
  const runs = lines.flatMap(parts),
    first = runs[0];
  if (
    runs.some(
      (r) =>
        !(r.groupable || (data.line && r.editable && !r.state.customColor)) ||
        r.paragraphData !== data ||
        r.barrier !== first.barrier,
    ) ||
    data.items.filter((n) => [0, 1, 2].includes(n)).length !== runs.length
  )
    return null;
  const vector = (start) => paragraphVector(first.state.ctm, data.frame.slice(start, start + 2));
  const origin = vector(0),
    across = vector(2),
    down = vector(4);
  const project = (v, axis) => {
    const basis = first.transform.slice(axis, axis + 2),
      square = basis[0] ** 2 + basis[1] ** 2;
    const amount = (v[0] * basis[0] + v[1] * basis[1]) / square;
    return amount > 0 &&
      Math.hypot(v[0] - amount * basis[0], v[1] - amount * basis[1]) < Math.hypot(...v) * 1e-5
      ? amount
      : NaN;
  };
  const column = project(across, 0) * first.state.size,
    leading = project(down, 2);
  const transform = first.transform.map((n, i) => (i < 4 ? n : n + origin[i - 4]));
  const det = transform[0] * transform[3] - transform[1] * transform[2];
  if (!Number.isFinite(column) || !Number.isFinite(leading) || !det) return null;
  const segments = [];
  const add = (text, part, gap) => {
    const last = segments.at(-1);
    if (last && last.part === part && !last.gap && !gap) last.text += text;
    else segments.push({ text, part, ...(gap ? { gap } : {}) });
  };
  let index = 0;
  for (const item of data.items) {
    if ([0, 1, 2].includes(item)) {
      if (item !== 1 && runs[index].text) return null;
      if (item !== 2) add(item === 0 ? '\n' : runs[index].text, index);
      index++;
    } else if (item === -1) add('\n', Math.max(0, index - 1));
    else if (Array.isArray(item))
      add(' ', Math.max(0, index - 1), paragraphVector(first.state.ctm, item));
  }
  const text = segments.map((s) => s.text).join('');
  if (text.length > 5000) return null;
  const paragraph = {
    ...first,
    parts: runs,
    segments,
    text,
    transform,
    advance: column,
    ...(data.line
      ? {}
      : {
          paragraph: {
            lines,
            width: column,
            leading,
            stored: true,
            indent: (data.indent || 0) * column,
            ...(data.justify && { align: 'justify' }),
            ...(data.side && { align: data.side }),
          },
        }),
  };
  for (const run of runs) {
    const dx = run.transform[4] - transform[4],
      dy = run.transform[5] - transform[5];
    const y = (transform[0] * dy - transform[1] * dx) / det,
      ratio = height(run) / height(paragraph);
    paragraph.ascent = Math.max(paragraph.ascent, y + run.ascent * ratio);
    paragraph.descent = Math.min(paragraph.descent, y + run.descent * ratio);
  }
  return paragraph;
}

function savedParagraphs(lines) {
  const output = [];
  for (let i = 0; i < lines.length;) {
    const data = parts(lines[i])[0].paragraphData;
    if (!data) {
      output.push(lines[i++]);
      continue;
    }
    const start = i++;
    while (i < lines.length && parts(lines[i])[0].paragraphData === data) i++;
    const batch = lines.slice(start, i),
      paragraph = restoreParagraph(batch, data);
    if (paragraph) output.push(paragraph);
    else output.push(...groupTextRuns(batch.flatMap(parts).filter((r) => r.text)));
  }
  return output;
}

/** The runs of a line that show something. Word ends paragraphs with a space in another font. */
const shown = (line) => parts(line).filter((run) => run.text.trim());
/** The space a line ends with, which shows nothing, in page units. */
function trailingSpace(line) {
  let total = 0;
  for (const run of [...parts(line)].reverse()) {
    const spaces = run.text.length - run.text.trimEnd().length;
    if (spaces === run.text.length) {
      total += (run.advance / run.state.size) * height(run);
      continue;
    }
    if (spaces) total += spaces * (glyphWidth(run, ' ') || 0);
    break;
  }
  return total;
}
const inkWidth = (line) => width(line) - trailingSpace(line);
/**
 * Whether two runs are in the same font. A program may keep one font in several pieces: Word
 * writes the lines that have a “€” or an “ª” with another copy of the font than the rest.
 */
const face = (run) =>
  `${(run.fontName || run.fontKey).replace(/^[A-Z]{6}\+/, '')} ${run.fontWeight} ${run.fontStyle}`;
const sameFont = (a, b) => a.fontKey === b.fontKey || face(a) === face(b);
/** The table cell a line is in, as its text says: an edited one starts with an empty run. */
const cellOf = (line) => (shown(line)[0] || parts(line)[0]).cell || null;
/** Where a line starts and ends in its cell, from the cell's left side. */
function placeInCell(line) {
  const cell = cellOf(line),
    start = turned(line, cell)[0] - cell.x0;
  return { start, end: start + inkWidth(line), room: cell.x1 - cell.x0 };
}
/** The side of its cell a line keeps to when read by itself: near the left unless it is not. */
function ownSide({ start, end, room }, h) {
  const right = room - end;
  if (Math.abs(start - right) < Math.max(1, h * 0.12)) return 'center';
  return right < start && right < h * 1.2 ? 'right' : 'left';
}
/** How far from the sides of its cell the text is set. */
const padding = (start, h) => Math.min(Math.max(start, 0.5), h * 0.7);

/** Whether two lines of a cell are placed by the same middle, or by the same right end. */
function sameSide(previous, line, h) {
  const a = placeInCell(previous),
    b = placeInCell(line);
  if (Math.abs(a.start - b.start) < h * 0.3) return null;
  for (const side of ['center', 'right']) {
    const at = ({ start, end }) => (side === 'center' ? (start + end) / 2 : end);
    if (
      Math.abs(at(a) - at(b)) < h * 0.12 &&
      (side === 'right' || Math.abs(at(a) - a.room / 2) < h * 0.5)
    )
      return side;
  }
  return null;
}

const widerOf = (a, b) => (inkWidth(a) >= inkWidth(b) ? a : b);

/** Combine compatible, consecutive lines while retaining every original source occurrence. */
export function groupTextParagraphs(lines) {
  const blocks = [];
  for (const line of savedParagraphs(lines)) {
    const block = blocks.at(-1),
      previous = block?.paragraph?.lines.at(-1) || block;
    let leading, indent, side;
    const cell = cellOf(line);
    // A tagged PDF says which paragraph each line is in.
    const tags = previous && [parts(previous).at(-1).block, parts(line)[0].block];
    const tagged = tags?.[0] && tags[1];
    if (
      previous &&
      cellOf(previous) === cell &&
      !block.paragraph?.stored &&
      !line.paragraph?.stored &&
      parts(previous).every((r) => r.groupable) &&
      parts(line).every((r) => r.groupable) &&
      parts(previous).at(-1).barrier === parts(line)[0].barrier &&
      pathKey(parts(previous)[0]) === pathKey(parts(line)[0]) &&
      // “2026) y…” may start a line of a tagged paragraph, whose items are each their own.
      ((tagged && tags[0] === tags[1]) || !LIST_ITEM.test(line.text)) &&
      // Lines of two paragraphs stay apart.
      !(tagged && tags[0] !== tags[1]) &&
      // Each line of right-to-left text is drawn in its own visual order, so the lines are
      // reordered for editing one by one and stay separate.
      !hasRightToLeft(previous.text) &&
      !hasRightToLeft(line.text) &&
      block.text.length + line.text.length + 1 < 5000
    ) {
      const a = previous.transform,
        b = line.transform,
        h = height(previous),
        det = a[0] * a[3] - a[1] * a[2];
      const dx = b[4] - a[4],
        dy = b[5] - a[5];
      const x = (a[3] * dx - a[2] * dy) / det,
        y = (a[0] * dy - a[1] * dx) / det;
      const shared = parts(previous).some((p) => parts(line).some((n) => sameFont(p, n)));
      // A paragraph's first line may start further in than the lines that follow it.
      const first = !block.paragraph && x <= -0.3 && x >= -6 ? -x * h : 0;
      const lead = block.paragraph ? (block.paragraph.indent / block.state.size) * h : first;
      const reach = (l) => width(l) + (l === (block.paragraph?.lines[0] ?? block) ? lead : 0);
      side = cell && !first && !block.paragraph?.indent ? sameSide(previous, line, h) : null;
      if (side && block.paragraph && (block.paragraph.align ?? side) !== side) side = null;
      const words = previous.text.trim().split(/\s+/);
      const close =
        shared &&
        a.slice(0, 4).every((v, i) => Math.abs(v - b[i]) < h * 0.025) &&
        (side || ((Math.abs(x) < 0.3 || first) && !block.paragraph?.align)) &&
        -y >= 0.95 &&
        -y <= 1.8 &&
        (!block.paragraph || Math.abs(-y - block.paragraph.leading) < 0.15);
      // The width that the lines had to fill: a cell's own, or that of the widest line.
      const room = cell
        ? placeInCell(line).room -
          2 * padding(placeInCell(side ? widerOf(previous, line) : previous).start, h)
        : Math.max(width(line), ...(block.paragraph?.lines ?? [block]).map(reach));
      // A line wraps early only when the next word would not fit after it. Where that word
      // would have fit within the widest line, the break is a hard one: a paragraph ends.
      // A line ending mid-word in a hyphen wrapped because the whole word did not fit, so
      // the fragment after it says nothing about the break.
      const wrapped =
        /\p{L}[-\u00ad\u2010]\s*$/u.test(previous.text) ||
        reach(previous) + h * 0.28 + wordWidth(line) >= room - h * 0.1;
      if (
        close &&
        wrapped &&
        (tagged || width(line) <= reach(previous) * 1.4 + h * 2) &&
        // Short texts one under another are more often a list than a paragraph.
        (tagged ||
          words.length >= 3 ||
          (cell && words.filter((word) => /\p{L}{2}/u.test(word)).length >= 2))
      ) {
        leading = -y;
        indent = { first, x, reach };
      }
    }
    if (!leading) {
      blocks.push(line);
      continue;
    }
    let paragraph = block;
    if (!block.paragraph) {
      const t = block.transform;
      paragraph = {
        ...block,
        // An indented paragraph's frame starts where its other lines do.
        transform: indent.first
          ? [...t.slice(0, 4), t[4] + indent.x * t[0], t[5] + indent.x * t[1]]
          : t,
        parts: [...parts(block)],
        segments: (block.segments || [{ text: block.text, part: 0 }]).map((s) => ({ ...s })),
        paragraph: {
          lines: [block],
          leading,
          width: 0,
          upper: Infinity,
          indent: (indent.first / height(block)) * block.state.size,
        },
      };
      blocks[blocks.length - 1] = paragraph;
    }
    const data = paragraph.paragraph,
      { reach } = indent;
    data.upper = Math.min(data.upper, reach(previous) + height(previous) * 0.28 + wordWidth(line));
    if (side) data.align = side;
    const offset = paragraph.parts.length;
    const last = paragraph.segments.at(-1);
    // A word cut where the line broke is whole again in the text to edit: once the lines are
    // rewritten, its hyphen would be left inside it. A hyphen before a capital is the word's own,
    // and so is one between figures (2025-2026).
    last.text = last.text.trimEnd();
    const figures = /\d-$/.test(paragraph.text.trimEnd()) && /^\s*\d/.test(line.text);
    if (!figures && !/\p{L}[-\u00ad\u2010]$/u.test(paragraph.text.trimEnd())) last.text += ' ';
    else if (
      /\p{Ll}[-\u00ad\u2010]$/u.test(paragraph.text.trimEnd()) &&
      /^\s*\p{Ll}/u.test(line.text)
    )
      last.text = last.text.slice(0, -1);
    // A paragraph boundary is ordinary editable whitespace, not an explicit hard line break.
    delete last.gap;
    const next = (line.segments || [{ text: line.text, part: 0 }]).map((s) => ({
      ...s,
      part: s.part + offset,
    }));
    next[0].text = next[0].text.trimStart();
    paragraph.segments.push(...next);
    paragraph.parts.push(...parts(line));
    data.lines.push(line);
    const widest = Math.max(...data.lines.map(reach));
    data.width =
      ((widest + Math.max(widest, Math.min(data.upper, widest + height(line)))) /
        2 /
        height(paragraph)) *
      paragraph.state.size;
    paragraph.advance = data.width;
    paragraph.text = paragraph.segments.map((s) => s.text).join('');
    const a = paragraph.transform,
      b = line.transform,
      det = a[0] * a[3] - a[1] * a[2];
    const down = (a[0] * (b[5] - a[5]) - a[1] * (b[4] - a[4])) / det;
    paragraph.descent = Math.min(paragraph.descent, down + line.descent);
  }
  for (const block of blocks) {
    const data = block.paragraph;
    if (!data || data.stored || data.align) continue;
    const lead = (data.indent / block.state.size) * height(block);
    const right = justified(block, (l) => width(l) + (l === data.lines[0] ? lead : 0));
    // A justified paragraph's lines end at its column's edge, which is its exact width.
    if (right) {
      data.align = 'justify';
      data.width = block.advance = (right / height(block)) * block.state.size;
    }
  }
  fitToCells(blocks);
  blocks.forEach(dropLastSpace);
  return blocks;
}

/**
 * Leaves out of the text to edit the space that Word ends a paragraph with, when it is in another
 * font, size or colour: what is typed after the last word would take that look, not the word's.
 */
function dropLastSpace(block) {
  const { segments } = block;
  if (!segments || segments.length < 2 || !/^[^\S\n]+$/.test(segments.at(-1).text)) return;
  const [last, space] = segments.slice(-2).map((segment) => block.parts[segment.part]);
  if (
    segments.at(-1).gap ||
    !/\S/.test(segments.at(-2).text) ||
    (face(last) === face(space) &&
      last.fillColor === space.fillColor &&
      Math.abs(height(last) - height(space)) < height(last) * 0.01)
  )
    return;
  block.segments = segments.slice(0, -1);
  block.text = block.segments.map((segment) => segment.text).join('');
}

const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

/**
 * Makes each text of a table as wide as its cell, so that what is typed wraps there instead of
 * running into the next cell, and finds how far down it may go (`paragraph.room`, in page
 * units). A cell whose texts are side by side, with no line between them, is left as it is.
 */
function fitToCells(blocks) {
  const cells = new Map();
  for (const block of blocks) {
    const cell = cellOf(block);
    if (!cell || !block.text.trim()) continue;
    if (!cells.has(cell)) cells.set(cell, []);
    const y = turned(block, cell)[1],
      h = height(block);
    cells.get(cell).push({ block, y, h, bottom: y + block.descent * h });
  }
  // The space between the lines, as the cells with more than one line have it.
  const leadings = [...cells.values()]
    .flat()
    .filter(({ block }) => block.paragraph)
    .map(({ block }) => block.paragraph.leading);
  const usual = leadings.length ? middle(leadings) : null;
  const lines = [];
  for (const [cell, items] of cells)
    for (const item of items) {
      const { block, y, h } = item;
      const beside = items.some(
        (other) =>
          other !== item && other.bottom < y + h * 0.5 && other.y + other.h * 0.5 > item.bottom,
      );
      if (beside || !shown(block).every((run) => run.groupable) || hasRightToLeft(block.text))
        continue;
      // Down to the next text of the cell, or to the cell's end.
      const next = Math.max(
        cell.y0,
        ...items.filter((other) => other.y < item.bottom).map((other) => other.y + other.h * 0.75),
      );
      lines.push({
        block,
        cell,
        h,
        alone: !block.paragraph,
        at: placeInCell(block),
        room: y - next,
      });
    }
  for (const { block, cell, h, room } of lines) {
    const data = block.paragraph;
    if (data?.stored) {
      data.room = room;
      continue;
    }
    const all = data?.lines ?? [block];
    const places = all.map(placeInCell);
    let side = data?.align;
    if (!data) {
      const [own] = places;
      // The other rows of the column tell its side better than one text can.
      const votes = { left: 0, center: 0, right: 0 };
      for (const other of lines) {
        if (
          other.block === block ||
          !other.alone ||
          other.cell.turn !== cell.turn ||
          Math.abs(other.cell.x0 - cell.x0) > 1 ||
          Math.abs(other.cell.x1 - cell.x1) > 1
        )
          continue;
        const { at } = other;
        const same = {
          left: Math.abs(at.start - own.start) < 0.8,
          center: Math.abs(at.start + at.end - own.start - own.end) < 1.6,
          right: Math.abs(at.end - own.end) < 0.8,
        };
        // Texts as long as this one agree with it on every side.
        if (same.left && same.right) continue;
        for (const key of Object.keys(votes)) if (same[key]) votes[key]++;
      }
      const best = Math.max(...Object.values(votes));
      const found = Object.keys(votes).filter((key) => best && votes[key] === best);
      side = found.length === 1 ? found[0] : ownSide(own, h);
    }
    const start = Math.min(...places.map((place) => place.start)),
      end = Math.max(...places.map((place) => place.end)),
      full = cell.x1 - cell.x0;
    const own = side === 'right' ? full - end : start;
    // A centred text may be far from both sides: the usual distance is a small one.
    const pad = side === 'center' ? Math.min(padding(start, h), h * 0.45) : padding(own, h);
    let left = start,
      right = full - pad;
    if (side === 'center') {
      const centre = (places[0].start + places[0].end) / 2;
      const half = Math.max((end - start) / 2, Math.min(centre, full - centre) - pad);
      left = centre - half;
      right = centre + half;
    } else if (side === 'right') {
      left = Math.min(start, pad);
      right = end;
    }
    let wide = Math.max(right - left, end - start);
    if (data) {
      // Wide enough for its lines, and too narrow for the word that wrapped after one of them.
      const widest = Math.max(...all.map(inkWidth));
      const upper = Math.min(
        ...all.slice(1).map((line, i) => {
          const space = trailingSpace(all[i]) || (/-$/.test(all[i].text) ? 0 : h * 0.28);
          return inkWidth(all[i]) + space + wordWidth(line);
        }),
      );
      if (data.align === 'justify') wide = (data.width / block.state.size) * h;
      else if (upper > widest)
        wide = Math.min(Math.max(wide, widest + h * 0.03), Math.max(widest, upper - h * 0.03));
    }
    if (side === 'center' && data) left = (places[0].start + places[0].end - wide) / 2;
    if (side === 'right') left = right - wide;
    const size = (wide / h) * block.state.size;
    if (!data)
      block.paragraph = {
        lines: [{ ...block }],
        leading: usual ?? Math.min(1.5, Math.max(1.15, block.ascent - block.descent)),
        width: size,
        indent: 0,
      };
    Object.assign(block.paragraph, { width: size, room });
    if (side === 'center' || side === 'right') block.paragraph.align = side;
    if (!block.parts) {
      block.parts = [{ ...block, paragraph: undefined }];
      block.segments = [{ text: block.text, part: 0 }];
    }
    block.advance = size;
    // The frame starts at the cell's left, not where a centred or right-hand text does.
    if (side !== 'left' && side !== 'justify') {
      const shift = (left - places[0].start) / Math.hypot(block.transform[0], block.transform[1]);
      const t = block.transform;
      block.transform = [...t.slice(0, 4), t[4] + shift * t[0], t[5] + shift * t[1]];
    }
  }
}

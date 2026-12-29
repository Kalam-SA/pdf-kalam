/**
 * SpreadsheetML (XLSX) from an export document model (see export-layout.js).
 *
 *   writeXlsx(model, { singleSheet, sheetName, lang, title, author, signal }) -> Promise<Uint8Array>
 *   parseCellValue(text, { comma }) -> { type: 'n', value, format } | { type: 's', value }
 *   decimalComma(model, lang) -> whether the document writes 1.234,56 rather than 1,234.56
 *
 * One worksheet per page (or one sheet for the whole document). Detected tables keep their
 * rows and columns (with merged cells for spanning headers); other text takes one row per
 * paragraph. Numbers, percentages, currency amounts and dates are stored as numbers with a
 * matching number format, and column widths follow the PDF geometry.
 */
import {
  xml,
  XML_HEADER,
  zipPackage,
  contentTypes,
  relationships,
  documentProperties,
  CORE_TYPES,
} from './ooxml-zip.js';
import { gapsBetween, textOf } from './export-layout.js';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const serial = (y, m, d) => {
  const time = Date.UTC(y, m - 1, d);
  const date = new Date(time);
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    return null;
  return (time - Date.UTC(1899, 11, 30)) / 86400000;
};

/** A cell's typed value: numbers (with currency, percent, negatives in parentheses) and dates. */
export function parseCellValue(text, { comma = false } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return { type: 's', value: '' };
  let t = raw.replace(/−/g, '-').replace(/\s+/g, ' ');
  if (comma) {
    // Day first, as wherever the comma is the decimal sign.
    const d = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(t);
    if (d && (d[3].length === 4 || (d[1].length === 2 && d[2].length === 2))) {
      const v = serial(d[3].length === 2 ? 2000 + +d[3] : +d[3], +d[2], +d[1]);
      return v == null
        ? { type: 's', value: raw }
        : {
            type: 'n',
            value: v,
            format: d[3].length === 2 ? 'dd/mm/yy' : 'dd/mm/yyyy',
          };
    }
    // Read on as if written with a decimal point: 1.234,56 as 1,234.56. An amount below one with
    // a point (0.70) is one too; other points that do not part thousands are codes (1.10).
    if (!/^\(?-?0\.\d+\)?\s?%?$/.test(t)) {
      if (/\d\.\d/.test(t) && !/(?<![\d.])[1-9]\d{0,2}(\.\d{3})+(?![\d.])/.test(t))
        return { type: 's', value: raw };
      t = t.replace(/[.,]/g, (sign) => (sign === ',' ? '.' : ','));
    }
  }
  // Dates.
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) {
    const v = serial(+m[1], +m[2], +m[3]);
    if (v != null) return { type: 'n', value: v, format: 'yyyy-mm-dd' };
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) {
    const v = serial(+m[3], +m[1], +m[2]);
    if (v != null) return { type: 'n', value: v, format: 'm/d/yyyy' };
  }
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})$/.exec(t);
  if (
    m &&
    MONTHS.includes(m[1].slice(0, 3).toLowerCase()) &&
    (m[1].length === 3 ||
      /^(january|february|march|april|may|june|july|august|september|october|november|december)$/i.test(
        m[1],
      ))
  ) {
    const v = serial(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
    if (v != null)
      return {
        type: 'n',
        value: v,
        format: m[1].length === 3 ? 'mmm d, yyyy' : 'mmmm d, yyyy',
      };
  }
  // Numbers.
  let negative = false,
    parens = false;
  let p = /^\((.*)\)$/.exec(t);
  if (p) {
    negative = parens = true;
    t = p[1].trim();
  }
  let currency = '';
  const c = /^(-)?\s*([$€£¥])\s*(.*)$/.exec(t);
  if (c) {
    if (c[1]) negative = !negative;
    currency = c[2];
    t = c[3];
    p = /^\((.*)\)$/.exec(t);
    if (p) {
      negative = !negative;
      parens = true;
      t = p[1].trim();
    }
  }
  if (/^-/.test(t)) {
    negative = !negative;
    t = t.slice(1).trim();
  }
  let percent = false;
  if (/\s?%$/.test(t)) {
    percent = true;
    t = t.replace(/\s?%$/, '');
    p = /^\((.*)\)$/.exec(t);
    if (p) {
      negative = !negative;
      parens = true;
      t = p[1].trim();
    }
  }
  // The euro is usually written after the amount.
  let after = '';
  const e = /^(.*\d)\s?([€£$])$/.exec(t);
  if (e && !currency && !percent) {
    after = e[2];
    t = e[1];
  }
  // "0,750" parts no thousands: it is a decimal written the other way.
  if (/^0,\d+$/.test(t)) return { type: 's', value: raw };
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^\.\d+$/.test(t)) return { type: 's', value: raw };
  const digits = t.replace(/[,.]/g, '');
  if (digits.length > 15 || (/^0\d/.test(t) && !t.includes('.'))) return { type: 's', value: raw };
  const grouped = t.includes(',');
  const decimals = (t.split('.')[1] || '').length;
  let value = Number(t.replace(/,/g, ''));
  if (negative) value = -value;
  const zeros = decimals ? '.' + '0'.repeat(decimals) : '';
  let format;
  if (percent) {
    value /= 100;
    format = `0${zeros}%`;
    if (parens) format += `;(0${zeros}%)`;
  } else if (after) {
    format = `#,##0${zeros}\\ "${after}"`;
    if (parens) format += `;(#,##0${zeros}\\ "${after}")`;
  } else if (currency) {
    const symbol = currency === '$' ? '\\$' : `"${currency}"`;
    format = `${symbol}#,##0${zeros}`;
    format += parens ? `;${symbol}(#,##0${zeros})` : '';
  } else if (grouped || parens) {
    format = `#,##0${zeros}`;
    if (parens) format += `;(#,##0${zeros})`;
  } else if (decimals) format = `0${zeros}`;
  else format = null;
  return {
    type: 'n',
    value: Number(value.toFixed(Math.min(15, decimals + (percent ? 2 : 0)))),
    format,
  };
}

/** Whether the document writes decimals with a comma: as most of its amounts do, or its language. */
export function decimalComma(model, lang = '') {
  let comma = 0,
    point = 0;
  const count = (runs) => {
    for (const [amount] of plain(runs).matchAll(/(?<![\d.,/])\d[\d.,]*\d(?![\d/])/g)) {
      if (/^\d{1,3}(\.\d{3})+,\d+$|^\d+,(\d{1,2}|\d{4,})$|^0,\d+$/.test(amount)) comma++;
      else if (/^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+\.(\d{1,2}|\d{4,})$/.test(amount)) point++;
    }
  };
  for (const page of model.pages)
    for (const block of page.blocks)
      if (block.type === 'paragraph') count(block.runs);
      else
        for (const row of block.rows || [])
          for (const c of row.cells) c.paragraphs.forEach((p) => count(p.runs));
  if (comma !== point) return comma > point;
  return /^(es|ca|gl|eu|pt|fr|it|de|nl|pl|ru|tr|sv|da|nb|fi|cs)\b/i.test(lang);
}

const columnName = (n) => {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

class Styles {
  constructor() {
    this.formats = new Map(); // code -> id
    this.fonts = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'];
    this.fontKeys = new Map([['', 0]]);
    this.fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
    ];
    this.fillKeys = new Map();
    this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    this.borderKeys = new Map([['', 0]]);
    this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    this.xfKeys = new Map([['0|0|0|0|', 0]]);
  }
  format(code) {
    if (!code) return 0;
    if (!this.formats.has(code)) this.formats.set(code, 164 + this.formats.size);
    return this.formats.get(code);
  }
  font({ bold, italic, color, size }) {
    const key = `${bold ? 'b' : ''}${italic ? 'i' : ''}|${color && color !== '000000' ? color : ''}|${size || 11}`;
    if (key === '|' + '|11') return 0;
    if (!this.fontKeys.has(key)) {
      this.fontKeys.set(key, this.fonts.length);
      this.fonts.push(
        `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="${size || 11}"/>${color && color !== '000000' ? `<color rgb="FF${color}"/>` : ''}<name val="Calibri"/><family val="2"/></font>`,
      );
    }
    return this.fontKeys.get(key);
  }
  fill(color) {
    if (!color) return 0;
    if (!this.fillKeys.has(color)) {
      this.fillKeys.set(color, this.fills.length);
      this.fills.push(
        `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`,
      );
    }
    return this.fillKeys.get(color);
  }
  /** `sides`: { left, right, top, bottom } as the colours of the lines drawn there. */
  border(sides) {
    const drawn = ['left', 'right', 'top', 'bottom'].filter((side) => sides?.[side]);
    const key = drawn.map((side) => `${side}:${sides[side]}`).join();
    if (!this.borderKeys.has(key)) {
      this.borderKeys.set(key, this.borders.length);
      this.borders.push(
        `<border>${['left', 'right', 'top', 'bottom'].map((side) => (sides[side] ? `<${side} style="thin"><color rgb="FF${sides[side]}"/></${side}>` : `<${side}/>`)).join('')}<diagonal/></border>`,
      );
    }
    return this.borderKeys.get(key);
  }
  xf({ format, font = {}, fill, align, wrap, border, top }) {
    const numFmtId = this.format(format);
    const fontId = this.font(font);
    const fillId = this.fill(fill);
    const borderId = this.border(border);
    const key = `${numFmtId}|${fontId}|${fillId}|${borderId}|${align || ''}${wrap ? 'w' : ''}${top ? 't' : ''}`;
    if (!this.xfKeys.has(key)) {
      this.xfKeys.set(key, this.xfs.length);
      const alignment =
        align || wrap || top
          ? `<alignment${align ? ` horizontal="${align}"` : ''}${wrap ? ' wrapText="1"' : ''} vertical="top"/>`
          : '';
      this.xfs.push(
        `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${borderId ? ' applyBorder="1"' : ''}${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${alignment ? ' applyAlignment="1">' + alignment + '</xf>' : '/>'}`,
      );
    }
    return this.xfKeys.get(key);
  }
  toXml() {
    const formats = [...this.formats.entries()]
      .map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xml(code)}"/>`)
      .join('');
    return (
      XML_HEADER +
      `<styleSheet xmlns="${MAIN}">` +
      (this.formats.size ? `<numFmts count="${this.formats.size}">${formats}</numFmts>` : '') +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>` +
      `</styleSheet>`
    );
  }
}

class Sheet {
  constructor(name) {
    this.name = name;
    this.rows = []; // row index -> Map(col -> cell)
    this.merges = [];
    this.widths = [];
    this.heights = []; // Of the rows whose merged text Excel does not measure itself.
    this.grid = null; // The page's columns, for text set in columns without lines.
    this.links = []; // { ref, url }: cells that link to a web address
    this.next = 0;
    this.long = []; // Paragraphs of several lines.
  }
  /** Make the cell at `row`, `col` a link when its text carries one of the PDF's web links. */
  link(row, col, runs) {
    const url = runs.find((r) => r.link && r.text?.trim())?.link;
    if (url) this.links.push({ ref: `${columnName(col)}${row + 1}`, url });
  }
  set(row, col, cell) {
    (this.rows[row] ||= new Map()).set(col, cell);
  }
  width(col, chars) {
    this.widths[col] = Math.max(this.widths[col] || 0, Math.min(80, chars));
  }
}

const plain = (runs) => runs.map((r) => (r.tab ? '\t' : r.text)).join('');
const styleOf = (runs) => {
  const text = runs.filter((r) => r.text.trim() && !r.tab);
  const first = text[0] || {};
  return {
    bold: text.length > 0 && text.every((r) => r.bold),
    italic: text.length > 0 && text.every((r) => r.italic),
    color: text.every((r) => r.color === first.color) ? first.color : null,
  };
};

/** A row of texts set in columns: { x0, x1, runs, align }, for the paragraphs and tables of a page. */
const piecesOf = (block) => {
  if (block.type === 'table') {
    if (block.ruled) return [];
    return block.rows.map((row) =>
      row.cells
        .filter((c) => c.paragraphs.length)
        .map((c) => ({
          x0: Math.min(...c.paragraphs.map((p) => p.x0)),
          x1: Math.max(...c.paragraphs.map((p) => p.x1)),
          paragraphs: c.paragraphs,
          align: c.align,
        })),
    );
  }
  if (block.type !== 'paragraph' || !block.runs.length) return [];
  const boxes = block.chunkBoxes || [];
  if (!block.tabs || boxes.length < 2 || block.lineCount > 1) return [];
  const pieces = [[]];
  for (const run of block.runs) {
    if (run.tab) pieces.push([]);
    else pieces.at(-1).push(run);
  }
  if (pieces.length !== boxes.length) return [];
  return [pieces.map((runs, k) => ({ ...boxes[k], paragraphs: [{ runs }] }))];
};

/** The columns shared by everything on a sheet that is set in columns without lines, or null. */
function gridOf(blocks) {
  if (!blocks.some((b) => b.type === 'table' && !b.ruled)) return null;
  const cuts = gapsBetween(blocks.flatMap(piecesOf)).map(([a, b]) => (a + b) / 2);
  if (!cuts.length || cuts.length > 60) return null;
  const x0 = Math.min(...blocks.map((b) => b.x)),
    x1 = Math.max(...blocks.map((b) => b.x + b.w));
  const edges = [Math.min(x0, cuts[0] - 10), ...cuts, Math.max(x1, cuts.at(-1) + 10)];
  const at = (x) => cuts.filter((cut) => cut <= x).length;
  return { edges, at };
}

const WIDTH = 5.25; // Points of the page for each character of a column's width.

function placeBlock(sheet, block, styles, strings, comma) {
  const cellFor = (text, runs, { align, fill, header, size, wrap, border } = {}) => {
    const value = parseCellValue(text, { comma });
    const font = { ...styleOf(runs), size };
    if (header) font.bold = true;
    if (value.type === 'n')
      return {
        type: 'n',
        value: value.value,
        style: styles.xf({
          format: value.format,
          font,
          fill,
          border,
          top: !!border,
          align: align === 'center' ? 'center' : null,
        }),
      };
    if (!text) return fill || border ? { type: 'blank', style: styles.xf({ fill, border }) } : null;
    return {
      type: 's',
      value: strings(text),
      style: styles.xf({
        font,
        fill,
        border,
        wrap,
        top: !!border,
        align: align === 'center' || align === 'right' ? align : null,
      }),
    };
  };
  const { grid } = sheet;
  const joined = (paragraphs) =>
    paragraphs.map((p) => plain(p.runs).replace(/\t/g, ' ').trim()).join(' ');
  // Texts in columns: a number goes where it ends, and other texts where they start.
  const placeRow = (row, pieces, options = {}) => {
    for (const piece of pieces) {
      const text = joined(piece.paragraphs);
      const runs = piece.paragraphs.flatMap((p) => p.runs);
      const cell = cellFor(text, runs, { ...options, align: piece.align });
      if (!cell) continue;
      const col = grid.at(cell.type === 'n' ? piece.x1 - 0.5 : piece.x0 + 0.5);
      sheet.set(row, col, cell);
      sheet.link(row, col, runs);
      // A number that does not fit shows as ####.
      if (cell.type === 'n') sheet.width(col, text.length + 2);
    }
  };
  if (block.type === 'paragraph') {
    const text = plain(block.runs).trim();
    if (!text) return;
    const row = sheet.next++;
    const size = block.heading ? Math.min(20, Math.max(11, Math.round(block.size))) : undefined;
    const [inColumns] = grid ? piecesOf(block) : [];
    if (inColumns) {
      placeRow(row, inColumns, { size });
      return;
    }
    const pieces = block.tabs && !grid ? text.split('\t') : [text.replace(/\t/g, ' ')];
    let prefix = '';
    if (block.list) prefix = block.list.kind === 'bullet' ? '• ' : `${block.list.marker} `;
    const long = pieces.length === 1 && block.lineCount > 1;
    if (pieces.length === 1 && !long)
      sheet.longest = Math.max(sheet.longest || 0, Math.min(80, text.length * 0.9));
    const first = grid ? grid.at(block.x + 0.5) : 0;
    pieces.forEach((piece, k) => {
      const shown = k === 0 ? prefix + piece.trim() : piece.trim();
      const cell = cellFor(shown, block.runs, { size, wrap: long });
      if (cell) sheet.set(row, first + k, cell);
      if (cell && pieces.length === 1) sheet.link(row, first + k, block.runs);
      if (pieces.length > 1) sheet.width(k, Math.min(40, piece.length + 2));
    });
    // A paragraph of several lines takes the width it has on the page.
    if (long)
      sheet.long.push({
        row,
        first,
        last: grid?.at(block.x + block.w - 0.5),
        text,
        size,
      });
    return;
  }
  if (block.type !== 'table') return;
  if (grid && !block.ruled) {
    for (const pieces of piecesOf(block)) placeRow(sheet.next++, pieces);
    return;
  }
  if (sheet.next > 0 && sheet.rows[sheet.next - 1]) sheet.next++;
  const start = sheet.next;
  const geometry = [];
  for (let k = 0; k < block.columns.length - 1; k++)
    geometry.push((block.columns[k + 1] - block.columns[k]) / WIDTH);
  const { rows: across, color = '000000', top } = block.borders || {};
  block.rows.forEach((row, r) => {
    const border = block.ruled
      ? {
          left: !across && color,
          right: !across && color,
          top: !row.open && (r === 0 && top ? top.color : color),
          bottom: !(across && row.header) && color,
        }
      : null;
    for (const cell of row.cells) {
      const rowSpan = cell.rowSpan || 1;
      if (cell.merged) {
        if (border) sheet.set(start + r, cell.col, cellFor('', [], { border }));
        continue;
      }
      const runs = cell.paragraphs.flatMap((p, k) => (k ? [{ text: '\n' }, ...p.runs] : p.runs));
      const text = cell.paragraphs.map((p) => plain(p.runs).replace(/\t/g, ' ').trim()).join('\n');
      const wrapped = cell.paragraphs.length > 1 || cell.paragraphs.some((p) => p.lines > 1);
      const value = cellFor(text, runs, {
        align: cell.align,
        fill: cell.fill,
        header: row.header,
        wrap: wrapped,
        border,
      });
      if (value) {
        sheet.set(start + r, cell.col, value);
        sheet.link(start + r, cell.col, runs);
      }
      // Merged cells show the lines and the colour of each of theirs.
      if (border || cell.fill)
        for (let k = 1; k < cell.span; k++)
          sheet.set(start + r, cell.col + k, cellFor('', [], { fill: cell.fill, border }));
      if (cell.span > 1 || rowSpan > 1)
        sheet.merges.push(
          `${columnName(cell.col)}${start + r + 1}:${columnName(cell.col + cell.span - 1)}${start + r + rowSpan}`,
        );
      if (cell.span === 1) {
        const longest = wrapped ? 0 : Math.max(0, ...text.split('\n').map((l) => l.length));
        sheet.width(cell.col, Math.max(geometry[cell.col] || 0, longest * 1.05 + 1));
      }
    }
  });
  geometry.forEach((w, k) => sheet.width(k, w));
  sheet.next = start + block.rows.length + 1;
}

/** Widths from the page's columns, and merged cells for the paragraphs of several lines. */
function finishSheet(sheet) {
  const { grid } = sheet;
  if (grid)
    for (let k = 0; k < grid.edges.length - 1; k++)
      // Letters are larger here than most pages', but short columns need not be.
      sheet.width(k, Math.max(5, ((grid.edges[k + 1] - grid.edges[k]) / WIDTH) * 1.1));
  const columns = sheet.widths.length;
  // Text columns default to a readable width; long paragraphs overflow into empty neighbours.
  if (!sheet.widths[0])
    sheet.widths[0] = sheet.long.length ? 90 : Math.min(80, Math.max(12, sheet.longest || 0));
  for (const { row, first, last, text, size = 11 } of sheet.long) {
    const end = Math.max(first, last ?? columns - 1);
    if (end > first)
      sheet.merges.push(`${columnName(first)}${row + 1}:${columnName(end)}${row + 1}`);
    let width = 0;
    for (let k = first; k <= end; k++) width += sheet.widths[k] || 9;
    const lines = Math.ceil((text.length * 1.08 * (size / 11)) / Math.max(8, width));
    if (lines > 1) sheet.heights[row] = Math.min(400, lines * 15 * (size / 11));
  }
}

function sheetXml(sheet, linkIds = []) {
  let data = '';
  let maxCol = 0;
  const lastRow = sheet.rows.length;
  for (let r = 0; r < sheet.rows.length; r++) {
    const row = sheet.rows[r];
    if (!row || !row.size) continue;
    const cells = [...row.entries()].sort((a, b) => a[0] - b[0]);
    const height = sheet.heights[r];
    data += `<row r="${r + 1}"${height ? ` ht="${Math.round(height * 100) / 100}" customHeight="1"` : ''}>`;
    for (const [col, cell] of cells) {
      maxCol = Math.max(maxCol, col);
      const ref = `${columnName(col)}${r + 1}`;
      const s = cell.style ? ` s="${cell.style}"` : '';
      if (cell.type === 'n') data += `<c r="${ref}"${s}><v>${cell.value}</v></c>`;
      else if (cell.type === 's') data += `<c r="${ref}"${s} t="s"><v>${cell.value}</v></c>`;
      else data += `<c r="${ref}"${s}/>`;
    }
    data += '</row>';
  }
  const widths = [];
  for (let k = 0; k <= Math.max(maxCol, sheet.widths.length - 1); k++) {
    const w = sheet.widths[k];
    if (w)
      widths.push(
        `<col min="${k + 1}" max="${k + 1}" width="${Math.max(4, Math.round(w * 100) / 100)}" customWidth="1"/>`,
      );
  }
  const dimension = lastRow ? `A1:${columnName(maxCol)}${lastRow}` : 'A1';
  return (
    XML_HEADER +
    `<worksheet xmlns="${MAIN}" xmlns:r="${R}">` +
    // Printed, a sheet takes the width of the paper and as many pages as it needs.
    `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="${dimension}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>` +
    (widths.length ? `<cols>${widths.join('')}</cols>` : '') +
    `<sheetData>${data}</sheetData>` +
    (sheet.merges.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '') +
    // The PDF's web links, through the sheet's relationships.
    (sheet.links.length
      ? `<hyperlinks>${sheet.links.map((l, k) => `<hyperlink ref="${l.ref}" r:id="${linkIds[k]}"/>`).join('')}</hyperlinks>`
      : '') +
    `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>` +
    `<pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    `</worksheet>`
  );
}

export async function writeXlsx(model, options = {}) {
  const styles = new Styles();
  styles.xf({ font: { bold: true } });
  const strings = [];
  const stringIndex = new Map();
  let references = 0;
  const intern = (value) => {
    // Excel cells hold at most 32,767 characters.
    const text = value.length > 32767 ? value.slice(0, 32767) : value;
    references++;
    if (!stringIndex.has(text)) {
      stringIndex.set(text, strings.length);
      strings.push(text);
    }
    return stringIndex.get(text);
  };
  const comma = decimalComma(model, options.lang);
  const name = options.sheetName || ((n) => (n ? `Page ${n}` : 'Document'));
  const groups = options.singleSheet ? [model.pages] : model.pages.map((page) => [page]);
  const sheets = groups
    .filter((pages) => pages.length)
    .map((pages) => {
      const sheet = new Sheet(name(options.singleSheet ? 0 : pages[0].index + 1));
      sheet.grid = gridOf(pages.flatMap((page) => page.blocks));
      sheet.landscape = pages[0].width > pages[0].height;
      pages.forEach((page, k) => {
        options.signal?.throwIfAborted();
        // On one sheet, what every page repeats at its top and bottom is said once.
        const first = k === 0,
          last = k === pages.length - 1;
        for (const block of [
          ...(first ? page.header : []),
          ...page.blocks,
          ...(last ? page.footer : []),
        ])
          placeBlock(sheet, block, styles, intern, comma);
      });
      finishSheet(sheet);
      return sheet;
    });
  if (!sheets.length) sheets.push(new Sheet('Sheet1'));

  const parts = [];
  const rels = [];
  sheets.forEach((sheet, k) => {
    const linkRels = sheet.links.map((l, n) => ({
      id: `rId${n + 1}`,
      type: 'hyperlink',
      target: l.url,
      external: true,
    }));
    if (linkRels.length)
      parts.push({
        name: `xl/worksheets/_rels/sheet${k + 1}.xml.rels`,
        data: relationships(linkRels),
      });
    parts.push({
      name: `xl/worksheets/sheet${k + 1}.xml`,
      data: sheetXml(
        sheet,
        linkRels.map((r) => r.id),
      ),
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
    });
    rels.push({
      id: `rId${k + 1}`,
      type: 'worksheet',
      target: `worksheets/sheet${k + 1}.xml`,
    });
  });
  rels.push({
    id: `rId${sheets.length + 1}`,
    type: 'styles',
    target: 'styles.xml',
  });
  rels.push({
    id: `rId${sheets.length + 2}`,
    type: 'sharedStrings',
    target: 'sharedStrings.xml',
  });
  const workbook =
    XML_HEADER +
    `<workbook xmlns="${MAIN}" xmlns:r="${R}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000"/></bookViews><sheets>` +
    sheets
      .map((sheet, k) => `<sheet name="${xml(sheet.name)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`)
      .join('') +
    `</sheets></workbook>`;
  parts.push({
    name: 'xl/workbook.xml',
    data: workbook,
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
  });
  parts.push({
    name: 'xl/styles.xml',
    data: styles.toXml(),
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml',
  });
  const sst =
    XML_HEADER +
    `<sst xmlns="${MAIN}" count="${references}" uniqueCount="${strings.length}">` +
    // Excel reads "_xHHHH_" in a string as an escaped character; text that holds one literally
    // escapes its underscore (ECMA-376 ST_Xstring).
    strings
      .map(
        (s) =>
          `<si><t xml:space="preserve">${xml(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_'))}</t></si>`,
      )
      .join('') +
    `</sst>`;
  parts.push({
    name: 'xl/sharedStrings.xml',
    data: sst,
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml',
  });
  parts.push({ name: 'xl/_rels/workbook.xml.rels', data: relationships(rels) });
  const props = documentProperties({
    title: options.title,
    author: options.author,
    application: 'PDF Editor',
  });
  parts.push({ name: 'docProps/core.xml', data: props.core });
  parts.push({ name: 'docProps/app.xml', data: props.app });
  parts.push({
    name: '_rels/.rels',
    data: relationships([
      { id: 'rId1', type: 'officeDocument', target: 'xl/workbook.xml' },
      { id: 'rId2', type: 'core-properties', target: 'docProps/core.xml' },
      { id: 'rId3', type: 'extended-properties', target: 'docProps/app.xml' },
    ]),
  });
  const overrides = { ...CORE_TYPES };
  for (const part of parts) if (part.type) overrides[part.name] = part.type;
  return zipPackage(
    [
      { name: '[Content_Types].xml', data: contentTypes(parts, overrides) },
      ...parts.map(({ name, data }) => ({ name, data })),
    ],
    { signal: options.signal },
  );
}

export { textOf };

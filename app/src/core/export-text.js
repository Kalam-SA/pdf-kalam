/**
 * Plain text and HTML from an export document model (see export-layout.js).
 *
 *   writeText(model) -> string   reading order; tables as tab-separated rows; "\f" between pages
 *   writeHtml(model, { title }) -> string   semantic headings, paragraphs, lists, tables, images
 */
import { xml } from './ooxml-zip.js';
import { linkStretches } from './export-layout.js';

const plain = (runs) => runs.map((r) => (r.tab ? '\t' : r.text)).join('');

function markerText(list, counters) {
  if (list.kind === 'bullet') return '•';
  const key = `${list.instance}:${list.level}`;
  const value = counters.has(key) ? counters.get(key) + 1 : list.start || 1;
  counters.set(key, value);
  const format = (n) => {
    switch (list.kind) {
      case 'lowerLetter':
        return String.fromCharCode(96 + (((n - 1) % 26) + 1));
      case 'upperLetter':
        return String.fromCharCode(64 + (((n - 1) % 26) + 1));
      case 'lowerRoman':
        return roman(n).toLowerCase();
      case 'upperRoman':
        return roman(n);
      default:
        return String(n);
    }
  };
  return (list.pattern || '%1.').replace('%1', format(value));
}

function roman(n) {
  const table = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let out = '';
  for (const [value, letters] of table)
    while (n >= value) {
      out += letters;
      n -= value;
    }
  return out;
}

const tableRows = (block) =>
  block.rows.map((row) => {
    const cells = [];
    for (const cell of row.cells) {
      cells.push(cell.paragraphs.map((p) => plain(p.runs).replace(/\t/g, ' ')).join(' '));
      for (let k = 1; k < cell.span; k++) cells.push('');
    }
    return cells.join('\t').replace(/\t+$/, '');
  });

export function writeText(model) {
  const counters = new Map();
  return model.pages
    .map((page) => {
      const lines = [];
      let previous = null;
      for (const block of [...page.header, ...page.blocks, ...page.footer]) {
        if (
          previous &&
          (block.type !== 'paragraph' ||
            previous.type !== 'paragraph' ||
            block.heading ||
            (block.gapAbove ?? 0) > (block.size || 10) * 0.6)
        )
          lines.push('');
        if (block.type === 'paragraph') {
          const indent = block.list ? '  '.repeat(block.list.level || 0) : '';
          const marker = block.list ? markerText(block.list, counters) + ' ' : '';
          lines.push(indent + marker + plain(block.runs));
        } else if (block.type === 'table') lines.push(...tableRows(block));
        else continue;
        previous = block;
      }
      return lines.join('\n');
    })
    .join('\n\f');
}

/* ---------------------------------------------------------------- HTML */

const base64 = (bytes) => {
  if (typeof Buffer === 'function')
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

function htmlRuns(runs, body) {
  // Web links of the PDF stay links.
  return linkStretches(runs)
    .map(({ link, runs }) => {
      const content = htmlRunList(runs, body);
      return link && content ? `<a href="${xml(link)}">${content}</a>` : content;
    })
    .join('');
}

function htmlRunList(runs, body) {
  return runs
    .map((run) => {
      if (run.tab) return '<span class="tab">\t</span>';
      if (!run.text) return '';
      let out = xml(run.text);
      const style = [];
      if (run.color && run.color !== '000000') style.push(`color:#${run.color}`);
      if (run.font && run.font !== body.font)
        style.push(`font-family:'${run.font.replace(/'/g, '')}'`);
      if (run.size && Math.abs(run.size - body.size) > 0.6 && !run.script)
        style.push(`font-size:${Math.round(run.size * 10) / 10}pt`);
      if (run.script === 'superscript') out = `<sup>${out}</sup>`;
      if (run.script === 'subscript') out = `<sub>${out}</sub>`;
      if (run.strike) out = `<s>${out}</s>`;
      if (run.underline) out = `<u>${out}</u>`;
      if (run.italic) out = `<em>${out}</em>`;
      if (run.bold) out = `<strong>${out}</strong>`;
      if (style.length) out = `<span style="${style.join(';')}">${out}</span>`;
      return out;
    })
    .join('');
}

function htmlParagraph(block, body) {
  const style = [];
  if (block.align && block.align !== 'left') style.push(`text-align:${block.align}`);
  if (!block.list && block.indent > 2) style.push(`margin-left:${Math.round(block.indent)}pt`);
  if (!block.list && Math.abs(block.firstLine) > 2)
    style.push(`text-indent:${Math.round(block.firstLine)}pt`);
  if (block.ruleBelow) style.push(`border-bottom:1px solid #${block.ruleBelow.color}`);
  const attr = style.length ? ` style="${style.join(';')}"` : '';
  // Heading runs need not repeat the heading's own bold weight.
  const runs = block.heading
    ? block.runs.map((r) => ({
        ...r,
        bold: false,
        size: 0,
        ...(r.tab ? { tab: false, text: ' ' } : {}),
      }))
    : block.runs;
  const content = htmlRuns(runs, body);
  if (block.heading) return `<h${block.heading}${attr}>${content}</h${block.heading}>`;
  return `<p${attr}>${content}</p>`;
}

function htmlTable(block, body) {
  // The lines of the page: around each cell, only between rows, or none.
  const { rows: across, color = 'ddd' } = block.borders || {};
  let out = !block.ruled
    ? '<table class="plain">'
    : across
      ? `<table class="rows" style="border-color:#${color}">`
      : '<table>';
  for (const row of block.rows) {
    out += '<tr>';
    for (const cell of row.cells) {
      if (cell.merged) continue;
      const tag = row.header ? 'th' : 'td';
      const attrs = [];
      if (cell.span > 1) attrs.push(`colspan="${cell.span}"`);
      if (cell.rowSpan > 1) attrs.push(`rowspan="${cell.rowSpan}"`);
      const style = [];
      if (cell.align && cell.align !== 'left') style.push(`text-align:${cell.align}`);
      if (cell.fill) style.push(`background:#${cell.fill}`);
      if (block.ruled && block.borders && !(across && row.header))
        style.push(`border-color:#${color}`);
      if (across && row.header) style.push('border-bottom:0');
      if (style.length) attrs.push(`style="${style.join(';')}"`);
      out += `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>${cell.paragraphs.map((p) => htmlRuns(p.runs, body)).join('<br>')}</${tag}>`;
    }
    out += '</tr>';
  }
  return out + '</table>';
}

function htmlImage(picture, w, h, block) {
  const style =
    block?.align === 'center'
      ? ' style="display:block;margin:0 auto"'
      : block?.align === 'right'
        ? ' style="display:block;margin-left:auto"'
        : '';
  return `<img src="data:${picture.mime};base64,${base64(picture.bytes)}" width="${Math.round(w)}" height="${Math.round(h)}" alt=""${style}>`;
}

export function writeHtml(model, { title = '', lang = 'en' } = {}) {
  const { body } = model;
  let html = '';
  for (const page of model.pages) {
    html += `<section class="page" id="page-${page.index + 1}">`;
    if (page.header.length)
      html += `<header>${page.header.map((b) => htmlParagraph(b, body)).join('')}</header>`;
    const scanned = !page.blocks.length && page.images.length;
    if (scanned)
      for (const image of page.images)
        html += `<p>${htmlImage(image.picture, image.w, image.h)}</p>`;
    const stack = []; // open lists: { tag, level }
    const closeTo = (level) => {
      while (stack.length && stack.at(-1).level >= level) html += `</li></${stack.pop().tag}>`;
    };
    for (const block of page.blocks) {
      if (block.type === 'paragraph' && block.list) {
        const level = block.list.level || 0;
        const tag = block.list.kind === 'bullet' ? 'ul' : 'ol';
        // Back from a nested list, the list it sits in carries on with its numbering.
        closeTo(level + 1);
        const current = stack.at(-1);
        if (
          current &&
          current.level === level &&
          current.tag === tag &&
          current.instance === block.list.instance
        )
          html += '</li>';
        else {
          if (current && current.level === level) html += `</li></${stack.pop().tag}>`;
          const type = {
            lowerLetter: 'a',
            upperLetter: 'A',
            lowerRoman: 'i',
            upperRoman: 'I',
          }[block.list.kind];
          // A list carried on from the page before starts at the number its item shows.
          const first = block.list.value > 1 ? block.list.value : block.list.start;
          const start = tag === 'ol' && first > 1 ? ` start="${first}"` : '';
          html += `<${tag}${type ? ` type="${type}"` : ''}${start}>`;
          stack.push({ tag, level, instance: block.list.instance });
        }
        html += `<li>${htmlRuns(block.runs, body)}`;
        continue;
      }
      if (block.type === 'paragraph' && stack.length && block.indent > 8 && !block.heading) {
        html += `<br>${htmlRuns(block.runs, body)}`;
        continue;
      }
      closeTo(0);
      if (block.type === 'paragraph') html += htmlParagraph(block, body);
      else if (block.type === 'table') html += htmlTable(block, body);
      else if (block.type === 'image')
        html += `<figure>${htmlImage(block.picture, block.w, block.h, block)}</figure>`;
    }
    closeTo(0);
    if (page.footer.length)
      html += `<footer>${page.footer.map((b) => htmlParagraph(b, body)).join('')}</footer>`;
    html += '</section>\n';
  }
  const css =
    `body{font-family:'${body.font}',sans-serif;font-size:${body.size}pt;line-height:1.35;max-width:52em;margin:2em auto;padding:0 1em;color:#000}` +
    `section.page{margin-bottom:2em}section.page+section.page{border-top:1px solid #ccc;padding-top:1em}` +
    `header,footer{color:#666;font-size:0.85em}table{border-collapse:collapse;margin:0.6em 0}td,th{padding:2px 6px;vertical-align:top;border:1px solid #ddd}` +
    `table.plain td,table.plain th{border:0}table.rows td,table.rows th{border-width:0 0 1px}` +
    `th{text-align:left}figure{margin:0.6em 0}img{max-width:100%;height:auto}.tab{display:inline-block;min-width:2em}p{margin:0.35em 0}`;
  return `<!DOCTYPE html>\n<html lang="${xml(lang || 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${xml(title || 'Document')}</title>\n<style>${css}</style>\n</head>\n<body>\n${html}</body>\n</html>\n`;
}

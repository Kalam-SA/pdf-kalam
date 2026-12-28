/**
 * Where each page goes when it is printed: on which paper, which way round, at what scale and at
 * what place on the sheet. The preview draws this plan and the printing program follows it, so
 * both show the same. Lengths are in hundredths of a millimetre, from the sheet's top left corner.
 */

/** From PDF points. */
export const fromPoints = (points) => (points * 2540) / 72;

/** Scales a drawing is expected to have exactly: half of an A1 is an A3 but for half a millimetre. */
const EXACT = [0.25, 0.5, 1, 2, 4];
const exact = (scale) =>
  EXACT.find((one) => Math.abs(scale / one - 1) < (one === 1 ? 0.01 : 0.003)) ?? scale;

const upright = ([a, b]) => (a <= b ? [a, b] : [b, a]);
const same = (a, b, slack) => Math.abs(a[0] - b[0]) <= slack && Math.abs(a[1] - b[1]) <= slack;

/** The plain sizes among a printer's papers; others of the same size are often variants. */
const STANDARD = new Set([8, 9, 11, 66, 1, 5, 17]);
/** The paper of the size of a page (3 mm of slack), the plain one when there are several. */
export function paperFor(papers, page) {
  const size = upright([page.width, page.height]);
  const fits = papers.filter((paper) => same(upright(paper.size), size, 300));
  return fits.find((paper) => STANDARD.has(paper.id)) ?? fits[0] ?? null;
}

const area = ([a, b]) => a * b;
/**
 * The paper to offer first: the printer's own, unless the page has another size the printer also
 * has, or is larger, when it is the largest paper up to A3.
 */
export function suggestedPaper(papers, usual, page) {
  const own = papers.find((paper) => paper.id === usual) ?? papers[0] ?? null;
  const match = paperFor(papers, page);
  if (match) return own && paperFor([own], page) ? own : match;
  if (!own || area([page.width, page.height]) <= area(own.size) * 1.05) return own;
  const larger = papers.filter(
    (paper) =>
      STANDARD.has(paper.id) && area(paper.size) > area(own.size) && area(paper.size) < 1.26e9,
  );
  return larger.sort((a, b) => area(b.size) - area(a.size))[0] ?? own;
}

/** The margins a printer cannot reach on a paper: left, top, right, bottom. Null if unknown. */
export const marginsOf = (paper, landscape) =>
  (landscape ? paper.marginsLandscape : paper.margins) ?? null;

/** One page on one sheet. */
export function placePage(
  page,
  paper,
  {
    scaling = 'shrink',
    percent = 100,
    orientation = 'auto',
    insideMargins = false,
    bin = null,
  } = {},
) {
  const [width, height] = paper.size;
  // A page lies the way that suits it. A few papers are wide to begin with.
  const wide = page.width > page.height;
  const landscape = orientation === 'auto' ? wide !== width > height : orientation === 'landscape';
  const sheet = landscape ? [height, width] : [width, height];
  const margins = marginsOf(paper, landscape);
  const [left, top, right, bottom] = (insideMargins && margins) || [0, 0, 0, 0];
  const room = [sheet[0] - left - right, sheet[1] - top - bottom];
  const fit = Math.min(room[0] / page.width, room[1] / page.height);
  let scale = 1;
  if (scaling === 'custom') scale = percent / 100;
  else if (scaling === 'fit' || (scaling === 'shrink' && fit < 1))
    scale = insideMargins && margins ? fit : exact(fit);
  const size = [page.width * scale, page.height * scale];
  const place = [left + (room[0] - size[0]) / 2, top + (room[1] - size[1]) / 2, ...size].map(
    (value) => Math.round(value),
  );
  const outside = (by, slack) =>
    place[0] < by[0] - slack ||
    place[1] < by[1] - slack ||
    place[0] + place[2] > sheet[0] - by[2] + slack ||
    place[1] + place[3] > sheet[1] - by[3] + slack;
  return {
    index: page.index,
    paper: paper.id,
    paperName: paper.name,
    landscape,
    bin,
    sheet,
    place,
    scale,
    margins,
    // Part of the page falls off the paper, half a millimetre aside.
    cut: outside([0, 0, 0, 0], 60),
    // Part of it falls where the printer cannot print. It matters only if something is there.
    onMargins: Boolean(margins) && outside(margins, 5),
  };
}

/**
 * The whole job. `pages`: `[{ index, width, height }]`, as they are read. `printer`: what the
 * printing program says of it. Copies are left to the printer when it can make them.
 */
export function planPrint(pages, printer, options) {
  const { paper, bySize = false, copies = 1, collate = true, duplex = 1 } = options;
  const chosen = printer.papers.find((one) => one.id === paper) ?? printer.papers[0];
  const sheets = pages.map((page) =>
    placePage(page, (bySize && paperFor(printer.papers, page)) || chosen, options),
  );
  const sides = duplex > 1 ? 2 : 1;
  if (copies <= 1) return { sheets, print: sheets, copies: 1, collate: false };
  if (copies <= printer.copies && (!collate || printer.collate || sheets.length <= sides))
    return { sheets, print: sheets, copies, collate };
  // Each copy starts on a sheet of its own.
  const whole = (part) => (part.length % sides ? [...part, { ...part.at(-1), blank: true }] : part);
  const parts = [];
  if (collate) parts.push(whole(sheets));
  else for (let i = 0; i < sheets.length; i += sides) parts.push(whole(sheets.slice(i, i + sides)));
  return {
    sheets,
    print: parts.flatMap((part) => Array.from({ length: copies }, () => part).flat()),
    copies: 1,
    collate: false,
  };
}

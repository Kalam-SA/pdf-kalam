import { describe, expect, it } from 'vitest';
import { paperFor, placePage, planPrint, suggestedPaper } from '../src/core/print-layout.js';

const A3 = {
  id: 8,
  name: 'A3',
  size: [29700, 42000],
  margins: [420, 420, 420, 420],
  marginsLandscape: [420, 420, 420, 420],
};
const A4 = {
  id: 9,
  name: 'A4',
  size: [21000, 29700],
  margins: [400, 500, 400, 500],
  marginsLandscape: [500, 400, 500, 400],
};
const A4R = { id: 77, name: 'A4 transversal', size: [29700, 21000] };
const printer = { papers: [A4R, A4, A3], copies: 99, collate: true };
const page = (width, height, index = 0) => ({ index, width: width * 100, height: height * 100 });

describe('print layout', () => {
  it('prints a page on its own paper at its exact size', () => {
    const sheet = placePage(page(210, 297), A4);
    expect(sheet).toMatchObject({
      landscape: false,
      scale: 1,
      place: [0, 0, 21000, 29700],
      cut: false,
      onMargins: true,
    });
    // A PDF gives A4 in whole points, 0.1 mm off.
    expect(
      placePage({ index: 0, width: (595 * 2540) / 72, height: (842 * 2540) / 72 }, A4).scale,
    ).toBe(1);
  });

  it('reduces an A1 plan to exactly half on A3, and an A2 to 71 %', () => {
    const half = placePage(page(841, 594), A3);
    expect(half).toMatchObject({ scale: 0.5, landscape: true, sheet: [42000, 29700], cut: false });
    expect(placePage(page(594, 420), A3).scale).toBeCloseTo(0.707, 3);
  });

  it('keeps inside the margins of the printer when asked', () => {
    const sheet = placePage(page(841, 594), A3, { insideMargins: true });
    expect(sheet.scale).toBeLessThan(0.49);
    expect(sheet.onMargins).toBe(false);
  });

  it('says when a page at its real size falls off the paper', () => {
    const sheet = placePage(page(841, 594), A3, { scaling: 'actual' });
    expect(sheet).toMatchObject({ scale: 1, cut: true, place: [-21050, -14850, 84100, 59400] });
    expect(placePage(page(100, 100), A4, { scaling: 'actual' })).toMatchObject({
      cut: false,
      onMargins: false,
    });
    expect(placePage(page(210, 297), A4, { scaling: 'custom', percent: 50 }).place).toEqual([
      5250, 7425, 10500, 14850,
    ]);
  });

  it('enlarges only when asked to fit', () => {
    expect(placePage(page(148, 210), A4).scale).toBe(1);
    expect(placePage(page(148, 210), A4, { scaling: 'fit' }).scale).toBeCloseTo(1.414, 2);
  });

  it('turns papers that are wide to begin with the right way', () => {
    expect(placePage(page(297, 210), A4R)).toMatchObject({
      landscape: false,
      sheet: [29700, 21000],
    });
    expect(placePage(page(297, 210), A4, { orientation: 'portrait' }).landscape).toBe(false);
  });

  it('gives each page the paper of its size, and the rest the chosen one', () => {
    const pages = [page(210, 297, 0), page(420, 297, 1), page(841, 594, 2)];
    const papers = (options) =>
      planPrint(pages, printer, options).sheets.map((sheet) => sheet.paper);
    expect(papers({ paper: 8, bySize: true })).toEqual([9, 8, 8]);
    expect(papers({ paper: 9 })).toEqual([9, 9, 9]);
    expect(paperFor([A4R, A4], page(297, 210)).id).toBe(9);
    expect(paperFor([A3], page(210, 297))).toBe(null);
  });

  it('offers the paper that suits the page', () => {
    const papers = printer.papers;
    expect(suggestedPaper(papers, 9, page(420, 297)).id).toBe(8);
    expect(suggestedPaper(papers, 9, page(841, 594)).id).toBe(8);
    expect(suggestedPaper(papers, 9, page(148, 210)).id).toBe(9);
    expect(suggestedPaper(papers, 77, page(297, 210)).id).toBe(77);
  });

  it('makes the copies itself when the printer cannot', () => {
    const pages = [0, 1, 2].map((index) => page(210, 297, index));
    const order = (options, able = {}) => {
      const plan = planPrint(pages, { ...printer, ...able }, { paper: 9, copies: 2, ...options });
      return [plan.copies, plan.print.map((sheet) => (sheet.blank ? '-' : sheet.index)).join('')];
    };
    expect(order({})).toEqual([2, '012']);
    expect(order({ collate: true }, { collate: false })).toEqual([1, '012012']);
    expect(order({ collate: true, duplex: 2 }, { collate: false })).toEqual([1, '012-012-']);
    expect(order({ collate: false, duplex: 2 }, { copies: 1 })).toEqual([1, '01012-2-']);
    expect(order({ collate: false }, { copies: 1 })).toEqual([1, '001122']);
  });
});

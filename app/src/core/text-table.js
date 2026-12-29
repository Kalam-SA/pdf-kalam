/**
 * PDF Kalam: which cell of a table each text on a page is in.
 *
 * A PDF has no tables, only lines and loose texts. The cell of a text is the box that the nearest
 * lines around it close; a box counts as a cell when another one with text shares a side with it,
 * so that a frame around a page or a note is not taken for a table.
 */
import { walkOperators } from './export-layout.js';

const TOUCH = 4; // Points: how far apart the lines that meet at a corner may be drawn.
const MANY_RULES = 20000; // A drawing, where looking for tables is slow and finds none.

/** The corners of the page turned so that text written in the direction `turn` runs rightwards. */
const TURNS = [(x, y) => [x, y], (x, y) => [y, -x], (x, y) => [-x, -y], (x, y) => [-y, x]];
/** How many quarter turns a text's direction is from rightwards; null for any other angle. */
export function quarterTurn([a, b, c, d]) {
  const length = Math.hypot(a, b),
    height = Math.hypot(c, d);
  if (!length || !height || (a * d - b * c) / (length * height) < 0.9) return null;
  const turn = Math.round(Math.atan2(b, a) / (Math.PI / 2)),
    off = Math.abs(Math.atan2(b, a) - (turn * Math.PI) / 2);
  return off < 0.01 ? (turn + 4) % 4 : null;
}
/** Where a text starts, in the page turned its way. */
export const turned = ({ transform }, { turn }) => TURNS[turn](transform[4], transform[5]);

/** Lines along one axis as { at, from, to }, those drawn in pieces joined into one. */
function joined(rules) {
  const out = [];
  let same = [];
  const flush = () => {
    same.sort((a, b) => a.from - b.from);
    let last = null;
    for (const rule of same) {
      if (last && rule.from <= last.to + 1) last.to = Math.max(last.to, rule.to);
      else out.push((last = { ...rule }));
    }
    same = [];
  };
  for (const rule of [...rules].sort((a, b) => a.at - b.at)) {
    if (same.length && rule.at - same[0].at > 1) flush();
    same.push(rule);
  }
  flush();
  return out;
}

function turnedRules(rules, turn) {
  const across = [],
    down = [];
  for (const rule of rules) {
    const [a, b] = rule.horizontal
      ? [TURNS[turn](rule.x0, rule.y), TURNS[turn](rule.x1, rule.y)]
      : [TURNS[turn](rule.x, rule.y0), TURNS[turn](rule.x, rule.y1)];
    if (rule.horizontal === (turn % 2 === 0))
      across.push({
        at: a[1],
        from: Math.min(a[0], b[0]),
        to: Math.max(a[0], b[0]),
      });
    else
      down.push({
        at: a[0],
        from: Math.min(a[1], b[1]),
        to: Math.max(a[1], b[1]),
      });
  }
  return { across: joined(across), down: joined(down) };
}

/** The box that the nearest lines close around a point, or null. */
function boxAround({ across, down }, x, y) {
  let left, right, top, bottom;
  for (const rule of down) {
    if (rule.from > y || rule.to < y) continue;
    if (rule.at <= x) left = rule;
    else if (!right) right = rule;
  }
  if (!left || !right) return null;
  for (const rule of across) {
    if (rule.from > x || rule.to < x) continue;
    if (rule.at <= y) bottom = rule;
    else if (!top) top = rule;
  }
  if (!top || !bottom) return null;
  const spans = (rule, from, to) => rule.from <= from + TOUCH && rule.to >= to - TOUCH;
  return spans(left, bottom.at, top.at) &&
    spans(right, bottom.at, top.at) &&
    spans(top, left.at, right.at) &&
    spans(bottom, left.at, right.at)
    ? { x0: left.at, x1: right.at, y0: bottom.at, y1: top.at }
    : null;
}

const near = (a, b) => Math.abs(a - b) < 1;
const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 2;
const adjoins = (a, b) =>
  a.turn === b.turn &&
  (((near(a.x1, b.x0) || near(a.x0, b.x1)) && overlap(a.y0, a.y1, b.y0, b.y1)) ||
    ((near(a.y1, b.y0) || near(a.y0, b.y1)) && overlap(a.x0, a.x1, b.x0, b.x1)));

/**
 * Sets each run's `cell`: the box of its table cell, one object for all of a cell's texts, with
 * its sides in the page turned the way the text runs. Null outside tables.
 */
export function findCells(runs, list, visible) {
  for (const run of runs) run.cell = null;
  const { rules } = walkOperators(list, [1, 0, 0, 1, 0, 0], visible);
  if (rules.length < 4 || rules.length > MANY_RULES) return;
  const byTurn = [],
    cells = new Map();
  for (const run of runs) {
    const turn = quarterTurn(run.transform);
    if (turn === null) continue;
    byTurn[turn] ||= turnedRules(rules, turn);
    const size = Math.hypot(run.transform[2], run.transform[3]);
    const long = (run.advance / run.state.size) * Math.hypot(run.transform[0], run.transform[1]);
    const [x, y] = TURNS[turn](run.transform[4], run.transform[5]);
    // Inside its first letter, past the spaces the text may start with.
    const spaces = run.text.match(/^\s*/)[0].length * 0.28 * size;
    const box = boxAround(byTurn[turn], x + spaces + Math.min(long, size) * 0.2, y + size * 0.3);
    if (!box || box.x1 - box.x0 < size) continue;
    const key = [turn, ...Object.values(box).map((n) => n.toFixed(1))].join();
    if (!cells.has(key)) cells.set(key, { ...box, turn });
    run.cell = cells.get(key);
  }
  const all = [...new Set(runs.filter((run) => run.text.trim()).map((run) => run.cell))].filter(
    Boolean,
  );
  const lone = new Set(all.filter((a) => !all.some((b) => a !== b && adjoins(a, b))));
  for (const run of runs) if (!all.includes(run.cell) || lone.has(run.cell)) run.cell = null;
  // A space drawn by itself goes with the text it follows, even if it crosses into the next cell.
  runs.forEach((run, i) => {
    const previous = runs[i - 1];
    if (run.text.trim() || !run.text || !previous) return;
    const [a, b, c, d, x, y] = previous.transform;
    const along = previous.advance / previous.state.size;
    const gap = Math.hypot(run.transform[4] - x - a * along, run.transform[5] - y - b * along);
    if (gap < Math.hypot(c, d) * 0.3) run.cell = previous.cell;
  });
}

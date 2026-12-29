/**
 * Text recognition with PP-OCRv6 (PaddleOCR) on ONNX Runtime Web. One network marks where the
 * page has lines of text; another reads each line. This module does what goes around them:
 * turns the first one's map into boxes, cuts the lines out of the page, turns the second one's
 * output into words, and puts lines in reading order. It has no DOM, so it runs in the worker
 * (`src/ocr-worker.js`) and in Node.
 */

/** Longest side, in pixels, of the page the networks look at; both read larger ones worse. */
const PAGE_SIDE = 2000;
/** The networks take sides that are multiples of this. */
const STEP = 32;
const MARKED = 0.3,
  BOX_SCORE = 0.5,
  GROW = 1.6,
  MIN_SIDE = 3;
/** Height of a line for the reader, and the narrowest one it is given. */
const LINE_HEIGHT = 48,
  MIN_LINE_WIDTH = 320,
  MAX_LINE_WIDTH = 3200;
/** Lines read with less confidence than this are not text: spokes, leaves, stains. */
const MIN_CONFIDENCE = 0.6;

/**
 * The reader knows 50 languages. Only characters of Latin-script documents are let through, so
 * a blurred letter is never read as a Chinese one.
 */
const ALLOWED = /^[ -~¡-ſ–—‘-‟†-•…‰′″‹›⁰-₟€№™Ωαβγδεθλμπρσφω∆ΔΣΦΩ√∞∑≈≠≤≥←-↓]$/u;

/** `image` (RGBA) at `scale` (up to 1) of its size. */
function reduced({ data, width: w, height: h }, scale) {
  if (scale >= 1) return { data, width: w, height: h };
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale));
  const out = new Uint8ClampedArray(4 * width * height);
  const planes = averaged({ data, width: w, height: h }, width, height);
  for (let i = 0; i < width * height; i++)
    for (let c = 0; c < 3; c++) out[4 * i + c] = (planes[(2 - c) * width * height + i] + 1) * 127.5;
  return { data: out, width, height };
}

/**
 * `source` (RGBA) resized to `width` x `height` by averaging, as the RGB planes in -1..1 that
 * the detector takes.
 */
function averaged({ data, width: w, height: h }, width, height) {
  const out = new Float32Array(3 * width * height);
  const plane = width * height;
  const sx = w / width,
    sy = h / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy),
      y1 = Math.max(y0 + 1, Math.min(h, Math.round((y + 1) * sy)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx),
        x1 = Math.max(x0 + 1, Math.min(w, Math.round((x + 1) * sx)));
      let r = 0,
        g = 0,
        b = 0;
      for (let v = y0; v < y1; v++)
        for (let u = x0, i = (v * w + x0) * 4; u < x1; u++, i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
      const k = 1 / (127.5 * (y1 - y0) * (x1 - x0)),
        at = y * width + x;
      // The networks were trained on blue, green, red.
      out[at] = b * k - 1;
      out[at + plane] = g * k - 1;
      out[at + 2 * plane] = r * k - 1;
    }
  }
  return out;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function convexHull(points) {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const half = (list) => {
    const chain = [];
    for (const p of list) {
      while (chain.length > 1 && cross(chain.at(-2), chain.at(-1), p) <= 0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/** The smallest rectangle, at any angle, around `points`: center, unit axis, and sides. */
export function smallestRectangle(points) {
  const hull = convexHull(points);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = length ? (b[0] - a[0]) / length : 1,
      uy = length ? (b[1] - a[1]) / length : 0;
    let u0 = Infinity,
      u1 = -Infinity,
      v0 = Infinity,
      v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * ux + y * uy,
        v = y * ux - x * uy;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, ux, uy, u0, u1, v0, v1 };
  }
  let { ux, uy, u0, u1, v0, v1 } = best;
  const u = (u0 + u1) / 2,
    v = (v0 + v1) / 2;
  const cx = u * ux - v * uy,
    cy = u * uy + v * ux;
  let width = u1 - u0,
    height = v1 - v0;
  // The axis is the one closer to horizontal, pointing right.
  if (Math.abs(uy) > Math.abs(ux)) {
    [ux, uy] = [-uy, ux];
    [width, height] = [height, width];
  }
  if (ux < 0) [ux, uy] = [-ux, -uy];
  return { cx, cy, ux, uy, width, height };
}

/** The detector's map (`width` x `height`, 0..1) as rectangles around lines of text. */
export function textBoxes(map, width, height) {
  const mask = new Uint8Array(width * height);
  // A mark also covers the pixel to its right and below, which joins letters set apart.
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++)
      if (map[i] > MARKED) {
        mask[i] = 1;
        if (x + 1 < width) mask[i + 1] = 1;
        if (y + 1 < height) {
          mask[i + width] = 1;
          if (x + 1 < width) mask[i + width + 1] = 1;
        }
      }
  const boxes = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    // Leftmost and rightmost pixel of each row: enough for the hull.
    const rows = new Map();
    stack.push(start);
    mask[start] = 2;
    while (stack.length) {
      const at = stack.pop();
      const x = at % width,
        y = (at - x) / width;
      const row = rows.get(y);
      if (!row) rows.set(y, [x, x]);
      else if (x < row[0]) row[0] = x;
      else if (x > row[1]) row[1] = x;
      for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++)
          if (mask[v * width + u] === 1) {
            mask[v * width + u] = 2;
            stack.push(v * width + u);
          }
    }
    const points = [];
    for (const [y, [a, b]] of rows) points.push([a, y], [b, y]);
    const box = smallestRectangle(points);
    if (Math.min(box.width, box.height) < MIN_SIDE) continue;
    if (meanInside(map, width, height, box) < BOX_SCORE) continue;
    // The detector marks the middle of the letters: grow the box to all of them.
    const grow = (GROW * box.width * box.height) / (box.width + box.height);
    box.width += grow;
    box.height += grow;
    boxes.push(box);
  }
  return boxes;
}

function meanInside(map, width, height, { cx, cy, ux, uy, width: w, height: h }) {
  const rx = (Math.abs(ux) * w + Math.abs(uy) * h) / 2,
    ry = (Math.abs(uy) * w + Math.abs(ux) * h) / 2;
  let sum = 0,
    count = 0;
  for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(height - 1, cy + ry); y++)
    for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(width - 1, cx + rx); x++) {
      const dx = x - cx,
        dy = y - cy;
      if (Math.abs(dx * ux + dy * uy) > w / 2 + 0.5 || Math.abs(dy * ux - dx * uy) > h / 2 + 0.5)
        continue;
      sum += map[y * width + x];
      count++;
    }
  return count ? sum / count : 0;
}

/**
 * The line in `box` cut out of the image, upright, `LINE_HEIGHT` pixels high: RGB planes in
 * -1..1, with gray after the end of a short line. `scale` is image pixels per pixel of the cut.
 */
function lineInput(image, box) {
  // Text that runs up the page is turned to read from left to right.
  const turned = box.height >= 1.5 * box.width;
  const along = turned ? [box.uy, -box.ux] : [box.ux, box.uy];
  const length = turned ? box.height : box.width,
    thick = turned ? box.width : box.height;
  const used = Math.max(1, Math.min(MAX_LINE_WIDTH, Math.ceil((LINE_HEIGHT * length) / thick)));
  const width = Math.max(MIN_LINE_WIDTH, used);
  const plane = width * LINE_HEIGHT;
  const input = new Float32Array(3 * plane);
  const su = length / used,
    sv = thick / LINE_HEIGHT;
  const down = [-along[1], along[0]];
  const { data, width: w, height: h } = image;
  // Average several samples when the page has more detail than the line keeps.
  const n = Math.min(4, Math.max(1, Math.round(Math.max(su, sv))));
  for (let y = 0; y < LINE_HEIGHT; y++)
    for (let x = 0; x < used; x++) {
      let r = 0,
        g = 0,
        b = 0;
      for (let k = 0; k < n * n; k++) {
        const u = (x + ((k % n) + 0.5) / n) * su - length / 2,
          v = (y + (Math.floor(k / n) + 0.5) / n) * sv - thick / 2;
        const px = Math.min(w - 1, Math.max(0, box.cx + u * along[0] + v * down[0] - 0.5)),
          py = Math.min(h - 1, Math.max(0, box.cy + u * along[1] + v * down[1] - 0.5));
        const x0 = Math.floor(px),
          y0 = Math.floor(py),
          fx = px - x0,
          fy = py - y0;
        const a = (y0 * w + x0) * 4,
          right = x0 + 1 < w ? 4 : 0,
          below = y0 + 1 < h ? w * 4 : 0;
        const ka = (1 - fx) * (1 - fy),
          kb = fx * (1 - fy),
          kc = (1 - fx) * fy,
          kd = fx * fy;
        const mix = (c) =>
          data[a + c] * ka +
          data[a + right + c] * kb +
          data[a + below + c] * kc +
          data[a + below + right + c] * kd;
        r += mix(0);
        g += mix(1);
        b += mix(2);
      }
      const k = 1 / (127.5 * n * n),
        at = y * width + x;
      input[at] = b * k - 1;
      input[at + plane] = g * k - 1;
      input[at + 2 * plane] = r * k - 1;
    }
  const toImage = (x, y) => {
    const u = x * su - length / 2,
      v = y * sv - thick / 2;
    return [box.cx + u * along[0] + v * down[0], box.cy + u * along[1] + v * down[1]];
  };
  return { input, width, used, toImage, turned };
}

/** What the reader says of a line: its characters, each with the column where it is. */
export function decode(scores, steps, classes, characters, allowed) {
  const read = [];
  let previous = 0;
  for (let t = 0; t < steps; t++) {
    const row = t * classes;
    let best = 0;
    for (const c of allowed) if (scores[row + c] > scores[row + best]) best = c;
    // Class 0 is "no character here"; one that repeats is still the same character.
    if (best !== previous && best)
      read.push({
        text: characters[best],
        score: scores[row + best],
        first: t,
        last: t,
      });
    else if (best) read.at(-1).last = t;
    previous = best;
  }
  return read;
}

/** Slips between characters that look the same: "SGSl" is "SGSI", and "N°" is "Nº". */
const corrected = (word) =>
  (/^[^a-km-z]*$/.test(word) && /\p{Lu}{2}/u.test(word) ? word.replaceAll('l', 'I') : word).replace(
    /^([Nn])°/,
    '$1º',
  );

/** Characters grouped into words, with the columns each may take up, in steps. */
function wordsOf(read, steps) {
  const words = [];
  let word = null;
  for (const [i, item] of read.entries()) {
    if (item.text.trim()) {
      if (!word) words.push((word = { text: '', scores: [], from: 0, to: steps }));
      if (!word.text) {
        const before = read[i - 1];
        word.from = before ? (before.first + before.last + 1) / 2 : 0;
      }
      word.text += item.text;
      word.scores.push(item.score);
    } else if (word) {
      word.to = (item.first + item.last + 1) / 2;
      word = null;
    }
  }
  return words;
}

/**
 * Where a cut line has ink: `has(x, y)`, and the rows from `top` to `bottom` that the letters
 * between two columns take up. Null when there is no telling ink from paper.
 */
function inkOf({ input, width, used }) {
  const plane = width * LINE_HEIGHT;
  const value = (at) => (input[at] + input[at + plane] + input[at + 2 * plane]) / 3;
  const all = new Float32Array(used * LINE_HEIGHT);
  for (let y = 0; y < LINE_HEIGHT; y++)
    for (let x = 0; x < used; x++) all[y * used + x] = value(y * width + x);
  // Paper is what most of the box is; ink, what is far enough from it.
  const sorted = all.slice().sort();
  const at = (part) => sorted[Math.floor((sorted.length - 1) * part)];
  const paper = at(0.5);
  const far = Math.max(at(0.98) - paper, paper - at(0.02)) * 0.4;
  if (far < 0.04) return null;
  const has = (x, y) => Math.abs(all[y * used + x] - paper) > far;
  /** Rows with ink from the middle out, across the gap under an accent, not to a table's border. */
  const rows = (x0, x1) => {
    const count = new Array(LINE_HEIGHT).fill(0);
    for (let y = 0; y < LINE_HEIGHT; y++) for (let x = x0; x < x1; x++) count[y] += has(x, y);
    const reach = (step) => {
      let edge = LINE_HEIGHT >> 1;
      for (let y = edge, gap = 0; y >= 0 && y < LINE_HEIGHT && gap <= 4; y += step)
        if (count[y] && (count[y] < (x1 - x0) * 0.9 || x1 - x0 < LINE_HEIGHT)) {
          edge = y;
          gap = 0;
        } else gap++;
      return edge;
    };
    return [reach(-1), reach(1) + 1];
  };
  const [top, bottom] = rows(0, used);
  const column = new Uint8Array(used);
  for (let x = 0; x < used; x++)
    for (let y = top; y < bottom && !column[x]; y++) column[x] = has(x, y);
  return { rows, column };
}

/** The middle of the widest gap between letters near column `x`, where two words meet. */
function gapNear(column, x) {
  const reach = LINE_HEIGHT * 0.5;
  let best = 0,
    middle = x;
  const last = Math.min(column.length - 1, Math.ceil(x + reach));
  for (let i = Math.max(0, Math.floor(x - reach)), start = i; i <= last + 1; i++)
    if (i > last || column[i]) {
      if (i - start > best) [best, middle] = [i - start, (i + start) / 2];
      start = i + 1;
    }
  return middle;
}

/** The part of columns `from`..`to` that has ink, in pixels of the cut line. */
function inkBounds(ink, from, to) {
  let left = Math.max(0, Math.floor(from)),
    right = Math.min(ink.column.length, Math.ceil(to));
  while (left < right && !ink.column[left]) left++;
  while (right > left && !ink.column[right - 1]) right--;
  if (right <= left) return null;
  const [top, bottom] = ink.rows(left, right);
  return bottom - top > 1 ? { left, right, top, bottom } : null;
}

const median = (values) => values.toSorted((a, b) => a - b)[values.length >> 1];

/**
 * Pieces of text (`{ x0, y0, x1, y1, cx, cy }`) as rows in reading order. Pieces side by side
 * are one row, as in a table; columns of running text are read one after the other. `slope` is
 * the tilt of the page.
 */
export function readingOrder(pieces, slope = 0) {
  if (!pieces.length) return [];
  const high = median(pieces.map((piece) => piece.height));
  const level = (piece) => piece.cy - slope * piece.cx;
  const rows = [];
  for (const piece of pieces.toSorted((a, b) => level(a) - level(b))) {
    const row = rows.at(-1);
    const near = row && Math.min(piece.height, row.height, 1.5 * high) * 0.5;
    const free = row?.pieces.every(
      (other) => piece.x0 >= other.x1 - high || piece.x1 <= other.x0 + high,
    );
    if (row && free && level(piece) - row.level < near) {
      row.pieces.push(piece);
      row.level = row.pieces.reduce((sum, one) => sum + level(one), 0) / row.pieces.length;
    } else rows.push({ pieces: [piece], level: level(piece), height: piece.height });
  }
  for (const row of rows) row.pieces.sort((a, b) => a.x0 - b.x0);
  const out = [];
  for (let i = 0; i < rows.length;) {
    const columns = columnsFrom(rows, i, high);
    if (columns) {
      for (const side of columns.sides) out.push(...readingOrder(side, slope));
      i = columns.end;
    } else out.push(rows[i++].pieces);
  }
  return out;
}

/** Two columns of running text from row `start` on, or null: an empty strip with wide text at both sides. */
function columnsFrom(rows, start, high) {
  const first = rows[start].pieces;
  let best = null;
  for (let k = 1; k < first.length; k++) {
    let left = first[k - 1].x1,
      right = first[k].x0,
      end = start + 1;
    for (; end < rows.length; end++) {
      let a = left,
        b = right;
      for (const piece of rows[end].pieces)
        if ((piece.x0 + piece.x1) / 2 < (left + right) / 2) a = Math.max(a, piece.x1);
        else b = Math.min(b, piece.x0);
      if (b - a < high * 0.5) break;
      [left, right] = [a, b];
    }
    if (end - start < 4 || (best && end <= best.end)) continue;
    const middle = (left + right) / 2;
    const all = rows.slice(start, end).flatMap((row) => row.pieces);
    const sides = [all.filter((p) => p.x1 <= middle), all.filter((p) => p.x0 >= middle)];
    const running = (side) =>
      side.length >= 4 && median(side.map((piece) => (piece.x1 - piece.x0) / piece.height)) > 8;
    if (sides.every(running)) best = { end, sides };
  }
  return best;
}

/**
 * A recognizer on two loaded sessions. `Tensor` is ONNX Runtime's; `characters` is the text of
 * the reader's list. `recognize(image, onProgress)` takes RGBA pixels and resolves to
 * `{ words, lines, text, width, height, confidence }`, boxes in image pixels.
 */
export function createRecognizer({ Tensor, detection, recognition, characters }) {
  // The list goes between "nothing here" and the space.
  const list = ['', ...characters.split('\n'), ' '];
  const allowed = list.flatMap((character, i) => (i && ALLOWED.test(character) ? [i] : []));
  const run = async (session, dims, input) => {
    const tensor = new Tensor('float32', input, dims);
    const result = await session.run({ [session.inputNames[0]]: tensor });
    return result[session.outputNames[0]];
  };

  async function recognize(page, onProgress = () => {}) {
    const scale = Math.min(1, PAGE_SIDE / Math.max(page.width, page.height));
    const image = reduced(page, scale);
    const { width, height } = image;
    const side = (n) => Math.max(STEP, Math.round(n / STEP) * STEP);
    const w = side(width),
      h = side(height);
    const map = await run(detection, [1, 3, h, w], averaged(image, w, h));
    const kx = width / w,
      ky = height / h;
    const boxes = textBoxes(map.data, w, h).map((box) => ({
      ...box,
      cx: (box.cx + 0.5) * kx,
      cy: (box.cy + 0.5) * ky,
      width: box.width * kx,
      height: box.height * ky,
    }));
    onProgress(0.25);
    const pieces = [];
    for (const [i, box] of boxes.entries()) {
      const line = lineInput(image, box);
      const scores = await run(recognition, [1, 3, LINE_HEIGHT, line.width], line.input);
      const [, steps, classes] = scores.dims;
      const read = decode(scores.data, steps, classes, list, allowed);
      onProgress(0.25 + (0.75 * (i + 1)) / boxes.length);
      const sure = read.reduce((sum, item) => sum + item.score, 0) / read.length;
      if (!(sure >= MIN_CONFIDENCE)) continue;
      const step = line.width / steps;
      const marks = inkOf(line);
      const edge = (at) =>
        at <= 0
          ? 0
          : at >= steps
            ? line.used
            : marks
              ? gapNear(marks.column, at * step)
              : at * step;
      const words = wordsOf(read, steps).map((word) => {
        const from = Math.min(line.used - 1, edge(word.from)),
          to = Math.min(line.used, edge(word.to));
        const ink = (marks && inkBounds(marks, from, to)) ?? {
          left: from,
          right: Math.max(from + 1, to),
          top: LINE_HEIGHT * 0.2,
          bottom: LINE_HEIGHT * 0.8,
        };
        const corners = [
          line.toImage(ink.left, ink.top),
          line.toImage(ink.right, ink.top),
          line.toImage(ink.right, ink.bottom),
          line.toImage(ink.left, ink.bottom),
        ];
        const middle = line.toImage((ink.left + ink.right) / 2, (ink.top + ink.bottom) / 2);
        const xs = corners.map((p) => p[0]),
          ys = corners.map((p) => p[1]);
        // On a tilted page the box keeps the height of the letters, not of their slant.
        const half = line.turned ? null : ((ink.bottom - ink.top) * box.height) / LINE_HEIGHT / 2;
        return {
          text: corrected(word.text),
          bbox: {
            x0: Math.min(...xs) / scale,
            y0: (half ? middle[1] - half : Math.min(...ys)) / scale,
            x1: Math.max(...xs) / scale,
            y1: (half ? middle[1] + half : Math.max(...ys)) / scale,
          },
          confidence: (100 * word.scores.reduce((a, b) => a + b, 0)) / word.scores.length,
          baseline: null,
        };
      });
      if (!words.length) continue;
      pieces.push({
        words,
        cx: box.cx / scale,
        cy: box.cy / scale,
        x0: Math.min(...words.map((word) => word.bbox.x0)),
        x1: Math.max(...words.map((word) => word.bbox.x1)),
        height: (line.turned ? box.width : box.height) / scale,
        slope: box.width > 8 * box.height ? box.uy / box.ux : null,
        turned: line.turned,
      });
    }
    // A photo: a few loose signs seen in its shapes, and not surely.
    const seen = pieces.flatMap((piece) => piece.words);
    const letters = seen.reduce((sum, word) => sum + word.text.length, 0);
    if (letters < 25 && seen.reduce((sum, word) => sum + word.confidence, 0) < 85 * seen.length)
      pieces.length = 0;
    const slopes = pieces.flatMap((piece) => (piece.slope === null ? [] : [piece.slope]));
    const rows = [
      ...readingOrder(
        pieces.filter((piece) => !piece.turned),
        slopes.length ? median(slopes) : 0,
      ),
      ...pieces.filter((piece) => piece.turned).map((piece) => [piece]),
    ];
    const lines = rows.map((row) => {
      const words = row.flatMap((piece) => piece.words);
      return {
        text: words.map((word) => word.text).join(' '),
        bbox: {
          x0: Math.min(...words.map((word) => word.bbox.x0)),
          y0: Math.min(...words.map((word) => word.bbox.y0)),
          x1: Math.max(...words.map((word) => word.bbox.x1)),
          y1: Math.max(...words.map((word) => word.bbox.y1)),
        },
        baseline: null,
        confidence: words.reduce((sum, word) => sum + word.confidence, 0) / words.length,
        words,
      };
    });
    const words = lines.flatMap((line) => line.words);
    onProgress(1);
    return {
      words,
      lines,
      text: lines.map((line) => line.text).join('\n'),
      width: page.width,
      height: page.height,
      confidence: words.length
        ? words.reduce((sum, word) => sum + word.confidence, 0) / words.length
        : 0,
    };
  }
  return { recognize };
}

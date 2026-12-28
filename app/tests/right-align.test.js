import { describe, expect, it } from 'vitest';
import { isRightAligned } from '../src/core/right-align.js';

/** A run of the given width at (x, y), in points, 10 pt high. */
const run = (text, x, y, width, turned = false) => ({
  text,
  advance: width,
  state: { size: 10 },
  transform: turned ? [0, 10, -10, 0, -y, x] : [10, 0, 0, 10, x, y],
});

describe('isRightAligned', () => {
  for (const turned of [false, true])
    it(`tells right-aligned amounts from left-aligned codes${turned ? ' on turned text' : ''}`, () => {
      const at = (text, x, y, width) => run(text, x, y, width, turned);
      const code = at('01.01', 50, 700, 25);
      const amount = at('1.047,09', 460, 700, 40);
      const runs = [
        at('CÓDIGO', 50, 720, 40),
        at('IMPORTE', 455, 720, 45),
        code,
        amount,
        at('01.01.02', 50, 690, 38),
        at('98,00', 475, 690, 25),
      ];
      expect(isRightAligned(amount, runs)).toBe(true);
      expect(isRightAligned(code, runs)).toBe(false);
    });
  it('leaves a lone number and ordinary words where they start', () => {
    const lone = run('12,50 €', 100, 500, 40);
    const word = run('Total', 460, 500, 40);
    const runs = [lone, word, run('x', 490, 480, 10)];
    expect(isRightAligned(lone, runs)).toBe(false);
    expect(isRightAligned(word, runs)).toBe(false);
  });
});

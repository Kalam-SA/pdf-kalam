// Writes the loading screen's texts (electron/splash/text-<language>.svg) as outlines in
// Century Gothic, the company's typeface. It is a commercial font: its files stay out of the
// repository and of the program, which only carry these drawings.
//   node scripts/splash-text.mjs <folder with GOTHIC.TTF and GOTHICB.TTF>
// Then run scripts/splash.mjs, which draws build/splash.bmp from the same page.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fontkit = createRequire(path.join(root, 'app/package.json'))('@pdf-lib/fontkit');
const folder = process.argv[2];
if (!folder) throw new Error('Name the folder with GOTHIC.TTF and GOTHICB.TTF.');
const font = (file) => (fontkit.default || fontkit).create(fs.readFileSync(path.join(folder, file)));
const regular = font('GOTHIC.TTF');
const bold = font('GOTHICB.TTF');

const WIDTH = 300;
const HEIGHT = 108;
const TEXTS = {
  es: ['Abriendo…', 'Basado en PDF Editor, de Puter Technologies Inc.', 'Software libre con licencia AGPL-3.0'],
  'pt-PT': ['A abrir…', 'Baseado no PDF Editor, da Puter Technologies Inc.', 'Software livre com licença AGPL-3.0'],
  en: ['Opening…', 'Based on PDF Editor, by Puter Technologies Inc.', 'Free software under the AGPL-3.0 license'],
};
/** One centred line, its baseline at `y`. */
const line = (face, text, size, y, color) => {
  const { glyphs, positions } = face.layout(text);
  const scale = size / face.unitsPerEm;
  const width = positions.reduce((sum, p) => sum + p.xAdvance, 0) * scale;
  if (width > WIDTH) throw new Error(`"${text}" does not fit.`);
  let x = 0;
  const paths = glyphs.map((glyph, i) => {
    const d = glyph.path.toSVG();
    const at = x + positions[i].xOffset;
    x += positions[i].xAdvance;
    return d && `<path transform="translate(${at} 0)" d="${d}"/>`;
  });
  const left = ((WIDTH - width) / 2).toFixed(2);
  return `<g fill="${color}" transform="translate(${left} ${y}) scale(${scale.toFixed(6)} ${(-scale).toFixed(6)})">${paths.join('')}</g>`;
};
for (const [language, [loading, based, license]] of Object.entries(TEXTS)) {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">`,
    line(bold, 'PDF Kalam', 23, 23, '#fff'),
    line(regular, loading, 13.5, 46, '#d9dadb'),
    line(regular, based, 12, 84, '#d9dadb'),
    line(regular, license, 12, 102, '#d9dadb'),
    '</svg>\n',
  ].join('\n');
  fs.writeFileSync(path.join(root, `electron/splash/text-${language}.svg`), svg);
}

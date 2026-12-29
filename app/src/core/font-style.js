export const textVariant = (bold, italic) =>
  bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular';
/** The style of a run's font, from both its descriptor and conventional face names. */
export const fallbackStyle = ({ fontName = '', fontWeight = '', fontStyle = '' }) =>
  textVariant(
    /bold|[6-9]00/.test(String(fontWeight)) || /bold|black|heavy|semibold/i.test(fontName),
    fontStyle === 'italic' || /italic|oblique/i.test(fontName),
  );

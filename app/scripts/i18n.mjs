/**
 * PDF Kalam: finds the texts of the interface in the source, and wraps them for translation as
 * the app is built, so the source stays close to the original English one.
 *
 * A plain text 'Save as…' becomes __t('Save as…'); `Page ${n} of ${total}` becomes
 * __t('Page {0} of {1}', n, total). Only texts the catalogue (src/i18n/es.json) has are wrapped.
 */
import { parseSync } from 'rolldown/utils';

/** Calls whose texts are names for the program, not for the reader. */
const TECHNICAL_CALLS =
  /^(?:PDFName\.of|PDFOperator\.of|PDFString\.of|name|N|querySelector(?:All)?|closest|matches|getElementById|createElement(?:NS)?|(?:add|remove)EventListener|getContext|setProperty|getPropertyValue|removeAttribute|hasAttribute|getAttribute|toggleAttribute|includes|startsWith|endsWith|indexOf|split|has|get|lookup|lookupMaybe|delete|Set|Map|RegExp|import|icon|appIcon|getItem|setItem|matchMedia|dispatchEvent|KeyboardEvent|Event|CustomEvent|add|toggle|contains|getName|importKey|digest|removeMarksDialog)$/;
/** Properties that hold identifiers, not words. */
const TECHNICAL_KEYS =
  /^(?:class|className|type|id|icon|glyph|href|src|role|for|rel|target|key|code|kind|tag|op|variant|align|accept|autocomplete|inputmode|dir|lang|permission|keywords|shortcut|font|fontFamily|style|cursor|mime|extension|format|filter|Subtype|subtype|subject|model|stateModel|state|S|Type|data-.*|aria-(?:controls|labelledby|describedby|live|haspopup|current|hidden|expanded))$/;
const COMPARISONS = new Set(['===', '!==', '==', '!=', 'in', 'instanceof', '<', '>']);

const calleeName = (node) => {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'ImportExpression') return 'import';
  if (node.type === 'MemberExpression' && !node.computed)
    return node.object.type === 'Identifier' && node.property.name === 'of'
      ? `${node.object.name}.of`
      : node.property.name;
  return '';
};
const isText = (text) => {
  const words = text.replace(/\{\d+\}/g, '');
  if (!/[a-z]{2}/i.test(words) || !/[a-z]/.test(words)) return false;
  // CSS, paths, PDF syntax, and identifiers.
  if (/^[a-z][\w-]*$/.test(text) || /^[.#[/<&]/.test(text) || /[{};]\s*$|::|=>|\/>|<\//.test(words))
    return false;
  if (/^(?:https?|app|blob|data|image|application|text|font):?\//.test(text)) return false;
  return /\s/.test(text.trim()) || /^[A-Z¿¡]/.test(text);
};

/** Every text in the source that a reader could see: { start, end, key, args: [[start, end]] }. */
export function interfaceTexts(code, file) {
  const { program, errors } = parseSync(file, code);
  if (errors?.length) throw new Error(`${file}: ${errors[0].message}`);
  const found = [];
  const visit = (node, parent, field, trail) => {
    if (!node || typeof node.type !== 'string') return;
    if (/^(?:Import|ExportAll)/.test(node.type) && node.type !== 'ImportExpression') return;
    if (node.type === 'Literal' || node.type === 'TemplateLiteral') {
      if (node.type === 'Literal' && typeof node.value !== 'string') return;
      const key =
        node.type === 'Literal'
          ? node.value
          : node.quasis.map((q, i) => q.value.cooked + (q.tail ? '' : `{${i}}`)).join('');
      // A word chosen inside a sentence: `${n} ${n === 1 ? 'page' : 'pages'}`.
      const word = /^[a-z]{2,}$/.test(key) && insideSentence(node, trail);
      if ((isText(key) || word) && !technical(node, parent, field, trail))
        found.push({
          start: node.start,
          end: node.end,
          key,
          args: node.type === 'Literal' ? [] : node.expressions.map((e) => [e.start, e.end]),
        });
    }
    const next = [node, ...trail].slice(0, 6);
    for (const [name, child] of Object.entries(node)) {
      if (name === 'parent' || !child || typeof child !== 'object') continue;
      if (Array.isArray(child)) child.forEach((one) => visit(one, node, name, next));
      else visit(child, node, name, next);
    }
  };
  const insideSentence = (node, trail) => {
    let child = node;
    for (const up of trail) {
      if (up.type === 'TemplateLiteral') return isText(up.quasis.map((q) => q.value.cooked).join('x '));
      if (!['ConditionalExpression', 'LogicalExpression', 'ParenthesizedExpression'].includes(up.type) || up.test === child)
        return false;
      child = up;
    }
    return false;
  };
  const technical = (node, parent, field, trail) => {
    if (parent.type === 'TaggedTemplateExpression' || parent.type === 'ExpressionStatement') return true;
    if (parent.type === 'Property' && field === 'key') return true;
    if (parent.type === 'MemberExpression' || parent.type === 'SwitchCase') return true;
    if (parent.type === 'BinaryExpression' && COMPARISONS.has(parent.operator)) return true;
    // Up through ?:, ||, + and arrays to what takes the text.
    let child = node;
    for (const up of trail) {
      if (['ConditionalExpression', 'LogicalExpression', 'BinaryExpression', 'ArrayExpression', 'SpreadElement', 'ParenthesizedExpression'].includes(up.type)) {
        // [id, label, icon]: the third is the icon's name.
        if (up.type === 'ArrayExpression' && up.elements[2] === child && /^[A-Z]\w*$/.test(child.value))
          return true;
        if (up.type === 'BinaryExpression' && COMPARISONS.has(up.operator)) return true;
        child = up;
        continue;
      }
      // ['Delete', 'Backspace'].includes(key)
      if (up.type === 'MemberExpression') return /^(?:includes|indexOf)$/.test(up.property.name);
      if (up.type === 'Property' && up.value === child)
        return TECHNICAL_KEYS.test(up.key.name ?? String(up.key.value));
      if (up.type === 'CallExpression' || up.type === 'NewExpression' || up.type === 'ImportExpression') {
        const name = calleeName(up.callee ?? up);
        if (TECHNICAL_CALLS.test(name)) return true;
        const index = up.arguments?.indexOf(child) ?? -1;
        if (name === 'el' && index === 0) return true;
        if ((name === 'button' || name === 'iconButton') && (index === 1 || index === 3)) return true;
        if (name === 'setAttribute' && index === 0) return true;
        if (name === 'panel' && index === 2) return true;
      }
      return false;
    }
    return false;
  };
  visit(program, { type: 'Program' }, '', []);
  return found;
}

/** The program's name, and words the PDF code uses both as labels and as names in the file. */
const KEPT_TEXT = /^(?:PDF Editor|PDF Kalam)$/;
const CORE_LABELS = {
  'comments.js': /./,
  'compare.js': /./,
  'compress.js': /^Balanced$/,
  'redact.js': /^Dates$/,
  'accessibility.js': /^(?:Title|Forms|Tables|Rows|Lists|Headings|Headers|Regularity|items?)$/,
};
/** In src/core a single capitalized word is a PDF name ("Highlight", "Line") unless listed. */
const pdfName = (file, key) => {
  const core = /\/src\/core\/([\w-]+\.js)$/.exec(file);
  // The icons beside the kinds of change.
  if (/\/compare-view\.js$/.test(file) && /^(?:Image|Files|Info)$/.test(key)) return true;
  return !!core && /^[A-Z]\w*$/.test(key) && !CORE_LABELS[core[1]]?.test(key);
};
export const translatable = (id) => /\/src\/.*\.js$/.test(id) && !/\/src\/(?:i18n|lib\/puter)/.test(id);

/** The texts of `file` (an absolute path with slashes) that `catalogue` translates. */
export const translatedTexts = (code, file, catalogue) =>
  interfaceTexts(code, file).filter(
    ({ key }) => Object.hasOwn(catalogue, key) && !KEPT_TEXT.test(key) && !pdfName(file, key),
  );

export function translateSource(code, file, catalogue) {
  const texts = translatedTexts(code, file, catalogue).sort((a, b) => a.start - b.start);
  if (!texts.length) return null;
  // A text can sit inside another one's ${…}, so each argument is rewritten in turn.
  const rewrite = (from, to) => {
    let out = '';
    let at = from;
    for (const { start, end, key, args } of texts) {
      if (start < at || end > to) continue;
      const values = args.map(([a, b]) => `, (${rewrite(a, b)})`).join('');
      out += `${code.slice(at, start)}__t(${JSON.stringify(key)}${values})`;
      at = end;
    }
    return out + code.slice(at, to);
  };
  return `import { t as __t } from '/src/i18n/index.js';${rewrite(0, code.length)}`;
}

/** The Vite plugin. */
export function translateInterface(catalogue) {
  return {
    name: 'translate-interface',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0].replace(/\\/g, '/');
      if (!translatable(file)) return undefined;
      const translated = translateSource(code, file, catalogue);
      return translated === null ? undefined : { code: translated, map: null };
    },
  };
}

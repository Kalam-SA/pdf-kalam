/**
 * PDF Kalam: the language of the interface. The source keeps the original English texts; the
 * build wraps those that es.json translates in t() (scripts/i18n.mjs).
 */
import es from './es.json' with { type: 'json' };
import esWords from './es-words.json' with { type: 'json' };
import pt from './pt-PT.json' with { type: 'json' };
import ptWords from './pt-PT-words.json' with { type: 'json' };

/** Each catalogue, and its single words, which may be put inside a sentence. */
const CATALOGUES = { es: [es, esWords], 'pt-PT': [pt, ptWords] };

/** The desktop program says which language was chosen. Elsewhere (the tests) it is English. */
const wanted = globalThis.desktop?.language;
export const language = Object.hasOwn(CATALOGUES, wanted) ? wanted : 'en';
const [texts, words] = CATALOGUES[language] ?? [{}, {}];

/** `key` in the reader's language, with {0}, {1}… replaced by the arguments. */
export function t(key, ...args) {
  const text = texts[key] ?? words[key] ?? key;
  if (!args.length) return text;
  // Some sentences are given a bare word, such as the kind of object: that is translated too.
  const value = (arg) => (Object.hasOwn(words, arg) ? words[arg] : arg);
  return text.replace(/\{(\d+)\}/g, (_, i) => value(args[i]));
}

/** A number and its noun: "1 page", "3 pages". */
export function counted(n, one, many = `${one}s`) {
  return `${n} ${t(n === 1 ? one : many)}`;
}

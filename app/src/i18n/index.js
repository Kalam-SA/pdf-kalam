/**
 * PDF Kalam: the language of the interface. The source keeps the original English texts; the
 * build wraps those that es.json translates in t() (scripts/i18n.mjs).
 */
import es from './es.json' with { type: 'json' };
import words from './es-words.json' with { type: 'json' };

/** The desktop program says which language was chosen. Elsewhere (the tests) it is English. */
export const language = globalThis.desktop?.language === 'es' ? 'es' : 'en';
const spanish = language === 'es';

/** `key` in the reader's language, with {0}, {1}… replaced by the arguments. */
export function t(key, ...args) {
  const text = spanish ? (es[key] ?? words[key] ?? key) : key;
  if (!args.length) return text;
  // Some sentences are given a bare word, such as the kind of object: that is translated too.
  const value = (arg) => (spanish && Object.hasOwn(words, arg) ? words[arg] : arg);
  return text.replace(/\{(\d+)\}/g, (_, i) => value(args[i]));
}

/** A number and its noun: "1 page", "3 pages". */
export function counted(n, one, many = `${one}s`) {
  return `${n} ${t(n === 1 ? one : many)}`;
}

const query = new URLSearchParams(location.search);
// scripts/splash.mjs draws the picture of the .exe without the rounded corners: Windows cuts them.
document.querySelector('main').classList.toggle('square', query.has('square'));
const OTHERS = {
  en: 'PDF Kalam. Opening… Based on PDF Editor, by Puter Technologies Inc. Free software under the AGPL-3.0 license.',
  'pt-PT':
    'PDF Kalam. A abrir… Baseado no PDF Editor, da Puter Technologies Inc. Software livre com licença AGPL-3.0.',
};
const language = query.get('lang');
if (Object.hasOwn(OTHERS, language)) {
  document.documentElement.lang = language;
  const text = document.querySelector('#text');
  text.src = `text-${language}.svg`;
  text.alt = OTHERS[language];
}

const query = new URLSearchParams(location.search);
// scripts/splash.mjs draws the picture of the .exe without the rounded corners: Windows cuts them.
document.querySelector('main').classList.toggle('square', query.has('square'));
if (query.get('lang') === 'en') {
  document.documentElement.lang = 'en';
  const text = document.querySelector('#text');
  text.src = 'text-en.svg';
  text.alt =
    'PDF Kalam. Opening… Based on PDF Editor, by Puter Technologies Inc. Free software under the AGPL-3.0 license.';
}

const logo = document.querySelector('#logo');
const showLogo = () => {
  logo.hidden = false;
  document.querySelector('#name').hidden = true;
};
if (logo.complete && logo.naturalWidth) showLogo();
else logo.addEventListener('load', showLogo);

if (new URLSearchParams(location.search).get('lang') === 'en') {
  document.documentElement.lang = 'en';
  document.querySelector('#loading').textContent = 'Opening…';
  document.querySelector('#based').textContent = 'Based on PDF Editor, by Puter Technologies Inc.';
  document.querySelector('#license').textContent = 'Free software under the AGPL-3.0 license';
}

if (new URLSearchParams(location.search).get('lang') === 'en') {
  document.documentElement.lang = 'en';
  document.querySelector('#loading').textContent = 'Opening…';
  document.querySelector('#based').textContent = 'Based on PDF Editor, by Puter Technologies Inc.';
  document.querySelector('#license').textContent = 'Free software under the AGPL-3.0 license';
}

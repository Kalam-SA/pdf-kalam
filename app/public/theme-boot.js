// Applies the chosen theme before the first paint (a file, so the page needs no inline script).
try {
  const t = localStorage.getItem('pdf-editor:theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch {}

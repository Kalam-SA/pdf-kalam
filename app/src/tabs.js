import { el, icon, iconButton } from './lib/ui.js';

/**
 * The PDFs open in this window, as tabs in the title bar. Each is a page of its own that draws
 * the same tabs; the desktop shell (electron/tabs.cjs) keeps the list and shows the one chosen.
 */
let state = { tabs: [], self: null };
let recent = [];
const strips = new Set();

export const hasTabs = () => Boolean(globalThis.desktop?.onTabs);
/** The PDFs opened lately, newest first, as `{ path, name }`. */
export const recentFiles = () => recent;

const baseName = (name) => name.replace(/\.pdf$/i, '');
const labelOf = (tab) => (tab.home ? 'Home' : baseName(tab.name));
function closeButton(tab, attrs) {
  return iconButton(`Close ${labelOf(tab)}`, icon('X', 13), () => desktop.closeTab(tab.id), {
    class: 'tab-close',
    ...attrs,
  });
}
/** Middle click closes a tab and the right button opens its menu, as in a browser. */
const tabMouse = (id) => ({
  onauxclick: (event) => {
    if (event.button === 1) desktop.closeTab(id());
  },
  // Keeps the middle button from starting to scroll.
  onmousedown: (event) => {
    if (event.button === 1) event.preventDefault();
  },
  oncontextmenu: (event) => {
    event.preventDefault();
    desktop.tabMenu(id());
  },
});
function otherTab(tab) {
  const label = labelOf(tab);
  return el(
    'div',
    { class: 'other-tab', 'data-tab': tab.id, ...tabMouse(() => tab.id) },
    el(
      'button',
      {
        type: 'button',
        class: 'other-tab-name',
        // The folder tells two files of one name apart.
        title: tab.path || label,
        'aria-label': tab.unsaved ? `${label}, unsaved changes` : label,
        onclick: () => desktop.activateTab(tab.id),
      },
      icon(tab.home ? 'House' : 'FileText', 14),
      el('span', {}, label),
      tab.unsaved && el('span', { class: 'tab-unsaved', 'aria-hidden': 'true' }),
    ),
    closeButton(tab),
  );
}

/** `current` is the open PDF's own tab, which the strip keeps in its place among the others. */
export function createTabStrip(current) {
  if (!hasTabs()) return { el: current, destroy: () => {} };
  const close = closeButton({ name: '', home: false }, { title: 'Close tab', 'aria-label': 'Close tab' });
  close.onclick = () => desktop.closeTab(state.self);
  current.append(close);
  Object.assign(current, tabMouse(() => state.self));
  const add = iconButton('New tab', 'Plus', () => desktop.newTab(), {
    class: 'icon-btn new-tab',
    title: 'New tab (Ctrl+T)',
  });
  const root = el('nav', { class: 'tab-strip', 'aria-label': 'Open PDFs' }, current, add);
  function draw() {
    const at = state.tabs.findIndex((tab) => tab.id === state.self);
    root.querySelectorAll('.other-tab').forEach((node) => node.remove());
    if (at < 0) return;
    // The current tab stays in the page: a name being typed into it must not lose the focus.
    current.before(...state.tabs.slice(0, at).map(otherTab));
    current.after(...state.tabs.slice(at + 1).map(otherTab));
  }
  strips.add(draw);
  draw();
  return { el: root, destroy: () => strips.delete(draw) };
}

let reported = '';
/** What this page has open, for its tab in the other pages. */
export function reportTab(info) {
  if (!hasTabs()) return;
  const text = JSON.stringify(info);
  if (text === reported) return;
  reported = text;
  desktop.tabState(info);
}

if (hasTabs()) {
  desktop.onTabs((next) => {
    state = next;
    for (const draw of strips) draw();
  });
  desktop.onRecent((items) => (recent = items));
}

import { el, icon, iconButton, contrastInk } from './lib/ui.js';
import { counted, language } from './i18n/index.js';
import { MAX_COMMENTS, collectComments } from './core/comments.js';

/** When a comment was written, as briefly as it can be said: "today, 16:28". */
export function commentDate(date) {
  if (!date || Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  const start = (day) => new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const days = Math.round((start(date) - start(new Date())) / 864e5);
  const day =
    days === 0 || days === -1
      ? new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(days, 'day')
      : date.toLocaleDateString(language, { dateStyle: 'medium' });
  return `${day}, ${time}`;
}
/** A comment's icon on its color, as in the list and in its card. */
export function commentSwatch(glyph, hex) {
  const swatch = el('span', { class: 'comment-swatch', 'aria-hidden': 'true' }, icon(glyph, 14));
  if (hex) {
    swatch.style.setProperty('--comment-color', hex);
    swatch.style.setProperty('--comment-ink', contrastInk(hex));
  }
  return swatch;
}
const COLORS = [
  ['#f2c438', 'Yellow'],
  ['#e5322d', 'Red'],
  ['#4a90d9', 'Blue'],
  ['#5cb85c', 'Green'],
  ['#a05cc8', 'Purple'],
];
/** The usual colors a click away, and `input`, a color field, for any other. */
export function colorChoices(input) {
  const dots = COLORS.map(([hex, label]) =>
    el('button', {
      type: 'button',
      class: 'color-dot',
      style: `--dot: ${hex}`,
      'aria-label': label,
      title: label,
      'data-hex': hex,
      disabled: input.disabled,
      onclick: () => {
        if (input.value === hex) return;
        input.value = hex;
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new Event('change'));
      },
    }),
  );
  const other = el('label', { class: 'color-dot color-other', title: 'Another color' }, input);
  const sync = () => {
    for (const dot of dots)
      dot.setAttribute('aria-pressed', String(dot.dataset.hex === input.value.toLowerCase()));
    const custom = !COLORS.some(([hex]) => hex === input.value.toLowerCase());
    other.classList.toggle('is-chosen', custom);
    other.style.setProperty('--dot', custom ? input.value : '');
  };
  input.addEventListener('input', sync);
  sync();
  return el('div', { class: 'color-choices', role: 'group', 'aria-label': 'Color' }, ...dots, other);
}

/**
 * The Comments tab of the side panel: every note and markup in the PDF, by page, each a
 * button that goes to its page and opens it. The open comment is a card in its place in the
 * list, made by the editor (see `show`), where it is written, colored, answered and deleted.
 */
let metaIds = 0;
export function createCommentsPanel({
  onSelect,
  onReply,
  onDelete,
  onLeave,
  canEdit = () => true,
  idOf = (id) => id,
}) {
  const list = el('div', { class: 'comments', role: 'group', 'aria-label': 'Comments' });
  // One Tab stop for the whole list, as for any list of choices: a long review would otherwise
  // take a Tab press for every comment to get past. The arrow keys, Home and End go through it.
  const items = () => [...list.querySelectorAll('.comment-item:not([hidden])')];
  // The comment last moved to keeps the Tab stop when the list is drawn again.
  let stop = null;
  const rove = (current) => {
    if (current) stop = `${current.dataset.commentPage}:${current.dataset.commentId}`;
    for (const item of items()) item.tabIndex = item === current ? 0 : -1;
  };
  list.addEventListener('focusin', (e) => {
    if (e.target.classList?.contains('comment-item')) rove(e.target);
  });
  list.addEventListener('keydown', (e) => {
    if (['Delete', 'Backspace'].includes(e.key) && !e.repeat) {
      const item = e.target.closest('.comment-item');
      if (!item || !canEdit()) return;
      e.preventDefault();
      const comment = rendered.find(
        (one) => one.id === item.dataset.commentId && String(one.page) === item.dataset.commentPage,
      );
      if (comment && !comment.locked) onDelete(comment);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const all = items();
    const at = all.indexOf(document.activeElement);
    if (at < 0) return;
    const to = {
      ArrowDown: Math.min(at + 1, all.length - 1),
      ArrowUp: Math.max(at - 1, 0),
      Home: 0,
      End: all.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[to].focus();
  });
  const root = el('div', { class: 'comments-panel', tabindex: -1 }, list);
  // A press beside the open card lets go of it, as one on the page does.
  root.addEventListener('click', (e) => {
    if (open && !e.target.closest('.comment-card, button')) onLeave?.();
  });
  /** The open comment: { key, id, page, panel }. */
  let open = null;
  let generation = 0,
    count = 0,
    capped = false,
    snapshot = null,
    rendered = [];
  /** Draw the list again around the open card, without taking the keyboard from it. */
  function redraw() {
    const active = document.activeElement,
      { scrollTop } = root;
    render(found);
    root.scrollTop = scrollTop;
    if (open?.panel.contains(active)) active.focus({ preventScroll: true });
  }
  /** Put the open card in its comment's place, or first on its page when it is a new one. */
  function placeCard() {
    if (!open) return;
    const { id, page, panel } = open;
    const own = [...list.querySelectorAll('.comment-item')].find(
      (item) => item.dataset.commentPage === String(page) && idOf(item.dataset.commentId) === id,
    );
    if (own) {
      own.hidden = true;
      own.parentElement.classList.add('is-open');
      own.parentElement.append(panel);
      return;
    }
    let pageList = list.querySelector(`.comments-list[data-page="${page}"]`);
    if (!pageList) {
      list.querySelector('.comments-empty')?.remove();
      const next = [...list.querySelectorAll('.comments-list')].find(
        (one) => Number(one.dataset.page) > page,
      );
      const [heading, group] = pageGroup(page);
      const before = next?.previousElementSibling ?? null;
      list.insertBefore(heading, before);
      list.insertBefore(group, before);
      pageList = group;
    }
    pageList.prepend(el('li', { class: 'is-open' }, panel));
  }
  const pageGroup = (page) => [
    el('h3', { class: 'comments-page' }, `Page ${page + 1}`),
    el('ul', { class: 'comments-list', 'aria-label': `Page ${page + 1}`, 'data-page': page }),
  ];
  let found = null;
  function render(all) {
    found = all;
    draw(all ?? []);
    placeCard();
    const shown = items();
    rove(
      shown.find((item) => `${item.dataset.commentPage}:${item.dataset.commentId}` === stop) ||
        shown[0],
    );
  }
  function draw(found) {
    list.replaceChildren();
    // One more than the cap means the scan stopped early; the extra one is not shown.
    capped = found.length > MAX_COMMENTS;
    const comments = capped ? found.slice(0, MAX_COMMENTS) : found;
    count = comments.length;
    rendered = comments;
    if (!comments.length) {
      list.append(
        el(
          'p',
          { class: 'comments-empty muted' },
          'No comments yet. Add a note, or highlight some text, to see it listed here.',
        ),
      );
      return;
    }
    // A heading and a real list per page, so each comment is a button inside a list item.
    let lastPage = -1,
      pageList = null;
    for (const comment of comments) {
      if (comment.page !== lastPage) {
        lastPage = comment.page;
        const group = pageGroup(comment.page);
        list.append(...group);
        pageList = group[1];
      }
      const swatch = commentSwatch(comment.icon, comment.hex);
      // A reviewer sees each comment's status and whether others answered it, as in its panel.
      const replies = comment.replies
        ? counted(comment.replies, 'reply', 'replies')
        : '';
      const meta = [comment.author, commentDate(comment.date), comment.status, replies]
        .filter(Boolean)
        .join(' · ');
      // The name says what and where; the author and date shown beneath it describe it.
      const metaId = meta ? `comment-meta-${++metaIds}` : null;
      pageList.append(
        el(
          'li',
          {},
          el(
            'button',
            {
              type: 'button',
              class: 'comment-item',
              'data-comment-id': comment.id,
              'data-comment-page': comment.page,
              'aria-label': `${comment.kind} on page ${comment.page + 1}${comment.text ? ': ' + comment.text.slice(0, 80) : ''}`,
              'aria-describedby': metaId,
              onclick: () => onSelect(comment),
            },
            swatch,
            el(
              'span',
              { class: 'comment-body' },
              // Words in Hebrew or Arabic read right to left, whatever the app's language.
              el('span', { class: 'comment-text', dir: 'auto' }, comment.text || comment.kind),
              meta && el('span', { class: 'comment-meta', id: metaId }, meta),
            ),
          ),
          // Shown while the pointer is over the comment. With the keyboard it is opened to be
          // answered, and the Delete key deletes it.
          canEdit() &&
            el(
              'span',
              { class: 'comment-item-actions' },
              iconButton('Reply', 'Reply', () => onReply(comment), { tabindex: -1 }),
              !comment.locked &&
                iconButton('Delete comment', 'Trash2', () => onDelete(comment), { tabindex: -1 }),
            ),
        ),
      );
    }
    // A PDF with more comments than the list holds says so rather than stopping in silence.
    if (capped)
      list.append(
        el(
          'p',
          { class: 'comments-empty muted' },
          `Only the first ${count.toLocaleString()} comments are listed.`,
        ),
      );
  }
  /**
   * Gather the comments of `pdf`; resolves to how many are listed and whether the PDF holds
   * more than that, or to null when superseded.
   */
  async function load(pdf, { isCurrent = () => true } = {}) {
    const token = ++generation;
    if (!list.firstChild)
      list.append(el('p', { class: 'comments-empty muted' }, 'Looking for comments…'));
    const comments = await collectComments(pdf, {
      isCurrent: () => token === generation && isCurrent(),
    });
    if (token !== generation || !isCurrent() || !comments) return null;
    const nextSnapshot = JSON.stringify(comments);
    if (nextSnapshot !== snapshot) {
      const scrollTop = root.scrollTop;
      const focusedIndex = [...list.querySelectorAll('.comment-item')].indexOf(
        document.activeElement,
      );
      const focused = rendered[focusedIndex];
      const sharedFocus =
        focused && rendered.some((item) => item !== focused && item.id === focused.id);
      const pagePosition =
        focused && rendered.filter((item) => item.page === focused.page).indexOf(focused);
      const active = document.activeElement;
      render(comments);
      if (open?.panel.contains(active)) active.focus({ preventScroll: true });
      root.scrollTop = scrollTop;
      // Undo, redo, or a page operation can replace the focused comment's button.
      // Follow its identity, then its nearest neighbor if it was removed.
      if (focused && document.activeElement === document.body) {
        let index = rendered.findIndex(
          (item) => item.id === focused.id && item.page === focused.page,
        );
        // Editing one instance of a shared annotation changes that instance's ID.
        // Keep its place on this page instead of following the old ID to another page.
        if (index < 0 && sharedFocus) {
          const replacement = rendered.filter((item) => item.page === focused.page)[pagePosition];
          index = rendered.indexOf(replacement);
        }
        if (index < 0) index = rendered.findIndex((item) => item.id === focused.id);
        if (index < 0) index = Math.min(focusedIndex, rendered.length - 1);
        (list.querySelectorAll('.comment-item')[index] || root).focus({ preventScroll: true });
      }
      snapshot = nextSnapshot;
    }
    return { total: count, capped };
  }
  return {
    el: root,
    load,
    /** Open `panel`, the card of the comment `id` of `page` (or of a new one), for `key`. */
    show(key, id, page, panel) {
      if (open && open.panel !== panel) open.panel.remove();
      open = { key, id, page, panel };
      redraw();
      panel.scrollIntoView({ block: 'nearest' });
    },
    clear(key) {
      if (open?.key !== key) return;
      open.panel.remove();
      open = null;
      redraw();
    },
    /** Write in the open comment, or answer it. */
    focus(reply = false) {
      const card = open?.panel;
      const field =
        (reply && card?.querySelector('[data-control="reply"]')) || card?.querySelector('textarea');
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'nearest' });
    },
    get count() {
      return count;
    },
  };
}

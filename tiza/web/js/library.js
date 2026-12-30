// Home screen: every board, organized in folders.
import { api, loadLibrary, thumbnailUrl } from './api.js';
import { forgetPictures } from './editor/clipboard.js';
import { language, reasonOf, t } from './i18n.js';
import { ICONS } from './icons.js';
import { moveCards, placesOf, slideMark, vanish } from './library-motion.js';
import { closePopover, dialog, field, h, iconButton, popover, toast } from './ui.js';
import { tabletButton } from './tablet.js';
import { updateButton } from './updates.js';

const ALL = '';
const TRASH = '\0trash';
const FOLDER_KEY = 'tiza-folder';
const DRAG_TYPE = 'application/x-tiza-board';
const MINUTE = 60000;

function timeAgo(timestamp) {
  const minutes = (Date.now() - timestamp) / MINUTE;
  const format = new Intl.RelativeTimeFormat(language(), { numeric: 'auto' });
  if (minutes < 1) return t('library.justNow');
  if (minutes < 60) return format.format(-Math.round(minutes), 'minute');
  if (minutes < 60 * 24) return format.format(-Math.round(minutes / 60), 'hour');
  if (minutes < 60 * 24 * 7) return format.format(-Math.round(minutes / 60 / 24), 'day');
  return new Date(timestamp).toLocaleDateString(language(), { dateStyle: 'medium' });
}

/** Lower case and without accents, for searching. */
const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const isDark = () => document.documentElement.dataset.theme === 'dark';

/** Ask for a name. Resolves to it, or null if it was cancelled or left empty. */
async function askName(title, label, value, confirm) {
  const input = h('input', { value, maxlength: 120, 'aria-label': label });
  // The main button goes first in the form, so that Enter confirms.
  const answer = dialog(title, field(label, input), [
    [confirm, 'ok', 'primary'],
    [t('action.cancel'), ''],
  ]);
  input.select();
  return (await answer) === 'ok' ? input.value.trim() || null : null;
}

/** Ask before deleting something for good. The safe answer goes first, so Enter does not delete. */
async function confirmPurge(title, text, confirm) {
  const answer = await dialog(title, h('p', {}, text), [
    [t('action.cancel'), ''],
    [confirm, 'ok', 'destructive'],
  ]);
  return answer === 'ok';
}

export function openLibrary(root, options) {
  const { content, open, toggleTheme, changeLanguage } = options;
  let library = { boards: [], folders: [], trash: [] };
  let current = sessionStorage.getItem(FOLDER_KEY) || ALL;
  let query = '';
  let shownQuery = '';
  let sidebarEntries = new Map(); // from each folder to its element
  let shown = null; // the folder on screen, whose cards came in one by one

  document.title = 'Tiza';
  const grid = h('div', { class: 'cards' });
  const heading = h('h2');
  const emptyButton = h(
    'button',
    { type: 'button', class: 'danger', onclick: emptyTrash },
    t('trash.empty'),
  );
  const sidebar = h('nav', { class: 'folders', 'aria-label': t('library.folders') });
  const themeButton = iconButton(isDark() ? 'sun' : 'moon', t('theme.toggle'), () =>
    toggleTheme(() => {
      themeButton.innerHTML = ICONS[isDark() ? 'sun' : 'moon'];
    }),
  );
  const languageButton = h(
    'button',
    {
      type: 'button',
      class: 'icon-button language',
      title: t('language.switch'),
      'aria-label': t('language.switch'),
      onclick() {
        changeLanguage(language() === 'es' ? 'en' : 'es');
        openLibrary(root, { ...options, content: library });
      },
    },
    language().toUpperCase(),
  );
  const searchInput = h('input', {
    type: 'search',
    placeholder: t('library.search'),
    'aria-label': t('library.searchLabel'),
    oninput() {
      query = normalize(searchInput.value.trim());
      render();
    },
  });

  root.replaceChildren(
    h(
      'div',
      { class: 'library' },
      h(
        'header',
        {},
        h('h1', {}, h('img', { src: 'icon.svg', alt: '' }), 'Tiza'),
        h('label', { class: 'search' }, h('span', { html: ICONS.search }), searchInput),
        updateButton(),
        tabletButton(),
        languageButton,
        themeButton,
        iconButton('plus', t('board.new'), createBoard, { class: 'icon-button primary' }),
      ),
      sidebar,
      h('main', {}, h('div', { class: 'heading' }, heading, emptyButton), grid),
    ),
  );

  function newBoardButton() {
    return h('button', { type: 'button', class: 'primary', onclick: createBoard }, t('board.new'));
  }

  // ------------------------------------------------------------------ loading
  function show(result) {
    if (!(result instanceof Error)) {
      const folders = [...result.folders].sort((a, b) => a.localeCompare(b, language()));
      library = { ...result, folders };
      return render();
    }
    grid.replaceChildren(
      h(
        'div',
        { class: 'empty' },
        h('p', {}, t('library.loadError', { reason: reasonOf(result) })),
        h('button', { type: 'button', onclick: refresh }, t('action.retry')),
      ),
    );
  }

  async function refresh() {
    show(await loadLibrary().catch((error) => error));
  }

  /** Run an action, reload the library and report any error. */
  async function perform(action) {
    closePopover();
    try {
      await action();
      await refresh();
    } catch (error) {
      const exists = error.status === 409;
      toast(exists ? t('folder.exists') : t('library.actionError', { reason: reasonOf(error) }));
    }
  }

  function goTo(folder) {
    current = folder;
    sessionStorage.setItem(FOLDER_KEY, folder);
    render();
  }

  // ------------------------------------------------------------------ rendering
  function render() {
    const before = shown === current ? placesOf(grid) : new Map();
    const { boards, folders, trash } = library;
    const exists = current === TRASH ? trash.length > 0 : folders.includes(current);
    if (current !== ALL && !exists) current = ALL;
    renderSidebar();

    const inTrash = current === TRASH;
    heading.textContent =
      { [ALL]: t('library.all'), [TRASH]: t('library.trash') }[current] ?? current;
    emptyButton.hidden = !inTrash;
    const visible = (inTrash ? trash : boards).filter(
      (board) =>
        (inTrash || current === ALL || board.folder === current) &&
        (!query || normalize(`${board.name} ${board.folder}`).includes(query)),
    );
    if (visible.length) {
      grid.replaceChildren(...visible.map((board, i) => card(board, i, inTrash)));
      grid.classList.toggle('entering', shown !== current);
    } else {
      grid.replaceChildren(h('div', { class: 'empty' }, emptyMessage()));
    }
    const isFiltering = shownQuery !== query;
    if (shown === current && !isFiltering) moveCards(grid, before, placeInSidebar);
    shown = current;
    shownQuery = query;
  }

  function emptyMessage() {
    if (query) return h('p', {}, t('library.noMatches'));
    return [h('p', {}, t('library.empty')), newBoardButton()];
  }

  /** The icon in the sidebar of the folder where a board is now. */
  function placeInSidebar(id) {
    const board = library.boards.find((b) => b.id === id);
    const isInTrash = library.trash.some((b) => b.id === id);
    if (!board && !isInTrash) return null;
    return sidebarEntries.get(isInTrash ? TRASH : board.folder)?.querySelector('svg');
  }

  function renderSidebar() {
    const { boards, folders, trash } = library;
    const old = sidebarEntries;
    const mark = sidebar.querySelector('[aria-current]')?.getBoundingClientRect();
    sidebarEntries = new Map();
    sidebar.replaceChildren(
      sidebarEntry(ALL, 'boards', t('library.all'), boards.length),
      ...folders.map((folder) => {
        const count = boards.filter((board) => board.folder === folder).length;
        return sidebarEntry(folder, 'folder', folder, count);
      }),
      h(
        'button',
        { type: 'button', class: 'new-folder', onclick: () => createFolder() },
        h('span', { html: ICONS.newFolder }),
        t('folder.new'),
      ),
      ...(trash.length ? [sidebarEntry(TRASH, 'trash', t('library.trash'), trash.length)] : []),
      ...(folders.length && boards.length ? [h('p', { class: 'note' }, t('folder.hint'))] : []),
    );
    if (!old.size) return;
    for (const [folder, entry] of sidebarEntries) entry.classList.toggle('new', !old.has(folder));
    slideMark(sidebar.querySelector('[aria-current]'), mark);
  }

  function sidebarEntry(folder, icon, label, count) {
    const isFolder = folder !== ALL && folder !== TRASH;
    const entry = h(
      'div',
      { class: 'folder' },
      h(
        'button',
        {
          type: 'button',
          'aria-current': folder === current ? 'page' : null,
          onclick: () => goTo(folder),
        },
        h('span', { html: ICONS[icon] }),
        h('span', { class: 'folder-name' }, label),
        h('span', { class: 'count' }, String(count)),
      ),
      isFolder &&
        iconButton('more', t('folder.options', { name: folder }), (e) =>
          openFolderMenu(e.currentTarget, folder),
        ),
    );
    makeDropTarget(entry, folder);
    sidebarEntries.set(folder, entry);
    return entry;
  }

  /** Boards can be dropped on a folder, on All (to take them out of theirs) or on the trash. */
  function makeDropTarget(element, folder) {
    const accepts = (e) => e.dataTransfer.types.includes(DRAG_TYPE);
    element.addEventListener('dragover', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      element.classList.add('drop');
    });
    element.addEventListener('dragleave', (e) => {
      if (!element.contains(e.relatedTarget)) element.classList.remove('drop');
    });
    element.addEventListener('drop', (e) => {
      element.classList.remove('drop');
      const board = library.boards.find((b) => b.id === e.dataTransfer.getData(DRAG_TYPE));
      if (!board) return;
      e.preventDefault();
      if (folder === TRASH) remove(board);
      else moveTo(board, folder);
    });
  }

  function card(board, index, inTrash) {
    const sheet = h(
      'span',
      { class: 'sheet' },
      board.thumbnail > 0 &&
        h('img', { src: thumbnailUrl(board), alt: '', loading: 'lazy', draggable: 'false' }),
    );
    const folderName = current === ALL ? board.folder : '';
    const details = inTrash
      ? t('library.clickToRestore')
      : [folderName, timeAgo(board.modified)].filter(Boolean).join(' · ');
    const element = h(
      'article',
      {
        class: 'card',
        'data-id': board.id,
        style: `--index: ${Math.min(index, 14)}`,
        draggable: inTrash ? null : 'true',
        ondragstart(e) {
          e.dataTransfer.setData(DRAG_TYPE, board.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setDragImage(sheet, 40, 30);
          element.classList.add('dragging');
          sidebar.classList.add('receiving');
        },
        ondragend() {
          element.classList.remove('dragging');
          sidebar.classList.remove('receiving');
        },
      },
      h(
        'button',
        {
          type: 'button',
          class: 'open',
          onclick() {
            if (inTrash) return restore(board);
            open(board.id, { from: sheet });
          },
        },
        sheet,
        h('span', { class: 'title' }, board.name),
        h('span', { class: 'details' }, details),
      ),
      iconButton('more', t('library.options', { name: board.name }), (e) =>
        (inTrash ? openTrashMenu : openBoardMenu)(e.currentTarget, board),
      ),
    );
    return element;
  }

  // ------------------------------------------------------------------ menus
  const menuEntry = (icon, label, onclick, className = '') =>
    h(
      'button',
      { type: 'button', class: className, onclick },
      h('span', { html: ICONS[icon] }),
      h('span', { class: 'folder-name' }, label),
    );

  function openBoardMenu(anchor, board) {
    popover(
      anchor,
      [
        menuEntry('text', t('library.rename'), () => rename(board)),
        menuEntry('folder', t('folder.move'), () => openMoveMenu(anchor, board)),
        menuEntry('duplicate', t('library.duplicate'), () => duplicate(board)),
        menuEntry('trash', t('library.delete'), () => remove(board), 'danger'),
      ],
      'menu',
    );
  }

  function openTrashMenu(anchor, board) {
    popover(
      anchor,
      [
        menuEntry('undo', t('trash.restore'), () => restore(board)),
        menuEntry('trash', t('trash.purge'), () => purge(board), 'danger'),
      ],
      'menu',
    );
  }

  function openMoveMenu(anchor, board) {
    closePopover();
    const others = library.folders.filter((folder) => folder !== board.folder);
    popover(
      anchor,
      [
        ...others.map((folder) => menuEntry('folder', folder, () => moveTo(board, folder))),
        board.folder && menuEntry('boards', t('library.noFolder'), () => moveTo(board, ALL)),
        menuEntry('newFolder', t('folder.new'), () => createFolder(board)),
      ],
      'menu',
    );
  }

  function openFolderMenu(anchor, folder) {
    popover(
      anchor,
      [
        menuEntry('text', t('folder.rename'), () => renameFolder(folder)),
        menuEntry('trash', t('folder.delete'), () => removeFolder(folder), 'danger'),
      ],
      'menu',
    );
  }

  // ------------------------------------------------------------------ actions
  async function createBoard() {
    try {
      const board = await api.create(t('board.untitled'), current === TRASH ? ALL : current);
      open(board.id);
    } catch (error) {
      toast(t('library.createError', { reason: reasonOf(error) }));
    }
  }

  /** Create a folder and, if a board is given, move it there. */
  async function createFolder(board) {
    closePopover();
    const name = await askName(t('folder.new'), t('folder.name'), '', t('folder.create'));
    if (!name) return;
    await perform(async () => {
      const folder = await api.createFolder(name);
      if (board) await api.update(board.id, { folder: folder.name });
      else current = folder.name;
    });
  }

  async function renameFolder(folder) {
    closePopover();
    const name = await askName(t('folder.rename'), t('folder.name'), folder, t('action.save'));
    if (!name) return;
    await perform(async () => {
      const renamed = await api.renameFolder(folder, name);
      if (current === folder) current = renamed.name;
    });
  }

  const removeFolder = (folder) =>
    perform(async () => {
      await api.removeFolder(folder);
      toast(t('folder.deleted', { name: folder }));
    });

  async function moveTo(board, folder) {
    if (board.folder === folder) return;
    const previous = board.folder;
    await perform(async () => {
      await api.update(board.id, { folder });
      toast(folder ? t('folder.moved', { folder }) : t('folder.removed'), {
        action: t('action.undo'),
        onAction: () => perform(() => api.update(board.id, { folder: previous })),
      });
    });
  }

  async function rename(board) {
    closePopover();
    const title = t('library.rename');
    const name = await askName(title, t('library.name'), board.name, t('action.save'));
    if (name) perform(() => api.update(board.id, { name }));
  }

  const duplicate = (board) =>
    perform(() => api.duplicate(board.id, t('board.copy', { name: board.name })));

  const restore = (board) =>
    perform(async () => {
      await api.restore(board.id);
      toast(t('library.restored', { name: board.name }));
    });

  async function purge(board) {
    closePopover();
    const text = t('trash.purgeText', { name: board.name });
    if (!(await confirmPurge(t('trash.purge'), text, t('trash.purge')))) return;
    await perform(async () => {
      forgetPictures((await api.purge(board.id)).pictures);
      toast(t('trash.purged', { name: board.name }));
    });
  }

  async function emptyTrash() {
    const { length } = library.trash;
    const text =
      length === 1
        ? t('trash.purgeText', { name: library.trash[0].name })
        : t('trash.emptyText', { count: length });
    if (!(await confirmPurge(t('trash.empty'), text, t('trash.empty')))) return;
    await perform(async () => {
      forgetPictures((await api.emptyTrash()).pictures);
      await vanish(grid);
      toast(t('trash.emptied'));
    });
  }

  const remove = (board) =>
    perform(async () => {
      await api.remove(board.id);
      toast(t('library.deleted', { name: board.name }), {
        action: t('action.undo'),
        onAction: () => restore(board),
      });
    });

  show(content);
}

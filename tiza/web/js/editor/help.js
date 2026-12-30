import { t } from '../i18n.js';
import { dialog, h, note } from '../ui.js';

const shortcuts = () => [
  ['help.pens', '1', '…', '9'],
  ['help.eraser', 'E', 'F9'],
  ['help.partialEraser', `${t('key.shift')}+E`],
  ['help.undo', 'Ctrl+Z'],
  ['help.redo', `Ctrl+${t('key.shift')}+Z`],
  ['help.select', 'V'],
  ['help.selectAll', 'Ctrl+A'],
  ['help.duplicate', 'Ctrl+D'],
  ['help.delete', t('key.delete')],
  ['help.clipboard', 'Ctrl+V', 'Ctrl+C', 'Ctrl+X'],
  ['help.text', 'T'],
  ['help.improve', 'S'],
  ['help.pan', t('key.space'), t('key.wheel')],
  ['help.zoom', `Ctrl+${t('key.wheel')}`, '+', '-'],
  ['help.home', 'Ctrl+1'],
  ['help.fit', 'Ctrl+0'],
  ['help.export', 'Ctrl+E'],
  ['help.hide', 'F'],
];

export function openHelp() {
  const list = h(
    'dl',
    { class: 'shortcuts' },
    shortcuts().map(([action, ...keys]) =>
      h(
        'div',
        {},
        h('dt', {}, t(action)),
        h(
          'dd',
          {},
          keys.map((key) => (key === '…' ? key : h('kbd', {}, key))),
        ),
      ),
    ),
  );
  const content = h('div', { class: 'help' }, list, note(t('help.tablet')));
  return dialog(t('help.title'), content, [[t('action.close'), '', 'primary']]);
}

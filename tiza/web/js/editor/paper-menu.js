import { t } from '../i18n.js';
import { field, note, popover, segmented } from '../ui.js';

const translated = (values, label) => values.map((value) => [value, t(label(value))]);

export function openPaperMenu(editor, anchor) {
  const backgrounds = translated(['grid', 'dots', 'lines', 'blank'], (v) => `paper.${v}`);
  const pages = translated(['', 'portrait', 'landscape'], (v) => `paper.${v || 'none'}`);
  popover(
    anchor,
    [
      field(
        t('paper.background'),
        segmented(t('paper.background'), backgrounds, editor.background, (background) =>
          editor.setPaper({ background }),
        ),
      ),
      field(
        t('paper.pages'),
        segmented(t('paper.pages'), pages, editor.pages, (value) =>
          editor.setPaper({ pages: value }),
        ),
      ),
      note(t('paper.hint')),
    ],
    'wide',
  );
}

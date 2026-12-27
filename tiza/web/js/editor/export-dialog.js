import { exportPdf, exportPng, exportSvg } from '../export.js';
import { t } from '../i18n.js';
import { checkbox, dialog, download, field, h, segmented, toast } from '../ui.js';

const EXPORTERS = { pdf: exportPdf, png: exportPng, svg: exportSvg };
const DEFAULTS = { format: 'pdf', pages: '', theme: 'light', includeBackground: false };

/** Let the user choose how to export. Resolves to the options, or null. */
async function askOptions(editor) {
  const options = { ...DEFAULTS, ...editor.settings.export, onlySelection: false };
  if (editor.pages) options.pages = editor.pages;
  if (editor.selection.size) options.onlySelection = true;

  const content = h('div', { class: 'export' });
  const choice = (label, key, values, onChange = () => {}) =>
    field(
      label,
      segmented(label, values, options[key], (value) => {
        options[key] = value;
        onChange();
      }),
    );
  const render = () => {
    const isPdf = options.format === 'pdf';
    if (isPdf && options.theme === 'transparent') options.theme = 'light';
    const formats = Object.keys(EXPORTERS).map((format) => [format, format.toUpperCase()]);
    const pages = [
      ['', t('export.single')],
      ['portrait', t('export.portrait')],
      ['landscape', t('export.landscape')],
    ];
    const papers = [
      ['light', t('export.white')],
      ['dark', t('export.dark')],
      ...(isPdf ? [] : [['transparent', t('export.transparent')]]),
    ];
    const background = t(`paper.${editor.background}`).toLowerCase();
    content.replaceChildren(
      choice(t('export.format'), 'format', formats, render),
      isPdf ? choice(t('export.pages'), 'pages', pages) : '',
      choice(t('export.paper'), 'theme', papers),
      options.format !== 'svg' && editor.background !== 'blank'
        ? checkbox(t('export.background', { background }), options.includeBackground, (value) => {
            options.includeBackground = value;
          })
        : '',
      editor.selection.size
        ? checkbox(t('export.selection'), options.onlySelection, (value) => {
            options.onlySelection = value;
          })
        : '',
    );
  };
  render();
  const answer = await dialog(t('export.title'), content, [
    [t('action.cancel'), ''],
    [t('export.title'), 'export', 'primary'],
  ]);
  return answer === 'export' ? options : null;
}

export async function openExportDialog(editor) {
  if (!editor.items.length) return toast(t('export.empty'));
  const options = await askOptions(editor);
  if (!options) return;
  const { onlySelection, ...remembered } = options;
  editor.settings.export = remembered;
  editor.app.saveSettings();

  const { format, pages, theme, includeBackground } = options;
  const items = onlySelection ? editor.selection.items : editor.items;
  const name = `${editor.name}.${format}`;
  const progress = toast(t('export.working'), { sticky: true });
  try {
    const blob = await EXPORTERS[format](items, {
      theme,
      pages,
      background: includeBackground ? editor.background : 'blank',
      title: editor.name,
    });
    progress.close();
    download(blob, name);
    // The desktop window asks where to save it and reports the result itself.
    const isDesktop = navigator.userAgent.includes('QtWebEngine');
    if (!isDesktop) toast(t('export.downloaded', { name }));
  } catch (error) {
    progress.close();
    toast(t('export.failed', { reason: error.message }));
  }
}

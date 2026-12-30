// Tool dock at the bottom, with its popovers for pens, erasers and shapes.
import { inkColor } from '../color.js';
import { t } from '../i18n.js';
import { ICONS } from '../icons.js';
import { closePopover, field, h, iconButton, note, popover, segmented } from '../ui.js';
import { DockPosition } from './dock-position.js';
import {
  DEFAULT_PENS,
  defaultWidth,
  MAX_PENS,
  PALETTE,
  sliderToWidth,
  widthLevels,
  widthToSlider,
} from './pens.js';

const SHAPES = ['line', 'arrow', 'rectangle', 'ellipse'];
const LIFT_DISTANCE = 90; // px at which pens start to rise towards the pointer

export class Dock {
  constructor(editor) {
    this.editor = editor;
    const tool = (icon, label, name = icon, onclick = () => editor.use(name)) => {
      const button = iconButton(icon, label, onclick, { 'data-tool': name });
      this.buttons.push(button);
      return button;
    };
    this.buttons = [];
    this.undoButton = iconButton('undo', t('tool.undo'), () => editor.undo());
    this.redoButton = iconButton('redo', t('tool.redo'), () => editor.redo());
    this.pens = h('div', { class: 'dock-group pens' });
    const eraser = (name) =>
      tool(name, t(`tool.${name}`), name, (e) => {
        if (editor.tool === name) this.#openEraserMenu(e.currentTarget, name);
        else editor.use(name);
      });
    this.shapeButton = tool('shapes', t('tool.shapes'), 'shape', (e) =>
      this.#openShapeMenu(e.currentTarget),
    );
    this.improveButton = iconButton('improve', t('tool.improve'), () =>
      editor.toggleImproveWriting(),
    );
    const grip = h('div', { class: 'grip', title: t('tool.moveDock'), html: ICONS.grip });
    this.element = h(
      'div',
      { class: 'dock', role: 'toolbar', 'aria-label': t('tool.toolbar') },
      grip,
      h('div', { class: 'dock-group' }, this.undoButton, this.redoButton),
      h(
        'div',
        { class: 'dock-group' },
        tool('select', t('tool.select')),
        tool('pan', t('tool.pan')),
      ),
      this.pens,
      h('div', { class: 'dock-group' }, eraser('strokeEraser'), eraser('partialEraser')),
      h(
        'div',
        { class: 'dock-group' },
        this.shapeButton,
        tool('text', t('tool.text')),
        iconButton('image', t('tool.image'), () => editor.clipboard.chooseImages()),
      ),
    );
    this.position = new DockPosition(editor, this.element, grip);
    editor.listen(this.pens, 'pointermove', (e) => this.#liftPens(e.clientX, e.clientY));
    editor.listen(this.pens, 'pointerleave', () => this.#liftPens(Infinity, Infinity));
    this.rebuildPens();
    this.update();
  }

  /** Pens rise as the pointer gets closer. */
  #liftPens(x, y) {
    const vertical = this.element.classList.contains('vertical');
    for (const button of this.pens.querySelectorAll('.pen')) {
      const { left, top, width, height } = button.getBoundingClientRect();
      const offset = vertical ? y - top - height / 2 : x - left - width / 2;
      const distance = Math.abs(offset) / LIFT_DISTANCE;
      const lift = distance < 1 ? (1 + Math.cos(distance * Math.PI)) / 2 : 0;
      button.style.setProperty('--lift', lift.toFixed(3));
    }
  }

  rebuildPens() {
    const { editor } = this;
    const { pens } = editor.settings;
    this.pens.replaceChildren(
      ...pens.map((pen, i) => {
        const kind = t(pen.highlighter ? 'pen.highlighter' : 'pen.pen');
        const button = h('button', {
          type: 'button',
          class: 'pen',
          title: t('pen.hint', { kind, n: i + 1 }),
          'aria-label': `${kind} ${i + 1}`,
          onclick: () => {
            if (editor.tool === 'pen' && editor.settings.pen === i) this.#openPenMenu(button, i);
            else editor.usePen(i);
          },
        });
        this.#drawPen(button, pen);
        return button;
      }),
    );
    if (pens.length < MAX_PENS) {
      this.pens.append(iconButton('plus', t('tool.addPen'), () => this.#addPen()));
    }
    this.pens.append(this.improveButton);
    this.position.apply(); // its size may have changed
  }

  #drawPen(button, pen) {
    button.style.setProperty('--ink', this.#inkOf(pen));
    button.innerHTML = pen.highlighter ? highlighterSvg : penSvg(pen.width);
  }

  #inkOf(pen) {
    return pen.highlighter ? pen.color : inkColor(pen.color, this.editor.isDark);
  }

  /** Reflect the current tool. Buttons are kept, so that they can animate. */
  update() {
    const { editor } = this;
    for (const button of this.buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === editor.tool));
    }
    this.pens.querySelectorAll('.pen').forEach((button, i) => {
      const pressed = editor.tool === 'pen' && editor.settings.pen === i;
      button.setAttribute('aria-pressed', String(pressed));
    });
    this.improveButton.setAttribute('aria-pressed', String(editor.settings.improveWriting));
    this.shapeButton.innerHTML = ICONS[editor.tool === 'shape' ? editor.shape : 'shapes'];
    editor.input?.updateCursor();
  }

  updateHistoryButtons() {
    this.undoButton.disabled = !this.editor.history.canUndo;
    this.redoButton.disabled = !this.editor.history.canRedo;
  }

  #addPen() {
    const { editor } = this;
    const { pens } = editor.settings;
    const [color] = PALETTE[pens.length % PALETTE.length];
    pens.push({ color, width: DEFAULT_PENS[0].width });
    this.rebuildPens();
    editor.usePen(pens.length - 1);
    const buttons = this.pens.querySelectorAll('.pen');
    buttons[pens.length - 1].classList.add('new');
    this.#openPenMenu(buttons[pens.length - 1], pens.length - 1);
  }

  // ---------------------------------------------------------------- popovers
  #openPenMenu(anchor, index) {
    const { editor } = this;
    const { pens } = editor.settings;
    const pen = pens[index];
    const preview = h('div', { class: 'preview' });
    const slider = h('input', {
      type: 'range',
      min: 0,
      max: 100,
      'aria-label': t('pen.width'),
      oninput: () => change({ width: sliderToWidth(+slider.value) }),
    });
    const reset = iconButton('reset', t('pen.resetWidth'), () =>
      change({ width: defaultWidth(pen) }),
    );
    const swatches = PALETTE.map(([color, name]) =>
      h('button', {
        type: 'button',
        class: 'swatch',
        title: t(name),
        'aria-label': t(name),
        style: `--color: ${inkColor(color, editor.isDark)}`,
        onclick: () => change({ color }),
      }),
    );
    const otherColor = h('input', {
      type: 'color',
      value: pen.color,
      'aria-label': t('pen.otherColor'),
      oninput: () => change({ color: otherColor.value }),
    });

    const change = (changes) => {
      Object.assign(pen, changes);
      if (!pen.highlighter) delete pen.highlighter;
      editor.app.saveSettings();
      this.#drawPen(anchor, pen);
      editor.input.updateCursor();
      refresh();
    };
    const levels = h('div', { class: 'levels' });
    const drawLevels = () =>
      levels.replaceChildren(
        ...widthLevels(pen).map((width, i) =>
          h(
            'button',
            {
              type: 'button',
              title: t('pen.level', { n: i + 1 }),
              'aria-label': t('pen.level', { n: i + 1 }),
              'aria-pressed': String(width === pen.width),
              onclick: () => change({ width }),
            },
            h('span', { style: `height: ${pen.highlighter ? width * 0.6 : width}px` }),
          ),
        ),
      );
    const refresh = () => {
      drawLevels();
      const width = Math.min(34, pen.width * editor.canvas.view.zoom);
      preview.innerHTML =
        '<svg viewBox="0 0 220 40"><path d="M20 24C50 0 74 42 110 20s62-14 90 2" fill="none"' +
        ` stroke-linecap="round" stroke="${this.#inkOf(pen)}" stroke-width="${width}"` +
        ` stroke-opacity="${pen.highlighter ? 0.45 : 1}"/></svg>`;
      slider.value = widthToSlider(pen.width);
      reset.disabled = pen.width === defaultWidth(pen);
      swatches.forEach((swatch, i) =>
        swatch.setAttribute('aria-pressed', String(PALETTE[i][0] === pen.color)),
      );
    };
    const kinds = [
      ['pen', t('pen.pen')],
      ['highlighter', t('pen.highlighter')],
    ];
    const changeKind = (kind) => {
      const highlighter = kind === 'highlighter' ? 1 : 0;
      change({ highlighter, width: defaultWidth({ highlighter }) });
    };
    refresh(); // before opening, so that its size is final
    popover(anchor, [
      segmented(t('pen.kind'), kinds, pen.highlighter ? 'highlighter' : 'pen', changeKind),
      preview,
      field(t('pen.width'), [levels, h('div', { class: 'slider' }, slider, reset)]),
      h(
        'div',
        { class: 'palette' },
        swatches,
        h('label', { class: 'swatch other', title: t('pen.otherColor') }, otherColor),
      ),
      pens.length > 1 &&
        h(
          'button',
          { type: 'button', class: 'text danger', onclick: () => this.#removePen(index) },
          t('pen.remove'),
        ),
    ]);
  }

  #removePen(index) {
    const { editor } = this;
    closePopover();
    editor.settings.pens.splice(index, 1);
    this.rebuildPens();
    editor.usePen(Math.max(0, index - 1));
  }

  #openEraserMenu(anchor, tool) {
    const { editor } = this;
    const { settings, canvas } = editor;
    const changed = () => {
      editor.app.saveSettings();
      editor.pointer = [canvas.width / 2, canvas.height / 2]; // show it in the middle meanwhile
      canvas.requestLivePaint();
    };
    const slider = h('input', {
      type: 'range',
      min: 4,
      max: 60,
      value: settings.eraserRadius,
      'aria-label': t('eraser.size'),
      oninput() {
        settings.eraserRadius = +slider.value;
        changed();
      },
    });
    const shapes = [
      ['circle', t('eraser.circle')],
      ['square', t('eraser.square')],
    ];
    const changeShape = (shape) => {
      settings.eraserShape = shape;
      changed();
    };
    popover(anchor, [
      tool === 'partialEraser' &&
        field(
          t('eraser.shape'),
          segmented(t('eraser.shape'), shapes, settings.eraserShape, changeShape),
        ),
      field(t('eraser.size'), slider),
    ]);
  }

  #openShapeMenu(anchor) {
    const { editor } = this;
    const options = SHAPES.map((shape) => [shape, t(`shape.${shape}`)]);
    const choose = (shape) => {
      closePopover();
      editor.useShape(shape);
    };
    const current = editor.tool === 'shape' ? editor.shape : null;
    const menu = popover(anchor, [
      segmented(t('shape.shape'), options, current, choose, { icons: true }),
      note(t('shape.hint')),
    ]);
    menu?.querySelector('button').focus();
  }
}

const highlighterSvg =
  '<svg viewBox="0 0 28 60"><path class="body" d="M4 60V26l4-7h12l4 7v34z"/>' +
  '<path class="tip" d="M9 19V8l10-4v15z"/><path class="band" d="M4 34h20v7H4z"/></svg>';

/** The tip gets thicker with the width of the pen. */
function penSvg(width) {
  const thickness = Math.min(1, width / 14) * 3;
  const left = 11 - thickness;
  const right = 17 + thickness;
  return (
    `<svg viewBox="0 0 28 60"><path class="body" d="M5 60V26L${left} 12H${right}L23 26v34z"/>` +
    `<path class="tip" d="M${left} 12Q14 ${3 - thickness / 3} ${right} 12z"/>` +
    '<path class="band" d="M5 34h18v7H5z"/></svg>'
  );
}

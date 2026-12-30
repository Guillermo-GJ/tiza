<div align="center">
  <img src="tiza/web/icon.svg" width="96" alt="">
  <h1>Tiza</h1>
  <p>A fast desktop whiteboard for notes, exercises and online lessons.</p>

[![CI](https://github.com/Guillermo-GJ/tiza/actions/workflows/ci.yml/badge.svg)](https://github.com/Guillermo-GJ/tiza/actions/workflows/ci.yml)

**English** · [Español](README.es.md)

</div>

![A physics problem solved on a Tiza board](docs/images/board-light.png)

*Tiza* is Spanish for *chalk*. It is made for writing maths by hand with a graphics tablet: paste a
screenshot of a problem, solve it on top, and export it to PDF. It has no limits on how much you
write, and it does not slow down when you do.

## Features

- **Pens:** up to nine pens and highlighters, each with its own color and width.
- **Better handwriting:** an optional mode corrects the tremor of the hand while you write and makes
  strokes thinner where you go faster, like ink.
- **Two erasers:** one removes whole strokes; the other, round or square, only what it touches.
- **Pictures:** paste screenshots, then move, crop, rotate, stretch, mirror or lock them to write
  on top.
- **Boards without edges**, with grid, dots, lines or blank paper, organized in folders.
- **Export** to PDF (on one page or as A4 sheets), PNG and SVG. Strokes stay as vectors.
- **Light and dark themes.** Ink adapts: what is written in black looks white on the dark board, and so
  do the screenshots of documents.
- **A dock you can move** anywhere, and a teaching mode that hides everything but the board.
- **Autosave**, undo and redo, backups and a trash.
- **ISKN Repaper tablets** are turned on from the app, and their buttons do what you choose.
- In **English and Spanish**.

| Library | Dark theme |
| --- | --- |
| ![Boards organized in folders](docs/images/library.png) | ![The dark theme, with the dock on a side](docs/images/board-dark.png) |

## Installation

Tiza runs on Linux and needs Python 3.11 or later and Qt WebEngine. On Ubuntu 24.04 or later:

```bash
sudo apt install python3-pyqt6.qtwebengine
```

```bash
git clone https://github.com/Guillermo-GJ/tiza && cd tiza
```

Add it to the applications menu:

```bash
python3 -m tiza --install
```

Or open it from the terminal:

```bash
python3 -m tiza
```

To update it, press **Update** at the top of the library, which shows up when there is a new version. Tiza
looks for it on GitHub when it is opened; it makes no other connections.

Boards are saved in `~/Tiza`. Copying that folder is all it takes to make a backup.

It works with a mouse and with any graphics tablet. For the ISKN Repaper on Linux there is
[repaper-linux](https://github.com/Guillermo-GJ/repaper-linux): download it next to the folder of Tiza
and a button will show up to turn the tablet on. One of the buttons of the tablet toggles the eraser and
the other one undoes. Press `?` inside a board to see every shortcut.

## How it works

The interface is plain JavaScript on two canvases, with no framework and no build step. A small
Python server, inside the same process as the Qt window, stores the boards as files.

```
tiza/
├── desktop.py        Qt window
├── server.py         local HTTP API, only reachable from this computer
├── storage.py        boards as files: atomic writes, journal, backups
├── legacy.py         imports boards from version 0.1
└── web/js/
    ├── geometry.js   erasers, lasso, crops and transformations (pure functions)
    ├── render.js     drawing items on a canvas
    ├── export.js     PNG, PDF and SVG
    ├── pdf.js        minimal PDF writer
    ├── library.js    home screen
    └── editor/       the board: canvas, gestures, selection, dock, autosave…
```

### Keeping it fast

The cost of each action depends on what changes, not on how much is written:

- **Painting.** The painted board is kept as a snapshot and only the area that changes is redone.
  Zooming shows the snapshot stretched at once, while the sharp version is painted in slices.
- **Saving.** Only the differences are sent, and the server appends them to a journal that is folded
  into the board later on.
- **Undoing.** Items are immutable, so a step back is a reference to the previous list.

With 20,000 strokes (900,000 points) on a machine without a graphics card, writing, erasing and
moving around stay at 60 frames per second, and each save sends about 2 KB.

### Not losing anything

Files are written atomically, a power cut in the middle of a save loses at most that save, and
earlier versions are kept as compressed backups. If the same board is open in two windows, neither
overwrites the other. All of this is covered by the tests.

## Development

```bash
npm ci
```

| Task | Command |
| --- | --- |
| Python tests | `python3 -m unittest` |
| Unit tests of the interface | `npm test` |
| Browser tests | `npx playwright install chromium`, then `npm run test:e2e` |
| Format | `ruff format .` and `npm run format` |

See [CONTRIBUTING.md](CONTRIBUTING.md) for the conventions and the branches, the
[changelog](CHANGELOG.md) for what changed in each version and the [roadmap](docs/ROADMAP.md) for what is
next.

## License

Copyright © 2026 Guillermo-GJ. Released under the [GNU General Public License v3.0](LICENSE): you can use,
change and share it, as long as what you distribute stays under the same license.

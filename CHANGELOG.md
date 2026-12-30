# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- The trash can be emptied, and each of its boards deleted forever, along with the pictures that no other
  board uses.
- More animations: boards fly to the folder or the trash where they go and the others make room, the mark
  of the current folder slides, dialogs fade out, and what is rotated turns instead of jumping.

### Changed

- The buttons of the light theme are coral, like the icon, instead of green.

### Fixed

- The background turned green behind the dialogs, and the grays of the light theme were greenish too.

## [0.5.0] - 2026-12-30

### Added

- Screenshots of documents adapt to the theme: on the dark board they are shown with a dark background and
  light text, and in the exports too. It can be changed for each picture.

### Changed

- Going to 100 % and showing everything move the board smoothly instead of jumping.
- Cropping a picture is easier to understand: what will be cut off goes dark, the edges that can be dragged
  stand out, and there are buttons to crop and to cancel. A click outside the picture also crops it.

### Fixed

- The animation of a board that opens was not smooth.
- The actions of the selection moved away when rotating it, so it was hard to rotate it again.

## [0.4.0] - 2026-12-30

### Added

- A button for the Repaper tablet, with [repaper-linux](https://github.com/Guillermo-GJ/repaper-linux)
  0.3.0 or later next to the folder of Tiza. What each button of the tablet does can be chosen there. The
  tablet is turned on by itself when Tiza opens or when it is plugged in, unless that is turned off.
- A mode that improves the handwriting while writing and makes the strokes thinner where the pen goes
  faster, like ink.
- Five widths to choose with one click for each pen.
- Updating Tiza also updates repaper-linux.
- `--record DIR` writes how the pen moves to a folder, to study the handwriting.

### Fixed

- The pointer was hard to see, and with a tablet it sometimes disappeared or there were two.
- Escape did not close the menu of a pen after moving its slider.
- Going back right after opening Tiza could leave the board on screen.
- The icon looked bigger than those of other apps in the dock, and too small inside the app.

## [0.3.0] - 2026-12-27

### Added

- A button to look for updates. When there is a new version it installs it and restarts Tiza.

### Changed

- New icon: a piece of chalk writing its own initial, which is also a plus sign.
- The dark theme is gray instead of green.
- The button to create a board is now an icon.

### Fixed

- The applications menu and the dock kept showing the old icon after an update. It is now refreshed
  when updating and with `python3 -m tiza --install`.

## [0.2.1] - 2026-12-27

### Added

- License: GNU General Public License v3.0.

## [0.2.0] - 2026-12-27

### Added

- Folders for boards: create, rename and delete them, and move boards by dragging them.
- The partial eraser can be round or square.
- The dock can be moved anywhere, and turns vertical against a side.
- Buttons to go back to 100 % zoom and to show everything.
- A button to reset the width of a pen.
- Interface in English, besides Spanish.
- Animations, which respect the system setting to reduce motion.

### Changed

- The app is now called Tiza. Boards from 0.1 are imported from `~/Pizarras` into `~/Tiza` the first
  time it is opened; the old folder is not modified.
- Lighter dark theme and a new, brighter icon.
- The code is in English and split into modules.

### Fixed

- The shortcuts dialog showed `[object HTMLElement]` instead of the keys.

## [0.1.0] - 2026-12-27

First version: pens, erasers, pictures, text, shapes, themes, export and autosave.

[0.5.0]: https://github.com/Guillermo-GJ/tiza/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Guillermo-GJ/tiza/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Guillermo-GJ/tiza/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/Guillermo-GJ/tiza/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Guillermo-GJ/tiza/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Guillermo-GJ/tiza/releases/tag/v0.1.0

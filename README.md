# Sudoku4U

A mobile-first Sudoku game written in plain HTML, CSS and vanilla JavaScript. It has no dependencies and no build step, so GitHub Pages can serve it as is.

## Features

- **Four difficulty levels** (Easy, Medium, Hard, Expert). Every puzzle is generated on your device and has exactly one solution.
- **Touch-friendly controls**: tap a cell, then tap a number. The keypad shows how many of each digit are still missing.
- **Notes (pencil marks)**: use the Notes toggle, or long-press a number. *Fill all notes* (in the menu) adds every candidate at once.
- **Auto-remove notes**: placing a digit clears it from the notes in the same row, column and box.
- **Undo**, **Erase**, and **Hint** (reveals the selected cell, or the easiest empty cell).
- **Mistake handling**: mistakes can be shown immediately. You can turn on a 3-mistake limit, or turn mistake checking off and use *Check board* from the menu. Duplicate digits are always shown in red.
- **Highlighting** of the selected row, column and box, and of identical numbers (notes included).
- **Timer** with pause. The game pauses automatically when you switch apps, and the board is hidden while paused.
- **Auto-save and resume**: the whole game is saved in the browser's `localStorage` after every move and every second. That includes the board, notes, mistakes, hints, time, undo history, the selected cell and Notes mode. When you come back, the game opens paused on a **Continue** screen that shows the level, the time so far and when it was saved, so no time is counted until you are ready. Statistics and settings are saved too. If the browser blocks storage (for example in some private modes), a warning is shown.
- **Statistics** per difficulty: games won, win rate, best and average time, current and best streak.
- **Available in English, German, Italian and Spanish**: the game follows the phone's language, and you can change it under Settings → Language.
- **Light and dark themes**, which follow the system setting by default.
- Optional vibration feedback, and an option to hide numbers that are already complete.
- **Installable PWA that works offline**: use "Add to Home Screen" and it runs full-screen like an app.
- **Install help on iOS**: iOS never offers to install a web app by itself, so iPhone and iPad users get a one-time guide to *Share → Add to Home Screen*. The guide can be opened again from the menu (**Install app**). On Android and desktop Chrome, that menu entry opens the browser's own install prompt. The home-screen icon is provided at the 180×180 size iOS uses.
- A side-by-side layout in landscape, and keyboard support on desktop (arrow keys, 1–9, Backspace, N, Z, H, P).

## Publishing on GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings → Pages**, set *Source* to **Deploy from a branch**, then choose your branch and the `/ (root)` folder.
3. Open `https://<user>.github.io/<repo>/` on your phone.

## Running locally

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` directly also works, but offline support (the service worker) is available only over http(s).

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page layout and dialogs |
| `css/style.css` | Styles, themes, responsive layout |
| `js/sudoku.js` | Solver, uniqueness check and puzzle generator |
| `js/app.js` | Game state, input, rendering, settings, statistics |
| `js/i18n.js` | Translations (en, de, it, es) and language detection |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and home-screen install |

If you change any file, increase `CACHE` in `sw.js` (for example to `sudoku4u-v2`) so that installed copies pick up the update.

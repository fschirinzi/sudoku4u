/* Sudoku4U – game UI and state. */
(function () {
  'use strict';

  const S = window.Sudoku;
  const L = window.I18N;
  const t = L.t;
  const diffLabel = (d) => t(`diff.${d}`);
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const KEY_GAME = 'sudoku4u.game';
  const KEY_SETTINGS = 'sudoku4u.settings';
  const KEY_STATS = 'sudoku4u.stats';
  const MISTAKE_LIMIT = 3;

  const DEFAULT_SETTINGS = {
    language: 'auto',
    theme: 'auto',
    showMistakes: true,
    mistakeLimit: false,
    highlightArea: true,
    highlightSame: true,
    autoRemoveNotes: true,
    hideCompleted: false,
    showTimer: true,
    vibrate: true
  };

  /* ---------- Storage ---------- */
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  let storageWarned = false;
  function store(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      // Storage disabled (e.g. some private modes) or full: warn once, keep playing.
      if (!storageWarned) {
        storageWarned = true;
        setTimeout(() => toast(t('toast.storage')), 0);
      }
      return false;
    }
  }

  const settings = Object.assign({}, DEFAULT_SETTINGS, load(KEY_SETTINGS, {}));
  let stats = load(KEY_STATS, {});
  let game = null;
  let selected = -1;
  let notesMode = false;
  let paused = false;
  let resumeInfo = null; // set when returning to a saved game (shows "Continue")
  let flashCells = new Set();
  let checkedWrong = new Set();

  /* ---------- Game lifecycle ---------- */
  function statFor(diff) {
    if (!stats[diff]) stats[diff] = { played: 0, won: 0, best: null, totalTime: 0, streak: 0, bestStreak: 0 };
    return stats[diff];
  }

  function gameInProgress() {
    return game && !game.done && game.values.some((v, i) => v && !game.puzzle[i]);
  }

  function newGame(difficulty) {
    if (gameInProgress()) statFor(game.difficulty).streak = 0; // abandoned game breaks the streak
    const { puzzle, solution } = S.generate(difficulty);
    game = {
      difficulty,
      puzzle,
      solution,
      values: puzzle.slice(),
      notes: new Array(81).fill(0),
      mistakes: 0,
      hints: 0,
      time: 0,
      done: false,
      lost: false,
      history: []
    };
    statFor(difficulty).played++;
    store(KEY_STATS, stats);
    selected = -1;
    notesMode = false;
    paused = false;
    checkedWrong.clear();
    $('#board').classList.remove('solved');
    saveGame();
    render();
  }

  function restartGame() {
    if (!game) return;
    game.values = game.puzzle.slice();
    game.notes = new Array(81).fill(0);
    game.mistakes = 0;
    game.hints = 0;
    game.time = 0;
    game.done = false;
    game.lost = false;
    game.history = [];
    selected = -1;
    paused = false;
    checkedWrong.clear();
    $('#board').classList.remove('solved');
    saveGame();
    render();
  }

  function saveGame() {
    if (!game) return;
    // Everything needed to resume exactly where the player left off.
    const copy = Object.assign({}, game, {
      history: game.history.slice(-200),
      selected,
      notesMode,
      savedAt: Date.now()
    });
    store(KEY_GAME, copy);
  }

  function isValidSaved(g) {
    return g && Array.isArray(g.puzzle) && g.puzzle.length === 81 && Array.isArray(g.solution) &&
      Array.isArray(g.values) && Array.isArray(g.notes) && S.DIFFICULTIES[g.difficulty];
  }

  /* ---------- Moves ---------- */
  function snapshot(cells) {
    return cells.map((i) => ({ i, v: game.values[i], n: game.notes[i] }));
  }

  function canEdit(i) {
    return game && !game.done && !paused && i >= 0 && !game.puzzle[i];
  }

  function removeNoteFromPeers(i, d, changes) {
    const bit = 1 << d;
    for (const p of S.PEERS[i]) {
      if (game.notes[p] & bit) {
        changes.push({ i: p, v: game.values[p], n: game.notes[p] });
        game.notes[p] &= ~bit;
      }
    }
  }

  function placeNumber(d) {
    const i = selected;
    if (!canEdit(i)) return;
    if (notesMode) { toggleNote(i, d); return; }
    if (game.values[i] === d) return;
    if (settings.showMistakes && game.values[i] === game.solution[i]) return; // already correct, locked

    const changes = snapshot([i]);
    game.values[i] = d;
    game.notes[i] = 0;
    checkedWrong.delete(i);
    if (settings.autoRemoveNotes) removeNoteFromPeers(i, d, changes);
    game.history.push(changes);

    if (d !== game.solution[i]) {
      if (settings.showMistakes) {
        game.mistakes++;
        buzz([40, 40, 40]);
        if (settings.mistakeLimit && game.mistakes >= MISTAKE_LIMIT) {
          lose();
          return;
        }
      }
    } else {
      buzz(10);
      flashCompletedUnits(i);
    }
    afterMove();
  }

  function toggleNote(i, d) {
    if (!canEdit(i) || game.values[i]) return;
    game.history.push(snapshot([i]));
    game.notes[i] ^= 1 << d;
    buzz(5);
    afterMove();
  }

  function erase() {
    const i = selected;
    if (!canEdit(i)) return;
    if (!game.values[i] && !game.notes[i]) return;
    if (settings.showMistakes && game.values[i] && game.values[i] === game.solution[i]) return;
    game.history.push(snapshot([i]));
    game.values[i] = 0;
    game.notes[i] = 0;
    checkedWrong.delete(i);
    afterMove();
  }

  function undo() {
    if (!game || game.done || paused) return;
    const changes = game.history.pop();
    if (!changes) { toast(t('toast.nothingToUndo')); return; }
    for (let k = changes.length - 1; k >= 0; k--) {
      const c = changes[k];
      game.values[c.i] = c.v;
      game.notes[c.i] = c.n;
    }
    selected = changes[0].i;
    afterMove();
  }

  function hint() {
    if (!game || game.done || paused) return;
    let i = selected;
    if (i < 0 || game.puzzle[i] || game.values[i] === game.solution[i]) {
      // Pick the unsolved cell with the fewest candidates (the "easiest" one).
      const correct = game.values.map((v, k) => (v === game.solution[k] ? v : 0));
      let best = -1, bestCount = 10;
      for (let k = 0; k < 81; k++) {
        if (correct[k]) continue;
        let m = S.candidates(correct, k), c = 0;
        while (m) { m &= m - 1; c++; }
        if (c < bestCount) { best = k; bestCount = c; }
      }
      i = best;
    }
    if (i < 0) return;
    const d = game.solution[i];
    const changes = snapshot([i]);
    game.values[i] = d;
    game.notes[i] = 0;
    checkedWrong.delete(i);
    if (settings.autoRemoveNotes) removeNoteFromPeers(i, d, changes);
    game.history.push(changes);
    game.hints++;
    selected = i;
    flashCompletedUnits(i);
    afterMove();
    const el = cellEls[i];
    el.classList.remove('hinted');
    void el.offsetWidth;
    el.classList.add('hinted');
  }

  function fillAllNotes() {
    if (!game || game.done || paused) return;
    const changes = [];
    for (let i = 0; i < 81; i++) {
      if (game.values[i]) continue;
      const m = S.candidates(game.values, i);
      if (m !== game.notes[i]) {
        changes.push({ i, v: game.values[i], n: game.notes[i] });
        game.notes[i] = m;
      }
    }
    if (changes.length) game.history.push(changes);
    toast(t('toast.notesFilled'));
    afterMove();
  }

  function checkBoard() {
    if (!game || game.done) return;
    checkedWrong.clear();
    let empty = 0;
    for (let i = 0; i < 81; i++) {
      if (!game.values[i]) empty++;
      else if (game.values[i] !== game.solution[i]) checkedWrong.add(i);
    }
    if (checkedWrong.size) toast(t('toast.wrong', { n: checkedWrong.size }));
    else toast(t('toast.allGood', { n: empty }));
    render();
  }

  function afterMove() {
    if (game.values.every((v, i) => v === game.solution[i])) {
      win();
      return;
    }
    saveGame();
    render();
  }

  function flashCompletedUnits(i) {
    const units = [
      (k) => S.ROW[k] === S.ROW[i],
      (k) => S.COL[k] === S.COL[i],
      (k) => S.BOX[k] === S.BOX[i]
    ];
    flashCells = new Set();
    for (const inUnit of units) {
      const cells = [];
      for (let k = 0; k < 81; k++) if (inUnit(k)) cells.push(k);
      if (cells.every((k) => game.values[k] === game.solution[k])) cells.forEach((k) => flashCells.add(k));
    }
  }

  /* ---------- End of game ---------- */
  function win() {
    game.done = true;
    selected = -1;
    const st = statFor(game.difficulty);
    const record = st.best === null || game.time < st.best;
    st.won++;
    st.totalTime += game.time;
    if (record) st.best = game.time;
    st.streak++;
    st.bestStreak = Math.max(st.bestStreak, st.streak);
    store(KEY_STATS, stats);
    saveGame();
    render();
    $('#board').classList.add('solved');
    buzz([60, 60, 120]);

    $('#end-emoji').textContent = '🎉';
    $('#end-title').textContent = t('end.solved');
    $('#end-body').innerHTML = `
      <div class="end-grid">
        <div><b>${diffLabel(game.difficulty)}</b><span>${t('level')}</span></div>
        <div><b>${fmtTime(game.time)}</b><span>${t('time')}</span></div>
        <div><b>${game.mistakes}</b><span>${t('mistakes')}</span></div>
        <div><b>${game.hints}</b><span>${t('hints')}</span></div>
      </div>
      ${record ? `<p class="badge">${t('end.newBest')}</p>` : `<p class="muted">${t('end.best', { t: fmtTime(st.best) })}</p>`}
      ${st.streak > 1 ? `<p class="muted">${t('end.streak', { n: st.streak })}</p>` : ''}`;
    $('#btn-end-retry').classList.add('hidden');
    setTimeout(() => openDialog('#dlg-end'), 900);
  }

  function lose() {
    game.done = true;
    game.lost = true;
    const st = statFor(game.difficulty);
    st.streak = 0;
    store(KEY_STATS, stats);
    saveGame();
    render();
    $('#end-emoji').textContent = '😕';
    $('#end-title').textContent = t('end.gameOver');
    $('#end-body').innerHTML = `<p>${t('end.lost', { n: MISTAKE_LIMIT })}</p>`;
    $('#btn-end-retry').classList.remove('hidden');
    openDialog('#dlg-end');
  }

  /* ---------- Rendering ---------- */
  const boardEl = $('#board');
  const cellEls = [];
  const numEls = [];

  function buildBoard() {
    for (let i = 0; i < 81; i++) {
      const el = document.createElement('div');
      el.className = `cell r${S.ROW[i]} c${S.COL[i]}`;
      el.setAttribute('role', 'gridcell');
      el.dataset.i = i;
      boardEl.appendChild(el);
      cellEls.push(el);
    }
    boardEl.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.cell');
      if (!el) return;
      selected = +el.dataset.i;
      saveGame();
      render();
    });

    const pad = $('#numpad');
    for (let d = 1; d <= 9; d++) {
      const b = document.createElement('button');
      b.className = 'num';
      b.innerHTML = `${d}<small></small>`;
      attachNumberHandlers(b, d);
      pad.appendChild(b);
      numEls.push(b);
    }
  }

  // Tap = place (or note in notes mode), long-press = toggle note.
  function attachNumberHandlers(btn, d) {
    let timer = null, longPressed = false;
    btn.addEventListener('pointerdown', () => {
      longPressed = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        longPressed = true;
        if (canEdit(selected)) toggleNote(selected, d);
      }, 450);
    });
    const cancel = () => clearTimeout(timer);
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      clearTimeout(timer);
      if (longPressed) { longPressed = false; return; }
      placeNumber(d);
    });
  }

  function render() {
    if (!game) return;
    const sel = selected;
    const selVal = sel >= 0 ? game.values[sel] : 0;

    // Rule conflicts (duplicates in a unit) are shown regardless of settings.
    const conflict = new Array(81).fill(false);
    for (let i = 0; i < 81; i++) {
      const v = game.values[i];
      if (!v) continue;
      for (const p of S.PEERS[i]) if (game.values[p] === v) { conflict[i] = true; break; }
    }

    for (let i = 0; i < 81; i++) {
      const el = cellEls[i];
      const v = game.values[i];
      const given = !!game.puzzle[i];
      const wrong = v && v !== game.solution[i] && (settings.showMistakes || checkedWrong.has(i));
      const inArea = settings.highlightArea && sel >= 0 &&
        (S.ROW[i] === S.ROW[sel] || S.COL[i] === S.COL[sel] || S.BOX[i] === S.BOX[sel]);
      const same = settings.highlightSame && selVal && v === selVal;

      el.classList.toggle('given', given);
      el.classList.toggle('selected', i === sel);
      el.classList.toggle('area', !!inArea);
      el.classList.toggle('same', !!same && i !== sel);
      el.classList.toggle('error', !!wrong);
      el.classList.toggle('conflict', conflict[i]);

      const key = v ? `v${v}` : `n${game.notes[i]}|${settings.highlightSame ? selVal : 0}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        if (v) {
          el.textContent = v;
        } else if (game.notes[i]) {
          let html = '<div class="notes">';
          for (let d = 1; d <= 9; d++) {
            const has = game.notes[i] & (1 << d);
            const hl = has && settings.highlightSame && d === selVal;
            html += `<span${hl ? ' class="hl"' : ''}>${has ? d : ''}</span>`;
          }
          el.innerHTML = html + '</div>';
        } else {
          el.textContent = '';
        }
      }
      el.setAttribute('aria-label', t('aria.cell', { r: S.ROW[i] + 1, c: S.COL[i] + 1, v: v || t('aria.empty') }));
    }

    if (flashCells.size) {
      flashCells.forEach((i) => {
        const el = cellEls[i];
        el.classList.remove('flash');
        void el.offsetWidth;
        el.classList.add('flash');
      });
      flashCells.clear();
    }

    // Number pad counters.
    const counts = new Array(10).fill(0);
    game.values.forEach((v) => { if (v) counts[v]++; });
    numEls.forEach((b, k) => {
      const d = k + 1, left = 9 - counts[d];
      b.querySelector('small').textContent = left > 0 ? left : '';
      b.setAttribute('aria-label', t('aria.number', { n: d }));
      b.classList.toggle('done', left <= 0);
      b.classList.toggle('hide', left <= 0 && settings.hideCompleted);
    });

    $('#numpad').classList.toggle('notes-mode', notesMode);
    $('#btn-notes').classList.toggle('on', notesMode);
    $('#notes-state').textContent = notesMode ? t('on') : t('off');
    $('#btn-undo').disabled = !game.history.length || game.done;

    $('#st-difficulty').textContent = diffLabel(game.difficulty);
    $('#st-mistakes').textContent = settings.showMistakes
      ? (settings.mistakeLimit ? `${game.mistakes}/${MISTAKE_LIMIT}` : game.mistakes)
      : '–';
    $('#st-hints').textContent = game.hints;
    $('#st-time').textContent = fmtTime(game.time);
    $('#pause-overlay').classList.toggle('hidden', !paused);
    $('#btn-resume').textContent = resumeInfo ? t('continue') : t('resume');
    $('#resume-info').textContent = resumeInfo
      ? `${diffLabel(game.difficulty)} · ${fmtTime(game.time)}` +
        (resumeInfo.savedAt ? ` · ${t('savedAgo', { ago: timeAgo(resumeInfo.savedAt) })}` : '')
      : '';
    boardEl.style.visibility = paused ? 'hidden' : '';
    $$('.diff').forEach((b) => b.classList.toggle('current', b.dataset.diff === game.difficulty));
  }

  function fmtTime(s) {
    if (s === null || s === undefined) return '–';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function timeAgo(ts) {
    const min = Math.round((Date.now() - ts) / 60000);
    if (min < 1) return t('ago.now');
    if (min < 60) return t('ago.min', { n: min });
    const h = Math.round(min / 60);
    if (h < 24) return t('ago.hour', { n: h });
    return t('ago.day', { n: Math.round(h / 24) });
  }

  /* ---------- Timer & pause ---------- */
  function anyDialogOpen() { return $$('dialog').some((d) => d.open); }

  setInterval(() => {
    if (!game || game.done || paused || document.hidden || anyDialogOpen()) return;
    game.time++;
    $('#st-time').textContent = fmtTime(game.time);
    saveGame();
  }, 1000);

  function toggleNotesMode() {
    notesMode = !notesMode;
    saveGame();
    render();
  }

  function setPaused(p) {
    if (!game || game.done) return;
    paused = p;
    saveGame();
    render();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      saveGame();
      if (game && !game.done) setPaused(true);
    }
  });
  window.addEventListener('pagehide', saveGame);
  window.addEventListener('beforeunload', saveGame);

  /* ---------- Dialogs ---------- */
  function openDialog(sel) {
    $$('dialog').forEach((d) => { if (d.open) d.close(); });
    const dlg = $(sel);
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }
  function closeDialog(dlg) {
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  }
  $$('dialog').forEach((dlg) => {
    // Tap outside the sheet closes it (except end-of-game dialog).
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg && dlg.id !== 'dlg-end') closeDialog(dlg);
    });
    dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeDialog(dlg)));
  });

  function renderStats() {
    const rows = Object.keys(S.DIFFICULTIES).map((d) => {
      const st = statFor(d);
      const rate = st.played ? Math.round((st.won / st.played) * 100) + '%' : '–';
      const avg = st.won ? fmtTime(Math.round(st.totalTime / st.won)) : '–';
      return `<tr><td><b>${diffLabel(d)}</b></td><td>${st.won}/${st.played}</td><td>${rate}</td>
        <td>${fmtTime(st.best)}</td><td>${avg}</td><td>${st.streak} <span class="muted">(${st.bestStreak})</span></td></tr>`;
    }).join('');
    $('#stats-body').innerHTML = `<table class="stats-table">
      <thead><tr><th>${t('level')}</th><th>${t('stats.won')}</th><th>${t('stats.rate')}</th><th>${t('stats.best')}</th><th>${t('stats.avg')}</th><th>${t('stats.streak')}</th></tr></thead>
      <tbody>${rows}</tbody></table>`;
  }

  /* ---------- Settings ---------- */
  function applyTheme() {
    const dark = settings.theme === 'dark' ||
      (settings.theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $$('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#14161c' : '#f5f6fa'));
  }

  function applyLanguage() {
    L.setLang(settings.language);
    L.apply();
    const sel = $('#set-language');
    sel.innerHTML = `<option value="auto">${t('lang.auto')}</option>` +
      Object.entries(L.LANGS).map(([code, name]) => `<option value="${code}">${name}</option>`).join('');
    sel.value = settings.language;
    if ($('#dlg-stats').open) renderStats();
  }

  function applySettings() {
    applyLanguage();
    applyTheme();
    document.body.classList.toggle('no-timer', !settings.showTimer);
    render();
  }

  function bindSettings() {
    $('#set-language').addEventListener('change', (e) => {
      settings.language = e.target.value;
      store(KEY_SETTINGS, settings);
      applySettings();
    });
    $('#set-theme').value = settings.theme;
    $('#set-theme').addEventListener('change', (e) => {
      settings.theme = e.target.value;
      store(KEY_SETTINGS, settings);
      applySettings();
    });
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      const input = $(`#set-${k}`);
      if (!input || input.type !== 'checkbox') return;
      input.checked = !!settings[k];
      input.addEventListener('change', () => {
        settings[k] = input.checked;
        store(KEY_SETTINGS, settings);
        applySettings();
      });
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
  }

  /* ---------- Misc helpers ---------- */
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
  }

  function buzz(pattern) {
    if (settings.vibrate && navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (e) { /* ignore */ }
    }
  }

  function confirmAbandon() {
    return !gameInProgress() || window.confirm(t('confirm.new'));
  }

  /* ---------- Wiring ---------- */
  function bindControls() {
    $('#btn-menu').addEventListener('click', () => openDialog('#dlg-menu'));
    $('#btn-settings').addEventListener('click', () => openDialog('#dlg-settings'));
    $('#btn-undo').addEventListener('click', undo);
    $('#btn-erase').addEventListener('click', erase);
    $('#btn-hint').addEventListener('click', hint);
    $('#btn-notes').addEventListener('click', toggleNotesMode);
    $('#btn-pause').addEventListener('click', () => setPaused(!paused));
    $('#btn-resume').addEventListener('click', () => {
      resumeInfo = null;
      setPaused(false);
    });

    $$('.diff').forEach((b) => b.addEventListener('click', () => {
      if (!confirmAbandon()) return;
      closeDialog($('#dlg-menu'));
      newGame(b.dataset.diff);
    }));
    $('#btn-restart').addEventListener('click', () => {
      if (gameInProgress() && !window.confirm(t('confirm.restart'))) return;
      closeDialog($('#dlg-menu'));
      restartGame();
    });
    $('#btn-check').addEventListener('click', () => { closeDialog($('#dlg-menu')); checkBoard(); });
    $('#btn-autonotes').addEventListener('click', () => { closeDialog($('#dlg-menu')); fillAllNotes(); });
    $('#btn-stats').addEventListener('click', () => { renderStats(); openDialog('#dlg-stats'); });
    $('#btn-help').addEventListener('click', () => openDialog('#dlg-help'));
    $('#btn-install').addEventListener('click', () => {
      if (deferredInstall) {
        closeDialog($('#dlg-menu'));
        deferredInstall.prompt();
        deferredInstall.userChoice.finally(() => { deferredInstall = null; updateInstallButton(); });
      } else {
        openDialog('#dlg-install');
      }
    });
    // After the first-visit help is closed, follow up with the install hint.
    $('#dlg-help').addEventListener('close', () => setTimeout(maybeShowInstallHint, 250));
    $('#dlg-install').addEventListener('close', () => store(KEY_INSTALL_HINT, true));
    $('#btn-reset-stats').addEventListener('click', () => {
      if (!window.confirm(t('confirm.resetStats'))) return;
      stats = {};
      store(KEY_STATS, stats);
      renderStats();
    });
    $('#btn-end-new').addEventListener('click', () => {
      closeDialog($('#dlg-end'));
      openDialog('#dlg-menu');
    });
    $('#btn-end-retry').addEventListener('click', () => {
      closeDialog($('#dlg-end'));
      statFor(game.difficulty).played++;
      store(KEY_STATS, stats);
      restartGame();
    });

    document.addEventListener('keydown', (e) => {
      if (anyDialogOpen() || e.ctrlKey && e.key !== 'z' || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k >= '1' && k <= '9') { placeNumber(+k); e.preventDefault(); return; }
      if (k === 'Backspace' || k === 'Delete' || k === '0') { erase(); e.preventDefault(); return; }
      const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
      if (moves[k] !== undefined) {
        e.preventDefault();
        if (selected < 0) { selected = 40; render(); return; }
        const r = S.ROW[selected], c = S.COL[selected];
        if (k === 'ArrowUp') selected = ((r + 8) % 9) * 9 + c;
        if (k === 'ArrowDown') selected = ((r + 1) % 9) * 9 + c;
        if (k === 'ArrowLeft') selected = r * 9 + (c + 8) % 9;
        if (k === 'ArrowRight') selected = r * 9 + (c + 1) % 9;
        render();
        return;
      }
      const lower = k.toLowerCase();
      if (lower === 'n') toggleNotesMode();
      else if (lower === 'z') undo();
      else if (lower === 'h') hint();
      else if (lower === 'p' || k === ' ') { e.preventDefault(); setPaused(!paused); }
    });
  }

  /* ---------- Install (Home Screen) ---------- */
  const KEY_INSTALL_HINT = 'sudoku4u.installHintSeen';
  let deferredInstall = null; // Android/desktop Chrome install prompt

  function isStandalone() {
    return window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches;
  }

  function isIOS() {
    const ua = navigator.userAgent;
    // iPadOS 13+ reports itself as a Mac, but has a touch screen.
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }

  function updateInstallButton() {
    const canInstall = !isStandalone() && (isIOS() || deferredInstall);
    $('#btn-install').classList.toggle('hidden', !canInstall);
  }

  // iOS never offers to install a web app by itself, so explain it once.
  function maybeShowInstallHint() {
    if (!isIOS() || isStandalone() || load(KEY_INSTALL_HINT, false) || anyDialogOpen()) return;
    openDialog('#dlg-install');
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    updateInstallButton();
  });
  window.addEventListener('appinstalled', () => { deferredInstall = null; updateInstallButton(); });

  /* ---------- Boot ---------- */
  function init() {
    buildBoard();
    bindSettings();
    bindControls();
    const saved = load(KEY_GAME, null);
    if (isValidSaved(saved)) {
      const { selected: sel, notesMode: nm, savedAt } = saved;
      delete saved.selected; delete saved.notesMode; delete saved.savedAt;
      game = Object.assign({ history: [], mistakes: 0, hints: 0, time: 0, done: false, lost: false }, saved);
      selected = Number.isInteger(sel) && sel >= -1 && sel < 81 ? sel : -1;
      notesMode = !!nm;
      if (game.done && !game.lost) $('#board').classList.add('solved');
      if (!game.done && gameInProgress()) {
        // Coming back to an unfinished game: start paused so no time is lost
        // until the player is ready, and show what they are returning to.
        paused = true;
        resumeInfo = { savedAt };
      }
      applySettings();
      if (game.done) setTimeout(() => openDialog('#dlg-menu'), 300);
    } else {
      newGame('easy');
      applySettings();
      if (!load('sudoku4u.seenHelp', false)) {
        store('sudoku4u.seenHelp', true);
        openDialog('#dlg-help');
      }
    }

    updateInstallButton();
    setTimeout(maybeShowInstallHint, 600);

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline support unavailable */ });
    }
  }

  init();
})();

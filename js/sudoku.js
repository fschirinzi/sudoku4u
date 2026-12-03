/* Sudoku engine: solver, uniqueness check and puzzle generator.
 * Grids are flat arrays of 81 numbers, 0 = empty. */
(function (global) {
  'use strict';

  const ROW = [], COL = [], BOX = [], PEERS = [];
  for (let i = 0; i < 81; i++) {
    ROW[i] = Math.floor(i / 9);
    COL[i] = i % 9;
    BOX[i] = Math.floor(ROW[i] / 3) * 3 + Math.floor(COL[i] / 3);
  }
  for (let i = 0; i < 81; i++) {
    const p = [];
    for (let j = 0; j < 81; j++) {
      if (i !== j && (ROW[i] === ROW[j] || COL[i] === COL[j] || BOX[i] === BOX[j])) p.push(j);
    }
    PEERS[i] = p;
  }

  const ALL = 0x3fe; // bits 1..9
  const popcount = (m) => { let c = 0; while (m) { m &= m - 1; c++; } return c; };

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* Bitmask candidate of a cell given the current grid. */
  function candidates(grid, i) {
    let used = 0;
    const p = PEERS[i];
    for (let k = 0; k < p.length; k++) used |= 1 << grid[p[k]];
    return ALL & ~used;
  }

  /* Counts solutions up to `limit`. If `randomize`, digits are tried in random
   * order and the first solution is written to `out`. */
  function solve(grid, limit, randomize, out) {
    const g = grid.slice();
    const rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
    for (let i = 0; i < 81; i++) {
      const v = g[i];
      if (v) {
        const b = 1 << v;
        if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & b) return 0; // invalid grid
        rows[ROW[i]] |= b; cols[COL[i]] |= b; boxes[BOX[i]] |= b;
      }
    }
    let count = 0;
    const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];

    function rec() {
      // Pick empty cell with fewest candidates (MRV).
      let best = -1, bestMask = 0, bestCount = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ALL & ~(rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]);
        const c = popcount(m);
        if (c < bestCount) {
          best = i; bestMask = m; bestCount = c;
          if (c <= 1) break;
        }
      }
      if (best === -1) {
        count++;
        if (out && count === 1) for (let i = 0; i < 81; i++) out[i] = g[i];
        return count >= limit;
      }
      if (bestCount === 0) return false;
      const order = randomize ? shuffle(digits.slice()) : digits;
      const r = ROW[best], c = COL[best], bx = BOX[best];
      for (let k = 0; k < 9; k++) {
        const d = order[k], b = 1 << d;
        if (!(bestMask & b)) continue;
        g[best] = d; rows[r] |= b; cols[c] |= b; boxes[bx] |= b;
        const stop = rec();
        g[best] = 0; rows[r] &= ~b; cols[c] &= ~b; boxes[bx] &= ~b;
        if (stop) return true;
      }
      return false;
    }
    rec();
    return count;
  }

  function countSolutions(grid, limit) { return solve(grid, limit || 2, false, null); }

  function solution(grid) {
    const out = new Array(81).fill(0);
    return solve(grid, 1, false, out) ? out : null;
  }

  function randomFilledGrid() {
    const out = new Array(81).fill(0);
    solve(new Array(81).fill(0), 1, true, out);
    return out;
  }

  // Target number of givens per difficulty.
  const DIFFICULTIES = {
    easy:   { label: 'Easy',   clues: 40 },
    medium: { label: 'Medium', clues: 33 },
    hard:   { label: 'Hard',   clues: 28 },
    expert: { label: 'Expert', clues: 23 }
  };

  /* Generates a puzzle with a unique solution. Removes cells in symmetric pairs
   * until the target clue count is reached or no further removal keeps the
   * solution unique. Tries a few times to get close to the target. */
  function generate(difficulty) {
    const target = (DIFFICULTIES[difficulty] || DIFFICULTIES.medium).clues;
    let best = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const sol = randomFilledGrid();
      const puzzle = sol.slice();
      let clues = 81;
      const cells = shuffle([...Array(41).keys()]); // 0..40, cell 40 is the center
      for (const i of cells) {
        if (clues <= target) break;
        const j = 80 - i;
        const removed = [];
        if (puzzle[i]) removed.push(i);
        if (j !== i && puzzle[j]) removed.push(j);
        if (!removed.length || clues - removed.length < target - 1) continue;
        const saved = removed.map((k) => puzzle[k]);
        removed.forEach((k) => { puzzle[k] = 0; });
        if (countSolutions(puzzle, 2) !== 1) {
          removed.forEach((k, n) => { puzzle[k] = saved[n]; });
        } else {
          clues -= removed.length;
        }
      }
      if (!best || clues < best.clues) best = { puzzle, solution: sol, clues };
      if (clues <= target) break;
    }
    return { puzzle: best.puzzle, solution: best.solution };
  }

  global.Sudoku = { ROW, COL, BOX, PEERS, DIFFICULTIES, candidates, countSolutions, solution, generate };
})(typeof window !== 'undefined' ? window : globalThis);

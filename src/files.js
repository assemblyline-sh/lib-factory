/**
 * Workpiece movement between station bins.
 *
 * A bin level holds workpieces or sub-bins, never both. A workpiece is a
 * non-dot directory carrying a `pointer.json`. A sub-bin carries a `bin.json`
 * (factoryPaths.js writes it). Bins move whole workpieces, never loose files.
 *
 * Every reader here stays exact, because this module decides what MOVES. It
 * reaches the answer by looking at as few folders as it can, not by trusting
 * the rule above:
 *   - hasWorkpiece()      stops at the first workpiece
 *   - listWorkpieceBatch() sorts the names, then stops once it has `limit`
 *   - listWorkpieces()    looks at every folder, for callers that need all
 *
 * al-control's probe does trust the rule, because a wrong answer there is a
 * wrong number on a screen. A wrong answer here would move a sub-bin.
 */

import fs from 'node:fs';
import path from 'node:path';

/**
 * True when dir is a workpiece: a directory holding a `pointer.json`. Sub-bins
 * (e.g. `output/extract/`) hold workpieces but carry no pointer themselves.
 *
 * @param {string} dir
 * @returns {boolean}
 */
export function isWorkpieceDir(dir) {
  return fs.existsSync(path.join(dir, 'pointer.json'));
}

/**
 * True when dir is a sub-bin: a directory holding a `bin.json`.
 *
 * An empty sub-bin holds no evidence of what it is, so the marker is the only
 * way to tell it from a folder left behind by accident.
 *
 * @param {string} dir
 * @returns {boolean}
 */
export function isSubBinDir(dir) {
  return fs.existsSync(path.join(dir, 'bin.json'));
}

/**
 * The candidate folder names directly inside bin_dir, unsorted. Dot folders
 * and loose files are left out. Empty when the bin doesn't exist.
 *
 * @param {string} bin_dir
 * @returns {string[]}
 */
function childDirNames(bin_dir) {
  try {
    return fs
      .readdirSync(bin_dir, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('.'))
      .map(d => d.name);
  } catch {
    return [];
  }
}

/**
 * Names of the workpieces directly inside bin_dir, sorted. Empty when the bin
 * doesn't exist.
 *
 * @param {string} bin_dir
 * @returns {string[]}
 */
export function listWorkpieces(bin_dir) {
  return childDirNames(bin_dir)
    .filter(name => isWorkpieceDir(path.join(bin_dir, name)))
    .sort();
}

/**
 * The first `limit` workpieces in bin_dir, in name order.
 *
 * Same answer as `listWorkpieces(bin_dir).slice(0, limit)`, at a fraction of
 * the cost. Sorting names is CPU only. Testing a folder costs a stat, so it
 * stops as soon as it has `limit` of them. A station taking a batch of 1,000
 * from a bin of 177,323 makes about 1,000 stats, not 177,323.
 *
 * @param {string} bin_dir
 * @param {number} limit
 * @returns {string[]}
 */
export function listWorkpieceBatch(bin_dir, limit) {
  if (limit <= 0) return [];
  const names = childDirNames(bin_dir).sort();
  const found = [];
  for (const name of names) {
    if (isWorkpieceDir(path.join(bin_dir, name))) found.push(name);
    if (found.length === limit) break;
  }
  return found;
}

/**
 * True when bin_dir holds at least one workpiece. Stops at the first one.
 *
 * This answers the bin-watcher's only question. listWorkpieces() would stat
 * every folder in the bin to answer it, and an input bin can hold 180,000 of
 * them: 7.3 s a call, against a 10 s watch interval. Stopping at the first
 * hit costs one readdir.
 *
 * @param {string} bin_dir
 * @returns {boolean}
 */
export function hasWorkpiece(bin_dir) {
  for (const name of childDirNames(bin_dir)) {
    if (isWorkpieceDir(path.join(bin_dir, name))) return true;
  }
  return false;
}

/**
 * Recursively merge src directory into dst, then remove src.
 * Files in src are moved into dst; subdirectories are merged recursively.
 */
function mergeDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      mergeDir(s, d);
    } else {
      fs.renameSync(s, d);
    }
  }
  fs.rmSync(src, { recursive: true });
}

/**
 * Move one workpiece folder: a rename, or a merge when `dst` already exists.
 *
 * @param {string} src
 * @param {string} dst
 */
export function moveWorkpiece(src, dst) {
  if (fs.existsSync(dst)) {
    mergeDir(src, dst);
  } else {
    fs.renameSync(src, dst);
  }
}

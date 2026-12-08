/**
 * Workpiece movement between station bins.
 *
 * A workpiece is a non-dot directory carrying a `pointer.json`. Bins move
 * whole workpieces, never loose files. The conveyor picks what it moves with
 * listWorkpieces(). The bin-watcher only asks whether a bin holds work, so it
 * uses hasWorkpiece(). Both apply the same test to a folder, so the watcher
 * still triggers on exactly what the conveyor moves.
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
 * Names of the workpieces directly inside bin_dir, sorted. Empty when the bin
 * doesn't exist.
 *
 * @param {string} bin_dir
 * @returns {string[]}
 */
export function listWorkpieces(bin_dir) {
  if (!fs.existsSync(bin_dir)) return [];
  return fs
    .readdirSync(bin_dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && isWorkpieceDir(path.join(bin_dir, d.name)))
    .map(d => d.name)
    .sort();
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
  if (!fs.existsSync(bin_dir)) return false;
  for (const d of fs.readdirSync(bin_dir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    if (isWorkpieceDir(path.join(bin_dir, d.name))) return true;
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

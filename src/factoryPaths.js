/**
 * Standard factory repo path conventions.
 *
 * Everything the runtime writes lives in `.factory/` at the factory root (gitignored, not
 * synced):
 *   .factory/factory.json                — the definitions the session read at start
 *   .factory/stations/{station}/{type}/  — assembly-line station bins
 *   .factory/work_records/{id}/          — per-run copies of what a run attached
 *   .factory/runs/{CODE}.json            — output of `factory stations run`
 * `temp/` is the factory's own scratch: the lib never writes there.
 *
 * All directories auto-create on first access.
 */

import path from 'node:path';
import fs from 'node:fs';

/** The runtime folder, relative to the factory root. */
export const FACTORY_DIR = '.factory';

const BASE = process.cwd();
const STATIONS = path.join(BASE, FACTORY_DIR, 'stations');
const WORK_RECORDS = path.join(BASE, FACTORY_DIR, 'work_records');

/**
 * True when `dir` holds no file, at any depth (only folders, or nothing).
 *
 * @param {string} dir
 * @returns {boolean}
 */
function holdsNoFile(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .every((e) => e.isDirectory() && holdsNoFile(path.join(dir, e.name)));
}

/**
 * Move the runtime folders from where lib-factory before 0.52 kept them: `temp/stations` and
 * `temp/work_records` into `.factory/`. A rename on one disk copies nothing and loses nothing.
 * When `.factory/` already has the folder (a station module that calls `bin()` when it loads
 * makes empty station folders), each entry moves into it whose place is free or holds no
 * file; an entry whose place holds files stays, with a warning.
 *
 * Called by the factory session's entry points (`startBinWatcher`, `startIntakeWatcher`,
 * `startFactory`) and the `factory` command, never on import: a test or a script that imports
 * the lib in a factory moves nothing. Goes once every factory has started on 0.52 (simplify 9,
 * contract).
 *
 * @param {string} [root] - Factory repo root
 * @returns {string[]} The entries moved, relative to the factory root (`temp/stations`, or
 *   `temp/stations/EM1` when merged)
 */
export function moveOldRuntimeFolders(root = process.cwd()) {
  const moved = [];
  for (const name of ['stations', 'work_records']) {
    const from = path.join(root, 'temp', name);
    const to = path.join(root, FACTORY_DIR, name);
    if (!fs.existsSync(from)) continue;
    if (!fs.existsSync(to)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      moved.push(`temp/${name}`);
      continue;
    }
    for (const entry of fs.readdirSync(from)) {
      const target = path.join(to, entry);
      if (fs.existsSync(target)) {
        if (!fs.statSync(target).isDirectory() || !holdsNoFile(target)) {
          console.warn(`[Factory] Both temp/${name}/${entry} and ${FACTORY_DIR}/${name}/${entry} hold files; ${FACTORY_DIR}/${name}/${entry} is used. Move what temp/${name}/${entry} holds by hand.`);
          continue;
        }
        fs.rmSync(target, { recursive: true });
      }
      fs.renameSync(path.join(from, entry), target);
      moved.push(`temp/${name}/${entry}`);
    }
    if (fs.readdirSync(from).length === 0) fs.rmdirSync(from);
  }
  for (const entry of moved) console.log(`[Factory] Moved ${entry} into ${FACTORY_DIR}/`);
  return moved;
}

/**
 * Mark a sub-bin folder with `bin.json`.
 *
 * A bin level holds workpieces or sub-bins, never both. A workpiece carries
 * `pointer.json`. A sub-bin carries this. A reader can then tell what a whole
 * level holds from one folder, instead of one stat per folder.
 *
 * The marker matters most for an empty sub-bin. An empty folder holds no
 * evidence of what it is, so nothing else separates it from a folder left
 * behind by accident.
 *
 * It writes only when the file is missing, so repeat calls leave the folder's
 * mtime alone. The conveyor's settle check reads workpiece folders, not bins,
 * so this cannot delay a move.
 *
 * @param {string} dir - the sub-bin folder
 * @param {string} name - its own name, e.g. 'invoices'
 */
function markSubBin(dir, name) {
  const marker = path.join(dir, 'bin.json');
  if (fs.existsSync(marker)) return;
  fs.writeFileSync(marker, `${JSON.stringify({ sub_bin: name, created_at: new Date().toISOString() }, null, 2)}\n`);
}

/**
 * Resolve an assembly-line station bin path.
 *
 * One segment is the bin itself (`output`). More than one means the last is a
 * sub-bin (`output`, `invoices`), and it gets a `bin.json`.
 *
 * @param {string} station - Process short code (e.g. 'HI1', 'CP1', 'ZP1')
 * @param {...string} segments - Lifecycle phase ('input', 'doing', 'output', 'done', 'failed'), then an optional sub-bin
 * @returns {string} Absolute path to the bin directory (auto-created)
 */
export function bin(station, ...segments) {
  const dir = path.join(STATIONS, station, ...segments);
  fs.mkdirSync(dir, { recursive: true });
  if (segments.length > 1) markSubBin(dir, segments[segments.length - 1]);
  return dir;
}

/**
 * The folder that holds every station's folder (not created).
 *
 * @returns {string} Absolute path
 */
export function stationsDir() {
  return STATIONS;
}

/**
 * Resolve a per-work-record scratch directory.
 *
 * @param {string} work_record_id - Work record ID (e.g. 'wr_abc123')
 * @returns {string} Absolute path to the scratch directory (auto-created)
 */
export function workRecordDir(work_record_id) {
  const dir = path.join(WORK_RECORDS, work_record_id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Resolve a file path inside a work record's scratch directory.
 *
 * @param {string} work_record_id - Work record ID
 * @param {string} filename - File name
 * @returns {string} Absolute path to the file
 */
export function workRecordFile(work_record_id, filename) {
  return path.join(workRecordDir(work_record_id), filename);
}

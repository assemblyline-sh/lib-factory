#!/usr/bin/env node
// @ts-check
/**
 * One-off, for simplify stage 6 (docs/wip/simplify/6-lib-owns-intake.md). Delete it with that
 * WIP. Run from a factory repo's root, with the line head stopped:
 *
 *   node ~/ec2code/assemblyline/lib/lib-factory/scripts/migrate-intake-registry.js <CODE> \
 *     --key <field | template> [--from <file>] [--id-from-key] [--dry-run]
 *
 * Rewrites `.factory/stations/<CODE>/intake-registry.jsonl` (`temp/stations/` before lib-factory
 * 0.52), or `--from`, a file in the same folder such as `mail-registry.jsonl`, to the lines
 * `ctx.seed` keeps:
 * `{ workpiece_id, dedup_key, seeded_at }`, plus `reason` when no workpiece was made.
 *
 *   --key message_id               the old line's field becomes dedup_key
 *   --key '{repo}#{issue_number}'  a template, for a key built from several fields
 *
 * srga MI0's `mail-registry.jsonl` holds more than intake: `--id-from-key` names a line with
 * `outcome: 'seeded'` and no `workpiece_id` by its key; its last `{ cursor }` line becomes
 * `cursor.json`; its upload lines (`mail_attachment_id`) are dropped.
 *
 * `seeded_at` comes from `seeded_at`, `registered_at` or `recorded_at`; `reason` from `reason`,
 * `why` or `outcome`. A key that appears twice keeps its first line (SI0 had a line per PDF of
 * one email). The old file is kept as `<file>.bak`. Refuses a line without the key's fields,
 * a file already migrated, and a `.bak` already there. Checks the new line count is the old
 * one less the repeats.
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dry_run = args.includes('--dry-run');
/** @param {string} name */
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const code = args[0];
const key = flag('--key');
if (!code || code.startsWith('--') || !key) {
  console.error('Usage: migrate-intake-registry.js <CODE> --key <field | template> [--from <file>] [--dry-run]');
  process.exit(1);
}

const id_from_key = args.includes('--id-from-key');
const stations = ['.factory', 'temp'].map((d) => path.join(process.cwd(), d, 'stations')).find((d) => fs.existsSync(d));
if (!stations) throw new Error('No .factory/stations or temp/stations here: run it from a factory repo root');
const dir = path.join(stations, code);
const from = path.join(dir, flag('--from') ?? 'intake-registry.jsonl');
const to = path.join(dir, 'intake-registry.jsonl');
if (!fs.existsSync(from)) throw new Error(`No ${from}`);
if (fs.existsSync(`${from}.bak`)) throw new Error(`${from}.bak is there already: migrated before?`);
if (from !== to && fs.existsSync(to)) throw new Error(`${to} is there already`);

/** @param {Record<string, any>} line */
const dedupKey = (line) => {
  const fields = key.includes('{') ? [...key.matchAll(/\{(\w+)\}/g)].map((m) => m[1]) : [key];
  for (const field of fields) {
    if (line[field] === undefined || line[field] === null || line[field] === '') {
      throw new Error(`A line has no ${field}: ${JSON.stringify(line)}`);
    }
  }
  return key.includes('{') ? key.replace(/\{(\w+)\}/g, (_, f) => String(line[f])) : String(line[key]);
};

const texts = fs.readFileSync(from, 'utf8').split('\n').filter((t) => t.trim());
/** @type {Record<string, any>[]} */
const old = [];
let unparsable = 0;
for (const text of texts) {
  try {
    old.push(JSON.parse(text));
  } catch {
    unparsable += 1;
  }
}
if (old.length > 0 && old.every((l) => 'dedup_key' in l)) throw new Error(`${from} is migrated already`);

/** @type {Map<string, Record<string, any>>} */
const lines = new Map();
let cursor = null;
let dropped = 0;
for (const line of old) {
  if (id_from_key && line.cursor) {
    cursor = line.cursor;
    dropped += 1;
    continue;
  }
  if (id_from_key && line.mail_attachment_id) {
    dropped += 1;
    continue;
  }
  const dedup_key = dedupKey(line);
  if (lines.has(dedup_key)) continue;
  const workpiece_id = line.workpiece_id ?? (id_from_key && line.outcome === 'seeded' ? dedup_key : null);
  const seeded_at = line.seeded_at ?? line.registered_at ?? line.recorded_at;
  if (!seeded_at) throw new Error(`A line has no time: ${JSON.stringify(line)}`);
  const reason = workpiece_id === null ? (line.reason ?? line.why ?? line.outcome ?? 'skipped') : undefined;
  lines.set(dedup_key, reason === undefined ? { workpiece_id, dedup_key, seeded_at } : { workpiece_id, dedup_key, seeded_at, reason });
}

const repeats = old.length - dropped - lines.size;
const out = [...lines.values()];
if (out.length + repeats + dropped !== old.length || out.some((l) => !l.dedup_key)) throw new Error('Line check failed');

const seeded = out.filter((l) => l.workpiece_id).length;
console.log(`${code}: ${old.length} lines → ${out.length} (${seeded} workpieces, ${out.length - seeded} skips, ${repeats} repeated keys dropped, ${dropped} cursor and upload lines dropped, ${unparsable} unparsable skipped)`);
if (cursor) console.log(`  cursor: ${JSON.stringify(cursor)}`);
for (const line of out.slice(0, 2)) console.log(`  ${JSON.stringify(line)}`);
if (dry_run) {
  console.log('Dry run: nothing written');
  process.exit(0);
}

fs.renameSync(from, `${from}.bak`);
fs.writeFileSync(to, out.map((l) => JSON.stringify(l)).join('\n') + '\n');
if (cursor) fs.writeFileSync(path.join(dir, 'cursor.json'), JSON.stringify(cursor, null, 2));
console.log(`Wrote ${to}; the old file is ${path.basename(from)}.bak`);

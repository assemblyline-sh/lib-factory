// @ts-check

/**
 * @fileoverview
 * A station's declared outputs and the checks that keep them true. A station lists every bin it
 * writes, each `conveyor` (a station takes from it) or `end` (work finishes there), with a line
 * on what it holds. The factory session runs `checkOutputs` on its definitions before it starts
 * and refuses to start on any problem; the Orchestrator runs it when a station is saved. No
 * import here, so the Orchestrator can load it without the runtime.
 */

/**
 * @typedef {object} Output
 * @property {string} bin - `output`, or `output/<sub_bin>`
 * @property {'conveyor' | 'end'} type - `conveyor`: a station takes from it; `end`: none does
 * @property {string} description - What the bin holds, in a line
 */

/**
 * The fields of a station the checks read.
 *
 * @typedef {object} StationBins
 * @property {string} short_code
 * @property {Output[] | null} [outputs] - `null`: not declared yet, so the checks skip it
 * @property {{ from: string | string[] } | null} [conveyor]
 */

/**
 * One problem. `rule` is `shape` (the list itself is wrong), `undeclared` (a station takes from
 * a bin its writer doesn't list), `unread` (a `conveyor` bin no station takes from) or `read_end`
 * (an `end` bin a station takes from).
 *
 * @typedef {{ rule: 'shape' | 'undeclared' | 'unread' | 'read_end', station: string, bin: string, message: string }} OutputProblem
 */

export const SUB_BIN = /^[A-Za-z0-9_-]+$/;
const OUTPUT_BIN = /^output(\/[A-Za-z0-9_-]+)?$/;
const TYPES = ['conveyor', 'end'];

/**
 * Problems with one station's `outputs` on its own: each entry's fields, duplicates, and
 * `output` listed next to `output/<x>` (a bin level holds workpieces or sub-bins, never both).
 * `undefined` and `null` have none.
 *
 * @param {unknown} outputs
 * @returns {string[]}
 */
export function outputsShapeProblems(outputs) {
  if (outputs === undefined || outputs === null) return [];
  if (!Array.isArray(outputs)) {
    return ['outputs must be a list: [{ "bin": "output/<name>", "type": "conveyor" | "end", "description": "…" }]'];
  }
  const problems = [];
  const seen = new Set();
  for (const [i, entry] of outputs.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      problems.push(`outputs[${i}] must be an object with bin, type and description`);
      continue;
    }
    const extra = Object.keys(entry).filter((k) => !['bin', 'type', 'description'].includes(k));
    if (extra.length > 0) problems.push(`outputs[${i}] has unknown field(s): ${extra.join(', ')}`);
    if (typeof entry.bin !== 'string' || !OUTPUT_BIN.test(entry.bin)) {
      problems.push(`outputs[${i}].bin: ${JSON.stringify(entry.bin)} is not "output" or "output/<name>" (letters, digits, _ and -)`);
    } else if (seen.has(entry.bin)) {
      problems.push(`outputs lists ${entry.bin} twice`);
    } else {
      seen.add(entry.bin);
    }
    if (!TYPES.includes(entry.type)) {
      problems.push(`outputs[${i}].type: ${JSON.stringify(entry.type)} is not "conveyor" or "end"`);
    }
    if (typeof entry.description !== 'string' || !entry.description.trim()) {
      problems.push(`outputs[${i}].description is required: what ${entry.bin ?? 'the bin'} holds, in a line`);
    }
  }
  if (seen.has('output') && seen.size > 1) {
    problems.push('outputs lists output and output/<name>: a bin level holds workpieces or sub-bins, never both');
  }
  return problems;
}

/**
 * Check the stations at one location against each other. Every station a factory session
 * runs is at its location, and a station can only take from a bin on its own host, so one
 * location's stations are the whole picture. Stations whose `outputs` is null are skipped as
 * writers; they still count as readers.
 *
 * @param {StationBins[]} stations
 * @returns {OutputProblem[]}
 */
export function checkOutputs(stations) {
  /** @type {OutputProblem[]} */
  const problems = [];

  /** Bins some station takes from, `<CODE>/<bin>` → the readers' codes */
  /** @type {Map<string, string[]>} */
  const readers = new Map();
  for (const s of stations) {
    for (const from of [s.conveyor?.from ?? []].flat()) {
      readers.set(from, [...(readers.get(from) ?? []), s.short_code]);
    }
  }

  /** Declared bins, `<CODE>/<bin>` → the entry */
  /** @type {Map<string, Output>} */
  const declared = new Map();
  /** @type {Set<string>} */
  const declaring = new Set();
  for (const s of stations) {
    if (s.outputs === null || s.outputs === undefined) continue;
    const shape = outputsShapeProblems(s.outputs);
    for (const message of shape) problems.push({ rule: 'shape', station: s.short_code, bin: '', message: `${s.short_code}: ${message}` });
    if (shape.length > 0) continue;
    declaring.add(s.short_code);
    for (const o of s.outputs) declared.set(`${s.short_code}/${o.bin}`, o);
  }

  for (const [full_bin, output] of declared) {
    const station = full_bin.split('/')[0];
    const read_by = readers.get(full_bin) ?? [];
    if (output.type === 'conveyor' && read_by.length === 0) {
      problems.push({ rule: 'unread', station, bin: full_bin, message: `${full_bin} is a conveyor bin, but no station takes from it` });
    }
    if (output.type === 'end' && read_by.length > 0) {
      problems.push({ rule: 'read_end', station, bin: full_bin, message: `${full_bin} is an end bin, but ${read_by.join(', ')} take${read_by.length === 1 ? 's' : ''} from it` });
    }
  }

  for (const [full_bin, read_by] of readers) {
    const writer = full_bin.split('/')[0];
    if (!declaring.has(writer) || declared.has(full_bin)) continue;
    for (const reader of read_by) {
      problems.push({ rule: 'undeclared', station: reader, bin: full_bin, message: `${reader} takes from ${full_bin}, which ${writer} doesn't list in its outputs` });
    }
  }

  return problems;
}

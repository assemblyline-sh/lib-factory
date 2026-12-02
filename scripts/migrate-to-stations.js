#!/usr/bin/env node
// @ts-check
/**
 * One-off, for simplify stage 4 (remove steps). Delete it once the Ather laptop's factories
 * have run it (docs/wip/simplify/ae-lp-factories.md). Run from a factory repo's root, on a
 * clean git tree, after every station has exactly one step:
 *
 *   node ~/ec2code/assemblyline/lib/lib-factory/scripts/migrate-to-stations.js [--dry-run]
 *
 * For each station file in `.orchestrator/stations/` (its one step's slug finds its handler):
 * - `git mv src/steps/<step folder> src/stations/<station file name>` and the step file to
 *   `station.js`. `defineStep({ slug, name, description, inputSchema, outputSchema, execute })`
 *   becomes `defineStation({ code, configSchema, execute })`.
 * - A step two stations share (one per line) moves to `src/shared/<step folder>/handler.js`,
 *   exporting `configSchema` and `execute`; each station gets a `station.js` that wraps them.
 * - The station file's `steps` becomes `config` (its one step's config).
 * Then, across `src/`, `tests/` and `scripts/`:
 * - every relative import of a moved file is rewritten to its new path;
 * - `attachDocument(…, step.slug)` and `attachFile(…, step.slug)` lose the slug (or a literal one);
 * - `createHandler(X)({ step: { slug: X.slug, config }, … })` in tests becomes
 *   `createStationHandler(X)({ station: { code: X.code, config }, … })`;
 * - `src/index.js` discovers stations instead of steps; the `step` npm script becomes `station`.
 * Anything it can't rewrite is listed at the end, to fix by hand.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as acorn from 'acorn';

const dry_run = process.argv.includes('--dry-run');
const root = process.cwd();
const STATIONS_JSON = path.join(root, '.orchestrator', 'stations');
const STEPS = path.join(root, 'src', 'steps');
const STATIONS = path.join(root, 'src', 'stations');
const SHARED = path.join(root, 'src', 'shared');

/** @type {string[]} */
const todo = [];
/** @type {Map<string, string>} old absolute path → new absolute path */
const moved = new Map();

const rel = (/** @type {string} */ p) => path.relative(root, p);

/** @param {string} from @param {string} to */
function gitMv(from, to) {
  moved.set(from, to);
  if (dry_run) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  execFileSync('git', ['mv', from, to], { cwd: root });
}

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** @param {string} code */
const parse = (code) => acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', ranges: true });

/**
 * The `defineStep({...})` call in a module, and its object's properties by key.
 * @param {string} code
 */
function findDefineStep(code) {
  /** @type {any} */
  let call = null;
  const visit = (/** @type {any} */ node) => {
    if (!node || typeof node.type !== 'string' || call) return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'defineStep') {
      call = node;
      return;
    }
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v === 'object') visit(v);
    }
  };
  visit(parse(code));
  if (!call || call.arguments[0]?.type !== 'ObjectExpression') return null;
  const obj = call.arguments[0];
  /** @type {Record<string, any>} */
  const props = {};
  for (const p of obj.properties) if (p.key?.name) props[p.key.name] = p;
  return { call, obj, props };
}

/**
 * Remove a property, its comma and the rest of its line.
 * @param {string} code @param {any} prop
 */
function cutProperty(code, prop) {
  let end = prop.end;
  const comma = code.slice(end).match(/^\s*,/);
  if (comma) end += comma[0].length;
  const eol = code.slice(end).match(/^[ \t]*\n/);
  if (eol) end += eol[0].length;
  let start = prop.start;
  while (start > 0 && (code[start - 1] === ' ' || code[start - 1] === '\t')) start--;
  return { start, end };
}

/** @param {string} code @param {{ start: number, end: number, text: string }[]} edits */
function applyEdits(code, edits) {
  for (const e of [...edits].sort((a, b) => b.start - a.start)) code = code.slice(0, e.start) + e.text + code.slice(e.end);
  return code;
}

/** Turn a step module into a station handler. @param {string} code @param {string} station_code @param {string} file */
function toStation(code, station_code, file) {
  const found = findDefineStep(code);
  if (!found) throw new Error(`${file}: no defineStep({...})`);
  const { props, call } = found;
  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = [];
  for (const key of ['slug', 'name', 'description', 'outputSchema']) {
    if (props[key]) edits.push({ ...cutProperty(code, props[key]), text: '' });
  }
  if (props.inputSchema) edits.push({ start: props.inputSchema.key.start, end: props.inputSchema.key.end, text: 'configSchema' });
  const first = found.obj.properties.find((/** @type {any} */ p) => !['slug', 'name', 'description', 'outputSchema'].includes(p.key?.name));
  const indent = code.slice(code.lastIndexOf('\n', first.start) + 1, first.start).match(/^\s*/)?.[0] ?? '  ';
  edits.push({ start: first.start - indent.length, end: first.start - indent.length, text: `${indent}code: '${station_code}',\n` });
  edits.push({ start: call.callee.start, end: call.callee.end, text: 'defineStation' });
  let out = applyEdits(code, edits);
  out = out.replace(/\bdefineStep\b(?=[^;]*from '@assemblyline\/lib-factory')/, 'defineStation');
  return out.replace(/defineStation\(\{\n(?:[ \t]*\n)+/, 'defineStation({\n').replace(/\n{3,}/g, '\n\n');
}

/** Turn a shared step module into exports of configSchema and execute. @param {string} code @param {string} file */
function toShared(code, file) {
  const found = findDefineStep(code);
  if (!found) throw new Error(`${file}: no defineStep({...})`);
  const { props } = found;
  if (!props.execute) throw new Error(`${file}: defineStep without execute`);
  // The statement `export default defineStep({...});`
  const program = parse(code);
  const stmt = program.body.find((/** @type {any} */ n) => n.type === 'ExportDefaultDeclaration' && n.declaration.start === found.call.start);
  if (!stmt) throw new Error(`${file}: defineStep is not the default export`);
  const schema = props.inputSchema ? code.slice(props.inputSchema.value.start, props.inputSchema.value.end) : 'undefined';
  const execute = code.slice(props.execute.value.start, props.execute.value.end);
  const replacement = `/** The config both stations share. */\nexport const configSchema = ${schema};\n\n/** What both stations do; each station's station.js wraps it with its code. */\nexport const execute = ${execute};`;
  let out = code.slice(0, stmt.start) + replacement + code.slice(stmt.end);
  out = out.replace(/import \{\s*defineStep\s*\} from '@assemblyline\/lib-factory';\n/, '');
  out = out.replace(/\bdefineStep,\s*/, '').replace(/,\s*defineStep\b/, '');
  return out;
}

// --- 1. Map each station to its step file ---------------------------------------------

/** @type {Record<string, string>} slug → step file */
const step_files = {};
for (const f of walk(STEPS).filter((f) => f.endsWith('.js'))) {
  const found = findDefineStep(fs.readFileSync(f, 'utf8'));
  const slug = found?.props.slug?.value?.value;
  if (slug) step_files[slug] = f;
}

const station_files = fs.readdirSync(STATIONS_JSON).filter((f) => f.endsWith('.json')).sort();
/** @type {Map<string, { file: string, json: any, name: string }[]>} slug → stations */
const by_slug = new Map();
for (const file of station_files) {
  const json = JSON.parse(fs.readFileSync(path.join(STATIONS_JSON, file), 'utf8'));
  if (json.config !== undefined && json.steps === undefined) continue; // migrated already
  const steps = json.steps ?? [];
  if (steps.length !== 1) throw new Error(`${file}: ${steps.length} steps; merge to one first (stage 4 phase 2)`);
  if (!step_files[steps[0].slug]) throw new Error(`${file}: no step file defines ${steps[0].slug}`);
  const list = by_slug.get(steps[0].slug) ?? [];
  list.push({ file, json, name: file.replace(/\.json$/, '') });
  by_slug.set(steps[0].slug, list);
}

// --- 2. Move handlers ------------------------------------------------------------------

/** @type {Map<string, string>} new handler path → its new code */
const rewritten = new Map();
for (const [slug, stations] of by_slug) {
  const step_file = step_files[slug];
  const step_dir = path.dirname(step_file);
  const code = fs.readFileSync(step_file, 'utf8');
  const others = walk(step_dir).filter((f) => f !== step_file);

  if (stations.length === 1) {
    const { json, name } = stations[0];
    const dir = path.join(STATIONS, name);
    for (const f of others) gitMv(f, path.join(dir, path.relative(step_dir, f)));
    const target = path.join(dir, 'station.js');
    gitMv(step_file, target);
    rewritten.set(target, toStation(code, json.short_code, rel(step_file)));
  } else {
    const dir = path.join(SHARED, path.basename(step_dir));
    for (const f of others) gitMv(f, path.join(dir, path.relative(step_dir, f)));
    const handler = path.join(dir, 'handler.js');
    gitMv(step_file, handler);
    rewritten.set(handler, toShared(code, rel(step_file)));
    for (const { json, name } of stations) {
      const station_js = path.join(STATIONS, name, 'station.js');
      const import_path = path.relative(path.dirname(station_js), handler).split(path.sep).join('/');
      rewritten.set(station_js, [
        '// @ts-check',
        "import { defineStation } from '@assemblyline/lib-factory';",
        `import { configSchema, execute } from '${import_path.startsWith('.') ? import_path : `./${import_path}`}';`,
        '',
        `export default defineStation({ code: '${json.short_code}', configSchema, execute });`,
        '',
      ].join('\n'));
    }
  }
}

for (const slug of Object.keys(step_files)) {
  if (!by_slug.has(slug)) todo.push(`${rel(step_files[slug])}: no station runs ${slug}; left in src/steps/`);
}

// --- 3. Write handlers and station files -----------------------------------------------

if (!dry_run) {
  for (const [file, code] of rewritten) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, code);
  }
}
for (const stations of by_slug.values()) {
  for (const { file, json } of stations) {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, v] of Object.entries(json)) {
      if (k === 'steps') out.config = v[0].config ?? {};
      else out[k] = v;
    }
    const full = path.join(STATIONS_JSON, file);
    const trailing = fs.readFileSync(full, 'utf8').endsWith('\n') ? '\n' : '';
    if (!dry_run) fs.writeFileSync(full, JSON.stringify(out, null, 2) + trailing);
  }
}

// --- 4. Rewrite imports, slugs and tests across src/ and tests/ ------------------------

/** @type {Map<string, string>} slug → station code (a shared step has none) */
const code_by_slug = new Map();
for (const [slug, stations] of by_slug) if (stations.length === 1) code_by_slug.set(slug, stations[0].json.short_code);

const any_shared = [...by_slug.values()].some((list) => list.length > 1);
const back = new Map([...moved].map(([from, to]) => [to, from]));
const code_files = ['src', 'tests', 'test', 'scripts'].flatMap((d) => walk(path.join(root, d)))
  .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));
for (const file of code_files) {
  const old_location = back.get(file) ?? file;
  let code = rewritten.get(file) ?? fs.readFileSync(file, 'utf8');
  const before = code;

  code = code.replace(/(from\s+|import\s*\(\s*|import\s+)(['"])(\.{1,2}\/[^'"]+)\2/g, (m, lead, q, spec) => {
    const old_target = path.resolve(path.dirname(old_location), spec);
    const new_target = moved.get(old_target);
    if (!new_target) {
      if (back.has(file)) {
        // The importer moved: keep pointing at the same (unmoved) file.
        let p = path.relative(path.dirname(file), old_target).split(path.sep).join('/');
        if (!p.startsWith('.')) p = `./${p}`;
        return `${lead}${q}${p}${q}`;
      }
      return m;
    }
    let p = path.relative(path.dirname(file), new_target).split(path.sep).join('/');
    if (!p.startsWith('.')) p = `./${p}`;
    return `${lead}${q}${p}${q}`;
  });

  // Tests that check a handler's slug check its code.
  code = code.replace(/expect\((\w+)\.slug\)\.toBe\((['"])([^'"]+)\2\)/g, (m, name, q, slug) => {
    const station_code = code_by_slug.get(slug);
    return station_code ? `expect(${name}.code).toBe(${q}${station_code}${q})` : m;
  });

  // Paths built from strings (tests often import by `path.join(repo_root, 'src/steps/…')`).
  for (const [from, to] of moved) code = code.split(rel(from)).join(rel(to));

  // A path to the steps folder itself: each step folder became a station folder of the same name.
  if (!any_shared) code = code.replace(/(['"`/])src\/steps(['"`])/g, '$1src/stations$2');
  // Tests read a handler's schema and a station file's config.
  if (!file.startsWith(path.join(root, 'src') + path.sep)) code = code.replace(/\.inputSchema\b/g, '.configSchema');
  code = code.replace(/\b(\w+)\.steps\[0\]\.config\b/g, '$1.config');

  code = code.replace(/(attach(?:Document|File)\([^;]*?),\s*step\.slug\s*\)/g, '$1)');
  code = code.replace(/(attach(?:Document|File)\([^;]*?),\s*(['"`])[A-Za-z0-9-]+_\d{2}_[a-z0-9_]+\2\s*\)/g, '$1)');
  code = code.replace(/\bcreateHandler\((\w+)\)\(\{\s*step:\s*\{\s*slug:\s*\1\.slug,\s*config\s*\},\s*work_record:\s*\{\s*id:\s*([^,}]+),\s*step_outputs:\s*\{\}\s*\}\s*\}\)/g,
    'createStationHandler($1)({ station: { code: $1.code, config }, work_record: { id: $2 } })');
  if (/\bstep\.slug\b/.test(code)) todo.push(`${rel(file)}: still uses step.slug; drop it`);
  if (!/\bstep\.\w/.test(code)) code = code.replace(/\{\s*work_record,\s*step\s*\}\s*=\s*context/g, '{ work_record } = context');
  if (!dry_run && /\bcreateHandler\b|\bdefineStep\b|\bdiscoverSteps\b/.test(code) && !file.endsWith(path.join('src', 'index.js'))) {
    todo.push(`${rel(file)}: still names createHandler, defineStep or discoverSteps`);
  }

  if (code !== before && !dry_run) fs.writeFileSync(file, code);
}

// --- 5. src/index.js -------------------------------------------------------------------

const index = path.join(root, 'src', 'index.js');
if (fs.existsSync(index)) {
  let code = fs.readFileSync(index, 'utf8');
  const before = code;
  code = code.replace(/(\s*)discoverSteps,(\s*)createGetHandler,/, '$1discoverStations,');
  code = code.replace(/discoverSteps, createGetHandler/, 'discoverStations');
  code = code.replace(/const steps_dir = join\(dirname\(fileURLToPath\(import\.meta\.url\)\), 'steps'\);\n/, '');
  code = code.replace(/const steps = await discoverSteps\(steps_dir\);/, "const stations = await discoverStations(new URL('./stations', import.meta.url));");
  code = code.replace(/startFactory\(\{\s*getHandler:\s*createGetHandler\(steps\),/, 'startFactory({ stations,');
  if (!/\b(join|dirname)\(/.test(code.replace(/^import .*$/gm, ''))) {
    code = code.replace(/import \{ dirname, join \} from 'path';\n/, '');
  }
  if (!/fileURLToPath\(/.test(code.replace(/^import .*$/gm, ''))) {
    code = code.replace(/import \{ fileURLToPath \} from 'url';\n/, '');
  }
  if (/discoverSteps|createGetHandler|getHandler/.test(code)) todo.push('src/index.js: still discovers steps; start with discoverStations');
  if (code !== before && !dry_run) fs.writeFileSync(index, code);
}

// --- 6. package.json: the local-run script ------------------------------------------

const pkg_path = path.join(root, 'package.json');
if (fs.existsSync(pkg_path)) {
  const text = fs.readFileSync(pkg_path, 'utf8');
  const next = text.replace(/"step":\s*"factory steps run"/, '"station": "factory stations run"');
  if (next !== text && !dry_run) fs.writeFileSync(pkg_path, next);
}

// --- 6. Report -------------------------------------------------------------------------

const stations_count = [...by_slug.values()].reduce((n, s) => n + s.length, 0);
console.log(`${dry_run ? '[dry run] ' : ''}${stations_count} stations, ${by_slug.size} handlers, ${moved.size} files moved`);
for (const [slug, stations] of by_slug) {
  if (stations.length > 1) console.log(`  shared: ${slug} → src/shared/, for ${stations.map((s) => s.json.short_code).join(', ')}`);
}
if (!dry_run && fs.existsSync(STEPS) && walk(STEPS).length === 0) fs.rmSync(STEPS, { recursive: true });
if (todo.length) {
  console.log('\nTo fix by hand:');
  for (const t of todo) console.log(`  - ${t}`);
}

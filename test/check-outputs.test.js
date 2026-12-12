// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkOutputs, outputsShapeProblems } from '../src/check-outputs.js';

/** @param {string} bin @param {'conveyor' | 'end'} type */
const out = (bin, type) => ({ bin, type, description: `holds ${bin}` });

describe('outputsShapeProblems', () => {
  it('accepts null, undefined and a good list', () => {
    assert.deepEqual(outputsShapeProblems(null), []);
    assert.deepEqual(outputsShapeProblems(undefined), []);
    assert.deepEqual(outputsShapeProblems([out('output/a', 'conveyor'), out('output/b', 'end')]), []);
    assert.deepEqual(outputsShapeProblems([out('output', 'end')]), []);
  });

  it('refuses a bad bin, type, missing description, unknown field and duplicates', () => {
    const problems = outputsShapeProblems([
      { bin: 'input/a', type: 'end', description: 'x' },
      { bin: 'output/a', type: 'maybe', description: 'x' },
      { bin: 'output/b', type: 'end', description: ' ' },
      { bin: 'output/c', type: 'end', description: 'x', count: 1 },
      { bin: 'output/c', type: 'end', description: 'x' },
    ]);
    assert.equal(problems.length, 5);
    assert.match(problems.join('\n'), /input\/a/);
    assert.match(problems.join('\n'), /"maybe"/);
    assert.match(problems.join('\n'), /description is required/);
    assert.match(problems.join('\n'), /unknown field\(s\): count/);
    assert.match(problems.join('\n'), /output\/c twice/);
  });

  it('refuses output next to output/<name>', () => {
    assert.match(outputsShapeProblems([out('output', 'end'), out('output/a', 'end')]).join(), /never both/);
  });

  it('refuses something that is not a list', () => {
    assert.match(outputsShapeProblems({ bin: 'output' }).join(), /must be a list/);
  });
});

describe('checkOutputs', () => {
  it('finds nothing when outputs agree with the conveyors', () => {
    assert.deepEqual(checkOutputs([
      { short_code: 'A1', outputs: [out('output/extract', 'conveyor'), out('output/parked', 'end')] },
      { short_code: 'A2', conveyor: { from: 'A1/output/extract' }, outputs: [out('output', 'end')] },
    ]), []);
  });

  it('flags a conveyor bin no station takes from', () => {
    const [p] = checkOutputs([{ short_code: 'A1', outputs: [out('output/extract', 'conveyor')] }]);
    assert.equal(p.rule, 'unread');
    assert.equal(p.bin, 'A1/output/extract');
  });

  it('flags an end bin a station takes from', () => {
    const [p] = checkOutputs([
      { short_code: 'A1', outputs: [out('output/parked', 'end')] },
      { short_code: 'A2', conveyor: { from: ['A1/output/parked'] } },
    ]);
    assert.equal(p.rule, 'read_end');
    assert.match(p.message, /A2 takes from it/);
  });

  it('flags a station taking from a bin its writer does not list', () => {
    const [p] = checkOutputs([
      { short_code: 'A1', outputs: [out('output/extract', 'end')] },
      { short_code: 'A2', conveyor: { from: 'A1/output/other' } },
    ]);
    assert.equal(p.rule, 'undeclared');
    assert.equal(p.station, 'A2');
  });

  it('skips writers whose outputs are not declared', () => {
    assert.deepEqual(checkOutputs([
      { short_code: 'A1', outputs: null },
      { short_code: 'A2', conveyor: { from: 'A1/output/anything' } },
    ]), []);
  });

  it('reports shape problems and skips the station for the other rules', () => {
    const problems = checkOutputs([{ short_code: 'A1', outputs: [{ bin: 'output/x', type: 'conveyor' }] }]);
    assert.deepEqual(problems.map((p) => p.rule), ['shape']);
  });
});

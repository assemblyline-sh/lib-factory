import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

const { resolveWatchedStations, resolveIntakeWatchedStations, resolveConveyorStations, findUntriggeredStations } = await import(
  '../../src/utils/watched-stations.js'
);

/**
 * A station as the orchestrator returns it, already kept to this session's lines.
 * @param {string} code
 * @param {object} [fields]
 */
const station = (code, fields = {}) => ({ id: `${code.toLowerCase()}id`, short_code: code, line: code.replace(/\d.*$/, ''), name: code, config: {}, conveyor: null, ...fields });

afterEach(() => mock.restoreAll());

describe('resolveWatchedStations', () => {
  it('watches an auto-drain conveyor station, by its id', () => {
    assert.deepEqual(resolveWatchedStations([station('CAR1', { auto_drain_enabled: true, conveyor: { from: 'CAR0/output' } })]), [
      { station: 'CAR1', station_id: 'car1id' },
    ]);
  });

  it('does not read the old name, watch_enabled', () => {
    assert.deepEqual(resolveWatchedStations([station('CAR1', { watch_enabled: true, conveyor: { from: 'CAR0/output' } })]), []);
  });

  it('skips stations with auto-drain off or unset', () => {
    assert.deepEqual(resolveWatchedStations([
      station('AV1', { auto_drain_enabled: false, conveyor: { from: 'AV0/output' } }),
      station('M0'),
    ]), []);
  });

  it('warns about, and skips, an auto-drain station with neither a conveyor nor a watch_path', () => {
    const warn = mock.method(console, 'warn', () => {});
    assert.deepEqual(resolveWatchedStations([station('CAR1', { auto_drain_enabled: true })]), []);
    assert.match(warn.mock.calls[0].arguments[0], /CAR1 has auto_drain_enabled but neither a conveyor nor a config watch_path/);
  });

  it('skips a disabled or archived auto-drain station', () => {
    const from = { from: 'CAR0/output' };
    assert.deepEqual(resolveWatchedStations([
      station('CAR1', { auto_drain_enabled: true, conveyor: from, is_enabled: false }),
      station('CAR2', { auto_drain_enabled: true, conveyor: from, archived_at: '2026-12-01T00:00:00Z' }),
    ]), []);
  });

  it('leaves an auto-drain line-head with a watch_path to the intake watcher', () => {
    assert.deepEqual(resolveWatchedStations([station('CAR0', { auto_drain_enabled: true, config: { watch_path: '/inbox.txt' } })]), []);
  });
});

describe('resolveIntakeWatchedStations', () => {
  it('returns an auto-drain line-head with its absolute watch_path', () => {
    assert.deepEqual(resolveIntakeWatchedStations([station('CAR0', { auto_drain_enabled: true, config: { watch_path: '/inbox/inbox.txt' } })]), [
      { station: 'CAR0', station_id: 'car0id', watch_path: '/inbox/inbox.txt' },
    ]);
  });

  it('resolves a relative watch_path against the factory root', () => {
    const [watched] = resolveIntakeWatchedStations([station('M0', { auto_drain_enabled: true, config: { watch_path: 'inbox' } })], '/srv/factory');
    assert.equal(watched.watch_path, path.join('/srv/factory', 'inbox'));
  });

  it('skips a disabled or archived line-head', () => {
    assert.deepEqual(resolveIntakeWatchedStations([
      station('CAR0', { auto_drain_enabled: true, is_enabled: false, config: { watch_path: '/x' } }),
      station('M0', { auto_drain_enabled: true, archived_at: '2026-12-01T00:00:00Z', config: { watch_path: '/y' } }),
    ]), []);
  });

  it('skips conveyors and stations without auto-drain', () => {
    assert.deepEqual(resolveIntakeWatchedStations([
      station('CAR1', { auto_drain_enabled: true, conveyor: { from: 'CAR0/output' }, config: { watch_path: '/x' } }),
      station('M0', { config: { watch_path: '/y' } }),
    ]), []);
  });
});

describe('resolveConveyorStations', () => {
  it('lists each enabled, unarchived station with its from bins, whatever its auto-drain', () => {
    assert.deepEqual(resolveConveyorStations([
      station('JB1', { conveyor: { from: ['JB0a/output', 'JB0b/output'] } }),
      station('CAR1', { conveyor: { from: 'CAR0/output' }, auto_drain_enabled: true }),
      station('AV1', { conveyor: { from: 'AV0/output' }, is_enabled: false }),
      station('SV1', { conveyor: { from: 'SV0/output' }, archived_at: '2026-12-01T00:00:00Z' }),
      station('M0'),
    ]), [
      { station: 'JB1', from: ['JB0a/output', 'JB0b/output'] },
      { station: 'CAR1', from: ['CAR0/output'] },
    ]);
  });
});

describe('findUntriggeredStations', () => {
  it('flags a conveyor station with neither a schedule nor auto-drain, and the line-head it pulls from', () => {
    assert.deepEqual(findUntriggeredStations([
      station('BK-SR0'),
      station('BK-SR1', { conveyor: { from: 'BK-SR0/output' } }),
    ]), ['BK-SR0', 'BK-SR1']);
  });

  it('finds the line-head through a list of from bins too', () => {
    assert.deepEqual(findUntriggeredStations([
      station('JB0a', { schedule_enabled: true }),
      station('JB0b'),
      station('JB1', { auto_drain_enabled: true, conveyor: { from: ['JB0a/output', 'JB0b/output'] } }),
    ]), ['JB0b']);
  });

  it('does not flag a scheduled, auto-drain, standalone, disabled or archived station', () => {
    assert.deepEqual(findUntriggeredStations([
      station('A1', { schedule_enabled: true, conveyor: { from: 'A0/output' } }),
      station('B1', { auto_drain_enabled: true, conveyor: { from: 'B0/output' } }),
      station('C0'),
      station('D1', { is_enabled: false, conveyor: { from: 'D0/output' } }),
      station('E1', { archived_at: '2026-12-01T00:00:00Z', conveyor: { from: 'E0/output' } }),
    ]), []);
  });
});

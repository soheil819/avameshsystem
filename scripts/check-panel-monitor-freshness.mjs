import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['web/src/panel/tunnel-live-status.ts'], bundle: true,
  write: false, format: 'esm', platform: 'node',
});
const { createTunnelLiveStatus, liveSnapshotCanApply, liveSnapshotIsNewer } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64')
);
const cursor = (revision, monitor_epoch = 'panel-generation') => ({ revision, monitor_epoch });

test('only newer stream frames for the same monitor can overlay a refresh', () => {
  assert.equal(liveSnapshotIsNewer(cursor(9), cursor(10)), false);
  assert.equal(liveSnapshotIsNewer(cursor(10), cursor(10)), false);
  assert.equal(liveSnapshotIsNewer(cursor(11), cursor(10)), true);
  assert.equal(liveSnapshotIsNewer(cursor(999, 'previous-process'), cursor(2)), false);
  assert.equal(liveSnapshotIsNewer(cursor(11), {}), false);
  assert.equal(liveSnapshotIsNewer(cursor(1.5), cursor(1)), false);
});

test('a late live frame cannot overwrite a newer response, but a restarted monitor can report', () => {
  assert.equal(liveSnapshotCanApply(cursor(8), cursor(10)), false);
  assert.equal(liveSnapshotCanApply(cursor(10), cursor(10)), false);
  assert.equal(liveSnapshotCanApply(cursor(11), cursor(10)), true);
  assert.equal(liveSnapshotCanApply(cursor(1, 'restarted'), cursor(100)), true);
});

test('events from closed streams cannot replace current state', () => {
  const prior = globalThis.EventSource;
  const streams = [], seen = [];
  globalThis.EventSource = class {
    handlers = {};
    constructor() { streams.push(this); }
    close() {}
    addEventListener(name, callback) { this.handlers[name] = callback; }
  };
  try {
    const status = createTunnelLiveStatus(
      value => seen.push(value.revision), () => seen.push('expired'), value => seen.push(value),
    );
    status.start();
    const [closed] = streams;
    status.stop();
    status.start();
    const live = streams[1];
    closed.onopen();
    closed.onerror();
    closed.handlers['auth-expired']();
    closed.handlers.tunnels({ data: JSON.stringify(cursor(100)) });
    live.onopen();
    live.handlers.tunnels({ data: JSON.stringify(cursor(2)) });
    assert.deepEqual(seen, [true, 2]);
  } finally { globalThis.EventSource = prior; }
});

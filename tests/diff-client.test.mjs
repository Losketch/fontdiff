import test from 'node:test';
import assert from 'node:assert/strict';
import DiffClient from '../src/web/fonts/diff-client.js';

class FakeWorker extends EventTarget {
    messages = [];
    terminated = false;
    postMessage(message) { this.messages.push(message); }
    send(data) { this.dispatchEvent(new MessageEvent('message', { data })); }
    terminate() { this.terminated = true; }
}

function useWorker(t, WorkerClass = FakeWorker) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
    Object.defineProperty(globalThis, 'Worker', { value: WorkerClass, configurable: true, writable: true });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'Worker', original);
        else delete globalThis.Worker;
    });
}

const tick = () => new Promise(resolve => setImmediate(resolve));

test('Worker requests wait for initialization and route logs and out-of-order replies by request ID', async t => {
    useWorker(t);
    const client = new DiffClient();
    const old = new Uint8Array([1]), target = new Uint8Array([2]), logs = [];
    const diff = client.compare(old, target, message => logs.push(message));
    const map = client.fontMap(old);
    await tick();
    assert.deepEqual(client.worker.messages, [{ type: 'init' }]);
    client.worker.send({ type: 'ready' });
    await tick();
    const [, diffRequest, mapRequest] = client.worker.messages;
    assert.equal(diffRequest.type, 'diff');
    assert.equal(mapRequest.type, 'map');
    assert.notEqual(diffRequest.id, mapRequest.id);
    assert.equal(diffRequest.oldData, old);
    assert.equal(diffRequest.newData, target);
    assert.equal(mapRequest.fontData, old);
    client.worker.send({ type: 'log', id: diffRequest.id, message: 'progress' });
    const mappings = new Uint32Array([65, 2]);
    client.worker.send({ type: 'result', id: mapRequest.id, result: mappings });
    assert.equal(await map, mappings);
    client.worker.send({ type: 'result', id: diffRequest.id, result: { report: 'report' } });
    assert.deepEqual(await diff, { report: 'report' });
    assert.deepEqual(logs, ['progress']);
    assert.equal(client.pending.size, 0);
    client.terminate();
    assert.equal(client.worker.terminated, true);
});

test('request error rejects only the affected task; fatal failure rejects all remaining tasks', async t => {
    useWorker(t);
    const client = new DiffClient();
    client.worker.send({ type: 'ready' });
    await client.ready;
    const data = new Uint8Array([1]);
    const diff = client.compare(data, data);
    const map = client.fontMap(data);
    const rejectedDiff = assert.rejects(diff, /invalid font/);
    const rejectedMap = assert.rejects(map, /fatal/);
    await tick();
    const [, diffRequest] = client.worker.messages;
    client.worker.send({ type: 'error', id: diffRequest.id, message: 'invalid font' });
    await rejectedDiff;
    assert.equal(client.closed, false);
    assert.equal(client.pending.size, 1);
    let fatal;
    client.onFatal = error => { fatal = error; };
    client.fail(new Error('fatal'));
    await rejectedMap;
    assert.equal(fatal.message, 'fatal');
    assert.equal(client.pending.size, 0);
    assert.equal(client.worker.terminated, true);
    await assert.rejects(client.fontMap(data), /unavailable/);
});

test('initialization failures reject readiness without throwing from construction', async t => {
    useWorker(t, class { constructor() { throw new Error('unsupported Worker'); } });
    const client = new DiffClient();
    await assert.rejects(client.ready, /unsupported Worker/);
    assert.equal(client.closed, true);
});

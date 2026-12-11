import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createServer } from '../src/server.js';

async function start(file, t) {
  const server = createServer(file);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  return (path, method = 'GET', body, signal) => fetch(origin + path, {
    method,
    signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function database(t) {
  const directory = await mkdtemp(join(tmpdir(), 'appointment-test-'));
  const file = join(directory, 'appointments.json');
  t.after(() => rm(directory, { recursive: true, force: true }));
  return file;
}

async function displayConnection(request, t) {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await request('/api/events', 'GET', undefined, controller.signal);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  return async function next() {
    for (;;) {
      const separator = buffer.indexOf('\n\n');
      if (separator !== -1) {
        const message = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const data = message.split('\n').find(line => line.startsWith('data: '));
        if (data) return JSON.parse(data.slice(6));
        continue;
      }
      const { done, value } = await reader.read();
      assert.equal(done, false);
      buffer += decoder.decode(value, { stream: true });
    }
  };
}

test('updates two waiting-room displays and restores an active call from JSON', { timeout: 6000 }, async t => {
  const file = await database(t);
  const request = await start(file, t);
  const screens = await Promise.all([displayConnection(request, t), displayConnection(request, t)]);
  for (const next of screens) assert.deepEqual(await next(), { latest: null, waiting: 0 });

  const registered = await request('/api/appointments', 'POST', { name: ' Maya  Patel ', mobile: '+91 00000 00001' });
  assert.equal(registered.status, 201);
  const waiting = await registered.json();
  assert.equal(waiting.number, 'A001');
  assert.equal(waiting.name, 'Maya Patel');
  assert.equal(waiting.status, 'Waiting');
  assert.equal(waiting.mobile, '+910000000001');
  for (const next of screens) assert.deepEqual(await next(), { latest: null, waiting: 1 });

  const called = await request('/api/appointments/1', 'PATCH', { action: 'call' });
  assert.equal(called.status, 200);
  const privateRecord = await called.json();
  const publicRecord = { name: 'Maya Patel', number: 'A001', status: 'Called', calledAt: privateRecord.calledAt };
  for (const next of screens) assert.deepEqual(await next(), { latest: publicRecord, waiting: 0 });
  assert.equal(JSON.parse(await readFile(file, 'utf8'))[0].mobile, waiting.mobile);

  const restarted = await start(file, t);
  const reopened = await displayConnection(restarted, t);
  assert.deepEqual(await reopened(), { latest: publicRecord, waiting: 0 });

  assert.equal((await request('/api/appointments/1', 'PATCH', { action: 'complete' })).status, 200);
  for (const next of screens) {
    assert.deepEqual(await next(), { latest: { ...publicRecord, status: 'Completed' }, waiting: 0 });
  }
});

test('rejects invalid changes and keeps ticket numbers unique after concurrent registrations and removal', async t => {
  const request = await start(await database(t), t);
  const add = (name, mobile = '0000000001') => request('/api/appointments', 'POST', { name, mobile });
  assert.equal((await add('   ')).status, 400);
  assert.equal((await add('Maya', '123')).status, 400);
  assert.equal((await add('Maya', '0'.repeat(4200))).status, 413);

  const responses = await Promise.all([add('Isha'), add('Rohan'), add('Maya')]);
  assert.deepEqual(responses.map(response => response.status), [201, 201, 201]);
  const update = (pk, action) => request('/api/appointments/' + pk, 'PATCH', { action });
  assert.equal((await update(1, 'complete')).status, 409);
  const calls = await Promise.all([update(1, 'call'), update(2, 'call')]);
  assert.deepEqual(calls.map(response => response.status).sort(), [200, 409]);
  assert.equal((await request('/api/appointments/3', 'DELETE')).status, 204);
  assert.equal((await request('/api/appointments/3', 'DELETE')).status, 404);
  assert.equal((await (await add('Leena')).json()).number, 'A004');

  const records = await (await request('/api/appointments')).json();
  assert.deepEqual(records.map(record => record.number), ['A001', 'A002', 'A004']);
  assert.equal(records.filter(record => record.status === 'Called').length, 1);
});

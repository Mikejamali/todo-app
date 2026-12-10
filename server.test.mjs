import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './server.mjs';

let server;
let baseUrl;
let tempDir;

before(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'todo-test-'));
  server = createApp({ dataFile: path.join(tempDir, 'tasks.json') });
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;
});

after(async () => {
  server.close();
  await rm(tempDir, { recursive: true, force: true });
});

const request = (method, url, body) =>
  fetch(baseUrl + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

test('serves the page', async () => {
  const response = await request('GET', '/');
  assert.equal(response.status, 200);
  assert.match(await response.text(), /To-Do List/);
});

test('add, complete, list and delete a task', async () => {
  const created = await (await request('POST', '/api/tasks', { text: '  Buy milk  ' })).json();
  assert.equal(created.text, 'Buy milk');
  assert.equal(created.done, false);

  const updated = await (await request('PATCH', `/api/tasks/${created.id}`, { done: true })).json();
  assert.equal(updated.done, true);

  const listed = await (await request('GET', '/api/tasks')).json();
  assert.deepEqual(listed, [updated]);

  assert.equal((await request('DELETE', `/api/tasks/${created.id}`)).status, 204);
  assert.deepEqual(await (await request('GET', '/api/tasks')).json(), []);
});

test('tasks persist across server restarts', async () => {
  await request('POST', '/api/tasks', { text: 'Persist me' });
  const secondServer = createApp({ dataFile: path.join(tempDir, 'tasks.json') });
  await new Promise((resolve) => secondServer.listen(0, resolve));
  const tasks = await (await fetch(`http://localhost:${secondServer.address().port}/api/tasks`)).json();
  secondServer.close();
  assert.equal(tasks.at(-1).text, 'Persist me');
});

test('saves high priority and defaults to normal', async () => {
  const urgent = await (await request('POST', '/api/tasks', { text: 'Pay rent', highPriority: true })).json();
  const normal = await (await request('POST', '/api/tasks', { text: 'Water plants' })).json();
  assert.equal(urgent.highPriority, true);
  assert.equal(normal.highPriority, false);

  const listed = await (await request('GET', '/api/tasks')).json();
  assert.equal(listed.find((task) => task.id === urgent.id).highPriority, true);
});

test('rejects bad input', async () => {
  assert.equal((await request('POST', '/api/tasks', { text: '   ' })).status, 400);
  assert.equal((await request('POST', '/api/tasks', { text: 'x', highPriority: 'yes' })).status, 400);
  assert.equal((await request('PATCH', '/api/tasks/missing', { done: true })).status, 404);
});

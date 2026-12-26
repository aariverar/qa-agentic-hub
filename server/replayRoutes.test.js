import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { ActivityStore } from './activityStore.js';
import { AuditLog } from './auditLog.js';
import { DocumentStore } from './documents.js';
import { startWebReplay } from './webReplay.js';

const token = 'this-is-a-test-only-token-123456';
const origin = 'http://127.0.0.1:5173';
const root = path.resolve('framework-automation-als-main');
const driver = path.join(root, 'WEB', '.venv', 'Lib', 'site-packages', 'playwright', 'driver', 'package', 'index.mjs');

let directory;
let server;
let base;
let pageServer;
let pageUrl;
let audit;
let available = true;

before(async () => {
  try {
    await access(driver);
  } catch {
    available = false;
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  directory = await mkdtemp(path.join(os.tmpdir(), 'office-replay-test-'));
  const store = new DocumentStore(path.join(directory, 'documents'));
  await store.initialize();
  const activityStore = new ActivityStore(directory);
  await activityStore.initialize();
  audit = new AuditLog(directory, { actor: () => ({ user: 'tester', host: 'equipo' }) });
  await audit.initialize();
  pageServer = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><meta charset="utf-8"><input id="clave" type="password"><button id="ok" onclick="document.getElementById(\'m\').textContent=\'Hecho\'">Aceptar</button><div id="m"></div>');
  });
  await new Promise((resolve) => pageServer.listen(0, '127.0.0.1', resolve));
  pageUrl = `http://127.0.0.1:${pageServer.address().port}/`;
  const app = createApp({
    store, activityStore, audit, reportDirectory: path.join(directory, 'reports'), accessToken: token, frameworkDirectory: root,
    startReplay: (frameworkRoot, steps, options) => startWebReplay(frameworkRoot, steps, { ...options, chromium, headless: true }),
  });
  server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (pageServer) await new Promise((resolve) => pageServer.close(resolve));
  if (directory) await rm(directory, { recursive: true, force: true });
});

const call = (route, { method = 'GET', body } = {}) => fetch(`${base}${route}`, {
  method, headers: { Authorization: `Bearer ${token}`, Origin: origin, 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }),
});

test('la reproducción exige confirmación y valores protegidos válidos, entrega resultado por paso, capturas e informe sin secretos', { timeout: 60000 }, async (t) => {
  if (!available) { t.skip('Playwright del framework no está instalado.'); return; }
  const project = await (await call('/api/projects', { method: 'POST', body: { name: 'Reproducción' } })).json();
  const at = { page: pageUrl, frame: '', tab: 1, value: '' };
  const steps = [
    { ...at, action: 'navigate', selector: '' },
    { ...at, action: 'fill', selector: '#clave', label: 'Contraseña <img src=x onerror=alert(1)>', value: '[PROTEGIDO]' },
    { ...at, action: 'click', selector: '#ok', label: 'Aceptar', timeout: 3 },
    { ...at, action: 'assert', selector: '#m', label: 'Mensaje', timeout: 3, assertion: { type: 'text', expected: 'Hecho' } },
  ];
  const body = { projectId: project.id, steps, confirm: true, secrets: { 1: 'secreto-no-guardar' } };

  assert.equal((await call('/api/automation/replays', { method: 'POST', body: { ...body, confirm: false } })).status, 400);
  assert.equal((await call('/api/automation/replays', { method: 'POST', body: { ...body, secrets: { 2: 'x' } } })).status, 400, 'un valor protegido solo puede ir en un paso protegido');
  assert.equal((await call('/api/automation/replays', { method: 'POST', body: { ...body, steps: [steps[0], { ...steps[2], skip: true }] } })).status, 400, 'no se puede reproducir un flujo sin nada que ejecutar');

  const started = await call('/api/automation/replays', { method: 'POST', body });
  assert.equal(started.status, 201);
  const { id } = await started.json();
  assert.equal((await call('/api/automation/replays', { method: 'POST', body })).status, 409, 'solo una reproducción a la vez');
  const query = `projectId=${project.id}`;
  let current;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    current = await (await call(`/api/automation/replays/${id}?${query}`)).json();
    if (current.status !== 'running') break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.equal(current.status, 'passed', JSON.stringify(current));
  assert.deepEqual(current.results.map((item) => item.status), ['passed', 'passed', 'passed', 'passed']);

  const shot = await call(`/api/automation/replays/${id}/steps/2/screenshot?${query}`);
  assert.equal(shot.status, 200);
  assert.equal(shot.headers.get('content-type'), 'image/jpeg');
  assert.equal((await call(`/api/automation/replays/${id}/steps/9/screenshot?${query}`)).status, 404);
  assert.equal((await call(`/api/automation/replays/${id}?projectId=otro`)).status, 404, 'solo se ve desde su proyecto');

  const report = await call(`/api/automation/replays/${id}/report?${query}`);
  assert.equal(report.status, 200);
  assert.match(report.headers.get('content-disposition'), /informe-reproduccion\.html/);
  const html = await report.text();
  assert.match(html, /Reproducción correcta/);
  assert.match(html, /data:image\/jpeg;base64,/, 'las capturas van dentro del informe');
  assert.match(html, /Content-Security-Policy/);
  assert.ok(!html.includes('<img src=x'), 'las etiquetas de la página se escapan');
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.ok(!html.includes('secreto-no-guardar') && !JSON.stringify(current).includes('secreto-no-guardar'));

  await new Promise((resolve) => setTimeout(resolve, 200));
  const { entries } = await audit.list({ event: 'replay', limit: 10 });
  assert.ok(entries.some((entry) => entry.event === 'replay.started') && entries.some((entry) => entry.event === 'replay.finished' && entry.status === 'completed'));
  assert.ok(!JSON.stringify(entries).includes('secreto-no-guardar'));

  assert.equal((await call(`/api/automation/replays/${id}?${query}`, { method: 'DELETE' })).status, 204);
  assert.equal((await call(`/api/automation/replays/${id}?${query}`)).status, 404);
});

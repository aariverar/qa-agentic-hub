import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('la barra del agente permite pausar, reanudar y cancelar una tarea y muestra la cancelación', { timeout: 60000 }, async (t) => {
  const driver = path.resolve('framework-automation-als-main', 'WEB', '.venv', 'Lib', 'site-packages',
    'playwright', 'driver', 'package', 'index.mjs');
  try {
    await access(driver);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    t.skip('Playwright del framework no está instalado.');
    return;
  }
  const { chromium } = await import(pathToFileURL(driver).href);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    if (!/executable doesn't exist/i.test(error.message)) throw error;
    t.skip('Chromium de Playwright no está instalado.');
    return;
  }
  t.after(() => browser.close());
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: 'silent',
    plugins: [{
      name: 'agent-controls-fixture',
      resolveId(id) { return id === 'virtual:controls-test' ? '\0controls-test' : null; },
      load(id) {
        if (id !== '\0controls-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import IntelligenceChat from '/src/IntelligenceChat.jsx';
          createRoot(document.getElementById('root')).render(React.createElement(IntelligenceChat, {
            token: 'token-simulado', onTokenChange() {}, onConnectedChange() {}, onAnalyzingChange() {}, otherAnalyzing: false,
            onActivity(action) { (window.__activity ||= []).push(action); }, projectId: 'proyecto', projectName: 'Proyecto', trackingReady: true,
          }));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:controls-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let state = 'running';
  const actionsFor = (current) => ({ pause: current === 'running', resume: current === 'paused', cancel: true });
  const calls = [];
  let cancel;
  const cancelled = new Promise((resolve) => { cancel = resolve; });
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const action = pathname.match(/^\/api\/tasks\/[^/]+\/(pause|resume|cancel)$/)?.[1];
    if (pathname === '/api/documents') await route.fulfill({ json: [] });
    else if (pathname === '/api/intelligence') {
      await cancelled;
      await route.fulfill({ status: 409, json: { error: 'La tarea fue cancelada.', code: 'task_cancelled' } });
    } else if (action) {
      calls.push(action);
      state = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'cancelling';
      if (action === 'cancel') cancel();
      await route.fulfill({ json: { state, actions: actionsFor(state) } });
    } else if (pathname.startsWith('/api/progress/')) {
      await route.fulfill({ json: { percent: 40, label: 'Consultando a Copilot', state, actions: actionsFor(state) } });
    } else await route.fulfill({ status: 404, json: { error: 'Solicitud inesperada' } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  await page.getByLabel('Tu mensaje').fill('Hola');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Enviar' }).click();
  const bar = page.getByRole('progressbar', { name: 'Progreso del agente' });
  await bar.waitFor();
  await page.getByRole('button', { name: 'Pausar' }).waitFor();

  await page.getByRole('button', { name: 'Pausar' }).click();
  await page.getByRole('button', { name: 'Reanudar' }).waitFor();
  assert.match(await bar.getAttribute('aria-valuetext'), /En pausa/);
  await page.getByRole('button', { name: 'Reanudar' }).click();
  await page.getByRole('button', { name: 'Pausar' }).waitFor();

  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByText('La tarea fue cancelada.').waitFor();
  assert.deepEqual(calls, ['pause', 'resume', 'cancel']);
  const failure = await page.evaluate(() => window.__activity.find((action) => action.type === 'failure'));
  assert.equal(failure.cancelled, true);
  assert.deepEqual(errors, []);
});

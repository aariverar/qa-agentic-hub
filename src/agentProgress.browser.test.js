import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { estimateProgress } from './useAgentProgress.js';

test('la estimación avanza dentro de la etapa sin llegar nunca al 100 %', () => {
  assert.equal(estimateProgress(20, 0), 20);
  assert.ok(estimateProgress(20, 10) > 20 && estimateProgress(20, 10) < 30);
  assert.ok(estimateProgress(90, 600) <= 97);
  assert.ok(estimateProgress(0, 3600) < 11);
});

test('muestra una barra de progreso que avanza con las etapas del servidor y se completa al terminar', { timeout: 60000 }, async (t) => {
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
      name: 'agent-progress-fixture',
      resolveId(id) { return id === 'virtual:progress-test' ? '\0progress-test' : null; },
      load(id) {
        if (id !== '\0progress-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import IntelligenceChat from '/src/IntelligenceChat.jsx';
          createRoot(document.getElementById('root')).render(React.createElement(IntelligenceChat, {
            token: 'token-simulado', onTokenChange() {}, onConnectedChange() {}, onAnalyzingChange() {}, otherAnalyzing: false,
            onActivity() {}, projectId: 'proyecto', projectName: 'Proyecto', trackingReady: true,
          }));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:progress-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage();
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let progressId = null;
  let polls = 0;
  let finish;
  const finished = new Promise((resolve) => { finish = resolve; });
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/api/documents') await route.fulfill({ json: [] });
    else if (pathname === '/api/intelligence') {
      progressId = request.headers()['x-progress-id'];
      await finished;
      await route.fulfill({ json: { answer: 'Respuesta lista.' } });
    } else if (pathname.startsWith('/api/progress/')) {
      polls++;
      await route.fulfill({ json: polls < 2 ? { percent: 20, label: 'Consultando a Copilot' } : { percent: 60, label: 'Preparando la respuesta' } });
    } else await route.fulfill({ status: 404, json: { error: 'Solicitud inesperada' } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  const bar = page.getByRole('progressbar', { name: 'Progreso del agente' });
  assert.equal(await bar.count(), 0);
  await page.getByLabel('Tu mensaje').fill('Hola');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Enviar' }).click();
  await bar.waitFor();
  assert.match(progressId, /^[0-9a-f-]{36}$/);
  assert.ok(Number(await bar.getAttribute('aria-valuenow')) >= 0);
  await page.waitForFunction(() => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuetext')?.includes('Preparando la respuesta'));
  assert.ok(Number(await bar.getAttribute('aria-valuenow')) >= 60);
  finish();
  await page.waitForFunction(() => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '100');
  await page.getByText('Respuesta lista.').waitFor();
  await bar.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

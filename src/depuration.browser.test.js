import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { autoAnswerDialogs } from './browserDialogs.js';

test('Test Executor analiza y depura un escenario completo con confirmación y muestra lo que se conserva', { timeout: 60000 }, async (t) => {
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
      name: 'depuration-fixture',
      resolveId(id) { return id === 'virtual:depuration-test' ? '\0depuration-test' : null; },
      load(id) {
        if (id !== '\0depuration-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import AutomationWorkspace from '/src/AutomationWorkspace.jsx';
          import { ConfirmProvider } from '/src/ConfirmDialog.jsx';
          createRoot(document.getElementById('root')).render(React.createElement(ConfirmProvider, null, React.createElement(AutomationWorkspace, {
            kind: 'executor', token: 'token-simulado', projectId: 'proyecto', projectName: 'Proyecto',
            runs: [], onActivity() {}, onReview() {}, onBusyChange() {}
          })));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:depuration-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  const dialogs = await autoAnswerDialogs(page);
  const scenarioId = 'a'.repeat(64);
  const caseId = 'b'.repeat(64);
  const applied = [];
  let planBody;
  const changes = [
    { id: '11111111-1111-4111-8111-111111111111', tipo: 'eliminar', operacion: 'eliminar', ruta: 'src\\test\\features\\carrito.feature', motivo: 'Eliminar el feature.', status: 'pending', diff: 'diff-feature', validacion: { ok: true, message: 'ok' } },
    { id: '22222222-2222-4222-8222-222222222222', tipo: 'excel', operacion: 'eliminar hoja', ruta: 'Data.xlsx', motivo: 'Eliminar la hoja.', status: 'pending', hojas: [{ hoja: 'Carrito' }], validacion: { ok: true, message: 'ok' } },
  ];
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/api/framework/web/cases') {
      await route.fulfill({ json: [{ id: scenarioId, name: 'Buscar y comprar', sheet: 'Carrito', blockedReason: '', gherkin: '', cases: [
        { id: caseId, name: 'Caso 1', index: 1, inFeature: true, execution: 'NO' },
        { id: 'c'.repeat(64), name: 'Caso 2', index: 2, inFeature: true, execution: 'NO' },
      ] }] });
    } else if (pathname === '/api/executor/web/depuration') {
      planBody = request.postDataJSON();
      await route.fulfill({ json: { proposalId: '33333333-3333-4333-8333-333333333333', changes,
        kept: [{ ruta: 'src\\test\\pages\\pageLogin.py', motivo: 'También lo usa steps_login.py.' }], warnings: [],
        scenarios: [{ name: 'Buscar y comprar', file: 'carrito.feature', sheet: 'Carrito' }] } });
    } else if (/\/changes\/[^/]+\/apply$/.test(pathname)) {
      applied.push(pathname.split('/').at(-2));
      await route.fulfill({ json: { backup: `copia-${applied.length}` } });
    } else await route.fulfill({ json: [] });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  const analyze = page.getByRole('button', { name: 'Analizar componentes a eliminar' });
  await page.getByLabel('Buscar y comprar').check();
  assert.equal(await analyze.isDisabled(), true);
  await page.getByLabel(/Caso 1/).check();
  assert.equal(await analyze.isDisabled(), true);
  await page.getByText('Selecciona todos los casos de cada escenario para poder depurarlo.').waitFor();
  await page.getByLabel(/Caso 2/).check();
  await analyze.click();
  await page.getByText('Eliminar · src\\test\\features\\carrito.feature').waitFor();
  assert.deepEqual(planBody.selections, [{ scenarioId, caseIds: [caseId, 'c'.repeat(64)] }]);
  await page.getByText('Eliminar hoja · Data.xlsx · Carrito').waitFor();
  await page.getByText(/Se conservan porque se comparten \(1\)/).waitFor();
  await page.getByText(/pageLogin\.py: También lo usa steps_login\.py/).waitFor();
  const remove = page.getByRole('button', { name: 'Eliminar los componentes listados' });
  assert.equal(await remove.isDisabled(), true);
  await page.getByLabel(/Entiendo que esto elimina archivos/).check();
  await remove.click();
  await page.getByText('Aplicado · copia en copia-2').waitFor();
  await page.getByText('Depuración completada.', { exact: false }).waitFor();
  assert.deepEqual(applied, changes.map((change) => change.id));
  assert.match((await dialogs.messages())[0], /Se eliminarán o modificarán 2 componente\(s\)/);
});

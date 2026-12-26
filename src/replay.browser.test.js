import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

test('reproducir: pide valores protegidos y confirmación, muestra el resultado por paso con captura y descarga el informe', { timeout: 60000 }, async (t) => {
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
      name: 'replay-fixture',
      resolveId(id) { return id === 'virtual:replay-test' ? '\0replay-test' : null; },
      load(id) {
        if (id !== '\0replay-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import ReplayPanel from '/src/ReplayPanel.jsx';
          import { ConfirmProvider } from '/src/ConfirmDialog.jsx';
          const at = { page: 'http://app.test/', frame: '', tab: 1, value: '' };
          const steps = [
            { ...at, action: 'navigate', selector: '' },
            { ...at, action: 'fill', selector: '#clave', label: 'Contraseña', value: '[PROTEGIDO]' },
            { ...at, action: 'click', selector: '#ok', label: 'Aceptar' },
            { ...at, action: 'assert', selector: '#m', label: 'Mensaje', assertion: { type: 'text', expected: 'Hecho' } },
          ];
          createRoot(document.getElementById('root')).render(React.createElement(ConfirmProvider, null,
            React.createElement(ReplayPanel, { token: 'token-simulado', projectId: 'p1', projectName: 'Demo', steps, disabled: false })));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:replay-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let started = null;
  let polls = 0;
  const finished = { id: 'r1', status: 'failed', total: 4, done: 4, error: null, startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:00:03Z', results: [
    { index: 0, status: 'passed', ms: 400, hasShot: true }, { index: 1, status: 'skipped' },
    { index: 2, status: 'passed', ms: 120, used: 'role=button[name="Aceptar"]', healed: true, hasShot: true },
    { index: 3, status: 'failed', ms: 2000, error: 'Se esperaba el texto «Hecho» en «Mensaje» y se encontró «»', hasShot: true },
  ] };
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route(/\/api\/automation\/replays/, async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST') {
      started = JSON.parse(route.request().postData());
      return route.fulfill({ status: 201, json: { ...finished, status: 'running', done: 0, results: [] } });
    }
    if (url.pathname.endsWith('/report')) return route.fulfill({ body: '<html>informe</html>', contentType: 'text/html', headers: { 'Content-Disposition': 'attachment; filename="informe-reproduccion.html"' } });
    if (url.pathname.includes('/screenshot')) return route.fulfill({ contentType: 'image/jpeg', body: Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64') });
    polls += 1;
    return route.fulfill({ json: finished });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);

  const start = page.getByRole('button', { name: 'Reproducir en ventana limpia' });
  await page.getByLabel(/Valor para «Contraseña»/).fill('clave-ficticia');
  assert.equal(await start.isDisabled(), true, 'sin autorización no se puede reproducir');
  await page.getByText('Confirmo que puedo ejecutar este flujo').click();
  await start.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reproducir' }).click();
  await page.getByText('Reproducción con fallos').waitFor();
  assert.deepEqual(started.secrets, { 1: 'clave-ficticia' }, 'el valor protegido viaja solo en esta solicitud');
  assert.equal(started.confirm, true);
  assert.equal(started.steps.length, 4);
  assert.ok(polls >= 1);

  await page.getByText('Se esperaba el texto').first().waitFor({ state: 'attached' });
  await page.getByText('usó un localizador alternativo').waitFor();
  await page.locator('.replay-step--failed summary').click();
  await page.getByText(/Se esperaba el texto «Hecho»/).waitFor();
  await page.locator('.replay-step__shot').waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar informe HTML' }).click();
  assert.equal((await download).suggestedFilename(), 'informe-reproduccion.html');
  const flow = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar flujo (JSON)' }).click();
  assert.equal((await flow).suggestedFilename(), 'flujo-grabado.json');
  assert.deepEqual(errors, []);
});

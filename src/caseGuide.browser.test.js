import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { autoAnswerDialogs } from './browserDialogs.js';

test('la grabación guiada por caso vincula las acciones con los pasos, marca los huecos y envía los vínculos', { timeout: 40000 }, async (t) => {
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
      name: 'case-guide-test-fixture',
      resolveId(id) { return id === 'virtual:case-guide-test' ? '\0case-guide-test' : null; },
      load(id) {
        if (id !== '\0case-guide-test') return null;
        return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '/src/styles.css';
          import AutomationRecorder from '/src/AutomationRecorder.jsx';
          import { ConfirmProvider } from '/src/ConfirmDialog.jsx';
          import { buildCaseBrief } from '/shared/caseBrief.js';
          const brief = buildCaseBrief({ id: 'CP-001', titulo: 'Registro exitoso', Pasos: '1. Completar el nombre\\n2. Presionar el botón Registrar\\n3. Abrir el historial',
            'Resultado Esperado': 'Se muestra el mensaje "Registro exitoso"', 'Datos de Entrada/Precondiciones': 'nombre: Ana' });
          window.reviewed = 'sin revisar';
          createRoot(document.getElementById('root')).render(React.createElement(ConfirmProvider, null, React.createElement(AutomationRecorder, {
            token: 'token-simulado', projectId: 'proyecto', projectName: 'Proyecto', disabled: false, guide: brief, initialUrl: 'http://example.test/',
            onReviewed: (steps) => { window.reviewed = steps; },
          })));`;
      },
    }],
  });
  t.after(() => vite.close());
  const server = createHttpServer((req, res) => {
    if (req.url === '/fixture') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><div id="root"></div><script type="module" src="/@id/virtual:case-guide-test"></script>');
    } else vite.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('Error en la interfaz de prueba:', error.message));
  await autoAnswerDialogs(page);
  const at = { page: 'http://example.test/', frame: '', tab: 1, value: '' };
  const steps = [
    { ...at, action: 'navigate', selector: '' },
    { ...at, action: 'fill', selector: '#nombre', label: 'Nombre', value: 'Ana' },
    { ...at, action: 'click', selector: '#registrar', label: 'Registrar' },
    { ...at, action: 'assert', selector: '#mensaje', label: 'Mensaje', assertion: { type: 'text', expected: 'Registro exitoso' } },
  ];
  let saved = null;
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/automation/recordings/current') await route.fulfill({ json: saved });
    else if (url.pathname === '/api/automation/recordings/start') {
      saved = { id: 'grabacion', status: 'recording', steps, truncated: false };
      await route.fulfill({ json: saved, status: 201 });
    } else if (url.pathname.endsWith('/stop')) {
      saved = { id: 'grabacion', status: 'stopped', steps, truncated: false };
      await route.fulfill({ json: saved });
    } else await route.fulfill({ status: 404, json: { error: 'Solicitud inesperada' } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);

  const guide = page.getByLabel('Guía del caso a grabar');
  await guide.getByText('Sigue el caso CP-001: Registro exitoso').waitFor();
  assert.equal(await guide.locator('li').count(), 4, 'tres pasos y el resultado esperado');
  assert.equal(await page.getByLabel('URL de la aplicación').inputValue(), 'http://example.test/');

  await page.getByRole('button', { name: 'Iniciar grabación' }).click();
  await page.getByRole('button', { name: 'Detener y revisar' }).click();
  const coverage = page.locator('.case-guide--coverage');
  await coverage.getByText('Cobertura del caso: 3 de 4').waitFor();
  await coverage.getByText('Sin acción grabada: paso 3 · Abrir el historial').waitFor();
  assert.equal(await guide.locator('.case-guide__item--sin_accion').count(), 1);

  await page.locator('.automation-recorder__step > summary').nth(2).click();
  const select = page.getByLabel('Paso del caso que cumple esta acción').nth(1);
  assert.equal(await select.inputValue(), '2', 'el clic en Registrar se sugiere para el paso 2');
  await select.selectOption('3');
  await coverage.getByText('Cobertura del caso: 3 de 4').waitFor();
  await coverage.getByText('Sin acción grabada: paso 2').waitFor();
  await select.selectOption('2');

  await page.getByText('Revisé los pasos, selectores y datos').click();
  const sent = await page.evaluate(() => window.reviewed);
  assert.deepEqual(sent.map((step) => step.casoPaso ?? null), [null, 1, 2, 4], 'el resultado esperado es el elemento 4 de la lista');
});
